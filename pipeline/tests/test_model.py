"""glTF export, Unity material properties and prefab node paths on data built in the test."""

import json
import struct

import numpy as np

from hp_assets.model import MeshData, Prefab, material_properties, mesh_glb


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


class Kind:
    def __init__(self, name):
        self.name = name


class Fake:
    def __init__(self, path_id, kind, tree):
        self.path_id, self.type, self.tree = path_id, Kind(kind), tree

    def read_typetree(self):
        return self.tree


def transform(go, father, children, position=(0, 0, 0), rotation=(0, 0, 0, 1)):
    x, y, z, w = rotation
    return {"m_GameObject": {"m_PathID": go}, "m_Father": {"m_PathID": father},
            "m_Children": [{"m_PathID": c} for c in children],
            "m_LocalPosition": dict(zip("xyz", position, strict=True)),
            "m_LocalRotation": {"x": x, "y": y, "z": z, "w": w}, "m_LocalScale": {"x": 1, "y": 1, "z": 1}}


def test_prefab_nodes_carry_paths_meshes_materials_and_mirrored_matrices():
    objects = [
        Fake(1, "GameObject", {"m_Name": "Card_Play_Ally", "m_IsActive": 1}),
        Fake(2, "GameObject", {"m_Name": "RootObject", "m_IsActive": 1}),
        Fake(3, "GameObject", {"m_Name": "Mesh", "m_IsActive": 0}),
        Fake(11, "Transform", transform(1, 0, [12], position=(5, 5, 5))),
        Fake(12, "Transform", transform(2, 11, [13], position=(1, 0, 0))),
        Fake(13, "Transform", transform(3, 12, [], position=(0, 2, 0))),
        Fake(21, "MeshFilter", {"m_GameObject": {"m_PathID": 3}, "m_Mesh": {"m_PathID": 99}}),
        Fake(22, "MeshRenderer", {"m_GameObject": {"m_PathID": 3}, "m_Enabled": 0,
                                  "m_Materials": [{"m_PathID": 7}, {"m_PathID": 8}]}),
    ]
    nodes = {node.path: node for node in Prefab(objects, 11).nodes()}
    assert list(nodes) == ["Card_Play_Ally", "Card_Play_Ally/RootObject", "Card_Play_Ally/RootObject/Mesh"]
    mesh = nodes["Card_Play_Ally/RootObject/Mesh"]
    assert (mesh.mesh, mesh.materials, mesh.active, mesh.renderer_enabled) == (99, [7, 8], False, False)
    matrix = np.array(mesh.matrix).reshape(4, 4).T  # column-major
    assert matrix[:3, 3].tolist() == [-1, 2, 0]  # the root's own offset is left out, X is mirrored
    assert nodes["Card_Play_Ally"].matrix == np.eye(4).reshape(-1).tolist()
