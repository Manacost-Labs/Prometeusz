"""Checks the pack's `scene` section: every file and its sha256, mesh binaries against their layout, and every id a
board, actor, spell, clip or FSM refers to."""

from __future__ import annotations

import io
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image

from hp_assets.manifest import sha256_hex, source_allowed

SCENE_VERSION = 1
CHANNEL_WIDTHS = {"pos": 3, "nrm": 3, "uv0": 2, "uv1": 2, "col": 4}
CAMERA_FIELDS = ("pos", "quat", "fov", "near", "far")
# The engine's built-in resources ship with the client too (Hearthstone_Data/Resources): the Quad mesh, for one.
BUILT_IN = re.compile(r"^(?:unity default resources|unity_builtin_extra):[^:]*$")


def read_file(root: Path, label: str, entry: dict, problems: list[str]) -> bytes | None:
    relative = entry.get("file", "")
    path = (root / relative).resolve()
    if not relative or not path.is_relative_to(root.resolve()) or not path.is_file():
        problems.append(f"{label}: file {relative!r} is missing")
        return None
    data = path.read_bytes()
    if entry.get("sha256") != sha256_hex(data):
        problems.append(f"{label}: sha256 of {relative} does not match")
    return data


def check_source(label: str, entry: dict, problems: list[str]) -> None:
    source = entry.get("source", "")
    if not source_allowed("scene", source) and not BUILT_IN.match(source):
        problems.append(f"{label}: source {entry.get('source')!r} is not a client object")


def check_image(texture: dict, data: bytes, problems: list[str]) -> None:
    label = f"scene texture {texture['id']}"
    try:
        with Image.open(io.BytesIO(data)) as image:
            size = image.size
    except (OSError, ValueError):
        problems.append(f"{label}: not an image")
        return
    if size != (texture.get("w"), texture.get("h")):
        problems.append(f"{label}: {size[0]}x{size[1]}, scene.json says {texture.get('w')}x{texture.get('h')}")


def check_mesh(root: Path, mesh: dict, problems: list[str]) -> None:
    label = f"scene mesh {mesh.get('id')}"
    check_source(label, mesh, problems)
    data = read_file(root, label, mesh, problems)
    if data is None:
        return
    count = mesh.get("vcount", 0)
    if "pos" not in mesh:
        problems.append(f"{label}: no positions")
    for channel, width in CHANNEL_WIDTHS.items():
        if channel not in mesh:
            continue
        offset, components = mesh[channel]
        if components != width or offset % 4 or offset + count * width * 4 > len(data):
            problems.append(f"{label}: channel {channel} {mesh[channel]} does not fit {len(data)} bytes")
    for number, (offset, length) in enumerate(mesh.get("sub", [])):
        if offset % 4 or offset + length * 4 > len(data):
            problems.append(f"{label}: submesh {number} [{offset}, {length}] does not fit {len(data)} bytes")
            continue
        indices = np.frombuffer(data, dtype="<u4", count=length, offset=offset)
        if length % 3 or (length and int(indices.max()) >= count):
            problems.append(f"{label}: submesh {number} has indices past {count} vertices or a broken triangle")


def check_instance(label: str, instance: dict, ids: dict[str, set[str]], problems: list[str]) -> None:
    transforms = instance.get("transforms", [])
    for index, transform in enumerate(transforms):
        if not -1 <= transform.get("parent", -1) < index:
            problems.append(f"{label} {transform.get('path')}: parent {transform.get('parent')} is not before it")
    if not instance.get("nodes") and not label.startswith("scene.spells."):  # an attack spell only drives states
        problems.append(f"{label}: no render nodes")
    for node in instance.get("nodes", []):
        where = f"{label} {node.get('path')}"
        if node.get("mesh") not in ids["mesh"]:
            problems.append(f"{where}: mesh {node.get('mesh')!r} is not in scene.meshes")
        for material in [*node.get("mats", []), *(node.get("premium") or [])]:
            if material is not None and material not in ids["material"]:
                problems.append(f"{where}: material {material!r} is not in scene.materials")
        if len(node.get("m", [])) != 16:
            problems.append(f"{where}: matrix is not 4x4")
        if not 0 <= node.get("t", -1) < len(transforms):
            problems.append(f"{where}: transform {node.get('t')} is out of range")
    for animation in instance.get("animations", []):
        for clip in animation.get("clips", []):
            if clip not in ids["clip"]:
                problems.append(f"{label} {animation.get('path')}: clip {clip!r} is not in clips.json")


def check_layout(layout: dict, problems: list[str]) -> None:
    camera = layout.get("camera", {})
    if absent := [f for f in CAMERA_FIELDS if f not in camera]:
        problems.append(f"scene layout camera lacks {absent}")
    zones = layout.get("zones", {})
    for zone in ("Zone_Friendly_Play", "Zone_Opposing_Play", "Zone_Friendly_Hero", "Zone_Opposing_Hero"):
        if zone not in zones:
            problems.append(f"scene layout has no zone {zone}")
    for name, zone in zones.items():
        if len(zone.get("world", {}).get("p", [])) != 3:
            problems.append(f"scene layout zone {name} has no world position")
    if not layout.get("code"):
        problems.append("scene layout has no code constants")


def check_scene(root: Path, section: dict | None) -> tuple[list[str], dict]:
    """(problems, summary) of the `scene` section; no section is a problem (the 3D player needs it)."""
    if not section:
        return ["scene section is missing"], {}
    problems: list[str] = []
    documents = {}
    for part in ("file", "layout", "clips", "fsm"):
        entry = section if part == "file" else section.get(part, {})
        data = read_file(root, f"scene.{part}", entry, problems)
        documents[part] = json.loads(data) if data else {}
    scene = documents["file"]
    if scene.get("version") != SCENE_VERSION:
        problems.append(f"scene version is {scene.get('version')!r}, expected {SCENE_VERSION}")
    textures = {t["id"]: t for t in scene.get("textures", [])}
    for texture in textures.values():
        check_source(f"scene texture {texture['id']}", texture, problems)
        if "file" in texture:
            data = read_file(root, f"scene texture {texture['id']}", texture, problems)
            if data is not None:
                check_image(texture, data, problems)
        elif "error" not in texture:
            problems.append(f"scene texture {texture['id']}: neither a file nor an error")
    for mesh in scene.get("meshes", []):
        check_mesh(root, mesh, problems)
    for material in scene.get("materials", []):
        check_source(f"scene material {material.get('id')}", material, problems)
        for slot, texture in material.get("tex", {}).items():
            if "file" not in textures.get(texture.get("tex"), {}):
                problems.append(f"scene material {material.get('id')} {slot}: texture {texture.get('tex')!r} "
                                "has no file")
    clips = documents["clips"].get("clips", {})
    ids = {
        "mesh": {m["id"] for m in scene.get("meshes", [])},
        "material": {m["id"] for m in scene.get("materials", [])},
        "clip": set(clips),
    }
    for group in ("boards", "actors", "spells"):
        if not scene.get(group):
            problems.append(f"scene has no {group}")
        for name, instance in scene.get(group, {}).items():
            check_instance(f"scene.{group}.{name}", instance, ids, problems)
    for name in ("tavern", "combat"):
        if name not in scene.get("boards", {}):
            problems.append(f"scene has no {name} board")
    for name, clip in clips.items():
        if clip.get("name") != name:
            problems.append(f"clip {name}: named {clip.get('name')!r} inside")
        if any(not curve.get("keys") for curve in clip.get("curves", [])):
            problems.append(f"clip {name}: a curve without keys")
    fsms = documents["fsm"].get("fsms", {})
    for spell, instance in scene.get("spells", {}).items():
        for path in instance.get("fsm", []):
            if path not in fsms:
                problems.append(f"scene.spells.{spell}: FSM {path!r} is not in fsm.json")
    check_layout(documents["layout"], problems)
    summary = {
        "sceneNodes": sum(len(i.get("nodes", [])) for g in ("boards", "actors", "spells")
                          for i in scene.get(g, {}).values()),
        "sceneMeshes": len(ids["mesh"]),
        "sceneMaterials": len(ids["material"]),
        "sceneTextures": len(textures),
        "clips": len(clips),
        "emptyClips": sum(1 for c in clips.values() if not c.get("curves") and not c.get("events")),
        "fsms": len(fsms),
    }
    return problems, summary
