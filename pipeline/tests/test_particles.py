"""Particle effects (`scene/particles.json`, K3a) on a synthetic client: ParticleSystem typetrees with curves,
gradients, bursts, a sub-emitter, a collision plane, mesh particles and a trail; shaders whose blend reads material
properties; an FSM that plays, shows, moves and stops systems. No client is read."""

import json
import struct
import tomllib
from types import SimpleNamespace

import pytest
from scene_fakes import FakeUnity, clip_tree, fake_client, pptr, vec

from hp_assets.census import Row
from hp_assets.manifest import sha256_hex
from hp_assets.scene import build as scene_build
from hp_assets.scene import fsm as fsm_source
from hp_assets.scene import particles
from hp_assets.scene.fsm import PARAM_TYPES
from hp_assets.scene.verify import check_scene
from hp_assets.verify import Check

BUILD = "37.2.0.1"
KINDS = {name: code for code, name in enumerate(PARAM_TYPES)}
BUNDLE = "fake_bundle.unity3d"


def curve(keys=()) -> dict:
    return {"m_Curve": [{"time": t, "value": v, "inSlope": i, "outSlope": o, "weightedMode": 0}
                        for t, v, i, o in keys], "m_PreInfinity": 2, "m_PostInfinity": 2, "m_RotationOrder": 4}


def mmc(scalar=0.0, mode=0, minimum=0.0, keys=(), low=()) -> dict:
    return {"minMaxState": mode, "scalar": scalar, "minScalar": minimum, "maxCurve": curve(keys),
            "minCurve": curve(low)}


def rgba(r=1.0, g=1.0, b=1.0, a=1.0) -> dict:
    return {"r": r, "g": g, "b": b, "a": a}


def gradient(colors=((0.0, (1.0, 1.0, 1.0)),), alphas=((0.0, 1.0),), fixed=False) -> dict:
    tree = {f"key{i}": rgba(0, 0, 0, 0) for i in range(8)}
    tree.update({f"ctime{i}": 0 for i in range(8)} | {f"atime{i}": 0 for i in range(8)})
    for i, (t, (r, g, b)) in enumerate(colors):
        tree[f"key{i}"].update(r=r, g=g, b=b)
        tree[f"ctime{i}"] = round(t * 65535)
    for i, (t, a) in enumerate(alphas):
        tree[f"key{i}"]["a"] = a
        tree[f"atime{i}"] = round(t * 65535)
    tree.update(m_Mode=int(fixed), m_NumColorKeys=len(colors), m_NumAlphaKeys=len(alphas))
    return tree


def mmg(color: dict | None = None, mode=0, grad=None) -> dict:
    color = color or rgba()
    return {"minMaxState": mode, "minColor": color, "maxColor": color, "maxGradient": grad or gradient(),
            "minGradient": gradient()}


def multi(value) -> dict:
    return {"value": value, "mode": 0, "spread": 0.0, "speed": mmc(1.0)}


def particle_system(**changes) -> dict:
    """A ParticleSystem typetree as 37.2 stores it: every module present, only shape and emission on."""
    tree = {
        "lengthInSec": 1.0, "simulationSpeed": 1.0, "stopAction": 0, "emitterVelocityMode": 0, "looping": False,
        "prewarm": False, "playOnAwake": False, "autoRandomSeed": True, "randomSeed": 0, "startDelay": mmc(0.0),
        "moveWithTransform": 0, "moveWithCustomTransform": pptr(0), "scalingMode": 2,
        "InitialModule": {"enabled": True, "startLifetime": mmc(1.0, 3, 0.5), "startSpeed": mmc(4.0),
                          "startColor": mmg(), "startSize": mmc(0.2), "startSizeY": mmc(1.0), "startSizeZ": mmc(1.0),
                          "startRotationX": mmc(0.0), "startRotationY": mmc(0.0), "startRotation": mmc(6.283),
                          "randomizeRotationDirection": 0.0, "gravityModifier": mmc(1.0), "maxNumParticles": 1000,
                          "size3D": False, "rotation3D": False},
        "ShapeModule": {"enabled": True, "type": 4, "angle": 25.0, "length": 5.0, "radiusThickness": 1.0,
                        "donutRadius": 0.2, "boxThickness": vec(), "m_Position": vec(), "m_Rotation": vec(-90, 0, 0),
                        "m_Scale": vec(1, 1, 1), "radius": multi(0.5), "arc": multi(360.0),
                        "randomDirectionAmount": 0.0, "sphericalDirectionAmount": 0.0, "randomPositionAmount": 0.0,
                        "alignToDirection": False, "placementMode": 0, "m_Mesh": pptr(0), "m_MeshRenderer": pptr(0),
                        "m_SkinnedMeshRenderer": pptr(0), "m_MeshNormalOffset": 0.0, "m_UseMeshColors": True,
                        "m_UseMeshMaterialIndex": False, "m_MeshMaterialIndex": 0},
        "EmissionModule": {"enabled": True, "rateOverTime": mmc(0.0), "rateOverDistance": mmc(0.0),
                           "m_BurstCount": 1, "m_Bursts": [{"time": 0.0, "countCurve": mmc(5.0), "cycleCount": 1,
                                                            "repeatInterval": 0.01, "probability": 1.0}]},
    }
    for name in particles.MODULES:
        tree.setdefault(name, {"enabled": False})
    for key, value in changes.items():
        if isinstance(value, dict) and isinstance(tree.get(key), dict):
            tree[key] = {**tree[key], **value}
        else:
            tree[key] = value
    return tree


def renderer(material: int, mode: int = 0, mesh: int = 0, enabled: bool = True, trail_material: int = 0) -> dict:
    return {"m_Enabled": int(enabled), "m_Materials": [pptr(material), pptr(trail_material)], "m_RenderMode": mode,
            "m_SortMode": 0, "m_MinParticleSize": 0.0, "m_MaxParticleSize": 0.5, "m_CameraVelocityScale": 0.0,
            "m_VelocityScale": 0.0, "m_LengthScale": 2.0, "m_SortingFudge": 0.0, "m_RenderAlignment": 0,
            "m_Pivot": vec(), "m_Flip": vec(), "m_SortingOrder": 0, "m_SortingLayerID": 0, "m_Mesh": pptr(mesh),
            "m_Mesh1": pptr(0), "m_Mesh2": pptr(0), "m_Mesh3": pptr(0)}


def state_value(value: float, name: str = "") -> dict:
    return {"val": value, "name": name}


def shader(unity: FakeUnity, name: str, props: list[str], src=5.0, dst=1.0, src_prop="", dst_prop="",
           defaults=None) -> int:
    """A Shader with its serialized ShaderLab state: Blend from constants or from material properties (`defaults`:
    a property's default value)."""
    state = {"m_Name": "", "m_Tags": {"tags": [["LightMode", "UniversalForward"]]},
             "rtBlend0": {"srcBlend": state_value(src, src_prop), "destBlend": state_value(dst, dst_prop),
                          "srcBlendAlpha": state_value(1.0), "destBlendAlpha": state_value(0.0),
                          "blendOp": state_value(0.0)},
             "zWrite": state_value(0.0), "zTest": state_value(4.0), "culling": state_value(0.0)}
    shadow = {"m_State": {**state, "m_Tags": {"tags": [["LightMode", "ShadowCaster"]]},
                          "rtBlend0": {**state["rtBlend0"], "srcBlend": state_value(1.0),
                                       "destBlend": state_value(0.0)}}}
    form = {"m_Name": name, "m_PropInfo": {"m_Props": [{"m_Name": p, **({"m_DefValue[0]": (defaults or {})[p]}
                                                                         if p in (defaults or {}) else {})}
                                                       for p in props]},
            "m_SubShaders": [{"m_Passes": [shadow, {"m_State": state}]}]}
    return unity.add("Shader", {"m_ParsedForm": form}, name)


def material(unity: FakeUnity, name: str, shader_id: int, texture: int | None, floats=None, colors=None,
             slot: str = "_MainTex", more: dict[str, int] | None = None) -> int:
    envs = [[name_, {"m_Texture": pptr(texture_ or 0), "m_Scale": {"x": 1.0, "y": 1.0},
                     "m_Offset": {"x": 0.0, "y": 0.0}}] for name_, texture_ in {slot: texture, **(more or {})}.items()]
    tree = {"m_Name": name, "m_Shader": pptr(shader_id), "m_CustomRenderQueue": -1, "m_ValidKeywords": [],
            "m_SavedProperties": {"m_TexEnvs": envs, "m_Floats": list((floats or {}).items()), "m_Ints": [],
                                  "m_Colors": [[k, rgba(*v)] for k, v in (colors or {}).items()]}}
    return unity.add("Material", tree, name)


def action_data(actions: list[tuple[str, list[tuple[str, str, object]]]]) -> dict:
    """actionData of PlayMaker actions [(type, [(param, kind, value)])]: node references (FsmOwnerDefault, a
    GameObject path id), String, FsmBool, FsmFloat, FsmVector3 and Enum, as PlayMaker serializes them."""
    data = {"actionNames": [], "actionEnabled": [], "actionStartIndex": [], "paramName": [], "paramDataType": [],
            "paramDataPos": [], "paramByteDataSize": [], "fsmOwnerDefaultParams": []}
    blob = b""
    for kind_name, params in actions:
        data["actionNames"].append(f"HutongGames.PlayMaker.Actions.{kind_name}")
        data["actionEnabled"].append(1)
        data["actionStartIndex"].append(len(data["paramName"]))
        for name, kind, value in params:
            data["paramName"].append(name)
            data["paramDataType"].append(KINDS[kind])
            if kind == "String":
                data.setdefault("stringParams", []).append(value)
                data["paramDataPos"].append(len(data["stringParams"]) - 1)
                data["paramByteDataSize"].append(0)
                continue
            if kind == "FsmOwnerDefault":
                data["paramDataPos"].append(len(data["fsmOwnerDefaultParams"]))
                data["paramByteDataSize"].append(0)
                data["fsmOwnerDefaultParams"].append({"ownerOption": 1, "gameObject": {
                    "value": pptr(value), "useVariable": 0, "name": ""}})
                continue
            raw = {"FsmBool": lambda v: struct.pack("<?", v) + b"\x00",
                   "FsmFloat": lambda v: struct.pack("<f", v) + b"\x00",
                   "FsmVector3": lambda v: struct.pack("<3f", *v) + b"\x00",
                   "Enum": lambda v: struct.pack("<i", v)}[kind](value)
            data["paramDataPos"].append(len(blob))
            data["paramByteDataSize"].append(len(raw))
            blob += raw
    data["byteData"] = blob
    return data


def fsm_state(name: str, actions, transitions=()) -> dict:
    return {"name": name, "transitions": [{"fsmEvent": {"name": e}, "toState": to} for e, to in transitions],
            "actionData": action_data(actions)}


def effect_prefab(unity: FakeUnity) -> dict:
    """`FX_Test_Death`: an emitter of mesh debris that collides with a plane and leaves dust where each piece dies, a
    looping glow, a trail renderer, an FSM: Birth shows and plays the emitter with its children, moves the plane to
    local (0, -1, 0) over 1.5 s after 1.5 s, waits 2 s, then plays the glow; Death stops the glow."""
    texture = unity.texture("GenFX_Debris_tex", size=(8, 8))
    dust_texture = unity.texture("GenFX_Dust_tex", size=(8, 4))
    glow_texture = unity.texture("GenFX_Glow_tex", size=(4, 4))
    by_props = shader(unity, "Hero/Particle/Particles_Transparent", ["_TintColor", "_MainTex", "_Intensity"],
                      src=0.0, dst=0.0, src_prop="_RgbSrcBlend", dst_prop="_RgbDstBlend")
    additive = shader(unity, "Hero/Additive/Additive", ["_TintColor", "_MainTex"])
    urp = shader(unity, "Universal Render Pipeline/Particles/Simple Lit", ["_BaseMap", "_BaseColor", "_Color"],
                 src=0.0, dst=0.0, src_prop="_SrcBlend", dst_prop="_DstBlend")
    debris = material(unity, "Debris_mat", by_props, texture, floats={"_RgbSrcBlend": 5.0, "_RgbDstBlend": 10.0,
                                                                     "_Intensity": 1.5},
                      colors={"_TintColor": (0.5, 0.4, 0.3, 1.0)})
    dust = material(unity, "Dust_mat", additive, dust_texture, floats={"_Cutoff": float("inf")},
                    colors={"_TintColor": (0.5, 0.5, 0.5, 0.5)})
    glow = material(unity, "Glow_mat", urp, glow_texture, floats={"_SrcBlend": 1.0, "_DstBlend": 1.0},
                    colors={"_BaseColor": (1.0, 0.8, 0.2, 1.0), "_Color": (1.0, 1.0, 1.0, 1.0)}, slot="_BaseMap")
    mesh = unity.mesh("Debris_GenericA", 1)

    root_go, root = unity.node("FX_Test_Death", None, position=(3.0, 0.0, 0.0))
    emitter_go, emitter = unity.node("Emitter", root, position=(0.0, 0.5, 0.0), scale=(2.0, 2.0, 2.0))
    dust_go, _ = unity.node("Dust", emitter)
    plane_go, plane = unity.node("Plane", root, position=(0.0, 0.25, 0.0))
    glow_go, _ = unity.node("Glow", root, position=(1.0, 0.0, 0.0))
    trail_go, _ = unity.node("Trail", root)
    dust_ps = unity.component(dust_go, "ParticleSystem", particle_system(
        lengthInSec=0.5, SizeModule={"enabled": True, "curve": mmc(1.0, 1, keys=[(0, 0, 0, 2), (1, 1, 0, 0)]),
                                     "y": mmc(1.0), "z": mmc(1.0), "separateAxes": False}))
    unity.component(dust_go, "ParticleSystemRenderer", renderer(dust, enabled=False))
    unity.component(emitter_go, "ParticleSystem", particle_system(
        simulationSpeed=2.0,
        CollisionModule={"enabled": True, "type": 0, "collisionMode": 0, "m_Planes": [pptr(plane), pptr(0)],
                         "m_Dampen": mmc(0.2), "m_Bounce": mmc(0.5), "m_EnergyLossOnCollision": mmc(0.0),
                         "minKillSpeed": 60.0, "maxKillSpeed": 1e4, "radiusScale": 1.0, "quality": 0},
        SubModule={"enabled": True, "subEmitters": [{"emitter": pptr(dust_ps), "type": 2, "properties": 1,
                                                      "emitProbability": 1.0},
                                                     {"emitter": pptr(0), "type": 0, "properties": 0,
                                                      "emitProbability": 1.0}]},
        ColorModule={"enabled": True, "gradient": mmg(mode=1, grad=gradient(
            ((0.0, (1.0, 0.5, 0.0)), (1.0, (0.0, 0.0, 1.0))), ((0.0, 1.0), (0.5, 0.25), (1.0, 0.0))))}))
    unity.component(emitter_go, "ParticleSystemRenderer", renderer(debris, mode=4, mesh=mesh, enabled=False))
    unity.component(glow_go, "ParticleSystem", particle_system(
        looping=True, EmissionModule={"rateOverTime": mmc(10.0), "m_BurstCount": 0, "m_Bursts": []},
        UVModule={"enabled": True, "tilesX": 4, "tilesY": 2, "animationType": 0, "rowIndex": 0, "rowMode": 1,
                  "frameOverTime": mmc(1.0, 1, keys=[(0, 0, 1, 1), (1, 1, 1, 1)]), "startFrame": mmc(0.0),
                  "cycles": 1.0, "mode": 0, "timeMode": 0, "fps": 30.0}))
    unity.component(glow_go, "ParticleSystemRenderer", renderer(glow, mode=2))
    unity.component(trail_go, "TrailRenderer", {
        "m_Enabled": 1, "m_Materials": [pptr(glow)], "m_Time": 0.2, "m_MinVertexDistance": 0.1, "m_Emitting": 1,
        "m_Autodestruct": 0, "m_Parameters": {"widthMultiplier": 2.0, "widthCurve": curve([(0, 1, 0, 0)]),
                                              "colorGradient": gradient(), "alignment": 0, "textureMode": 0}})
    unity.component(emitter_go, "MonoBehaviour", {"m_ParticlePlaybackSpeed": 2.0, "m_RestoreSpeedOnDisable": 0,
                                                  "m_Enabled": 1}, script="ParticlePlaybackSpeed")
    birth = fsm_state("Birth", [
        ("SetVisibilityRecursiveAction", [("gameObject", "FsmOwnerDefault", emitter_go), ("visible", "FsmBool", True),
                                          ("includeChildren", "FsmBool", True)]),
        ("ParticlePlayAction", [("m_GameObject", "FsmOwnerDefault", emitter_go),
                                ("m_IncludeChildren", "FsmBool", True)]),
        ("iTweenMoveTo", [("gameObject", "FsmOwnerDefault", plane_go), ("vectorPosition", "FsmVector3", (0, -1, 0)),
                          ("time", "FsmFloat", 1.5), ("delay", "FsmFloat", 1.5), ("space", "Enum", 1),
                          ("easeType", "Enum", 21)]),
        ("Wait", [("time", "FsmFloat", 2.0)]),
    ], [("FINISHED", "Glow")])
    glow_state = fsm_state("Glow", [("ParticlePlayAction", [("m_GameObject", "FsmOwnerDefault", glow_go),
                                                            ("m_IncludeChildren", "FsmBool", False)])])
    death = fsm_state("Death", [("ParticleStopAction", [("m_GameObject", "FsmOwnerDefault", glow_go),
                                                        ("m_IncludeChildren", "FsmBool", False)]),
                                ("Wait", [("time", "FsmFloat", 1.0)])])
    unity.component(root_go, "MonoBehaviour", {"fsm": {
        "name": "FX_Test", "startState": "Idle", "events": [{"name": "Birth"}, {"name": "Death"}],
        "globalTransitions": [{"fsmEvent": {"name": "Birth"}, "toState": "Birth"},
                              {"fsmEvent": {"name": "Death"}, "toState": "Death"}],
        "states": [fsm_state("Idle", []), birth, glow_state, death]}, "m_Enabled": 1}, script="PlayMakerFSM")
    return {"root": root, "emitter": emitter, "plane": plane, "burst": burst_prefab(unity, dust)}


def burst_prefab(unity: FakeUnity, dust: int) -> int:
    """`FX_Test_Burst`: two systems and no FSM (an impact: its Spell plays them all at once)."""
    _, root = unity.node("FX_Test_Burst", None)
    for name in ("Flare", "Sparks"):
        go, _ = unity.node(name, root)
        unity.component(go, "ParticleSystem", particle_system())
        unity.component(go, "ParticleSystemRenderer", renderer(dust))
    return root


def rules_prefab(unity: FakeUnity, changes: dict[str, tuple[list, list]] | None = None) -> int:
    """`FX_Test_Rules`: one system per timing rule. Setup scales Container to 0.5; Birth tweens it back to 1 over
    0.6 s and plays Loop, Hidden, Ghost (hidden before it plays) and the inactive Late; at 0.5 s Mid stops Loop, hides
    Hidden and activates Late (play on awake), then waits at random 0.05-0.1 s; at 0.6 s Pop plays Shards and moves
    Holder/Floor (Loop's collision plane) to local (0, -0.5, 0); at 0.8 s Check branches: `small` plays Take 001 on
    Clip2 (1 s; Clip1's Take 001 is 0.5 s), `big` plays the looping Bubble for 1 s and ends. End plays OnStop.
    `changes` ({state: ([(particle action, node)], [(event, state)])}) adds actions and transitions to states."""
    texture = unity.texture("GenFX_Rules_tex", size=(4, 4))
    ramp = unity.texture("GenFX_Rules_ramp", size=(4, 1))
    by_default = shader(unity, "Test/Default", ["_TintColor", "_SrcBlend"], src=0.0, dst=1.0, src_prop="_SrcBlend",
                        defaults={"_SrcBlend": 5.0})
    plain = material(unity, "Rules_mat", by_default, texture, colors={"_TintColor": (1.0, float("inf"), 0.0, 1.0)},
                     more={"_LookupTex": ramp})
    _, root = unity.node("FX_Test_Rules", None)
    nodes = {}
    container_go, container = unity.node("Container", root)
    nodes["Container"] = container_go
    for name, parent, extra in (("Shards", container, {}), ("Loop", root, {"loop": True}),
                                ("Hidden", root, {"loop": True}), ("Ghost", root, {}),
                                ("Late", root, {"active": False, "awake": True}), ("Bubble", root, {"loop": True}),
                                ("OnStop", root, {})):
        go, _ = unity.node(name, parent, active=extra.get("active", True))
        nodes[name] = go
        loop = {"looping": True, "simulationSpeed": 2.0,
                "EmissionModule": {"rateOverTime": mmc(10.0), "m_BurstCount": 0, "m_Bursts": []}} \
            if extra.get("loop") else {}
        unity.component(go, "ParticleSystem", particle_system(playOnAwake=extra.get("awake", False), **loop))
        unity.component(go, "ParticleSystemRenderer", renderer(plain))
    _, holder = unity.node("Holder", root, position=(0.0, 1.0, 0.0), scale=(2.0, 2.0, 2.0))
    floor_go, floor = unity.node("Floor", holder, position=(0.0, 0.5, 0.0))
    loop_ps = next(i for i, t in unity.trees.items() if t.get("m_GameObject") == pptr(nodes["Loop"])
                   and unity.file.objects[i].type.name == "ParticleSystem")
    unity.trees[loop_ps]["CollisionModule"] = {
        "enabled": True, "type": 0, "collisionMode": 0, "m_Planes": [pptr(floor)], "m_Dampen": mmc(0.0),
        "m_Bounce": mmc(0.0), "m_EnergyLossOnCollision": mmc(0.0), "minKillSpeed": 0.0, "radiusScale": 1.0}
    for name, length in (("Clip1", 0.5), ("Clip2", 1.0)):
        go, _ = unity.node(name, root)
        nodes[name] = go
        clip = unity.add("AnimationClip", clip_tree("Take 001", (0.0, length)), "Take 001")
        unity.component(go, "Animation", {"m_Animations": [pptr(clip)], "m_Animation": pptr(clip),
                                          "m_PlayAutomatically": 0, "m_WrapMode": 0})

    def node(name: str) -> tuple[str, str, int]:
        return ("m_GameObject", "FsmOwnerDefault", nodes[name])

    def play(name: str) -> tuple:
        return ("ParticlePlayAction", [node(name), ("m_IncludeChildren", "FsmBool", True)])

    def target(name: str) -> tuple[str, str, int]:
        return ("gameObject", "FsmOwnerDefault", nodes.get(name, floor_go))

    def state(name: str, actions, transitions=()) -> dict:
        more, leaves = (changes or {}).get(name, ([], []))
        added = [(action, [node(on), ("m_IncludeChildren", "FsmBool", True)]) for action, on in more]
        return fsm_state(name, [*actions, *added], [*transitions, *leaves])

    states = [
        state("Idle", []),
        state("Setup", [("SetScale", [target("Container"), ("x", "FsmFloat", 0.5), ("y", "FsmFloat", 0.5),
                                      ("z", "FsmFloat", 0.5)])]),
        state("Birth", [
            ("iTweenScaleTo", [target("Container"), ("vectorScale", "FsmVector3", (1, 1, 1)), ("time", "FsmFloat", 0.6),
                               ("delay", "FsmFloat", 0.0), ("easeType", "Enum", 21)]),
            ("SetVisibility", [target("Ghost"), ("visible", "FsmBool", False)]),
            play("Loop"), play("Hidden"), play("Ghost"), play("Late"), ("Wait", [("time", "FsmFloat", 0.5)])],
            [("FINISHED", "Mid")]),
        state("Mid", [
            ("ParticleStopAction", [node("Loop"), ("m_IncludeChildren", "FsmBool", False)]),
            ("SetVisibilityRecursiveAction", [target("Hidden"), ("visible", "FsmBool", False),
                                              ("includeChildren", "FsmBool", True)]),
            ("ActivateGameObject", [target("Late"), ("activate", "FsmBool", True), ("recursive", "FsmBool", False)]),
            ("RandomWaitAction", [("m_MinTime", "FsmFloat", 0.05), ("m_MaxTime", "FsmFloat", 0.1)])],
            [("FINISHED", "Pop")]),
        state("Pop", [play("Shards"),
                      ("iTweenMoveTo", [("gameObject", "FsmOwnerDefault", floor_go),
                                        ("vectorPosition", "FsmVector3", (0, -0.5, 0)), ("time", "FsmFloat", 1.0),
                                        ("delay", "FsmFloat", 0.0), ("space", "Enum", 1),
                                        ("easeType", "Enum", 21)]),
                      ("Wait", [("time", "FsmFloat", 0.2)])], [("FINISHED", "Check")]),
        state("Check", [], [("small", "Small"), ("big", "Big")]),
        state("Small", [("AnimationPlaythroughAction", [node("Clip2"), ("m_AnimName", "String", "Take 001")])],
              [("FINISHED", "Done")]),
        state("Big", [play("Bubble"), ("Wait", [("time", "FsmFloat", 1.0)])], [("FINISHED", "Done")]),
        state("Done", []),
        state("End", [play("OnStop")]),
    ]
    unity.component(unity.trees[root]["m_GameObject"]["m_PathID"], "MonoBehaviour", {"fsm": {
        "name": "FX_Rules", "startState": "Idle", "events": [],
        "globalTransitions": [{"fsmEvent": {"name": "Birth"}, "toState": "Birth"},
                              {"fsmEvent": {"name": "End"}, "toState": "End"}],
        "states": states}, "m_Enabled": 1}, script="PlayMakerFSM")
    return root


RULES = """
[effects.rules]
prefab = "FX_Test_Rules"
setup = ["Setup"]
branch = { "Check" = "small" }
variants = { "big" = { "Check" = "big" } }
stop = "End"
"""


def build(tmp_path, effects_toml: str, spec_edit=lambda text: text, changes: dict | None = None, extra=None):
    unity = FakeUnity()
    rows, spec = fake_client(unity)
    ids = effect_prefab(unity)
    rows.append(Row(BUNDLE, "Prefab", "FX_Test_Death", ids["root"], 0, 0, ""))
    rows.append(Row(BUNDLE, "Prefab", "FX_Test_Burst", ids["burst"], 0, 0, ""))
    rows.append(Row(BUNDLE, "Prefab", "FX_Test_Rules", rules_prefab(unity, changes), 0, 0, ""))
    if extra is not None:
        extra(unity, rows, ids)
    spec_file = tmp_path / "scene.toml"
    spec_file.write_text(spec_edit(spec) + effects_toml, encoding="utf-8")
    root = tmp_path / "pack"
    section = scene_build.build_scene(SimpleNamespace(build=BUILD), root, tmp_path / "cache", spec_file=spec_file,
                                      log=lambda line: None, index=scene_build.ObjectIndex(rows), unity=unity)
    return root, section


EFFECT = """
[effects."test.death"]
prefab = "FX_Test_Death"
stop = "Death"
"""


def read(root, section, name):
    entry = section if name == "file" else section[name]
    return json.loads((root / entry["file"]).read_text(encoding="utf-8"))


@pytest.fixture
def built(tmp_path):
    root, section = build(tmp_path, EFFECT)
    return root, section, read(root, section, "particles")["effects"]["test.death"]


def system(effect: dict, name: str) -> dict:
    return next(s for s in effect["systems"] if s["path"].endswith("/" + name))


def test_curves_and_gradients_keep_hermite_keys_and_normalized_times():
    assert particles.min_max_curve(mmc(2.0, 1, keys=[(0, 0, 0, 1), (1, 1, float("inf"), 0)])) == {
        "m": 1, "s": 2.0, "n": 0.0, "c": [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, "Infinity", 0.0]]}
    assert particles.min_max_curve(mmc(3.0, 3, 1.0)) == {"m": 3, "s": 3.0, "n": 1.0}
    two = particles.min_max_curve(mmc(1.0, 2, keys=[(0, 1, 0, 0)], low=[(0, 0.5, 0, 0)]))
    assert two["c"] == [[0.0, 1.0, 0.0, 0.0]] and two["d"] == [[0.0, 0.5, 0.0, 0.0]]
    grad = particles.gradient(gradient(((0.0, (1, 0, 0)), (0.5, (0, 1, 0))), ((0.0, 1.0), (1.0, 0.0)), fixed=True))
    assert grad == {"c": [[0.0, 1.0, 0.0, 0.0], [0.500008, 0.0, 1.0, 0.0]], "a": [[0.0, 1.0], [1.0, 0.0]], "f": 1}
    assert particles.largest(particles.min_max_curve(mmc(2.0, 1, keys=[(0, 0.5, 0, 0), (1, 1.5, 0, 0)]))) == 3.0


def test_a_material_whose_main_slot_the_client_leaves_empty_draws_white():
    """P2i: hero.choice.out's frame debris (FX_SubFrameHeroDebris) has no texture in the client; Unity samples white.
    A main texture that is there but could not be written is not that."""
    unity = FakeUnity()
    opaque = particles.shader_state(unity.trees[shader(unity, "Hero/Self-Illumin_Diffuse", ["_Color"], src=1.0,
                                                       dst=0.0)])
    entry = {"id": "m", "name": "FX_SubFrameHeroDebris", "shader": "s", "floats": {}, "colors": {"_Color": [1] * 4},
             "tex": {}, "emptyTex": ["_MainTex"]}
    white = particles.particle_material(entry, opaque, {})
    assert (white["tex"], white["white"]) == (None, True)
    lost = particles.particle_material({**entry, "emptyTex": [], "missingTex": ["_MainTex"]}, opaque, {})
    assert lost["tex"] is None and "white" not in lost


def test_blend_comes_from_the_shader_state_or_the_material_properties_it_names():
    unity = FakeUnity()
    by_props = shader(unity, "Hero/Particle/Particles_Transparent", ["_TintColor", "_Intensity"], src=0.0, dst=0.0,
                      src_prop="_RgbSrcBlend", dst_prop="_RgbDstBlend")
    state = particles.shader_state(unity.trees[by_props])
    assert state["src"] == {"val": 0.0, "prop": "_RgbSrcBlend"}  # the colour pass, not the shadow caster
    entry = {"id": "m", "name": "m", "shader": "s", "floats": {"_RgbSrcBlend": 5.0, "_RgbDstBlend": 10.0,
                                                               "_Intensity": 0.6},
             "colors": {"_TintColor": [1, 1, 1, 1]}, "tex": {"_MainTex": {"tex": "t", "scale": [2, 1],
                                                                          "offset": [0, 0.5]}}}
    result = particles.particle_material(entry, state, {"t": {"file": "scene/tex/t.webp"}})
    assert (result["src"], result["dst"], result["colorProp"], result["mul"]) == ("SrcAlpha", "OneMinusSrcAlpha",
                                                                                  "_TintColor", 0.6)
    assert result["texST"] == [2.0, 1.0, 0.0, 0.5] and result["vertexColor"] and result["zWrite"] is False
    legacy = particles.shader_state(unity.trees[shader(unity, "Hero/Additive/Additive", ["_TintColor"])])
    assert particles.particle_material({**entry, "floats": {}}, legacy, {})["mul"] == 2.0  # legacy _TintColor x2
    assert particles.particle_material(entry, legacy, {})["tex"] is None  # a texture without a file is none
    opaque = particles.shader_state(unity.trees[shader(unity, "Custom/Card", ["_Color"], src=1.0, dst=0.0)])
    card = particles.particle_material({**entry, "colors": {"_Color": [1, 1, 1, 1]}}, opaque, {})
    assert (card["colorProp"], card["mul"], card["vertexColor"]) == ("_Color", 1.0, False)
    diffuse = particles.shader_state(unity.trees[shader(unity, "Hero/Diffuse/Diffuse", ["_TintColor"], src=1.0,
                                                        dst=0.0)])
    rubble = particles.particle_material({**entry, "floats": {}}, diffuse, {})  # opaque: no particle x2
    assert (rubble["colorProp"], rubble["mul"], rubble["mulFrom"]) == ("_TintColor", 1.0, "none")
    assert particles.particle_material({**entry, "floats": {}}, legacy, {})["mulFrom"] == "tintColor"
    assert particles.shader_state({}) is None


def test_the_fsm_timeline_times_each_state_and_follows_branches():
    fsm = {"name": "F", "start": "Idle", "global": [{"event": "Birth", "to": "Check"}], "states": [
        {"name": "Idle", "transitions": [], "actions": []},
        {"name": "Check", "transitions": [{"event": "isRegular", "to": "Spawn"}, {"event": "isGold", "to": "Gold"}],
         "actions": []},
        {"name": "Spawn", "transitions": [{"event": "FINISHED", "to": "Land"}], "actions": [
            {"action": "AnimationPlaythroughAction", "enabled": True,
             "params": {"m_GameObject": {"var": "Actor"}, "m_AnimName": "AllyInPlaySpawn"}},
            {"action": "ParticlePlayAction", "enabled": True,
             "params": {"m_GameObject": {"node": "R/Edge"}, "m_IncludeChildren": False}},
            {"action": "ParticlePlayAction", "enabled": False,
             "params": {"m_GameObject": {"node": "R/Off"}, "m_IncludeChildren": False}}]},
        {"name": "Land", "transitions": [{"event": "FINISHED", "to": "Spawn"}], "actions": [
            {"action": "ParticleStopAction", "enabled": True,
             "params": {"m_GameObject": "owner", "m_IncludeChildren": True}},
            {"action": "iTweenScaleTo", "enabled": True,
             "params": {"gameObject": {"node": "R/Edge"}, "vectorScale": [1, 1, 1], "time": 0.5,
                        "delay": {"var": "D", "value": 0.25}, "easeType": 30}},
            {"action": "Wait", "enabled": True, "params": {"time": {"var": "T", "value": 2.0}}}]},
        {"name": "Gold", "transitions": [], "actions": []}]}
    asked = []

    def clips(name, target):
        asked.append(target)
        return {"AllyInPlaySpawn": 0.483333}.get(name)

    result = fsm_source.timeline(fsm, None, "R", {"Check": "isRegular"}, clips)
    assert asked == [{"var": "Actor"}]  # the clip is looked up on what the action plays it on
    assert result["states"] == [["Check", 0.0], ["Spawn", 0.0], ["Land", 0.483333]]  # back to Spawn: ends
    assert [(op["t"], op["op"], op.get("node") or op.get("var")) for op in result["ops"]] == [
        (0.0, "anim", "Actor"), (0.0, "play", "R/Edge"), (0.483333, "stop", "R"), (0.733333, "scale", "R/Edge")]
    assert result["end"] == 2.483333 and result["waits"] is None and result["until"] == "loop"
    waiting = fsm_source.timeline(fsm, "Birth", "R")
    assert (waiting["waits"], waiting["until"]) == ("Check", "event")  # no branch: waits for the game's event
    assert fsm_source.timeline(fsm, "Birth", "R", {"Check": "isGold"})["until"] == "none"
    with pytest.raises(KeyError):
        fsm_source.entry_state(fsm, "Nope")


def test_a_curve_driven_variable_scales_the_coin_by_name_not_to_its_default():
    """P2g: the sold coin (37.2 `Bacon_Sell_AE_CoinThrow`, Coin Toss) grows and shrinks by an AnimateFloat on
    CoinScale that SetScale reads every frame; the variable's default 0 is no scale to pose."""
    keys = [[-0.000832, 0.4, 14.55, 14.55], [0.1155, 1.0, 0.0, 0.0], [0.2882, 0.4, -7.31, -7.31]]
    scale = {"var": "CoinScale", "value": 0.0}
    fsm = {"name": "Coin", "start": "Start", "global": [{"event": "Action", "to": "Toss"}], "states": [
        {"name": "Start", "transitions": [], "actions": []},
        {"name": "Toss", "transitions": [{"event": "FINISHED", "to": "None"}], "actions": [
            {"action": "AnimateFloat", "enabled": True,
             "params": {"animCurve": {"keys": keys}, "floatVariable": scale, "finishEvent": None}},
            {"action": "SetScale", "enabled": True,
             "params": {"gameObject": {"node": "C/Coin"}, "vector": {"none": True}, "x": scale, "y": scale,
                        "z": scale, "everyFrame": True}}]},
        {"name": "None", "transitions": [], "actions": []}]}
    result = fsm_source.timeline(fsm, "Action", "C")
    assert result["ops"] == [
        {"t": 0.0, "op": "float", "var": "CoinScale", "keys": keys, "state": "Toss"},
        {"t": 0.0, "op": "scale", "node": "C/Coin", "to": {"var": "CoinScale", "value": 0.0}, "everyFrame": True,
         "state": "Toss"}]
    assert result["states"] == [["Toss", 0.0], ["None", 0.2882]]  # the state lasts as long as its curve
    transforms = [{"path": "C", "parent": -1, "p": [0, 0, 0], "r": [0, 0, 0, 1], "s": [1, 1, 1]},
                  {"path": "C/Coin", "parent": 0, "p": [0, 0, 0], "r": [0, 0, 0, 1], "s": [0.5, 0.5, 0.5]}]
    assert particles.apply_ops(transforms, result["ops"])[1]["s"] == [0.5, 0.5, 0.5]  # no pose from a variable


def test_the_swap_spell_adds_a_clip_to_the_actor_plays_it_and_fades_a_glow():
    """P2g: shaped like 37.2 `Bacon_MinionSwap_CustomSpawnIn` (Random Anim -> AnimNN adds a clip as SpawnAnim ->
    Action Init plays it and shows the actor) and `Card_Play_Ally_Bacon_Pair` (EaseFloat -> SetMaterialFloat)."""
    actor = {"var": "Actor"}
    fsm = {"name": "Swap", "start": "Start", "global": [{"event": "Action", "to": "Random"}], "states": [
        {"name": "Start", "transitions": [], "actions": []},
        {"name": "Random", "transitions": [{"event": "1", "to": "Anim1"}, {"event": "2", "to": "Anim2"}], "actions": [
            {"action": "ActorSetVisibilityRecursiveAction", "enabled": True,
             "params": {"m_GameObject": actor, "m_Visible": False, "m_IncludeChildren": True}}]},
        {"name": "Anim1", "transitions": [{"event": "FINISHED", "to": "Init"}], "actions": [
            {"action": "AddAnimationClip", "enabled": True,
             "params": {"gameObject": actor, "animationClip": {"clip": "SpawnIn.1"}, "animationName": "SpawnAnim"}}]},
        {"name": "Anim2", "transitions": [{"event": "FINISHED", "to": "Init"}], "actions": [
            {"action": "AddAnimationClip", "enabled": True,
             "params": {"gameObject": actor, "animationClip": {"clip": "SpawnIn_01.2"},
                        "animationName": "SpawnAnim"}}]},
        {"name": "Init", "transitions": [], "actions": [
            {"action": "PlayAnimation", "enabled": True, "params": {"gameObject": actor, "animName": "SpawnAnim"}},
            {"action": "ActorSetVisibility", "enabled": True, "params": {"m_ActorObject": actor, "m_Visible": True}},
            {"action": "EaseFloat", "enabled": True,
             "params": {"fromValue": 0.0, "toValue": 2.0, "floatVariable": {"var": "AlphaMul", "value": 0.0},
                        "time": 0.5, "easeType": 21}},
            {"action": "SetMaterialFloat", "enabled": True,
             "params": {"gameObject": {"node": "S/Glow"}, "materialIndex": 0, "namedFloat": "_AlphaMul",
                        "floatValue": {"var": "AlphaMul", "value": 0.0}, "everyFrame": True}}]}]}
    second = fsm_source.timeline(fsm, "Action", "S", {"Random": "2"})
    ops = particles.with_clip_ids(second["ops"], lambda name, target: None)
    assert [(op["op"], op.get("name"), op.get("clip")) for op in ops if op["op"] in ("addClip", "anim")] == [
        ("addClip", "SpawnAnim", "SpawnIn_01.2"), ("anim", "SpawnAnim", "SpawnIn_01.2")]  # the clip it added
    shows = [(op["var"], op["visible"], op["children"], op["actor"]) for op in ops if op["op"] == "show"]
    assert shows == [("Actor", False, True, True), ("Actor", True, True, True)]
    ease = next(op for op in ops if op["op"] == "float")
    assert (ease["var"], ease["from"], ease["to"], ease["time"], ease["ease"]) == ("AlphaMul", 0.0, 2.0, 0.5, 21)
    glow = next(op for op in ops if op["op"] == "material")
    assert glow == {"t": 0.0, "op": "material", "node": "S/Glow", "prop": "_AlphaMul", "index": 0,
                    "value": {"var": "AlphaMul", "value": 0.0}, "everyFrame": True, "state": "Init"}
    assert second["end"] == 0.5  # the ease keeps Init running
    lengths = {"SpawnIn_01.2": 0.6, "SpawnIn.1": 0.4}
    timed = fsm_source.timeline(fsm, "Action", "S", {"Random": "2"},
                                lambda name, target: lengths.get((target or {}).get("clip")))
    assert timed["end"] == 0.6  # PlayAnimation waits for the clip AddAnimationClip gave SpawnAnim, longer than the ease
    first = particles.with_clip_ids(fsm_source.timeline(fsm, "Action", "S", {"Random": "1"})["ops"],
                                    lambda name, target: None)
    assert next(op for op in first if op["op"] == "anim")["clip"] == "SpawnIn.1"


def test_material_ops_take_a_colour_or_a_constant_and_float_ops_their_timing():
    """Review P2g m2 and QA Q6: SetMaterialColor gives its colour, SetMaterialFloat a constant as it is;
    AnimateFloatV2 carries time, speed, delay and calculation and lasts delay + time / speed; EaseFloat's delay moves
    the op."""
    fsm = {"name": "M", "start": "S", "global": [{"event": "Birth", "to": "A"}], "states": [
        {"name": "S", "transitions": [], "actions": []},
        {"name": "A", "transitions": [{"event": "FINISHED", "to": "B"}], "actions": [
            {"action": "SetMaterialColor", "enabled": True,
             "params": {"gameObject": {"node": "R/Glow"}, "materialIndex": 1, "namedColor": "_Color",
                        "color": [1.0, 0.0, 0.0, 1.0], "everyFrame": False}},
            {"action": "SetMaterialFloat", "enabled": True,
             "params": {"gameObject": {"node": "R/Glow"}, "materialIndex": 0, "namedFloat": "_Intensity",
                        "floatValue": 0.7, "everyFrame": False}},
            {"action": "AnimateFloatV2", "enabled": True,
             "params": {"animCurve": {"keys": [[0.0, 0.0, 0.0, 0.0], [0.2, 1.0, 0.0, 0.0]]},
                        "floatVariable": {"var": "Glow", "value": 0.0}, "calculation": 1, "time": 0.8,
                        "speed": 2.0, "delay": 0.1, "ignoreCurveOffset": True}}]},
        {"name": "B", "transitions": [], "actions": [
            {"action": "EaseFloat", "enabled": True,
             "params": {"fromValue": 0.0, "toValue": 1.0, "floatVariable": {"var": "Fade", "value": 0.0},
                        "time": 0.3, "delay": 0.2, "easeType": 21}}]}]}
    result = fsm_source.timeline(fsm, "Birth", "R")
    colour, constant, curve, ease = result["ops"]
    assert (colour["prop"], colour["index"], colour["value"]) == ("_Color", 1, [1.0, 0.0, 0.0, 1.0])
    assert (constant["prop"], constant["value"]) == ("_Intensity", 0.7) and "everyFrame" not in constant
    assert (curve["t"], curve["time"], curve["speed"], curve["calculation"], curve["ignoreCurveOffset"]) == (
        0.1, 0.8, 2.0, 1, True)  # the delay is in the op's time
    assert result["states"] == [["A", 0.0], ["B", 0.5]]  # 0.1 + 0.8 / 2, not the curve's 0.2
    assert (ease["t"], ease["var"], ease["time"]) == (0.7, "Fade", 0.3) and "delay" not in ease
    assert result["end"] == 1.0  # B: its ease's delay and time


def test_an_animate_float_v2_without_time_lasts_its_curve_over_its_speed():
    """QA P2g R4: no `time` (PlayMaker's None): the curve's own length, divided by `speed`."""
    fsm = {"name": "V", "start": "S", "global": [{"event": "Birth", "to": "A"}], "states": [
        {"name": "S", "transitions": [], "actions": []},
        {"name": "A", "transitions": [{"event": "FINISHED", "to": "B"}], "actions": [
            {"action": "AnimateFloatV2", "enabled": True,
             "params": {"animCurve": {"keys": [[0.0, 0.0, 0.0, 0.0], [0.4, 1.0, 0.0, 0.0]]},
                        "floatVariable": {"var": "Glow", "value": 0.0}, "time": {"none": True}, "speed": 2.0,
                        "delay": {"none": True}}}]},
        {"name": "B", "transitions": [], "actions": []}]}
    result = fsm_source.timeline(fsm, "Birth", "R")
    assert result["states"] == [["A", 0.0], ["B", 0.2]]
    assert "time" not in result["ops"][0] and result["ops"][0]["speed"] == 2.0


def test_the_old_row_of_a_refresh_waits_for_its_clip_then_hides():
    """QA P2g Q3, shaped like 37.2 `Bacon_MinionSwap_Impact_SpawnOut`: Flippydip adds Bacon_MinionSwap_SpawnOut
    (0.25 s) as SpawnAnim and plays it with a 0.3 s blend, its Wait is off; PlayAnimation holds the state until the
    clip ends, so Disappear hides the actor at 0.25 s. The video hides the old row in one frame (659.383 -> 659.400):
    the scene follows the video, the data stays the client's."""
    actor = {"var": "Actor"}
    fsm = {"name": "Out", "start": "Start", "global": [{"event": "Death", "to": "Flippydip"}], "states": [
        {"name": "Start", "transitions": [], "actions": []},
        {"name": "Flippydip", "transitions": [{"event": "FINISHED", "to": "Disappear"}], "actions": [
            {"action": "AddAnimationClip", "enabled": True,
             "params": {"gameObject": actor, "animationClip": {"clip": "SpawnOut.1"}, "animationName": "SpawnAnim"}},
            {"action": "PlayAnimation", "enabled": True,
             "params": {"gameObject": actor, "animName": "SpawnAnim", "playMode": 4, "blendTime": 0.3}},
            {"action": "Wait", "enabled": False, "params": {"time": 0.25}}]},
        {"name": "Disappear", "transitions": [], "actions": [
            {"action": "ActorSetVisibilityRecursiveAction", "enabled": True,
             "params": {"m_GameObject": actor, "m_Visible": False, "m_IncludeChildren": True}}]}]}
    result = fsm_source.timeline(fsm, "Death", "O", None,
                                 lambda name, target: {"SpawnOut.1": 0.25}.get((target or {}).get("clip")))
    hide = next(op for op in result["ops"] if op["op"] == "show")
    assert result["states"] == [["Flippydip", 0.0], ["Disappear", 0.25]] and hide["t"] == 0.25


def test_a_clip_found_only_by_its_name_gives_a_length_but_no_id():
    """Review P2g m3: FBX clips share names (`Take 001`): the last-resort search by name times the state, but only a
    clip of the node itself (or a named one) goes into the op."""
    clip = {"id": "Take 001.1", "name": "Take 001", "length": 0.5}
    pool = SimpleNamespace(clips={("b", 1): clip}, entry=lambda kind, clip_id: clip if clip_id == clip["id"] else None)
    lines: list[str] = []
    builder = SimpleNamespace(unity=None, pool=pool, log=lines.append)
    effects = particles.EffectBuilder(builder)
    instance = SimpleNamespace(animations=[{"path": "R/A", "clips": ["Take 001.1"], "default": None}])
    find = effects.clip_finder("x", instance)
    assert find("Take 001", {"node": "R/A"}, False) == "Take 001.1"  # the node's own clip
    assert find("Take 001", {"node": "R/B"}, False) is None
    assert find("Take 001", {"node": "R/B"}) == "Take 001.1" and len(lines) == 1  # by name, for the length only
    ops = [{"t": 0.0, "op": "anim", "node": "R/B", "name": "Take 001"}]
    particles.with_clip_ids(ops, lambda name, target: find(name, target, False))
    assert "clip" not in ops[0]


def test_systems_play_where_the_fsm_says_with_setup_and_sub_emitters(built):
    _, _, effect = built
    assert effect["play"] == "Birth" and effect["drivenBy"] == "FX_Test_Death"
    emitter, dust, glow = system(effect, "Emitter"), system(effect, "Dust"), system(effect, "Glow")
    assert emitter["playAt"] == 0.0 and emitter["main"]["simSpeed"] == 2.0
    assert emitter["xf"] == {"p": [0.0, 0.5, 0.0], "q": [0.0, 0.0, 0.0, 1.0], "s": [2.0, 2.0, 2.0]}  # root: player
    assert emitter["render"]["visible"] and not emitter["render"]["enabled"]  # off in the prefab, played: drawn
    assert emitter["render"]["mode"] == 4 and emitter["render"]["mesh"].startswith("Debris_GenericA.")
    assert emitter["subs"] == [{"sys": effect["systems"].index(dust), "type": 2, "props": 1, "p": 1.0}]
    assert dust["subOnly"] and dust["inheritColor"] and dust["playAt"] is None  # where a debris piece dies
    assert emitter["colol"]["ga"]["a"] == [[0.0, 1.0], [0.500008, 0.25], [1.0, 0.0]]
    assert emitter["scripts"] == {"ParticlePlaybackSpeed": {"m_ParticlePlaybackSpeed": 2.0,
                                                            "m_RestoreSpeedOnDisable": 0}}
    # Birth waits 2 s, then Glow plays the looping glow; Death stops it
    assert glow["playAt"] == 2.0 and glow["main"]["loop"] and glow["stopAt"] is None
    assert glow["stopOn"] == {"event": "Death", "t": 0.0} and glow["end"] is None
    assert glow["uv"]["tx"] == 4 and glow["uv"]["row"] == -1
    # emitter: a burst at 0 and lifetime 1 at speed 2 -> 0.5 s; dust lives one span (1 s) after its parent
    assert emitter["end"] == 0.5 and dust["end"] == 1.5 and effect["length"] == 1.5 and effect["tail"] == 1.0


def test_collision_plane_moves_as_the_fsm_moves_it(built):
    _, _, effect = built
    plane = system(effect, "Emitter")["collision"]["planes"][0]
    assert plane["path"] == "FX_Test_Death/Plane" and plane["y"] == 0.25 and plane["n"] == [0.0, 1.0, 0.0]
    assert (plane["dy"], plane["delay"], plane["dt"]) == (-1.25, 1.5, 1.5)  # local (0, -1, 0) from y 0.25
    assert plane["move"]["ease"] == 21
    ops = [(op["t"], op["op"]) for op in effect["ops"]]
    assert ops == [(0.0, "show"), (0.0, "play"), (1.5, "move"), (2.0, "play")]


def test_materials_textures_and_meshes_go_into_the_scene_pool(built):
    root, section, effect = built
    scene = read(root, section, "file")
    by_name = {m["name"]: m for m in effect["materials"]}
    assert (by_name["Debris_mat"]["src"], by_name["Debris_mat"]["dst"]) == ("SrcAlpha", "OneMinusSrcAlpha")
    assert by_name["Debris_mat"]["mul"] == 1.5 and by_name["Dust_mat"]["mul"] == 2.0
    glow = by_name["Glow_mat"]  # URP: _BaseMap and _BaseColor
    assert (glow["src"], glow["dst"], glow["colorProp"], glow["tint"]) == ("One", "One", "_BaseColor",
                                                                          [1.0, 0.8, 0.2, 1.0])
    textures = {t["id"]: t for t in scene["textures"]}
    for entry in effect["materials"]:
        texture = textures[entry["tex"]]
        assert texture["quality"] == particles.QUALITY and (root / texture["file"]).read_bytes()[8:12] == b"WEBP"
        assert entry["id"] in {m["id"] for m in scene["materials"]}
    dust = next(m for m in scene["materials"] if m["name"] == "Dust_mat")
    assert dust["floats"]["_Cutoff"] == "Infinity"  # JSON has no infinity
    assert any(m["id"] == system(effect, "Emitter")["render"]["mesh"] for m in scene["meshes"])
    trail = effect["trailRenderers"][0]
    assert trail["path"] == "FX_Test_Death/Trail" and effect["materials"][trail["mats"][0]]["name"] == "Glow_mat"
    fsm = read(root, section, "fsm")["fsms"]
    assert effect["fsm"] == ["effect:test.death|FX_Test_Death"] and effect["fsm"][0] in fsm
    assert section["counts"]["effects"] == 1 and section["counts"]["particleSystems"] == 3


def test_the_pack_with_particles_passes_verify(built):
    root, section, _ = built
    check = Check(root)
    summary = check_scene(check, section, BUILD)
    assert check.problems == []
    assert (summary["effects"], summary["particleSystems"], summary["particleTextures"]) == (1, 3, 3)
    assert summary["particleMeshes"] == 1 and summary["particlesBytes"] > 0
    files = {path.relative_to(root).as_posix() for path in root.rglob("*") if path.is_file()}
    assert check.listed == files - {"manifest.json"}


def broken(root, section, change, key: str = "test.death") -> list[str]:
    path = root / section["particles"]["file"]
    document = json.loads(path.read_text(encoding="utf-8"))
    change(document["effects"][key])
    data = json.dumps(document).encode("utf-8")
    path.write_bytes(data)
    section = {**section, "particles": {**section["particles"], "sha256": sha256_hex(data)}}
    check = Check(root)
    check_scene(check, section, BUILD)
    return check.problems


@pytest.mark.parametrize(("change", "problem"), [
    (lambda e: e["materials"][e["systems"][0]["render"]["mat"]].update(tex=None), "has no texture"),
    (lambda e: e["materials"][0].update(src=None), "blend state of"),
    (lambda e: e["systems"][0].update(subs=[{"sys": -1, "path": "X", "type": 2, "props": 0, "p": 1.0}]),
     "sub-emitter 'X' is not a system"),
    (lambda e: e["systems"][0]["collision"]["planes"].append({"path": None, "missing": 7}), "collision plane 7"),
    (lambda e: [s.pop("stopOn", None) for s in e["systems"]], "looping system has no stop"),
    (lambda e: e.update(length="Infinity"), "length 'Infinity' is not a finite number"),
    (lambda e: e["systems"][0]["render"].update(mesh="gone"), "particle mesh 'gone'"),
    (lambda e: e.update(fsm=["effect:none|X"]), "FSM 'effect:none|X' is not in fsm.json"),
    (lambda e: e["systems"][0]["render"].update(mat=99), "drawn without a material"),
    (lambda e: e["systems"][0].update(shape={**e["systems"][0]["shape"], "type": 6, "mesh": "gone"}),
     "emitter mesh 'gone'"),
    (lambda e: e["trailRenderers"][0].update(mats=[9]), "trail material 9 is not in the effect"),
    (lambda e: e["systems"][0].update(end="NaN"), "end 'NaN' is not finite"),
    (lambda e: e["materials"][0].update(tex="gone"), "texture 'gone'"),  # no KeyError on a texture not in the pool
])
def test_verify_fails_on_broken_effects(built, change, problem):
    root, section, _ = built
    assert any(problem in p for p in broken(root, section, change))


def test_verify_takes_a_white_material_as_drawn(built):
    """P2i: `white` stands for the texture the client leaves empty."""
    root, section, _ = built
    assert not any("has no texture" in p for p in broken(
        root, section, lambda e: e["materials"][e["systems"][0]["render"]["mat"]].update(tex=None, white=True)))


def test_the_span_holds_the_longest_trail_after_the_fsm(built):
    """Review K3a m9: `span` is the FSM's end (2 s) plus the trail's time (0.2 s), past the last particle (1.5 s)."""
    _, _, effect = built
    assert (effect["fsmEnd"], effect["trailRenderers"][0]["time"], effect["length"]) == (2.0, 0.2, 1.5)
    assert effect["span"] == 2.2


def test_a_held_effect_needs_no_stop_and_a_missing_section_fails(built):
    root, section, _ = built
    assert broken(root, section, lambda e: ([s.pop("stopOn", None) for s in e["systems"]], e.update(hold=True))) \
        == []
    check = Check(root)
    check_scene(check, {k: v for k, v in section.items() if k != "particles"}, BUILD)
    assert "scene.particles is missing" in check.problems


def test_setup_states_pose_the_effect_and_only_keeps_subtrees(tmp_path):
    effects = """
[effects.glow]
prefab = "FX_Test_Death"
only = ["Glow"]
play = "Death"
setup = ["Birth"]
"""
    root, section = build(tmp_path, effects)
    effect = read(root, section, "particles")["effects"]["glow"]
    assert [s["path"] for s in effect["systems"]] == ["FX_Test_Death/Glow"]
    plane = next(t for t in effect["transforms"] if t["path"] == "FX_Test_Death/Plane")
    assert plane["p"] == [0.0, -1.0, 0.0]  # Birth's iTweenMoveTo ran to its end
    assert effect["setup"][0]["op"] == "show" and effect["systems"][0]["playAt"] is None  # Death only stops it


def test_an_effect_without_an_fsm_plays_every_system_at_once(tmp_path):
    root, section = build(tmp_path, '[effects.burst]\nprefab = "FX_Test_Burst"\n')
    effect = read(root, section, "particles")["effects"]["burst"]
    assert [s["playAt"] for s in effect["systems"]] == [0.0, 0.0] and effect["fsm"] == []
    assert effect["ops"] == [{"t": 0.0, "op": "play", "node": "FX_Test_Burst", "children": True, "state": None}]
    with pytest.raises(scene_build.MissingObject, match="has no FSM to play from"):
        build(tmp_path, '[effects.burst]\nprefab = "FX_Test_Burst"\nplay = "Birth"\n')
    with pytest.raises(scene_build.MissingObject, match="no FSM on FX_Test_Death/Emitter"):
        build(tmp_path, '[effects.x]\nprefab = "FX_Test_Death"\nfsm = "FX_Test_Death/Emitter"\n')
    with pytest.raises(ValueError, match="unknown fields"):
        particles.effect_spec("x", {"prefab": "P", "plya": "Birth"})


def test_code_plays_a_node_at_the_start_with_its_children():
    """`code`: what the game's code plays, not the FSM (QuestController's FX_Quest_Trigger)."""
    transforms = [{"path": "Card_Play_Quest"}, {"path": "Card_Play_Quest/FX_Quest_Trigger"},
                  {"path": "Card_Play_Quest/FX_Quest_Trigger/FX_Burst"}]
    assert particles.code_plays("q", ["FX_Quest_Trigger"], transforms) == [
        {"t": 0.0, "op": "play", "node": "Card_Play_Quest/FX_Quest_Trigger", "children": True, "state": None,
         "by": "code"}]
    assert particles.code_plays("q", [], transforms) == []
    with pytest.raises(scene_build.MissingObject, match="no node 'FX_Nope' to play by code"):
        particles.code_plays("q", ["FX_Nope"], transforms)
    particles.effect_spec("q", {"prefab": "P", "code": ["FX_Quest_Trigger"]})  # a known field


def test_instances_of_the_same_prefab_link_their_systems_to_the_effect(tmp_path):
    def spell(text: str) -> str:
        return text + '\n[spells."test.death"]\nprefab = "FX_Test_Death"\n'
    root, section = build(tmp_path, EFFECT, spell)
    linked = {p["path"]: p for p in read(root, section, "file")["spells"]["test.death"]["particles"]}
    assert linked["FX_Test_Death/Emitter"] == {"path": "FX_Test_Death/Emitter", "effect": "test.death", "system": 0}
    assert set(linked) == {"FX_Test_Death/Emitter", "FX_Test_Death/Emitter/Dust", "FX_Test_Death/Glow"}


def test_decompose_and_setup_scale():
    transforms = [{"path": "R", "parent": -1, "p": [5, 0, 0], "r": [0, 0, 0, 1], "s": [1, 1, 1], "active": True},
                  {"path": "R/A", "parent": 0, "p": [0, 1, 0], "r": [0, 0, 0.7071068, 0.7071068], "s": [0, 0, 0],
                   "active": False},
                  {"path": "R/A/B", "parent": 1, "p": [1, 0, 0], "r": [0, 0, 0, 1], "s": [1, 1, 1], "active": True}]
    posed = particles.apply_ops(transforms, [{"op": "scale", "node": "R/A", "to": [1, 1, None]},
                                              {"op": "active", "node": "R/A", "value": True}])
    assert posed[1]["s"] == [1, 1, 0] and posed[1]["active"] and transforms[1]["s"] == [0, 0, 0]
    world = particles.matrices([{**t, "s": [1, 1, 1]} if t["path"] == "R/A" else t for t in posed])
    xf = particles.decompose(world[2])
    assert xf["p"] == [0.0, 2.0, 0.0] and xf["s"] == [1.0, 1.0, 1.0]  # rotated 90 degrees about Z
    assert xf["q"] == [0.0, 0.0, 0.707107, 0.707107]
    activity = particles.Activity(transforms, [{"t": 1.0, "op": "active", "node": "R/A", "value": True,
                                                "children": False}])
    assert not activity.at("R/A/B", 0.5) and activity.at("R/A/B", 1.0) and activity.first_active("R/A/B") == 1.0


def test_random_wait_lasts_its_longest_time():
    state = {"actions": [{"action": "RandomWaitAction", "enabled": True,
                          "params": {"m_MinTime": 2.0, "m_MaxTime": 3.0, "realTime": False}}]}
    assert fsm_source.state_length(state) == 3.0  # reborn's Birth Anim (37.2: 2-3 s)
    state["actions"].append({"action": "iTweenScaleTo", "enabled": True,
                             "params": {"gameObject": {"node": "R"}, "vectorScale": [1, 1, 1], "time": 5.0}})
    assert fsm_source.state_length(state) == 3.0  # a wait leads the state, not a longer tween (P2k kept the rule)


@pytest.fixture
def rules(tmp_path):
    root, section = build(tmp_path, RULES)
    return root, section, read(root, section, "particles")["effects"]["rules"]


def test_each_timing_rule_follows_the_fsm(rules):
    _, _, effect = rules
    loop, hidden, ghost = system(effect, "Loop"), system(effect, "Hidden"), system(effect, "Ghost")
    late, shards, on_stop = system(effect, "Late"), system(effect, "Shards"), system(effect, "OnStop")
    # stopped: emission ends at 0.5, the last particle lives 1 s at speed 2
    assert (loop["playAt"], loop["stopAt"], loop["end"]) == (0.0, 0.5, 1.0) and "hideAt" not in loop
    # hidden: what it draws goes at 0.5, though nothing stops the loop
    assert (hidden["playAt"], hidden["stopAt"], hidden["hideAt"], hidden["end"]) == (0.0, None, 0.5, 0.5)
    # hidden before it plays: not drawn
    assert ghost["playAt"] == 0.0 and not ghost["render"]["visible"] and loop["render"]["visible"]
    # played at 0 while inactive: no; activated at 0.5 with play on awake: yes
    assert late["playAt"] == 0.5 and late["end"] == 1.5
    # played only by the stop event
    assert on_stop["playAt"] is None and on_stop["playOn"] == {"event": "End", "t": 0.0} and effect["tail"] == 1.0
    # Mid's RandomWaitAction lasts 0.1 s; Check runs Small, whose Take 001 is Clip2's (1 s), not Clip1's
    assert shards["playAt"] == 0.6 and effect["fsmEnd"] == 1.8
    assert [s[0] for s in effect["states"]] == ["Birth", "Mid", "Pop", "Check", "Small", "Done"]
    assert effect["runLength"] == effect["length"] == 1.6 and effect["span"] == 1.8


def test_a_system_is_posed_when_it_plays(rules):
    _, _, effect = rules
    container = next(t for t in effect["transforms"] if t["path"] == "FX_Test_Rules/Container")
    assert container["s"] == [0.5, 0.5, 0.5]  # setup: the pose at t = 0
    assert system(effect, "Shards")["xf"]["s"] == [1.0, 1.0, 1.0]  # Birth's tween to 1 ended at 0.6, when it plays
    # Loop's plane: Holder at y 1 scaled 2, Floor at local y 0.5 -> 2; moved to local -0.5 -> 0
    plane = system(effect, "Loop")["collision"]["planes"][0]
    assert (plane["y"], plane["dy"], plane["delay"], plane["dt"]) == (2.0, -2.0, 0.6, 1.0)


def test_variants_have_their_own_timing_and_verify_checks_them(rules):
    root, section, effect = rules
    index = effect["systems"].index(system(effect, "Bubble"))
    assert system(effect, "Bubble")["playAt"] is None  # the default run (small) does not play it
    big = effect["variants"]["big"]
    assert [s[0] for s in big["states"]][-2:] == ["Big", "Done"] and big["end"] == 1.8
    assert big["systems"][index]["playAt"] == 0.8 and big["systems"][index]["end"] is None
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == [
        "particles.effects.rules FX_Test_Rules/Bubble (variant big): looping system has no stop (FSM stop or hide, "
        "stop event, finish or hold)"]


def test_finish_ends_loops_with_the_run(tmp_path):
    root, section = build(tmp_path, RULES + "finish = true\n")
    effect = read(root, section, "particles")["effects"]["rules"]
    index = effect["systems"].index(system(effect, "Bubble"))
    bubble = effect["variants"]["big"]["systems"][index]
    assert (bubble["playAt"], bubble["stopAt"], bubble["stopFrom"], bubble["end"]) == (0.8, 1.8, "end", 2.3)
    assert effect["variants"]["big"]["length"] == effect["length"] == 2.3 and effect["runLength"] == 1.6
    assert system(effect, "Loop")["stopAt"] == 0.5 and "stopFrom" not in system(effect, "Loop")
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == []


@pytest.mark.parametrize("back", [("Again", "Birth"), ("FINISHED", "Pop")], ids=["waits for an event", "loops"])
def test_finish_ends_loops_only_at_a_state_without_transitions(tmp_path, back):
    """Review K3a m7, QA N1: a run that ends waiting for the game's event, or back at a state it ran, goes on in the
    game: `finish` gives its loops no stop and verify reports them."""
    root, section = build(tmp_path, RULES + "finish = true\n", changes={"Done": ([], [back])})
    effect = read(root, section, "particles")["effects"]["rules"]
    index = effect["systems"].index(system(effect, "Bubble"))
    big = effect["variants"]["big"]
    assert big["waits"] == ("Done" if back[0] == "Again" else None)
    assert big["systems"][index]["playAt"] == 0.8 and "stopAt" not in big["systems"][index]
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == [
        "particles.effects.rules FX_Test_Rules/Bubble (variant big): looping system has no stop (FSM stop or hide, "
        "stop event, finish or hold)"]


def test_a_variant_run_inherits_no_timing_from_the_default_run(tmp_path):
    """Review K3a m8: Small plays and stops Bubble, Big only plays it. The variant's record has no `stopAt` (a missing
    field is none, not the default run's) and verify reports its loop."""
    stops = [("ParticlePlayAction", "Bubble"), ("ParticleStopAction", "Bubble")]
    root, section = build(tmp_path, RULES, changes={"Small": (stops, [])})
    effect = read(root, section, "particles")["effects"]["rules"]
    bubble = system(effect, "Bubble")
    assert (bubble["playAt"], bubble["stopAt"]) == (0.8, 0.8)
    variant = effect["variants"]["big"]["systems"][effect["systems"].index(bubble)]
    assert variant["playAt"] == 0.8 and "stopAt" not in variant
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == [
        "particles.effects.rules FX_Test_Rules/Bubble (variant big): looping system has no stop (FSM stop or hide, "
        "stop event, finish or hold)"]


def test_verify_takes_a_system_s_visibility_from_its_run(rules):
    """QA K3a N2: the default run does not draw Bubble, the variant `big` does: a missing material is a problem of
    the variant."""
    root, section, _ = rules

    def change(effect: dict) -> None:
        system(effect, "Bubble")["render"].update(visible=False, mat=99)

    problems = broken(root, section, change, "rules")
    assert "particles.effects.rules FX_Test_Rules/Bubble (variant big): drawn without a material" in problems
    assert not any(p.startswith("particles.effects.rules FX_Test_Rules/Bubble: ") for p in problems)


def super_spell(unity: FakeUnity, rows: list, ids: dict) -> None:
    """`FX_Test_Super`, a SuperSpell as 37.2 `Bacon_Sell_AE_CoinThrow_Super`: its impact is FX_Test_Death after
    0.25 s, its friendly area FX_Test_Burst, a missile without a prefab, the opponent's area off."""

    def game_object(transform: int) -> int:
        return unity.trees[transform]["m_GameObject"]["m_PathID"]

    go, root = unity.node("FX_Test_Super", None)
    unity.component(go, "MonoBehaviour", {
        "m_Enabled": 1,
        "m_StartInfo": {"m_Enabled": 1, "m_Prefab": pptr(0), "m_UseSuperSpellLocation": 1,
                        "m_DeathAfterAllMissilesFire": 1},
        "m_MissileInfo": {"m_Enabled": 1, "m_Prefab": pptr(0), "m_PathDurationMin": 0.5, "m_PathDurationMax": 1.0,
                          "m_PathEaseType": 21, "m_CenterPointHeightMin": 5.0, "m_CenterPointHeightMax": 6.0},
        "m_ImpactInfo": {"m_Enabled": 1, "m_Prefab": pptr(game_object(ids["root"])), "m_Location": 6,
                         "m_SetParentToLocation": 1, "m_SpawnDelaySecMin": 0.25, "m_SpawnDelaySecMax": 0.25,
                         "m_GameDelaySecMin": 0.5, "m_GameDelaySecMax": 0.5},
        "m_FriendlyAreaEffectInfo": {"m_Enabled": 1, "m_Prefab": pptr(game_object(ids["burst"])), "m_Location": 0},
        "m_OpponentAreaEffectInfo": {"m_Enabled": 0, "m_Prefab": pptr(0)},
        "m_ActionInfo": {"m_StartDelayMin": 0.2, "m_StartDelayMax": 0.3},
        "m_CustomSpawnSpell": pptr(game_object(ids["root"]))}, script="SuperSpell")
    rows.append(Row(BUNDLE, "Prefab", "FX_Test_Super", root, 0, 0, ""))


SUPER = """
[supers.sell]
prefab = "FX_Test_Super"
cards = ["TB_Test_DragSell"]
why = "the sale"
"""


def test_a_super_spell_names_the_effects_it_spawns_and_when(tmp_path):
    """P2g: the spell a tavern action's CardDef names (sell, buy, freeze, refresh, triple) is `supers.<key>`: each
    part's prefab as an effect key, with its delays; a prefab no effect exports fails verify."""
    root, section = build(tmp_path, EFFECT + SUPER, extra=super_spell)
    sell = read(root, section, "particles")["supers"]["sell"]
    assert (sell["class"], sell["cards"], sell["why"]) == ("SuperSpell", ["TB_Test_DragSell"], "the sale")
    assert sell["impact"] == {"enabled": True, "prefab": "FX_Test_Death", "effect": "test.death", "location": 6,
                              "parentToLocation": True, "spawnDelay": [0.25, 0.25], "gameDelay": [0.5, 0.5]}
    assert sell["startDelay"] == [0.2, 0.3]
    assert sell["customSpawn"] == {"prefab": "FX_Test_Death", "effect": "test.death"}  # the refresh's, the triple's
    assert sell["missile"] == {"enabled": True, "prefab": None, "effect": None, "ease": 21, "pathDuration": [0.5, 1.0],
                               "centerHeight": [5.0, 6.0]}
    assert sell["friendlyArea"]["prefab"] == "FX_Test_Burst" and sell["friendlyArea"]["effect"] is None
    assert "opponentArea" not in sell and sell["start"]["deathAfterAllMissiles"]
    check = Check(root)
    summary = check_scene(check, section, BUILD)
    assert check.problems == [
        "particles.supers.sell.friendlyArea: FX_Test_Burst is not an effect of particles.json"]
    assert summary["supers"] == 1
    burst = '[effects.burst]\nprefab = "FX_Test_Burst"\n'
    (tmp_path / "both").mkdir()
    root, section = build(tmp_path / "both", EFFECT + SUPER + burst, extra=super_spell)
    assert read(root, section, "particles")["supers"]["sell"]["friendlyArea"]["effect"] == "burst"
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == []


def test_effect_clips_have_their_own_file_and_verify_wants_it(rules):
    """Review K3a m10: the clips an effect plays (Clip1's and Clip2's Take 001) are in
    `scene/clips/effects.<key>.json`; an index without that entry fails verify."""
    root, section, effect = rules
    index_file = root / section["clipFiles"]["file"]
    index = json.loads(index_file.read_text(encoding="utf-8"))
    played = sorted(clip for animation in effect["animations"] for clip in animation["clips"])
    clip2 = next(a for a in effect["animations"] if a["path"].endswith("/Clip2"))["clips"][0]
    anim = next(op for op in effect["ops"] if op["op"] == "anim")
    assert (anim["name"], anim["clip"]) == ("Take 001", clip2)  # the op names the id of its node's clip (P2g)
    entry = index["instances"]["effects.rules"]
    assert len(played) == 2 and entry["file"] == "scene/clips/effects.rules.json" and entry["clips"] == played
    clips = read(root, section, "clips")["clips"]
    held = json.loads((root / entry["file"]).read_text(encoding="utf-8"))["clips"]
    assert held == {clip: clips[clip] for clip in played}
    del index["instances"]["effects.rules"]
    data = (json.dumps(index) + "\n").encode("utf-8")
    index_file.write_bytes(data)
    check = Check(root)
    check_scene(check, {**section, "clipFiles": {**section["clipFiles"], "sha256": sha256_hex(data)}}, BUILD)
    assert "scene.clipFiles: no instance entry for ['effects.rules']" in check.problems


def test_material_rules_of_the_rules_effect(rules):
    root, section, effect = rules
    material = effect["materials"][0]
    assert (material["src"], material["dst"], material["shaderDefaults"]) == ("SrcAlpha", "One", ["_SrcBlend"])
    assert (material["mul"], material["mulFrom"]) == (2.0, "tintColor")
    scene = read(root, section, "file")
    textures = {t["name"]: t for t in scene["textures"]}
    assert textures["GenFX_Rules_tex"]["quality"] == particles.QUALITY  # the main texture: lossy
    assert "quality" not in textures["GenFX_Rules_ramp"]  # a ramp stays lossless
    stored = next(m for m in scene["materials"] if m["name"] == "Rules_mat")
    assert stored["colors"]["_TintColor"] == [1.0, "Infinity", 0.0, 1.0]


def test_verify_reports_a_wrong_version(built):
    root, section, _ = built
    path = root / section["particles"]["file"]
    document = json.loads(path.read_text(encoding="utf-8"))
    document["version"] = 2
    data = json.dumps(document).encode("utf-8")
    path.write_bytes(data)
    check = Check(root)
    check_scene(check, {**section, "particles": {**section["particles"], "sha256": sha256_hex(data)}}, BUILD)
    assert check.problems == ["particles version is 2, expected 1"]


def hide_text(sequence: bool) -> dict:
    """Shaped like 37.2 `Card_Play_Hero_Deity_Sigil` ShowText -> HideText: HideText waits 0.75 s (no event), shrinks
    the progress text in 0.2 s, waits 0.2 s and switches it off, one after another (`sequence`)."""
    text = {"node": "S/RootObject/ProgressText"}
    hide = {"name": "HideText", "transitions": [{"event": "FINISHED", "to": "Idle"}], "actions": [
        {"action": "Wait", "enabled": True, "params": {"time": 0.75, "finishEvent": None}},
        {"action": "iTweenScaleTo", "enabled": True,
         "params": {"gameObject": text, "vectorScale": [0.0, 0.0, 0.0], "time": 0.2, "delay": 0.0, "easeType": 1}},
        {"action": "Wait", "enabled": False, "params": {"time": 5.0, "finishEvent": None}},  # off: no time
        {"action": "Wait", "enabled": True, "params": {"time": 0.2, "finishEvent": None}},
        {"action": "ActivateGameObject", "enabled": True,
         "params": {"gameObject": text, "activate": False, "recursive": True}}]}
    if sequence:
        hide["sequence"] = True
    return {"name": "Sigil", "start": "Idle", "global": [{"event": "Action", "to": "ShowText"}], "states": [
        {"name": "Idle", "transitions": [], "actions": []},
        {"name": "ShowText", "transitions": [{"event": "FINISHED", "to": "HideText"}], "actions": [
            {"action": "iTweenScaleTo", "enabled": True,
             "params": {"gameObject": text, "vectorScale": [1.0, 1.0, 1.0], "time": 0.4, "delay": 0.0,
                        "easeType": 30}}]},
        hide]}


def test_a_sequence_state_runs_its_actions_one_after_another():
    """P2k: the sigil's progress shows 0.4 s up + 0.75 s + 0.2 s down, off at 1.55 s; run all at once (PlayMaker's
    default) the same actions would switch it off as HideText starts and end at its longest Wait."""
    result = fsm_source.timeline(hide_text(True), "Action", "S")
    assert result["states"] == [["ShowText", 0.0], ["HideText", 0.4], ["Idle", 1.55]]
    assert [(op["t"], op["op"]) for op in result["ops"]] == [(0.0, "scale"), (1.15, "scale"), (1.55, "active")]
    assert "delay" not in result["ops"][1] and result["ops"][1]["time"] == 0.2
    flat = fsm_source.timeline(hide_text(False), "Action", "S")
    assert flat["states"] == [["ShowText", 0.0], ["HideText", 0.4], ["Idle", 1.15]]
    assert [(op["t"], op["op"]) for op in flat["ops"]] == [(0.0, "scale"), (0.4, "scale"), (0.4, "active")]
    state = hide_text(True)["states"][2]
    assert fsm_source.state_length(state) == pytest.approx(1.15)
    assert [start for _, start in fsm_source.sequence(state)[0]] == pytest.approx([0.0, 0.75, 0.95, 1.15])
    state["actions"][0]["params"]["finishEvent"] = "FINISHED"  # a Wait that sends its event leaves the state
    assert fsm_source.sequence(state)[1] == 0.75 and fsm_source.state_ops(state, "S") == []
    tween = {**state["actions"][1], "params": {**state["actions"][1]["params"], "delay": 0.1}}
    state["actions"] = [{"action": "Wait", "enabled": True, "params": {"time": 0.5}}, tween]
    assert fsm_source.state_ops(state, "S")[0]["delay"] == 0.6  # its own delay after the actions before it
    assert fsm_source.state_length(state) == pytest.approx(0.8)
    clip = {"action": "AnimationPlaythroughAction", "enabled": True,
            "params": {"m_GameObject": {"node": "S/RootObject"}, "m_AnimName": "Flip"}}
    play = {"action": "ParticlePlayAction", "enabled": True,
            "params": {"m_GameObject": {"node": "S/RootObject/FX"}, "m_IncludeChildren": False}}
    fsm = {"name": "Q", "start": "I", "global": [{"event": "Action", "to": "Q"}], "states": [
        {"name": "I", "transitions": [], "actions": []},
        {"name": "Q", "transitions": [], "actions": [clip, play], "sequence": True}]}
    timed = fsm_source.timeline(fsm, "Action", "S", clip_length=lambda name, target: {"Flip": 0.5}.get(name))
    assert [(op["t"], op["op"]) for op in timed["ops"]] == [(0.0, "anim"), (0.5, "play")]  # after its clip
    assert timed["end"] == 0.5


def test_the_p2k_effects_are_the_medallion_s_and_the_banner_s_systems():
    """P2k: the data choices of scene.toml (docs/assets.md "The medallion's systems", "The banner's violet haze"):
    the flash on the sigil's ACTION, its appearance on BIRTH, the banner's motes switched on by the code and held."""
    spec = tomllib.loads(scene_build.SPEC_FILE.read_text(encoding="utf-8"))["effects"]
    action, birth, motes = (spec[k] for k in ("hero.deity.action", "hero.deity.birth", "hero.choice.banner.motes"))
    assert (action["prefab"], action["play"], action["only"]) == ("Card_Play_Hero_Deity_Sigil", "Action",
                                                                  ["FX_StarBurst"])
    assert (birth["prefab"], birth["play"], birth["only"]) == ("Card_Play_Hero_Deity_Sigil", "Birth",
                                                               ["RootShadowVFX"])
    assert (motes["prefab"], motes["include_inactive"], motes["only"], motes.get("hold")) == (
        "Mulligan_Banner_Choose", ["BannerBacon"], ["FX_Anomaly_FloatyMotes"], True)
    assert "BannerBacon" not in motes["exclude"] and "BannerMulligan" in motes["exclude"]
    for entry in (action, birth, motes):
        particles.effect_spec("p2k", entry)  # no unknown field


def test_an_ease_color_eases_its_colour_variable_after_its_delay():
    """P2k, shaped like 37.2 freeze (`Bacon_FreezeMinions_AE_OpponentSide` Action 3): after 2 s RenderPlaneAlpha
    eases from (0.396, 0.561, 0.882, 0.502) to (0, 0, 0, 0.502) in 1 s (easeOutCubic) while SetMaterialColor puts
    it on the wipe's surface every frame; the state lasts the ease."""
    alpha = {"var": "RenderPlaneAlpha", "value": [0.396078, 0.560784, 0.882353, 0.501961]}
    fsm = {"name": "Freeze", "start": "S", "global": [{"event": "Birth", "to": "A"}], "states": [
        {"name": "S", "transitions": [], "actions": []},
        {"name": "A", "transitions": [{"event": "FINISHED", "to": "B"}], "actions": [
            {"action": "Wait", "enabled": True, "params": {"time": 0.683333}}]},
        {"name": "B", "transitions": [{"event": "FINISHED", "to": "S"}], "actions": [
            {"action": "EaseColor", "enabled": True,
             "params": {"fromValue": alpha["value"], "toValue": [0.0, 0.0, 0.0, 0.501961], "colorVariable": alpha,
                        "time": 1.0, "speed": {"none": True}, "delay": 2.0, "easeType": 4, "reverse": False,
                        "finishEvent": "FINISHED"}},
            {"action": "SetMaterialColor", "enabled": True,
             "params": {"gameObject": {"node": "F/Surface"}, "materialIndex": 0, "namedColor": "_Color",
                        "color": alpha, "everyFrame": True}},
            {"action": "EaseColor", "enabled": False,
             "params": {"fromValue": [1, 1, 1, 1], "toValue": [0, 0, 0, 0], "colorVariable": alpha, "time": 9.0}}]}]}
    result = fsm_source.timeline(fsm, "Birth", "F")
    ease, surface = sorted(result["ops"], key=lambda op: op["op"])
    assert ease == {"t": 2.683333, "op": "color", "var": "RenderPlaneAlpha", "from": alpha["value"],
                    "to": [0.0, 0.0, 0.0, 0.501961], "time": 1.0, "ease": 4, "state": "B"}
    assert (surface["t"], surface["prop"], surface["value"], surface["everyFrame"]) == (
        0.683333, "_Color", alpha, True)
    assert result["states"] == [["A", 0.0], ["B", 0.683333], ["S", 3.683333]]  # B lasts its ease: 2 s + 1 s
    reverse = {"action": "EaseColor", "params": {"colorVariable": alpha, "reverse": True, "time": 1.0}}
    assert fsm_source.node_op(reverse, "F")["reverse"] is True
    assert fsm_source.node_op({"action": "EaseColor", "params": {"colorVariable": [1, 1, 1, 1]}}, "F") is None


def test_an_interpolation_leads_a_variable_through_its_values():
    """The light lines of a hero card being played: ColorInterpolate keeps its colours as unnamed parameters after
    the array, and passes them evenly over its time."""
    clear, blue, white = [0.2, 0.5, 1.0, 0.0], [0.2, 0.5, 1.0, 0.5], [1.0, 1.0, 1.0, 1.0]
    params = fsm_source.with_items([
        ("colors", "Array", {"array": "FsmColor", "size": 3}), ("", "FsmColor", clear), ("", "FsmColor", blue),
        ("", "FsmColor", white), ("time", "FsmFloat", 0.5), ("storeColor", "FsmColor", {"var": "ScryColor"})])
    assert params["colors"]["items"] == [clear, blue, white] and params["time"] == 0.5
    ops = fsm_source.state_ops({"actions": [{"action": "ColorInterpolate", "enabled": True, "params": params}]}, "F")
    assert ops == [
        {"op": "color", "var": "ScryColor", "from": clear, "to": blue, "time": 0.25, "ease": 21, "delay": 0.0},
        {"op": "color", "var": "ScryColor", "from": blue, "to": white, "time": 0.25, "ease": 21, "delay": 0.25}]
    grow = {"action": "FloatInterpolate", "params": {"mode": 0, "fromFloat": 0.0, "toFloat": 1.0, "time": 0.2,
                                                     "storeResult": {"var": "alpha"}}}
    assert [(op["op"], op["from"], op["to"], op["time"]) for op in fsm_source.state_ops({"actions": [grow]}, "F")] \
        == [("float", 0.0, 1.0, 0.2)]
    assert fsm_source.action_ops({**grow, "enabled": False}, "F") == []


def banner_prefab(unity: FakeUnity, rows: list, ids: dict) -> None:
    """`FX_Test_Banner`, shaped like 37.2 `Mulligan_Banner_Choose`: the Battlegrounds banner `BannerBacon` ships
    inactive (the code switches it on), its motes play on awake and loop; another banner's motes stay out."""
    texture = unity.texture("GenFX_LightMotes1", size=(4, 4))
    additive = shader(unity, "Hero/Additive/Additive", ["_TintColor", "_MainTex"])
    motes = material(unity, "Motes_mat", additive, texture, colors={"_TintColor": (0.7, 0.1, 1.0, 1.0)})
    _, root = unity.node("FX_Test_Banner", None)
    _, bacon = unity.node("BannerBacon", root, active=False)
    _, banner = unity.node("Banner", bacon)
    _, other = unity.node("BannerMulligan", root)
    for parent in (banner, other):
        go, _ = unity.node("FX_Motes", parent)
        unity.component(go, "ParticleSystem", particle_system(
            looping=True, playOnAwake=True, EmissionModule={"rateOverTime": mmc(40.0), "m_BurstCount": 0,
                                                            "m_Bursts": []}))
        unity.component(go, "ParticleSystemRenderer", renderer(motes, mode=2))
    rows.append(Row(BUNDLE, "Prefab", "FX_Test_Banner", root, 0, 0, ""))


def test_an_effect_s_include_inactive_nodes_start_on_by_the_code(tmp_path):
    """P2k: the hero choice's violet haze plays because Banner.SetBaconBannerText switches BannerBacon on; the effect
    gets an `active` op per such node in `setup` (by the code), the pose has it on and its looping motes play at
    0 until the scene stops them (`hold`). Without include_inactive they never play."""
    effects = """
[effects.motes]
prefab = "FX_Test_Banner"
include_inactive = ["BannerBacon"]
exclude = ["BannerMulligan"]
only = ["FX_Motes"]
hold = true
"""
    root, section = build(tmp_path, effects, extra=banner_prefab)
    effect = read(root, section, "particles")["effects"]["motes"]
    assert effect["setup"] == [{"op": "active", "node": "FX_Test_Banner/BannerBacon", "value": True,
                                "children": False, "by": "code"}]
    assert next(t for t in effect["transforms"] if t["path"] == "FX_Test_Banner/BannerBacon")["active"] is True
    assert [(s["path"], s["playAt"], s["end"]) for s in effect["systems"]] == [
        ("FX_Test_Banner/BannerBacon/Banner/FX_Motes", 0.0, None)]
    assert effect["hold"] is True
    check = Check(root)
    check_scene(check, section, BUILD)
    assert check.problems == []
    (tmp_path / "plain").mkdir()
    plain, plain_section = build(tmp_path / "plain", effects.replace('include_inactive = ["BannerBacon"]\n', ""),
                                 extra=banner_prefab)
    off = read(plain, plain_section, "particles")["effects"]["motes"]
    assert "setup" not in off and off["systems"][0]["playAt"] is None


def test_a_transition_without_a_target_state_ends_the_timeline():
    """P2l: PlayMaker stores a FINISHED that leads nowhere as "" (37.2: Card_Hand_Ally_SummonOut's NONE)."""
    fsm = {"name": "F", "start": "Idle", "global": [{"event": "Birth", "to": "BIRTH"}], "states": [
        {"name": "Idle", "transitions": [], "actions": []},
        {"name": "BIRTH", "transitions": [{"event": "FINISHED", "to": "NONE"}], "actions": []},
        {"name": "NONE", "transitions": [{"event": "FINISHED", "to": ""}], "actions": []}]}
    result = fsm_source.timeline(fsm, None, "R")
    assert result["states"] == [["BIRTH", 0.0], ["NONE", 0.0]]
    assert result["until"] == "event" and result["waits"] is None
