"""Prefabs walk into Unity-space nodes over one pool; premium materials come from PremiumMaterialSwitcher."""

import numpy as np
from fakes import FakeUnity, minion

from hp_assets.manifest import lossless_webp, sha256_hex
from hp_assets.scene.export import Part, Pool, PrefabWalker


def walk(part: Part, tmp_path):
    unity = FakeUnity()
    root, _ = minion(unity)
    pool = Pool(unity, lambda shader: unity.name_of(shader), tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], part)
    return instance, pool


def node(instance, path):
    return next(n for n in instance.nodes if n["path"] == path)


def test_actor_nodes_are_relative_to_the_root_in_unity_space(tmp_path):
    instance, _ = walk(Part("Card_Play_Ally", hidden=("Highlight",)), tmp_path)
    assert [t["path"] for t in instance.transforms] == [
        "Card_Play_Ally", "Card_Play_Ally/RootObject", "Card_Play_Ally/RootObject/Mesh", "Card_Play_Ally/Highlight",
        "Card_Play_Ally/TauntSpot"]
    assert [t["parent"] for t in instance.transforms] == [-1, 0, 1, 0, 0]
    mesh = node(instance, "Card_Play_Ally/RootObject/Mesh")
    matrix = np.array(mesh["m"]).reshape(4, 4).T  # column-major
    # root replaced by identity; RootObject scales 2 and lifts 0.1; Mesh sits 1 unit along x (2 after the scale)
    assert np.allclose(matrix[:3, 3], [2.0, 0.1, 0.0]) and np.allclose(np.diag(matrix)[:3], [2.0, 2.0, 2.0])
    assert mesh["visible"] and mesh["t"] == 2


def test_code_hidden_and_inactive_nodes_are_kept_but_not_visible(tmp_path):
    instance, _ = walk(Part("Card_Play_Ally", hidden=("Highlight",)), tmp_path)
    assert not node(instance, "Card_Play_Ally/Highlight")["visible"]
    assert not node(instance, "Card_Play_Ally/TauntSpot")["visible"]


def test_a_board_keeps_its_root_transform(tmp_path):
    instance, _ = walk(Part("Card_Play_Ally", root_identity=False), tmp_path)
    matrix = np.array(node(instance, "Card_Play_Ally/RootObject/Mesh")["m"]).reshape(4, 4).T
    assert np.allclose(matrix[:3, 3], [7.0, 0.1, 0.0])


def test_premium_switcher_lists_the_golden_material_or_applies_it(tmp_path):
    regular, _ = walk(Part("Card_Play_Ally"), tmp_path)
    mesh = node(regular, "Card_Play_Ally/RootObject/Mesh")
    portrait_id, frame_id = mesh["mats"]
    assert mesh["premium"][0] is None and mesh["premium"][1] != frame_id
    golden, golden_pool = walk(Part("Card_Play_Ally", premium=True), tmp_path)
    golden_mesh = node(golden, "Card_Play_Ally/RootObject/Mesh")
    assert golden_mesh["mats"][0] == portrait_id and golden_mesh["mats"][1] == mesh["premium"][1]
    assert "premium" not in golden_mesh
    gold = next(m for m in golden_pool.section()["materials"] if m["id"] == golden_mesh["mats"][1])
    assert gold["name"] == "AllyFrameGold"


def test_pool_writes_each_object_once_with_its_hash(tmp_path):
    _, pool = walk(Part("Card_Play_Ally"), tmp_path)
    section = pool.section()
    textures = {t["name"]: t for t in section["textures"]}
    assert set(textures) == {"GenFX_Card_InHand_BannerAtlas", "GenFX_Card_InPlay_AllyFrame",
                             "GenFX_Card_InPlay_AllyFrame_Gold"}
    frame = textures["GenFX_Card_InPlay_AllyFrame"]
    data = (tmp_path / frame["file"]).read_bytes()
    assert frame["file"].startswith("scene/tex/") and frame["sha256"] == sha256_hex(data)
    assert (frame["w"], frame["h"], frame["wrap"], frame["mipBias"]) == (8, 8, [1, 0], -0.5)
    portrait = next(m for m in section["materials"] if m["name"] == "Portrait InPlay")
    assert portrait["emptyTex"] == ["_MainTex"] and set(portrait["tex"]) == {"_SecondTex"}
    assert portrait["shader"] == "Custom/Card/UnlitTexture" and portrait["floats"] == {"_LightingBlend": 1.0}
    assert len(section["meshes"]) == 3


def test_mesh_binary_holds_channels_then_submesh_indices(tmp_path):
    _, pool = walk(Part("Card_Play_Ally"), tmp_path)
    mesh = next(m for m in pool.section()["meshes"] if m["name"] == "Card_InPlay_Ally_mesh")
    data = (tmp_path / mesh["file"]).read_bytes()
    positions = np.frombuffer(data, dtype="<f4", count=mesh["vcount"] * 3, offset=mesh["pos"][0]).reshape(-1, 3)
    assert positions.tolist()[1] == [1.0, 0.0, 0.0] and mesh["uv0"] == [48, 2] and "nrm" not in mesh
    (first, count0), (second, count1) = mesh["sub"]
    assert np.frombuffer(data, dtype="<u4", count=count1, offset=second).tolist() == [1, 3, 2]
    assert first == 48 + 4 * 2 * 4 and count0 == 3 and len(data) == second + 12


def test_behaviours_name_nodes_inside_the_prefab(tmp_path):
    instance, _ = walk(Part("Card_Play_Ally"), tmp_path)
    actor = next(b for b in instance.behaviours if b["class"] == "Actor")
    assert actor["fields"]["m_portraitMesh"] == {"node": "Card_Play_Ally/RootObject/Mesh"}
    assert actor["fields"]["m_portraitMatIdx"] == 0


def test_clips_a_behaviour_refers_to_are_collected(tmp_path):
    """A SpellState names the actor clip it plays (AllyInPlay_ReadyAttack in BIRTH): the clip is exported too."""
    unity = FakeUnity()
    root_go, root = unity.node("Card_Play_Ally_Friendly_Attack", None)
    clip = unity.add("AnimationClip", {"m_Name": "AllyInPlay_ReadyAttack"}, "AllyInPlay_ReadyAttack")
    unity.component(root_go, "MonoBehaviour", {"m_StateType": 1, "m_ExternalAnimatedObjects": [
        {"m_Target": 1, "m_AnimClip": {"m_FileID": 1, "m_PathID": clip}}]}, script="SpellState")
    pool = Pool(unity, lambda shader: None, tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Card_Play_Ally_Friendly_Attack"))
    state = next(b for b in instance.behaviours if b["class"] == "SpellState")
    assert state["fields"]["m_ExternalAnimatedObjects"][0]["m_AnimClip"] == {
        "ref": "fake_bundle.unity3d:AllyInPlay_ReadyAttack"}
    assert [unity.name_of(c) for c in instance.clips] == ["AllyInPlay_ReadyAttack"]
