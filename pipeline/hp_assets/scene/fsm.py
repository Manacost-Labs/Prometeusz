"""PlayMaker FSMs of the keyword spells as data: states, transitions and each action's parameters.

A PlayMakerFSM keeps its actions serialized in `actionData`: per action a type name and a run of parameters; each
parameter has a name, a `ParamDataType` and either bytes in `byteData` (numbers, vectors, colours, events, with a
"use variable" flag and the variable name after the value) or an index into one of the typed lists
(`fsmStringParams`, `fsmOwnerDefaultParams`, `unityObjectParams`...). Only what the player needs is decoded into
values; any other parameter keeps its type name and raw bytes.
"""

from __future__ import annotations

import itertools
import struct
from collections.abc import Callable

from hp_assets.scene.clips import number

# HutongGames.PlayMaker.ParamDataType, in enum order.
PARAM_TYPES = (
    "Integer", "Boolean", "Float", "String", "Color", "ObjectReference", "LayerMask", "Enum", "Vector2", "Vector3",
    "Vector4", "Rect", "Array", "Character", "AnimationCurve", "FsmFloat", "FsmInt", "FsmBool", "FsmString",
    "FsmGameObject", "FsmOwnerDefault", "FunctionCall", "FsmAnimationCurve", "FsmEvent", "FsmObject", "FsmColor",
    "Unsupported", "GameObject", "FsmVector3", "LayoutOption", "FsmRect", "FsmEventTarget", "FsmMaterial",
    "FsmTexture", "Quaternion", "FsmQuaternion", "FsmProperty", "FsmVector2", "FsmTemplateControl", "FsmVar",
    "CustomClass", "FsmArray", "FsmEnum",
)
# Value types in byteData: struct format of the value; Fsm* ones are followed by the variable flag and name.
BYTE_VALUES = {
    "Integer": "<i", "Boolean": "<?", "Float": "<f", "Enum": "<i", "LayerMask": "<i", "Vector2": "<2f",
    "Vector3": "<3f", "Vector4": "<4f", "Rect": "<4f", "Quaternion": "<4f", "Color": "<4f",
    "FsmFloat": "<f", "FsmInt": "<i", "FsmBool": "<?", "FsmVector2": "<2f", "FsmVector3": "<3f", "FsmColor": "<4f",
    "FsmRect": "<4f", "FsmQuaternion": "<4f",
}
# Fsm* value types may also sit in a typed list of actionData (paramByteDataSize 0, paramDataPos = index): 78 of
# 1531 parameters of the 37.2 keyword spells (poisonous, venomous, reborn) are stored that way.
TYPED_LISTS = {
    "FsmFloat": "fsmFloatParams", "FsmInt": "fsmIntParams", "FsmBool": "fsmBoolParams",
    "FsmVector2": "fsmVector2Params", "FsmVector3": "fsmVector3Params", "FsmColor": "fsmColorParams",
    "FsmRect": "fsmRectParams", "FsmQuaternion": "fsmQuaternionParams",
}
# Index types: the typed list in actionData that paramDataPos points into.
LISTS = {
    "String": "stringParams", "FsmString": "fsmStringParams", "FsmGameObject": "fsmGameObjectParams",
    "FsmOwnerDefault": "fsmOwnerDefaultParams", "ObjectReference": "unityObjectParams",
    "GameObject": "unityObjectParams", "FsmObject": "fsmObjectParams", "FsmMaterial": "fsmObjectParams",
    "FsmTexture": "fsmObjectParams", "AnimationCurve": "animationCurveParams",
    "FsmAnimationCurve": "animationCurveParams", "FunctionCall": "functionCallParams",
    "FsmEventTarget": "fsmEventTargetParams", "FsmProperty": "fsmPropertyParams",
    "FsmTemplateControl": "fsmTemplateControlParams", "LayoutOption": "layoutOptionParams", "FsmVar": "fsmVarParams",
    "FsmArray": "fsmArrayParams", "FsmEnum": "fsmEnumParams",
}

# iTween.EaseType in enum order (the iTween library the client bundles); R3D checked 16, 21 and 30 against the client.
EASE_TYPES = (
    "easeInQuad", "easeOutQuad", "easeInOutQuad", "easeInCubic", "easeOutCubic", "easeInOutCubic", "easeInQuart",
    "easeOutQuart", "easeInOutQuart", "easeInQuint", "easeOutQuint", "easeInOutQuint", "easeInSine", "easeOutSine",
    "easeInOutSine", "easeInExpo", "easeOutExpo", "easeInOutExpo", "easeInCirc", "easeOutCirc", "easeInOutCirc",
    "linear", "spring", "easeInBounce", "easeOutBounce", "easeInOutBounce", "easeInBack", "easeOutBack",
    "easeInOutBack", "easeInElastic", "easeOutElastic", "easeInOutElastic", "punch",
)

Ref = Callable[[dict], object]  # PPtr -> {"node": path} inside the prefab, or an `<bundle>:<name>` label


def type_name(code: int) -> str:
    return PARAM_TYPES[code] if 0 <= code < len(PARAM_TYPES) else f"Type{code}"


def plain(values) -> object:
    values = [number(v) if isinstance(v, float) else v for v in values]
    return values[0] if len(values) == 1 else values


def variable(name: str, value=None) -> dict:
    """A parameter that reads an FSM variable. PlayMaker's "None" (an optional parameter left unset, e.g.
    `iTweenScaleTo.speed`) is the variable flag without a name: {"none": true}, never a value to use."""
    if not name:
        return {"none": True}
    return {"var": name} if value is None else {"var": name, "value": value}


def byte_value(kind: str, raw: bytes) -> object:
    """A byteData parameter: the value, or a variable when it reads one."""
    if kind == "FsmEvent":
        return raw.decode("utf-8", "replace") or None
    fmt = BYTE_VALUES[kind]
    size = struct.calcsize(fmt)
    value = plain(struct.unpack_from(fmt, raw))
    if kind.startswith("Fsm") and len(raw) > size and raw[size]:
        return variable(raw[size + 1 :].decode("utf-8", "replace"), value)
    return value


def typed_value(kind: str, item: dict) -> object:
    """An Fsm* value kept in its typed list: {value, useVariable, name, ...}."""
    value = item.get("value")
    if isinstance(value, dict):
        value = [number(v) for v in value.values()]
    elif isinstance(value, float):
        value = number(value)
    elif kind == "FsmBool":
        value = bool(value)
    return variable(item.get("name", ""), value) if item.get("useVariable") else value


def curve_keys(curve: dict) -> list[list]:
    return [[number(k["time"]), number(k["value"]), number(k["inSlope"]), number(k["outSlope"])]
            for k in curve.get("m_Curve", [])]


def list_value(kind: str, item, ref: Ref) -> object:
    """A parameter kept in one of the typed lists."""
    if kind == "String":
        return item
    if kind in ("ObjectReference", "GameObject"):
        return ref(item)
    if kind == "FsmString":
        return variable(item["name"], item["value"]) if item.get("useVariable") else item.get("value")
    if kind == "FsmGameObject":
        return variable(item["name"]) if item.get("useVariable") else ref(item.get("value"))
    if kind == "FsmOwnerDefault":
        option = item.get("ownerOption", 0)
        if option == 0:
            return "owner"
        return list_value("FsmGameObject", item.get("gameObject", {}), ref)
    if kind in ("FsmObject", "FsmMaterial", "FsmTexture"):
        return variable(item["name"]) if item.get("useVariable") else ref(item.get("value"))
    if kind in ("AnimationCurve", "FsmAnimationCurve"):
        return {"keys": curve_keys(item.get("curve", item))}
    if kind == "FsmEnum":
        if item.get("useVariable"):
            return variable(item["name"])
        return {"enum": item.get("enumName"), "value": item.get("intValue")}
    if kind == "FsmEventTarget":
        return {"target": item.get("target"), "excludeSelf": item.get("excludeSelf", {}).get("value")}
    if kind == "FsmVar":
        return {"var": item.get("variableName"), "type": item.get("type")}
    return {"type": kind}


def param_items(data: dict, ref: Ref, index: int) -> list[tuple[str, str, object]]:
    """The parameters of action `index` of a state's `actionData` in their order: (name, type, value). The items of
    an array parameter follow it as parameters of their own, often without a name (AudioPlayRandomClipAction's
    `m_Sounds` and `m_Weights`): this list keeps them, `actions` keeps the last of a name."""
    starts = [*data.get("actionStartIndex", []), len(data.get("paramName", []))]
    blob = bytes(data.get("byteData", b""))
    items: list[tuple[str, str, object]] = []
    for p in range(starts[index], starts[index + 1]):
        name = data["paramName"][p]
        kind = type_name(data["paramDataType"][p])
        position = data["paramDataPos"][p]
        size = data["paramByteDataSize"][p]
        try:
            if kind in TYPED_LISTS and size == 0:
                value = typed_value(kind, data[TYPED_LISTS[kind]][position])
            elif kind in BYTE_VALUES or kind == "FsmEvent":
                value = byte_value(kind, blob[position : position + size])
            elif kind in LISTS:
                value = list_value(kind, data.get(LISTS[kind], [])[position], ref)
            elif kind == "Array":  # its items follow as the next parameters, kept as they decode
                value = {"array": data["arrayParamTypes"][position], "size": data["arrayParamSizes"][position]}
            else:
                value = {"type": kind, "raw": blob[position : position + size].hex()}
        except (IndexError, KeyError, struct.error) as error:
            value = {"type": kind, "error": str(error)}
        items.append((name, kind, value))
    return items


def actions(data: dict, ref: Ref) -> list[dict]:
    """Decoded actions of one state's `actionData`."""
    enabled = data.get("actionEnabled", [])
    return [
        {
            "action": full_name.rsplit(".", 1)[-1],
            "enabled": bool(enabled[index]) if index < len(enabled) else True,
            "params": with_items(param_items(data, ref, index)),
        }
        for index, full_name in enumerate(data.get("actionNames", []))
    ]


def with_items(params: list[tuple[str, str, object]]) -> dict:
    """An action's parameters by name; an array also carries the unnamed parameters after it as its `items`
    (ColorInterpolate's `colors`)."""
    result: dict = {}
    array, left = None, 0
    for name, kind, value in params:
        if array is not None and left and not name:
            array.setdefault("items", []).append(value)
            left -= 1
        else:
            array, left = (value, value.get("size", 0)) if kind == "Array" and isinstance(value, dict) else (None, 0)
        result[name] = value
    return result


def fsm_json(tree: dict, ref: Ref) -> dict:
    """A PlayMakerFSM MonoBehaviour -> {name, start, events, states: [{name, transitions, actions, sequence?}],
    global}. `sequence` (PlayMaker's `isSequence`, P2k): the state runs its actions one after another, each when the
    one before it finished, instead of all at once."""
    fsm = tree["fsm"]
    return {
        "name": fsm.get("name", ""),
        "start": fsm.get("startState", ""),
        "events": [event["name"] for event in fsm.get("events", [])],
        "global": [{"event": t["fsmEvent"]["name"], "to": t["toState"]} for t in fsm.get("globalTransitions", [])],
        "states": [
            {
                "name": state["name"],
                "transitions": [{"event": t["fsmEvent"]["name"], "to": t["toState"]} for t in state["transitions"]],
                "actions": actions(state["actionData"], ref),
                **({"sequence": True} if state.get("isSequence") else {}),
            }
            for state in fsm.get("states", [])
        ],
        "variables": variables(fsm.get("variables", {})),
    }


def variables(data: dict) -> dict:
    """FSM variables with their default values (floats, ints, bools, vectors, colours, strings)."""
    result = {}
    for field, read in (
        ("floatVariables", lambda v: number(v["value"])),
        ("intVariables", lambda v: v["value"]),
        ("boolVariables", lambda v: bool(v["value"])),
        ("stringVariables", lambda v: v["value"]),
        ("vector3Variables", lambda v: [number(v["value"][a]) for a in "xyz"]),
        ("colorVariables", lambda v: [number(v["value"][a]) for a in "rgba"]),
    ):
        for variable in data.get(field, []):
            result[variable["name"]] = read(variable)
    return result


# What a particle effect needs from its FSM (K3a): the actions that play, stop, show, activate, move or scale a node of
# the effect prefab, with the time each one runs at. Short PlayMaker type -> op of `particles.json`.
NODE_OPS = {
    "ParticlePlayAction": "play", "ParticleStopAction": "stop",
    "SetVisibilityRecursiveAction": "show", "SetVisibility": "show", "ActivateGameObject": "active",
    "iTweenMoveTo": "move", "iTweenMoveAdd": "moveBy", "iTweenScaleTo": "scale", "SetScale": "scale",
    "SetPosition": "position", "iTweenRotateTo": "rotate",
    "AnimationPlaythroughAction": "anim", "PlayAnimation": "anim",
    # P2g: the actor the spell works on (the sold, swapped, merged minion) and the materials its glows fade
    "ActorSetVisibility": "show", "ActorSetVisibilityRecursiveAction": "show", "AddAnimationClip": "addClip",
    "SetMaterialFloat": "material", "SetMaterialColor": "material",
}
# Actions that drive an FSM float variable along a curve, which other actions read every frame (the sold coin's
# CoinScale -> SetScale, P2g): op `float` with the variable and the curve's keys.
FLOAT_CURVES = ("AnimateFloat", "AnimateFloatV2")
FLOAT_EASES = ("EaseFloat",)  # from -> to over time with an iTween ease: op `float` with from, to, time, ease
# The same for a colour variable (P2k: freeze's RenderPlaneAlpha, which SetMaterialColor puts on the wipe's surface
# every frame): op `color` with from, to (RGBA), time, ease.
COLOR_EASES = ("EaseColor",)
# ColorInterpolate leads a colour variable through its `colors`, evenly over its time (the light lines of a hero card
# being played, ScryColor), FloatInterpolate a float from one number to another: ops `color` and `float` as above, one
# for each step, with the linear ease.
INTERPOLATIONS = ("ColorInterpolate", "FloatInterpolate")
LINEAR = 21  # iTween.EaseType.linear
# Actions whose own length keeps their state from finishing (PlayMaker sends FINISHED once every action is done).
TIMED_ACTIONS = ("iTween", "Ease")
STEP_LIMIT = 64  # states followed from one entry; FSMs loop back (an idle state), a chain never needs more


def _value(param) -> object:
    """A parameter's value: a variable's default stands in for the variable; PlayMaker's None is None."""
    if isinstance(param, dict):
        if param.get("none"):
            return None
        if "var" in param:
            return param.get("value")
    return param


def _seconds(param) -> float:
    value = _value(param)
    return float(value) if isinstance(value, int | float) else 0.0


def _target(action: dict, owner: str) -> dict | None:
    """The node an action works on: `{node}` (path in the prefab), `{var}` (an FSM variable the game's code sets)."""
    params = action["params"]
    target = params.get("m_GameObject", params.get("gameObject", params.get("m_ActorObject")))
    if target == "owner":
        return {"node": owner}
    if isinstance(target, dict) and ("node" in target or target.get("var")):
        return {"node": target["node"]} if "node" in target else {"var": target["var"]}
    return None


def _vector(params: dict, name: str) -> list | None:
    """`vector*` of an iTween/Set action; SetScale/SetPosition also take x, y, z (None keeps that axis)."""
    vector = _value(params.get(name))
    axes = [_value(params.get(axis)) for axis in "xyz"]
    if isinstance(vector, list) and len(vector) == 3:
        return [v if a is None else a for v, a in zip(vector, axes, strict=True)]
    if any(a is not None for a in axes):
        return axes
    return None


def curve_end(curve) -> float:
    """The time of a curve parameter's last key (`{keys: [[t, v, in, out], ...]}`), 0 without keys."""
    keys = curve.get("keys") if isinstance(curve, dict) else None
    return max((float(key[0]) for key in keys or []), default=0.0)


def float_op(action: dict) -> dict | None:
    """An AnimateFloat as `{op: float, var, keys}`: the variable follows the curve from the op's time (seconds since
    the state started, as PlayMaker evaluates it). AnimateFloatV2 adds what its base `AnimateFsmAction` takes: `time`
    (the curve stretched over it), `speed` (divides it), `delay` (folded into the op's time), `calculation` (how the
    curve's value meets the variable's: PlayMaker's Calculation enum by number) and `ignoreCurveOffset`. An EaseFloat
    is `{op: float, var, from, to, time, ease}`, its `delay` folded into the op's time."""
    params = action["params"]
    target = params.get("floatVariable")
    if not (isinstance(target, dict) and target.get("var")):
        return None
    if action["action"] in FLOAT_EASES:
        return {"op": "float", "var": target["var"], "from": _value(params.get("fromValue")),
                "to": _value(params.get("toValue")), "time": _seconds(params.get("time")),
                "ease": _value(params.get("easeType")), "delay": _seconds(params.get("delay"))}
    curve = params.get("animCurve")
    if not (isinstance(curve, dict) and curve.get("keys")):
        return None
    op = {"op": "float", "var": target["var"], "keys": curve["keys"]}
    if action["action"] == "AnimateFloatV2":
        for name in ("time", "speed", "calculation", "ignoreCurveOffset"):
            if (value := _value(params.get(name))) is not None:
                op[name] = value
        op["delay"] = _seconds(params.get("delay"))
    return op


def color_op(action: dict) -> dict | None:
    """An EaseColor as `{op: color, var, from, to, time, ease}` (RGBA, an iTween ease index), its `delay` folded into
    the op's time; `reverse` only when set (PlayMaker then eases from `to` back to `from`)."""
    params = action["params"]
    target = params.get("colorVariable")
    if not (isinstance(target, dict) and target.get("var")):
        return None
    op = {"op": "color", "var": target["var"], "from": _value(params.get("fromValue")),
          "to": _value(params.get("toValue")), "time": _seconds(params.get("time")),
          "ease": _value(params.get("easeType")), "delay": _seconds(params.get("delay"))}
    if _value(params.get("reverse")):
        op["reverse"] = True
    return op


def interpolate_ops(action: dict) -> list[dict]:
    """The ops of a ColorInterpolate or a linear FloatInterpolate (`INTERPOLATIONS`)."""
    params = action["params"]
    is_color = action["action"] == "ColorInterpolate"
    target = params.get("storeColor" if is_color else "storeResult")
    if not action.get("enabled", True) or not (isinstance(target, dict) and target.get("var")):
        return []
    if is_color:
        colors = params.get("colors")
        values = [_value(item) for item in (colors.get("items") or [])] if isinstance(colors, dict) else []
    else:
        values = [_value(params.get("fromFloat")), _value(params.get("toFloat"))] if not params.get("mode") else []
    step = _seconds(params.get("time")) / max(1, len(values) - 1)
    return [{"op": "color" if is_color else "float", "var": target["var"], "from": first, "to": second,
             "time": round(step, 6), "ease": LINEAR, "delay": round(i * step, 6)}
            for i, (first, second) in enumerate(itertools.pairwise(values))]


def action_ops(action: dict, owner: str) -> list[dict]:
    """The ops of one action: none, one (`node_op`), or an interpolation's steps."""
    if action["action"] in INTERPOLATIONS:
        return interpolate_ops(action)
    op = node_op(action, owner)
    return [] if op is None else [op]


def curve_length(action: dict) -> float:
    """How long an AnimateFloat runs: its curve's last key; an AnimateFloatV2 its delay plus its `time` (else the
    curve's) divided by its `speed`."""
    params = action["params"]
    if action["action"] != "AnimateFloatV2":
        return curve_end(params.get("animCurve"))
    duration = _value(params.get("time"))
    speed = _value(params.get("speed")) or 1.0
    duration = float(duration) if isinstance(duration, int | float) else curve_end(params.get("animCurve"))
    return _seconds(params.get("delay")) + duration / float(speed)


def node_op(action: dict, owner: str) -> dict | None:
    """One action as an op `{op, node|var, delay, ...}`, or None for actions particles do not need."""
    if action["action"] in (*FLOAT_CURVES, *FLOAT_EASES):
        return float_op(action) if action.get("enabled", True) else None
    if action["action"] in COLOR_EASES:
        return color_op(action) if action.get("enabled", True) else None
    kind = NODE_OPS.get(action["action"])
    if kind is None or not action.get("enabled", True):
        return None
    target = _target(action, owner)
    if target is None:
        return None
    params = action["params"]
    op: dict = {"op": kind, **target}
    if kind in ("play", "stop"):
        op["children"] = bool(_value(params.get("m_IncludeChildren")))
    elif kind == "show" and action["action"].startswith("Actor"):
        # the actor with everything on it (ActorSetVisibility), or as the recursive action says
        op["visible"] = bool(_value(params.get("m_Visible")))
        op["children"] = bool(_value(params.get("m_IncludeChildren", True)))
        op["actor"] = True
    elif kind == "show":
        op["visible"] = bool(_value(params.get("visible")))
        op["children"] = action["action"] == "SetVisibilityRecursiveAction" and bool(
            _value(params.get("includeChildren", True)))
    elif kind == "addClip":
        op["name"] = _value(params.get("animationName"))
        clip = params.get("animationClip")
        if isinstance(clip, dict) and clip.get("clip"):
            op["clip"] = clip["clip"]
    elif kind == "material":
        is_float = action["action"] == "SetMaterialFloat"
        value = params.get("floatValue" if is_float else "color")
        op["prop"] = _value(params.get("namedFloat" if is_float else "namedColor"))
        op["index"] = _value(params.get("materialIndex")) or 0
        from_variable = isinstance(value, dict) and value.get("var")
        op["value"] = {"var": value["var"], "value": value.get("value")} if from_variable else _value(value)
        if _value(params.get("everyFrame")):
            op["everyFrame"] = True
    elif kind == "active":
        op["value"] = bool(_value(params.get("activate")))
        op["children"] = bool(_value(params.get("recursive")))
    elif kind == "anim":
        op["name"] = _value(params.get("m_AnimName", params.get("animName")))
    else:
        source = {"move": "transformPosition", "moveBy": None, "scale": "transformScale", "rotate": "transformRotation",
                  "position": None}[kind]
        vector_name = {"move": "vectorPosition", "moveBy": "vector", "scale": "vectorScale", "rotate": "vectorRotation",
                       "position": "vector"}[kind]
        if action["action"] == "SetScale":
            vector_name = "vector"
        reference = params.get(source) if source else None
        vector = params.get(vector_name)
        axes = [params.get(axis) for axis in "xyz"]
        if isinstance(reference, dict) and ("node" in reference or reference.get("var")):
            op["to"] = {"node": reference["node"]} if "node" in reference else {"var": reference["var"]}
        elif isinstance(vector, dict) and vector.get("var"):  # set by the game's code (the hero's position)
            op["to"] = {"var": vector["var"], "value": vector.get("value")}
        elif all(isinstance(a, dict) and a.get("var") for a in axes) and len({a["var"] for a in axes}) == 1:
            # x, y and z read one FSM variable (an AnimateFloat drives it: the coin's CoinScale): uniform, by name
            op["to"] = {"var": axes[0]["var"], "value": axes[0].get("value")}
        else:
            op["to"] = _vector(params, vector_name)
        if _value(params.get("everyFrame")):
            op["everyFrame"] = True
        if "space" in params:
            op["space"] = _value(params["space"])  # UnityEngine.Space: 0 world, 1 self (local)
        if action["action"].startswith("iTween"):
            op["time"] = _seconds(params.get("time"))
            op["ease"] = _value(params.get("easeType"))
    if action["action"].startswith("iTween"):
        op["delay"] = _seconds(params.get("delay"))
    return op


ClipLength = Callable[[str, dict | None], float | None]  # (clip name, the action's target) -> seconds


def action_length(action: dict, clip_length: ClipLength = lambda name, target: None, owner: str = "") -> float:
    """How long one action runs before it finishes: a Wait its time (a RandomWaitAction its longest), a tween or ease
    its delay plus its time, a float curve its `curve_length`, a played clip its length; any other action at once."""
    params = action["params"]
    if action["action"] == "Wait":
        return _seconds(params.get("time"))
    if action["action"] == "RandomWaitAction":
        return max(_seconds(params.get("m_MinTime")), _seconds(params.get("m_MaxTime")))
    if action["action"].startswith(TIMED_ACTIONS) and "time" in params:
        return _seconds(params.get("delay")) + _seconds(params.get("time"))
    if action["action"] in FLOAT_CURVES:
        return curve_length(action)
    if action["action"] in ("AnimationPlaythroughAction", "PlayAnimation"):
        name = _value(params.get("m_AnimName", params.get("animName"))) or ""
        return clip_length(name, _target(action, owner)) or 0.0
    return 0.0


def sequence(state: dict, clip_length: ClipLength = lambda name, target: None, owner: str = "") -> tuple[list, float]:
    """A sequence state (`sequence`, P2k): each enabled action starts when the one before it finished. Returns
    `([(action, start)], length)`; a Wait that sends its event leaves the state there, the actions after it never
    run (37.2: the Deity sigil's HideText holds the progress 0.75 s, shrinks it in 0.2 s, waits 0.2 s, hides it)."""
    steps, t = [], 0.0
    for action in state["actions"]:
        if not action.get("enabled", True):
            continue
        steps.append((action, t))
        t += action_length(action, clip_length, owner)
        if action["action"] == "Wait" and action["params"].get("finishEvent"):
            break
    return steps, t


def state_ops(state: dict, owner: str, clip_length: ClipLength = lambda name, target: None) -> list[dict]:
    """The ops of a state's actions; in a sequence state each op's `delay` adds the time its action starts at."""
    if not state.get("sequence"):
        return [op for action in state["actions"] for op in action_ops(action, owner)]
    ops = []
    for action, start in sequence(state, clip_length, owner)[0]:
        for op in action_ops(action, owner):
            op["delay"] = round(start + op.get("delay", 0.0), 6)
            ops.append(op)
    return ops


def state_length(state: dict, clip_length: ClipLength = lambda name, target: None, owner: str = "") -> float:
    """How long a state runs before FINISHED: its Wait (a RandomWaitAction at its longest), else the longest tween or
    ease, else a played clip's length (AnimationPlaythroughAction and PlayAnimation wait for their clip, looked up on
    the node it plays on). Sounds are not timed: their length is not in the FSM. A sequence state lasts as long as
    its actions one after another."""
    if state.get("sequence"):
        return sequence(state, clip_length, owner)[1]
    actions = [a for a in state["actions"] if a.get("enabled", True)]
    waits = [action_length(a) for a in actions if a["action"] in ("Wait", "RandomWaitAction")]
    if waits:
        return max(waits)
    return max([action_length(a, clip_length, owner) for a in actions], default=0.0)


def entry_state(fsm: dict, entry: str | None) -> str:
    """The state an effect starts in: a state by name, else a global event (`Birth`, `Death`), else for no entry the
    `Birth` event when the FSM has one, else its start state."""
    names = {state["name"] for state in fsm["states"]}
    events = {transition["event"]: transition["to"] for transition in fsm.get("global", [])}
    if entry is None:
        return events.get("Birth", fsm["start"])
    if entry in names:
        return entry
    if entry in events:
        return events[entry]
    raise KeyError(f"FSM {fsm.get('name')!r} has no state or global event {entry!r}")


def timeline(fsm: dict, entry: str | None, owner: str, branch: dict[str, str] | None = None,
             clip_length: ClipLength = lambda name, target: None) -> dict:
    """Ops of the states an effect runs through from `entry`, each at its time from the entry: a state hands over on
    FINISHED after `state_length`, or on the event `branch` names for it (a state that tests a tag). The chain ends
    at a state with nowhere to go on FINISHED (it waits for the game's next event), or at one already run.

    Returns `{ops, states: [[name, t]], end, waits, until}`: `end` is when the last state was entered plus its length;
    `waits` names the last state when it leaves only on an event of the game; `until`: `none` (a state without
    transitions), `event` (one waiting for an event) or `loop` (back at a state it ran, or STEP_LIMIT)."""
    states = {state["name"]: state for state in fsm["states"]}
    branch = branch or {}
    added: dict[tuple, str] = {}  # (target, name) -> clip id an AddAnimationClip gave the target under that name

    def length_of(name: str, target: dict | None) -> float | None:
        key = (tuple(sorted((target or {}).items())), name)
        return clip_length(name, {"clip": added[key]} if key in added else target)
    name: str | None = entry_state(fsm, entry)
    t = 0.0
    ops: list[dict] = []
    visited: list[list] = []
    last = None
    while name is not None and name not in {v[0] for v in visited} and len(visited) < STEP_LIMIT:
        state = states[name]
        visited.append([name, round(t, 6)])
        for op in state_ops(state, owner, length_of):
            delay = op.pop("delay", 0.0)
            ops.append({"t": round(t + delay, 6), **op, "state": name})
        for op in state_ops(state, owner):
            if op["op"] == "addClip" and op.get("clip"):
                target = {k: op[k] for k in ("node", "var") if k in op}
                added[(tuple(sorted(target.items())), op["name"])] = op["clip"]
        length = state_length(state, length_of, owner)
        event = branch.get(name, "FINISHED")
        # a transition without a target state (PlayMaker stores "": 37.2 Card_Hand_Ally_SummonOut NONE) goes nowhere
        following = next((tr["to"] for tr in state["transitions"] if tr["event"] == event), None) or None
        last = state
        t += length
        name = following
    waits = None
    if last is not None and name is None and any(tr["event"] != "FINISHED" for tr in last["transitions"]):
        waits = last["name"]
    until = "loop" if name is not None else "none" if last is None or not last["transitions"] else "event"
    ops.sort(key=lambda op: op["t"])
    return {"ops": ops, "states": visited, "end": round(t, 6), "waits": waits, "until": until}
