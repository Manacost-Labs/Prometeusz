"""Reading the client without the client: UnityFS headers into the CAB index, the typetree generator's assemblies."""

import struct
from types import SimpleNamespace

import lz4.block
import pytest

from hp_assets import client as hs
from hp_assets.scene import unity as unity_module
from hp_assets.scene.unity import TypesUnavailable, bundle_cabs, cab_index, load_cab_index, typetree_generator


def unityfs(path, cabs: list[str], at_end: bool, compressed: bool = True) -> None:
    """A UnityFS bundle with its block directory LZ4-compressed, after the header or at the end (flag 0x80)."""
    info = bytes(16) + struct.pack(">i", 1) + struct.pack(">IIH", 64, 64, 0) + struct.pack(">i", len(cabs))
    for offset, cab in enumerate(cabs):
        info += struct.pack(">qqI", offset * 32, 32, 4) + cab.encode() + b"\0"
    packed = lz4.block.compress(info, store_size=False) if compressed else info
    flags = (2 if compressed else 0) | (0x80 if at_end else 0)
    head = b"UnityFS\0" + struct.pack(">I", 8) + b"5.x.x\0" + b"\0"
    payload = bytes(64)  # stands in for the data blocks
    size_without_info = len(head) + 20
    size_without_info += -size_without_info % 16  # version >= 7 aligns the block directory
    total = size_without_info + len(packed) + len(payload)
    head += struct.pack(">qIII", total, len(packed), len(info), flags)
    head += bytes(-len(head) % 16)
    body = payload + packed if at_end else packed + payload
    path.write_bytes(head + body)


@pytest.mark.parametrize(("at_end", "compressed"), [(True, True), (False, True), (False, False)])
def test_bundle_cabs_read_the_block_directory(tmp_path, at_end, compressed):
    bundle = tmp_path / "essential_base_global-prefab-0.unity3d"
    unityfs(bundle, ["CAB-0123abcd", "CAB-0123abcd.resS"], at_end, compressed)
    assert bundle_cabs(bundle) == ["CAB-0123abcd", "CAB-0123abcd.resS"]


def test_cab_index_maps_lower_case_cabs_to_their_bundle_and_skips_other_files(tmp_path):
    first, second, other = tmp_path / "a.unity3d", tmp_path / "b.unity3d", tmp_path / "c.unity3d"
    unityfs(first, ["CAB-AAAA"], at_end=True)
    unityfs(second, ["CAB-BBBB", "CAB-AAAA"], at_end=False)
    other.write_bytes(b"not a bundle")
    assert cab_index([first, second, other]) == {"cab-aaaa": "a.unity3d", "cab-bbbb": "b.unity3d"}


class Generator:
    """Stands in for TypeTreeGeneratorAPI: an assembly whose bytes start with b"bad" does not load."""

    def __init__(self, unity: str) -> None:
        self.loaded: list[bytes] = []

    def load_dll(self, data: bytes) -> None:
        if data.startswith(b"bad"):
            raise RuntimeError("unsupported metadata")
        self.loaded.append(data)


def client_with(tmp_path, assemblies: dict[str, bytes]):
    managed = tmp_path / "Hearthstone_Data" / "Managed"
    managed.mkdir(parents=True)
    for name, data in assemblies.items():
        (managed / name).write_bytes(data)
    return SimpleNamespace(unity="6000.3.25f1", data_dir=tmp_path / "Hearthstone_Data")


def test_an_assembly_that_does_not_load_is_logged(tmp_path, monkeypatch):
    monkeypatch.setattr(unity_module, "TypeTreeGenerator", Generator)
    lines = []
    client = client_with(tmp_path, {"Assembly-CSharp.dll": b"ok", "PlayMaker.dll": b"ok", "Odd.dll": b"bad"})
    generator = typetree_generator(client, lines.append)
    assert len(generator.loaded) == 2
    assert lines == ["Typetree generator skipped 1 assemblies: Odd.dll (RuntimeError)"]


def test_without_the_game_or_playmaker_assembly_the_scene_stops(tmp_path, monkeypatch):
    monkeypatch.setattr(unity_module, "TypeTreeGenerator", Generator)
    client = client_with(tmp_path, {"Assembly-CSharp.dll": b"ok", "PlayMaker.dll": b"bad"})
    with pytest.raises(TypesUnavailable, match=r"PlayMaker.dll"):
        typetree_generator(client, lambda line: None)


def test_a_game_started_while_indexing_leaves_no_cab_cache(tmp_path):
    win = tmp_path / "Data" / "Win"
    win.mkdir(parents=True)
    for number in range(3):
        unityfs(win / f"b{number}.unity3d", [f"CAB-{number}"], at_end=True)
    client = SimpleNamespace(build="37.2.0.1", bundles=lambda pattern: sorted(win.glob(pattern)))
    calls = []

    def guard(force=False):
        calls.append(force)
        if force:
            raise hs.ClientRunning(["Hearthstone.exe"])

    with pytest.raises(hs.ClientRunning):
        load_cab_index(client, tmp_path / "cache", lambda line: None, guard)
    assert calls == [False, True] and not (tmp_path / "cache").exists()
    index = load_cab_index(client, tmp_path / "cache", lambda line: None)
    assert index == {f"cab-{n}": f"b{n}.unity3d" for n in range(3)}


def test_without_the_game_assembly_file_the_scene_stops_with_a_clear_error(tmp_path, monkeypatch):
    monkeypatch.setattr(unity_module, "TypeTreeGenerator", Generator)
    client = client_with(tmp_path, {"PlayMaker.dll": b"ok"})
    with pytest.raises(TypesUnavailable, match=r"Assembly-CSharp\.dll not in"):
        typetree_generator(client, lambda line: None)
