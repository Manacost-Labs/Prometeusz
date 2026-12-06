"""3D models for the pack: client meshes as glTF binaries, Unity materials as JSON, prefab nodes with transforms.

glTF is right-handed with the texture origin at the top left; Unity is left-handed with it at the bottom left. The
export negates X (positions, normals, tangents), reverses triangle winding, as UnityPy's OBJ export does, and stores
v as 1 - v. A prefab node's matrix gets the same mirror (S M S, S = diag(-1, 1, 1)).
"""

from __future__ import annotations

import fnmatch
import json
import struct
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from UnityPy.helpers.MeshHelper import MeshHandler

ARRAY_BUFFER, ELEMENT_ARRAY_BUFFER = 34962, 34963
FLOAT, UNSIGNED_INT = 5126, 5125
MIRROR = np.diag([-1.0, 1.0, 1.0, 1.0])


class GlbWriter:
    def __init__(self) -> None:
        self.blob = bytearray()
        self.views: list[dict] = []
        self.accessors: list[dict] = []

    def add(self, array: np.ndarray, kind: str, target: int, bounds: bool = False) -> int:
        data = array.tobytes()
        self.blob += b"\0" * (-len(self.blob) % 4)
        self.views.append({"buffer": 0, "byteOffset": len(self.blob), "byteLength": len(data), "target": target})
        self.blob += data
        accessor = {
            "bufferView": len(self.views) - 1,
            "componentType": UNSIGNED_INT if array.dtype == np.uint32 else FLOAT,
            "count": len(array),
            "type": kind,
        }
        if bounds:
            accessor["min"] = array.min(axis=0).tolist()
            accessor["max"] = array.max(axis=0).tolist()
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def glb(self, gltf: dict) -> bytes:
        self.blob += b"\0" * (-len(self.blob) % 4)
        gltf = {**gltf, "buffers": [{"byteLength": len(self.blob)}], "bufferViews": self.views,
                "accessors": self.accessors}
        text = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        text += b" " * (-len(text) % 4)
        chunks = struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(self.blob), b"BIN\0")
        chunks += bytes(self.blob)
        return struct.pack("<4sII", b"glTF", 2, 12 + len(chunks)) + chunks


def vectors(values, width: int, count: int) -> np.ndarray | None:
    """`count` rows of the first `width` components; Unity may store positions with 4 and UVs with 3 or 4."""
    if not values:
        return None
    array = np.asarray(values, dtype=np.float32)
    if array.size % count:
        return None
    return np.ascontiguousarray(np.nan_to_num(array.reshape(count, -1)[:, :width]))


@dataclass
class MeshData:
    """A Unity mesh as Unity stores it: left-handed, UV origin at the bottom left, one triangle list per submesh."""

    name: str
    positions: np.ndarray
    triangles: list[list[tuple[int, int, int]]]
    normals: np.ndarray | None = None
    tangents: np.ndarray | None = None
    uvs: list[np.ndarray] = field(default_factory=list)
    colors: np.ndarray | None = None
    uv_channels: list[int] = field(default_factory=list)  # Unity UV channel of each `uvs` entry; empty: 0, 1, ...


def read_mesh(mesh) -> MeshData:
    """The mesh's vertex streams and triangles; each submesh's `baseVertex` is added to its indices, which UnityPy's
    `get_triangles` leaves out (found by P2b on 37.2 meshes)."""
    handler = MeshHandler(mesh)
    handler.process()
    count = handler.m_VertexCount
    tangents = vectors(handler.m_Tangents, 4, count)
    colors = vectors(handler.m_Colors, 4, count)
    if colors is not None and colors.max(initial=0) > 1:
        colors = colors / 255
    uv_sets = (vectors(handler.m_UV0, 2, count), vectors(handler.m_UV1, 2, count))
    return MeshData(
        name=mesh.m_Name,
        positions=vectors(handler.m_Vertices, 3, count),
        triangles=[
            [tuple(index + (submesh.baseVertex or 0) for index in triangle) for triangle in part]
            for submesh, part in zip(mesh.m_SubMeshes, handler.get_triangles(), strict=True)
        ],
        normals=vectors(handler.m_Normals, 3, count),
        tangents=tangents if tangents is not None and tangents.shape[1] == 4 else None,
        uvs=[uv for uv in uv_sets if uv is not None],
        uv_channels=[channel for channel, uv in enumerate(uv_sets) if uv is not None],
        colors=colors if colors is not None and colors.shape[1] == 4 else None,
    )


def mesh_glb(data: MeshData, material_names: list[str]) -> bytes:
    """GLB with one primitive per submesh; primitive i uses glTF material i, named `material_names[i]`."""
    writer = GlbWriter()
    attributes = {}
    positions = data.positions.copy()
    positions[:, 0] *= -1
    attributes["POSITION"] = writer.add(positions, "VEC3", ARRAY_BUFFER, bounds=True)
    if data.normals is not None:
        normals = data.normals.copy()
        normals[:, 0] *= -1
        attributes["NORMAL"] = writer.add(normals, "VEC3", ARRAY_BUFFER)
    if data.tangents is not None:
        tangents = data.tangents.copy()
        tangents[:, 0] *= -1
        tangents[:, 3] = np.where(tangents[:, 3] < 0, 1.0, -1.0)
        attributes["TANGENT"] = writer.add(tangents, "VEC4", ARRAY_BUFFER)
    for channel, uv in enumerate(data.uvs):
        flipped_uv = uv.copy()
        flipped_uv[:, 1] = 1 - flipped_uv[:, 1]
        attributes[f"TEXCOORD_{channel}"] = writer.add(flipped_uv, "VEC2", ARRAY_BUFFER)
    if data.colors is not None:
        attributes["COLOR_0"] = writer.add(data.colors.astype(np.float32), "VEC4", ARRAY_BUFFER)

    primitives = []
    for index, triangles in enumerate(data.triangles):
        indices = np.asarray([(a, c, b) for a, b, c in triangles], dtype=np.uint32).reshape(-1)
        if not len(indices):
            continue
        primitive = {"attributes": attributes, "indices": writer.add(indices, "SCALAR", ELEMENT_ARRAY_BUFFER)}
        if index < len(material_names):
            primitive["material"] = index
        primitives.append(primitive)
    gltf = {
        "asset": {"version": "2.0", "generator": "hearthpulse-replay hp_assets"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": data.name, "mesh": 0}],
        "meshes": [{"name": data.name, "primitives": primitives}],
        "materials": [{"name": name} for name in material_names],
    }
    return writer.glb(gltf)


def material_properties(tree: dict) -> dict:
    """Shader-independent copy of a Material's saved properties ([name, value] pairs in Unity); textures are PPtr
    path ids, resolved by the caller."""
    saved = tree["m_SavedProperties"]
    keywords = tree.get("m_ValidKeywords") or str(tree.get("m_ShaderKeywords", "")).split()
    return {
        "name": tree["m_Name"],
        "renderQueue": tree.get("m_CustomRenderQueue", -1),
        "keywords": sorted(keywords),
        "textures": {
            slot: {
                "pathId": env["m_Texture"]["m_PathID"],
                "scale": [env["m_Scale"]["x"], env["m_Scale"]["y"]],
                "offset": [env["m_Offset"]["x"], env["m_Offset"]["y"]],
            }
            for slot, env in saved.get("m_TexEnvs", [])
        },
        "floats": dict(saved.get("m_Floats", [])),
        "ints": dict(saved.get("m_Ints", [])),
        "colors": {name: [c["r"], c["g"], c["b"], c["a"]] for name, c in saved.get("m_Colors", [])},
    }


def trs_matrix(transform: dict) -> np.ndarray:
    p, r, s = transform["m_LocalPosition"], transform["m_LocalRotation"], transform["m_LocalScale"]
    x, y, z, w = r["x"], r["y"], r["z"], r["w"]
    rotation = np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    )
    matrix = np.eye(4)
    matrix[:3, :3] = rotation * np.array([s["x"], s["y"], s["z"]])
    matrix[:3, 3] = [p["x"], p["y"], p["z"]]
    return matrix


@dataclass
class PrefabNode:
    path: str
    active: bool
    matrix: list[float]  # glTF column-major, relative to the prefab root, X mirrored
    mesh: int = 0  # Mesh path id (MeshFilter or SkinnedMeshRenderer)
    materials: list[int] = field(default_factory=list)
    renderer_enabled: bool = False


class Prefab:
    """The GameObject trees of a prefab bundle: node paths, transforms, meshes and their materials, read once."""

    def __init__(self, objects) -> None:
        self.objects = {obj.path_id: obj for obj in objects}
        self.trees: dict[int, dict] = {}
        self.components: dict[int, list[tuple[str, dict]]] = defaultdict(list)
        for obj in objects:
            if obj.type.name in ("MeshFilter", "MeshRenderer", "SkinnedMeshRenderer"):
                tree = self.tree(obj.path_id)
                self.components[tree["m_GameObject"]["m_PathID"]].append((obj.type.name, tree))

    def tree(self, path_id: int) -> dict:
        if path_id not in self.trees:
            self.trees[path_id] = self.objects[path_id].read_typetree()
        return self.trees[path_id]

    def nodes(self, root_transform: int) -> list[PrefabNode]:
        """Every node below the root (its Transform path id), the root first, children in prefab order."""
        found: list[PrefabNode] = []

        def walk(transform_id: int, parent: str, parent_matrix: np.ndarray, parent_active: bool) -> None:
            transform = self.tree(transform_id)
            game_object = transform["m_GameObject"]["m_PathID"]
            go = self.tree(game_object)
            path = f"{parent}/{go['m_Name']}" if parent else go["m_Name"]
            matrix = parent_matrix @ trs_matrix(transform) if parent else np.eye(4)
            active = parent_active and bool(go.get("m_IsActive", 1))
            node = PrefabNode(path, active, (MIRROR @ matrix @ MIRROR).T.reshape(-1).round(6).tolist())
            for kind, component in self.components.get(game_object, []):
                if kind in ("MeshFilter", "SkinnedMeshRenderer"):
                    node.mesh = component["m_Mesh"]["m_PathID"]
                if kind in ("MeshRenderer", "SkinnedMeshRenderer"):
                    node.materials = [m["m_PathID"] for m in component["m_Materials"]]
                    node.renderer_enabled = bool(component.get("m_Enabled", 1))
            found.append(node)
            for child in transform["m_Children"]:
                walk(child["m_PathID"], path, matrix, active)

        walk(root_transform, "", np.eye(4), True)
        return found


@dataclass(frozen=True)
class ModelSpec:
    """`[models.<key>]` in keys.toml: nodes of one prefab root, paths relative to the root (fnmatch patterns)."""

    key: str
    prefab: str
    nodes: tuple[str, ...]
    anchors: tuple[str, ...] = ()
    materials: tuple[str, ...] = ()  # by name, per submesh: the client swaps these at runtime (golden frame)
    why: str = ""


def load_models(raw: dict) -> dict[str, ModelSpec]:
    return {
        key: ModelSpec(key=key, **{name: tuple(v) if isinstance(v, list) else v for name, v in entry.items()})
        for key, entry in raw.get("models", {}).items()
    }


def safe_name(name: str, path_id: int) -> str:
    stem = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in name)[:80] or "unnamed"
    return f"{stem}.{path_id & 0xFFFFFFFF:08x}"


class ModelExporter:
    """Writes meshes, materials and textures of prefab nodes into the pack, each object once per build."""

    def __init__(self, client, index, root, write, lossless) -> None:
        self.client, self.index, self.root = client, index, root
        self.write, self.lossless = write, lossless
        self.bundles: dict[str, dict[int, object]] = {}
        self.prefabs: dict[str, Prefab] = {}
        self.textures: dict[int, dict] = {}
        self.materials: dict[int, dict] = {}
        self.meshes: dict[tuple, dict] = {}

    def objects(self, bundle: str) -> dict[int, object]:
        if bundle not in self.bundles:
            path = self.client.data_dir / bundle if bundle.endswith(".assets") else self.client.bundles_dir / bundle
            self.bundles[bundle] = {obj.path_id: obj for obj in self.client.load(path).objects}
        return self.bundles[bundle]

    def entry(self, folder: str, name: str, data: bytes, source: str, **extra) -> dict:
        from hp_assets.manifest import sha256_hex

        file = f"{folder}/{name}"
        self.write(self.root / file, data)
        return {"file": file, "sha256": sha256_hex(data), "source": source, **extra}

    def texture(self, path_id: int) -> dict:
        if path_id not in self.textures:
            row = self.index.get("Texture2D", path_id)
            if row is None:
                self.textures[path_id] = {"missing": str(path_id)}
            else:
                image = self.objects(row.bundle)[path_id].read().image.convert("RGBA")
                self.textures[path_id] = self.entry(
                    "textures", safe_name(row.name, path_id) + ".webp", self.lossless(image),
                    f"{row.bundle}:{row.name}", w=image.width, h=image.height,
                )
        return self.textures[path_id]

    def material(self, path_id: int) -> dict:
        if path_id not in self.materials:
            row = self.index.get("Material", path_id)
            if row is None:
                self.materials[path_id] = {"missing": str(path_id)}
                return self.materials[path_id]
            tree = self.objects(row.bundle)[path_id].read_typetree()
            shader = self.index.get("Shader", tree["m_Shader"]["m_PathID"])
            props = material_properties(tree)
            for env in props["textures"].values():
                texture_id = env.pop("pathId")
                env.update(self.texture(texture_id) if texture_id else {"empty": True})
            props = {"name": props.pop("name"), "shader": shader.name if shader else None, **props}
            data = (json.dumps(props, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
            self.materials[path_id] = self.entry(
                "materials", safe_name(row.name, path_id) + ".json", data, f"{row.bundle}:{row.name}"
            )
        return self.materials[path_id]

    def mesh(self, path_id: int, material_names: list[str]) -> dict:
        key = (path_id, tuple(material_names))
        if key not in self.meshes:
            row = self.index.get("Mesh", path_id)
            if row is None:
                raise LookupError(f"mesh {path_id} is not in the object index")
            mesh = read_mesh(self.objects(row.bundle)[path_id].read())
            data, submeshes = mesh_glb(mesh, material_names), len(mesh.triangles)
            variant = sum(1 for other in self.meshes if other[0] == path_id)
            name = safe_name(row.name, path_id) + (f".m{variant}" if variant else "") + ".glb"
            self.meshes[key] = self.entry("models", name, data, f"{row.bundle}:{row.name}", submeshes=submeshes)
        return self.meshes[key]

    def model(self, spec: ModelSpec) -> dict:
        root = self.index.named("Prefab", spec.prefab)
        if root.bundle not in self.prefabs:
            self.prefabs[root.bundle] = Prefab(list(self.objects(root.bundle).values()))
        nodes = self.prefabs[root.bundle].nodes(root.path_id)
        chosen = [
            n for n in nodes
            if n.mesh and any(fnmatch.fnmatchcase(n.path.partition("/")[2], p) for p in spec.nodes)
        ]
        if not chosen:
            raise LookupError(f"{spec.key}: no mesh node of {spec.prefab} matches {spec.nodes}")
        exported, skipped = [], []
        for node in chosen:
            if self.index.get("Mesh", node.mesh) is None:
                skipped.append({"path": node.path, "mesh": str(node.mesh)})
                continue
            material_ids = node.materials
            if spec.materials:
                material_ids = [self.index.named("Material", name).path_id for name in spec.materials]
            materials = [self.material(m) for m in material_ids]
            names = [self.index.get("Material", m).name if self.index.get("Material", m) else str(m)
                     for m in material_ids]
            exported.append({
                "path": node.path,
                "matrix": node.matrix,
                "active": node.active,
                "enabled": node.renderer_enabled,
                "mesh": self.mesh(node.mesh, names),
                "materials": materials,
            })
        anchors = [
            {"path": n.path, "matrix": n.matrix}
            for n in nodes if n.path.partition("/")[2] in spec.anchors
        ]
        result = {"prefab": f"{root.bundle}:{spec.prefab}", "nodes": exported}
        if skipped:
            result["skipped"] = skipped
        if anchors:
            result["anchors"] = anchors
        return result
