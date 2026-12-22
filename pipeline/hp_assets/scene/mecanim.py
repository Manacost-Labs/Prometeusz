"""Mecanim (Animator) data as plain JSON: AnimatorController state machines, muscle clips decoded into the curve form
of clips.json, and the pose each state's clip ends in (format: docs/assets.md, "Animators"). The player reads states
and poses or plays the curves; it does not run an Animator. Binding hashes are resolved against the exported hierarchy
and its materials' property names, never guessed.
"""

from __future__ import annotations

import itertools
import math
import struct
import zlib
from collections.abc import Callable

ROUND = 6
LEAD_TIME = -1e30  # a streamed clip opens with a frame at -FLT_MAX (slopes only) and ends with one at +inf
TRANSFORM = 4
TRANSFORM_PROPS = {1: ("position", 3), 2: ("rotation", 4), 3: ("scale", 3), 4: ("euler", 3)}
MATERIAL_BINDING = 22  # genericBinding.customType of a material property
# The top four bits of a material property's attribute: 8 a float, 4-7 a colour channel, 0-3 a vector component
# (37.2: `_Intensity` 8, `_TintColor` 4-7, `_MainTex_ST` 0-3); the low 28 bits are the CRC-32 of the property name.
MATERIAL_FLOAT = 8
# Renderer classes (MeshRenderer, SkinnedMeshRenderer, SpriteRenderer, TrailRenderer, LineRenderer,
# ParticleSystemRenderer): their m_Enabled is the node's `enabled` in a pose
RENDERERS = {23, 137, 212, 96, 120, 199}
# ParticleSystem, ParticleSystemRenderer, ParticleSystemForceField: particles are not exported, so curves on their
# module properties are listed (`particleCurves`), not bound
PARTICLE_CLASSES = {198, 199, 330}
PARAMETER_TYPES = {1: "float", 3: "int", 4: "bool", 9: "trigger"}
CONDITION_MODES = {1: "if", 2: "ifNot", 3: "greater", 4: "less", 6: "equals", 7: "notEqual"}
INTERRUPTION = {0: "none", 1: "source", 2: "destination", 3: "sourceThenDestination", 4: "destinationThenSource"}
SELECTOR = 30000  # a transition destination at or above this is a state machine entry/exit, not a state
NO_CLIP = 0xFFFFFFFF


def crc(text: str) -> int:
    return zlib.crc32(text.encode("utf-8"))


def number(value: float) -> float | str:
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    return round(value, ROUND) + 0.0


# Fields a clip drives besides the materials' (m_FuseXamountAnimation: the rope's TurnTimer).
KNOWN_ATTRIBUTES = {crc(name): name for name in ("m_IsActive", "m_Enabled", "m_FuseXamountAnimation")}


class ClipFormatError(ValueError):
    """The curve blocks of a clip do not read as Unity stores them."""


def streamed_segments(words: list[int]) -> dict[int, list[tuple[float, float, float, float, float]]]:
    """Curve index -> [(time, a, b, c, d)]: from each key on, value(t) = a·dt³ + b·dt² + c·dt + d with dt = t - time,
    until the curve's next key. The lead frame at -FLT_MAX and the closing one at +inf are dropped."""
    data = struct.pack(f"<{len(words)}I", *words)
    curves: dict[int, list] = {}
    offset = 0
    while offset < len(data):
        if offset + 8 > len(data):
            raise ClipFormatError(f"streamed clip ends inside a frame header at byte {offset}")
        time, count = struct.unpack_from("<fi", data, offset)
        offset += 8
        if count < 0 or offset + 20 * count > len(data):
            raise ClipFormatError(f"streamed frame at {time} claims {count} keys past the data")
        for _ in range(count):
            index, a, b, c, d = struct.unpack_from("<i4f", data, offset)
            offset += 20
            if LEAD_TIME < time < math.inf:
                curves.setdefault(index, []).append((time, a, b, c, d))
    return curves


def cubic_keys(segments: list[tuple[float, float, float, float, float]], start: float) -> list[dict]:
    """Hermite keys of one streamed curve, exact (a cubic is fixed by its end values and slopes); a flat segment
    followed by a jump is a stepped tangent ("Infinity"), as Unity marks it."""
    keys = []
    for index, (time, _a, _b, c, d) in enumerate(segments):
        key = {"t": number(time - start), "v": [number(d)], "in": [0.0], "out": [number(c)], "wm": 0}
        if index:
            previous = segments[index - 1]
            dx = time - previous[0]
            pa, pb, pc, pd = previous[1:]
            if pa == pb == pc == 0.0 and pd != d:
                keys[-1]["out"] = ["Infinity"]
                key["in"] = ["Infinity"]
            else:
                key["in"] = [number(3 * pa * dx * dx + 2 * pb * dx + pc)]
        else:
            key["in"] = [number(c)]
        keys.append(key)
    return keys


def dense_keys(dense: dict, curve: int, count: int, start: float) -> list[dict]:
    """Linear keys of one dense curve: a key per sample, both slopes the slope of the neighbouring segment."""
    frames, rate, begin = dense["m_FrameCount"], dense["m_SampleRate"], dense["m_BeginTime"]
    samples = dense["m_SampleArray"]
    if len(samples) < frames * count:
        raise ClipFormatError(f"dense clip has {len(samples)} samples, {frames} frames of {count} curves need more")
    values = [samples[frame * count + curve] for frame in range(frames)]
    step = 1.0 / rate if rate else 0.0
    keys = []
    for frame, value in enumerate(values):
        before = (value - values[frame - 1]) / step if frame and step else 0.0
        after = (values[frame + 1] - value) / step if frame + 1 < frames and step else before
        keys.append({"t": number(begin + frame * step - start), "v": [number(value)], "in": [number(before if frame
                     else after)], "out": [number(after)], "wm": 0})
    return keys


def constant_keys(value: float, length: float) -> list[dict]:
    key = {"v": [number(value)], "in": [0.0], "out": [0.0], "wm": 0}
    return [{"t": 0.0, **key}] + ([{"t": number(length), **key}] if length > 0 else [])


def curve_keys(clip: dict, start: float, length: float) -> list[list[dict]]:
    """Keys of every curve of a muscle clip, in curve order: streamed, dense, constant."""
    streamed = clip["m_StreamedClip"]
    segments = streamed_segments(list(streamed.get("data") or []))
    result = [cubic_keys(segments.get(index, []), start) for index in range(streamed.get("curveCount", 0))]
    dense = clip["m_DenseClip"]
    result += [dense_keys(dense, index, dense["m_CurveCount"], start) for index in range(dense["m_CurveCount"])]
    result += [constant_keys(value, length) for value in clip["m_ConstantClip"].get("data") or []]
    return result


def binding_width(binding: dict) -> int:
    if binding.get("isPPtrCurve"):
        return 0
    if binding["typeID"] == TRANSFORM and binding["attribute"] in TRANSFORM_PROPS:
        return TRANSFORM_PROPS[binding["attribute"]][1]
    return 1


def material_attribute(attribute: int, names: dict[int, str]) -> str | None:
    """`material.<property>[.<component>]` of a material binding, or None when no material property has its hash."""
    kind, hashed = attribute >> 28, attribute & 0x0FFFFFFF
    name = names.get(hashed)
    if name is None:
        return None
    if kind == MATERIAL_FLOAT:
        return f"material.{name}"
    if 4 <= kind < 8:
        return f"material.{name}.{'rgba'[kind - 4]}"
    if kind < 4:
        return f"material.{name}.{'xyzw'[kind]}"
    return None


def material_hashes(properties) -> dict[int, str]:
    """Low 28 bits of the CRC-32 of each material property name (texture slots also as `<slot>_ST`)."""
    return {crc(name) & 0x0FFFFFFF: name for name in properties}


def describe(binding: dict, paths: dict[int, str], materials: dict[int, str]) -> dict:
    """What one binding drives: {path, prop, attr?, classId?}; `pathHash`/`attrHash` stay when a hash is unknown."""
    entry: dict = {}
    path = paths.get(binding["path"])
    if path is None:
        entry["pathHash"] = binding["path"]
    else:
        entry["path"] = path
    if binding["typeID"] == TRANSFORM and binding["attribute"] in TRANSFORM_PROPS:
        entry["prop"] = TRANSFORM_PROPS[binding["attribute"]][0]
        return entry
    entry["prop"] = "float"
    entry["classId"] = binding["typeID"]
    if binding.get("customType") == MATERIAL_BINDING:
        attr = material_attribute(binding["attribute"], materials)
    else:
        attr = KNOWN_ATTRIBUTES.get(binding["attribute"])
    if attr is None:
        entry["attrHash"] = binding["attribute"]
    else:
        entry["attr"] = attr
    return entry


def mecanim_clip_json(tree: dict, paths: dict[int, str], materials: dict[int, str]) -> dict:
    """A non-legacy AnimationClip in the clips.json form. `paths`: path hash -> path relative to the Animator ("" for
    itself); `materials`: `material_hashes`. Unknown hashes go to `unbound`, blocks that do not match the bindings to
    `error`; verify fails on both."""
    muscle = tree["m_MuscleClip"]
    start, stop = muscle.get("m_StartTime", 0.0), muscle.get("m_StopTime", 0.0)
    length = max(stop - start, 0.0)
    result: dict = {
        "name": tree["m_Name"],
        "length": round(length, ROUND),
        "rate": tree.get("m_SampleRate"),
        "wrap": tree.get("m_WrapMode"),
        "legacy": False,
        "mecanim": True,
        "loop": bool(muscle.get("m_LoopTime")),
        "events": [{"t": number(e["time"] - start), "fn": e["functionName"], "data": e.get("data") or "",
                    "f": number(e.get("floatParameter", 0.0)), "i": e.get("intParameter", 0)}
                   for e in tree.get("m_Events", [])],
        "curves": [],
    }
    bindings = tree.get("m_ClipBindingConstant", {}).get("genericBindings", [])
    try:
        keys = curve_keys(muscle["m_Clip"]["data"], start, length)
    except ClipFormatError as error:
        result["error"] = str(error)
        return result
    needed = sum(binding_width(b) for b in bindings)
    if needed != len(keys):
        result["error"] = f"bindings cover {needed} curves, the clip has {len(keys)}"
        return result
    index = 0
    unbound, pptr, particles = [], [], []
    for binding in bindings:
        width = binding_width(binding)
        target = describe(binding, paths, materials)
        if binding.get("isPPtrCurve"):
            pptr.append(target)
            continue
        if "attrHash" in target and binding["typeID"] in PARTICLE_CLASSES:
            particles.append(target)
            index += width
            continue
        if "pathHash" in target or "attrHash" in target:
            unbound.append(target)
        merged = component_keys(keys[index:index + width]) if width > 1 else keys[index]
        result["curves"].append({**target, "pre": 2, "post": 2, "keys": merged})
        index += width
    if pptr:
        result["pptrCurves"] = pptr
    if particles:
        result["particleCurves"] = particles
    if unbound:
        result["unbound"] = unbound
    return result


def component_keys(curves: list[list[dict]]) -> list[dict]:
    """One key per time any component of a vector has a key (a streamed clip keys each curve on its own); the others
    are evaluated there."""
    times = sorted({key["t"] for keys in curves for key in keys})
    merged = []
    for time in times:
        values, ins, outs = [], [], []
        for keys in curves:
            own = next((k for k in keys if k["t"] == time), None)
            if own is not None:
                values.append(own["v"][0])
                ins.append(own["in"][0])
                outs.append(own["out"][0])
            else:
                value, slope = evaluate_with_slope(keys, float(time))
                values.append(number(value))
                ins.append(number(slope))
                outs.append(number(slope))
        merged.append({"t": time, "v": values, "in": ins, "out": outs, "wm": 0})
    return merged


def _float(value) -> float:
    return float(value) if not isinstance(value, str) else float(value.replace("Infinity", "inf"))


def evaluate_with_slope(keys: list[dict], time: float, component: int = 0) -> tuple[float, float]:
    """Value and slope of one component at `time`: Hermite between keys, clamped outside them, stepped when a
    tangent is infinite (Unity's rules for an unweighted curve)."""
    if not keys:
        return 0.0, 0.0
    if time <= _float(keys[0]["t"]):
        return _float(keys[0]["v"][component]), 0.0
    for left, right in itertools.pairwise(keys):
        t0, t1 = _float(left["t"]), _float(right["t"])
        if time > t1:
            continue
        p0, p1 = _float(left["v"][component]), _float(right["v"][component])
        m0, m1 = _float(left["out"][component]), _float(right["in"][component])
        if math.isinf(m0) or math.isinf(m1) or t1 <= t0:
            return (p1 if time >= t1 else p0), 0.0
        dx = t1 - t0
        s = (time - t0) / dx
        h00, h10, h01, h11 = 2 * s**3 - 3 * s**2 + 1, s**3 - 2 * s**2 + s, -2 * s**3 + 3 * s**2, s**3 - s**2
        value = h00 * p0 + h10 * dx * m0 + h01 * p1 + h11 * dx * m1
        d00, d10, d01, d11 = 6 * s**2 - 6 * s, 3 * s**2 - 4 * s + 1, -6 * s**2 + 6 * s, 3 * s**2 - 2 * s
        slope = (d00 * p0 + d01 * p1) / dx + d10 * m0 + d11 * m1
        return value, slope
    return _float(keys[-1]["v"][component]), 0.0


def evaluate(curve: dict, time: float) -> list[float]:
    width = len(curve["keys"][0]["v"]) if curve["keys"] else 0
    return [evaluate_with_slope(curve["keys"], time, axis)[0] for axis in range(width)]


def euler_quaternion(degrees: list[float]) -> list[float]:
    """Unity's Quaternion.Euler(x, y, z): about Z, then X, then Y (q = qy·qx·qz), as (x, y, z, w)."""
    hx, hy, hz = (math.radians(a) / 2 for a in degrees)
    cx, sx, cy, sy, cz, sz = math.cos(hx), math.sin(hx), math.cos(hy), math.sin(hy), math.cos(hz), math.sin(hz)
    x = cy * sx * cz + sy * cx * sz
    y = sy * cx * cz - cy * sx * sz
    z = cy * cx * sz - sy * sx * cz
    w = cy * cx * cz + sy * sx * sz
    return [round(v, ROUND) + 0.0 for v in (x, y, z, w)]


POSE_KEYS = {"position": "p", "rotation": "r", "scale": "s", "euler": "euler"}


def clip_pose(clip: dict, time: float, prefix: str) -> dict[str, dict]:
    """Node path (`prefix` + the curve's relative path) -> what the clip sets there at `time`: `p`, `r`, `s`,
    `euler` (degrees, with `r` from it), `active` (GameObject), `enabled` (renderer), `material` {name: value} and
    `components` {classId: {attr: value}} for the other components (a Light's m_Enabled)."""
    pose: dict[str, dict] = {}
    for curve in clip.get("curves", []):
        if "path" not in curve or not curve["keys"]:
            continue
        node = f"{prefix}/{curve['path']}" if curve["path"] else prefix
        entry = pose.setdefault(node, {})
        values = [round(v, ROUND) + 0.0 for v in evaluate(curve, time)]
        if curve["prop"] in POSE_KEYS:
            entry[POSE_KEYS[curve["prop"]]] = values
            if curve["prop"] == "euler":
                entry["r"] = euler_quaternion(values)
        elif curve.get("attr") == "m_IsActive":
            entry["active"] = values[0] > 0.5
        elif curve.get("attr") == "m_Enabled" and curve.get("classId") in RENDERERS:
            entry["enabled"] = values[0] > 0.5
        elif str(curve.get("attr", "")).startswith("material."):
            entry.setdefault("material", {})[curve["attr"][len("material."):]] = values[0]
        elif "attr" in curve:
            entry.setdefault("components", {}).setdefault(str(curve.get("classId")), {})[curve["attr"]] = values[0]
    return dict(sorted(pose.items()))


def blend_2d(nodes: list[dict], clip_id, named) -> dict | None:
    """A state whose tree picks among clips by two parameters (the shake of a minion: posx, posy): the parameters and
    each clip's place in their plane. None for a single clip or another kind of tree."""
    root = nodes[0]["data"] if nodes else {}
    places = ((root.get("m_Blend2dData") or {}).get("data") or {}).get("m_ChildPositionArray") or []
    children = root.get("m_ChildIndices") or []
    if not places or len(places) != len(children):
        return None
    clips = [nodes[child]["data"]["m_ClipID"] for child in children]
    if any(clip == NO_CLIP or clip < 0 for clip in clips):
        return None  # a tree under a tree
    return {"params": [named(root["m_BlendEventID"]), named(root["m_BlendEventYID"])],
            "clips": [{"clip": clip_id(clip), "at": [round(p["x"], ROUND), round(p["y"], ROUND)]}
                      for clip, p in zip(clips, places, strict=True)]}


def controller_json(tree: dict, clip_id: Callable[[int], str | None]) -> dict:
    """Parameters and layers of an AnimatorController: states (clip id from `clip_id(index into
    m_AnimationClips)`, speed, loop), transitions with their conditions, the default state. Names come from the
    controller's own string table (`m_TOS`)."""
    names = {int(key): value for key, value in tree.get("m_TOS", [])}

    def named(key: int) -> str:
        return names.get(key, f"#{key}")

    constant = tree["m_Controller"]
    defaults = constant.get("m_DefaultValues", {}).get("data", {})
    parameters = []
    for value in constant.get("m_Values", {}).get("data", {}).get("m_ValueArray", []):
        kind = PARAMETER_TYPES.get(value["m_Type"], f"type {value['m_Type']}")
        pool = {"float": "m_FloatValues", "int": "m_IntValues"}.get(kind, "m_BoolValues")
        stored = defaults.get(pool, [])
        default = stored[value["m_Index"]] if value["m_Index"] < len(stored) else None
        parameters.append({"name": named(value["m_ID"]), "type": kind,
                           "default": bool(default) if pool == "m_BoolValues" else default})
    machines = [machine["data"] for machine in constant.get("m_StateMachineArray", [])]
    layers = []
    for layer in constant.get("m_LayerArray", []):
        data = layer["data"]
        machine = machines[data["m_StateMachineIndex"]]
        states = [state["data"] for state in machine.get("m_StateConstantArray", [])]
        state_names = [named(state["m_NameID"]) for state in states]

        def transitions(rows, state_names=state_names):
            result = []
            for row in rows:
                t = row["data"]
                destination = t["m_DestinationState"]
                entry = {"to": state_names[destination] if destination < len(state_names) else None}
                if destination >= SELECTOR:
                    entry["selector"] = destination - SELECTOR
                entry["conditions"] = [{"param": named(c["data"]["m_EventID"]),
                                        "mode": CONDITION_MODES.get(c["data"]["m_ConditionMode"],
                                                                    c["data"]["m_ConditionMode"]),
                                        "threshold": round(c["data"]["m_EventThreshold"], ROUND)}
                                       for c in t.get("m_ConditionConstantArray", [])]
                entry.update({
                    "duration": round(t["m_TransitionDuration"], ROUND),
                    "fixedDuration": bool(t["m_HasFixedDuration"]),
                    "offset": round(t["m_TransitionOffset"], ROUND),
                    "exitTime": round(t["m_ExitTime"], ROUND) if t["m_HasExitTime"] else None,
                    "interruption": INTERRUPTION.get(t["m_InterruptionSource"], t["m_InterruptionSource"]),
                })
                result.append(entry)
            return result

        exported = []
        for name, state in zip(state_names, states, strict=True):
            clips, blend = [], None
            for tree_index in state.get("m_BlendTreeConstantIndexArray", []):
                if tree_index < 0:
                    continue
                for node in state["m_BlendTreeConstantArray"][tree_index]["data"]["m_NodeArray"]:
                    clip = node["data"]["m_ClipID"]
                    if clip != NO_CLIP and clip >= 0:
                        clips.append(clip_id(clip))
                blend = blend_2d(state["m_BlendTreeConstantArray"][tree_index]["data"]["m_NodeArray"], clip_id, named)
            exported.append({
                "name": name,
                "clip": clips[0] if len(clips) == 1 else None,
                **({"clips": clips} if len(clips) > 1 else {}),
                **({"blend": blend} if blend else {}),
                "speed": round(state["m_Speed"], ROUND),
                **({"speedParam": named(state["m_SpeedParamID"])} if state.get("m_SpeedParamID") else {}),
                "loop": bool(state["m_Loop"]),
                "writeDefaults": bool(state["m_WriteDefaultValues"]),
                "transitions": transitions(state.get("m_TransitionConstantArray", [])),
            })
        layers.append({
            "name": named(data["m_Binding"]),
            "weight": round(data["m_DefaultWeight"], ROUND),
            "blending": {0: "override", 1: "additive"}.get(data.get("(int&)m_LayerBlendingMode", 0), "override"),
            "default": state_names[machine["m_DefaultState"]] if machine["m_DefaultState"] < len(states) else None,
            "anyState": transitions(machine.get("m_AnyStateTransitionConstantArray", [])),
            "states": exported,
        })
    return {"parameters": parameters, "layers": layers}
