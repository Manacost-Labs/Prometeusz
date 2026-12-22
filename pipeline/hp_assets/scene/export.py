"""Prefabs of the scene in Unity space, and the pool of meshes, materials and textures they share.

Prototype: `research-3d/scripts/scene_export.py` (R3D). Reused from P2: `model.read_mesh`, `model.material_properties`
(material JSON), `model.trs_matrix`, `model.safe_name`, `manifest.write_if_changed`, `manifest.sha256_hex`.

Coordinates stay as Unity stores them (left-handed, Y up, UV origin at the bottom left); the player mirrors Z at the
scene root, as `research-3d/render/view.js` does. A mesh is one `scene/mesh/<id>.bin`: float32 arrays (positions,
normals, uv0, uv1, colours) then one uint32 index array per submesh, offsets in the mesh entry.
"""

from __future__ import annotations

import fnmatch
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from UnityPy.helpers.MeshHelper import MeshHandler

from hp_assets.manifest import lossless_webp, lossy_webp, sha256_hex, write_if_changed
from hp_assets.model import MeshData, material_properties, read_mesh, safe_name, trs_matrix
from hp_assets.scene.clips import clip_json, number
from hp_assets.scene.mecanim import mecanim_clip_json

ROUND = 6
# Material slots whose texture is a picture (lossy WebP, `Pool.encode`); any other slot is data a shader reads as
# numbers (masks, ramps, flow, noise, specular, `_FxTex`, `_AddTex`) and stays lossless. 37.2: the colour slots hold
# 18.0 of the 18.7 MB of the scene's lossless textures (R6 finding 7).
COLOR_SLOTS = ("_MainTex", "_MainTex2", "_SecondTex", "_BaseMap", "_BotTex", "_TopTex", "_ReflTex", "_Diffuse",
               "_Layer1_Tex")
# Colour slots that a shader reads as data, by (shader, slot): their textures stay lossless like any data slot's
# (review P2h m2). The scene draws all three as pictures today (render/materials.ts has no port of them); a port of a
# shader that reads a colour slot as numbers adds its row here, and verify holds the pack to it.
DATA_IN_COLOR_SLOTS = {
    ("Custom/Selection/Highlight", "_MainTex"): "a mask the outline is cut by (EndTurnHighlightMask; the code puts "
                                                "the card's silhouette there)",
    ("Custom/BaconLeaderboardArmor", "_MainTex"): "the fill ramp of the leaderboard's armor bar "
                                                  "(Bacon_ScoreboardArmorProgressBar)",
    ("FX/CommonFX", "_SecondTex"): "the noise the effect scrolls (GenFX_Plasma2, GenFX_plasma_*)",
}


def data_slot(shader: str | None, slot: str) -> bool:
    """Whether a shader reads the slot's texture as numbers (kept lossless) rather than as a picture."""
    return slot not in COLOR_SLOTS or (shader, slot) in DATA_IN_COLOR_SLOTS


# The client's DXT1/DXT5 pictures as lossy WebP, alpha and the colour under it kept: 18.0 -> 5.2 MB (q85: 4.0).
# q90 over q85, both unseen in the pairs of P2h: the table's texture spans the screen at 4K (about x3.75), and the
# particles' are q90.
TEXTURE_QUALITY = 90


def texture_webp(image) -> bytes:
    return lossy_webp(image, TEXTURE_QUALITY)


texture_webp.quality = TEXTURE_QUALITY  # type: ignore[attr-defined]
# MonoBehaviours whose fields the scene keeps, besides every Zone* and *SpellController class; others are listed by
# class name only.
READ_BEHAVIOURS = {
    "Actor", "PremiumMaterialSwitcher", "UberText", "Spell", "ActorAttackSpell", "SpellState", "TransformOverride",
    "BoardCameras", "BaconBoard", "BaconBoardTavernSkinBehaviour", "BaconBoardSkinBehaviour", "ProjectedShadow",
    "CustomHeroFrameBehaviour", "PlayerLeaderboardManager", "SpellTable",
    # the leaderboard, hero choice and end screen actors of P2d
    "PlayerLeaderboardMainCardActor", "HeroChoiceActor", "PlayerLeaderboardSoloTeam", "PlayerLeaderboardCard",
    # Duos (fidelity 34, 36, 74): the team's tile, the portal; the mulligan's coin
    "PlayerLeaderboardDuosTeam", "DuosPortal", "CoinEffect",
    # the rope of a turn's end (fidelity 78)
    "TurnTimer",
    "SpriteSheetImage", "ManaCrystal", "Notification", "BaconTwoScoop", "Banner", "GemObject",
    # the states of the hero choice's Confirm (P2f, QA P2d Q6)
    "VisualController", "MulliganButton",
    # the Discover's Hide button and the end turn button (P2f)
    "NormalButton", "EndTurnButton", "ActorState",
    # particle nodes (K3a): speed set at run time, render queue, systems played by clip events
    "ParticlePlaybackSpeed", "SetRenderQue", "PlayNewParticles",
    # the spells the tavern actions' CardDefs name: which prefab each part spawns, and when (P2g)
    "SuperSpell", "OverrideCustomSpawnSpell",
    # the outline of each actor state (P2i): state number -> material (`MATERIAL_REFERENCES`)
    "HighlightState",
    # P2j: the silhouette an outline is cut by (its root, render and clip sizes; shaders.json `silhouette`), and a
    # part drawn into a texture first (freeze's wipe: `Root/Offscreen` seen from above, shown on `PlaySurface_*`)
    "HighlightRender", "RenderToTexture",
    # P2k: what turns a node every frame (the bought and sold coin tumbles in flight), and the Deity sigil's progress
    # spell (whether its text reads QUEST_PROGRESS + 1 / QUEST_PROGRESS_TOTAL)
    "RotateOverTime", "BaconTriggerProgressSpell",
    # P2l, the standard game: the mana crystals' manager (crystal prefab per mode, temporary and overloaded looks),
    # the mana counters, the deck display, the weapon sockets, the card back, the board's own component, the quest's
    # progress, the secret banner and the hero's damage splat
    "ManaCrystalMgr", "ManaCounter", "CardBackDeckDisplay", "WeaponSocketMgr", "CardBack", "Board",
    "QuestController", "Secret", "DamageSplatSpell", "TurnStartIndicator", "CardColorSwitcher",
    # the Death Knight's rune banner on the hand card: its slot sets (one, two, three runes), each slot's runes and
    # each rune's material per rune type (`m_runeAssetTable`, `MATERIAL_REFERENCES`)
    "CardRuneBanner", "RuneSlotVisual", "Rune",
    # what shakes the camera (its amount and curve; a clip event or an FSM's InvokeMethod calls StartShake) and the
    # minions (a clip event calls ShakeAllMinions...), and a card burning (the clip on its quad)
    "CameraShaker", "MinionShake", "CardBurn",
    # the column of played cards: its colliders give its length, its textures the tiles without a card
    "HistoryManager",
}
# Behaviours whose material references go into the pool (`{"material": id}`) instead of a label: the scene draws them.
# HighlightState: the outline material of each actor state; the attacker in Battlegrounds combat wears state 47,
# HighlightAutoAttackingInPlay (the red outline of video 842-880 s, P2i). P2l: the card back's material (the deck, the
# hidden cards) and the temporary mana crystal's.
MATERIAL_REFERENCES = {"HighlightState", "CardBack", "ManaCrystalMgr", "Rune"}
# P2l: behaviours whose texture references go into the pool (`{"texture": id}`): the card back's texture, the
# overloaded crystal's red texture; what a history tile shows instead of a card (a secret by class, fatigue, ...)
TEXTURE_REFERENCES = {"CardBack", "ManaCrystalMgr", "HistoryManager"}
FIELD_DEPTH = 4
FIELD_DEPTHS = {"VisualController": 8}  # behaviours whose nesting is the point (states -> actions -> targets)
FIELD_ITEMS = 64
LONG_LISTS = {"SpellTable": 1000}  # behaviours whose lists are the point (the spell table has ~170 rows)


def json_float(value: float) -> float | str:
    """A material value as JSON holds it: as read, or "Infinity"/"-Infinity"/"NaN" (some particle materials store an
    infinite float, 37.2)."""
    return value if math.isfinite(value) else number(value)


def rounded(values) -> list:
    return [round(float(v), ROUND) for v in values]


def column_major(matrix: np.ndarray) -> list[float]:
    return [round(float(v), ROUND) + 0.0 for v in matrix.T.reshape(-1)]


def vector(value: dict, axes: str = "xyz") -> list[float]:
    return rounded(value[a] for a in axes)


class MissingObject(LookupError):
    """A prefab, node, clip or behaviour `scene.toml` names is not in the client (a patch renamed it): exit 1."""


CHANNELS = (("pos", 3), ("nrm", 3), ("uv0", 2), ("uv1", 2), ("col", 4))


@dataclass
class MeshArrays:
    """A mesh as the scene stores it: float32 channels (`CHANNELS`) and one uint32 index array per submesh."""

    name: str
    count: int
    channels: dict[str, np.ndarray]
    submeshes: list[np.ndarray]


def mesh_arrays(data: MeshData) -> MeshArrays:
    """The scene's form of P2's `model.read_mesh` result (Unity space; base vertices already added)."""
    channels = {"pos": data.positions, "nrm": data.normals, "col": data.colors}
    numbers = data.uv_channels or range(len(data.uvs))  # a mesh with only UV1 keeps it as uv1, not uv0
    channels.update({f"uv{number}": uv for number, uv in zip(numbers, data.uvs, strict=True) if number < 2})
    return MeshArrays(
        name=data.name,
        count=len(data.positions),
        channels={label: array for label, array in channels.items() if array is not None},
        submeshes=[np.asarray(triangles, dtype=np.uint32).reshape(-1) for triangles in data.triangles],
    )


def unity_mesh(obj) -> MeshArrays:
    return mesh_arrays(read_mesh(obj.read()))


def unity_skin(obj) -> dict | None:
    """What bends a skinned mesh: the bind pose of each bone (column-major) and four bones and weights per vertex. A
    mesh of one bone per vertex keeps no weights: 1. None for a mesh without bones."""
    mesh = obj.read()
    handler = MeshHandler(mesh)
    handler.process()
    if not handler.m_BoneIndices or not mesh.m_BindPose:
        return None

    def four(rows) -> np.ndarray:
        array = np.asarray(rows, dtype=float).reshape(handler.m_VertexCount, -1)
        return np.pad(array, ((0, 0), (0, 4 - array.shape[1])))

    joints = four(handler.m_BoneIndices)
    weights = four(handler.m_BoneWeights if handler.m_BoneWeights else np.ones((handler.m_VertexCount, 1)))
    bind = [np.array([[getattr(m, f"e{r}{c}") for c in range(4)] for r in range(4)]) for m in mesh.m_BindPose]
    return {"bind": [column_major(m) for m in bind], "joints": joints.astype(int).reshape(-1).tolist(),
            "weights": [round(float(w), 4) for w in weights.reshape(-1)]}


class Pool:
    """Meshes, materials and textures of every board and actor, each client object written once per build. `encode`
    writes a picture (a colour slot, a texture the code swaps in, a tile portrait), `lossless` the data slots; an
    encoder with a `quality` is lossy and its textures say so."""

    def __init__(self, unity, shader_name: Callable[[object], str | None], root: Path,
                 encode: Callable[[object], bytes], write=write_if_changed,
                 read_mesh: Callable[[object], MeshArrays] = unity_mesh,
                 lossless: Callable[[object], bytes] = lossless_webp,
                 read_skin: Callable[[object], dict | None] = unity_skin) -> None:
        self.unity, self.shader_name, self.root = unity, shader_name, root
        self.encode, self.write, self.read_mesh, self.lossless = encode, write, read_mesh, lossless
        self.read_skin = read_skin
        self.meshes: dict[tuple, dict] = {}
        self.materials: dict[tuple, dict] = {}
        self.textures: dict[tuple, dict] = {}
        self.clips: dict[tuple, dict] = {}
        self.sprites: dict[tuple, dict] = {}
        self._contexts: dict[tuple, tuple[dict, dict]] = {}  # Mecanim clip -> the hashes it was decoded with
        self._ids: dict[str, dict[str, tuple]] = {"mesh": {}, "material": {}, "texture": {}, "clip": {}, "sprite": {}}

    def unique(self, kind: str, name: str, path_id: int, key: tuple) -> str:
        taken = self._ids[kind]
        base = candidate = safe_name(name, path_id)
        suffix = 1
        while candidate in taken and taken[candidate] != key:
            candidate = f"{base}.{suffix}"
            suffix += 1
        taken[candidate] = key
        return candidate

    def file_entry(self, file: str, data: bytes) -> dict:
        self.write(self.root / file, data)
        return {"file": file, "sha256": sha256_hex(data)}

    def texture(self, obj, encode: Callable[[object], bytes] | None = None) -> dict:
        """A texture written once; `encode` replaces the pool's encoder for its first write (lossy particle
        textures, `particles.particle_webp`; `lossless` for a data slot), and the entry says which `quality` a lossy
        file has. A lossy texture asked for again without loss (a material reads it as data) is written again
        without loss: whichever material comes first, a texture any material reads as data stays exact."""
        key = (obj.assets_file.name, obj.path_id)
        encoder = encode or self.encode
        quality = getattr(encoder, "quality", None)
        known = self.textures.get(key)
        if known is not None and "quality" in known and "file" in known and quality is None:
            del known["quality"]
            known.update(self.file_entry(known["file"], encoder(obj.read().image)))
        if key not in self.textures:
            data = obj.read()
            texture_id = self.unique("texture", data.m_Name, obj.path_id, key)
            settings = data.m_TextureSettings
            entry = {
                "id": texture_id,
                "name": data.m_Name,
                "w": data.m_Width,
                "h": data.m_Height,
                "fmt": getattr(data.m_TextureFormat, "name", str(data.m_TextureFormat)),
                "wrap": [settings.m_WrapU, settings.m_WrapV],
                "filter": settings.m_FilterMode,
                "aniso": settings.m_Aniso,
                "mipBias": round(settings.m_MipBias, ROUND),
                "mips": getattr(data, "m_MipCount", 1),
                "source": self.unity.label(obj),
            }
            try:
                image = data.image
            except Exception as error:  # an undecodable format: kept with its error, verify fails on it
                entry["error"] = f"{type(error).__name__}: {error}"
            else:
                entry.update(self.file_entry(f"scene/tex/{texture_id}.webp", encoder(image)))
                if quality:
                    entry["quality"] = quality
            self.textures[key] = entry
        return self.textures[key]

    def sprite(self, obj) -> str:
        """A Sprite (the teammate's pings) as a rectangle of its texture: `rect` is the quad round the node's origin in
        its own units (x0, y0, x1, y1: the pivot is at 0, 0), `uv` the part of the texture it shows, from the bottom
        left as Unity counts."""
        key = (obj.assets_file.name, obj.path_id)
        if key not in self.sprites:
            tree = self.unity.tree(obj)
            data, whole, pivot = tree["m_RD"], tree["m_Rect"], tree["m_Pivot"]
            texture = self.texture(self.unity.deref(obj, data["texture"]))
            part, offset, scale = data["textureRect"], data["textureRectOffset"], tree["m_PixelsToUnits"]
            left = (offset["x"] - pivot["x"] * whole["width"]) / scale
            bottom = (offset["y"] - pivot["y"] * whole["height"]) / scale
            self.sprites[key] = {
                "id": self.unique("sprite", tree["m_Name"], obj.path_id, key),
                "tex": texture["id"],
                "rect": rounded([left, bottom, left + part["width"] / scale, bottom + part["height"] / scale]),
                "uv": rounded([part["x"] / texture["w"], part["y"] / texture["h"],
                               (part["x"] + part["width"]) / texture["w"],
                               (part["y"] + part["height"]) / texture["h"]]),
                "source": self.unity.label(obj),
            }
        return self.sprites[key]["id"]

    def material(self, obj, encode: Callable[[object], bytes] | None = None, encoded: tuple[str, ...] = ()) -> str:
        """A material written once; `encode` writes the textures of the `encoded` slots (the particles' main texture
        as lossy WebP), the other slots as the pool does: a picture slot with its encoder, a data slot (`data_slot`)
        without loss."""
        key = (obj.assets_file.name, obj.path_id)
        if key not in self.materials:
            tree = self.unity.tree(obj)
            props = material_properties(tree)
            shader = self.unity.deref(obj, tree["m_Shader"])
            shader_name = self.shader_name(shader) if shader is not None else None
            slots, empty, missing = {}, [], []
            for slot, env in tree["m_SavedProperties"].get("m_TexEnvs", []):
                target = self.unity.deref(obj, env["m_Texture"])
                if target is None:
                    (missing if env["m_Texture"].get("m_PathID") else empty).append(slot)
                    continue
                chosen = self.lossless if data_slot(shader_name, slot) else encode if slot in encoded else None
                texture = self.texture(target, chosen)
                if "file" not in texture:
                    missing.append(slot)
                    continue
                slots[slot] = {"tex": texture["id"], **{k: props["textures"][slot][k] for k in ("scale", "offset")}}
            entry = {
                "id": self.unique("material", tree["m_Name"], obj.path_id, key),
                "name": tree["m_Name"],
                "shader": shader_name,
                "queue": props["renderQueue"],
                "keywords": props["keywords"],
                "tex": slots,
                "floats": {name: json_float(value) for name, value in props["floats"].items()},
                "ints": props["ints"],
                "colors": {name: [json_float(v) for v in value] for name, value in props["colors"].items()},
                "source": self.unity.label(obj),
            }
            if empty:
                entry["emptyTex"] = sorted(empty)
            if missing:
                entry["missingTex"] = sorted(missing)
            self.materials[key] = entry
        return self.materials[key]["id"]

    def mesh(self, obj) -> str:
        key = (obj.assets_file.name, obj.path_id)
        if key not in self.meshes:
            arrays = self.read_mesh(obj)
            mesh_id = self.unique("mesh", arrays.name, obj.path_id, key)
            entry: dict = {"id": mesh_id, "name": arrays.name, "vcount": arrays.count}
            parts: list[bytes] = []
            offset = 0
            for label, width in CHANNELS:
                array = arrays.channels.get(label)
                if array is None:
                    continue
                data = np.ascontiguousarray(array, dtype="<f4").tobytes()
                entry[label] = [offset, width]
                parts.append(data)
                offset += len(data)
            entry["sub"] = []
            for indices in arrays.submeshes:
                data = np.ascontiguousarray(indices, dtype="<u4").tobytes()
                entry["sub"].append([offset, len(indices)])
                parts.append(data)
                offset += len(data)
            entry.update(self.file_entry(f"scene/mesh/{mesh_id}.bin", b"".join(parts)))
            entry["source"] = self.unity.label(obj)
            self.meshes[key] = entry
        return self.meshes[key]["id"]

    def skinned_mesh(self, obj) -> str:
        """`mesh` with its `skin` in the pool entry; the file is the same."""
        mesh_id = self.mesh(obj)
        entry = self.meshes[(obj.assets_file.name, obj.path_id)]
        if "skin" not in entry and (skin := self.read_skin(obj)):
            entry["skin"] = skin
        return mesh_id

    def clip(self, obj) -> str:
        """Id of an AnimationClip, its JSON kept for clips.json. Clips are told apart by object, not by name: FBX
        clips are all called `Take 001`."""
        key = (obj.assets_file.name, obj.path_id)
        if key not in self.clips:
            data = clip_json(self.unity.tree(obj))
            clip_id = self.unique("clip", data["name"], obj.path_id, key)
            self.clips[key] = {"id": clip_id, "source": self.unity.label(obj), **data}
        return self.clips[key]["id"]

    def mecanim_clip(self, obj, paths: dict[int, str], materials: dict[int, str]) -> str:
        """Id of a Mecanim clip decoded against an Animator's hierarchy (`paths`: path hash -> path relative to
        the Animator) and its material property names. A clip shared by several Animators is decoded again with the
        hashes of all of them, so a curve bound under any of them is named."""
        key = (obj.assets_file.name, obj.path_id)
        known_paths, known_materials = self._contexts.get(key, ({}, {}))
        merged = ({**known_paths, **paths}, {**known_materials, **materials})
        if key not in self.clips or merged != (known_paths, known_materials):
            tree = self.unity.tree(obj)
            data = mecanim_clip_json(tree, *merged) if not tree.get("m_Legacy") else clip_json(tree)
            known = self.clips.get(key)
            clip_id = known["id"] if known else self.unique("clip", data["name"], obj.path_id, key)
            self.clips[key] = {"id": clip_id, "source": self.unity.label(obj), **data}
            self._contexts[key] = merged
        return self.clips[key]["id"]

    def entry(self, kind: str, entry_id: str) -> dict | None:
        """A pool entry (`clip`, `material`, `texture`) by its id."""
        table = {"clip": self.clips, "material": self.materials, "texture": self.textures}[kind]
        return next((e for e in table.values() if e["id"] == entry_id), None)

    def clips_json(self) -> dict:
        return {entry["id"]: {k: v for k, v in entry.items() if k != "id"}
                for entry in sorted(self.clips.values(), key=lambda e: e["id"])}

    def section(self) -> dict:
        sprites = {"sprites": sorted(self.sprites.values(), key=lambda e: e["id"])} if self.sprites else {}
        return {
            **sprites,
            "meshes": sorted(self.meshes.values(), key=lambda e: e["id"]),
            "materials": sorted(self.materials.values(), key=lambda e: e["id"]),
            "textures": sorted(self.textures.values(), key=lambda e: e["id"]),
        }


def fields(unity, owner, value, paths: dict[int, str], depth: int = 0, items: int = FIELD_ITEMS,
           refer: Callable[[object], dict | None] | None = None, deepest: int = FIELD_DEPTH):
    """Plain copy of serialized fields: numbers rounded, PPtrs replaced by a node path inside the prefab, by what
    `refer` makes of the object (a clip id) or by an `<bundle>:<name>` label; long arrays and byte blobs cut."""
    if isinstance(value, dict):
        if set(value) == {"m_FileID", "m_PathID"}:
            if not value["m_PathID"]:
                return None
            if value["m_FileID"] == 0 and value["m_PathID"] in paths:
                return {"node": paths[value["m_PathID"]]}
            target = unity.deref(owner, value)
            if target is None:
                return {"ref": f"?:{value['m_PathID']}"}
            replaced = refer(target) if refer is not None else None
            return replaced or {"ref": unity.label(target)}
        if depth >= deepest:
            return "…"
        return {k: fields(unity, owner, v, paths, depth + 1, items, refer, deepest) for k, v in value.items()
                if k not in ("m_GameObject", "m_Script", "m_ObjectHideFlags", "m_CorrespondingSourceObject",
                             "m_PrefabInstance", "m_PrefabAsset")}
    if isinstance(value, list | tuple):
        kept = [fields(unity, owner, v, paths, depth + 1, items, refer, deepest) for v in value[:items]]
        if len(value) > items:
            kept.append(f"… {len(value) - items} more")
        return kept
    if isinstance(value, bytes | bytearray | memoryview):
        return f"<{len(bytes(value))} bytes>"
    if isinstance(value, float):
        return round(value, ROUND) if value == value and abs(value) != float("inf") else str(value)
    return value


@dataclass
class Part:
    """One prefab of a board or actor (`scene.toml`)."""

    prefab: str
    bundle: str = ""  # where to look when the object index does not list the prefab
    only: tuple[str, ...] = ()  # node names whose subtrees are kept (default: everything)
    exclude: tuple[str, ...] = ()  # node names dropped with their subtrees
    include_inactive: tuple[str, ...] = ()  # off in the prefab (GameObject or renderer), switched on by the code
    hidden: tuple[str, ...] = ()  # active in the prefab, hidden by the game's code until needed
    premium: bool = False  # swap materials through PremiumMaterialSwitcher (a golden actor)
    root_identity: bool = True  # an actor template: the root's own transform is replaced by the player's
    render: bool = True  # False: transforms and behaviours only (the layout prefabs), no mesh goes into the pool
    animate: bool = True  # False: its Animators are left out (a controller made for another prefab's nodes)
    why: str = ""


@dataclass
class Instance:
    """The walked prefab: transforms, render nodes, behaviours, clips and FSMs."""

    prefab: str
    source: str
    transforms: list[dict] = field(default_factory=list)
    nodes: list[dict] = field(default_factory=list)
    behaviours: list[dict] = field(default_factory=list)
    animations: list[dict] = field(default_factory=list)
    animators: list[dict] = field(default_factory=list)
    bones: list[tuple] = field(default_factory=list)  # (skinned node, Transform path ids): its `bones` once walked
    fsms: list[dict] = field(default_factory=list)  # {"path", "obj"}: decoded by the caller
    muscle_clips: list[tuple] = field(default_factory=list)  # (path, clip object) of an Animation component's
    # Mecanim clips: the caller decodes them against the finished hierarchy, as an Animator's
    controllers: list[tuple] = field(default_factory=list)  # (index into animators, controller object): the caller
    particles: list = field(default_factory=list)  # node paths; build links them to particles.json
    fx: list[dict] = field(default_factory=list)  # {path, t, shown, ps, renderer, trail}: read by `particles`
    sprites: list[dict] = field(default_factory=list)  # SpriteRenderers: flat pictures without a mesh
    lights: list[dict] = field(default_factory=list)
    cameras: list[dict] = field(default_factory=list)
    colliders: list[dict] = field(default_factory=list)
    paths: dict[int, str] = field(default_factory=dict)  # GameObject/Transform/component path id -> node path

    def json(self) -> dict:
        result = {"prefab": self.prefab, "source": self.source, "transforms": self.transforms, "nodes": self.nodes}
        for name in ("behaviours", "animations", "animators", "particles", "sprites", "lights", "cameras", "colliders"):
            if getattr(self, name):
                result[name] = getattr(self, name)
        return result


def matches(name: str, patterns: tuple[str, ...]) -> bool:
    return any(fnmatch.fnmatchcase(name, p) for p in patterns)


class PrefabWalker:
    """Walks one prefab root: Unity-space matrices, components by type, mesh nodes through the pool."""

    def __init__(self, unity, pool: Pool) -> None:
        self.unity, self.pool = unity, pool

    def components(self, objects, game_object: dict) -> list:
        found = []
        for entry in game_object.get("m_Component", []):
            pointer = entry["component"]
            if pointer.get("m_FileID") == 0 and pointer["m_PathID"] in objects:
                found.append(objects[pointer["m_PathID"]])
        return found

    def walk(self, root_transform, part: Part) -> Instance:
        objects = root_transform.assets_file.objects
        base = np.eye(4)
        instance = Instance(prefab=part.prefab, source=f"{self.unity.bundle_of(root_transform)}:{part.prefab}")
        paths = instance.paths
        pending: list[tuple] = []  # (path, components): behaviours are read once every node has its path

        def visit(transform_obj, parent: int, parent_path: str, parent_matrix: np.ndarray, parent_active: bool,
                  kept: bool, hidden: bool) -> None:
            transform = self.unity.tree(transform_obj)
            go_obj = objects[transform["m_GameObject"]["m_PathID"]]
            go = self.unity.tree(go_obj)
            name = go["m_Name"]
            if matches(name, part.exclude):
                return
            path = f"{parent_path}/{name}" if parent_path else name
            kept = kept or not part.only or matches(name, part.only)
            hidden = hidden or matches(name, part.hidden)
            switched_on = matches(name, part.include_inactive)
            active = bool(go.get("m_IsActive", 1)) or switched_on
            active = active and parent_active
            local = trs_matrix(transform)
            matrix = base if (parent < 0 and part.root_identity) else parent_matrix @ local
            index = len(instance.transforms)
            paths[go_obj.path_id] = path
            paths[transform_obj.path_id] = path
            instance.transforms.append({
                "path": path,
                "parent": parent,
                "p": vector(transform["m_LocalPosition"]),
                "r": vector(transform["m_LocalRotation"], "xyzw"),
                "s": vector(transform["m_LocalScale"]),
                "active": bool(go.get("m_IsActive", 1)),
                "layer": go.get("m_Layer", 0),
            })
            components = self.components(objects, go)
            for component in components:  # a field naming a component (a MeshRenderer, an Actor) names its node
                paths.setdefault(component.path_id, path)
            if kept:
                self.collect(instance, part, components, path, index, matrix, active and not hidden, switched_on)
                pending.append((path, components))
            for child in transform["m_Children"]:
                if child.get("m_FileID") == 0 and child["m_PathID"] in objects:
                    visit(objects[child["m_PathID"]], index, path, matrix, active, kept, hidden)

        visit(root_transform, -1, "", base, True, False, False)
        index = {t["path"]: i for i, t in enumerate(instance.transforms)}
        for node, bones in instance.bones:  # a bone may come after its mesh; one outside the walked part is null
            if bones:
                node["bones"] = [index.get(paths.get(bone)) for bone in bones]
        for path, components in pending:
            self.read_behaviours(instance, components, path, paths)
        return instance

    def collect(self, instance: Instance, part: Part, components, path: str, index: int, matrix: np.ndarray,
                shown: bool, switched_on: bool = False) -> None:
        """Render node, clips, animators, particles, lights, cameras and colliders of one GameObject; `shown` is
        false when the node or a parent is inactive or hidden by the game's code; `switched_on` overrides a renderer
        the prefab ships disabled (the code enables it)."""
        by_type: dict[str, list] = {}
        for component in components:
            by_type.setdefault(component.type.name, []).append(component)
        renderer = (by_type.get("MeshRenderer") or by_type.get("SkinnedMeshRenderer") or [None])[0]
        if renderer is not None and part.render:
            tree = self.unity.tree(renderer)
            mesh_ptr = tree.get("m_Mesh") if renderer.type.name == "SkinnedMeshRenderer" else None
            if mesh_ptr is None and by_type.get("MeshFilter"):
                mesh_ptr = self.unity.tree(by_type["MeshFilter"][0]).get("m_Mesh")
            mesh_obj = self.unity.deref(renderer, mesh_ptr)
            if mesh_obj is not None:
                materials = [self.unity.deref(renderer, m) for m in tree.get("m_Materials", [])]
                premium = self.premium_materials(by_type.get("MonoBehaviour", []), len(materials))
                if part.premium:
                    materials = [p if p is not None else m for m, p in zip(materials, premium, strict=True)]
                enabled = bool(tree.get("m_Enabled", 1))
                skinned = renderer.type.name == "SkinnedMeshRenderer"
                node = {
                    "path": path,
                    "t": index,
                    "mesh": self.pool.skinned_mesh(mesh_obj) if skinned else self.pool.mesh(mesh_obj),
                    "mats": [self.pool.material(m) if m is not None else None for m in materials],
                    "m": column_major(matrix),
                    "sort": [tree.get("m_SortingLayerID", 0), tree.get("m_SortingOrder", 0)],
                    "skinned": skinned,
                    "enabled": enabled,
                    "visible": shown and (enabled or switched_on),
                }
                if not part.premium and any(p is not None for p in premium):
                    node["premium"] = [self.pool.material(p) if p is not None else None for p in premium]
                instance.nodes.append(node)
                if skinned:
                    instance.bones.append((node, [b.get("m_PathID") for b in tree.get("m_Bones", [])]))
        for sprite in by_type.get("SpriteRenderer", []) if part.render else []:
            tree = self.unity.tree(sprite)
            picture = self.unity.deref(sprite, tree.get("m_Sprite"))  # none: the code or the FSM picks it
            instance.sprites.append({
                "path": path, "t": index, "sprite": self.pool.sprite(picture) if picture is not None else None,
                "color": vector(tree["m_Color"], "rgba"), "flip": [bool(tree["m_FlipX"]), bool(tree["m_FlipY"])],
                "sort": [tree.get("m_SortingLayerID", 0), tree.get("m_SortingOrder", 0)],
                "enabled": bool(tree.get("m_Enabled", 1)),
            })
        for animation in by_type.get("Animation", []):
            tree = self.unity.tree(animation)
            clips = [self.unity.deref(animation, c) for c in tree.get("m_Animations", [])]
            default = self.unity.deref(animation, tree.get("m_Animation"))
            instance.animations.append({
                "path": path,
                "clips": [self.pool.clip(c) for c in clips if c is not None],
                "default": self.pool.clip(default) if default is not None else None,
                "playAutomatically": bool(tree.get("m_PlayAutomatically", 0)),
                "wrap": tree.get("m_WrapMode", 0),
            })
            for clip in clips:
                known = self.pool.entry("clip", self.pool.clip(clip)) if clip is not None else {}
                if "unsupported" in known or "mecanim" in known:
                    instance.muscle_clips.append((path, clip))
        for animator in by_type.get("Animator", []) if part.animate else []:
            tree = self.unity.tree(animator)
            controller = self.unity.deref(animator, tree.get("m_Controller"))
            instance.controllers.append((len(instance.animators), controller))
            instance.animators.append({"path": path, "controller": self.unity.name_of(controller) if controller
                                       is not None else None, "enabled": bool(tree.get("m_Enabled", 1))})
        if by_type.get("ParticleSystem"):
            instance.particles.append(path)
        if by_type.get("ParticleSystem") or by_type.get("TrailRenderer"):
            one = {kind: (by_type.get(kind) or [None])[0]
                   for kind in ("ParticleSystem", "ParticleSystemRenderer", "TrailRenderer")}
            instance.fx.append({"path": path, "t": index, "shown": shown, "ps": one["ParticleSystem"],
                                "renderer": one["ParticleSystemRenderer"], "trail": one["TrailRenderer"]})
        for light in by_type.get("Light", []):
            tree = self.unity.tree(light)
            instance.lights.append({
                "path": path, "type": tree.get("m_Type"), "color": vector(tree["m_Color"], "rgba"),
                "intensity": round(tree.get("m_Intensity", 1), ROUND), "range": round(tree.get("m_Range", 0), ROUND),
                "spotAngle": round(tree.get("m_SpotAngle", 0), ROUND),
                "shadows": tree.get("m_Shadows", {}).get("m_Type"),
                "shadowStrength": round(tree.get("m_Shadows", {}).get("m_Strength", 0), ROUND),
                "enabled": bool(tree.get("m_Enabled", 1)), "m": column_major(matrix),
            })
        for collider in by_type.get("BoxCollider", []):
            tree = self.unity.tree(collider)
            instance.colliders.append({"path": path, "t": index, "center": vector(tree["m_Center"]),
                                       "size": vector(tree["m_Size"]), "enabled": bool(tree.get("m_Enabled", 1))})
        for camera in by_type.get("Camera", []):
            tree = self.unity.tree(camera)
            instance.cameras.append({
                "path": path, "fov": round(tree.get("field of view", tree.get("m_FieldOfView", 60)), ROUND),
                "near": round(tree.get("near clip plane", 0.3), ROUND), "far": round(tree.get("far clip plane", 1000),
                                                                                     ROUND),
                "orthographic": bool(tree.get("orthographic", 0)), "depth": tree.get("m_Depth", 0),
                "gateFit": tree.get("m_GateFitMode"), "enabled": bool(tree.get("m_Enabled", 1)),
                "m": column_major(matrix),
            })

    def premium_materials(self, behaviours, count: int) -> list:
        """Materials a PremiumMaterialSwitcher on this node puts in place for a golden card, by material index."""
        result: list = [None] * count
        for behaviour in behaviours:
            if self.unity.script_class(behaviour) != "PremiumMaterialSwitcher":
                continue
            tree = self.unity.tree(behaviour)
            for index, pointer in enumerate(tree.get("m_PremiumMaterials", [])[:count]):
                result[index] = self.unity.deref(behaviour, pointer)
        return result

    def referenced(self, target, kind: str = "") -> dict | None:
        """A behaviour refers to an AnimationClip (a SpellState's clips on the actor), or one of `MATERIAL_REFERENCES`
        to a material: exported, named by its id."""
        if target.type.name == "AnimationClip":
            return {"clip": self.pool.clip(target)}
        if target.type.name == "Material" and kind in MATERIAL_REFERENCES:
            return {"material": self.pool.material(target)}
        if target.type.name == "Texture2D" and kind in TEXTURE_REFERENCES:
            return {"texture": self.pool.texture(target)["id"]}
        return None

    def read_behaviours(self, instance: Instance, components, path: str, paths: dict[int, str]) -> None:
        for component in components:
            if component.type.name != "MonoBehaviour":
                continue
            try:
                kind = self.unity.script_class(component)
            except Exception:
                kind = "?"
            entry: dict = {"path": path, "class": kind}
            if kind == "PlayMakerFSM":
                instance.fsms.append({"path": path, "obj": component})
            elif kind in READ_BEHAVIOURS or kind.startswith("Zone") or kind.endswith("SpellController"):
                tree = self.unity.tree(component)
                entry["enabled"] = bool(tree.get("m_Enabled", 1))
                entry["fields"] = fields(self.unity, component, tree, paths, items=LONG_LISTS.get(kind, FIELD_ITEMS),
                                         refer=lambda target, kind=kind: self.referenced(target, kind),
                                         deepest=FIELD_DEPTHS.get(kind, FIELD_DEPTH))
            instance.behaviours.append(entry)
