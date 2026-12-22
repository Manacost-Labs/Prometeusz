"""The client's shaders as the scene needs them to repeat them in WebGL (P2j): `scene/shaders.json`.

Every shader a pool material names: its properties with their defaults, the tags of its first subshader (Queue,
RenderType; `Highlight`: an outline's silhouette draws only the parts whose shader has it) and the ShaderLab state of
each pass (blend, ZWrite, ZTest, Cull, colour mask, LightMode), from `Shader.m_ParsedForm` (asset data). The shaders
`shaders.toml` names get their formula as well, read from their DX11 programs and written in the pipeline's own
notation, with the SHA-256 of the programs it was read from: a client whose programs differ keeps the formula out
(`stale`), so the scene falls back to its own reading instead of a wrong one. Shaders only the client's code uses (the
silhouette's blur) are listed by name. No program, disassembly or code of the game goes into the pack or the
repository: digests, numbers and our formulas.
"""

from __future__ import annotations

import hashlib
import struct
import tomllib
from collections.abc import Callable
from pathlib import Path

import lz4.block

from hp_assets.scene.particles import BLEND_FACTORS, NO_COLOR_PASSES, _state_value

FORMULAS_FILE = Path(__file__).with_name("shaders.toml")
DX11 = 4  # ShaderCompilerPlatform.D3D11: the PC client's programs
PROPERTY_TYPES = ("color", "vector", "float", "range", "texture", "int")
COMPARE = ("Disabled", "Never", "Less", "Equal", "LessEqual", "Greater", "NotEqual", "GreaterEqual", "Always")
CULL = ("Off", "Front", "Back")
BLEND_OPS = ("Add", "Subtract", "ReverseSubtract", "Min", "Max")
FORMULA_FIELDS = ("used", "code", "keywords", "programs", "vertex", "fragment", "notes")

# The client's shader clock (its ShaderTime service, 37.2): `_ShaderTime` = seconds since start / 20, wrapped at
# 65535; 1 while shader animation is off.
CLOCK = {"name": "_ShaderTime", "perSecond": 0.05, "wrap": 65535, "off": 1}

# How the client renders the silhouette an outline's `_MainTex` holds (HighlightRender, 37.2; its numbers, not its
# code). Each step clears its target (R8, bilinear) to 0. `draw` renders the actor's enabled renderers whose material's
# shader has the `Highlight` tag (each such submesh) with that flat shader, through an orthographic camera whose half
# height is the plane's (`orthoHalf`) plus `ortho` times the render size (`clip`: times the clip size), at `scale` of
# the render size; `blit` runs a full-screen pass with `_MainTex` = `main` and `_BlendTex` = `blend`, `_BlurOffsets` =
# -`blur` on every axis. The last step writes the mask.
SILHOUETTE = {
    "size": 256,
    "plane": "the HighlightRender's renderer (Highlight_Card_Plane): the actor's root at identity rotation and unit "
             "scale, its bounds' x against the larger of its z and y (`depth`); the larger of the two gets 256 px, the "
             "other its share; orthoHalf = depth / 2",
    "camera": "view: the inverse of TRS(plane position + the overrides' offset, plane rotation * Euler(90, 180, 0), "
              "(1, 1, -1)); projection: Ortho(-h, h, -h, h, 1 - s, 1 + s), h the step's half height, s the plane's "
              "world scale x; one square projection for every step, whatever the target's aspect",
    "sizes": "renderSize and clipSize: the HighlightRender's m_SilouetteRenderSize and m_SilouetteClipSize (1 by "
             "default) unless a HighlightRenderOverrides gives them",
    "steps": [
        {"draw": "Custom/Unlit/Color/DarkGrey", "into": "a", "scale": 0.3, "ortho": -0.2},
        {"draw": "Custom/Unlit/Color/Grey", "into": "b", "scale": 0.3, "ortho": -0.25},
        {"blit": "Custom/Selection/HighlightMultiSampleBlend", "main": "a", "blend": "b", "into": "c", "scale": 0.3,
         "blur": 1.25},
        {"draw": "Custom/Unlit/Color/LightGrey", "into": "a", "scale": 0.5, "ortho": -0.01},
        {"blit": "Custom/Selection/HighlightMultiSampleBlend", "main": "c", "blend": "a", "into": "b", "scale": 0.5,
         "blur": 1.25},
        {"draw": "Custom/Unlit/Color/LightGrey", "into": "a", "scale": 1.0, "ortho": 0.05},
        {"blit": "Custom/Selection/HighlightMultiSampleBlend", "main": "b", "blend": "a", "into": "c", "scale": 1.0,
         "blur": 1.0},
        {"blit": "Custom/Selection/HighlightMultiSample", "main": "c", "into": "a", "scale": 1.0, "blur": 1.5},
        {"draw": "Custom/Unlit/Color/White", "into": "b", "scale": 0.92, "clip": 0.1},
        {"blit": "Custom/Selection/HighlightMaskBlend", "main": "a", "blend": "b", "into": "mask", "scale": 1.0,
         "blur": 0.8},
    ],
}


def load_formulas(path: Path = FORMULAS_FILE) -> dict[str, dict]:
    formulas = tomllib.loads(path.read_text(encoding="utf-8")).get("shaders", {})
    for name, entry in formulas.items():
        if unknown := set(entry) - set(FORMULA_FIELDS):
            raise ValueError(f"shaders.toml: unknown fields {sorted(unknown)} in {name}")
        if set(entry.get("programs", {})) != {"vertex", "fragment"} or not entry.get("fragment"):
            raise ValueError(f"shaders.toml: {name} needs programs.vertex, programs.fragment and a fragment")
    return formulas


def named(value: dict, names: tuple[str, ...]) -> str | dict | None:
    """A state value by name; one the shader reads from a material property: that property and its fixed value."""
    state = _state_value(value)

    def name_of(number) -> str | None:
        index = int(number) if isinstance(number, int | float) else -1
        return names[index] if 0 <= index < len(names) else None

    if state["prop"]:
        return {"prop": state["prop"], "else": name_of(state["val"])}
    return name_of(state["val"])


def switch(value: dict) -> bool | dict:
    state = _state_value(value)
    on = bool(state["val"])
    return {"prop": state["prop"], "else": on} if state["prop"] else on


def tags_of(item: dict) -> dict[str, str]:
    tags = (item.get("m_Tags") or {}).get("tags", [])
    return {str(key): str(value) for key, value in tags}


def pass_json(item: dict) -> dict:
    state = item["m_State"]
    target = state["rtBlend0"] if "rtBlend0" in state else state["rtBlend"][0]
    result = {
        "name": state.get("m_Name", ""),
        "lightMode": tags_of(state).get("LightMode", ""),
        "blend": {"src": named(target["srcBlend"], BLEND_FACTORS), "dst": named(target["destBlend"], BLEND_FACTORS),
                  "srcA": named(target["srcBlendAlpha"], BLEND_FACTORS),
                  "dstA": named(target["destBlendAlpha"], BLEND_FACTORS),
                  "op": named(target["blendOp"], BLEND_OPS),
                  "opA": named(target["blendOpAlpha"], BLEND_OPS) if "blendOpAlpha" in target else None},
        "colorMask": int(target["colMask"]["val"]) if "colMask" in target else None,  # bits: 8 R, 4 G, 2 B, 1 A
        "zWrite": switch(state["zWrite"]),
        "zTest": named(state["zTest"], COMPARE),
        "cull": named(state["culling"], CULL),
    }
    if item.get("m_Type", 0) != 0:  # a UsePass or GrabPass: kept by kind, the scene draws neither
        result["kind"] = item.get("m_Type")
    return result


def property_json(prop: dict) -> dict:
    kind = PROPERTY_TYPES[prop["m_Type"]] if 0 <= prop.get("m_Type", -1) < len(PROPERTY_TYPES) else "unknown"
    values = [prop.get(f"m_DefValue[{i}]", 0.0) for i in range(4)]
    entry: dict = {"name": prop["m_Name"], "type": kind}
    if kind in ("color", "vector"):
        entry["default"] = values
    elif kind == "range":
        entry["default"], entry["range"] = values[0], values[1:3]
    elif kind == "texture":
        texture = prop.get("m_DefTexture") or {}
        entry["default"] = texture.get("m_DefaultName", "")
        entry["dim"] = texture.get("m_TexDim", 2)
    else:
        entry["default"] = values[0]
    return entry


def form_json(tree: dict) -> dict:
    """Properties, tags and passes of a shader's parsed form (the first subshader: the one the PC client takes);
    `drawn` is the pass URP draws (the first that draws colour)."""
    form = tree.get("m_ParsedForm") or {}
    subshaders = form.get("m_SubShaders") or []
    result: dict = {"properties": [property_json(p) for p in (form.get("m_PropInfo") or {}).get("m_Props", [])]}
    if not subshaders:
        return {**result, "tags": {}, "passes": [], "drawn": None}
    passes = subshaders[0].get("m_Passes", [])
    kinds = [pass_json(p) for p in passes]
    # a shadow caster may have no LightMode tag (the card frames'): its colour mask is 0
    drawn = next((i for i, p in enumerate(kinds) if p["lightMode"] not in NO_COLOR_PASSES and p["colorMask"] != 0),
                 0 if passes else None)
    return {**result, "tags": tags_of(subshaders[0]), "passes": kinds, "drawn": drawn}


def platform_segments(tree: dict, platform: int = DX11) -> list[bytes] | None:
    """The decompressed blob segments of one platform's programs, None when the shader has none for it."""
    platforms = list(tree.get("platforms") or [])
    if platform not in platforms:
        return None
    at = platforms.index(platform)
    blob = bytes(tree.get("compressedBlob") or b"")

    def listed(values) -> list[int]:
        value = values[at]
        return list(value) if isinstance(value, list | tuple) else [value]

    offsets, packed, unpacked = (listed(tree[k]) for k in ("offsets", "compressedLengths", "decompressedLengths"))
    return [lz4.block.decompress(blob[o:o + c], uncompressed_size=u) for o, c, u in zip(offsets, packed, unpacked,
                                                                                         strict=True)]


def blob_entries(segments: list[bytes]) -> list[tuple[int, int, int]]:
    """(offset, length, segment) of each program in the blob: a count, then three ints an entry (Unity 2021.3 and
    later; two, offset and length in segment 0, before)."""
    head = segments[0]
    count = struct.unpack_from("<i", head, 0)[0]
    for width in (3, 2):
        if 4 + count * 4 * width > len(head):
            continue
        rows = [struct.unpack_from("<" + "i" * width, head, 4 + i * 4 * width) for i in range(count)]
        if all(r[0] >= 0 and r[1] > 0 and (width == 2 or 0 <= r[2] < len(segments))
               and r[0] + r[1] <= len(segments[r[2] if width == 3 else 0]) for r in rows):
            return [(r[0], r[1], r[2] if width == 3 else 0) for r in rows]
    raise ValueError("the shader's program blob has no readable entry table")


def dxbc_digest(chunk: bytes) -> str | None:
    """SHA-256 of the DXBC container inside one program entry (its size is in the container's header)."""
    at = chunk.find(b"DXBC")
    if at < 0 or at + 28 > len(chunk):
        return None
    size = struct.unpack_from("<I", chunk, at + 24)[0]
    return hashlib.sha256(chunk[at:at + size]).hexdigest()


def sub_programs(program: dict) -> list[dict]:
    """The variants of a pass's vertex or fragment program (`m_PlayerSubPrograms` per tier since 2021.2)."""
    found = []
    for item in program.get("m_PlayerSubPrograms") or program.get("m_SubPrograms") or []:
        found.extend(item if isinstance(item, list) else [item])
    return found


def programs_of(tree: dict, pass_index: int, keywords: list[str]) -> dict[str, str | None] | None:
    """SHA-256 of the DX11 vertex and fragment programs of one pass's variant (the keywords it is compiled with);
    None without DX11 programs."""
    segments = platform_segments(tree)
    if segments is None:
        return None
    entries = blob_entries(segments)
    form = tree["m_ParsedForm"]
    names = list(form.get("m_KeywordNames") or tree.get("m_KeywordNames") or [])
    item = form["m_SubShaders"][0]["m_Passes"][pass_index]
    result: dict[str, str | None] = {}
    for stage, key in (("vertex", "progVertex"), ("fragment", "progFragment")):
        result[stage] = None
        for sub in sub_programs(item.get(key) or {}):
            used = sorted(names[i] for i in sub.get("m_KeywordIndices", []) if 0 <= i < len(names))
            if used == sorted(keywords) and 0 <= sub["m_BlobIndex"] < len(entries):
                offset, length, segment = entries[sub["m_BlobIndex"]]
                result[stage] = dxbc_digest(segments[segment][offset:offset + length])
                break
    return result


def shader_entry(tree: dict, source: str, formula: dict | None, log: Callable[[str], None]) -> dict:
    """One shader of shaders.json: its parsed form, and with a formula the programs and, when they are the ones the
    formula was read from, the formula."""
    name = (tree.get("m_ParsedForm") or {}).get("m_Name", "")
    entry = {"source": source, **form_json(tree)}
    if formula is None:
        return entry
    if formula.get("code"):
        entry["code"] = formula["code"]
    if entry["drawn"] is None:
        entry["stale"] = {"why": "the shader has no pass", "read": formula["programs"]}
        log(f"Shaders: {name} has no pass; its formula is left out")
        return entry
    try:
        programs = programs_of(tree, entry["drawn"], formula.get("keywords", []))
    except (KeyError, IndexError, ValueError, TypeError, lz4.block.LZ4BlockError) as error:
        programs, why = None, f"{type(error).__name__}: {error}"
    else:
        why = "no DX11 program of that variant"
    entry["programs"] = programs
    if programs == formula["programs"]:
        entry["formula"] = {k: formula[k] for k in ("used", "keywords", "vertex", "fragment", "notes") if k in formula}
    else:
        entry["stale"] = {"why": why if not programs or None in programs.values() else
                          "the programs are not the ones the formula was read from", "read": formula["programs"]}
        log(f"Shaders: {name}'s programs are not the ones shaders.toml was read from: its formula is left out "
            "(read the programs again)")
    return entry


def shaders_json(unity, seen: dict[str, object], find: Callable[[str], object | None],
                 formulas: dict[str, dict] | None = None, log: Callable[[str], None] = print) -> dict:
    """shaders.json: the shaders the pool's materials name (`seen`: name -> the object a material points at) and those
    `shaders.toml` lists for the code (`find`: name -> object from the index)."""
    formulas = load_formulas() if formulas is None else formulas
    shaders: dict[str, dict] = {}
    missing: list[str] = []
    for name in sorted(set(seen) | {n for n, f in formulas.items() if f.get("code")}):
        obj = seen.get(name) or find(name)
        if obj is None:
            missing.append(name)
            continue
        shaders[name] = shader_entry(unity.tree(obj), f"{unity.bundle_of(obj)}:{name}", formulas.get(name), log)
    return {
        "clock": CLOCK,
        "silhouette": SILHOUETTE,
        "read": sorted(name for name, entry in shaders.items() if "formula" in entry),
        "stale": sorted(name for name, entry in shaders.items() if "stale" in entry),
        "unused": sorted(name for name in formulas if name not in shaders and name not in missing),
        "missing": missing,
        "shaders": shaders,
    }
