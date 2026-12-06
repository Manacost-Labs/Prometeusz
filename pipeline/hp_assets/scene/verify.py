"""Checks the pack's `scene` section: every file and its sha256, mesh binaries against their layout, and every id a
board, actor, spell, clip or FSM refers to.

`check` is the pack check of `hp_assets.verify` (`root`, `fail`, `listed`): every scene file is registered as listed,
so the pack's "unlisted file" rule covers `scene/` too.
"""

from __future__ import annotations

import fnmatch
import io
import json
import re

import numpy as np
from PIL import Image

from hp_assets.manifest import CLIENT_SOURCE, sha256_hex

SCENE_VERSION = 1
CHANNEL_WIDTHS = {"pos": 3, "nrm": 3, "uv0": 2, "uv1": 2, "col": 4}
CAMERA_FIELDS = ("pos", "quat", "fov", "near", "far")
PLAY_ZONES = ("Zone_Friendly_Play", "Zone_Opposing_Play", "Zone_Friendly_Hero", "Zone_Opposing_Hero")
# The engine's built-in resources ship with the client too (Hearthstone_Data/Resources): the Quad mesh, for one.
BUILT_IN = re.compile(r"^(?:unity default resources|unity_builtin_extra):[^:]+$")


def client_source(source: str) -> bool:
    return bool(CLIENT_SOURCE.match(source) or BUILT_IN.match(source))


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
        if "file" not in textures.get(texture.get("tex"), {}):
            check.fail(f"{label} {slot}: texture {texture.get('tex')!r} has no file")
    if material.get("missingTex"):
        check.fail(f"{label}: textures of {material['missingTex']} could not be read")


def check_instance(check, label: str, instance: dict, ids: dict[str, set[str]]) -> int:
    """Problems of one board, actor or spell; returns how many nodes have fewer materials than submeshes."""
    check_source(check, label, {"source": instance.get("source", "").split(", ")[0]})
    transforms = instance.get("transforms", [])
    for index, transform in enumerate(transforms):
        if not -1 <= transform.get("parent", -1) < index:
            check.fail(f"{label} {transform.get('path')}: parent {transform.get('parent')} is not before it")
    if not instance.get("nodes") and not label.startswith("scene.spells."):  # an attack spell only drives states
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
    for animation in instance.get("animations", []):
        for clip in [*animation.get("clips", []), animation.get("default")]:
            if clip is not None and clip not in ids["clip"]:
                check.fail(f"{label} {animation.get('path')}: clip {clip!r} is not in clips.json")
    for key in instance.get("fsm", []):
        if key not in ids["fsm"]:
            check.fail(f"{label}: FSM {key!r} is not in fsm.json")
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
        if clip.get("unbound"):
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


OWNER_PREFIX = {"boards": "board", "actors": "actor", "spells": "spell"}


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


def clip_split(scene: dict, clips: dict, fsms: dict) -> dict[str, dict[str, set[str]]]:
    """The clips of each Animator (`"<group>.<key>|<path>"`) and the rest of each instance's (legacy animations,
    behaviours, its FSMs: `"<group>.<key>"`), owners without clips left out: what `scene/clips/` holds."""
    split: dict[str, dict[str, set[str]]] = {"instances": {}, "animators": {}}
    for group, prefix in OWNER_PREFIX.items():
        for key, instance in sorted(scene.get(group, {}).items()):
            for animator in instance.get("animators", []):
                if ids := clip_ids(animator, clips):
                    split["animators"][f"{group}.{key}|{animator['path']}"] = ids
            own = [fsm for owner, fsm in fsms.items() if owner.startswith(f"{prefix}:{key}|")]
            rest = {name: value for name, value in instance.items() if name != "animators"}
            if ids := clip_ids([rest, own], clips):
                split["instances"][f"{group}.{key}"] = ids
    return split


def check_clip_files(check, entry: dict | None, clips: dict, scene: dict, fsms: dict) -> int:
    """`scene/clips/`: the index and each file it names, whose clips are those of clips.json, as listed, and an entry
    with every clip for each Animator and instance that plays some (review P2f m6). Returns the number of files (a
    pack built before P2f has none)."""
    if entry is None:
        return 0
    data = read_file(check, "scene.clipFiles", entry)
    index = json.loads(data) if data else {}
    expected = clip_split(scene, clips, fsms)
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
        "clip": set(clips),
        "fsm": set(fsms),
        "texture": {t for t, entry in textures.items() if "file" in entry},
        "materialTextures": {m["id"]: {slot["tex"] for slot in m.get("tex", {}).values()}
                             for m in scene.get("materials", [])},
    }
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
    empty, keyless = check_clips(check, clips)
    clip_files = check_clip_files(check, section.get("clipFiles"), clips, scene, fsms)
    check_fsms(check, fsms, scene)
    recheck = check_layout(check, documents["layout"], client_build)
    check_tile(check, documents["layout"], scene.get("actors", {}))
    animators = [a for g in ("boards", "actors", "spells") for i in scene.get(g, {}).values()
                 for a in i.get("animators", [])]
    states = [s for a in animators for layer in a.get("layers", []) for s in layer["states"]]
    return {
        "sceneNodes": sum(len(i.get("nodes", [])) for g in ("boards", "actors", "spells")
                          for i in scene.get(g, {}).values()),
        "sceneMeshes": len(ids["mesh"]),
        "sceneMaterials": len(ids["material"]),
        "sceneTextures": len(textures),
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
    }
