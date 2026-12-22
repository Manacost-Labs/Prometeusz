"""Checks the pack's `scene` section: every file and its sha256, mesh binaries against their layout, and every id a
board, actor, spell, clip or FSM refers to.

`check` is the pack check of `hp_assets.verify` (`root`, `fail`, `listed`): every scene file is registered as listed,
so the pack's "unlisted file" rule covers `scene/` too.
"""

from __future__ import annotations

import fnmatch
import io
import json
import math
import re

import numpy as np
from PIL import Image

from hp_assets.manifest import CLIENT_SOURCE, QUALITY_FLOOR, sha256_hex, webp_lossy
from hp_assets.scene.export import data_slot

SCENE_VERSION = 1
PARTICLES_VERSION = 1
FINISHERS_VERSION = 1  # scene/finishers (`finishers`)
PORTRAITS_VERSION = 1
HISTORY_VERSION = 1  # scene/history.json (`history`)
SIGNATURE_VERSION = 1  # scene/signature.json (`signature`)
PORTRAIT_FROM = ("leaderboard", "historyTile", "parent", "default")
HERO_FRAMES = ("default", "epic", "legendary")
CHANNEL_WIDTHS = {"pos": 3, "nrm": 3, "uv0": 2, "uv1": 2, "col": 4}
CAMERA_FIELDS = ("pos", "quat", "fov", "near", "far")
PLAY_ZONES = ("Zone_Friendly_Play", "Zone_Opposing_Play", "Zone_Friendly_Hero", "Zone_Opposing_Hero")
# The engine's built-in resources ship with the client too (Hearthstone_Data/Resources): the Quad mesh, for one.
BUILT_IN = re.compile(r"^(?:unity default resources|unity_builtin_extra):[^:]+$")


def client_source(source: str) -> bool:
    return bool(CLIENT_SOURCE.match(source) or BUILT_IN.match(source))


# The boards of `hp_assets.scene.skins`: where a document lies, its version, the source of a drawn table.
BOARD_SKIN = re.compile(r"^scene/skins/[A-Za-z0-9_-]+/board\.json$")
BOARD_SKIN_VERSION = 1
DERIVED_TABLE = re.compile(r"^derived:[a-z]+\.(combat|tavern)$")


def read_file(check, label: str, entry: dict) -> bytes | None:
    relative = entry.get("file", "")
    path = (check.root / relative).resolve()
    if not relative or not path.is_relative_to(check.root.resolve()) or not path.is_file():
        check.fail(f"{label}: file {relative!r} is missing")
        return None
    check.listed.add(relative)
    data = path.read_bytes()
    if entry.get("sha256") != sha256_hex(data):
        check.fail(f"{label}: sha256 of {relative} does not match")
    return data


def check_source(check, label: str, entry: dict) -> None:
    if not client_source(entry.get("source", "")):
        check.fail(f"{label}: source {entry.get('source')!r} is not a client object")


def check_texture(check, texture: dict) -> None:
    label = f"scene texture {texture.get('id')}"
    check_source(check, label, texture)
    if "error" in texture:
        check.fail(f"{label}: not decoded ({texture['error']})")
        return
    data = read_file(check, label, texture)
    if data is None:
        return
    try:
        with Image.open(io.BytesIO(data)) as image:
            size = image.size
    except (OSError, ValueError):
        check.fail(f"{label}: not an image")
        return
    if size != (texture.get("w"), texture.get("h")):
        check.fail(f"{label}: {size[0]}x{size[1]}, scene.json says {texture.get('w')}x{texture.get('h')}")
    if (lossy := webp_lossy(data)) is not ("quality" in texture):
        kind = {True: "lossy WebP", False: "lossless WebP", None: "not WebP"}[lossy]
        check.fail(f"{label}: the file is {kind}, scene.json says "
                   f"{'quality ' + str(texture['quality']) if 'quality' in texture else 'lossless'}")
    if "quality" in texture and not (type(texture["quality"]) is int and texture["quality"] >= QUALITY_FLOOR):
        check.fail(f"{label}: quality {texture['quality']!r} is under the pack's floor {QUALITY_FLOOR}")


def check_mesh(check, mesh: dict) -> None:
    label = f"scene mesh {mesh.get('id')}"
    check_source(check, label, mesh)
    data = read_file(check, label, mesh)
    if data is None:
        return
    count = mesh.get("vcount", 0)
    if "pos" not in mesh:
        check.fail(f"{label}: no positions")
    for channel, width in CHANNEL_WIDTHS.items():
        if channel not in mesh:
            continue
        offset, components = mesh[channel]
        if components != width or offset % 4 or offset + count * width * 4 > len(data):
            check.fail(f"{label}: channel {channel} {mesh[channel]} does not fit {len(data)} bytes")
    for number, (offset, length) in enumerate(mesh.get("sub", [])):
        if offset % 4 or offset + length * 4 > len(data):
            check.fail(f"{label}: submesh {number} [{offset}, {length}] does not fit {len(data)} bytes")
            continue
        indices = np.frombuffer(data, dtype="<u4", count=length, offset=offset)
        if length % 3 or (length and int(indices.max()) >= count):
            check.fail(f"{label}: submesh {number} has indices past {count} vertices or a broken triangle")


def check_material(check, material: dict, textures: dict[str, dict]) -> None:
    label = f"scene material {material.get('id')}"
    check_source(check, label, material)
    for slot, texture in material.get("tex", {}).items():
        entry = textures.get(texture.get("tex"), {})
        if "file" not in entry:
            check.fail(f"{label} {slot}: texture {texture.get('tex')!r} has no file")
        elif data_slot(material.get("shader"), slot) and "quality" in entry:
            check.fail(f"{label} {slot}: texture {texture.get('tex')!r} is lossy (quality {entry['quality']}), "
                       f"{material.get('shader')} reads this slot as data: it takes the texture lossless")
    if material.get("missingTex"):
        check.fail(f"{label}: textures of {material['missingTex']} could not be read")


def check_board_skins(check, skins: list | None) -> int:
    """The boards `hp_assets.scene.skins` lays over a pack (`scene.boardSkins`): each `board.json` by its sha256, the
    meshes and textures it names (its own under `scene/skins/` and the pack's), and that its nodes find them."""
    seen: set[str] = set()
    for number, entry in enumerate(skins or []):
        label = f"scene.boardSkins.{entry.get('prefab', number)}"
        relative = entry.get("file", "")
        if not BOARD_SKIN.match(relative) or relative in seen:
            check.fail(f"{label}: file {relative!r} is not a scene/skins/<key>/board.json of its own")
            continue
        seen.add(relative)
        if set(entry.get("name", {})) != {"en", "ru"} or not entry.get("prefab"):
            check.fail(f"{label}: no prefab or no name.en/name.ru")
        if (data := read_file(check, label, entry)) is None:
            continue
        try:
            document = json.loads(data)
        except ValueError:
            check.fail(f"{label}: {relative} is not JSON")
            continue
        if document.get("version") != BOARD_SKIN_VERSION:
            check.fail(f"{label}: version is {document.get('version')!r}, expected {BOARD_SKIN_VERSION}")
        for mesh in document.get("meshes", []):
            check_mesh(check, mesh)
        textures = {t.get("id"): t for t in document.get("textures", [])}
        for name, texture in textures.items():
            if str(texture.get("source", "")).startswith("derived:"):  # a table style drawn by table_styles.py
                check.file(f"{label} texture {name}", texture, DERIVED_TABLE)
            else:
                check_texture(check, texture)
        for material in document.get("materials", []):
            for slot, texture in material.get("tex", {}).items():
                if "file" not in textures.get(texture.get("tex"), {}):
                    check.fail(f"{label} {material.get('id')} {slot}: texture {texture.get('tex')!r} has no file")
        meshes = {m.get("id") for m in document.get("meshes", [])}
        materials = {m.get("id") for m in document.get("materials", [])}
        if not document.get("boards", {}).get("combat"):
            check.fail(f"{label}: no combat board")
        for phase, board in document.get("boards", {}).items():
            for node in board.get("nodes", []):
                if node.get("mesh") not in meshes:
                    check.fail(f"{label}.{phase} {node.get('path')}: mesh {node.get('mesh')!r} is not in the document")
                if absent := [m for m in node.get("mats", []) if m is not None and m not in materials]:
                    check.fail(f"{label}.{phase} {node.get('path')}: materials {absent} are not in the document")
    return len(skins or [])


def pooled_materials(value) -> list[str]:
    """The material ids a behaviour's fields name (`{"material": id}`, `export.MATERIAL_REFERENCES`)."""
    if isinstance(value, dict):
        if set(value) == {"material"}:
            return [value["material"]]
        return [found for item in value.values() for found in pooled_materials(item)]
    if isinstance(value, list):
        return [found for item in value for found in pooled_materials(item)]
    return []


def pooled_textures(value) -> list[str]:
    """The texture ids a behaviour's fields name (`{"texture": id}`, `export.TEXTURE_REFERENCES`, P2l)."""
    if isinstance(value, dict):
        if set(value) == {"texture"}:
            return [value["texture"]]
        return [found for item in value.values() for found in pooled_textures(item)]
    if isinstance(value, list):
        return [found for item in value for found in pooled_textures(item)]
    return []


def check_standard(check, scene: dict, ids: dict) -> None:
    """P2l: the frame textures by class (`cardFrames`) and each hand card's `cardFrame` (the texture it replaces is
    one of its materials'), the card back's material and textures, the spell tables' rows."""
    frames = scene.get("cardFrames") or {}
    for kind, groups in frames.get("kinds", {}).items():
        if not groups.get("classes", {}).get("NEUTRAL"):
            check.fail(f"scene.cardFrames.{kind}: no NEUTRAL frame")
        for group, textures in groups.items():
            for hero_class, texture in textures.items():
                if texture not in ids["texture"]:
                    check.fail(f"scene.cardFrames.{kind}.{group}.{hero_class}: texture {texture!r} has no file")
    for name, actor in scene.get("actors", {}).items():
        frame = actor.get("cardFrame")
        if frame is None:
            continue
        if frame.get("kind") not in frames.get("kinds", {}):
            check.fail(f"scene.actors.{name}.cardFrame: kind {frame.get('kind')!r} is not in cardFrames")
        used = {t for node in actor.get("nodes", []) for m in node.get("mats", []) if m
                for t in ids["materialTextures"].get(m, ())}
        if frame.get("replaces") not in used:
            check.fail(f"scene.actors.{name}.cardFrame replaces {frame.get('replaces')!r}, which no material of it "
                       "uses")
    back = scene.get("cardBack")  # {} when scene.toml names none (a synthetic scene)
    if back:
        fields = back.get("fields", {})
        if not pooled_materials(fields):
            check.fail("scene.cardBack names no pool material (CardBack.m_CardBackMaterial)")
        for material in pooled_materials(fields):
            if material not in ids["material"]:
                check.fail(f"scene.cardBack: material {material!r} is not in scene.materials")
        for texture in pooled_textures(fields):
            if texture not in ids["texture"]:
                check.fail(f"scene.cardBack: texture {texture!r} has no file")
    for table in ("rarityGems", "namedMaterials"):
        for key, material in (scene.get(table) or {}).items():
            if material not in ids["material"]:
                check.fail(f"scene.{table}.{key}: material {material!r} is not in scene.materials")
    for key, rows in (scene.get("spellTables") or {}).items():
        if not rows or not all(isinstance(r.get("type"), int) and r.get("prefab") for r in rows):
            check.fail(f"scene.spellTables.{key}: empty or a row without type and prefab")


def check_instance(check, label: str, instance: dict, ids: dict[str, set[str]]) -> int:
    """Problems of one board, actor or spell; returns how many nodes have fewer materials than submeshes."""
    check_source(check, label, {"source": instance.get("source", "").split(", ")[0]})
    transforms = instance.get("transforms", [])
    for index, transform in enumerate(transforms):
        if not -1 <= transform.get("parent", -1) < index:
            check.fail(f"{label} {transform.get('path')}: parent {transform.get('parent')} is not before it")
    if not instance.get("nodes") and not label.startswith(("scene.spells.", "particles.")):  # states or particles
        check.fail(f"{label}: no render nodes")
    short = 0
    for node in instance.get("nodes", []):
        where = f"{label} {node.get('path')}"
        if node.get("mesh") not in ids["mesh"]:
            check.fail(f"{where}: mesh {node.get('mesh')!r} is not in scene.meshes")
        elif len(node.get("mats", [])) < ids["submeshes"][node["mesh"]]:
            short += 1
        for material in [*node.get("mats", []), *(node.get("premium") or [])]:
            if material is not None and material not in ids["material"]:
                check.fail(f"{where}: material {material!r} is not in scene.materials")
        if len(node.get("m", [])) != 16:
            check.fail(f"{where}: matrix is not 4x4")
        if not 0 <= node.get("t", -1) < len(transforms):
            check.fail(f"{where}: transform {node.get('t')} is out of range")
        if any(bone is not None and not 0 <= bone < len(transforms) for bone in node.get("bones", [])):
            check.fail(f"{where}: a bone is out of range")
    for sprite in instance.get("sprites", []):
        if sprite.get("sprite") is not None and sprite["sprite"] not in ids["sprite"]:
            check.fail(f"{label} {sprite.get('path')}: sprite {sprite['sprite']!r} is not in scene.sprites")
    for animation in instance.get("animations", []):
        for clip in [*animation.get("clips", []), animation.get("default")]:
            if clip is not None and clip not in ids["clip"]:
                check.fail(f"{label} {animation.get('path')}: clip {clip!r} is not in clips.json")
    for key in instance.get("fsm", []):
        if key not in ids["fsm"]:
            check.fail(f"{label}: FSM {key!r} is not in fsm.json")
    for behaviour in instance.get("behaviours", []):
        for material in pooled_materials(behaviour.get("fields")):
            if material not in ids["material"]:
                check.fail(f"{label} {behaviour.get('path')} {behaviour.get('class')}: material {material!r} is not in "
                           "scene.materials")
        for texture in pooled_textures(behaviour.get("fields")):
            if texture not in ids["texture"]:
                check.fail(f"{label} {behaviour.get('path')} {behaviour.get('class')}: texture {texture!r} has no file")
    check_animators(check, label, instance, ids)
    check_retexture(check, label, instance, ids)
    return short


def check_animators(check, label: str, instance: dict, ids: dict[str, set[str]]) -> None:
    """Decoded controllers: every state's clip exists, transitions lead to states of the layer, poses name nodes of
    the instance."""
    paths = {t.get("path") for t in instance.get("transforms", [])}
    for animator in instance.get("animators", []):
        where = f"{label} animator {animator.get('path')}"
        if "error" in animator:
            check.fail(f"{where}: {animator['error']}")
            continue
        if animator.get("controller") and "layers" not in animator:
            check.fail(f"{where}: controller {animator['controller']} was not decoded")
        for layer in animator.get("layers", []):
            names = {state["name"] for state in layer.get("states", [])}
            if layer.get("default") not in names:
                check.fail(f"{where}: default state {layer.get('default')!r} is not a state of {layer.get('name')}")
            transitions = [*layer.get("anyState", [])]
            for state in layer.get("states", []):
                transitions += state.get("transitions", [])
                for clip in [state.get("clip"), *state.get("clips", [])]:
                    if clip is not None and clip not in ids["clip"]:
                        check.fail(f"{where} {state['name']}: clip {clip!r} is not in clips.json")
                for node in state.get("pose", {}):
                    if node not in paths:
                        check.fail(f"{where} {state['name']}: pose names {node!r}, not a node of the instance")
            for transition in transitions:
                if transition.get("to") not in names and "selector" not in transition:
                    check.fail(f"{where}: a transition leads to {transition.get('to')!r}, not a state")


def check_retexture(check, label: str, instance: dict, ids: dict[str, set[str]]) -> None:
    for swap in instance.get("retexture", []):
        if swap.get("tex") not in ids["texture"]:
            check.fail(f"{label}: retexture {swap.get('tex')!r} is not in scene.textures")
        used = {t for node in instance.get("nodes", []) for m in node.get("mats", []) if m
                for t in ids["materialTextures"].get(m, ())}
        if swap.get("replaces") not in used:
            check.fail(f"{label}: retexture replaces {swap.get('replaces')!r}, which no material of it uses")
        elif "quality" in ids["textures"].get(swap.get("tex"), {}) and "quality" not in ids["textures"].get(
                swap["replaces"], {}):
            check.fail(f"{label}: retexture {swap.get('tex')!r} is lossy in place of the lossless "
                       f"{swap['replaces']!r}: it takes the coding of the texture it replaces")


def check_attach(check, actors: dict) -> None:
    for name, actor in actors.items():
        attach = actor.get("attach")
        if not attach:
            continue
        target = actors.get(attach.get("actor"))
        if target is None:
            check.fail(f"scene.actors.{name}: attaches to unknown actor {attach.get('actor')!r}")
            continue
        relative = [t["path"].partition("/")[2] for t in target.get("transforms", [])]
        if not any(fnmatch.fnmatchcase(path, attach.get("node", "")) for path in relative):
            check.fail(f"scene.actors.{name}: no node {attach.get('node')!r} in {attach.get('actor')}")


# Clips with curves of nodes their own prefab no longer has (renamed since): they move nothing in the game either.
RENAMED = {"Screech 1": 10}  # the Stormwind gryphon


def check_clips(check, clips: dict) -> tuple[list[str], int]:
    """Problems of clips.json; returns the names of clips that are empty in the client and the number of curves
    without keys (the client stores some: 37.2 `ENDTURN_NO_MORE_PLAYS`, `FX_WindFuryCurlsBurst`)."""
    empty = []
    keyless = 0
    for clip_id, clip in clips.items():
        if clip.get("unsupported"):
            check.fail(f"clip {clip_id} ({clip.get('name')}): {clip['unsupported']} not exported")
        keyless += sum(1 for curve in clip.get("curves", []) if not curve.get("keys"))
        if not clip.get("curves") and not clip.get("events") and not clip.get("pptrCurves"):
            empty.append(clip.get("name"))
        if clip.get("error"):
            check.fail(f"clip {clip_id} ({clip.get('name')}): {clip['error']}")
        if clip.get("unbound") and len(clip["unbound"]) != RENAMED.get(clip.get("name")):
            check.fail(f"clip {clip_id} ({clip.get('name')}): {len(clip['unbound'])} curves bind to unknown hashes "
                       f"({clip['unbound'][:2]})")
    return sorted(empty), keyless


def check_fsms(check, fsms: dict, scene: dict) -> None:
    """Parameters that did not decode, among them a reference to a node of the owner's own prefab that the export did
    not walk (`scene.build` `ref` gives it an `error`: review P2d m7)."""
    for key, fsm in fsms.items():
        for state in fsm.get("states", []):
            for action in state.get("actions", []):
                for param, value in action.get("params", {}).items():
                    if isinstance(value, dict) and "error" in value:
                        check.fail(f"fsm {key} {state['name']} {action['action']}.{param}: {value['error']}")


OWNER_PREFIX = {"boards": "board", "actors": "actor", "spells": "spell", "effects": "effect"}


def clip_ids(value, known: dict) -> set[str]:
    """Clip ids anywhere in `value` (an instance, an Animator, FSMs): `{clip: id}`, animation and state clips."""
    found: set[str] = set()
    stack = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            if item in known:
                found.add(item)
        elif isinstance(item, dict):
            stack.extend(item.values())
        elif isinstance(item, list):
            stack.extend(item)
    return found


def clip_split(scene: dict, clips: dict, fsms: dict, effects: dict | None) -> dict[str, dict[str, set[str]]]:
    """The clips of each Animator (`"<group>.<key>|<path>"`) and the rest of each instance's (legacy animations,
    behaviours, its FSMs: `"<group>.<key>"`), owners without clips left out: what `scene/clips/` holds. The effects
    of particles.json are the group `effects`, with their `effect:<key>|` FSMs."""
    split: dict[str, dict[str, set[str]]] = {"instances": {}, "animators": {}}
    owners = {**{group: scene.get(group, {}) for group in ("boards", "actors", "spells")}, "effects": effects or {}}
    for group, prefix in OWNER_PREFIX.items():
        for key, instance in sorted(owners[group].items()):
            for animator in instance.get("animators", []):
                if ids := clip_ids(animator, clips):
                    split["animators"][f"{group}.{key}|{animator['path']}"] = ids
            own = [fsm for owner, fsm in fsms.items() if owner.startswith(f"{prefix}:{key}|")]
            rest = {name: value for name, value in instance.items() if name != "animators"}
            if ids := clip_ids([rest, own], clips):
                split["instances"][f"{group}.{key}"] = ids
    return split


def check_clip_files(check, entry: dict | None, clips: dict, scene: dict, fsms: dict, effects: dict) -> int:
    """`scene/clips/`: the index and each file it names, whose clips are those of clips.json, as listed, and an entry
    with every clip for each Animator, instance and effect that plays some (review P2f m6, K3a m10). Returns the
    number of files (a pack built before P2f has none)."""
    if entry is None:
        return 0
    data = read_file(check, "scene.clipFiles", entry)
    index = json.loads(data) if data else {}
    expected = clip_split(scene, clips, fsms, effects)
    for kind, owners in expected.items():
        listed = index.get(kind, {})
        if absent := sorted(set(owners) - set(listed)):
            check.fail(f"scene.clipFiles: no {kind[:-1]} entry for {absent[:3]}")
        if extra := sorted(set(listed) - set(owners)):
            check.fail(f"scene.clipFiles: {kind} entries no instance plays: {extra[:3]}")
        for owner, ids in owners.items():
            if owner in listed and sorted(ids) != listed[owner].get("clips"):
                check.fail(f"scene.clipFiles {owner}: the index lists {len(listed[owner].get('clips') or [])} "
                           f"clips, it plays {len(ids)}")
    files = 0
    for kind in ("instances", "animators"):
        for owner, item in index.get(kind, {}).items():
            body = read_file(check, f"scene.clipFiles {owner}", item)
            if body is None:
                continue
            files += 1
            held = json.loads(body).get("clips", {})
            if sorted(held) != item.get("clips"):
                check.fail(f"scene.clipFiles {owner}: {item.get('file')} holds other clips than the index lists")
            if changed := sorted(clip for clip, value in held.items() if clips.get(clip) != value):
                check.fail(f"scene.clipFiles {owner}: clips differ from clips.json: {changed[:3]}")
    return files


def check_tile(check, layout: dict, actors: dict) -> None:
    """`layout.code.leaderboard.tileActor` names the actor whose prefab is `tilePrefab` (QA P2d Q3/Q8: the two
    went apart once)."""
    board = layout.get("code", {}).get("leaderboard") or {}
    if "tileActor" not in board:
        return
    actor = actors.get(board["tileActor"])
    if actor is None:
        check.fail(f"layout.code.leaderboard.tileActor {board['tileActor']!r} is not an actor of the scene")
    elif actor.get("prefab") != board.get("tilePrefab"):
        check.fail(f"layout.code.leaderboard.tileActor {board['tileActor']!r} is the prefab {actor.get('prefab')!r}, "
                   f"tilePrefab says {board.get('tilePrefab')!r}")


def check_layout(check, layout: dict, client_build: str | None) -> bool:
    """Problems of layout.json; returns whether the layout rules from the client's code need a recheck."""
    camera = layout.get("camera", {})
    if absent := [f for f in CAMERA_FIELDS if f not in camera]:
        check.fail(f"scene layout camera lacks {absent}")
    zones = layout.get("zones", {})
    for zone in PLAY_ZONES:
        if zone not in zones:
            check.fail(f"scene layout has no zone {zone}")
    for name, zone in zones.items():
        if len(zone.get("world", {}).get("p", [])) != 3:
            check.fail(f"scene layout zone {name} has no world position")
    code = layout.get("code", {})
    if not code:
        check.fail("scene layout has no code constants")
    other_build = client_build is not None and code.get("build") != client_build
    return bool(code) and (bool(code.get("recheck")) or other_build)


def check_finishers(check, entry: dict | None) -> dict:
    """scene/finishers (optional): every finisher's variants are listed effects; each document has what it names."""
    if not entry:
        return {}
    index = json.loads(read_file(check, "scene.finishers", entry) or b"{}")
    if index.get("version") != FINISHERS_VERSION:
        check.fail(f"finishers version is {index.get('version')!r}, expected {FINISHERS_VERSION}")
    effects = index.get("effects", {})
    for key, item in index.get("finishers", {}).items():
        if not item.get("small") or not item.get("smallOpponent"):
            check.fail(f"finisher {key}: no small effect for both sides")
        for variant in ("small", "smallOpponent", "large", "largeOpponent"):
            if variant in item and item[variant] not in effects:
                check.fail(f"finisher {key}: {variant} {item[variant]!r} is not exported")
    for key, listed in effects.items():
        label = f"finisher {key}"
        data = read_file(check, label, listed)
        if data is None:
            continue
        body = json.loads(data)
        effect = body.get("effect", {})
        textures = {t["id"]: t for t in body.get("textures", [])}
        for texture in textures.values():
            check_texture(check, texture)
        for mesh in body.get("meshes", []):
            check_mesh(check, mesh)
        for material in body.get("materials", []):
            check_material(check, material, textures)
        ids = {"mesh": {m["id"] for m in body.get("meshes", [])},
               "submeshes": {m["id"]: len(m.get("sub", [])) for m in body.get("meshes", [])},
               "material": {m["id"] for m in body.get("materials", [])}, "clip": set(body.get("clips", {})),
               "fsm": set(effect.get("fsm", [])), "texture": set(textures), "textures": textures}
        check_instance(check, label, effect, ids)
        systems = effect.get("systems", [])
        for system in systems:
            check_structure(check, f"{label} {system.get('path')}", system, len(systems), ids)
            check_run(check, f"{label} {system.get('path')}", system, effect, ids)
        for name in ("length", "span"):
            if not finite(effect.get(name)):
                check.fail(f"{label}: {name} {effect.get(name)!r} is not a finite number")
        if not finite(body.get("damageAt")) or not 0 < body["damageAt"] < 15:
            check.fail(f"{label}: damageAt {body.get('damageAt')!r}")
        for op in effect.get("ops", []):
            if op["op"] == "anim" and op.get("clip") not in ids["clip"]:
                check.fail(f"{label}: clip {op.get('clip')!r} is not in the document")
    return {"finishers": len(index.get("finishers", {})), "finisherEffects": len(effects)}


def check_scene(check, section: dict | None, client_build: str | None = None) -> dict:
    """Checks the `scene` section into `check` and returns its summary; a missing section is a problem."""
    if not section:
        check.fail("scene section is missing")
        return {}
    documents = {}
    for part in ("file", "layout", "clips", "fsm"):
        entry = section if part == "file" else section.get(part, {})
        data = read_file(check, f"scene.{part}", entry)
        documents[part] = json.loads(data) if data else {}
    scene = documents["file"]
    if scene.get("unresolved"):
        check.fail(f"scene: {len(scene['unresolved'])} references were not followed ({scene['unresolved'][:3]}): "
                   "delete .cache/cabs-<build>.json and build again; if they stay, a bundle is missing")
    if scene.get("version") != SCENE_VERSION:
        check.fail(f"scene version is {scene.get('version')!r}, expected {SCENE_VERSION}")
    textures = {t.get("id"): t for t in scene.get("textures", [])}
    for texture in textures.values():
        check_texture(check, texture)
    for mesh in scene.get("meshes", []):
        check_mesh(check, mesh)
    for material in scene.get("materials", []):
        check_material(check, material, textures)
    clips = documents["clips"].get("clips", {})
    fsms = documents["fsm"].get("fsms", {})
    ids = {
        "mesh": {m["id"] for m in scene.get("meshes", [])},
        "submeshes": {m["id"]: len(m.get("sub", [])) for m in scene.get("meshes", [])},
        "material": {m["id"] for m in scene.get("materials", [])},
        "sprite": {s["id"] for s in scene.get("sprites", [])},
        "clip": set(clips),
        "fsm": set(fsms),
        "actor": set(scene.get("actors", {})),
        "texture": {t for t, entry in textures.items() if "file" in entry},
        "textures": textures,
        "materialTextures": {m["id"]: {slot["tex"] for slot in m.get("tex", {}).values()}
                             for m in scene.get("materials", [])},
    }
    for sprite in scene.get("sprites", []):
        if sprite.get("tex") not in ids["texture"]:
            check.fail(f"scene sprite {sprite.get('id')}: texture {sprite.get('tex')!r} has no file")
    for key, sprite in scene.get("namedSprites", {}).items():
        if sprite not in ids["sprite"]:
            check.fail(f"scene.namedSprites.{key}: sprite {sprite!r} is not in scene.sprites")
    short = 0
    for group in ("boards", "actors", "spells"):
        if not scene.get(group):
            check.fail(f"scene has no {group}")
        for name, instance in scene.get(group, {}).items():
            short += check_instance(check, f"scene.{group}.{name}", instance, ids)
    for name in ("tavern", "combat"):
        if name not in scene.get("boards", {}):
            check.fail(f"scene has no {name} board")
    check_attach(check, scene.get("actors", {}))
    check_standard(check, scene, ids)
    empty, keyless = check_clips(check, clips)
    particles, effects = check_particles(check, section.get("particles"), ids, textures)
    clip_files = check_clip_files(check, section.get("clipFiles"), clips, scene, fsms, effects)
    check_fsms(check, fsms, scene)
    recheck = check_layout(check, documents["layout"], client_build)
    check_tile(check, documents["layout"], scene.get("actors", {}))
    portraits = check_portraits(check, section.get("portraits"), ids)
    history = check_history(check, section.get("history"))
    signature = check_signature(check, section.get("signature"), ids)
    mesh_pack = check_mesh_pack(check, section.get("meshPack"), scene.get("meshes", []))
    shaders = check_shaders(check, section.get("shaders"), scene.get("materials", []))
    board_skins = check_board_skins(check, section.get("boardSkins"))
    animators = [a for g in ("boards", "actors", "spells") for i in scene.get(g, {}).values()
                 for a in i.get("animators", [])]
    states = [s for a in animators for layer in a.get("layers", []) for s in layer["states"]]
    return {
        "sceneNodes": sum(len(i.get("nodes", [])) for g in ("boards", "actors", "spells")
                          for i in scene.get(g, {}).values()),
        "sceneMeshes": len(ids["mesh"]),
        "sceneMaterials": len(ids["material"]),
        "sceneTextures": len(textures),
        **({"boardSkins": board_skins} if board_skins else {}),
        "clips": len(clips),
        "emptyClips": empty,
        "curvesWithoutKeys": keyless,
        "clipFiles": clip_files,
        "fsms": len(fsms),
        "animators": len(animators),
        "animatorStates": len(states),
        "statePoses": sum(1 for s in states if s.get("pose")),
        "mecanimClips": sum(1 for c in clips.values() if c.get("mecanim")),
        "nodesWithFewerMaterials": short,
        "layoutCodeRecheck": recheck,
        "portraits": portraits,
        **({"historyTiles": history} if history else {}),
        **({"signatureCards": signature} if signature else {}),
        "meshPack": mesh_pack,
        **shaders,
        **particles,
        **check_finishers(check, section.get("finishers")),
    }


def check_shaders(check, entry: dict | None, materials: list[dict]) -> dict:
    """shaders.json (P2j): an entry for the shader of every pool material, a known pass the client draws, and a
    formula only beside the digests of the programs it was read from (`read`, `stale` and the entries agree). A
    stale formula or a code shader the index lacks is counted, not failed: the scene keeps its own reading. A pack
    built before P2j has no file."""
    if entry is None:
        return {}
    data = read_file(check, "scene.shaders", entry)
    document = json.loads(data) if data else {}
    if data is not None and document.get("version") != SCENE_VERSION:
        check.fail(f"shaders version is {document.get('version')!r}, expected {SCENE_VERSION}")
    shaders = document.get("shaders", {})
    named = {m.get("shader") for m in materials if m.get("shader")}
    if absent := sorted(named - set(shaders)):
        check.fail(f"scene.shaders: {len(absent)} shaders of pool materials have no entry: {absent[:5]}")
    for name, item in shaders.items():
        label = f"scene.shaders {name}"
        passes, drawn = item.get("passes"), item.get("drawn")
        known = (drawn is None and not passes) or (isinstance(drawn, int) and 0 <= drawn < len(passes or []))
        if not isinstance(passes, list) or not known:
            check.fail(f"{label}: the pass drawn ({drawn!r}) is not one of its {len(passes or [])} passes")
        if "formula" in item:
            programs = item.get("programs") or {}
            formula = item["formula"]
            if not (programs.get("vertex") and programs.get("fragment")):
                check.fail(f"{label}: a formula without the digests of the programs it was read from")
            if not formula.get("fragment") or "stale" in item:
                check.fail(f"{label}: a formula without its fragment, or both a formula and a stale one")
    for listed, key in (("read", "formula"), ("stale", "stale")):
        if sorted(document.get(listed, [])) != sorted(n for n, item in shaders.items() if key in item):
            check.fail(f"scene.shaders: `{listed}` does not list the shaders with a {key}")
    return {"shaders": len(shaders), "shaderFormulas": len(document.get("read", [])),
            "staleShaderFormulas": len(document.get("stale", [])),
            "missingCodeShaders": len(document.get("missing", []))}


def check_mesh_pack(check, entry: dict | None, meshes: list[dict]) -> int:
    """The meshes as one file (`scene.meshPack`, optional): every mesh file of the scene at its place in it, byte for
    byte, so the player reads the same mesh from either. Returns the meshes in it."""
    if entry is None:
        return 0
    data = read_file(check, "scene.meshPack", entry)
    if data is None:
        return 0
    index = entry.get("index", {})
    files = {m["file"] for m in meshes if isinstance(m.get("file"), str)}
    if set(index) != files:
        check.fail(f"scene.meshPack: index has {len(index)} files, the scene {len(files)}")
    for file, place in index.items():
        if not (isinstance(place, list) and len(place) == 2 and all(isinstance(x, int) and x >= 0 for x in place)):
            check.fail(f"scene.meshPack: bad place of {file}: {place!r}")
            continue
        at, length = place
        path = check.root / file
        if at + length > len(data) or not path.is_file() or data[at:at + length] != path.read_bytes():
            check.fail(f"scene.meshPack: {file} differs from its place in {entry.get('file')}")
    return len(index)


def check_portraits(check, entry: dict | None, ids: dict[str, set[str]]) -> int:
    """portraits.json (P2g): each hero's tile portrait read without error, framed by finite numbers, drawn from the
    card's art or a pool texture with a file, with a known frame. With the pack's `cards.json` and art beside it
    (review P2g m1, QA Q5): every hero card that has art has an entry, an `art` card has art, and the art of a card
    framed by its own tile material is the very texture the material points at (`art-sources.json`). Returns the number
    of cards (a pack built before P2g has none)."""
    if entry is None:
        return 0
    data = read_file(check, "scene.portraits", entry)
    document = json.loads(data) if data else {}
    if data is not None and document.get("version") != PORTRAITS_VERSION:
        check.fail(f"portraits version is {document.get('version')!r}, expected {PORTRAITS_VERSION}")
    cards_file, sources_file = check.root / "cards.json", check.root / "art-sources.json"
    sources = json.loads(sources_file.read_text(encoding="utf-8")) if sources_file.is_file() else None
    manifest_file = check.root / "manifest.json"
    manifest = json.loads(manifest_file.read_text(encoding="utf-8")) if manifest_file.is_file() else {}
    alias = (manifest.get("art") or {}).get("alias", {})
    portraits = document.get("cards", {})
    if cards_file.is_file():
        cards = json.loads(cards_file.read_text(encoding="utf-8"))
        heroes = {card for card, item in cards.items() if item.get("type") == "HERO"
                  and (sources is None or card in sources or card in alias)}
        if absent := sorted(heroes - set(portraits)):
            check.fail(f"scene.portraits: {len(absent)} hero cards with art have no tile portrait: {absent[:5]}")
        if portraits and not any("rarity" in item for item in cards.values() if item.get("type") == "HERO"):
            check.fail("scene.portraits: cards.json has no rarity (built before P2g): every hero frame is default")
    for card, item in portraits.items():
        label = f"scene.portraits {card}"
        if "error" in item:
            check.fail(f"{label}: {item['error']}")
            continue
        numbers = [*item.get("st", []), item.get("scale"), *item.get("offset", []), *item.get("color", [])]
        if len(numbers) != 11 or not all(finite(v) for v in numbers):
            check.fail(f"{label}: st, scale, offset or color is not a set of finite numbers")
        if item.get("from") not in PORTRAIT_FROM or item.get("frame") not in HERO_FRAMES:
            check.fail(f"{label}: from {item.get('from')!r} or frame {item.get('frame')!r} is not known")
        if ("art" in item) == ("tex" in item):
            check.fail(f"{label}: draws from neither or both of its art and a pool texture")
        elif "tex" in item and item["tex"] not in ids["texture"]:
            check.fail(f"{label}: texture {item['tex']!r} has no file")
        elif "art" in item and sources is not None:
            own = card if card in sources else alias.get(card)
            if item.get("from") in ("parent", "default") and own and item["art"] != own:
                check.fail(f"{label}: draws the art of {item['art']}, its own art is {own} (QA P2g R1)")
            elif item["art"] not in sources:
                check.fail(f"{label}: its art {item['art']} is not in the pack")
            elif item.get("textureSource") and sources[item["art"]] != item["textureSource"]:
                check.fail(f"{label}: the art is {sources[item['art']]}, the tile material shows "
                           f"{item['textureSource']}: build the scene again after the art")
    return len(portraits)


def check_history(check, entry: dict | None) -> int:
    """history.json: eight finite numbers a card (the crop of its whole and half tile), for cards of
    `standard/cards.json`, the pictures of `art` in the pack. Returns the number of cards."""
    if entry is None:
        return 0
    data = read_file(check, "scene.history", entry)
    document = json.loads(data) if data else {}
    if data is not None and document.get("version") != HISTORY_VERSION:
        check.fail(f"history version is {document.get('version')!r}, expected {HISTORY_VERSION}")
    cards_file = check.root / "standard" / "cards.json"
    cards = json.loads(cards_file.read_text(encoding="utf-8")) if cards_file.is_file() else {}
    crops = {("default", ""): document.get("default", []),
             **{(part, card): item for part in ("cards", "signature") for card, item in document.get(part, {}).items()}}
    if bad := [key for key, item in crops.items() if len(item) != 8 or not all(finite(v) for v in item)]:
        check.fail(f"scene.history: {len(bad)} crops are not eight finite numbers: {bad[:5]}")
    if unknown := sorted({card for _, card in crops if card} - set(cards)):
        check.fail(f"scene.history: {len(unknown)} cards are not in standard/cards.json: {unknown[:5]}")
    if absent := sorted(card for card, art in document.get("art", {}).items()
                        if card not in document.get("cards", {}) or not (check.root / "art" / f"{art}.webp").is_file()):
        check.fail(f"scene.history.art: {len(absent)} cards without a crop or their picture: {absent[:5]}")
    return len(document.get("cards", {}))


def check_signature(check, entry: dict | None, ids: dict[str, set[str]]) -> int:
    """signature.json: every card is of `standard/cards.json`, wears a listed frame and draws a picture of the pack;
    every frame's actors and shadow are in the scene; the pictures are the listed ones, lossy, of the listed size.
    Returns the number of cards."""
    if entry is None:
        return 0
    data = read_file(check, "scene.signature", entry)
    document = json.loads(data) if data else {}
    if data is not None and document.get("version") != SIGNATURE_VERSION:
        check.fail(f"signature version is {document.get('version')!r}, expected {SIGNATURE_VERSION}")
    cards_file = check.root / "standard" / "cards.json"
    known = json.loads(cards_file.read_text(encoding="utf-8")) if cards_file.is_file() else {}
    cards, frames = document.get("cards", {}), document.get("frames", {})
    if unknown := sorted(set(cards) - set(known)):
        check.fail(f"scene.signature: {len(unknown)} cards are not in standard/cards.json: {unknown[:5]}")
    if bad := sorted(c for c, item in cards.items() if str(item.get("frame")) not in frames
                     or len(item.get("st", [0] * 4)) != 4 or not all(finite(v) for v in item.get("st", []))):
        check.fail(f"scene.signature: {len(bad)} cards of an unknown frame or with a wrong st: {bad[:5]}")
    for frame, item in frames.items():
        if "hand" not in item or {item[part] for part in ("hand", "play") if part in item} - ids["actor"]:
            check.fail(f"scene.signature.frames.{frame}: its actors are not in the scene: {item}")
    shadows = {item["shadow"] for item in (*frames.values(), *cards.values()) if item.get("shadow")}
    if absent := sorted(shadows - ids["texture"]):
        check.fail(f"scene.signature: shadow textures without a file: {absent}")
    pattern, sizes = document.get("pattern", ""), document.get("sizes", {})
    drawn = {item.get("art", card) for card, item in cards.items()}
    files = {pattern.replace("{cardId}", card): sizes.get(card, document.get("size")) for card in drawn}
    folder = check.root / pattern.split("/", 1)[0]
    there = {f.relative_to(check.root).as_posix() for f in folder.iterdir()} if folder.is_dir() else set()
    if there != set(files):
        check.fail(f"scene.signature: {len(set(files) - there)} pictures are missing and {len(there - set(files))} "
                   f"unlisted: {sorted(there ^ set(files))[:5]}")
    if document.get("count") != len(files):
        check.fail(f"scene.signature.count is {document.get('count')}, its cards draw {len(files)} pictures")
    for file in sorted(there & set(files)):
        check.listed.add(file)
        with Image.open(check.root / file) as image:
            if [image.width, image.height] != files[file]:
                check.fail(f"{file} is {image.width}x{image.height}, expected {files[file]}")
    return len(cards)


def check_particles(check, entry: dict | None, ids: dict[str, set[str]],
                    textures: dict[str, dict]) -> tuple[dict, dict]:
    """particles.json: every effect's nodes, clips and FSMs exist; in every run (the default one and each variant)
    each system that plays and is drawn has a material with a known blend state and a texture, and a looping one a
    stop (a time, a hide, the stop event, or `hold`: the scene stops it); meshes are in the pool; sub-emitters and
    collision planes resolved; every length is finite. Returns the summary (effects, systems, the textures and meshes
    they use and their weight) and the effects."""
    if not entry:
        check.fail("scene.particles is missing")
        return {}, {}
    data = read_file(check, "scene.particles", entry)
    document = json.loads(data) if data else {}
    if data is not None and document.get("version") != PARTICLES_VERSION:
        check.fail(f"particles version is {document.get('version')!r}, expected {PARTICLES_VERSION}")
    used_textures, used_meshes = set(), set()
    systems = 0
    for key, effect in document.get("effects", {}).items():
        label = f"particles.effects.{key}"
        check_instance(check, label, effect, ids)
        materials = effect.get("materials", [])
        for material in materials:
            if material.get("id") not in ids["material"]:
                check.fail(f"{label}: material {material.get('id')!r} is not in scene.materials")
            if material.get("tex") is not None and material["tex"] not in ids["texture"]:
                check.fail(f"{label}: texture {material['tex']!r} of {material.get('name')} has no file")
        count = len(effect.get("systems", []))
        systems += count
        runs = [("", effect.get("systems", []), effect)]
        for name, variant in effect.get("variants", {}).items():
            timings = variant.get("systems", [])
            if len(timings) != count:
                check.fail(f"{label} variant {name}: {len(timings)} system timings for {count} systems")
                continue
            runs.append((f" (variant {name})", [run_system(s, t) for s, t in zip(effect["systems"], timings,
                                                                                    strict=True)], variant))
            for field in ("length", "span", "tail"):
                if field in variant and not finite(variant[field]):
                    check.fail(f"{label} variant {name}: {field} {variant[field]!r} is not a finite number")
        for system in effect.get("systems", []):
            check_structure(check, f"{label} {system.get('path')}", system, count, ids)
            used_meshes.update(m for m in (system.get("render", {}).get("mesh"),
                                           (system.get("shape") or {}).get("mesh")) if m)
        for suffix, run_systems, _ in runs:
            for system in run_systems:
                used_textures.update(check_run(check, f"{label} {system.get('path')}{suffix}", system, effect, ids))
        for trail in effect.get("trailRenderers", []):
            for index in trail.get("mats", []):
                if not 0 <= index < len(materials):
                    check.fail(f"{label} {trail.get('path')}: trail material {index} is not in the effect")
                elif materials[index].get("tex"):
                    used_textures.add(materials[index]["tex"])
        for name in ("length", "runLength", "span", "tail"):
            if name in effect and not finite(effect[name]):
                check.fail(f"{label}: {name} {effect[name]!r} is not a finite number")
    effects = document.get("effects", {})
    for key, item in document.get("supers", {}).items():
        # each prefab a super spell spawns is an exported effect (P2g): the scene plays the action from these
        for name, part in item.items():
            if isinstance(part, dict) and part.get("prefab") and part.get("effect") not in effects:
                check.fail(f"particles.supers.{key}.{name}: {part['prefab']} is not an effect of particles.json")
    sizes = [(check.root / textures[t]["file"]).stat().st_size for t in sorted(used_textures)
             if t in textures and (check.root / textures[t].get("file", "")).is_file()]
    return {
        "effects": len(document.get("effects", {})),
        "supers": len(document.get("supers", {})),
        "particleSystems": systems,
        "particleTextures": len(used_textures),
        "particleTextureBytes": sum(sizes),
        "particleMeshes": len(used_meshes),
        "particlesBytes": len(data or b""),
    }, document.get("effects", {})


RUN_FIELDS = ("playAt", "stopAt", "hideAt", "playOn", "stopOn", "stopFrom", "end")


def run_system(system: dict, timing: dict) -> dict:
    """A system as one variant runs it: its timing replaces the default run's (a variant lists only what is set)."""
    base = {k: v for k, v in system.items() if k not in RUN_FIELDS}
    return {**base, **timing, "render": {**system.get("render", {}), "visible": timing.get("visible")}}


def finite(value) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def check_structure(check, where: str, system: dict, count: int, ids: dict[str, set[str]]) -> None:
    """What does not depend on the run: the emitter mesh, sub-emitters, collision planes."""
    shape = system.get("shape") or {}
    if shape.get("type") in (6, 13, 14) and shape.get("mesh") not in ids["mesh"]:
        check.fail(f"{where}: emitter mesh {shape.get('mesh')!r} is not in scene.meshes")
    for sub in system.get("subs", []):
        if not 0 <= sub.get("sys", -1) < count:
            check.fail(f"{where}: sub-emitter {sub.get('path') or sub.get('sys')!r} is not a system of the effect")
    for plane in (system.get("collision") or {}).get("planes", []):
        if plane.get("path") is None:
            check.fail(f"{where}: collision plane {plane.get('missing')!r} is not a node of the effect")


def check_run(check, where: str, system: dict, effect: dict, ids: dict[str, set[str]]) -> set[str]:
    """Problems of one system in one run; returns the textures it draws with."""
    plays = system.get("playAt") is not None or bool(system.get("playOn")) or bool(system.get("subOnly"))
    render = system.get("render", {})
    materials = effect.get("materials", [])
    used = set()
    if plays and render.get("visible"):
        index = render.get("mat", -1)
        material = materials[index] if 0 <= index < len(materials) else None
        if material is None:
            check.fail(f"{where}: drawn without a material")
        else:
            if material.get("tex"):
                used.add(material["tex"])
            elif not material.get("white"):
                check.fail(f"{where}: material {material.get('name')} has no texture")
            if not material.get("src") or not material.get("dst"):
                check.fail(f"{where}: blend state of {material.get('shader')} is unknown")
        if render.get("mode") == 4 and render.get("mesh") not in ids["mesh"]:
            check.fail(f"{where}: particle mesh {render.get('mesh')!r} is not in scene.meshes")
    looping = system.get("main", {}).get("loop")
    stopped = system.get("stopAt") is not None or system.get("hideAt") is not None or system.get("stopOn")
    if plays and looping and not stopped and not effect.get("hold"):
        check.fail(f"{where}: looping system has no stop (FSM stop or hide, stop event, finish or hold)")
    if system.get("end") is not None and not finite(system["end"]):
        check.fail(f"{where}: end {system['end']!r} is not finite")
    return used
