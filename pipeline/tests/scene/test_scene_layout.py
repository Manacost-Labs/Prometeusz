"""Layout: PC transform overrides, world placement of zones, slot width, camera and light from walked prefabs."""

import numpy as np
import pytest
from scene_fakes import vec

from hp_assets.scene.export import Instance
from hp_assets.scene.layout import CODE, camera_json, light_json, mark_pc, quaternion, zones_json


def transform(path, parent, p=(0.0, 0.0, 0.0), r=(0.0, 0.0, 0.0, 1.0), s=(1.0, 1.0, 1.0)):
    return {"path": path, "parent": parent, "p": list(p), "r": list(r), "s": list(s), "active": True, "layer": 0}


def board() -> Instance:
    """BoardStandardGame in miniature: ZoneMgr at (-8, -0.3476, -4.5) with a play zone whose phone values are in the
    prefab and whose PC values are in its TransformOverride (as in 37.2, where both happen to be the same)."""
    instance = Instance(prefab="BoardStandardGame", source="essential_base_global-prefab-0.unity3d:BoardStandardGame")
    instance.transforms = [
        transform("BoardStandardGame", -1),
        transform("BoardStandardGame/ZoneMgr", 0, p=(-8.0, -0.3476, -4.5)),
        transform("BoardStandardGame/ZoneMgr/Zone_Friendly_Play", 1, p=(0.17, 0.3, -1.1), s=(0.92, 0.92, 0.92)),
        transform("BoardStandardGame/ZoneMgr/Zone_Friendly_Play/Child", 2, p=(1.0, 0.0, 0.0)),
    ]
    instance.behaviours = [
        {"path": "BoardStandardGame/ZoneMgr/Zone_Friendly_Play", "class": "ZonePlay",
         "fields": {"m_Enabled": 1, "m_Name": "", "m_MaxSlots": 7, "m_Side": 1, "m_MagneticBeamSpell": {"ref": "x:y"}}},
        {"path": "BoardStandardGame/ZoneMgr/Zone_Friendly_Play", "class": "TransformOverride",
         "fields": {"m_screenCategory": [1, 4],
                    "m_localPosition": [{"x": 0.17, "y": 0.3, "z": -1.1}, {"x": 0.17, "y": 0.3, "z": -0.958811}],
                    "m_localScale": [{"x": 0.92, "y": 0.92, "z": 0.92}] * 2,
                    "m_localRotation": [{"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}] * 2}},
    ]
    instance.colliders = [{"path": "BoardStandardGame/ZoneMgr/Zone_Friendly_Play", "t": 2, "center": [0.0, 0.0, 0.0],
                           "size": [12.0, 1.0, 2.0], "enabled": True}]
    return instance


def test_zones_take_the_pc_override_and_their_world_place():
    zones, worlds, _ = zones_json(board(), "BoardStandardGame", "ZoneMgr")
    assert list(zones) == ["Zone_Friendly_Play"]  # only direct children of ZoneMgr
    play = zones["Zone_Friendly_Play"]
    assert play["local"]["from"] == "TransformOverride PC" and play["local"]["p"] == [0.17, 0.3, -0.958811]
    assert play["world"]["p"] == pytest.approx([-7.83, -0.0476, -5.458811])
    assert play["world"]["s"] == pytest.approx([0.92, 0.92, 0.92])
    assert play["class"] == "ZonePlay" and play["fields"] == {"m_MaxSlots": 7, "m_Side": 1}
    # R3D section 2: slot width = collider world width / m_MaxSlots = 12 * 0.92 / 7
    assert play["slotWidth"] == pytest.approx(12 * 0.92 / 7, abs=1e-6)
    assert play["collider"]["worldSize"] == pytest.approx([11.04, 0.92, 1.84])
    child = worlds[3]
    assert child[:3, 3] == pytest.approx([-7.83 + 0.92, -0.0476, -5.458811])


def test_camera_is_world_position_and_rotation_of_its_node():
    rotation = (0.68708, 0.0, 0.0, 0.72658)  # BoardCameras/Main Camera, 37.2
    instance = Instance(prefab="BoardCameras", source="x:BoardCameras")
    instance.transforms = [transform("BoardCameras", -1),
                           transform("BoardCameras/Main Camera", 0, p=(-7.7953, 19.5975, -5.9654), r=rotation)]
    instance.cameras = [{"path": "BoardCameras/Main Camera", "fov": 34.87045, "near": 1.0, "far": 30.0, "gateFit": 2}]
    instance.behaviours = [{"path": "BoardCameras", "class": "BoardCameras",
                            "fields": {"m_FieldOfViewDefault": 34.87045, "m_FieldOfViewZoomed": 25.0}}]
    camera = camera_json(instance, "Main Camera")
    assert camera["pos"] == pytest.approx([-7.7953, 19.5975, -5.9654])
    assert camera["quat"] == pytest.approx(np.array(rotation) / np.linalg.norm(rotation), abs=1e-5)
    assert (camera["fov"], camera["near"], camera["far"], camera["fovZoomed"]) == (34.87045, 1.0, 30.0, 25.0)


def test_light_direction_is_the_nodes_forward_axis_and_board_values_win():
    matrix = np.eye(4)
    matrix[:3, :3] = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]  # 90 degrees about y: forward (z) becomes +x
    instance = Instance(prefab="Bacon_Wrapper", source="x:Bacon_Wrapper")
    instance.lights = [{"path": "Bacon/Directional light Main", "type": 1, "color": [1.0, 1.0, 1.0, 1.0],
                        "intensity": 1.0, "shadowStrength": 0.634791, "m": matrix.T.reshape(-1).tolist()}]
    ambient = {"r": 0.801471, "g": 0.678054, "b": 0.606996, "a": 1.0}
    instance.behaviours = [{"path": "Bacon", "class": "BaconBoard",
                            "fields": {"m_AmbientColor": ambient, "m_DirectionalLightIntensity": 0.3}}]
    light = light_json(instance)
    assert light["direction"] == pytest.approx([1.0, 0.0, 0.0])
    assert light["intensity"] == 0.3 and light["ambient"] == ambient


def test_quaternion_round_trips_a_rotation():
    angle = np.radians(86.799)
    rotation = np.array([[1, 0, 0], [0, np.cos(angle), -np.sin(angle)], [0, np.sin(angle), np.cos(angle)]])
    assert quaternion(rotation) == pytest.approx([np.sin(angle / 2), 0.0, 0.0, np.cos(angle / 2)], abs=1e-6)


def test_code_constants_name_the_client_build():
    assert "37.2.0.258741" in CODE["source"]
    assert CODE["playZone"]["transitionTime"] == 1.0 and CODE["playZone"]["transitionEase"] == "easeOutExpo"


def test_a_transform_names_its_place_for_a_pc_only_where_it_differs():
    """Card_Play_Weapon was saved in the phone's view: its gems stand elsewhere, half as large again."""
    def override(path, x, scale):
        turn = {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}
        return {"path": path, "class": "TransformOverride", "fields": {
            "m_screenCategory": [1, 4], "m_localRotation": [turn, turn],
            "m_localPosition": [vec(-0.6, 0.4, -0.45), vec(x, 0.2, -0.38)],
            "m_localScale": [vec(1.5, 1.5, 1.5), vec(scale, scale, scale)]}}

    saved = {"p": [-0.6, 0.4, -0.45], "r": [0.0, 0.0, 0.0, 1.0], "s": [1.5, 1.5, 1.5]}
    instance = Instance("Card_Play_Weapon", "")
    instance.transforms = [{"path": "Attack", "parent": -1, **saved},
                           {"path": "Same", "parent": -1, **saved, "p": [0.0, 0.2, -0.38]}]
    instance.behaviours = [override("Attack", -0.538, 1.0), override("Same", 0.0, 1.5)]
    mark_pc(instance)
    assert instance.transforms[0] == {"path": "Attack", "parent": -1, **saved, "pc": {
        "p": [-0.538, 0.2, -0.38], "r": [0.0, 0.0, 0.0, 1.0], "s": [1.0, 1.0, 1.0]}}
    assert "pc" not in instance.transforms[1]
