"""`verify` checks the scene section: files and hashes, mesh binaries against their layout, every id referenced,
client-only sources, FSM parameters and textures that did not decode."""

import json

import pytest
from PIL import Image
from scene_fakes import CLIP, LAYOUT, scene_pack

from hp_assets.manifest import lossy_webp, sha256_hex
from hp_assets.scene.build import clip_files, document
from hp_assets.scene.meshpack import mesh_pack
from hp_assets.scene.verify import check_scene
from hp_assets.verify import Check


def problems_of(root, section, build=None) -> tuple[list[str], dict]:
    check = Check(root)
    summary = check_scene(check, section, build)
    return check.problems, summary


def rewrite(root, section, scene=None, **documents) -> None:
    """Writes changed scene documents and the clip files that follow from them, as the build does."""
    if scene is not None:
        section.update(document(root, "scene", scene))
    for name, payload in documents.items():
        section[name] = document(root, name, payload)

    def read(entry):
        return json.loads((root / entry["file"]).read_text(encoding="utf-8"))

    section["clipFiles"] = clip_files(root, read(section), read(section["clips"]).get("clips", {}),
                                      read(section["fsm"]).get("fsms", {}))


def test_a_consistent_scene_passes_and_lists_every_file(tmp_path):
    section, _ = scene_pack(tmp_path)
    check = Check(tmp_path)
    summary = check_scene(check, section)
    assert check.problems == []
    assert summary == {"sceneNodes": 12, "sceneMeshes": 3, "sceneMaterials": 3, "sceneTextures": 3, "clips": 1,
                       "emptyClips": [], "curvesWithoutKeys": 0, "clipFiles": 2, "fsms": 1, "animators": 0,
                       "animatorStates": 0, "statePoses": 0, "mecanimClips": 0, "nodesWithFewerMaterials": 0,
                       "layoutCodeRecheck": False, "portraits": 0, "meshPack": 0, "effects": 0, "supers": 0,
                       "particleSystems": 0,
                       "particleTextures": 0, "particleTextureBytes": 0, "particleMeshes": 0, "particlesBytes": 34}
    files = {path.relative_to(tmp_path).as_posix() for path in tmp_path.rglob("*") if path.is_file()}
    assert check.listed == files  # the pack's "unlisted file" rule then covers scene/


def test_missing_section_and_changed_files_are_reported(tmp_path):
    assert problems_of(tmp_path, None)[0] == ["scene section is missing"]
    section, scene = scene_pack(tmp_path)
    texture = scene["textures"][0]
    (tmp_path / texture["file"]).write_bytes(b"not the texture")
    problems = problems_of(tmp_path, section)[0]
    assert f"scene texture {texture['id']}: sha256 of {texture['file']} does not match" in problems


def test_a_mesh_index_past_the_vertices_is_reported(tmp_path):
    section, scene = scene_pack(tmp_path)
    mesh = scene["meshes"][0]
    data = bytearray((tmp_path / mesh["file"]).read_bytes())
    offset = mesh["sub"][0][0]
    data[offset : offset + 4] = (99).to_bytes(4, "little")
    (tmp_path / mesh["file"]).write_bytes(bytes(data))
    mesh["sha256"] = sha256_hex(bytes(data))
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene mesh {mesh['id']}: submesh 0 has indices past {mesh['vcount']} vertices or a broken triangle"]


def test_dangling_ids_are_reported(tmp_path):
    section, scene = scene_pack(tmp_path)
    actor = scene["actors"]["minion"]
    actor["nodes"][0]["mesh"] = "nope"
    actor["animations"][0]["clips"] = ["Missing_Clip"]
    actor["animations"][0]["default"] = "Missing_Default"
    actor["fsm"] = ["actor:minion|nowhere"]
    scene["spells"]["taunt"]["fsm"] = ["spell:taunt|elsewhere"]
    rewrite(tmp_path, section, scene)
    problems = "\n".join(problems_of(tmp_path, section)[0])
    assert "mesh 'nope' is not in scene.meshes" in problems
    assert "clip 'Missing_Clip' is not in clips.json" in problems
    assert "clip 'Missing_Default' is not in clips.json" in problems
    assert "scene.actors.minion: FSM 'actor:minion|nowhere' is not in fsm.json" in problems
    assert "scene.spells.taunt: FSM 'spell:taunt|elsewhere' is not in fsm.json" in problems


@pytest.mark.parametrize("source", ["hsjson:art/512x/BGS_004", "derived:minion.frame", "wiki:attack.png",
                                    "mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh+X"])
def test_only_client_objects_are_scene_sources(tmp_path, source):
    section, scene = scene_pack(tmp_path)
    scene["textures"][0]["source"] = source
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene texture {scene['textures'][0]['id']}: source {source!r} is not a client object"]


def test_textures_that_did_not_decode_and_missing_slots_fail(tmp_path):
    section, scene = scene_pack(tmp_path)
    texture = scene["textures"][0]
    (tmp_path / texture.pop("file")).unlink()
    del texture["sha256"]
    texture["error"] = "NotImplementedError: format 99"
    scene["materials"][0]["missingTex"] = ["_MaskTex"]
    rewrite(tmp_path, section, scene)
    problems = problems_of(tmp_path, section)[0]
    assert f"scene texture {texture['id']}: not decoded (NotImplementedError: format 99)" in problems
    assert f"scene material {scene['materials'][0]['id']}: textures of ['_MaskTex'] could not be read" in problems


def make_lossy(root, texture: dict, quality: int | None = 90) -> None:
    """The texture's file as lossy WebP; `quality` is what scene.json then says (None: nothing)."""
    with Image.open(root / texture["file"]) as image:
        data = lossy_webp(image.convert("RGBA"), 90)
    (root / texture["file"]).write_bytes(data)
    texture["sha256"] = sha256_hex(data)
    if quality is not None:
        texture["quality"] = quality


def test_a_lossy_texture_says_its_quality_and_a_lossless_one_says_none(tmp_path):
    section, scene = scene_pack(tmp_path)
    lossy, claimed = scene["textures"][0], scene["textures"][1]
    make_lossy(tmp_path, lossy, quality=None)
    claimed["quality"] = 90
    rewrite(tmp_path, section, scene)
    problems = problems_of(tmp_path, section)[0]
    assert f"scene texture {lossy['id']}: the file is lossy WebP, scene.json says lossless" in problems
    assert f"scene texture {claimed['id']}: the file is lossless WebP, scene.json says quality 90" in problems


def test_a_slot_a_shader_reads_as_data_takes_a_lossless_texture(tmp_path):
    section, scene = scene_pack(tmp_path)
    material = next(m for m in scene["materials"] if "_SecondTex" in m["tex"])
    texture = next(t for t in scene["textures"] if t["id"] == material["tex"]["_SecondTex"]["tex"])
    make_lossy(tmp_path, texture)
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == []  # a picture slot: lossy is the rule
    material["tex"]["_MaskTex"] = material["tex"].pop("_SecondTex")
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene material {material['id']} _MaskTex: texture {texture['id']!r} is lossy (quality 90), "
        f"{material['shader']} reads this slot as data: it takes the texture lossless"]


def test_a_colour_slot_its_shader_reads_as_data_takes_a_lossless_texture(tmp_path):
    """Review P2h m2: verify holds the pack to the same (shader, slot) exceptions as the pool."""
    section, scene = scene_pack(tmp_path)
    material = next(m for m in scene["materials"] if "_SecondTex" in m["tex"])
    texture = next(t for t in scene["textures"] if t["id"] == material["tex"]["_SecondTex"]["tex"])
    make_lossy(tmp_path, texture)
    material["shader"] = "FX/CommonFX"
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene material {material['id']} _SecondTex: texture {texture['id']!r} is lossy (quality 90), FX/CommonFX "
        "reads this slot as data: it takes the texture lossless"]


def test_a_lossy_texture_says_a_quality_from_the_floor(tmp_path):
    """QA P2h Q3: 90 -> 50 in the code passes the lossy/lossless rule; the floor of the pack does not let it."""
    section, scene = scene_pack(tmp_path)
    texture = scene["textures"][0]
    make_lossy(tmp_path, texture, quality=50)
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene texture {texture['id']}: quality 50 is under the pack's floor 85"]


def test_an_fsm_parameter_that_did_not_decode_fails(tmp_path):
    section, _ = scene_pack(tmp_path)
    fsm = {"fsms": {"spell:taunt|Card_Play_Ally": {"states": [{"name": "BirthState", "actions": [
        {"action": "SetVisibility", "params": {"visible": {"type": "FsmBool", "error": "buffer size is 0"}}}]}]}}}
    rewrite(tmp_path, section, fsm=fsm)
    assert problems_of(tmp_path, section)[0] == [
        "fsm spell:taunt|Card_Play_Ally BirthState SetVisibility.visible: buffer size is 0"]


def test_a_frame_attaches_to_a_known_actor_node(tmp_path):
    section, scene = scene_pack(tmp_path)
    scene["actors"]["minion.frame"] = {**scene["actors"]["minion"], "attach": {"actor": "minion", "node": "*/Mesh"}}
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == []
    scene["actors"]["minion.frame"]["attach"] = {"actor": "hero", "node": "*/Mesh"}
    scene["actors"]["minion.gem"] = {**scene["actors"]["minion"], "attach": {"actor": "minion", "node": "Nope"}}
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == ["scene.actors.minion.frame: attaches to unknown actor 'hero'",
                                                 "scene.actors.minion.gem: no node 'Nope' in minion"]


def test_empty_clips_and_keyless_curves_are_counted_and_unsupported_clips_fail(tmp_path):
    """37.2: AllyInPlay_Frozen, Hero_FadeIn/Out have no curves; ENDTURN_NO_MORE_PLAYS and FX_WindFuryCurlsBurst each
    hold one curve without keys, as the client stores them; a compressed or Mecanim clip is not "empty"."""
    section, scene = scene_pack(tmp_path)
    scene["meshes"][0]["source"] = "unity default resources:Quad"  # the engine's built-in mesh ships with the client
    clips = {"clips": {
        CLIP: {"name": "AllyInPlay_ReadyAttack", "curves": [{"path": "", "keys": [{"t": 0}]}], "events": []},
        "AllyInPlay_Frozen.1": {"name": "AllyInPlay_Frozen", "curves": [], "events": []},
    }}
    rewrite(tmp_path, section, scene, clips=clips)
    problems, summary = problems_of(tmp_path, section)
    assert problems == [] and summary["emptyClips"] == ["AllyInPlay_Frozen"]
    clips["clips"][CLIP]["curves"].append({"path": "WindCurl2", "prop": "float", "keys": []})
    clips["clips"]["Fx.2"] = {"name": "Fx", "curves": [], "events": [], "unsupported": "Mecanim (muscle) curves"}
    rewrite(tmp_path, section, clips=clips)
    problems, summary = problems_of(tmp_path, section)
    assert problems == ["clip Fx.2 (Fx): Mecanim (muscle) curves not exported"]
    assert summary["curvesWithoutKeys"] == 1


def test_layout_needs_the_camera_and_the_play_zones_and_flags_code_of_another_build(tmp_path):
    section, _ = scene_pack(tmp_path)
    assert problems_of(tmp_path, section, "37.2.0.1")[1]["layoutCodeRecheck"] is False
    assert problems_of(tmp_path, section, "38.0.0.1")[1]["layoutCodeRecheck"] is True
    layout = json.loads(json.dumps(LAYOUT))
    del layout["camera"]["fov"]
    del layout["zones"]["Zone_Opposing_Play"]
    rewrite(tmp_path, section, layout=layout)
    problems = problems_of(tmp_path, section)[0]
    assert "scene layout camera lacks ['fov']" in problems
    assert "scene layout has no zone Zone_Opposing_Play" in problems


def test_references_that_were_not_followed_fail(tmp_path):
    """A CAB index that misses a bundle drops a mesh or a material silently; the scene lists those references."""
    section, scene = scene_pack(tmp_path)
    scene["unresolved"] = ["cab-0123abcd:4242"]
    rewrite(tmp_path, section, scene)
    problems = problems_of(tmp_path, section)[0]
    assert len(problems) == 1 and "references were not followed (['cab-0123abcd:4242'])" in problems[0]
    assert "delete .cache/cabs-<build>.json" in problems[0]


def animated(scene: dict, clips: dict) -> dict:
    """The combat board with one decoded Animator whose flip state ends in a pose; returns the animator."""
    path = scene["boards"]["combat"]["transforms"][0]["path"]
    animator = {"path": path, "controller": "Corner", "enabled": True, "parameters": [], "layers": [{
        "name": "Base Layer", "weight": 0.0, "blending": "override", "default": "Entry", "anyState": [],
        "states": [{"name": "Entry", "clip": None, "loop": True, "transitions": [{"to": "Flip", "conditions": []}]},
                   {"name": "Flip", "clip": CLIP, "loop": False, "transitions": [],
                    "pose": {path: {"p": [0.0, 0.0, 0.0]}}}]}]}
    scene["boards"]["combat"] = {**scene["boards"]["combat"], "animators": [animator]}
    clips["clips"][CLIP]["mecanim"] = True
    return animator


def clips_of(root, section) -> dict:
    return json.loads((root / section["clips"]["file"]).read_text(encoding="utf-8"))


def test_a_decoded_animator_passes_and_is_counted(tmp_path):
    section, scene = scene_pack(tmp_path)
    clips = clips_of(tmp_path, section)
    animated(scene, clips)
    rewrite(tmp_path, section, scene, clips=clips)
    problems, summary = problems_of(tmp_path, section)
    assert problems == []
    assert [summary[k] for k in ("animators", "animatorStates", "statePoses", "mecanimClips")] == [1, 2, 1, 1]


@pytest.mark.parametrize(("change", "problem"), [
    (lambda a: a["layers"][0]["states"][1].update(clip="Gone.1"), "Flip: clip 'Gone.1' is not in clips.json"),
    (lambda a: a["layers"][0]["states"][0]["transitions"][0].update(to="Nowhere"),
     "a transition leads to 'Nowhere', not a state"),
    (lambda a: a["layers"][0].update(default="Missing"), "default state 'Missing' is not a state of Base Layer"),
    (lambda a: a["layers"][0]["states"][1].update(pose={"Other/Node": {"active": True}}),
     "Flip: pose names 'Other/Node', not a node of the instance"),
    (lambda a: a.update(error="AnimatorOverrideController is not decoded"),
     "AnimatorOverrideController is not decoded"),
    (lambda a: a.pop("layers"), "controller Corner was not decoded"),
])
def test_animator_problems_are_reported(tmp_path, change, problem):
    section, scene = scene_pack(tmp_path)
    clips = clips_of(tmp_path, section)
    change(animated(scene, clips))
    rewrite(tmp_path, section, scene, clips=clips)
    problems = problems_of(tmp_path, section)[0]
    assert len(problems) == 1 and problems[0].startswith("scene.boards.combat animator ") and problem in problems[0]


@pytest.mark.parametrize(("field", "problem"), [
    ("error", "bindings cover 3 curves, the clip has 1"),
    ("unbound", "1 curves bind to unknown hashes"),
])
def test_a_mecanim_clip_that_did_not_decode_or_bind_fails(tmp_path, field, problem):
    section, _ = scene_pack(tmp_path)
    clips = clips_of(tmp_path, section)
    clips["clips"][CLIP][field] = ("bindings cover 3 curves, the clip has 1" if field == "error"
                                   else [{"pathHash": 7, "prop": "position"}])
    rewrite(tmp_path, section, clips=clips)
    problems = problems_of(tmp_path, section)[0]
    assert len(problems) == 1 and problem in problems[0]


def test_the_curves_of_nodes_the_client_renamed_are_let_through(tmp_path):
    section, _ = scene_pack(tmp_path)
    for name, count, found in (("Screech 1", 10, 0), ("Screech 1", 11, 1), ("Look", 10, 1)):
        clips = clips_of(tmp_path, section)
        clips["clips"][CLIP].update(name=name, unbound=[{"pathHash": 7, "prop": "position"}] * count)
        rewrite(tmp_path, section, clips=clips)
        assert len(problems_of(tmp_path, section)[0]) == found


def test_a_retexture_must_name_a_pool_texture_the_actor_uses(tmp_path):
    section, scene = scene_pack(tmp_path)
    actor = scene["actors"]["minion"]
    used = {t for n in actor["nodes"] for m in n["mats"] if m
            for t in (slot["tex"] for x in scene["materials"] if x["id"] == m for slot in x["tex"].values())}
    other = next(t["id"] for t in scene["textures"] if t["id"] not in used)
    actor["retexture"] = [{"tex": other, "replaces": sorted(used)[0], "from": "test"}]
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == []
    actor["retexture"] = [{"tex": "Absent.1", "replaces": other, "from": "test"}]
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        "scene.actors.minion: retexture 'Absent.1' is not in scene.textures",
        f"scene.actors.minion: retexture replaces {other!r}, which no material of it uses"]


def test_a_material_a_behaviour_names_by_id_is_in_the_pool(tmp_path):
    """P2i: HighlightState names its outline materials by pool id."""
    section, scene = scene_pack(tmp_path)
    actor = scene["actors"]["minion"]
    known = scene["materials"][0]["id"]
    actor["behaviours"] = [{"path": "Card_Play_Ally/Highlight", "class": "HighlightState", "fields": {
        "m_HighlightStates": [{"m_StateType": 10, "m_Material": {"material": known}},
                              {"m_StateType": 47, "m_Material": {"material": "Gone.1"}}]}}]
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        "scene.actors.minion Card_Play_Ally/Highlight HighlightState: material 'Gone.1' is not in scene.materials"]


def test_a_retexture_in_place_of_a_lossless_texture_is_lossless(tmp_path):
    """Review P2h m2: the texture the code swaps in takes the coding of the one it replaces."""
    section, scene = scene_pack(tmp_path)
    actor = scene["actors"]["minion"]
    used = {t for n in actor["nodes"] for m in n["mats"] if m
            for t in (slot["tex"] for x in scene["materials"] if x["id"] == m for slot in x["tex"].values())}
    other = next(t for t in scene["textures"] if t["id"] not in used)
    replaced = sorted(used)[0]
    make_lossy(tmp_path, other)
    actor["retexture"] = [{"tex": other["id"], "replaces": replaced, "from": "test"}]
    rewrite(tmp_path, section, scene)
    assert problems_of(tmp_path, section)[0] == [
        f"scene.actors.minion: retexture {other['id']!r} is lossy in place of the lossless {replaced!r}: it takes "
        "the coding of the texture it replaces"]


def test_an_fsm_parameter_with_an_error_fails_and_a_label_of_another_object_does_not(tmp_path):
    """Review P2d m7: whether a reference names a node of the owner is settled at build time (`ref`), where the
    object's type and hierarchy are known; verify fails only on the `error` the build leaves."""
    section, _ = scene_pack(tmp_path)
    action = {"action": "SetScale", "enabled": True, "params": {
        "gameObject": {"error": "fake_bundle.unity3d:Hidden is a node of the owner's prefab outside its paths"},
        "sound": "fake_bundle.unity3d:Mesh"}}  # a sound named like a node of the owner
    fsm = json.loads((tmp_path / section["fsm"]["file"]).read_text(encoding="utf-8"))
    fsm["fsms"]["board:combat|Card_Play_Ally"] = {"owner": "board:combat", "states": [
        {"name": "State 2", "actions": [action]}]}
    rewrite(tmp_path, section, fsm=fsm)
    assert problems_of(tmp_path, section)[0] == [
        "fsm board:combat|Card_Play_Ally State 2 SetScale.gameObject: fake_bundle.unity3d:Hidden is a node of the "
        "owner's prefab outside its paths"]


@pytest.mark.parametrize(("leaderboard", "problem"), [
    ({"tilePrefab": "Card_Play_Ally", "tileActor": "minion"}, None),
    ({"tilePrefab": "PlayerLeaderboardTeamSolo", "tileActor": "minion"}, "is the prefab 'Card_Play_Ally'"),
    ({"tilePrefab": "Card_Play_Ally", "tileActor": "leaderboard.tile"}, "is not an actor of the scene"),
])
def test_the_leaderboard_tile_actor_is_the_actor_of_its_prefab(tmp_path, leaderboard, problem):
    """QA P2d Q8: layout.code names the tile by prefab and by actor; verify keeps the two together."""
    section, _ = scene_pack(tmp_path)
    layout = json.loads((tmp_path / section["layout"]["file"]).read_text(encoding="utf-8"))
    layout["code"]["leaderboard"] = leaderboard
    rewrite(tmp_path, section, layout=layout)
    found = [p for p in problems_of(tmp_path, section)[0] if "tileActor" in p]
    if problem is None:
        assert found == []
    else:
        assert len(found) == 1 and problem in found[0]


def test_a_clip_file_that_differs_from_clips_json_fails(tmp_path):
    """Review P4e m6: the split clip files carry the same clips as clips.json, as their index lists them."""
    section, _ = scene_pack(tmp_path)
    index = json.loads((tmp_path / section["clipFiles"]["file"]).read_text(encoding="utf-8"))
    [(owner, item)] = [(o, i) for o, i in index["instances"].items() if o == "actors.minion"]
    body = json.loads((tmp_path / item["file"]).read_text(encoding="utf-8"))
    body["clips"][item["clips"][0]]["length"] = 9.0
    item.update(document(tmp_path, item["file"].removeprefix("scene/").removesuffix(".json"), body))
    section["clipFiles"] = document(tmp_path, "clips/index", index)
    assert problems_of(tmp_path, section)[0] == [
        f"scene.clipFiles {owner}: clips differ from clips.json: {item['clips'][:1]}"]


def test_an_instance_or_animator_without_its_clip_file_fails(tmp_path):
    """Review P2f m6, m9: a player reading the per-animator files must find every clip there: no entry, an entry
    nobody plays, an entry short of a clip."""
    section, _ = scene_pack(tmp_path)
    index = json.loads((tmp_path / section["clipFiles"]["file"]).read_text(encoding="utf-8"))
    del index["instances"]["spells.taunt"]
    index["animators"]["boards.combat|Nowhere"] = index["instances"]["actors.minion"]
    index["instances"]["actors.minion"] = {**index["instances"]["actors.minion"], "clips": []}
    section["clipFiles"] = document(tmp_path, "clips/index", index)
    problems = problems_of(tmp_path, section)[0]
    assert "scene.clipFiles: no instance entry for ['spells.taunt']" in problems
    assert "scene.clipFiles: animators entries no instance plays: ['boards.combat|Nowhere']" in problems
    assert "scene.clipFiles actors.minion: the index lists 0 clips, it plays 1" in problems


def test_the_meshes_file_holds_every_mesh_at_its_place_and_is_listed(tmp_path):
    section, scene = scene_pack(tmp_path)
    (tmp_path / "scene" / "meshes.00000000.bin").write_bytes(b"old")
    section["meshPack"] = mesh_pack(tmp_path, scene["meshes"])
    assert not (tmp_path / "scene" / "meshes.00000000.bin").exists()
    pack = (tmp_path / section["meshPack"]["file"]).read_bytes()
    for mesh in scene["meshes"]:
        at, length = section["meshPack"]["index"][mesh["file"]]
        assert pack[at:at + length] == (tmp_path / mesh["file"]).read_bytes()
    check = Check(tmp_path)
    summary = check_scene(check, section)
    assert check.problems == [] and summary["meshPack"] == 3
    assert section["meshPack"]["file"] in check.listed

    first = scene["meshes"][0]["file"]
    section["meshPack"]["index"][first] = [1, section["meshPack"]["index"][first][1]]
    place = f"scene.meshPack: {first} differs from its place in {section['meshPack']['file']}"
    assert place in problems_of(tmp_path, section)[0]
    del section["meshPack"]["index"][first]
    assert "scene.meshPack: index has 2 files, the scene 3" in problems_of(tmp_path, section)[0]
