"""PlayMaker action parameters decode from byteData and the typed lists, variables stay named."""

import struct

from hp_assets.scene.fsm import PARAM_TYPES, fsm_json

T = {name: code for code, name in enumerate(PARAM_TYPES)}


class ActionData:
    """Builds `actionData` the way PlayMaker serializes it: one byte blob, typed lists, one row per parameter."""

    def __init__(self) -> None:
        self.data = {
            "actionNames": [], "actionEnabled": [], "actionStartIndex": [], "paramName": [], "paramDataType": [],
            "paramDataPos": [], "paramByteDataSize": [], "byteData": b"", "fsmOwnerDefaultParams": [],
            "fsmStringParams": [], "unityObjectParams": [], "fsmGameObjectParams": [], "fsmBoolParams": [],
            "fsmFloatParams": [], "fsmVector3Params": [], "fsmColorParams": [],
        }

    def action(self, name: str, enabled: bool = True) -> "ActionData":
        self.data["actionNames"].append(name)
        self.data["actionEnabled"].append(int(enabled))
        self.data["actionStartIndex"].append(len(self.data["paramName"]))
        return self

    def raw(self, name: str, kind: str, payload: bytes) -> "ActionData":
        self.data["paramName"].append(name)
        self.data["paramDataType"].append(T[kind])
        self.data["paramDataPos"].append(len(self.data["byteData"]))
        self.data["paramByteDataSize"].append(len(payload))
        self.data["byteData"] += payload
        return self

    def listed(self, name: str, kind: str, field: str, item) -> "ActionData":
        self.data["paramName"].append(name)
        self.data["paramDataType"].append(T[kind])
        self.data["paramDataPos"].append(len(self.data[field]))
        self.data["paramByteDataSize"].append(0)
        self.data[field].append(item)
        return self


def taunt_birth() -> dict:
    """Shaped like the taunt shield's birth state in R3D: SetScale 0.1, then iTweenScaleTo 0.9776 over 0.4 s."""
    data = (
        ActionData()
        .action("HutongGames.PlayMaker.Actions.SetScale")
        .listed("gameObject", "FsmOwnerDefault", "fsmOwnerDefaultParams", {"ownerOption": 0})
        .raw("vector", "FsmVector3", struct.pack("<3f", 0, 0, 0) + b"\x01" + b"StartScale")
        .raw("x", "FsmFloat", struct.pack("<f", 0.1) + b"\x00")
        .raw("everyFrame", "Boolean", b"\x00")
        .action("HutongGames.PlayMaker.Actions.iTweenScaleTo")
        .listed("gameObject", "FsmOwnerDefault", "fsmOwnerDefaultParams",
                {"ownerOption": 1, "gameObject": {"value": {"m_FileID": 0, "m_PathID": 42}, "useVariable": 0,
                                                  "name": ""}})
        .listed("id", "FsmString", "fsmStringParams", {"value": "", "useVariable": 0, "name": ""})
        .raw("vectorScale", "FsmVector3", struct.pack("<3f", 0.9776, 0.9776, 0.9776) + b"\x00")
        .raw("time", "FsmFloat", struct.pack("<f", 0.4) + b"\x00")
        .raw("easeType", "Enum", struct.pack("<i", 30))
        .raw("startEvent", "FsmEvent", b"")
        .raw("finishEvent", "FsmEvent", b"FINISHED")
        .raw("realTime", "FsmBool", b"\x00\x00")
        .action("HutongGames.PlayMaker.Actions.Wait", enabled=False)
        .raw("time", "FsmFloat", struct.pack("<f", 0.0) + b"\x01" + b"Delay")
    ).data
    return {
        "m_Enabled": 1,
        "fsm": {
            "name": "Taunt",
            "startState": "Idle",
            "events": [{"name": "BIRTH"}, {"name": "FINISHED"}],
            "globalTransitions": [{"fsmEvent": {"name": "BIRTH"}, "toState": "Birth"}],
            "states": [
                {"name": "Idle", "transitions": [], "actionData": ActionData().data},
                {"name": "Birth", "transitions": [{"fsmEvent": {"name": "FINISHED"}, "toState": "Idle"}],
                 "actionData": data},
            ],
            "variables": {"floatVariables": [{"name": "Delay", "value": 0.25}],
                          "vector3Variables": [{"name": "StartScale", "value": {"x": 0.1, "y": 0.1, "z": 0.1}}]},
        },
    }


def names(pointer):
    return {42: "Taunt_Shield_mesh"}.get(pointer["m_PathID"])


def test_states_and_transitions():
    fsm = fsm_json(taunt_birth(), names)
    assert fsm["name"] == "Taunt" and fsm["start"] == "Idle" and fsm["events"] == ["BIRTH", "FINISHED"]
    assert fsm["global"] == [{"event": "BIRTH", "to": "Birth"}]
    assert [s["name"] for s in fsm["states"]] == ["Idle", "Birth"]
    assert fsm["states"][1]["transitions"] == [{"event": "FINISHED", "to": "Idle"}]
    assert fsm["variables"] == {"Delay": 0.25, "StartScale": [0.1, 0.1, 0.1]}


def test_action_parameters_decode_by_type():
    set_scale, tween, wait = fsm_json(taunt_birth(), names)["states"][1]["actions"]
    assert set_scale["action"] == "SetScale" and set_scale["enabled"]
    assert set_scale["params"] == {"gameObject": "owner", "vector": {"var": "StartScale", "value": [0.0, 0.0, 0.0]},
                                   "x": 0.1, "everyFrame": False}
    assert tween["action"] == "iTweenScaleTo"
    assert tween["params"] == {
        "gameObject": "Taunt_Shield_mesh", "id": "", "vectorScale": [0.9776, 0.9776, 0.9776], "time": 0.4,
        "easeType": 30, "startEvent": None, "finishEvent": "FINISHED", "realTime": False,
    }
    assert not wait["enabled"] and wait["params"] == {"time": {"var": "Delay", "value": 0.0}}


def test_an_unknown_type_keeps_its_bytes():
    data = ActionData().action("X.Custom").raw("blob", "Unsupported", b"\x01\x02").data
    tree = {"fsm": {"states": [{"name": "S", "transitions": [], "actionData": data}]}}
    action = fsm_json(tree, names)["states"][0]["actions"][0]
    assert action["params"] == {"blob": {"type": "Unsupported", "raw": "0102"}}


def test_fsm_values_kept_in_the_typed_lists_decode():
    """37.2 poisonous/venomous/reborn: 78 parameters have no bytes; their values sit in fsmBoolParams and the like."""
    data = (
        ActionData()
        .action("HutongGames.PlayMaker.Actions.SetVisibility")
        .listed("visible", "FsmBool", "fsmBoolParams", {"value": 1, "useVariable": 0, "name": ""})
        .listed("toggle", "FsmBool", "fsmBoolParams", {"value": 0, "useVariable": 0, "name": ""})
        .action("HutongGames.PlayMaker.Actions.Wait")
        .listed("time", "FsmFloat", "fsmFloatParams", {"value": 0.6, "useVariable": 0, "name": ""})
        .action("HutongGames.PlayMaker.Actions.SetScale")
        .listed("vector", "FsmVector3", "fsmVector3Params",
                {"value": {"x": 1.0, "y": 0.5, "z": 1.0}, "useVariable": 1, "name": "Size"})
        .action("HutongGames.PlayMaker.Actions.SetMaterialColor")
        .listed("color", "FsmColor", "fsmColorParams",
                {"value": {"r": 0.2, "g": 1.0, "b": 0.1, "a": 1.0}, "useVariable": 0, "name": ""})
    ).data
    tree = {"fsm": {"states": [{"name": "BirthState", "transitions": [], "actionData": data}]}}
    visibility, wait, scale, color = fsm_json(tree, names)["states"][0]["actions"]
    # the client stores FsmBool as 0/1: JSON must carry true/false (the player compares with === true)
    assert visibility["params"]["visible"] is True and visibility["params"]["toggle"] is False
    assert wait["params"] == {"time": 0.6}
    assert scale["params"] == {"vector": {"var": "Size", "value": [1.0, 0.5, 1.0]}}
    assert color["params"] == {"color": [0.2, 1.0, 0.1, 1.0]}


def test_a_variable_flag_without_a_name_is_none_not_a_value():
    """PlayMaker's "None": iTweenScaleTo.speed left unset reads {var: "", value: 0} and must not mean speed 0."""
    data = (
        ActionData()
        .action("HutongGames.PlayMaker.Actions.iTweenScaleTo")
        .raw("speed", "FsmFloat", struct.pack("<f", 0.0) + b"\x01")
        .listed("id", "FsmString", "fsmStringParams", {"value": "", "useVariable": 1, "name": ""})
        .listed("delay", "FsmFloat", "fsmFloatParams", {"value": 0.0, "useVariable": 1, "name": ""})
    ).data
    tree = {"fsm": {"states": [{"name": "S", "transitions": [], "actionData": data}]}}
    action = fsm_json(tree, names)["states"][0]["actions"][0]
    assert action["params"] == {"speed": {"none": True}, "id": {"none": True}, "delay": {"none": True}}


def test_a_sequence_state_says_so_and_the_others_carry_no_flag():
    """P2k: PlayMaker's `isSequence` (37.2: the Deity sigil's HideText) runs a state's actions one after another; only
    such a state gets `sequence`, the others stay as they were (fsm.json does not grow)."""
    tree = taunt_birth()
    tree["fsm"]["states"][1]["isSequence"] = 1
    tree["fsm"]["states"][0]["isSequence"] = 0
    idle, birth = fsm_json(tree, names)["states"]
    assert birth["sequence"] is True and "sequence" not in idle
    assert "sequence" not in fsm_json(taunt_birth(), names)["states"][1]
