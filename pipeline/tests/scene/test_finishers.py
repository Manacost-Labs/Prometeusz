"""The finishers' Timelines as ops, the choice of prefabs by the client's settings and the pack's checks."""

import json
from types import SimpleNamespace

import pytest

from hp_assets.manifest import sha256_hex
from hp_assets.scene import director, finishers
from hp_assets.scene.export import MissingObject
from hp_assets.scene.verify import FINISHERS_VERSION, check_finishers


def control(node, start, duration, **asset):
    return {"class": "ControlTrack", "name": "", "node": None, "clips": [
        {"t": start, "duration": duration, "from": 0.0, "speed": 1.0, "name": "", "asset": asset, "node": node}]}


def test_a_control_clip_switches_its_node_for_its_length():
    ops = director.timeline_ops([control("P/A", 0.5, 2.0, active=1, postPlayback=2, updateParticle=1)], 0.01,
                                {"P/A": False}, {"P/A"}, None)
    assert ops == [
        {"t": 0.51, "op": "active", "node": "P/A", "value": True, "children": False},
        {"t": 0.51, "op": "play", "node": "P/A", "children": True},
        {"t": 2.51, "op": "active", "node": "P/A", "value": False, "children": False},
    ]


def test_a_control_clip_leaves_an_active_node_on_and_plays_only_a_node_with_a_system():
    ops = director.timeline_ops([control("P/A", 0.0, 1.0, active=1, postPlayback=2, updateParticle=1)], 0.0,
                                {"P/A": True}, set(), None)
    assert [op["op"] for op in ops] == ["active"]
    # the game's own control track (the Duos portal's cards) differs by its random seed alone
    seeded = {**control("P/A", 0.0, 1.0, active=1, postPlayback=2, updateParticle=1), "class": "ControlRandomizedTrack"}
    assert [op["op"] for op in director.timeline_ops([seeded], 0.0, {"P/A": True}, {"P/A"}, None)] == ["active", "play"]
    # a node outside the prefab is not ours to switch
    assert director.timeline_ops([control(None, 0.0, 1.0, active=1)], 0.0, {"P/A": True}, set(), None) == []


def test_an_animation_clip_becomes_an_anim_op_and_its_switches_ops():
    clip = {"name": "fly", "length": 2.0, "curves": [
        {"path": "Head", "prop": "float", "attr": "m_IsActive",
         "keys": [{"t": 0.0, "v": [0.0]}, {"t": 0.5, "v": [1.0]}, {"t": 1.0, "v": [1.0]}, {"t": 1.5, "v": [0.0]}]},
        {"path": "Head", "prop": "position", "keys": [{"t": 0.0, "v": [0, 0, 0]}]},
        # a node renamed since the clip was made: not the animator's own
        {"pathHash": 7, "prop": "float", "attr": "m_IsActive", "keys": [{"t": 0.0, "v": [0.0]}]}]}
    track = {"class": "AnimationTrack", "name": "", "node": "P/Root", "clips": [
        {"t": 0.0, "duration": 2.0, "from": 0.0, "speed": 1.25, "name": "fly", "asset": {}, "clip": object()}]}
    ops = director.timeline_ops([track], 0.0, {}, set(), lambda obj, node: ("fly.1", clip))
    assert {"t": 0.0, "op": "anim", "node": "P/Root", "name": "fly", "clip": "fly.1", "speed": 1.25} in ops
    assert [(op["t"], op["value"]) for op in ops if op["op"] == "active"] == [(0.0, False), (0.4, True), (1.2, False)]
    assert {op["node"] for op in ops if op["op"] == "active"} == {"P/Root/Head"}


def test_settings_by_id():
    records = [{"m_ID": 100, "m_gameplaySettings": "CataclysmLegendaryStrike.asset:abc"},
               {"m_ID": 7, "m_gameplaySettings": None}]
    assert finishers.finisher_rows(records, [100]) == {100: "CataclysmLegendaryStrike"}
    with pytest.raises(MissingObject):
        finishers.finisher_rows(records, [100, 7])
    assert finishers.prefab_name("CATAFX_Small.prefab:guid") == "CATAFX_Small"
    assert finishers.prefab_name("") == ""


def test_an_effect_takes_only_what_it_names():
    section = {"meshes": [{"id": "m1"}, {"id": "m2"}],
               "materials": [{"id": "a", "tex": {"_MainTex": {"tex": "t1"}}}, {"id": "b", "tex": {}}],
               "textures": [{"id": "t1"}, {"id": "t2"}]}
    used = finishers.used_pool({"nodes": [{"mesh": "m1", "mats": ["a"]}], "ops": [{"clip": "c1"}]}, section,
                               {"c1": {}, "c2": {}})
    assert used == {"meshes": [{"id": "m1"}], "materials": [section["materials"][0]], "textures": [{"id": "t1"}],
                    "clips": {"c1": {}}}


class Check(SimpleNamespace):
    def __init__(self, root):
        super().__init__(root=root, listed=set(), problems=[])

    def fail(self, text):
        self.problems.append(text)


def write(root, name, body):
    data = json.dumps(body).encode()
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return {"file": name, "sha256": sha256_hex(data)}


def test_verify_reads_every_listed_effect(tmp_path):
    effect = {"prefab": "S", "source": "b.unity3d:S", "transforms": [{"path": "S", "parent": -1}], "nodes": [],
              "systems": [], "materials": [], "ops": [{"t": 0, "op": "anim", "clip": "gone"}],
              "length": 1.0, "span": 1.0}
    listed = write(tmp_path, "scene/finishers/S.json", {"damageAt": 1.0, "effect": effect, "clips": {}})
    entry = write(tmp_path, "scene/finishers/index.json", {
        "version": FINISHERS_VERSION, "effects": {"S": listed},
        "finishers": {"100": {"small": "S", "smallOpponent": "S", "large": "L"}}})
    check = Check(tmp_path)
    assert check_finishers(check, entry) == {"finishers": 1, "finisherEffects": 1}
    assert any("large 'L' is not exported" in p for p in check.problems)
    assert any("clip 'gone'" in p for p in check.problems)
    assert check.listed == {"scene/finishers/index.json", "scene/finishers/S.json"}
    assert check_finishers(Check(tmp_path), None) == {}
