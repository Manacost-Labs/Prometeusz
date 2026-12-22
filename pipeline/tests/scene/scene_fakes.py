"""A synthetic client for the scene tests: objects with typetrees, PPtrs resolved inside one fake file."""

from __future__ import annotations

import math
import struct
from types import SimpleNamespace

import numpy as np
from PIL import Image

from hp_assets.manifest import lossless_webp
from hp_assets.scene.build import clip_files, document
from hp_assets.scene.export import MeshArrays, Part, Pool, PrefabWalker
from hp_assets.scene.fsm import PARAM_TYPES
from hp_assets.scene.mecanim import crc


def pptr(path_id: int) -> dict:
    return {"m_FileID": 0, "m_PathID": path_id}


def vec(x=0.0, y=0.0, z=0.0) -> dict:
    return {"x": x, "y": y, "z": z}


def quat(x=0.0, y=0.0, z=0.0, w=1.0) -> dict:
    return {"x": x, "y": y, "z": z, "w": w}


class FakeFile:
    def __init__(self, name: str) -> None:
        self.name = name
        self.objects: dict[int, SimpleNamespace] = {}


class FakeUnity:
    """The subset of `hp_assets.scene.unity.Unity` the exporter calls."""

    def __init__(self, bundle: str = "fake_bundle.unity3d") -> None:
        self.file = FakeFile(bundle)
        self.trees: dict[int, dict] = {}
        self.names: dict[int, str] = {}
        self.classes: dict[int, str] = {}
        self.reads: dict[int, object] = {}
        self.meshes: dict[int, MeshArrays] = {}
        self.guids: dict[int, str] = {}  # path id -> the bundle container's key (a portrait's GUID)
        self.unresolved: set[str] = set()
        self.next_id = 1000

    def add(self, kind: str, tree: dict | None = None, name: str = "", script: str = "", read=None) -> int:
        self.next_id += 1
        path_id = self.next_id
        obj = SimpleNamespace(path_id=path_id, type=SimpleNamespace(name=kind), assets_file=self.file,
                              read=(lambda r=read: r))
        self.file.objects[path_id] = obj
        self.trees[path_id] = tree or {}
        self.names[path_id] = name or (tree or {}).get("m_Name", "")
        if script:
            self.classes[path_id] = script
        return path_id

    # --- the Unity interface ---
    def tree(self, obj) -> dict:
        return self.trees[obj.path_id]

    def deref(self, owner, pointer):
        if not pointer or not pointer.get("m_PathID"):
            return None
        found = self.file.objects.get(pointer["m_PathID"])
        if found is None:
            self.unresolved.add(f"{self.file.name}:{pointer['m_PathID']}")
        return found

    def name_of(self, obj) -> str:
        return self.names.get(obj.path_id, "")

    def label(self, obj) -> str:
        return f"{self.file.name}:{self.name_of(obj)}"

    def guid_of(self, obj) -> str | None:
        return self.guids.get(obj.path_id)

    def script_class(self, obj) -> str:
        return self.classes.get(obj.path_id, "?")

    def get(self, bundle: str, path_id: int):
        return self.file.objects[path_id]

    def objects(self, bundle: str):
        return self.file.objects

    def bundle_of(self, obj) -> str:
        return self.file.name

    def read_mesh(self, obj) -> MeshArrays:
        return self.meshes[obj.path_id]

    # --- building blocks ---
    def texture(self, name: str, size=(4, 2), color=(200, 100, 50, 255)) -> int:
        settings = SimpleNamespace(m_WrapU=1, m_WrapV=0, m_FilterMode=1, m_Aniso=2, m_MipBias=-0.5)
        data = SimpleNamespace(m_Name=name, m_Width=size[0], m_Height=size[1], m_TextureFormat=SimpleNamespace(
            name="DXT5"), m_TextureSettings=settings, m_MipCount=1, image=Image.new("RGBA", size, color))
        return self.add("Texture2D", {"m_Name": name}, name, read=data)

    def material(self, name: str, shader: int, textures: dict[str, int | None]) -> int:
        envs = [[slot, {"m_Texture": pptr(t or 0), "m_Scale": {"x": 1.0, "y": 1.0}, "m_Offset": {"x": 0.0, "y": 0.0}}]
                for slot, t in textures.items()]
        tree = {"m_Name": name, "m_Shader": pptr(shader), "m_CustomRenderQueue": -1, "m_ValidKeywords": [],
                "m_SavedProperties": {"m_TexEnvs": envs, "m_Floats": [["_LightingBlend", 1.0]], "m_Ints": [],
                                      "m_Colors": [["_Color", {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0}]]}}
        return self.add("Material", tree, name)

    def mesh(self, name: str, submeshes: int = 2) -> int:
        positions = np.array([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], dtype=np.float32)
        arrays = MeshArrays(name, 4, {"pos": positions, "uv0": positions[:, [0, 2]]},
                            [np.array([0, 1, 2], dtype=np.uint32), np.array([1, 3, 2], dtype=np.uint32)][:submeshes])
        path_id = self.add("Mesh", {"m_Name": name}, name)
        self.meshes[path_id] = arrays
        return path_id

    def node(self, name: str, parent: int | None, position=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0),
             active: bool = True, rotation=(0.0, 0.0, 0.0, 1.0)) -> tuple[int, int]:
        """(GameObject id, Transform id); the transform is added to its parent's children."""
        game_object = self.add("GameObject", {"m_Name": name, "m_IsActive": int(active), "m_Layer": 0,
                                              "m_Component": []}, name)
        transform = self.add("Transform", {"m_GameObject": pptr(game_object), "m_LocalPosition": vec(*position),
                                           "m_LocalRotation": quat(*rotation), "m_LocalScale": vec(*scale),
                                           "m_Children": [], "m_Father": pptr(parent or 0)})
        self.trees[game_object]["m_Component"].append({"component": pptr(transform)})
        if parent:
            self.trees[parent]["m_Children"].append(pptr(transform))
        return game_object, transform

    def component(self, game_object: int, kind: str, tree: dict, script: str = "") -> int:
        component = self.add(kind, {"m_GameObject": pptr(game_object), **tree}, script=script)
        self.trees[game_object]["m_Component"].append({"component": pptr(component)})
        return component

    def renderer(self, game_object: int, mesh: int, materials: list[int], enabled: bool = True) -> None:
        self.component(game_object, "MeshFilter", {"m_Mesh": pptr(mesh)})
        self.component(game_object, "MeshRenderer", {"m_Materials": [pptr(m) for m in materials],
                                                     "m_Enabled": int(enabled), "m_SortingLayerID": 0,
                                                     "m_SortingOrder": 0})


def minion(unity: FakeUnity):
    """Card_Play_Ally in miniature: root at (5, 0, 0), RootObject/Mesh with a portrait disk and a frame, a golden
    frame through PremiumMaterialSwitcher, a Highlight the code hides and an inactive keyword node."""
    shader = unity.add("Shader", {}, "Custom/Card/UnlitTexture")
    banner = unity.texture("GenFX_Card_InHand_BannerAtlas")
    frame_texture = unity.texture("GenFX_Card_InPlay_AllyFrame", size=(8, 8))
    gold_texture = unity.texture("GenFX_Card_InPlay_AllyFrame_Gold", size=(8, 8))
    portrait = unity.material("Portrait InPlay", shader, {"_MainTex": None, "_SecondTex": banner})
    frame = unity.material("AllyFrame InPlay", shader, {"_MainTex": frame_texture})
    gold = unity.material("AllyFrameGold", shader, {"_MainTex": gold_texture})
    card_mesh = unity.mesh("Card_InPlay_Ally_mesh")
    root_go, root = unity.node("Card_Play_Ally", None, position=(5.0, 0.0, 0.0))
    _, holder = unity.node("RootObject", root, position=(0.0, 0.1, 0.0), scale=(2.0, 2.0, 2.0))
    mesh_go, _ = unity.node("Mesh", holder, position=(1.0, 0.0, 0.0))
    unity.renderer(mesh_go, card_mesh, [portrait, frame])
    unity.component(mesh_go, "MonoBehaviour", {"m_PremiumMaterials": [pptr(0), pptr(gold)]},
                    script="PremiumMaterialSwitcher")
    highlight_go, _ = unity.node("Highlight", root)
    unity.renderer(highlight_go, unity.mesh("Highlight_mesh", 1), [frame])
    off_go, _ = unity.node("TauntSpot", root, active=False)
    unity.renderer(off_go, unity.mesh("Off_mesh", 1), [frame])
    unity.component(root_go, "MonoBehaviour", {"m_portraitMatIdx": 0, "m_portraitMesh": pptr(mesh_go),
                                               "m_Enabled": 1}, script="Actor")
    return root, {"portrait": portrait, "frame": frame, "gold": gold}


LAYOUT = {
    "camera": {"pos": [-7.8, 19.6, -6.0], "quat": [0.687, 0.0, 0.0, 0.727], "fov": 34.87, "near": 1.0, "far": 30.0},
    "zones": {name: {"world": {"p": [0.0, 0.0, 0.0], "r": [0, 0, 0, 1], "s": [1, 1, 1]}}
              for name in ("Zone_Friendly_Play", "Zone_Opposing_Play", "Zone_Friendly_Hero", "Zone_Opposing_Hero")},
    "code": {"build": "37.2.0.1", "source": "test"},
}
CLIP = "AllyInPlay_ReadyAttack.000003e9"


def clip_tree(name: str, key_times=(0.0, 0.25), events=()) -> dict:
    """A legacy AnimationClip typetree with one position curve."""
    keys = [{"time": t, "value": vec(0, t, 0), "inSlope": vec(), "outSlope": vec(), "weightedMode": 0,
             "inWeight": vec(), "outWeight": vec()} for t in key_times]
    return {"m_Name": name, "m_Legacy": 1, "m_Compressed": 0, "m_SampleRate": 60.0, "m_WrapMode": 0,
            "m_PositionCurves": [{"path": "", "curve": {"m_Curve": keys, "m_PreInfinity": 2, "m_PostInfinity": 2,
                                                        "m_RotationOrder": 4}}] if keys else [],
            "m_RotationCurves": [], "m_EulerCurves": [], "m_ScaleCurves": [], "m_FloatCurves": [],
            "m_PPtrCurves": [], "m_Events": [{"time": t, "functionName": fn, "data": "", "floatParameter": 0.0,
                                              "intParameter": 0} for t, fn in events]}


def scene_pack(root, behaviours: dict | None = None):
    """A scene section with one prefab as both boards, the actor and a spell, written into `root`. `behaviours`
    ({group: {key: [behaviour]}}) adds instances of that prefab with these behaviours (the text section's UberTexts)."""
    unity = FakeUnity()
    prefab, _ = minion(unity)
    pool = Pool(unity, lambda shader: unity.name_of(shader), root, lossless_webp, read_mesh=unity.read_mesh)
    walker = PrefabWalker(unity, pool)
    actor = walker.walk(unity.file.objects[prefab], Part("Card_Play_Ally")).json()
    board = walker.walk(unity.file.objects[prefab], Part("Card_Play_Ally", root_identity=False)).json()
    actor["animations"] = [{"path": "Card_Play_Ally", "clips": [CLIP], "default": None}]
    scene = {"version": 1, "boards": {"tavern": board, "combat": board}, "actors": {"minion": actor},
             "spells": {"taunt": {**actor, "fsm": ["spell:taunt|Card_Play_Ally"]}}, **pool.section()}
    effects: dict = {}  # the group `effects` goes to particles.json
    for group, instances in (behaviours or {}).items():
        for key, listed in instances.items():
            (effects if group == "effects" else scene[group])[key] = {**actor, "behaviours": listed}
    clips = {"clips": {CLIP: {"name": "AllyInPlay_ReadyAttack", "length": 0.25, "events": [],
                              "curves": [{"path": "", "prop": "position", "keys": [{"t": 0.0}]}]}}}
    fsm = {"fsms": {"spell:taunt|Card_Play_Ally": {"states": []}}}
    section = document(root, "scene", scene)
    section.update(layout=document(root, "layout", LAYOUT), clips=document(root, "clips", clips),
                   fsm=document(root, "fsm", fsm),
                   particles=document(root, "particles", {"version": 1, "effects": effects}),
                   clipFiles=clip_files(root, scene, clips["clips"], fsm["fsms"], effects))
    return section, scene


FLT_MAX = 3.4028234663852886e38


def streamed_words(frames) -> list[int]:
    """A streamed clip's uint32 data: [(time, [(curve, a, b, c, d)])] between Unity's lead frame at -FLT_MAX (a copy
    of the first frame) and a closing frame at +inf."""
    raw = b""
    for time, keys in [(-FLT_MAX, frames[0][1]), *frames, (math.inf, [])]:
        raw += struct.pack("<fi", time, len(keys))
        for key in keys:
            raw += struct.pack("<i4f", *key)
    return list(struct.unpack(f"<{len(raw) // 4}I", raw))


def binding(path: str, attribute, type_id: int = 4, custom: int = 0) -> dict:
    """A genericBinding; `attribute` is a Transform property number or a name to hash."""
    value = attribute if isinstance(attribute, int) else crc(attribute)
    return {"path": crc(path) if path else 0, "attribute": value, "typeID": type_id, "customType": custom,
            "isPPtrCurve": 0}


def mecanim_clip(name: str, bindings: list[dict], frames=(), streamed: int = 0, constants=(), dense=None,
                 stop: float = 1.0, loop: bool = False) -> dict:
    no_dense = {"m_FrameCount": 0, "m_CurveCount": 0, "m_SampleRate": 60.0, "m_BeginTime": 0.0, "m_SampleArray": []}
    return {"m_Name": name, "m_Legacy": 0, "m_SampleRate": 60.0, "m_WrapMode": 0, "m_Events": [],
            "m_MuscleClip": {"m_StartTime": 0.0, "m_StopTime": stop, "m_LoopTime": int(loop), "m_Clip": {"data": {
                "m_StreamedClip": {"data": streamed_words(frames) if frames else [], "curveCount": streamed},
                "m_DenseClip": dense or no_dense, "m_ConstantClip": {"data": list(constants)}}}},
            "m_ClipBindingConstant": {"genericBindings": bindings, "pptrCurveMapping": []}}


def controller_tree(name: str, states, parameters, clips: list[int]) -> dict:
    """An AnimatorController typetree: states [(name, clip index or None, loop, [(destination, [(param, mode)])],
    speed?)], parameters [(name, type)], one layer; names in m_TOS as Unity keeps them."""
    names = [*(state[0] for state in states), *(param for param, _ in parameters), "Base Layer"]
    rows = []
    for state, clip, loop, transitions, *speed in states:
        rows.append({"data": {
            "m_NameID": crc(state), "m_Speed": speed[0] if speed else 1.0, "m_SpeedParamID": 0, "m_Loop": loop,
            "m_WriteDefaultValues": True,
            "m_BlendTreeConstantIndexArray": [0 if clip is not None else -1],
            "m_BlendTreeConstantArray": [{"data": {"m_NodeArray": [{"data": {"m_ClipID": clip}}]}}]
            if clip is not None else [],
            "m_TransitionConstantArray": [{"data": {
                "m_DestinationState": destination, "m_TransitionDuration": 0.0, "m_TransitionOffset": 0.0,
                "m_ExitTime": 0.0, "m_HasExitTime": False, "m_HasFixedDuration": True, "m_InterruptionSource": 0,
                "m_ConditionConstantArray": [{"data": {"m_ConditionMode": mode, "m_EventID": crc(param),
                                                       "m_EventThreshold": 0.0, "m_ExitTime": 0.0}}
                                             for param, mode in conditions]}}
                for destination, conditions in transitions]}})
    return {"m_Name": name, "m_TOS": [[crc(n), n] for n in names], "m_AnimationClips": [pptr(c) for c in clips],
            "m_Controller": {
                "m_LayerArray": [{"data": {"m_StateMachineIndex": 0, "m_Binding": crc("Base Layer"),
                                           "m_DefaultWeight": 0.0, "(int&)m_LayerBlendingMode": 0}}],
                "m_StateMachineArray": [{"data": {"m_StateConstantArray": rows,
                                                  "m_AnyStateTransitionConstantArray": [], "m_DefaultState": 0}}],
                "m_Values": {"data": {"m_ValueArray": [{"m_ID": crc(p), "m_Type": t, "m_Index": i}
                                                       for i, (p, t) in enumerate(parameters)]}},
                "m_DefaultValues": {"data": {"m_BoolValues": [False] * len(parameters), "m_FloatValues": [],
                                             "m_IntValues": []}}}}


def flip_clip(name: str = "Bacon_BL_FlipToCombat") -> dict:
    """The combat flip of a board corner as 37.2 stores it: position held, Euler X eased 0 -> -180 over the second,
    the combat branch switched on and the shop branch off at 0.5 s (stepped)."""
    bindings = [binding("", 1), binding("", 4, custom=4), binding("BL_CombatPhase", "m_IsActive", type_id=1),
                binding("BL_ShopPhase", "m_IsActive", type_id=1)]
    frames = [
        (0.0, [(0, 0, 0, 0, -3.0), (1, 0, 0, 0, -0.07), (2, 0, 0, 0, -1.97), (3, 360.0, -540.0, 0.0, 0.0),
               (4, 0, 0, 0, 0.0), (5, 0, 0, 0, 0.0), (6, 0, 0, 0, 0.0), (7, 0, 0, 0, 1.0)]),
        (0.5, [(6, 0, 0, 0, 1.0), (7, 0, 0, 0, 0.0)]),
        (1.0, [(0, 0, 0, 0, -3.0), (1, 0, 0, 0, -0.07), (2, 0, 0, 0, -1.97), (3, 0, 0, 0, -180.0),
               (4, 0, 0, 0, 0.0), (5, 0, 0, 0, 0.0)]),
    ]
    return mecanim_clip(name, bindings, frames, streamed=8)


EMPTY_ACTIONS = {"actionNames": [], "actionEnabled": [], "actionStartIndex": [], "paramName": [], "paramDataType": [],
                 "paramDataPos": [], "paramByteDataSize": [], "byteData": b""}


def activate(game_object: int) -> dict:
    """PlayMaker actionData of one ActivateGameObject on `game_object` (a node of the prefab)."""
    kinds = {name: code for code, name in enumerate(PARAM_TYPES)}
    return {**EMPTY_ACTIONS, "actionNames": ["HutongGames.PlayMaker.Actions.ActivateGameObject"],
            "actionEnabled": [1], "actionStartIndex": [0], "paramName": ["gameObject", "activate"],
            "paramDataType": [kinds["FsmOwnerDefault"], kinds["FsmBool"]], "paramDataPos": [0, 0],
            "paramByteDataSize": [0, 2], "byteData": b"\x01\x00",
            "fsmOwnerDefaultParams": [{"ownerOption": 1, "gameObject": {"value": pptr(game_object), "useVariable": 0,
                                                                       "name": ""}}]}


def pulse_clip() -> dict:
    """A clip two Animators share: the root's scale, then `OnlyA` and `OnlyB`, each under one of them only."""
    bindings = [binding("", 3), binding("OnlyA", "m_IsActive", type_id=1), binding("OnlyB", "m_IsActive", type_id=1)]
    frames = [(0.0, [(0, 0, 0, 1.0, 1.0), (1, 0, 0, 0, 1.0), (2, 0, 0, 0, 1.0), (3, 0, 0, 0, 0.0), (4, 0, 0, 0, 0.0)]),
              (1.0, [(0, 0, 0, 0, 2.0), (1, 0, 0, 0, 1.0), (2, 0, 0, 0, 1.0), (3, 0, 0, 0, 1.0), (4, 0, 0, 0, 1.0)])]
    return mecanim_clip("Shared_Pulse", bindings, frames, streamed=5)


def pulses(unity: FakeUnity, root: int, material: int) -> None:
    """Two Animators at different depths with one controller and clip: a played state, the same clip in a looping
    state and played backwards."""
    clip = unity.add("AnimationClip", pulse_clip(), "Shared_Pulse")
    states = [("Pulse", 0, False, []), ("Pulse_Loop", 0, True, []), ("Pulse_Back", 0, False, [], -1.0)]
    controller = unity.add("AnimatorController", controller_tree("Pulse", states, [], [clip]), "Pulse")
    a_go, a_tf = unity.node("PulseA", root)
    only_a, _ = unity.node("OnlyA", a_tf)
    unity.renderer(only_a, unity.mesh("OnlyA_mesh", 1), [material])
    _, holder = unity.node("PulseB", root)
    b_go, b_tf = unity.node("Deeper", holder)
    unity.node("OnlyB", b_tf)
    for animator in (a_go, b_go):
        unity.component(animator, "Animator", {"m_Controller": pptr(controller), "m_Enabled": 1})


def corner(unity: FakeUnity, material: int) -> int:
    """`Corners/BL_Corner` of the combat board: the shop and combat branches, an Animator whose FlipToCombat state
    flips the corner, a PlayMakerFSM, and two Animators sharing a clip; returns the root transform."""
    _, root = unity.node("Combat_Corners", None)
    corner_go, corner_tf = unity.node("BL_Corner", root, position=(-3.0, -0.07, -1.97))
    shop_go, _ = unity.node("BL_ShopPhase", corner_tf, position=(2.83, 0.0, 2.0))
    unity.renderer(shop_go, unity.mesh("Shop_mesh", 1), [material])
    combat_go, _ = unity.node("BL_CombatPhase", corner_tf, position=(2.83, 0.0, -2.0), rotation=(-1.0, 0, 0, 0))
    unity.renderer(combat_go, unity.mesh("Combat_mesh", 1), [material])
    clip = unity.add("AnimationClip", flip_clip(), "Bacon_BL_FlipToCombat")
    states = [("Bacon_BL_Shop_Entry", None, True, [(1, [("COMBAT", 1)])]),
              ("Bacon_BL_FlipToCombat", 0, False, [])]
    controller = unity.add("AnimatorController", controller_tree("BL_Corner", states, [("COMBAT", 9)], [clip]),
                           "BL_Corner")
    unity.component(corner_go, "Animator", {"m_Controller": pptr(controller), "m_Enabled": 1})
    unity.component(corner_go, "MonoBehaviour", {"fsm": {"name": "Corner", "startState": "Idle", "states": [
        {"name": "Idle", "transitions": [], "actionData": EMPTY_ACTIONS},
        {"name": "COMBAT", "transitions": [], "actionData": activate(combat_go)}]}, "m_Enabled": 1},
        script="PlayMakerFSM")
    pulses(unity, root, material)
    return root


def board_part(unity: FakeUnity, name: str, children: list[str], material: int, offset=0.0) -> int:
    """A board prefab whose children each carry a one-quad mesh; returns the root transform."""
    _, root = unity.node(name, None, position=(offset, 0.0, 0.0))
    for child in children:
        go, _ = unity.node(child, root, position=(1.0, 0.0, 0.0))
        unity.renderer(go, unity.mesh(f"{child}_mesh", 1), [material])
    return root


def fake_client(unity: FakeUnity) -> tuple[list, str]:
    """Every prefab a minimal `scene.toml` names, in one fake bundle: (object index rows, scene.toml text).

    The combat board is two parts, the second (`Bacon_Wrapper`) shipping its `TableTop` inactive with a disabled
    renderer, as BaconBoard does; the spell's SpellState names a clip on the actor."""
    from hp_assets.census import Row

    rows = []
    shader = unity.add("Shader", {}, "Hero/Diffuse/Diffuse")
    rows.append(Row("fake_bundle.unity3d", "Shader", "Hero/Diffuse/Diffuse", shader, 0, 0, ""))
    plain = unity.material("Plain", shader, {"_MainTex": unity.texture("Plain_tex")})

    def prefab(name: str, root: int) -> None:
        rows.append(Row("fake_bundle.unity3d", "Prefab", name, root, 0, 0, ""))

    prefab("Tavern_Board", board_part(unity, "Tavern_Board", ["Surface", "Frame"], plain))
    prefab("Combat_Board", board_part(unity, "Combat_Board", ["Surface"], plain))
    prefab("Combat_Corners", corner(unity, plain))
    prefab("PlayerLeaderboardTeamSolo", board_part(unity, "PlayerLeaderboardTeamSolo", ["History_Tile"], plain))
    wrapper_go, wrapper = unity.node("Bacon_Wrapper", None)
    top_go, _ = unity.node("TableTop", wrapper, active=False)
    unity.renderer(top_go, unity.mesh("TableTop_mesh", 1), [plain], enabled=False)
    planks_go, _ = unity.node("WoodPanels", wrapper)
    unity.renderer(planks_go, unity.mesh("WoodPanels_mesh", 1), [plain])
    light_go, _ = unity.node("Directional light Main", wrapper)
    unity.component(light_go, "Light", {"m_Type": 1, "m_Color": {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0},
                                        "m_Intensity": 1.0, "m_Range": 10.0, "m_SpotAngle": 30.0,
                                        "m_Shadows": {"m_Type": 2, "m_Strength": 0.5}, "m_Enabled": 1})
    unity.component(wrapper_go, "MonoBehaviour", {"m_AmbientColor": {"r": 0.8, "g": 0.7, "b": 0.6, "a": 1.0},
                                                  "m_DirectionalLightIntensity": 0.3, "m_Enabled": 1},
                    script="BaconBoard")
    prefab("Bacon_Wrapper", wrapper)

    _, board = unity.node("BoardStandardGame", None)
    _, zones = unity.node("ZoneMgr", board, position=(-8.0, -0.3476, -4.5))
    for zone in ("Zone_Friendly_Play", "Zone_Opposing_Play", "Zone_Friendly_Hero", "Zone_Opposing_Hero"):
        go, _ = unity.node(zone, zones, scale=(0.92, 0.92, 0.92))
        unity.component(go, "MonoBehaviour", {"m_MaxSlots": 7, "m_Enabled": 1}, script="ZonePlay")
        unity.component(go, "BoxCollider", {"m_Center": vec(), "m_Size": vec(12.0, 1.0, 2.0), "m_Enabled": 1})
    _, bones = unity.node("Bones", board)
    unity.node("EndTurnButton", bones, position=(-1.05, 0.24, -4.36))
    prefab("BoardStandardGame", board)

    cameras_go, cameras = unity.node("BoardCameras", None)
    camera_go, _ = unity.node("Main Camera", cameras, position=(-7.8, 19.6, -6.0), rotation=(0.68708, 0, 0, 0.72658))
    unity.component(camera_go, "Camera", {"field of view": 34.87045, "near clip plane": 1.0, "far clip plane": 30.0,
                                          "m_GateFitMode": 2, "m_Enabled": 1})
    unity.component(cameras_go, "MonoBehaviour", {"m_FieldOfViewDefault": 34.87045, "m_FieldOfViewZoomed": 25.0,
                                                  "m_Enabled": 1}, script="BoardCameras")
    prefab("BoardCameras", cameras)

    actor, _ = minion(unity)
    actor_go = unity.trees[actor]["m_GameObject"]["m_PathID"]
    neutral = unity.texture("Card_Frame_Neutral", size=(8, 8))
    rows.append(Row("fake_bundle.unity3d", "Texture2D", "Card_Frame_Neutral", neutral, 8, 8, ""))
    ready = unity.add("AnimationClip", clip_tree("AllyInPlay_ReadyAttack"), "AllyInPlay_ReadyAttack")
    take = unity.add("AnimationClip", clip_tree("Take 001", (0.0, 0.5)), "Take 001")
    unity.component(actor_go, "Animation", {"m_Animations": [pptr(ready), pptr(take)], "m_Animation": pptr(0),
                                            "m_PlayAutomatically": 0, "m_WrapMode": 0})
    prefab("Card_Play_Ally", actor)

    spell_go, spell = unity.node("Card_Play_Ally_Taunt", None, scale=(1.0, 1.0, 1.0))
    shield_go, _ = unity.node("Taunt_Shield_mesh", spell, scale=(0.1, 0.1, 0.1))
    unity.renderer(shield_go, unity.mesh("Taunt_Shield_mesh", 1), [plain], enabled=False)
    other_take = unity.add("AnimationClip", clip_tree("Take 001", (0.0, 1.0)), "Take 001")
    unity.component(shield_go, "Animation", {"m_Animations": [pptr(other_take)], "m_Animation": pptr(other_take),
                                             "m_PlayAutomatically": 0, "m_WrapMode": 0})
    unity.component(spell_go, "MonoBehaviour", {"m_StateType": 1, "m_ExternalAnimatedObjects": [
        {"m_Target": 1, "m_AnimClip": pptr(ready)}], "m_Enabled": 1}, script="SpellState")
    prefab("Card_Play_Ally_Taunt", spell)

    socket = "GameStart_HeroSocketIn_player"
    unity.add("AnimationClip", clip_tree(socket, (0.0, 1.533)), socket)
    spec = """
[layout]
board = { prefab = "BoardStandardGame" }
cameras = { prefab = "BoardCameras" }
camera_node = "Main Camera"
light = { prefab = "Bacon_Wrapper" }
zones = "ZoneMgr"
bones = ["EndTurnButton"]
attack = []

[boards.tavern]
parts = [{ prefab = "Tavern_Board" }]

[boards.combat]
parts = [
  { prefab = "Combat_Board" },
  { prefab = "Bacon_Wrapper", only = ["TableTop"], include_inactive = ["TableTop"] },
  { prefab = "Combat_Corners" },
]

[actors.minion]
prefab = "Card_Play_Ally"
hidden = ["Highlight"]
retexture = [{ texture = "Card_Frame_Neutral", replaces = "GenFX_Card_InPlay_AllyFrame", from = "test" }]

[actors."leaderboard.tile"]
prefab = "PlayerLeaderboardTeamSolo"

[spells.taunt]
prefab = "Card_Play_Ally_Taunt"
tag = "TAUNT"

[clips]
bundles = ["fake_bundle.unity3d"]
names = ["GameStart_HeroSocketIn_player"]
"""
    return rows, spec
