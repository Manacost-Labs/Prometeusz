"""PlayMaker FSMs of the keyword spells as data: states, transitions and each action's parameters.

A PlayMakerFSM keeps its actions serialized in `actionData`: per action a type name and a run of parameters; each
parameter has a name, a `ParamDataType` and either bytes in `byteData` (numbers, vectors, colours, events, with a
"use variable" flag and the variable name after the value) or an index into one of the typed lists
(`fsmStringParams`, `fsmOwnerDefaultParams`, `unityObjectParams`...). Only what the player needs is decoded into
values; any other parameter keeps its type name and raw bytes.
"""

from __future__ import annotations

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


def actions(data: dict, ref: Ref) -> list[dict]:
    """Decoded actions of one state's `actionData`."""
    names = data.get("actionNames", [])
    starts = [*data.get("actionStartIndex", []), len(data.get("paramName", []))]
    enabled = data.get("actionEnabled", [])
    blob = bytes(data.get("byteData", b""))
    result = []
    for index, full_name in enumerate(names):
        params: dict[str, object] = {}
        for p in range(starts[index], starts[index + 1]):
            name = data["paramName"][p]
            kind = type_name(data["paramDataType"][p])
            position = data["paramDataPos"][p]
            size = data["paramByteDataSize"][p]
            try:
                if kind in TYPED_LISTS and size == 0:
                    params[name] = typed_value(kind, data[TYPED_LISTS[kind]][position])
                elif kind in BYTE_VALUES or kind == "FsmEvent":
                    params[name] = byte_value(kind, blob[position : position + size])
                elif kind in LISTS:
                    params[name] = list_value(kind, data.get(LISTS[kind], [])[position], ref)
                elif kind == "Array":  # its items follow as the next parameters, kept as they decode
                    params[name] = {"array": data["arrayParamTypes"][position],
                                    "size": data["arrayParamSizes"][position]}
                else:
                    params[name] = {"type": kind, "raw": blob[position : position + size].hex()}
            except (IndexError, KeyError, struct.error) as error:
                params[name] = {"type": kind, "error": str(error)}
        result.append({
            "action": full_name.rsplit(".", 1)[-1],
            "enabled": bool(enabled[index]) if index < len(enabled) else True,
            "params": params,
        })
    return result


def fsm_json(tree: dict, ref: Ref) -> dict:
    """A PlayMakerFSM MonoBehaviour -> {name, start, events, states: [{name, transitions, actions}], global}."""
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
