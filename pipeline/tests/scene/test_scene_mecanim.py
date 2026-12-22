"""Mecanim clips and controllers decode into the clips.json curve form, states and the poses their clips end in."""

import math

import numpy as np
import pytest
from scene_fakes import binding, controller_tree, flip_clip, mecanim_clip

from hp_assets.scene import mecanim

CORNER = {0: "", mecanim.crc("BL_CombatPhase"): "BL_CombatPhase", mecanim.crc("BL_ShopPhase"): "BL_ShopPhase"}


def value(clip: dict, path: str, prop: str, time: float) -> list[float]:
    curve = next(c for c in clip["curves"] if c.get("path") == path and c["prop"] == prop)
    return mecanim.evaluate(curve, time)


def test_streamed_cubics_become_hermite_keys_that_give_the_same_values():
    clip = mecanim.mecanim_clip_json(flip_clip(), CORNER, {})
    assert "error" not in clip and "unbound" not in clip and clip["mecanim"] and not clip["legacy"]
    assert clip["length"] == 1.0 and [c["prop"] for c in clip["curves"]] == ["position", "euler", "float", "float"]
    for t in (0.0, 0.1, 0.25, 0.5, 0.8, 1.0):
        cubic = 360 * t**3 - 540 * t**2  # the segment's own polynomial
        assert value(clip, "", "euler", t)[0] == pytest.approx(cubic, abs=1e-3)
    assert value(clip, "", "position", 0.7) == pytest.approx([-3.0, -0.07, -1.97])


def test_a_flat_segment_before_a_jump_is_stepped():
    clip = mecanim.mecanim_clip_json(flip_clip(), CORNER, {})
    combat = next(c for c in clip["curves"] if c.get("path") == "BL_CombatPhase")
    assert combat["attr"] == "m_IsActive" and combat["classId"] == 1
    assert combat["keys"][0]["out"] == ["Infinity"] and combat["keys"][1]["in"] == ["Infinity"]
    assert mecanim.evaluate(combat, 0.49) == [0.0] and mecanim.evaluate(combat, 0.5) == [1.0]


def test_components_keyed_at_different_times_are_merged_per_time():
    bindings = [binding("", 1)]
    frames = [(0.0, [(0, 0, 0, 1.0, 0.0), (1, 0, 0, 0, 5.0), (2, 0, 0, 0, 7.0)]),
              (0.4, [(1, 0, 0, 0, 6.0)]),
              (1.0, [(0, 0, 0, 0, 1.0), (1, 0, 0, 0, 6.0), (2, 0, 0, 0, 7.0)])]
    clip = mecanim.mecanim_clip_json(mecanim_clip("Move", bindings, frames, streamed=3), {0: ""}, {})
    keys = clip["curves"][0]["keys"]
    assert [k["t"] for k in keys] == [0.0, 0.4, 1.0]
    assert keys[1]["v"] == pytest.approx([0.4, 6.0, 7.0])  # x evaluated on its own segment at 0.4
    assert keys[1]["in"][0] == pytest.approx(1.0) and keys[1]["out"][0] == pytest.approx(1.0)


def test_dense_samples_are_linear_keys_and_constants_hold():
    dense = {"m_FrameCount": 3, "m_CurveCount": 1, "m_SampleRate": 2.0, "m_BeginTime": 0.0,
             "m_SampleArray": [0.0, 1.0, 4.0]}
    bindings = [binding("", "m_Enabled", type_id=23), binding("", "m_IsActive", type_id=1)]
    clip = mecanim.mecanim_clip_json(mecanim_clip("Fade", bindings, dense=dense, constants=[1.0]), {0: ""}, {})
    enabled, active = clip["curves"]
    assert mecanim.evaluate(enabled, 0.25) == pytest.approx([0.5])
    assert mecanim.evaluate(enabled, 0.75) == pytest.approx([2.5])
    assert [k["t"] for k in active["keys"]] == [0.0, 1.0] and mecanim.evaluate(active, 0.6) == [1.0]


def test_dense_samples_are_stored_frame_by_frame_for_several_curves():
    dense = {"m_FrameCount": 3, "m_CurveCount": 2, "m_SampleRate": 1.0, "m_BeginTime": 0.0,
             "m_SampleArray": [0.0, 10.0, 1.0, 11.0, 2.0, 12.0]}
    bindings = [binding("", "m_Enabled", type_id=23), binding("", "m_IsActive", type_id=1)]
    clip = mecanim.mecanim_clip_json(mecanim_clip("Two", bindings, dense=dense, stop=2.0), {0: ""}, {})
    first, second = clip["curves"]
    assert [k["v"][0] for k in first["keys"]] == [0.0, 1.0, 2.0]
    assert [k["v"][0] for k in second["keys"]] == [10.0, 11.0, 12.0]


def test_the_pose_keeps_renderer_flags_materials_and_other_components_apart():
    intensity = mecanim.crc("_Intensity") & 0x0FFFFFFF
    bindings = [binding("Glow", "m_Enabled", type_id=23), binding("Glow", (8 << 28) | intensity, type_id=23, custom=22),
                binding("Glow", "m_Enabled", type_id=108)]
    frames = [(0.0, [(0, 0, 0, 0, 1.0), (1, 0, 0, 2.0, 0.0), (2, 0, 0, 0, 1.0)]),
              (0.5, [(0, 0, 0, 0, 0.0), (1, 0, 0, 0, 1.0), (2, 0, 0, 0, 0.0)])]
    paths = {0: "", mecanim.crc("Glow"): "Glow"}
    clip = mecanim.mecanim_clip_json(mecanim_clip("Flash", bindings, frames, streamed=3, stop=0.5), paths,
                                     mecanim.material_hashes(["_Intensity"]))
    assert "unbound" not in clip
    assert mecanim.clip_pose(clip, 0.5, "Frame") == {
        "Frame/Glow": {"enabled": False, "material": {"_Intensity": 1.0}, "components": {"108": {"m_Enabled": 0.0}}}}


def test_material_properties_resolve_by_their_28_bit_hash_and_kind():
    names = mecanim.material_hashes(["_Intensity", "_TintColor", "_MainTex_ST"])
    low = {name: mecanim.crc(name) & 0x0FFFFFFF for name in ("_Intensity", "_TintColor", "_MainTex_ST")}
    assert mecanim.material_attribute((8 << 28) | low["_Intensity"], names) == "material._Intensity"
    assert mecanim.material_attribute((7 << 28) | low["_TintColor"], names) == "material._TintColor.a"
    assert mecanim.material_attribute((1 << 28) | low["_MainTex_ST"], names) == "material._MainTex_ST.y"
    assert mecanim.material_attribute((8 << 28) | 12345, names) is None


def test_unknown_hashes_are_unbound_and_particle_curves_are_listed_apart():
    bindings = [binding("Gone", 1), binding("", 999, type_id=23), binding("", 777, type_id=199)]
    clip = mecanim.mecanim_clip_json(mecanim_clip("X", bindings, constants=[0.0] * 5), {0: ""}, {})
    assert clip["unbound"] == [{"pathHash": mecanim.crc("Gone"), "prop": "position"},
                               {"path": "", "prop": "float", "classId": 23, "attrHash": 999}]
    assert clip["particleCurves"] == [{"path": "", "prop": "float", "classId": 199, "attrHash": 777}]
    assert len(clip["curves"]) == 2  # the particle curve is not a curve of the clip


def test_bindings_that_do_not_cover_the_curves_are_an_error():
    clip = mecanim.mecanim_clip_json(mecanim_clip("X", [binding("", 1)], constants=[1.0]), {0: ""}, {})
    assert clip["error"] == "bindings cover 3 curves, the clip has 1" and clip["curves"] == []


def test_a_streamed_block_cut_short_is_an_error():
    tree = flip_clip()
    tree["m_MuscleClip"]["m_Clip"]["data"]["m_StreamedClip"]["data"] = tree["m_MuscleClip"]["m_Clip"]["data"][
        "m_StreamedClip"]["data"][:5]
    assert "claims" in mecanim.mecanim_clip_json(tree, CORNER, {})["error"]


def test_the_pose_at_the_end_names_full_paths_with_a_quaternion():
    clip = mecanim.mecanim_clip_json(flip_clip(), CORNER, {})
    pose = mecanim.clip_pose(clip, clip["length"], "Board/Corners/BL_Corner")
    assert pose == {
        "Board/Corners/BL_Corner": {"p": [-3.0, -0.07, -1.97], "euler": [-180.0, 0.0, 0.0], "r": [-1.0, 0.0, 0.0, 0.0]},
        "Board/Corners/BL_Corner/BL_CombatPhase": {"active": True},
        "Board/Corners/BL_Corner/BL_ShopPhase": {"active": False},
    }


def rotation(axis: str, degrees: float) -> np.ndarray:
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    return {"x": np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), "y": np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]),
            "z": np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[axis]


def quaternion_matrix(q) -> np.ndarray:
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


@pytest.mark.parametrize("angles", [(-180.0, 0.0, 0.0), (0.0, 90.0, 0.0), (30.0, 45.0, 60.0), (10.4, -14.6, 34.7)])
def test_euler_angles_turn_in_unity_order_z_then_x_then_y(angles):
    x, y, z = angles
    expected = rotation("y", y) @ rotation("x", x) @ rotation("z", z)
    assert quaternion_matrix(mecanim.euler_quaternion(list(angles))) == pytest.approx(expected, abs=1e-5)


def test_the_controller_keeps_states_transitions_parameters_and_clip_ids():
    states = [("Entry", None, True, [(1, [("COMBAT", 1)])]), ("Flip", 0, False, [(0, [("SHOP", 1)])])]
    tree = controller_tree("Corner", states, [("SHOP", 9), ("COMBAT", 9)], [77])
    data = mecanim.controller_json(tree, lambda index: f"clip{index}")
    assert data["parameters"] == [{"name": "SHOP", "type": "trigger", "default": False},
                                  {"name": "COMBAT", "type": "trigger", "default": False}]
    layer = data["layers"][0]
    assert layer["name"] == "Base Layer" and layer["default"] == "Entry" and layer["blending"] == "override"
    entry, flip = layer["states"]
    assert entry["clip"] is None and entry["loop"] and flip["clip"] == "clip0" and not flip["loop"]
    assert entry["transitions"] == [{"to": "Flip", "conditions": [{"param": "COMBAT", "mode": "if", "threshold": 0.0}],
                                     "duration": 0.0, "fixedDuration": True, "offset": 0.0, "exitTime": None,
                                     "interruption": "none"}]
    assert flip["transitions"][0]["to"] == "Entry"


def test_a_two_parameter_blend_names_each_clip_and_its_place():
    """MinionShakeAnimator: posx, posy pick the clip; the tree's leaves are in their own order."""
    root = {"m_BlendEventID": 1, "m_BlendEventYID": 2, "m_ChildIndices": [2, 1], "m_ClipID": mecanim.NO_CLIP,
            "m_Blend2dData": {"data": {"m_ChildPositionArray": [{"x": 0.0, "y": 0.10000000149}, {"x": 1.0, "y": 0.0}]}}}
    nodes = [{"data": root}, {"data": {"m_ClipID": 0}}, {"data": {"m_ClipID": 1}}]
    named = {1: "posx", 2: "posy"}.get
    assert mecanim.blend_2d(nodes, ["large", "small"].__getitem__, named) == {
        "params": ["posx", "posy"], "clips": [{"clip": "small", "at": [0.0, 0.1]}, {"clip": "large", "at": [1.0, 0.0]}]}
    assert mecanim.blend_2d([{"data": {"m_ClipID": 0}}], ["large"].__getitem__, named) is None
