"""The scene build on a synthetic client: boards of two parts, clips by id, a rebuild that rewrites nothing, and the
`python -m hp_assets.scene.build` command: exit 2 when the game runs (before, after the lock, during the build),
exit 1 without a pack or on a missing name, the live pack kept in every failure."""

import contextlib
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from scene_fakes import FakeUnity, activate, fake_client, flip_clip, pptr, scene_pack

from hp_assets import client as hs
from hp_assets import verify as pack_verify
from hp_assets.census import ObjectIndex, Row
from hp_assets.manifest import webp_lossy
from hp_assets.scene import build as scene_build
from hp_assets.scene.export import MissingObject
from hp_assets.scene.verify import check_scene
from hp_assets.verify import Check

BUILD = "37.2.0.1"


def build(tmp_path, spec_edit=lambda text: text, guard=hs.no_guard, log=None):
    unity = FakeUnity()
    rows, spec = fake_client(unity)
    spec_file = tmp_path / "scene.toml"
    spec_file.write_text(spec_edit(spec), encoding="utf-8")
    root = tmp_path / "pack"
    section = scene_build.build_scene(SimpleNamespace(build=BUILD), root, tmp_path / "cache", spec_file=spec_file,
                                      log=log or (lambda line: None), index=ObjectIndex(rows), guard=guard,
                                      unity=unity)
    return root, section


def read(root, section, name="file"):
    entry = section if name == "file" else section[name]
    return json.loads((root / entry["file"]).read_text(encoding="utf-8"))


def test_a_board_of_two_parts_keeps_each_parts_hierarchy(tmp_path):
    root, section = build(tmp_path)
    combat = read(root, section)["boards"]["combat"]
    paths = [t["path"] for t in combat["transforms"]]
    second = paths.index("Bacon_Wrapper")
    assert combat["transforms"][second]["parent"] == -1 and second == paths.index("Combat_Board/Surface") + 1
    table = next(n for n in combat["nodes"] if n["path"] == "Bacon_Wrapper/TableTop")
    assert combat["transforms"][table["t"]]["path"] == "Bacon_Wrapper/TableTop"
    assert combat["transforms"][combat["transforms"][table["t"]]["parent"]]["path"] == "Bacon_Wrapper"
    assert table["visible"] and not table["enabled"]  # inactive and disabled in the prefab, on by the code
    assert [n["path"] for n in combat["nodes"]] == ["Combat_Board/Surface", "Bacon_Wrapper/TableTop",
                                                    "Combat_Corners/BL_Corner/BL_ShopPhase",
                                                    "Combat_Corners/BL_Corner/BL_CombatPhase",
                                                    "Combat_Corners/PulseA/OnlyA"]


def test_the_scene_passes_verify_and_clips_are_told_apart(tmp_path):
    lines = []
    root, section = build(tmp_path, log=lines.append)
    check = Check(root)
    summary = check_scene(check, section, BUILD)
    assert check.problems == []
    assert summary["layoutCodeRecheck"] is True and any("recheck the rules for 37.2.0.1" in line for line in lines)
    scene, clips = read(root, section), read(root, section, "clips")
    actor_clips = scene["actors"]["minion"]["animations"][0]["clips"]
    spell_clip = scene["spells"]["taunt"]["animations"][0]["default"]
    assert [clips["clips"][c]["name"] for c in actor_clips] == ["AllyInPlay_ReadyAttack", "Take 001"]
    assert clips["clips"][spell_clip]["name"] == "Take 001" and spell_clip not in actor_clips
    state = next(b for b in scene["spells"]["taunt"]["behaviours"] if b["class"] == "SpellState")
    assert state["fields"]["m_ExternalAnimatedObjects"][0]["m_AnimClip"] == {"clip": actor_clips[0]}
    assert clips["clips"][clips["named"]["GameStart_HeroSocketIn_player"]]["length"] == 1.533
    counts = [summary[key] for key in ("animators", "animatorStates", "statePoses", "mecanimClips")]
    assert counts == [3, 8, 5, 2]
    layout = read(root, section, "layout")
    assert layout["zones"]["Zone_Friendly_Play"]["slotWidth"] == pytest.approx(12 * 0.92 / 7, abs=1e-6)
    assert layout["camera"]["fov"] == 34.87045 and layout["light"]["intensity"] == 0.3
    assert section["lighting"] == layout["light"]


def test_the_scene_lists_the_shader_of_every_material_in_shaders_json(tmp_path):
    """P2j: shaders.json beside scene.json; the fake client's shaders have no programs, and the code's shaders of
    shaders.toml are not in its index: listed as missing, nothing read, verify passes."""
    lines = []
    root, section = build(tmp_path, log=lines.append)
    document = read(root, section, "shaders")
    materials = read(root, section)["materials"]
    assert {m["shader"] for m in materials} - {None} == set(document["shaders"]) == {"Hero/Diffuse/Diffuse"}
    assert document["read"] == [] and "Custom/Selection/HighlightMaskBlend" in document["missing"]
    assert section["counts"]["shaders"] == len(document["shaders"]) and section["counts"]["shaderFormulas"] == 0
    check = Check(root)
    summary = check_scene(check, section, BUILD)
    assert check.problems == [] and summary["shaders"] == len(document["shaders"])


def quaternion_product(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def test_the_combat_corner_animator_gives_the_pose_of_its_flip_state(tmp_path):
    root, section = build(tmp_path)
    scene, clips = read(root, section), read(root, section, "clips")
    combat = scene["boards"]["combat"]
    animator = combat["animators"][0]
    assert animator["path"] == "Combat_Corners/BL_Corner" and animator["controller"] == "BL_Corner"
    assert animator["parameters"] == [{"name": "COMBAT", "type": "trigger", "default": False}]
    layer = animator["layers"][0]
    entry, flip = layer["states"]
    assert layer["default"] == entry["name"] == "Bacon_BL_Shop_Entry" and "pose" not in entry
    assert entry["transitions"][0]["to"] == "Bacon_BL_FlipToCombat"
    clip = clips["clips"][flip["clip"]]
    assert clip["name"] == "Bacon_BL_FlipToCombat" and clip["mecanim"] and "unbound" not in clip
    corner = flip["pose"]["Combat_Corners/BL_Corner"]
    assert corner == {"p": [-3.0, -0.07, -1.97], "euler": [-180.0, 0.0, 0.0], "r": [-1.0, 0.0, 0.0, 0.0]}
    assert flip["pose"]["Combat_Corners/BL_Corner/BL_CombatPhase"] == {"active": True}
    assert flip["pose"]["Combat_Corners/BL_Corner/BL_ShopPhase"] == {"active": False}
    # the flip stands the combat branch (turned 180 degrees about X in the prefab) upright
    branch = next(t for t in combat["transforms"] if t["path"].endswith("BL_CombatPhase"))
    world = quaternion_product(corner["r"], branch["r"])
    assert abs(world[3]) == pytest.approx(1.0) and world[:3] == pytest.approx([0.0, 0.0, 0.0], abs=1e-9)


def test_a_clip_two_animators_share_binds_under_each_and_poses_stay_in_their_subtree(tmp_path):
    root, section = build(tmp_path)
    scene, clips = read(root, section), read(root, section, "clips")
    animators = {a["path"]: a for a in scene["boards"]["combat"]["animators"]}
    shallow, deep = animators["Combat_Corners/PulseA"], animators["Combat_Corners/PulseB/Deeper"]
    clip = clips["clips"][shallow["layers"][0]["states"][0]["clip"]]
    assert clip["name"] == "Shared_Pulse" and "unbound" not in clip  # OnlyA binds under one, OnlyB under the other
    assert sorted(curve["path"] for curve in clip["curves"]) == ["", "OnlyA", "OnlyB"]
    pulse, loop, back = shallow["layers"][0]["states"]
    assert pulse["pose"] == {"Combat_Corners/PulseA": {"s": [2.0, 1.0, 1.0]},
                             "Combat_Corners/PulseA/OnlyA": {"active": True}}
    assert loop["loop"] and "pose" not in loop  # a looping state has no end
    assert back["speed"] == -1.0 and back["pose"] == {"Combat_Corners/PulseA": {"s": [1.0, 1.0, 1.0]},
                                                      "Combat_Corners/PulseA/OnlyA": {"active": False}}
    assert deep["layers"][0]["states"][0]["pose"] == {"Combat_Corners/PulseB/Deeper": {"s": [2.0, 1.0, 1.0]},
                                                      "Combat_Corners/PulseB/Deeper/OnlyB": {"active": True}}


def test_clips_are_split_by_animator_and_by_instance_with_an_index(tmp_path):
    """Review P4e m6: a player needing the corners' flip reads one small file, not the whole clips.json."""
    root, section = build(tmp_path)
    clips = read(root, section, "clips")["clips"]
    index = read(root, section, "clipFiles")
    corner = index["animators"]["boards.combat|Combat_Corners/BL_Corner"]
    assert corner["file"] == "scene/clips/boards.combat_Combat_Corners_BL_Corner.json"
    held = json.loads((root / corner["file"]).read_text(encoding="utf-8"))["clips"]
    assert [clips[c]["name"] for c in held] == ["Bacon_BL_FlipToCombat"] and held == {c: clips[c] for c in held}
    minion = index["instances"]["actors.minion"]
    assert {clips[c]["name"] for c in minion["clips"]} == {"AllyInPlay_ReadyAttack", "Take 001"}
    assert len(json.dumps(held)) < len(json.dumps(clips))
    files = {p.name for p in (root / "scene" / "clips").iterdir()}
    assert files == {"index.json", *(Path(i["file"]).name for kind in ("instances", "animators")
                                     for i in index[kind].values())}


def test_board_fsms_name_the_nodes_of_their_part(tmp_path):
    """A board of several parts: each part's FSM resolves its references through that part's own path ids."""
    root, section = build(tmp_path)
    combat = read(root, section)["boards"]["combat"]
    assert combat["fsm"] == ["board:combat|Combat_Corners/BL_Corner"]
    fsm = read(root, section, "fsm")["fsms"][combat["fsm"][0]]
    assert fsm["name"] == "Corner"
    [action] = fsm["states"][1]["actions"]
    assert action["action"] == "ActivateGameObject"
    assert action["params"] == {"gameObject": {"node": "Combat_Corners/BL_Corner/BL_CombatPhase"}, "activate": True}


def test_an_fsm_reference_to_a_node_its_prefab_export_left_out_is_an_error_and_a_sound_keeps_its_label(tmp_path):
    """Review P2d m7: a reference to a GameObject of the owner's own hierarchy outside the walked paths is an error
    (not a `<bundle>:<name>` label); a sound of the same bundle named like a node is a label as before."""
    unity = FakeUnity()
    rows, spec = fake_client(unity)
    corner_go = next(pid for pid, name in unity.names.items()
                     if name == "BL_Corner" and unity.file.objects[pid].type.name == "GameObject")
    corner = unity.trees[corner_go]["m_Component"][0]["component"]["m_PathID"]
    hidden, _ = unity.node("Hidden_Child", corner)
    sound = unity.add("AudioClip", {"m_Name": "BL_ShopPhase"}, "BL_ShopPhase")
    fsm = next(tree for pid, tree in unity.trees.items() if unity.classes.get(pid) == "PlayMakerFSM")
    fsm["fsm"]["states"] += [{"name": "HIDE", "transitions": [], "actionData": activate(hidden)},
                             {"name": "SOUND", "transitions": [], "actionData": activate(sound)}]
    spec_file = tmp_path / "scene.toml"
    spec_file.write_text(spec.replace('{ prefab = "Combat_Corners" }',
                                      '{ prefab = "Combat_Corners", exclude = ["Hidden_Child"] }'), encoding="utf-8")
    root = tmp_path / "pack"
    section = scene_build.build_scene(SimpleNamespace(build=BUILD), root, tmp_path / "cache", spec_file=spec_file,
                                      log=lambda line: None, index=ObjectIndex(rows), unity=unity)
    fsms = read(root, section, "fsm")["fsms"]
    states = {s["name"]: s for s in fsms["board:combat|Combat_Corners/BL_Corner"]["states"]}
    assert states["HIDE"]["actions"][0]["params"]["gameObject"] == {
        "error": "fake_bundle.unity3d:Hidden_Child is a node of the owner's prefab outside its paths"}
    assert states["SOUND"]["actions"][0]["params"]["gameObject"] == "fake_bundle.unity3d:BL_ShopPhase"
    check = Check(root)
    check_scene(check, section, BUILD)
    assert [p for p in check.problems if "fsm" in p] == [
        "fsm board:combat|Combat_Corners/BL_Corner HIDE ActivateGameObject.gameObject: fake_bundle.unity3d:"
        "Hidden_Child is a node of the owner's prefab outside its paths"]


def build_with(tmp_path, change):
    """`build` on the fake client after `change(unity)`."""
    unity = FakeUnity()
    rows, spec = fake_client(unity)
    change(unity)
    spec_file = tmp_path / "scene.toml"
    spec_file.write_text(spec, encoding="utf-8")
    root = tmp_path / "pack"
    return root, scene_build.build_scene(SimpleNamespace(build=BUILD), root, tmp_path / "cache", spec_file=spec_file,
                                         log=lambda line: None, index=ObjectIndex(rows), unity=unity)


def test_a_state_playing_a_looping_clip_has_no_pose(tmp_path):
    """QA P2d Q8: a state that does not loop but plays a clip that does has no end, so no pose."""
    def looping(unity):
        clip = next(tree for tree in unity.trees.values() if tree.get("m_Name") == "Shared_Pulse")
        clip["m_MuscleClip"]["m_LoopTime"] = 1

    root, section = build_with(tmp_path, looping)
    animators = {a["path"]: a for a in read(root, section)["boards"]["combat"]["animators"]}
    pulse = animators["Combat_Corners/PulseA"]["layers"][0]["states"][0]
    assert pulse["name"] == "Pulse" and not pulse["loop"] and "pose" not in pulse


def test_two_textures_of_the_replaced_name_on_the_actor_stop_the_build(tmp_path):
    """QA P2d Q8 (review P2d m5): retexture cannot tell which of two same-named textures the code swaps: exit 1."""
    def twin(unity):
        material = next(tree for tree in unity.trees.values() if tree.get("m_Name") == "Portrait InPlay")
        twin_texture = unity.texture("GenFX_Card_InPlay_AllyFrame", size=(8, 8))
        material["m_SavedProperties"]["m_TexEnvs"][1][1]["m_Texture"] = {"m_FileID": 0, "m_PathID": twin_texture}

    with pytest.raises(MissingObject, match="are all named GenFX_Card_InPlay_AllyFrame"):
        build_with(tmp_path, twin)


def test_a_card_frame_retexture_names_textures_of_the_pool(tmp_path):
    root, section = build(tmp_path)
    scene = read(root, section)
    textures = {t["id"]: t for t in scene["textures"]}
    [swap] = scene["actors"]["minion"]["retexture"]
    assert textures[swap["tex"]]["name"] == "Card_Frame_Neutral" and "file" in textures[swap["tex"]]
    assert textures[swap["replaces"]]["name"] == "GenFX_Card_InPlay_AllyFrame" and swap["from"] == "test"


def test_a_retexture_takes_the_coding_of_the_texture_it_replaces(tmp_path):
    """Review P2h m2: a picture slot's frame is swapped for a lossy picture; a texture a shader reads as data
    (here `_MaskTex`) is swapped for a lossless one."""
    root, section = build(tmp_path)
    textures = {t["id"]: t for t in read(root, section)["textures"]}
    [swap] = read(root, section)["actors"]["minion"]["retexture"]
    assert "quality" in textures[swap["tex"]] and "quality" in textures[swap["replaces"]]

    def mask(unity):
        material = next(tree for tree in unity.trees.values() if tree.get("m_Name") == "AllyFrame InPlay")
        material["m_SavedProperties"]["m_TexEnvs"][0][0] = "_MaskTex"

    (tmp_path / "mask").mkdir()
    root, section = build_with(tmp_path / "mask", mask)
    textures = {t["id"]: t for t in read(root, section)["textures"]}
    [swap] = read(root, section)["actors"]["minion"]["retexture"]
    assert "quality" not in textures[swap["replaces"]] and "quality" not in textures[swap["tex"]]
    assert webp_lossy((root / textures[swap["tex"]]["file"]).read_bytes()) is False


@pytest.mark.parametrize(("edit", "message"), [
    (('texture = "Card_Frame_Neutral"', 'texture = "Absent"'), "texture Absent of Card_Play_Ally is not in"),
    (('replaces = "GenFX_Card_InPlay_AllyFrame"', 'replaces = "Nope"'), "has no material with the texture Nope"),
])
def test_a_retexture_the_client_does_not_back_stops_the_build(tmp_path, edit, message):
    with pytest.raises(MissingObject, match=message):
        build(tmp_path, lambda text: text.replace(*edit))


def test_a_rebuild_rewrites_nothing(tmp_path):
    root, first = build(tmp_path)
    before = {p: (p.stat().st_mtime_ns, p.read_bytes()) for p in root.rglob("*") if p.is_file()}
    _, second = build(tmp_path)
    after = {p: (p.stat().st_mtime_ns, p.read_bytes()) for p in root.rglob("*") if p.is_file()}
    assert second == first and after == before


def test_the_guard_runs_between_prefabs_and_a_missing_name_stops_the_build(tmp_path):
    calls = []
    build(tmp_path, guard=lambda force=False: calls.append(force))
    assert len(calls) >= 8  # every board part, actor, spell, layout prefab and clip bundle
    with pytest.raises(MissingObject, match="GameStart_HeroSocketIn_player_v2"):
        build(tmp_path, spec_edit=lambda text: text.replace('"GameStart_HeroSocketIn_player"',
                                                            '"GameStart_HeroSocketIn_player_v2"'))


class Machine:
    """The CLI's world: the processes that run, the shared lock, and a scene build that writes a synthetic scene."""

    def __init__(self, monkeypatch, tmp_path) -> None:
        self.running: list[str] = []
        self.out = tmp_path / "hs-assets"
        self.live = self.out / BUILD
        self.live.mkdir(parents=True)
        self.manifest = {"schema": 1, "client": {"build": BUILD}, "created": "2026-12-06T00:00:00Z",
                         "images": {"a": 1}, "models": {"m": 1}, "flipbooks": {}, "art": {"count": 0}}
        (self.live / "manifest.json").write_text(json.dumps(self.manifest), encoding="utf-8")
        (self.live / "keep.bin").write_bytes(b"live file")
        self.on_build = lambda: None
        self.problems: list[str] = []
        self.calls: list[str] = []  # open_client, lock, build_scene: what the run reached
        monkeypatch.setattr(hs, "running_processes", lambda names=hs.GAME_PROCESSES: list(self.running))
        monkeypatch.setattr(hs, "open_client", self.open_client)
        monkeypatch.setattr(hs, "machine_lock", self.lock)
        monkeypatch.setattr(scene_build, "build_scene", self.build_scene)
        monkeypatch.setattr(pack_verify, "verify", lambda root, build, current=True: (list(self.problems), {}))
        self.on_lock = lambda: None

    def open_client(self, game):
        self.calls.append("open_client")
        return SimpleNamespace(build=BUILD)

    @contextlib.contextmanager
    def lock(self, log=print):
        self.calls.append("lock")
        self.on_lock()
        yield

    def build_scene(self, client, root, cache, jobs=4, log=print, guard=hs.no_guard):
        self.calls.append("build_scene")
        section, _ = scene_pack(root)
        self.on_build()
        guard()
        return {**section, "counts": {"nodes": 12}}

    def snapshot(self) -> dict:
        return {p.relative_to(self.out).as_posix(): p.read_bytes() for p in self.out.rglob("*") if p.is_file()}

    def run(self) -> int:
        return scene_build.main(["--out", str(self.out), "--cache", str(self.out / ".cache")])


@pytest.fixture
def machine(monkeypatch, tmp_path):
    return Machine(monkeypatch, tmp_path)


def test_the_scene_goes_into_the_manifest_after_models_and_the_rest_stays(machine):
    assert machine.run() == 0
    manifest = json.loads((machine.live / "manifest.json").read_text(encoding="utf-8"))
    assert list(manifest) == ["schema", "client", "created", "images", "models", "scene", "flipbooks", "art",
                              "precompressed"]
    assert {k: v for k, v in manifest.items() if k not in ("scene", "precompressed")} == machine.manifest
    assert (machine.live / "manifest.json.br").is_file() and (machine.live / "scene" / "scene.json.gz").is_file()
    assert (machine.live / manifest["scene"]["file"]).is_file() and (machine.live / "keep.bin").is_file()
    assert not (machine.out / f".{BUILD}.staging").exists()
    before = {p: p.stat().st_mtime_ns for p in machine.live.rglob("*") if p.is_file()}
    assert machine.run() == 0
    assert {p: p.stat().st_mtime_ns for p in machine.live.rglob("*") if p.is_file()} == before


@pytest.mark.parametrize(("when", "reached"), [
    ("before the lock", []),  # the client is not even opened, the lock not taken
    ("after the lock", ["open_client", "lock"]),  # the game started while this run waited: nothing is read
    ("during the build", ["open_client", "lock", "build_scene"]),
])
def test_a_running_game_stops_with_code_2_and_keeps_the_live_pack(machine, capsys, when, reached):
    def start_game():
        machine.running = ["Hearthstone.exe"]

    if when == "before the lock":
        start_game()
    elif when == "after the lock":
        machine.on_lock = start_game
    else:
        machine.on_build = start_game
    before = machine.snapshot()
    assert machine.run() == hs.EXIT_CLIENT_RUNNING
    assert "Hearthstone.exe is running" in capsys.readouterr().err
    assert machine.calls == reached
    assert machine.snapshot() == before


def test_a_missing_name_or_a_failing_verify_exits_1_and_keeps_the_live_pack(machine, capsys):
    before = machine.snapshot()

    def missing():
        raise MissingObject("clips not found: ['Take 002'] (update scene.toml)")

    machine.on_build = missing
    assert machine.run() == 1 and "update scene.toml" in capsys.readouterr().err
    assert machine.snapshot() == before
    machine.on_build = lambda: None
    machine.problems = ["scene mesh x: file 'scene/mesh/x.bin' is missing"]
    assert machine.run() == 1 and "fails verify" in capsys.readouterr().err
    assert machine.snapshot() == before


def test_no_pack_exits_1(machine, capsys):
    (machine.live / "manifest.json").unlink()
    assert machine.run() == 1
    assert "build the pack first" in capsys.readouterr().err


def test_the_full_build_reports_a_missing_scene_name_without_a_traceback(tmp_path, monkeypatch, capsys):
    """After a patch a `scene.toml` name may be gone: `python -m hp_assets.build` says which, exit 1 (QA Q9)."""
    from hp_assets import build as pack_build

    keys = tmp_path / "keys.toml"
    keys.write_text('[keys."fx.damage"]\nbundle = "b.unity3d"\nobject = "BloodSplatA"\n', encoding="utf-8")
    monkeypatch.setattr(hs, "running_processes", lambda names=hs.GAME_PROCESSES: [])
    monkeypatch.setattr(hs, "open_client", lambda game: SimpleNamespace(build=BUILD))
    monkeypatch.setattr(hs, "machine_lock", lambda log=print: contextlib.nullcontext())

    def missing(*args, **kwargs):
        raise MissingObject("clips not found in ['essential_base_global-prefab-0.unity3d']: ['Take 002']")

    monkeypatch.setattr(pack_build, "build", missing)
    code = pack_build.main(["--out", str(tmp_path / "hs-assets"), "--keys", str(keys)])
    err = capsys.readouterr().err
    assert code == 1 and "['Take 002']" in err and "Traceback" not in err


def test_an_animation_components_mecanim_clip_is_decoded_under_its_node(tmp_path):
    """A signature taunt's broken pieces: a clip in Mecanim form on an Animation component, no Animator."""
    unity = FakeUnity()
    _, root = unity.node("Taunt", None)
    pieces_go, pieces = unity.node("Pieces", root)
    for name in ("BL_CombatPhase", "BL_ShopPhase"):
        unity.node(name, pieces)
    clip = unity.add("AnimationClip", flip_clip("Destroyed_Anim"), "Destroyed_Anim")
    unity.component(pieces_go, "Animation", {"m_Animations": [pptr(clip)], "m_Animation": pptr(clip),
                                             "m_PlayAutomatically": 0, "m_WrapMode": 0})
    rows = [Row("fake_bundle.unity3d", "Prefab", "Taunt", root, 0, 0, "")]
    builder = scene_build.SceneBuilder(unity, ObjectIndex(rows), tmp_path, {}, log=lambda line: None)
    instance = builder.walk({"prefab": "Taunt"})
    decoded = builder.pool.entry("clip", instance.animations[0]["default"])
    assert "unsupported" not in decoded and "unbound" not in decoded
    assert decoded["length"] == 1.0
    assert {curve["path"] for curve in decoded["curves"]} == {"", "BL_CombatPhase", "BL_ShopPhase"}
