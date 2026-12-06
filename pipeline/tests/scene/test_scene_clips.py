"""Legacy AnimationClips keep Hermite keys: slopes, weighted mode and weights, events, infinities as strings."""

import json
import math

from hp_assets.scene.clips import clip_json


def vec(x, y, z):
    return {"x": x, "y": y, "z": z}


def vkey(time, value, in_slope, out_slope, weighted=0, in_weight=None, out_weight=None):
    return {
        "serializedVersion": 3, "time": time, "value": value, "inSlope": in_slope, "outSlope": out_slope,
        "weightedMode": weighted, "inWeight": in_weight or vec(1 / 3, 1 / 3, 1 / 3),
        "outWeight": out_weight or vec(1 / 3, 1 / 3, 1 / 3),
    }


def ready_attack():
    """Shaped like AllyInPlay_ReadyAttack (R3D: lift y +0.3007, scale x1.14 over 0.25 s)."""
    return {
        "m_Name": "AllyInPlay_ReadyAttack",
        "m_Legacy": True,
        "m_Compressed": False,
        "m_SampleRate": 60.0,
        "m_WrapMode": 0,
        "m_PositionCurves": [{"path": "", "curve": {"m_Curve": [
            vkey(0.0, vec(0, 0, 0), vec(0, 2.4, 0), vec(0, 2.4, 0)),
            vkey(0.25, vec(0, 0.3007, 0), vec(0, 0, 0), vec(0, 0, 0), weighted=3,
                 in_weight=vec(0.5, 0.25, 0.5), out_weight=vec(0.1, 0.2, 0.3)),
        ], "m_PreInfinity": 2, "m_PostInfinity": 2, "m_RotationOrder": 4}}],
        "m_RotationCurves": [],
        "m_EulerCurves": [],
        "m_ScaleCurves": [{"path": "RootObject", "curve": {"m_Curve": [
            vkey(0.0, vec(1, 1, 1), vec(0, 0, 0), vec(0, 0, 0)),
            vkey(0.25, vec(1.14, 1.14, 1.14), vec(0, 0, 0), vec(0, 0, 0)),
        ], "m_PreInfinity": 2, "m_PostInfinity": 2, "m_RotationOrder": 4}}],
        "m_FloatCurves": [{"path": "RootObject/Mesh", "attribute": "material._Color.a", "classID": 23, "curve": {
            "m_Curve": [
                {"time": 0.0, "value": 1.0, "inSlope": math.inf, "outSlope": -math.inf, "weightedMode": 0,
                 "inWeight": 0.0, "outWeight": 0.0},
            ], "m_PreInfinity": 2, "m_PostInfinity": 2}}],
        "m_PPtrCurves": [],
        "m_Events": [{"time": 0.2333, "functionName": "OnStateFinished", "data": "", "floatParameter": 0.0,
                      "intParameter": 0}],
    }


def test_keys_keep_slopes_weights_and_the_rotation_order():
    clip = clip_json(ready_attack())
    position = clip["curves"][0]
    assert position["path"] == "" and position["prop"] == "position" and position["order"] == 4
    first, last = position["keys"]
    assert first == {"t": 0.0, "v": [0.0, 0.0, 0.0], "in": [0.0, 2.4, 0.0], "out": [0.0, 2.4, 0.0], "wm": 0,
                     "win": [0.333333, 0.333333, 0.333333], "wout": [0.333333, 0.333333, 0.333333]}
    assert last["v"] == [0.0, 0.3007, 0.0] and last["wm"] == 3
    assert last["win"] == [0.5, 0.25, 0.5] and last["wout"] == [0.1, 0.2, 0.3]
    scale = clip["curves"][1]
    assert scale["path"] == "RootObject" and scale["prop"] == "scale" and scale["keys"][1]["v"] == [1.14] * 3


def test_length_is_the_last_key_and_events_are_kept():
    clip = clip_json(ready_attack())
    assert clip["name"] == "AllyInPlay_ReadyAttack" and clip["legacy"] and clip["rate"] == 60.0
    assert clip["length"] == 0.25
    assert clip["events"] == [{"t": 0.2333, "fn": "OnStateFinished", "data": "", "f": 0.0, "i": 0}]


def test_material_curves_name_their_property_and_infinite_slopes_survive_json():
    clip = clip_json(ready_attack())
    material = clip["curves"][2]
    assert material["prop"] == "float" and material["attr"] == "material._Color.a" and material["classId"] == 23
    key = material["keys"][0]
    assert key["in"] == ["Infinity"] and key["out"] == ["-Infinity"]
    text = json.dumps(clip, allow_nan=False)  # strict JSON: no Infinity/NaN literals
    assert json.loads(text) == clip


def test_an_events_only_clip_lasts_until_its_last_event():
    """AllyAttack_Freindly_BIRTH_AnimEvents: no curves, OnStateFinished at 0.5333 s (R3D 0.533)."""
    tree = {"m_Name": "AllyAttack_Freindly_BIRTH_AnimEvents", "m_Legacy": True, "m_SampleRate": 60.0,
            "m_Events": [{"time": 0.5333, "functionName": "OnStateFinished", "data": "", "floatParameter": 0.0,
                          "intParameter": 0}]}
    clip = clip_json(tree)
    assert clip["length"] == 0.5333 and clip["curves"] == [] and "unsupported" not in clip
    longer = clip_json({**ready_attack(), "m_Events": [{"time": 0.4, "functionName": "OnSpellFinished"}]})
    assert longer["length"] == 0.4  # an event after the last key extends the clip


def test_curves_this_export_cannot_read_mark_the_clip_unsupported():
    compressed = clip_json({**ready_attack(), "m_Compressed": True, "m_CompressedRotationCurves": [{"path": ""}]})
    assert compressed["unsupported"] == "compressed rotation curves"
    mecanim = clip_json({"m_Name": "FX_Reborn", "m_Legacy": False, "m_MuscleClip": {
        "m_Clip": {"data": {"m_StreamedClip": {"data": [1, 2, 3]}, "m_DenseClip": {}, "m_ConstantClip": {}}}}})
    assert mecanim["unsupported"] == "Mecanim (muscle) curves"
    assert "unsupported" not in clip_json(ready_attack())
