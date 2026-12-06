"""Legacy AnimationClips as JSON with full Hermite keys (value, inSlope, outSlope, weightedMode, weights).

Unity evaluates a curve between two keys as a cubic Hermite spline from the keys' slopes, or a weighted Bézier when a
key's `weightedMode` is set, so time and value alone are not enough (research-3d.md section 7). Infinite slopes mark a
stepped tangent; JSON has no infinity, so they are written as the strings "Infinity" / "-Infinity" (JavaScript's
`Number()` reads them back).
"""

from __future__ import annotations

import math

VECTOR_CURVES = (
    ("m_PositionCurves", "position", "xyz"),
    ("m_RotationCurves", "rotation", "xyzw"),
    ("m_EulerCurves", "euler", "xyz"),
    ("m_ScaleCurves", "scale", "xyz"),
)
ROUND = 6


def number(value: float) -> float | str:
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if math.isnan(value):
        return "NaN"
    return round(value, ROUND)


def components(value, axes: str) -> list:
    if isinstance(value, dict):
        return [number(value[axis]) for axis in axes]
    return [number(value)]


def keys(curve: dict, axes: str) -> list[dict]:
    result = []
    for key in curve.get("m_Curve", []):
        entry = {
            "t": number(key["time"]),
            "v": components(key["value"], axes),
            "in": components(key["inSlope"], axes),
            "out": components(key["outSlope"], axes),
            "wm": key.get("weightedMode", 0),
        }
        if "inWeight" in key:
            entry["win"] = components(key["inWeight"], axes)
            entry["wout"] = components(key["outWeight"], axes)
        result.append(entry)
    return result


def curve_entry(path: str, prop: str, curve: dict, axes: str, **extra) -> dict:
    entry = {
        "path": path,
        "prop": prop,
        **extra,
        "pre": curve.get("m_PreInfinity", 2),
        "post": curve.get("m_PostInfinity", 2),
        "keys": keys(curve, axes),
    }
    if "m_RotationOrder" in curve:
        entry["order"] = curve["m_RotationOrder"]
    return entry


def muscle_curves(tree: dict) -> bool:
    """Whether a Mecanim clip holds streamed, dense or constant curve data."""
    clip = ((tree.get("m_MuscleClip") or {}).get("m_Clip") or {}).get("data") or {}
    return bool((clip.get("m_StreamedClip") or {}).get("data") or (clip.get("m_DenseClip") or {}).get("m_SampleArray")
                or (clip.get("m_ConstantClip") or {}).get("data"))


def clip_json(tree: dict) -> dict:
    """One AnimationClip typetree -> {name, length, rate, wrap, legacy, events, curves}. `length` is the last key or
    the last event, whichever is later: a legacy clip plays to its end, and an events-only clip
    (`AllyAttack_Freindly_BIRTH_AnimEvents`, `Actor_Summon_In`) lasts until its last event. Curves this export cannot
    read (compressed rotations, a Mecanim muscle clip) make the clip `unsupported`; `verify` fails on it."""
    curves = []
    for field, prop, axes in VECTOR_CURVES:
        for item in tree.get(field, []):
            curves.append(curve_entry(item["path"], prop, item["curve"], axes))
    for item in tree.get("m_FloatCurves", []):
        curves.append(curve_entry(item["path"], "float", item["curve"], "x", attr=item["attribute"],
                                  classId=item.get("classID")))
    pptr = [{"path": item["path"], "attr": item["attribute"], "keys": len(item.get("curve", []))}
            for item in tree.get("m_PPtrCurves", [])]
    events = [
        {
            "t": number(event["time"]),
            "fn": event["functionName"],
            "data": event.get("data") or "",
            "f": number(event.get("floatParameter", 0.0)),
            "i": event.get("intParameter", 0),
        }
        for event in tree.get("m_Events", [])
    ]
    times = [key["t"] for curve in curves for key in curve["keys"]] + [event["t"] for event in events]
    legacy = bool(tree.get("m_Legacy"))
    result = {
        "name": tree["m_Name"],
        "length": round(max((t for t in times if isinstance(t, float | int)), default=0.0), ROUND),
        "rate": tree.get("m_SampleRate"),
        "wrap": tree.get("m_WrapMode"),
        "legacy": legacy,
        "events": events,
        "curves": curves,
    }
    if pptr:
        result["pptrCurves"] = pptr  # sprite/material swaps: listed, not exported
    unsupported = []
    if tree.get("m_Compressed") and tree.get("m_CompressedRotationCurves"):
        unsupported.append("compressed rotation curves")
    if not legacy and muscle_curves(tree):
        unsupported.append("Mecanim (muscle) curves")
    if unsupported:
        result["unsupported"] = ", ".join(unsupported)
    return result
