"""Exports the Battlegrounds 3D scene of the client into the pack (`scene/` and the manifest's `scene` section).

    python -m hp_assets.scene.build --game D:\\Hearthstone --out D:\\Hearthpulse\\hs-assets

Writes `scene/{scene,layout,clips,fsm,particles,portraits,shaders}.json`, `scene/mesh/*.bin`, `scene/tex/*.webp` and the
manifest's `scene` section of an existing pack, the way the full build (`python -m hp_assets.build`, which calls
`build_scene`) does: into `<out>/.<build>.staging/` (hard links of the live pack), verified, then swapped in. Exit 2
while the game or Battle.net runs, also when one starts during the build; exit 1 without a pack or when a
`scene.toml` name is not in the client. In both cases the live pack stays as it was. A rebuild of the same client
rewrites nothing.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
import tomllib
from dataclasses import fields as dataclass_fields
from pathlib import Path

from hp_assets import client as hs
from hp_assets.census import ObjectIndex, load_index
from hp_assets.manifest import remove_unlisted, sha256_hex, write_if_changed, write_manifest
from hp_assets.scene import layout as layout_source
from hp_assets.scene import mecanim
from hp_assets.scene.export import Instance, MissingObject, Part, Pool, PrefabWalker, texture_webp
from hp_assets.scene.fsm import EASE_TYPES, fsm_json
from hp_assets.scene.history import history_json
from hp_assets.scene.meshpack import mesh_pack
from hp_assets.scene.particles import link_instances, particles_json
from hp_assets.scene.portraits import portraits_json
from hp_assets.scene.shaders import shaders_json
from hp_assets.scene.signature import signature_json
from hp_assets.scene.unity import Unity, load_cab_index, typetree_generator
from hp_assets.scene.verify import SCENE_VERSION, clip_split
from hp_assets.sounds.reader import SoundReader

SPEC_FILE = Path(__file__).with_name("scene.toml")


class SceneError(Exception):
    """No pack to add the scene to: the command builds nothing (exit 1)."""


# Components that sit on a GameObject of a hierarchy (FSM references to them name a node); assets are not among them.
HIERARCHY_COMPONENTS = {"Transform", "RectTransform", "MonoBehaviour", "MeshRenderer", "SkinnedMeshRenderer",
                        "MeshFilter", "Animator", "Animation", "ParticleSystem", "ParticleSystemRenderer", "Light",
                        "Camera", "BoxCollider", "SphereCollider", "MeshCollider", "AudioSource", "Projector"}


def part_of(entry: dict) -> Part:
    known = {f.name for f in dataclass_fields(Part)}
    unknown = set(entry) - known - {"attach", "tag", "retexture", "frame"}
    if unknown:
        raise ValueError(f"scene.toml: unknown fields {sorted(unknown)} in {entry.get('prefab')}")
    return Part(**{k: tuple(v) if isinstance(v, list) else v for k, v in entry.items() if k in known})


# P2l: CardColorSwitcher's list of each hand card kind (scene.json `cardFrames.kinds`).
FRAME_LISTS = {"minion": "minionCardTextures", "spell": "spellCardTextures", "hero": "heroCardTextures",
               "weapon": "weaponCardTextures", "location": "locationCardTextures"}
# A frame texture's class by its name (37.2: `Card_Inhand_Minion_DK`, `GenFX_Card_Inhand_Warlock`,
# `Card_Inhand_Generic` the neutral minion, `..._DualClass` the dual-class frames); DemonHunter before Hunter.
FRAME_CLASSES = (("demonhunter", "DEMONHUNTER"), ("deathknight", "DEATHKNIGHT"), ("_dk", "DEATHKNIGHT"),
                 ("druid", "DRUID"), ("hunter", "HUNTER"), ("mage", "MAGE"), ("paladin", "PALADIN"),
                 ("priest", "PRIEST"), ("rogue", "ROGUE"), ("shaman", "SHAMAN"), ("warlock", "WARLOCK"),
                 ("warrior", "WARRIOR"), ("neutral", "NEUTRAL"), ("generic", "NEUTRAL"))
NOT_A_CLASS_FRAME = ("merc", "bacon", "anomaly", "lettuce", "trinket")
FRAME_NAME = re.compile(r"card_in_?hand_", re.IGNORECASE)


def frame_class(name: str) -> str | None:
    """The class (HearthstoneJSON's `cardClass`) a CardColorSwitcher frame texture is for, None for another mode's."""
    lower = name.lower()
    if any(word in lower for word in NOT_A_CLASS_FRAME):
        return None
    return next((hero_class for token, hero_class in FRAME_CLASSES if token in lower), None)


def find_root(unity: Unity, index: ObjectIndex, part: Part):
    """The root Transform of a prefab: from the object index by name, else from the bundle `scene.toml` names."""
    rows = index.by_name.get(("Prefab", part.prefab))
    if rows:
        return unity.get(rows[0].bundle, rows[0].path_id)
    if part.bundle:
        for obj in unity.objects(part.bundle).values():
            if obj.type.name != "Transform":
                continue
            transform = unity.tree(obj)
            if transform["m_Father"]["m_PathID"]:
                continue
            owner = unity.get(part.bundle, transform["m_GameObject"]["m_PathID"])
            if unity.name_of(owner) == part.prefab:
                return obj
    raise MissingObject(f"prefab {part.prefab} is neither in the object index nor in "
                        f"{part.bundle or 'a named bundle'} (run hp_assets.census and update scene.toml)")


def merged(instances: list[Instance]) -> Instance:
    """Several prefabs of one board as one instance; transform indices of later parts are shifted."""
    result = Instance(prefab="+".join(i.prefab for i in instances), source=instances[0].source)
    for instance in instances:
        shift = len(result.transforms)
        result.transforms += [{**t, "parent": t["parent"] + shift if t["parent"] >= 0 else -1}
                              for t in instance.transforms]
        result.nodes += [{**n, "t": n["t"] + shift, **({"bones": [b if b is None else b + shift for b in n["bones"]]}
                                                       if "bones" in n else {})} for n in instance.nodes]
        result.colliders += [{**c, "t": c["t"] + shift} for c in instance.colliders]
        for name in ("behaviours", "animations", "animators", "particles", "lights", "cameras", "fsms"):
            getattr(result, name).extend(getattr(instance, name))
    result.source = ", ".join(i.source for i in instances)
    return result


class SceneBuilder:
    """Walks the prefabs `scene.toml` names into one pool; `guard` re-checks between prefabs that the game is closed."""

    def __init__(self, unity, index: ObjectIndex, root: Path, spec: dict, log=print, guard=hs.no_guard) -> None:
        self.unity, self.index = unity, index
        self.pool = Pool(unity, self.shader_name, root, texture_webp, read_mesh=unity.read_mesh)
        self.walker = PrefabWalker(unity, self.pool)
        self.spec, self.log, self.guard = spec, log, guard
        self.fsms: dict[str, dict] = {}
        self._frames: dict | None = None  # CardColorSwitcher's textures, read once (P2l)
        self._frame_bundles: list[str] | None = None
        self.shaders: dict[str, object] = {}  # name -> the shader object the first material of that shader names

    def shader_name(self, shader) -> str | None:
        row = self.index.get("Shader", shader.path_id)
        name = row.name if row is not None else self.unity.tree(shader).get("m_ParsedForm", {}).get("m_Name")
        if name:
            self.shaders.setdefault(name, shader)
        return name

    def find_shader(self, name: str):
        """A shader by name from the object index, for the ones only the client's code uses: a shader bundle first,
        then any bundle, then `resources.assets`."""
        rows = sorted(self.index.by_name.get(("Shader", name)) or [],
                      key=lambda r: ("-shader-" not in r.bundle, r.bundle.endswith(".assets"), r.bundle))
        for row in rows:
            try:
                return self.unity.get(row.bundle, row.path_id)
            except (MissingObject, FileNotFoundError):
                continue
        return None

    def walk(self, entry: dict, board: bool = False) -> Instance:
        self.guard()
        part = part_of({"root_identity": not board, **entry})
        instance = self.walker.walk(find_root(self.unity, self.index, part), part)
        layout_source.mark_pc(instance)
        if part.render:  # the layout prefabs give places only; their Animators are not exported
            self.decode_animators(instance)
        return instance

    def material_names(self, instance: Instance) -> dict[int, str]:
        """Hashes of the property names of every material on the instance's renderers (Mecanim material curves)."""
        names = set()
        for node in instance.nodes:
            for material_id in [*node["mats"], *(node.get("premium") or [])]:
                material = self.pool.entry("material", material_id) if material_id else None
                if material is None:
                    continue
                names.update(material["floats"], material["colors"], material["ints"])
                slots = [*material["tex"], *material.get("emptyTex", []), *material.get("missingTex", [])]
                names.update(slots)
                names.update(f"{slot}_ST" for slot in slots)
        return mecanim.material_hashes(sorted(names))

    def decode_animators(self, instance: Instance) -> None:
        """Each Animator's controller: parameters, layers, states with clip ids; its clips decoded against the
        hierarchy under the Animator. Poses come later (`pose_states`), once every Animator sharing a clip is read."""
        paths = [t["path"] for t in instance.transforms]
        materials = self.material_names(instance)

        def under(root: str) -> dict[int, str]:
            prefix = root + "/"
            return {mecanim.crc(path[len(prefix):]): path[len(prefix):] for path in paths
                    if path.startswith(prefix)} | {0: ""}

        for path, clip in instance.muscle_clips:
            self.pool.mecanim_clip(clip, under(path), materials)
        for index, controller in instance.controllers:
            entry = instance.animators[index]
            if controller is None:
                continue
            if controller.type.name != "AnimatorController":
                entry["error"] = f"{controller.type.name} is not decoded"
                continue
            relative = under(entry["path"])
            tree = self.unity.tree(controller)
            clips = [self.unity.deref(controller, pointer) for pointer in tree.get("m_AnimationClips", [])]

            def clip_id(number: int, clips=clips, relative=relative) -> str | None:
                clip = clips[number] if number < len(clips) else None
                return self.pool.mecanim_clip(clip, relative, materials) if clip is not None else None

            entry.update(mecanim.controller_json(tree, clip_id))

    def pose_states(self, groups: list[dict]) -> None:
        """The pose each non-looping state's clip ends in (its start when the state plays it backwards), on nodes
        under that Animator only: a curve whose path is not in the instance does not apply there, as in Unity."""
        for group in groups:
            for instance in group.values():
                paths = {t["path"] for t in instance["transforms"]}
                for animator in instance.get("animators", []):
                    for layer in animator.get("layers", []):
                        for state in layer["states"]:
                            clip = self.pool.entry("clip", state["clip"]) if state.get("clip") else None
                            if clip is None or state["loop"] or clip.get("loop") or "error" in clip:
                                continue
                            end = 0.0 if state["speed"] < 0 else clip["length"]
                            pose = mecanim.clip_pose(clip, end, animator["path"])
                            state["pose"] = {path: value for path, value in pose.items() if path in paths}

    def retexture(self, entry: dict, instance: Instance) -> list[dict]:
        """Textures the game's code puts in place of a prefab texture (CardColorSwitcher: the frame of a card by its
        class): `{tex, replaces, from}` with pool ids; the replaced texture must be on one of the actor's materials.
        The new texture takes the coding of the one it replaces: lossless in place of data (review P2h m2)."""
        used = {texture["tex"] for node in instance.nodes for material_id in node["mats"] if material_id
                for texture in self.pool.entry("material", material_id)["tex"].values()}
        result = []
        for swap in entry.get("retexture", []):
            row = self.index.by_name.get(("Texture2D", swap["texture"]))
            if not row:
                raise MissingObject(f"texture {swap['texture']} of {entry['prefab']} is not in the object index")
            replaced = sorted(t for t in used if self.pool.entry("texture", t)["name"] == swap["replaces"])
            if not replaced:
                raise MissingObject(f"{entry['prefab']} has no material with the texture {swap['replaces']}")
            if len(replaced) > 1:
                raise MissingObject(f"{entry['prefab']}: textures {replaced} are all named {swap['replaces']}; "
                                    "retexture names one")
            lossy = "quality" in self.pool.entry("texture", replaced[0])
            texture = self.pool.texture(self.unity.get(row[0].bundle, row[0].path_id),
                                        None if lossy else self.pool.lossless)
            result.append({"tex": texture["id"], "replaces": replaced[0], "from": swap.get("from", "")})
        return result

    def root_of(self, obj) -> tuple[str, int] | None:
        """(file, path id) of the root Transform of the hierarchy a GameObject or a component lies in; None for an
        asset (a sound, a material, a mesh), which has no place in a hierarchy."""
        kind = obj.type.name
        if kind == "GameObject":
            components = self.unity.tree(obj).get("m_Component") or []
            transform = self.unity.deref(obj, components[0].get("component")) if components else None
        elif kind in HIERARCHY_COMPONENTS:
            owner = self.unity.deref(obj, self.unity.tree(obj).get("m_GameObject"))
            return self.root_of(owner) if owner is not None and owner.type.name == "GameObject" else None
        else:
            return None
        seen = set()
        while transform is not None and transform.path_id not in seen:
            seen.add(transform.path_id)
            father = self.unity.tree(transform).get("m_Father")
            parent = self.unity.deref(transform, father) if father and father.get("m_PathID") else None
            if parent is None:
                return transform.assets_file.name, transform.path_id
            transform = parent
        return None

    def add_fsms(self, owner: str, instance: Instance) -> list[str]:
        keys = []
        for item in instance.fsms:
            obj = item["obj"]
            own_root = self.root_of(obj)

            def ref(pointer, obj=obj, own_root=own_root):
                if pointer and pointer.get("m_FileID") == 0 and pointer.get("m_PathID") in instance.paths:
                    return {"node": instance.paths[pointer["m_PathID"]]}
                target = self.unity.deref(obj, pointer)
                if target is None:
                    return None
                if target.type.name == "AnimationClip":
                    return {"clip": self.pool.clip(target)}
                if own_root is not None and self.root_of(target) == own_root:
                    # A node of the owner's own prefab the walk did not keep: a label would name it by name only
                    # (review P2d m7); verify fails on the error.
                    return {"error": f"{self.unity.label(target)} is a node of the owner's prefab outside its paths"}
                return self.unity.label(target)

            key = f"{owner}|{item['path']}"
            self.fsms[key] = {"owner": owner, "path": item["path"], **fsm_json(self.unity.tree(obj), ref)}
            keys.append(key)
        return keys

    def boards(self) -> dict:
        result = {}
        for name, entry in self.spec["boards"].items():
            parts = [self.walk(part, board=True) for part in entry["parts"]]
            # FSM references resolve through each part's own path ids; the merged board keeps the paths, not the ids
            fsms = [key for part in parts for key in self.add_fsms(f"board:{name}", part)]
            instance = merged(parts)
            result[name] = {**instance.json(), "fsm": fsms, "why": entry.get("why", "")}
            self.log(f"  board {name}: {len(instance.nodes)} nodes, {len(instance.animators)} animators")
        return result

    def actors(self) -> dict:
        result = {}
        for name, entry in self.spec["actors"].items():
            instance = self.walk(entry)
            data = instance.json()
            if "attach" in entry:
                data["attach"] = entry["attach"]
            if "retexture" in entry:
                data["retexture"] = self.retexture(entry, instance)
            if "frame" in entry:
                data["cardFrame"] = self.card_frame(entry, instance)
            data["fsm"] = self.add_fsms(f"actor:{name}", instance)
            data["why"] = entry.get("why", "")
            result[name] = data
            self.log(f"  actor {name}: {len(instance.nodes)} nodes")
        return result

    def spells(self) -> dict:
        result = {}
        for name, entry in self.spec["spells"].items():
            # attached to the actor root keeping the prefab's own root transform (Actor.LoadSpell, code)
            instance = self.walk({"root_identity": False, **entry})
            data = instance.json()
            data["tag"] = entry.get("tag")
            data["fsm"] = self.add_fsms(f"spell:{name}", instance)
            data["why"] = entry.get("why", "")
            result[name] = data
            self.log(f"  spell {name}: {len(instance.nodes)} nodes, {len(data['fsm'])} FSMs")
        return result

    def spell_table(self) -> list[dict]:
        """Card_Play_Ally_SpellTable: spell type -> spell prefab for every keyword the client knows."""
        entry = self.spec.get("spell_table")
        return self.table_rows(entry) if entry else []

    def table_rows(self, entry: dict) -> list[dict]:
        instance = self.walk({**entry, "render": False})
        table = next((b for b in instance.behaviours if b["class"] == "SpellTable"), None)
        if table is None:
            raise MissingObject(f"{entry['prefab']}: no SpellTable behaviour")
        # "Card_Play_Ally_Taunt.prefab:<guid>" -> the prefab's root name; the SpellType enum names are code
        return [{"type": row["m_Type"], "prefab": row["m_SpellPrefabName"].split(":", 1)[0].removesuffix(".prefab")}
                for row in table["fields"].get("m_Table", []) if row.get("m_SpellPrefabName")]

    def spell_tables(self) -> dict[str, list[dict]]:
        """P2l: the spell tables `[spell_tables]` names (the standard game's hand cards, hero, weapon, location,
        secret, deck): key -> rows {type, prefab}."""
        return {key: self.table_rows(entry) for key, entry in self.spec.get("spell_tables", {}).items()}

    def frame_textures(self) -> dict:
        """P2l: CardColorSwitcher's lists (`[card_frames]`): kind -> {"classes": {CLASS: texture id},
        "dualClass": {CLASS: texture id}}, the frame textures the code puts on a hand card by its type and class.
        A list holds the single classes first (neutral, then the classes in its own order), then their dual-class
        frames; each texture's class is read from its name, not from its place."""
        entry = self.spec.get("card_frames")
        if not entry:
            return {}
        if self._frames is None:
            instance = self.walk({**entry, "render": False})
            switcher = next((b for b in instance.behaviours if b["class"] == "CardColorSwitcher"), None)
            if switcher is None or not switcher.get("fields"):
                raise MissingObject(f"{entry['prefab']}: no CardColorSwitcher fields")
            kinds = {}
            for kind, field in FRAME_LISTS.items():
                classes: dict[str, str] = {}
                dual: dict[str, str] = {}
                for reference in switcher["fields"].get(field, []):
                    if not isinstance(reference, str) or not reference:
                        continue
                    name = reference.split(":", 1)[0].rsplit(".", 1)[0]
                    hero_class = frame_class(name)
                    if hero_class is None:  # Mercenaries' and Battlegrounds' entries of the same lists
                        continue
                    target = dual if "dualclass" in name.lower() else classes
                    target.setdefault(hero_class, self.pool.texture(self.frame_texture(reference))["id"])
                kinds[kind] = {"classes": classes, "dualClass": dual}
            self._frames = {"source": instance.source, "field": dict(FRAME_LISTS), "kinds": kinds}
        return self._frames

    def frame_texture(self, reference: str):
        """The Texture2D a CardColorSwitcher reference (`<name>.<ext>:<guid>`) names: by its bundle container's GUID,
        as the art step finds portraits; the object's name can differ from the reference's (37.2:
        `Card_Inhand_Minion_DK.tif` is `Card_Inhand_Minion_DeathKnight`, `GenFX_Card_Inhand_Warlock.tif` is
        `Card_Inhand_Minion_Warlock`). The texture of that name is tried first, then every indexed bundle holding a
        hand card frame (`Card_In[Hh]and_*`)."""
        name = reference.split(":", 1)[0].rsplit(".", 1)[0]
        guid = reference.split(":", 1)[1] if ":" in reference else ""
        for row in self.index.by_name.get(("Texture2D", name), []):
            obj = self.unity.get(row.bundle, row.path_id)
            if not guid or self.unity.guid_of(obj) == guid:
                return obj
        if self._frame_bundles is None:
            self._frame_bundles = sorted({row.bundle for (kind, texture), rows in self.index.by_name.items()
                                          if kind == "Texture2D" and FRAME_NAME.search(texture) for row in rows})
        for bundle in self._frame_bundles:
            for obj in self.unity.objects(bundle).values():
                if obj.type.name == "Texture2D" and guid and self.unity.guid_of(obj) == guid:
                    return obj
        raise MissingObject(f"texture {reference} (CardColorSwitcher) is in no indexed bundle")

    def card_frame(self, entry: dict, instance: Instance) -> dict:
        """P2l: `{kind, replaces}` of a hand card actor whose frame the code sets by class: `replaces` is the pool
        texture of the prefab's own frame (one class's texture of that kind's list), which the player swaps in every
        material of the actor for the card's class texture (`cardFrames.kinds[kind]`)."""
        kind = entry["frame"]
        frames = self.frame_textures()
        if kind not in frames.get("kinds", {}):
            raise MissingObject(f"{entry['prefab']}: frame {kind!r} is not a CardColorSwitcher list "
                                f"({list(FRAME_LISTS)})")
        names = {self.pool.entry("texture", t)["name"] for group in frames["kinds"][kind].values()
                 for t in group.values()}
        used = {texture["tex"] for node in instance.nodes for material_id in node["mats"] if material_id
                for texture in self.pool.entry("material", material_id)["tex"].values()}
        replaced = sorted(t for t in used if self.pool.entry("texture", t)["name"] in names)
        if len(replaced) != 1:
            raise MissingObject(f"{entry['prefab']}: {len(replaced)} textures of its materials are {kind} frames "
                                f"({replaced}); the frame swap needs one")
        return {"kind": kind, "replaces": replaced[0]}

    def rarity_gems(self) -> dict[str, str]:
        """P2l: rarity -> pool material of the rarity gem (`[rarity_gems]`, by material name)."""
        return self.materials(self.spec.get("rarity_gems", {}).get("materials", {}), "rarity gem")

    def named_materials(self) -> dict[str, str]:
        """Key -> pool material of `[materials]`: those the code or an FSM puts on a part, which no part wears."""
        return self.materials(self.spec.get("materials", {}), "materials")

    def named_sprites(self) -> dict[str, str]:
        """Key -> pool sprite of `[sprites]`: the pictures the code puts on a SpriteRenderer."""
        result = {}
        for key, name in self.spec.get("sprites", {}).items():
            rows = self.index.by_name.get(("Sprite", name))
            if not rows:
                raise MissingObject(f"sprite {name} (sprites {key}) is not in the object index")
            result[key] = self.pool.sprite(self.unity.get(rows[0].bundle, rows[0].path_id))
        return result

    def materials(self, names: dict[str, str], what: str) -> dict[str, str]:
        result = {}
        for key, name in names.items():
            rows = self.index.by_name.get(("Material", name))
            if not rows:
                raise MissingObject(f"material {name} ({what} {key}) is not in the object index")
            result[key] = self.pool.material(self.unity.get(rows[0].bundle, rows[0].path_id))
        return result

    def card_back(self) -> dict:
        """P2l: the default card back (`[card_back]`): CardBack's material and textures as pool ids."""
        entry = self.spec.get("card_back")
        if not entry:
            return {}
        instance = self.walk({**entry, "render": False})
        back = next((b for b in instance.behaviours if b["class"] == "CardBack"), None)
        if back is None or not back.get("fields"):
            raise MissingObject(f"{entry['prefab']}: no CardBack fields")
        return {"prefab": entry["prefab"], "source": instance.source, "why": entry.get("why", ""),
                "fields": back["fields"]}

    def named_clips(self) -> dict[str, str]:
        """Clips `scene.toml` names that the player needs whether or not an exported component lists them (hero
        attack of both sides, socket-in, summon glow): name -> clip id, the first of that name in the bundles."""
        wanted = list(self.spec.get("clips", {}).get("names", []))
        bundles = self.spec.get("clips", {}).get("bundles", [])
        found: dict[str, str] = {}
        for bundle in bundles:
            self.guard()
            for obj in self.unity.objects(bundle).values():
                name = self.unity.name_of(obj) if obj.type.name == "AnimationClip" else ""
                if name in wanted and name not in found:
                    found[name] = self.pool.clip(obj)
        if missing := [name for name in wanted if name not in found]:
            raise MissingObject(f"clips not found in {bundles}: {missing} (update scene.toml)")
        return found


def document(root: Path, name: str, payload: dict, indent: int | None = 1) -> dict:
    separators = (",", ":") if indent is None else None
    data = (json.dumps(payload, ensure_ascii=False, indent=indent, separators=separators, allow_nan=False)
            + "\n").encode("utf-8")
    file = f"scene/{name}.json"
    write_if_changed(root / file, data)
    return {"file": file, "sha256": sha256_hex(data)}


def file_name(text: str) -> str:
    return "".join(c if c.isalnum() or c in "._-" else "_" for c in text)


def clip_files(root: Path, scene: dict, clips: dict, fsms: dict, effects: dict | None = None) -> dict:
    """The clips of clips.json again, split for a player that needs a few (review P4e m6): one file per Animator
    (`scene/clips/<group>.<key>@<animator path>.json`, the clips of its states) and one per instance for the rest
    (`scene/clips/<group>.<key>.json`: legacy animations, behaviours, its FSMs; `@`, `/` and spaces become `_` in
    a file name), the effects of particles.json as `effects.<key>` (K3a m10); `scene/clips/index.json` names the
    file and the clip ids of each. Returns the manifest's `scene.clipFiles`."""
    index: dict[str, dict] = {"instances": {}, "animators": {}}
    written: set[str] = set()

    def write(name: str, ids: set[str]) -> dict:
        unique, number = name, 1
        while f"{unique}.json" in written:
            number += 1
            unique = f"{name}.{number}"
        payload = {"version": SCENE_VERSION, "clips": {clip: clips[clip] for clip in sorted(ids)}}
        entry = document(root, f"clips/{unique}", payload)
        written.add(f"{unique}.json")
        return {**entry, "clips": sorted(ids)}

    split = clip_split(scene, clips, fsms, effects)
    for owner, ids in split["animators"].items():
        index["animators"][owner] = write(file_name(owner.replace("|", "@")), ids)
    for owner, ids in split["instances"].items():
        index["instances"][owner] = write(file_name(owner), ids)
    entry = document(root, "clips/index", {"version": SCENE_VERSION, **index})
    remove_unlisted(root / "scene" / "clips", written | {"index.json"})
    return entry


def client_unity(client, cache: Path, log=print, guard=hs.no_guard) -> Unity:
    return Unity(client, load_cab_index(client, cache, log, guard), typetree_generator(client, log))


def build_scene(client, root: Path, cache: Path, jobs: int = 4, spec_file: Path = SPEC_FILE, log=print,
                index: ObjectIndex | None = None, guard=hs.no_guard, unity=None) -> dict:
    """Writes `scene/` of the pack in `root` and returns the manifest's `scene` section."""
    spec = tomllib.loads(spec_file.read_text(encoding="utf-8"))
    index = index or load_index(client, cache, jobs, log, guard=guard)
    unity = unity or client_unity(client, cache, log, guard)
    builder = SceneBuilder(unity, index, root, spec, log, guard)
    boards, actors, spells = builder.boards(), builder.actors(), builder.spells()
    builder.pose_states([boards, actors, spells])
    layout = layout_source.layout_json(builder, spec["layout"], client.build, log)
    spell_table = builder.spell_table()
    spell_tables, card_frames, card_back = builder.spell_tables(), builder.frame_textures(), builder.card_back()
    rarity_gems, named_materials = builder.rarity_gems(), builder.named_materials()
    named_sprites = builder.named_sprites()
    named = builder.named_clips()
    particles = particles_json(builder, named)  # after the named clips: an FSM step lasts as long as its clip
    link_instances([boards, actors, spells], particles["effects"])
    portraits = portraits_json(builder, client, root, cache)  # before the pool is written: a tile texture joins it
    more = {}  # the documents of the standard game a spec asks for by its section, each after the art they name
    if spec.get("history") or spec.get("signature"):
        asset = SoundReader(unity, client, log=log).asset
        more = {key: write(builder, client, root, asset, cache)
                for key, write in (("history", history_json), ("signature", signature_json)) if spec.get(key)}
    shaders = {"version": SCENE_VERSION, **shaders_json(unity, builder.shaders, builder.find_shader, log=log)}
    scene = {
        "version": SCENE_VERSION,
        "space": "unity",
        "camera": layout["camera"],
        "boards": boards,
        "actors": actors,
        "spells": spells,
        "spellTable": spell_table,
        "spellTables": spell_tables,  # P2l
        "cardFrames": card_frames,  # P2l
        "cardBack": card_back,  # P2l
        "rarityGems": rarity_gems,  # P2l
        "namedMaterials": named_materials,
        "namedSprites": named_sprites,
        "unresolved": sorted(unity.unresolved),
        **builder.pool.section(),
    }
    clips = {"version": SCENE_VERSION, "named": dict(sorted(named.items())), "clips": builder.pool.clips_json()}
    fsm = {"version": SCENE_VERSION, "easeTypes": EASE_TYPES, "fsms": dict(sorted(builder.fsms.items()))}
    section = document(root, "scene", scene)
    section["layout"] = document(root, "layout", layout)
    if layout.get("light"):
        section["lighting"] = layout["light"]
    section["clips"] = document(root, "clips", clips)
    section["fsm"] = document(root, "fsm", fsm)
    section["particles"] = document(root, "particles", particles, indent=None)  # compact: about half the size
    section["portraits"] = document(root, "portraits", portraits, indent=None)
    section["shaders"] = document(root, "shaders", shaders)
    for key, data in more.items():
        section[key] = document(root, key, data, indent=None)
    section["clipFiles"] = clip_files(root, scene, clips["clips"], fsm["fsms"], particles["effects"])
    remove_unlisted(root / "scene" / "mesh", {Path(m["file"]).name for m in scene["meshes"]})
    section["meshPack"] = mesh_pack(root, scene["meshes"])
    remove_unlisted(root / "scene" / "tex", {Path(t["file"]).name for t in scene["textures"] if "file" in t})
    remove_unlisted(root / "scene", {"scene.json", "layout.json", "clips.json", "fsm.json", "particles.json",
                                     "portraits.json", "shaders.json", Path(section["meshPack"]["file"]).name,
                                     *(f"{key}.json" for key in more)})
    if spec.get("finishers"):
        from hp_assets.scene.finishers import build_finishers  # it builds on this module

        section["finishers"] = build_finishers(client, unity, index, root, spec, log, guard)
    section["counts"] = {
        "nodes": sum(len(i["nodes"]) for group in (boards, actors, spells) for i in group.values()),
        "meshes": len(scene["meshes"]),
        "materials": len(scene["materials"]),
        "textures": len(scene["textures"]),
        "clips": len(clips["clips"]),
        "fsms": len(fsm["fsms"]),
        "effects": len(particles["effects"]),
        "particleSystems": sum(len(e["systems"]) for e in particles["effects"].values()),
        "portraits": len(portraits["cards"]),
        "shaders": len(shaders["shaders"]),
        "shaderFormulas": len(shaders["read"]),
        **{name: len(more[key]["cards"]) for key, name in (("history", "historyTiles"), ("signature", "signatureCards"))
           if key in more},
    }
    return section


def with_scene(manifest: dict, section: dict) -> dict:
    """The manifest with `scene` in the place the full build gives it (after `models`)."""
    result = {}
    for key, value in manifest.items():
        if key != "scene":
            result[key] = value
        if key == "models":
            result["scene"] = section
    result.setdefault("scene", section)
    return result


def scene_into_pack(client, out: Path, cache: Path, jobs: int, guard, log=print) -> dict:
    """The scene of the live `<out>/<build>/` rebuilt in its staging copy, verified, then swapped in, as the full build
    does (`hp_assets.build.build`: the same staging, swap and recovery of a swap stopped half way)."""
    # hp_assets.build imports this module for the full build, so its helpers are imported here
    from hp_assets.build import BuildError, rename, stage_from, swap_in
    from hp_assets.verify import verify

    live = out / client.build
    stage = out / f".{client.build}.staging"
    old = out / f".{client.build}.old"
    if old.is_dir() and not live.exists():
        rename(old, live)  # an earlier swap stopped half way
    if not (live / "manifest.json").is_file():
        raise SceneError(f"{live / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    try:
        stage_from(live, stage)
        section = build_scene(client, stage, cache, jobs, log=log, guard=guard)
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        write_manifest(stage, with_scene(manifest, section))
        problems, _ = verify(stage, client.build, current=False)
        if problems:
            raise BuildError("the new pack fails verify, the live one is kept:\n  " + "\n  ".join(problems[:20]))
        guard(force=True)
        swap_in(stage, live, old)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    shutil.rmtree(old, ignore_errors=True)
    return section


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.scene.build", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--cache", type=Path, default=None, help="index and downloads (default: <out>/.cache)")
    parser.add_argument("--jobs", type=int, default=4)
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    from hp_assets.build import BuildError

    guard = hs.ClosedGuard()
    started = time.monotonic()
    try:
        guard(force=True)
        client = hs.open_client(args.game)
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            section = scene_into_pack(client, args.out, args.cache or args.out / ".cache", args.jobs, guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, SceneError, MissingObject, BuildError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Scene {args.out / client.build / 'scene'}: {section['counts']}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
