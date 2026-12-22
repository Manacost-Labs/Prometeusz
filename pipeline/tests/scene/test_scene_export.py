"""Prefabs walk into Unity-space nodes over one pool; premium materials come from PremiumMaterialSwitcher."""

import io

import numpy as np
from PIL import Image
from scene_fakes import FakeUnity, clip_tree, minion, pptr

from hp_assets.manifest import lossless_webp, lossy_webp, sha256_hex, webp_lossy
from hp_assets.model import MeshData
from hp_assets.scene import particles
from hp_assets.scene.build import merged
from hp_assets.scene.export import (
    COLOR_SLOTS,
    DATA_IN_COLOR_SLOTS,
    FIELD_DEPTHS,
    TEXTURE_QUALITY,
    Part,
    Pool,
    PrefabWalker,
    fields,
    mesh_arrays,
    texture_webp,
)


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


def test_a_field_naming_a_component_names_its_node(tmp_path):
    unity = FakeUnity()
    root_go, root = unity.node("Tile", None)
    mesh_go, _ = unity.node("Mesh", root)
    renderer = unity.component(mesh_go, "MeshRenderer", {"m_Materials": [], "m_Enabled": 1})
    unity.component(root_go, "MonoBehaviour", {"m_portraitMesh": pptr(renderer), "m_Enabled": 1},
                    script="PlayerLeaderboardCard")
    pool = Pool(unity, lambda shader: unity.name_of(shader), tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Tile"))
    card = next(b for b in instance.behaviours if b["class"] == "PlayerLeaderboardCard")
    assert card["fields"]["m_portraitMesh"] == {"node": "Tile/Mesh"}


def test_the_outline_materials_of_a_highlight_state_go_into_the_pool(tmp_path):
    """P2i: the attacker's outline in Battlegrounds combat is the material of state 47 (HighlightAutoAttackingInPlay,
    video 842-880 s); the scene draws it, so HighlightState names its materials by pool id. Another behaviour's
    material stays a label."""
    unity = FakeUnity()
    shader = unity.add("Shader", {}, "Custom/Selection/Highlight")
    mask, lines = unity.texture("GenFX_Black32x32"), unity.texture("GenFX_Lines")
    red = unity.material("HighlightAutoAttackingInPlay", shader, {"_MainTex": mask, "_FlareTex": lines})
    yellow = unity.material("HighlightYellow", shader, {"_MainTex": mask, "_FlareTex": lines})
    root_go, root = unity.node("Card_Play_Ally", None)
    highlight_go, _ = unity.node("Highlight", root)
    unity.component(highlight_go, "MonoBehaviour", {"m_Enabled": 1, "m_HighlightStates": [
        {"m_StateType": 1, "m_Material": pptr(0)}, {"m_StateType": 10, "m_Material": pptr(yellow)},
        {"m_StateType": 47, "m_Material": pptr(red)}]}, script="HighlightState")
    unity.component(root_go, "MonoBehaviour", {"m_Enabled": 1, "m_PremiumMaterials": [pptr(yellow)]},
                    script="PremiumMaterialSwitcher")
    pool = Pool(unity, lambda obj: unity.name_of(obj), tmp_path, texture_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Card_Play_Ally"))
    states = next(b for b in instance.behaviours if b["class"] == "HighlightState")["fields"]["m_HighlightStates"]
    by_state = {state["m_StateType"]: state["m_Material"] for state in states}
    assert by_state == {1: None, 10: {"material": f"HighlightYellow.{yellow:08x}"},
                        47: {"material": f"HighlightAutoAttackingInPlay.{red:08x}"}}
    attacking = pool.entry("material", by_state[47]["material"])
    assert attacking["shader"] == "Custom/Selection/Highlight" and set(attacking["tex"]) == {"_MainTex", "_FlareTex"}
    assert "quality" not in pool.entry("texture", attacking["tex"]["_MainTex"]["tex"])  # the outline's mask (m2)
    switcher = next(b for b in instance.behaviours if b["class"] == "PremiumMaterialSwitcher")
    assert switcher["fields"]["m_PremiumMaterials"] == [{"ref": "fake_bundle.unity3d:HighlightYellow"}]


def test_a_render_to_texture_and_a_highlight_render_keep_their_fields_with_node_paths(tmp_path):
    """P2j: freeze's wipe is `Root/Offscreen` drawn from above into a texture that `PlaySurface_*` shows
    (RenderToTexture: its sizes, clip planes and clear colour, the nodes by path); an outline's silhouette takes its
    root and sizes from HighlightRender."""
    unity = FakeUnity()
    _, root = unity.node("Bacon_FreezeMinions_AE_OpponentSide", None)
    rtt_go, _ = unity.node("RenderTexture", root)
    offscreen_go, _ = unity.node("Offscreen", root)
    surface_go, _ = unity.node("PlaySurface_FullUV_Alpha_FriendlySide", root)
    unity.component(rtt_go, "MonoBehaviour", {
        "m_Enabled": 1, "m_ObjectToRender": pptr(offscreen_go), "m_RenderToObject": pptr(surface_go),
        "m_RenderMaterial": 0, "m_Resolution": 350, "m_Width": 13.96, "m_Height": 7.33, "m_NearClip": -0.54,
        "m_FarClip": 1.84, "m_ClearColor": {"r": 0.0, "g": 0.0, "b": 0.0, "a": 1.0}}, script="RenderToTexture")
    plane_go, _ = unity.node("Highlight_Card_Plane", root)
    unity.component(plane_go, "MonoBehaviour", {"m_Enabled": 1, "m_RootTransform": pptr(root),
                                                "m_SilouetteRenderSize": 1.0, "m_SilouetteClipSize": 1.0},
                    script="HighlightRender")
    pool = Pool(unity, lambda obj: unity.name_of(obj), tmp_path, texture_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Bacon_FreezeMinions_AE_OpponentSide"))
    rtt = next(b for b in instance.behaviours if b["class"] == "RenderToTexture")
    assert rtt["path"] == "Bacon_FreezeMinions_AE_OpponentSide/RenderTexture"
    assert rtt["fields"]["m_ObjectToRender"] == {"node": "Bacon_FreezeMinions_AE_OpponentSide/Offscreen"}
    assert rtt["fields"]["m_RenderToObject"] == {
        "node": "Bacon_FreezeMinions_AE_OpponentSide/PlaySurface_FullUV_Alpha_FriendlySide"}
    assert (rtt["fields"]["m_Resolution"], rtt["fields"]["m_Width"], rtt["fields"]["m_Height"]) == (350, 13.96, 7.33)
    silhouette = next(b for b in instance.behaviours if b["class"] == "HighlightRender")
    assert silhouette["fields"]["m_RootTransform"] == {"node": "Bacon_FreezeMinions_AE_OpponentSide"}
    assert silhouette["fields"]["m_SilouetteRenderSize"] == 1.0


def test_a_rotate_over_time_and_the_sigil_progress_spell_keep_their_fields(tmp_path):
    """P2k: the bought coin (37.2 `Bacon_Purchase_AE_CoinThrow/GameObjectContainer/Coin_mesh`) is turned every frame
    by RotateOverTime, which is not in its FSM; the Deity sigil's BaconTriggerProgressSpell says how its text reads."""
    unity = FakeUnity()
    _, root = unity.node("Bacon_Purchase_AE_CoinThrow", None)
    coin_go, _ = unity.node("Coin_mesh", root, rotation=(0.0, 0.0, 0.778645, 0.627464))
    unity.component(coin_go, "MonoBehaviour", {
        "m_Enabled": 1, "RotateSpeedX": 600.0, "RotateSpeedY": 100.0, "RotateSpeedZ": 100.0, "RandomStartX": 1,
        "RandomStartY": 1, "RandomStartZ": 0}, script="RotateOverTime")
    unity.component(coin_go, "MonoBehaviour", {"m_Enabled": 1, "Speed": 1.0}, script="SomethingElse")
    sigil_go, sigil = unity.node("Card_Play_Hero_Deity_Sigil", None)
    text_go, _ = unity.node("ProgressText", sigil)
    unity.component(sigil_go, "MonoBehaviour", {"m_Enabled": 1, "m_ProgressText": pptr(text_go), "m_StayUp": 0,
                                                "m_UseQuestProgressTags": 1}, script="BaconTriggerProgressSpell")
    pool = Pool(unity, lambda obj: unity.name_of(obj), tmp_path, texture_webp, read_mesh=unity.read_mesh)
    walker = PrefabWalker(unity, pool)
    coin = walker.walk(unity.file.objects[root], Part("Bacon_Purchase_AE_CoinThrow"))
    rotate = next(b for b in coin.behaviours if b["class"] == "RotateOverTime")
    assert rotate["path"] == "Bacon_Purchase_AE_CoinThrow/Coin_mesh" and rotate["enabled"]
    assert {k: v for k, v in rotate["fields"].items() if k != "m_Enabled"} == {
        "RotateSpeedX": 600.0, "RotateSpeedY": 100.0, "RotateSpeedZ": 100.0, "RandomStartX": 1, "RandomStartY": 1,
        "RandomStartZ": 0}
    assert "fields" not in next(b for b in coin.behaviours if b["class"] == "SomethingElse")
    spell = next(b for b in walker.walk(unity.file.objects[sigil], Part("Card_Play_Hero_Deity_Sigil")).behaviours
                 if b["class"] == "BaconTriggerProgressSpell")
    assert spell["fields"]["m_UseQuestProgressTags"] == 1 and spell["fields"]["m_StayUp"] == 0
    assert spell["fields"]["m_ProgressText"] == {"node": "Card_Play_Hero_Deity_Sigil/ProgressText"}


def test_a_part_that_does_not_animate_leaves_its_animators_out(tmp_path):
    """P2i: the deity sigil plays the hero trigger's controller, whose clips move nodes only that prefab has."""
    unity = FakeUnity()
    _, root = unity.node("Card_Play_Hero_Deity_Sigil", None)
    holder, _ = unity.node("RootObject", root)
    unity.component(holder, "Animator", {"m_Controller": pptr(0), "m_Enabled": 1})
    pool = Pool(unity, lambda shader: None, tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    walker = PrefabWalker(unity, pool)
    assert len(walker.walk(unity.file.objects[root], Part("Card_Play_Hero_Deity_Sigil")).animators) == 1
    assert walker.walk(unity.file.objects[root], Part("Card_Play_Hero_Deity_Sigil", animate=False)).animators == []


def test_clips_a_behaviour_refers_to_are_collected_by_id(tmp_path):
    """A SpellState names the actor clip it plays (AllyInPlay_ReadyAttack in BIRTH): exported and named by its id."""
    unity = FakeUnity()
    root_go, root = unity.node("Card_Play_Ally_Friendly_Attack", None)
    clip = unity.add("AnimationClip", clip_tree("AllyInPlay_ReadyAttack"), "AllyInPlay_ReadyAttack")
    unity.component(root_go, "MonoBehaviour", {"m_StateType": 1, "m_ExternalAnimatedObjects": [
        {"m_Target": 1, "m_AnimClip": {"m_FileID": 1, "m_PathID": clip}}]}, script="SpellState")
    pool = Pool(unity, lambda shader: None, tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Card_Play_Ally_Friendly_Attack"))
    state = next(b for b in instance.behaviours if b["class"] == "SpellState")
    clip_id = state["fields"]["m_ExternalAnimatedObjects"][0]["m_AnimClip"]["clip"]
    assert clip_id == f"AllyInPlay_ReadyAttack.{clip:08x}"
    assert pool.clips_json()[clip_id]["name"] == "AllyInPlay_ReadyAttack"
    assert pool.clips_json()[clip_id]["source"] == "fake_bundle.unity3d:AllyInPlay_ReadyAttack"


def test_clips_of_the_same_name_stay_apart(tmp_path):
    """FBX clips are all `Take 001`: two of them are two clips, each Animation keeps its own."""
    unity = FakeUnity()
    root_go, root = unity.node("Spell", None)
    child_go, _ = unity.node("Shards", root)
    first = unity.add("AnimationClip", clip_tree("Take 001", (0.0, 0.5)), "Take 001")
    second = unity.add("AnimationClip", clip_tree("Take 001", (0.0, 1.0)), "Take 001")
    for go, clip in ((root_go, first), (child_go, second)):
        unity.component(go, "Animation", {"m_Animations": [pptr(clip)], "m_Animation": pptr(clip),
                                          "m_PlayAutomatically": 0, "m_WrapMode": 0})
    pool = Pool(unity, lambda shader: None, tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Spell"))
    ids = [animation["default"] for animation in instance.animations]
    assert ids == [f"Take_001.{first:08x}", f"Take_001.{second:08x}"]
    assert [pool.clips_json()[i]["length"] for i in ids] == [0.5, 1.0]


def test_switched_on_nodes_show_even_with_the_renderer_off_and_only_keeps_their_subtree(tmp_path):
    """BaconBoard's table top and leaderboard frame: inactive GameObject or disabled renderer, on by the code."""
    unity = FakeUnity()
    shader = unity.add("Shader", {}, "Hero/Diffuse/Diffuse")
    plain = unity.material("Plain", shader, {"_MainTex": unity.texture("Plain_tex")})
    _, root = unity.node("Bacon_Wrapper", None)
    for name, active, enabled in (("TableTop", False, True), ("Bacon_Leaderboard_Frame", True, False),
                                  ("WoodPanels", True, True)):
        go, _ = unity.node(name, root, active=active)
        unity.renderer(go, unity.mesh(f"{name}_mesh", 1), [plain], enabled=enabled)
    pool = Pool(unity, lambda shader: None, tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    part = Part("Bacon_Wrapper", only=("TableTop", "Bacon_Leaderboard_Frame"),
                include_inactive=("TableTop", "Bacon_Leaderboard_Frame"), root_identity=False)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], part)
    assert {n["path"]: (n["visible"], n["enabled"]) for n in instance.nodes} == {
        "Bacon_Wrapper/TableTop": (True, True), "Bacon_Wrapper/Bacon_Leaderboard_Frame": (True, False)}
    assert {t["path"] for t in instance.transforms} >= {"Bacon_Wrapper/WoodPanels"}  # walked, not rendered


def test_mesh_arrays_take_p2s_read_mesh_with_base_vertices(tmp_path):
    data = MeshData(name="Quad", positions=np.zeros((6, 3), dtype=np.float32),
                    triangles=[[(0, 1, 2)], [(3, 4, 5)]], normals=None, uvs=[np.zeros((6, 2), dtype=np.float32)])
    arrays = mesh_arrays(data)
    assert arrays.count == 6 and set(arrays.channels) == {"pos", "uv0"}
    assert [s.tolist() for s in arrays.submeshes] == [[0, 1, 2], [3, 4, 5]]


def test_a_mesh_with_only_uv1_writes_uv1_not_uv0():
    """read_mesh drops absent channels from `uvs`; the scene keeps the Unity channel number (review m12)."""
    uv = np.ones((3, 2), dtype=np.float32)
    data = MeshData(name="Fx", positions=np.zeros((3, 3), dtype=np.float32), triangles=[[(0, 1, 2)]], uvs=[uv],
                    uv_channels=[1])
    assert set(mesh_arrays(data).channels) == {"pos", "uv1"}


def test_ids_of_different_objects_with_one_safe_name_get_a_suffix(tmp_path):
    pool = Pool(FakeUnity(), lambda shader: None, tmp_path, lossless_webp)
    assert pool.unique("mesh", "Quad", 0x1_0000_0001, ("a", 1)) == "Quad.00000001"
    assert pool.unique("mesh", "Quad", 0x2_0000_0001, ("b", 2)) == "Quad.00000001.1"
    assert pool.unique("mesh", "Quad", 0x1_0000_0001, ("a", 1)) == "Quad.00000001"


def test_a_visual_controller_keeps_its_states_actions_and_targets():
    """QA P2d Q6: the Confirm's states sit five levels down (collection, states, state, actions, action, override)."""
    unity = FakeUnity()
    tree = {"m_stateCollection": {"m_states": [{"m_name": "Inactive", "m_actions": [{"m_actionType": 1, "m_override": {
        "m_nestedReference": {"m_targetPath": "sharedMaterial"}, "m_valueAsset": "ButtonFloaty_Desaturate.mat:x"}}]}]}}
    kept = fields(unity, None, tree, {}, deepest=FIELD_DEPTHS["VisualController"])
    action = kept["m_stateCollection"]["m_states"][0]["m_actions"][0]
    assert action["m_override"]["m_valueAsset"] == "ButtonFloaty_Desaturate.mat:x"
    assert fields(unity, None, tree, {})["m_stateCollection"]["m_states"][0]["m_actions"] == ["…"]


def test_colour_slots_are_lossy_and_data_slots_lossless(tmp_path):
    """R6 finding 7: the pictures of colour slots as lossy WebP with their quality; a mask, a ramp, a flow or noise
    texture stays exact, and a texture a material reads as data stays lossless whichever material came first."""
    unity = FakeUnity()
    shader = unity.add("Shader", {}, "Hero/Diffuse/Diffuse")
    picture, mask, shared = unity.texture("Frame"), unity.texture("Frame_Mask"), unity.texture("Shared")
    first = unity.material("Frame", shader, {"_MainTex": picture, "_MaskTex": mask, "_SecondTex": shared})
    second = unity.material("Scroll", shader, {"_NoiseTex": shared})
    pool = Pool(unity, lambda shader: None, tmp_path, texture_webp)
    pool.material(unity.file.objects[first])
    entry = pool.entry("texture", f"Shared.{shared:08x}")
    assert entry["quality"] == TEXTURE_QUALITY and webp_lossy((tmp_path / entry["file"]).read_bytes())
    pool.material(unity.file.objects[second])
    textures = {t["name"]: t for t in pool.section()["textures"]}
    assert textures["Frame"]["quality"] == TEXTURE_QUALITY
    for name in ("Frame", "Frame_Mask", "Shared"):
        data = (tmp_path / textures[name]["file"]).read_bytes()
        assert webp_lossy(data) is ("quality" in textures[name]), name
        assert textures[name]["sha256"] == sha256_hex(data)
    assert "quality" not in textures["Frame_Mask"] and "quality" not in textures["Shared"]
    swapped = pool.texture(unity.file.objects[unity.texture("Card_Inhand_Generic")])  # a texture the code swaps in
    assert swapped["quality"] == TEXTURE_QUALITY
    assert set(COLOR_SLOTS) >= {"_MainTex", "_BaseMap"}  # the particles' main texture slots


def test_a_lossy_picture_keeps_the_colour_under_its_transparent_pixels(tmp_path):
    """P2h, found on the table: the anomaly frame (an opaque shader) and the golden cards' stat gems read the colour
    where alpha is 0; without `exact` libwebp flattens it."""
    unity = FakeUnity()
    y, x = np.indices((64, 64))
    rgb = np.stack([(x * 4) % 256, (y * 4) % 256, ((x // 8 + y // 8) % 2) * 200 + 30], axis=2).astype(np.uint8)
    texture = unity.texture("Anomalies_Atlas", size=(64, 64))
    unity.file.objects[texture].read().image = Image.fromarray(np.dstack([rgb, np.zeros((64, 64), np.uint8)]), "RGBA")
    entry = Pool(unity, lambda shader: None, tmp_path, texture_webp).texture(unity.file.objects[texture])
    with Image.open(tmp_path / entry["file"]) as image:
        rgba = np.asarray(image.convert("RGBA")).astype(int)
    assert entry["quality"] == TEXTURE_QUALITY and (rgba[..., 3] == 0).all()
    assert np.abs(rgba[..., :3] - rgb.astype(int)).mean() < 15  # flattened without `exact`: about 60


def test_a_colour_slot_a_shader_reads_as_data_keeps_its_texture_lossless(tmp_path):
    """Review P2h m2: the highlight's mask, the armor bar's ramp and CommonFX's noise sit in colour slots of their
    shaders; the same slot of another shader is a picture, and the texture both read stays lossless."""
    unity = FakeUnity()
    names = {}

    def shader(name):
        names[(shader_id := unity.add("Shader", {}, name))] = name
        return shader_id

    mask, noise, picture = unity.texture("EndTurnHighlightMask"), unity.texture("GenFX_Plasma2"), unity.texture("Glow")
    highlight = unity.material("HighlightGreenForEndTurnButton", shader("Custom/Selection/Highlight"),
                               {"_MainTex": mask})
    common = unity.material("Glow", shader("FX/CommonFX"), {"_MainTex": picture, "_SecondTex": noise})
    diffuse = unity.material("Plain", shader("Hero/Diffuse/Diffuse"), {"_MainTex": noise, "_SecondTex": mask})
    pool = Pool(unity, lambda obj: names[obj.path_id], tmp_path, texture_webp)
    for material in (diffuse, highlight, common):  # the picture reading comes first
        pool.material(unity.file.objects[material])
    textures = {t["name"]: t for t in pool.section()["textures"]}
    assert "quality" not in textures["EndTurnHighlightMask"] and "quality" not in textures["GenFX_Plasma2"]
    assert textures["Glow"]["quality"] == TEXTURE_QUALITY
    assert webp_lossy((tmp_path / textures["GenFX_Plasma2"]["file"]).read_bytes()) is False
    assert set(DATA_IN_COLOR_SLOTS) == {("Custom/Selection/Highlight", "_MainTex"),
                                        ("Custom/BaconLeaderboardArmor", "_MainTex"), ("FX/CommonFX", "_SecondTex")}


def test_the_pictures_of_the_scene_are_q90_and_the_particles_code_them_alike():
    """QA P2h Q3: q90 is what the pairs of P2h showed unseen (the table spans a 4K screen about x3.75); 50 would pass
    every other test. The particles' textures take the same coding, so a texture a particle shares with a mesh is
    one file whichever is walked first (review P2h m3)."""
    image = Image.fromarray(np.random.default_rng(3).integers(0, 256, (32, 32, 4), dtype=np.uint8), "RGBA")
    assert TEXTURE_QUALITY == 90 and particles.QUALITY == 90
    assert texture_webp(image) == lossy_webp(image, 90) == particles.particle_webp(image)
    assert texture_webp.quality == particles.particle_webp.quality == 90


def test_a_particle_texture_keeps_the_colour_under_its_transparent_pixels():
    """Review P2h m3: the particle shader multiplies the colour without the alpha (`One One`), so the colour where
    alpha is 0 reaches the screen; without `exact` libwebp flattens it (about 80 levels off)."""
    y, x = np.indices((64, 64))
    rgb = np.stack([(x * 4) % 256, (y * 4) % 256, ((x // 8 + y // 8) % 2) * 200 + 30], axis=2).astype(np.uint8)
    alpha = np.full((64, 64), 255, np.uint8)
    alpha[:, :32] = 0
    with Image.open(io.BytesIO(particles.particle_webp(Image.fromarray(np.dstack([rgb, alpha]), "RGBA")))) as image:
        rgba = np.asarray(image.convert("RGBA")).astype(int)
    assert np.array_equal(rgba[..., 3], alpha)
    assert np.abs(rgba[:, :32, :3] - rgb[:, :32].astype(int)).mean() < 15


def test_the_card_back_names_its_material_and_texture_by_pool_id(tmp_path):
    """P2l: CardBack's material goes on every card back mesh (the deck, the opponent's hand) and its texture is the
    picture: both join the pool; a texture of a behaviour not listed stays a label."""
    unity = FakeUnity()
    shader = unity.add("Shader", {}, "Uber/UberCardBack")
    picture = unity.texture("GenFX_Card_Back_Default_D")
    back = unity.material("Card_Back_Default", shader, {"_MainTex": picture})
    root_go, root = unity.node("Card_Back_Default", None)
    unity.component(root_go, "MonoBehaviour", {"m_Enabled": 1, "m_CardBackMaterial": pptr(back),
                                               "m_CardBackTexture": pptr(picture)}, script="CardBack")
    unity.component(root_go, "MonoBehaviour", {"m_Enabled": 1, "m_Texture": pptr(picture)}, script="Banner")
    pool = Pool(unity, lambda obj: unity.name_of(obj), tmp_path, texture_webp, read_mesh=unity.read_mesh)
    instance = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Card_Back_Default"))
    fields_ = next(b for b in instance.behaviours if b["class"] == "CardBack")["fields"]
    assert fields_["m_CardBackMaterial"] == {"material": f"Card_Back_Default.{back:08x}"}
    texture_id = fields_["m_CardBackTexture"]["texture"]
    assert pool.entry("texture", texture_id)["name"] == "GenFX_Card_Back_Default_D"
    banner = next(b for b in instance.behaviours if b["class"] == "Banner")["fields"]
    assert banner["m_Texture"] == {"ref": "fake_bundle.unity3d:GenFX_Card_Back_Default_D"}


def test_a_skinned_mesh_names_its_bones_and_keeps_its_file(tmp_path):
    """The flag of the Stormwind table: its bones are nodes below the mesh, and one is outside the kept part."""
    unity = FakeUnity()
    shader = unity.add("Shader", {}, "Custom/Card/UnlitTexture")
    cloth, mesh = unity.material("Flag", shader, {}), unity.mesh("Flag_mesh", 1)
    _, root = unity.node("STW_Flag", None)
    flag, first = unity.node("Flag_joint1", root)
    _, second = unity.node("Flag_joint2", first)
    unity.component(flag, "SkinnedMeshRenderer", {"m_Mesh": pptr(mesh), "m_Materials": [pptr(cloth)], "m_Enabled": 1,
                                                  "m_Bones": [pptr(first), pptr(second), pptr(999)]})
    skin = {"bind": [[1.0] * 16] * 3, "joints": [0] * 16, "weights": [1.0, 0.0, 0.0, 0.0] * 4}

    def pool(folder, read_skin):
        return Pool(unity, lambda obj: unity.name_of(obj), tmp_path / folder, lossless_webp,
                    read_mesh=unity.read_mesh, read_skin=read_skin)

    bent, plain = pool("a", lambda obj: skin), pool("b", lambda obj: None)
    instance = PrefabWalker(unity, bent).walk(unity.file.objects[root], Part("STW_Flag"))
    assert node(instance, "STW_Flag/Flag_joint1")["bones"] == [1, 2, None]
    assert merged([instance, instance]).nodes[1]["bones"] == [4, 5, None]
    PrefabWalker(unity, plain).walk(unity.file.objects[root], Part("STW_Flag"))
    (with_skin,), (without,) = bent.section()["meshes"], plain.section()["meshes"]
    assert with_skin.pop("skin") == skin and with_skin == without


def test_a_sprite_is_a_rectangle_of_its_texture(tmp_path):
    """A teammate's ping: the bubble is packed without its empty border, the picture is the code's to choose."""
    unity = FakeUnity()
    atlas = unity.texture("PingAtlas", size=(8, 4))
    bubble = unity.add("Sprite", {
        "m_Name": "Bubble", "m_Rect": {"x": 0, "y": 0, "width": 4, "height": 4}, "m_PixelsToUnits": 2.0,
        "m_Pivot": {"x": 0.5, "y": 0.5},
        "m_RD": {"texture": pptr(atlas), "textureRect": {"x": 4, "y": 0, "width": 3, "height": 4},
                 "textureRectOffset": {"x": 1, "y": 0}}}, "Bubble")
    _, root = unity.node("Ping", None)
    white = {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0}
    for name, picture in (("ChatBubbleSprite", pptr(bubble)), ("PingSprite", pptr(0))):
        child, _ = unity.node(name, root)
        unity.component(child, "SpriteRenderer", {"m_Sprite": picture, "m_Color": white, "m_FlipX": 0, "m_FlipY": 0,
                                                  "m_SortingOrder": 1, "m_Enabled": 1})
    pool = Pool(unity, lambda obj: unity.name_of(obj), tmp_path, texture_webp, read_mesh=unity.read_mesh)
    data = PrefabWalker(unity, pool).walk(unity.file.objects[root], Part("Ping")).json()
    first, second = data["sprites"]
    assert (first["path"], first["t"], first["sort"]) == ("Ping/ChatBubbleSprite", 1, [0, 1])
    assert second["sprite"] is None
    (sprite,) = pool.section()["sprites"]
    assert sprite["id"] == first["sprite"]
    assert sprite["rect"] == [-0.5, -1.0, 1.0, 1.0] and sprite["uv"] == [0.5, 0.0, 0.875, 1.0]
    assert pool.entry("texture", sprite["tex"])["name"] == "PingAtlas"
