"""A synthetic client for the scene tests: objects with typetrees, PPtrs resolved inside one fake file."""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np
from PIL import Image

from hp_assets.manifest import lossless_webp
from hp_assets.scene.build import document
from hp_assets.scene.export import MeshArrays, Part, Pool, PrefabWalker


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
        return self.file.objects.get(pointer["m_PathID"])

    def name_of(self, obj) -> str:
        return self.names.get(obj.path_id, "")

    def label(self, obj) -> str:
        return f"{self.file.name}:{self.name_of(obj)}"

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
             active: bool = True) -> tuple[int, int]:
        """(GameObject id, Transform id); the transform is added to its parent's children."""
        game_object = self.add("GameObject", {"m_Name": name, "m_IsActive": int(active), "m_Layer": 0,
                                              "m_Component": []}, name)
        transform = self.add("Transform", {"m_GameObject": pptr(game_object), "m_LocalPosition": vec(*position),
                                           "m_LocalRotation": quat(), "m_LocalScale": vec(*scale),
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
    "code": {"source": "test"},
}


def scene_pack(tmp_path):
    """A pack with one prefab used as both boards, an actor and a spell."""
    unity = FakeUnity()
    root, _ = minion(unity)
    pool = Pool(unity, lambda shader: unity.name_of(shader), tmp_path, lossless_webp, read_mesh=unity.read_mesh)
    walker = PrefabWalker(unity, pool)
    actor = walker.walk(unity.file.objects[root], Part("Card_Play_Ally")).json()
    board = walker.walk(unity.file.objects[root], Part("Card_Play_Ally", root_identity=False)).json()
    actor["animations"] = [{"path": "Card_Play_Ally", "clips": ["AllyInPlay_ReadyAttack"]}]
    scene = {"version": 1, "boards": {"tavern": board, "combat": board}, "actors": {"minion": actor},
             "spells": {"taunt": {**actor, "fsm": ["spell:taunt|Card_Play_Ally"]}}, **pool.section()}
    clips = {"clips": {"AllyInPlay_ReadyAttack": {"name": "AllyInPlay_ReadyAttack",
                                                  "curves": [{"keys": [{"t": 0.0}]}]}}}
    fsm = {"fsms": {"spell:taunt|Card_Play_Ally": {"states": []}}}
    section = document(tmp_path, "scene", scene)
    section.update(layout=document(tmp_path, "layout", LAYOUT), clips=document(tmp_path, "clips", clips),
                   fsm=document(tmp_path, "fsm", fsm))
    return section, scene
