"""glTF export, Unity material properties and prefab node paths on data built in the test."""

import json
import struct
from types import SimpleNamespace

import numpy as np
import pytest
from fakes import FakeClient, FakeObject, texture
from PIL import Image

from hp_assets import model
from hp_assets.census import ObjectIndex, Row
from hp_assets.manifest import lossless_webp, write_if_changed
from hp_assets.model import MeshData, ModelExporter, ModelSpec, Prefab, material_properties, mesh_glb


def read_glb(data: bytes) -> tuple[dict, bytes]:
    magic, version, length = struct.unpack_from("<4sII", data)
    assert (magic, version, length) == (b"glTF", 2, len(data))
    json_length, json_kind = struct.unpack_from("<I4s", data, 12)
    assert json_kind == b"JSON"
    gltf = json.loads(data[20 : 20 + json_length])
    bin_length, bin_kind = struct.unpack_from("<I4s", data, 20 + json_length)
    assert bin_kind == b"BIN\0"
    return gltf, data[28 + json_length : 28 + json_length + bin_length]


def accessor(gltf: dict, blob: bytes, index: int) -> np.ndarray:
    item = gltf["accessors"][index]
    view = gltf["bufferViews"][item["bufferView"]]
    dtype = np.uint32 if item["componentType"] == 5125 else np.float32
    width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[item["type"]]
    raw = np.frombuffer(blob, dtype, item["count"] * width, view["byteOffset"])
    return raw.reshape(item["count"], width) if width > 1 else raw


QUAD = MeshData(
    name="Quad",
    positions=np.array([[0, 0, 0], [2, 0, 0], [2, 0, 1], [0, 0, 1]], dtype=np.float32),
    triangles=[[(0, 1, 2)], [(0, 2, 3)]],
    normals=np.array([[0, 1, 0]] * 4, dtype=np.float32),
    uvs=[np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float32)],
)


def test_the_glb_mirrors_x_flips_v_and_reverses_winding():
    gltf, blob = read_glb(mesh_glb(QUAD, ["Frame", "Portrait"]))
    primitives = gltf["meshes"][0]["primitives"]
    assert [p["material"] for p in primitives] == [0, 1]
    assert [m["name"] for m in gltf["materials"]] == ["Frame", "Portrait"]
    attributes = primitives[0]["attributes"]
    positions = accessor(gltf, blob, attributes["POSITION"])
    assert positions[1].tolist() == [-2, 0, 0]
    assert gltf["accessors"][attributes["POSITION"]]["min"] == [-2, 0, 0]
    assert accessor(gltf, blob, attributes["TEXCOORD_0"])[0].tolist() == [0, 1]
    assert accessor(gltf, blob, primitives[0]["indices"]).tolist() == [0, 2, 1]
    assert accessor(gltf, blob, primitives[1]["indices"]).tolist() == [0, 3, 2]


def test_the_glb_chunks_are_four_byte_aligned():
    data = mesh_glb(QUAD, ["Frame"])
    gltf, blob = read_glb(data)
    assert len(data) % 4 == 0
    assert all(view["byteOffset"] % 4 == 0 for view in gltf["bufferViews"])
    assert gltf["buffers"][0]["byteLength"] == len(blob)


def test_material_properties_keep_every_slot_and_value():
    tree = {
        "m_Name": "GenFX_Card_InPlay_AllyFrame InPlay",
        "m_ValidKeywords": ["_FOG"],
        "m_CustomRenderQueue": 3000,
        "m_SavedProperties": {
            "m_TexEnvs": [["_MainTex", {"m_Texture": {"m_FileID": 1, "m_PathID": 42},
                                        "m_Scale": {"x": 1, "y": 1}, "m_Offset": {"x": 0.5, "y": 0}}]],
            "m_Floats": [["_Cutoff", 0.5]],
            "m_Ints": [],
            "m_Colors": [["_Color", {"r": 1, "g": 0.5, "b": 0, "a": 1}]],
        },
    }
    props = material_properties(tree)
    assert props["textures"]["_MainTex"] == {"pathId": 42, "scale": [1, 1], "offset": [0.5, 0]}
    assert props["floats"] == {"_Cutoff": 0.5}
    assert props["colors"] == {"_Color": [1, 0.5, 0, 1]}
    assert (props["keywords"], props["renderQueue"]) == (["_FOG"], 3000)


def transform(go, father, children, position=(0, 0, 0), rotation=(0, 0, 0, 1)):
    x, y, z, w = rotation
    return {"m_GameObject": {"m_PathID": go}, "m_Father": {"m_PathID": father},
            "m_Children": [{"m_PathID": c} for c in children],
            "m_LocalPosition": dict(zip("xyz", position, strict=True)),
            "m_LocalRotation": {"x": x, "y": y, "z": z, "w": w}, "m_LocalScale": {"x": 1, "y": 1, "z": 1}}


def test_prefab_nodes_carry_paths_meshes_materials_and_mirrored_matrices():
    objects = [
        FakeObject(1, "GameObject", tree={"m_Name": "Card_Play_Ally", "m_IsActive": 1}),
        FakeObject(2, "GameObject", tree={"m_Name": "RootObject", "m_IsActive": 1}),
        FakeObject(3, "GameObject", tree={"m_Name": "Mesh", "m_IsActive": 0}),
        FakeObject(11, "Transform", tree=transform(1, 0, [12], position=(5, 5, 5))),
        FakeObject(12, "Transform", tree=transform(2, 11, [13], position=(1, 0, 0))),
        FakeObject(13, "Transform", tree=transform(3, 12, [], position=(0, 2, 0))),
        FakeObject(21, "MeshFilter", tree={"m_GameObject": {"m_PathID": 3}, "m_Mesh": {"m_PathID": 99}}),
        FakeObject(22, "MeshRenderer", tree={"m_GameObject": {"m_PathID": 3}, "m_Enabled": 0,
                                             "m_Materials": [{"m_PathID": 7}, {"m_PathID": 8}]}),
    ]
    nodes = {node.path: node for node in Prefab(objects).nodes(11)}
    assert list(nodes) == ["Card_Play_Ally", "Card_Play_Ally/RootObject", "Card_Play_Ally/RootObject/Mesh"]
    mesh = nodes["Card_Play_Ally/RootObject/Mesh"]
    assert (mesh.mesh, mesh.materials, mesh.active, mesh.renderer_enabled) == (99, [7, 8], False, False)
    matrix = np.array(mesh.matrix).reshape(4, 4).T  # column-major
    assert matrix[:3, 3].tolist() == [-1, 2, 0]  # the root's own offset is left out, X is mirrored
    assert nodes["Card_Play_Ally"].matrix == np.eye(4).reshape(-1).tolist()


PREFABS = "essential_base_global-prefab-0.unity3d"
MESHES = "essential_base_global-mesh-0.unity3d"
MATERIALS = "essential_base_global-material-0.unity3d"
TEXTURES = "essential_base_global-texture-0.unity3d"


def material(path_id: int, name: str, textures: dict[str, int]) -> FakeObject:
    tree = {
        "m_Name": name, "m_Shader": {"m_PathID": 500}, "m_ValidKeywords": [], "m_CustomRenderQueue": -1,
        "m_SavedProperties": {
            "m_TexEnvs": [[slot, {"m_Texture": {"m_PathID": pid}, "m_Scale": {"x": 1, "y": 1},
                                  "m_Offset": {"x": 0, "y": 0}}] for slot, pid in textures.items()],
            "m_Floats": [["_Cutoff", 0.5]], "m_Ints": [], "m_Colors": [],
        },
    }
    return FakeObject(path_id, "Material", name, tree)


def actor_client() -> FakeClient:
    return FakeClient({
        PREFABS: [
            FakeObject(1, "GameObject", tree={"m_Name": "Card_Play_Ally", "m_IsActive": 1}),
            FakeObject(2, "GameObject", tree={"m_Name": "RootObject", "m_IsActive": 1}),
            FakeObject(3, "GameObject", tree={"m_Name": "Mesh", "m_IsActive": 1}),
            FakeObject(4, "GameObject", tree={"m_Name": "Quad", "m_IsActive": 1}),
            FakeObject(11, "Transform", tree=transform(1, 0, [12])),
            FakeObject(12, "Transform", tree=transform(2, 11, [13, 14])),
            FakeObject(13, "Transform", tree=transform(3, 12, [])),
            FakeObject(14, "Transform", tree=transform(4, 12, [])),
            FakeObject(21, "MeshFilter", tree={"m_GameObject": {"m_PathID": 3}, "m_Mesh": {"m_PathID": 99}}),
            FakeObject(22, "MeshRenderer", tree={"m_GameObject": {"m_PathID": 3}, "m_Enabled": 1,
                                                 "m_Materials": [{"m_PathID": 7}, {"m_PathID": 8}]}),
            FakeObject(23, "MeshFilter", tree={"m_GameObject": {"m_PathID": 4}, "m_Mesh": {"m_PathID": 10210}}),
            FakeObject(24, "MeshRenderer", tree={"m_GameObject": {"m_PathID": 4}, "m_Enabled": 0,
                                                 "m_Materials": [{"m_PathID": 7}]}),
        ],
        MESHES: [FakeObject(99, "Mesh", "Card_InPlay_Ally_mesh", data=object())],
        MATERIALS: [material(7, "Portrait InPlay", {"_MainTex": 600, "_SecondTex": 0, "_Mask": 601}),
                    material(8, "Frame InPlay", {"_MainTex": 600}),
                    material(9, "Frame Gold", {"_MainTex": 600})],
        TEXTURES: [texture(600, "GenFX_Card_InPlay_AllyFrame", Image.new("RGBA", (8, 8), "gray"))],
    })


def actor_index() -> ObjectIndex:
    return ObjectIndex([
        Row(PREFABS, "Prefab", "Card_Play_Ally", 11, 0, 0, ""),
        Row(MESHES, "Mesh", "Card_InPlay_Ally_mesh", 99, 0, 0, ""),
        Row(MATERIALS, "Material", "Portrait InPlay", 7, 0, 0, ""),
        Row(MATERIALS, "Material", "Frame InPlay", 8, 0, 0, ""),
        Row(MATERIALS, "Material", "Frame Gold", 9, 0, 0, ""),
        Row(MATERIALS, "Shader", "Custom/Card/UnlitTexture", 500, 0, 0, ""),
        Row(TEXTURES, "Texture2D", "GenFX_Card_InPlay_AllyFrame", 600, 8, 8, ""),
    ])


@pytest.fixture
def exporter(tmp_path, monkeypatch):
    monkeypatch.setattr(model, "read_mesh", lambda mesh: QUAD)
    return ModelExporter(actor_client(), actor_index(), tmp_path, write_if_changed, lossless_webp)


def test_a_model_exports_its_nodes_and_records_what_it_could_not(exporter, tmp_path):
    result = exporter.model(ModelSpec("minion.frame", "Card_Play_Ally", ("RootObject/*",), anchors=("RootObject",)))
    assert result["prefab"] == f"{PREFABS}:Card_Play_Ally"
    [node] = result["nodes"]
    assert node["path"] == "Card_Play_Ally/RootObject/Mesh"
    assert node["mesh"]["source"] == f"{MESHES}:Card_InPlay_Ally_mesh"
    assert [m["source"] for m in node["materials"]] == [f"{MATERIALS}:Portrait InPlay", f"{MATERIALS}:Frame InPlay"]
    assert result["skipped"] == [{"path": "Card_Play_Ally/RootObject/Quad", "mesh": "10210"}]
    assert [a["path"] for a in result["anchors"]] == ["Card_Play_Ally/RootObject"]
    gltf, _ = read_glb((tmp_path / node["mesh"]["file"]).read_bytes())
    assert [m["name"] for m in gltf["materials"]] == ["Portrait InPlay", "Frame InPlay"]


def test_material_slots_name_their_file_or_say_why_not(exporter, tmp_path):
    result = exporter.model(ModelSpec("minion.frame", "Card_Play_Ally", ("RootObject/Mesh",)))
    portrait = json.loads((tmp_path / result["nodes"][0]["materials"][0]["file"]).read_text(encoding="utf-8"))
    assert portrait["shader"] == "Custom/Card/UnlitTexture"
    assert portrait["floats"] == {"_Cutoff": 0.5}
    slots = portrait["textures"]
    assert slots["_MainTex"]["source"] == f"{TEXTURES}:GenFX_Card_InPlay_AllyFrame"
    assert (slots["_MainTex"]["w"], slots["_MainTex"]["h"]) == (8, 8)
    assert slots["_SecondTex"]["empty"] is True
    assert slots["_Mask"]["missing"] == "601"
    assert (tmp_path / slots["_MainTex"]["file"]).is_file()


def test_a_golden_variant_takes_its_materials_by_name(exporter, tmp_path):
    normal = exporter.model(ModelSpec("minion.frame", "Card_Play_Ally", ("RootObject/Mesh",)))
    golden = exporter.model(ModelSpec("minion.frame.golden", "Card_Play_Ally", ("RootObject/Mesh",),
                                      materials=("Portrait InPlay", "Frame Gold")))
    assert golden["nodes"][0]["materials"][1]["source"] == f"{MATERIALS}:Frame Gold"
    assert golden["nodes"][0]["mesh"]["file"] != normal["nodes"][0]["mesh"]["file"]
    gltf, _ = read_glb((tmp_path / golden["nodes"][0]["mesh"]["file"]).read_bytes())
    assert [m["name"] for m in gltf["materials"]] == ["Portrait InPlay", "Frame Gold"]


def test_a_spec_matching_no_mesh_node_is_an_error(exporter):
    with pytest.raises(LookupError):
        exporter.model(ModelSpec("minion.frame", "Card_Play_Ally", ("Nowhere/*",)))


class FakeHandler:
    """MeshHandler as UnityPy fills it: indices of each submesh relative to that submesh's baseVertex."""

    def __init__(self, mesh) -> None:
        self.m_VertexCount = 6
        self.m_Vertices = [0.0] * 18
        self.m_Normals = self.m_Tangents = self.m_UV1 = self.m_Colors = []
        self.m_UV0 = [0.0] * 12

    def process(self) -> None:
        pass

    def get_triangles(self):
        return [[(0, 1, 2)], [(0, 1, 2)]]


def test_each_submesh_starts_at_its_base_vertex(monkeypatch):
    monkeypatch.setattr(model, "MeshHandler", FakeHandler)
    mesh = SimpleNamespace(m_Name="Split", m_SubMeshes=[SimpleNamespace(baseVertex=0), SimpleNamespace(baseVertex=3)])
    data = model.read_mesh(mesh)
    assert data.triangles == [[(0, 1, 2)], [(3, 4, 5)]]
    gltf, blob = read_glb(mesh_glb(data, ["A", "B"]))
    assert accessor(gltf, blob, gltf["meshes"][0]["primitives"][1]["indices"]).tolist() == [3, 5, 4]


class OnlySecondUvHandler(FakeHandler):
    def process(self) -> None:
        self.m_UV1, self.m_UV0 = self.m_UV0, []


def test_a_mesh_with_only_uv1_keeps_its_channel_number(monkeypatch):
    """glTF numbers TEXCOORD from 0, the scene (P2b) writes uv1: `uv_channels` says which Unity channel `uvs` holds."""
    monkeypatch.setattr(model, "MeshHandler", OnlySecondUvHandler)
    mesh = SimpleNamespace(m_Name="Fx", m_SubMeshes=[SimpleNamespace(baseVertex=0), SimpleNamespace(baseVertex=0)])
    data = model.read_mesh(mesh)
    assert len(data.uvs) == 1 and data.uv_channels == [1]
