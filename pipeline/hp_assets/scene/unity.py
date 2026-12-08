"""Read-only Unity access for the scene export: one UnityPy environment that follows references across bundles and
reads MonoBehaviours through a typetree generated from `Hearthstone_Data/Managed`.

The bundles carry no MonoBehaviour typetrees (Actor, ZonePlay, PlayMakerFSM, UberText...), so their fields are read
with UnityPy's `TypeTreeGenerator` over the client's own assemblies: type metadata only, nothing is decompiled or
written. A reference to another file names its CAB (`archive:/CAB-<hash>/CAB-<hash>`); `cab_index` maps each CAB to its
bundle by reading only the UnityFS header and block directory of every bundle in `Data/Win`. The CAB resolver idea
comes from the owner's Manacost-Labs/extract-hs (`hsserver.py`).
"""

from __future__ import annotations

import json
import ntpath
import struct
from collections.abc import Callable
from pathlib import Path

import lz4.block
import UnityPy
from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

from hp_assets.art import container_guids
from hp_assets.client import ClientError, no_guard
from hp_assets.manifest import write_if_changed
from hp_assets.scene.export import MeshArrays, MissingObject, unity_mesh

UNITYFS = b"UnityFS\0"


def _cstring(data: bytes, offset: int) -> tuple[str, int]:
    end = data.index(0, offset)
    return data[offset:end].decode("utf-8", "replace"), end + 1


def bundle_cabs(path: Path) -> list[str]:
    """Names of the serialized files inside one UnityFS bundle, read from its header and block directory only."""
    with path.open("rb") as stream:
        head = stream.read(4096)
        if not head.startswith(UNITYFS):
            return []
        offset = len(UNITYFS)
        (version,) = struct.unpack_from(">I", head, offset)
        offset += 4
        _, offset = _cstring(head, offset)  # player version
        _, offset = _cstring(head, offset)  # engine revision (stripped by Blizzard)
        size, compressed, uncompressed, flags = struct.unpack_from(">qIII", head, offset)
        offset += 20
        if version >= 7:
            offset = (offset + 15) & ~15
        stream.seek(size - compressed if flags & 0x80 else offset)
        raw = stream.read(compressed)
    compression = flags & 0x3F
    if compression == 0:
        info = raw
    elif compression in (2, 3):
        info = lz4.block.decompress(raw, uncompressed_size=uncompressed)
    else:
        raise ClientError(f"{path.name}: block directory compression {compression} is not supported")
    offset = 16  # uncompressed data hash
    (blocks,) = struct.unpack_from(">i", info, offset)
    offset += 4 + blocks * 10
    (nodes,) = struct.unpack_from(">i", info, offset)
    offset += 4
    names = []
    for _ in range(nodes):
        offset += 20  # offset, size, flags
        name, offset = _cstring(info, offset)
        names.append(name)
    return names


GUARD_EVERY = 200  # bundles between two calls of the guard (it checks the processes at most every 5 s)


def cab_index(bundles: list[Path], guard=no_guard) -> dict[str, str]:
    """CAB name (lower case) -> bundle file name."""
    index: dict[str, str] = {}
    for number, bundle in enumerate(bundles):
        if number % GUARD_EVERY == 0:
            guard()
        for cab in bundle_cabs(bundle):
            index.setdefault(cab.lower(), bundle.name)
    return index


def load_cab_index(client, cache: Path, log: Callable[[str], None] = print, guard=no_guard) -> dict[str, str]:
    """The CAB index of this client build, built once (headers of every bundle, seconds to a minute) and kept in
    `cache`; written only after a last check that the game stayed closed, so a run stopped mid-way leaves no cache."""
    path = cache / f"cabs-{client.build}.json"
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    log("Indexing bundle headers (CAB -> bundle)...")
    index = cab_index(client.bundles("*.unity3d"), guard)
    guard(force=True)
    write_if_changed(path, (json.dumps(index, sort_keys=True, indent=0) + "\n").encode("utf-8"))
    return index


# Assemblies that hold the MonoBehaviours the scene reads (Actor, ZonePlay, SpellState... and PlayMakerFSM).
REQUIRED_ASSEMBLIES = ("Assembly-CSharp.dll", "PlayMaker.dll")


class TypesUnavailable(ClientError):
    """An assembly with types the scene reads did not load into the typetree generator (exit 1)."""


def typetree_generator(client, log: Callable[[str], None] = print) -> TypeTreeGenerator:
    """Types of the client's MonoBehaviours from its managed assemblies (read into memory, never written)."""
    managed = client.data_dir / "Managed"
    if absent := [name for name in REQUIRED_ASSEMBLIES if not (managed / name).is_file()]:
        raise TypesUnavailable(f"{', '.join(absent)} not in {managed}: the scene's MonoBehaviours cannot be read")
    generator = TypeTreeGenerator(client.unity)
    failed = []
    for dll in sorted(managed.glob("*.dll")):
        try:
            generator.load_dll(dll.read_bytes())
        except Exception as error:
            failed.append(f"{dll.name} ({type(error).__name__})")
    if failed:
        log(f"Typetree generator skipped {len(failed)} assemblies: {', '.join(failed)}")
    if missing := [name for name in REQUIRED_ASSEMBLIES if any(entry.startswith(name) for entry in failed)]:
        raise TypesUnavailable(f"the typetree generator cannot read {', '.join(missing)}: MonoBehaviours of the "
                               "scene (Actor, PlayMakerFSM...) would come out empty")
    return generator


class ClientEnvironment(UnityPy.Environment):
    """An environment that finds a referenced file by CAB name in `Data/Win`, or in `Hearthstone_Data`, and never
    walks the current folder (UnityPy's default lookup does)."""

    def __init__(self, client, cabs: dict[str, str]) -> None:
        super().__init__(path=str(client.data_dir))
        self.client = client
        self.cab_bundles = cabs
        self.opened: dict[str, object] = {}

    def find_file(self, name: str, is_dependency: bool = True):
        found = self.get_cab(name)
        if found:
            return found
        base = ntpath.basename(name)
        for local in (self.client.data_dir / base, self.client.data_dir / "Resources" / base):
            if local.is_file():
                self.load_file(str(local), name=base, is_dependency=is_dependency)
                return self.get_cab(name) or self.get_cab(base)
        bundle = self.cab_bundles.get(base.lower())
        if bundle:
            self.open_bundle(bundle)
            return self.get_cab(name)
        return None

    def open_bundle(self, bundle: str):
        """Loads a bundle (or `.assets` file) once; UnityPy keys `files` by the full path, so keep our own map."""
        if bundle not in self.opened:
            path = self.client.data_dir / bundle if bundle.endswith(".assets") else self.client.bundles_dir / bundle
            loaded = self.load_file(str(path))
            if loaded is None:
                raise FileNotFoundError(path)
            self.opened[bundle] = loaded
        return self.opened[bundle]


class Unity:
    """Objects of the client by bundle and path id, references followed across files, typetrees read once."""

    def __init__(self, client, cabs: dict[str, str], generator: TypeTreeGenerator | None = None) -> None:
        self.env = ClientEnvironment(client, cabs)
        self.env.typetree_generator = generator
        self.cab_bundles = cabs
        self._trees: dict[tuple[str, int], dict] = {}
        self._classes: dict[tuple[str, int], str] = {}
        self._containers: dict[str, dict[int, str]] = {}
        self.unresolved: set[str] = set()  # "<file>:<path id>" references that could not be followed

    def files_of(self, bundle: str) -> list:
        """Serialized files of a bundle (or the `.assets` file itself)."""
        loaded = self.env.open_bundle(bundle)
        if hasattr(loaded, "objects"):
            return [loaded]
        return [f for f in loaded.files.values() if hasattr(f, "objects")]

    def objects(self, bundle: str) -> dict[int, object]:
        return {path_id: obj for f in self.files_of(bundle) for path_id, obj in f.objects.items()}

    def get(self, bundle: str, path_id: int):
        for f in self.files_of(bundle):
            if path_id in f.objects:
                return f.objects[path_id]
        raise MissingObject(f"object {path_id} is not in {bundle} (run hp_assets.census and update scene.toml)")

    def deref(self, owner, pptr: dict | None):
        """The object a typetree PPtr (`{m_FileID, m_PathID}`) of `owner` points to; None for a null reference, and
        for one that cannot be followed, which is kept in `unresolved` (verify fails on it)."""
        if not pptr or not pptr.get("m_PathID"):
            return None
        source = owner.assets_file
        name = ntpath.basename(source.name)
        if pptr.get("m_FileID", 0) != 0:
            name = source.externals[pptr["m_FileID"] - 1].path.rsplit("/", 1)[-1]
            source = self.env.find_file(name)
        found = source.objects.get(pptr["m_PathID"]) if source is not None else None
        if found is None:
            self.unresolved.add(f"{name}:{pptr['m_PathID']}")
        return found

    def read_mesh(self, obj) -> MeshArrays:
        """A Mesh as the scene stores it, read through P2's `model.read_mesh`."""
        return unity_mesh(obj)

    def tree(self, obj) -> dict:
        key = (obj.assets_file.name, obj.path_id)
        if key not in self._trees:
            self._trees[key] = obj.read_typetree()
        return self._trees[key]

    def bundle_of(self, obj) -> str:
        """The bundle (or `.assets` file) that holds `obj`."""
        name = ntpath.basename(obj.assets_file.name)
        return self.cab_bundles.get(name.lower(), name)

    def name_of(self, obj) -> str:
        """The object's name; a component is named after its GameObject."""
        try:
            name = obj.peek_name() or ""
        except Exception:
            name = ""
        if name or obj.type.name == "MonoScript":
            return name
        try:
            tree = self.tree(obj)
        except Exception:
            return ""
        if tree.get("m_Name"):
            return tree["m_Name"]
        owner = self.deref(obj, tree.get("m_GameObject"))
        return self.tree(owner).get("m_Name", "") if owner is not None else ""

    def label(self, obj) -> str:
        """`<bundle>:<object name>`, the pack's `source` form."""
        return f"{self.bundle_of(obj)}:{self.name_of(obj)}"

    def guid_of(self, obj) -> str | None:
        """The key its bundle's container gives the object: the GUID a CardDef names a portrait by (two textures of
        one name in one bundle have two); None outside a bundle's container."""
        key = obj.assets_file.name
        if key not in self._containers:
            self._containers[key] = container_guids(obj.assets_file.objects.values())
        return self._containers[key].get(obj.path_id)

    def script_class(self, behaviour) -> str:
        """Class name of a MonoBehaviour's script (read from the MonoScript, no typetree generator needed)."""
        key = (behaviour.assets_file.name, behaviour.path_id)
        if key not in self._classes:
            script = behaviour.parse_monobehaviour_head().m_Script.deref_parse_as_object()
            self._classes[key] = script.m_ClassName
        return self._classes[key]
