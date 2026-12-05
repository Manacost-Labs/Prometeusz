"""`verify` checks the scene section: files and hashes, mesh binaries against their layout, every id referenced."""

import json

from fakes import LAYOUT, scene_pack

from hp_assets.manifest import sha256_hex
from hp_assets.scene.build import document
from hp_assets.scene.verify import check_scene


def test_a_consistent_scene_passes(tmp_path):
    section, _ = scene_pack(tmp_path)
    problems, summary = check_scene(tmp_path, section)
    assert problems == []
    assert summary == {"sceneNodes": 12, "sceneMeshes": 3, "sceneMaterials": 3, "sceneTextures": 3, "clips": 1,
                       "emptyClips": 0, "fsms": 1}


def test_missing_section_and_changed_files_are_reported(tmp_path):
    assert check_scene(tmp_path, None)[0] == ["scene section is missing"]
    section, scene = scene_pack(tmp_path)
    texture = scene["textures"][0]
    (tmp_path / texture["file"]).write_bytes(b"not the texture")
    problems, _ = check_scene(tmp_path, section)
    assert any(f"scene texture {texture['id']}: sha256" in p for p in problems)


def test_a_mesh_index_past_the_vertices_is_reported(tmp_path):
    section, scene = scene_pack(tmp_path)
    mesh = scene["meshes"][0]
    data = bytearray((tmp_path / mesh["file"]).read_bytes())
    offset = mesh["sub"][0][0]
    data[offset : offset + 4] = (99).to_bytes(4, "little")
    (tmp_path / mesh["file"]).write_bytes(bytes(data))
    mesh["sha256"] = sha256_hex(bytes(data))
    section.update(document(tmp_path, "scene", scene))
    problems, _ = check_scene(tmp_path, section)
    assert problems == [f"scene mesh {mesh['id']}: submesh 0 has indices past {mesh['vcount']} vertices or a broken "
                        "triangle"]


def test_dangling_ids_are_reported(tmp_path):
    section, scene = scene_pack(tmp_path)
    scene["actors"]["minion"]["nodes"][0]["mesh"] = "nope"
    scene["actors"]["minion"]["animations"][0]["clips"] = ["Missing_Clip"]
    scene["spells"]["taunt"]["fsm"] = ["spell:taunt|elsewhere"]
    scene["materials"][0]["source"] = "https://example.com/x"
    section.update(document(tmp_path, "scene", scene))
    problems = "\n".join(check_scene(tmp_path, section)[0])
    assert "mesh 'nope' is not in scene.meshes" in problems
    assert "clip 'Missing_Clip' is not in clips.json" in problems
    assert "FSM 'spell:taunt|elsewhere' is not in fsm.json" in problems
    assert "is not a client object" in problems


def test_layout_needs_the_camera_and_the_play_zones(tmp_path):
    section, _ = scene_pack(tmp_path)
    layout = json.loads(json.dumps(LAYOUT))
    del layout["camera"]["fov"]
    del layout["zones"]["Zone_Opposing_Play"]
    section["layout"] = document(tmp_path, "layout", layout)
    problems = check_scene(tmp_path, section)[0]
    assert "scene layout camera lacks ['fov']" in problems
    assert "scene layout has no zone Zone_Opposing_Play" in problems


def test_built_in_meshes_and_empty_client_clips_pass_a_curve_without_keys_does_not(tmp_path):
    """37.2: the Toreth shield uses Unity's built-in Quad; AllyInPlay_Frozen, Hero_FadeIn/Out have no curves at all."""
    section, scene = scene_pack(tmp_path)
    scene["meshes"][0]["source"] = "unity default resources:Quad"
    section.update(document(tmp_path, "scene", scene))
    clips = {"clips": {"AllyInPlay_ReadyAttack": {"name": "AllyInPlay_ReadyAttack", "curves": [{"keys": [{"t": 0}]}]},
                       "AllyInPlay_Frozen": {"name": "AllyInPlay_Frozen", "curves": [], "events": []}}}
    section["clips"] = document(tmp_path, "clips", clips)
    problems, summary = check_scene(tmp_path, section)
    assert problems == [] and summary["emptyClips"] == 1
    clips["clips"]["AllyInPlay_Frozen"]["curves"] = [{"path": "", "keys": []}]
    section["clips"] = document(tmp_path, "clips", clips)
    assert check_scene(tmp_path, section)[0] == ["clip AllyInPlay_Frozen: a curve without keys"]
