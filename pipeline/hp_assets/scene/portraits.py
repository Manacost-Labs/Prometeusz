"""Leaderboard tile portraits (`scene/portraits.json`): how each hero's art is framed in its leaderboard tile.

A hero's CardDef names the material its tile shows (`m_LeaderboardTileFullPortraitPath`, else
`m_HistoryTileFullPortraitPath`): shader `Custom/HistoryTilePortrait` on the hero's own portrait, framed by the
material's `_MainTex` scale/offset and its `_Scale`, `_OffsetX`, `_OffsetY`. The tile prefab's own portrait material
(`Hero/Unlit/Unlit_Texture` on a template) is what the code puts it in place of. Only asset data is read: CardDef fields
and material properties; the shader's arithmetic is in docs/assets.md (from its DXBC).
"""

from __future__ import annotations

import copy
import json
import time
from pathlib import Path

import numpy as np
from PIL import Image

from hp_assets.art import art_webp, asset_guid, carddefs, portrait_name
from hp_assets.manifest import webp_lossy
from hp_assets.model import material_properties
from hp_assets.scene.clips import number
from hp_assets.scene.export import MissingObject
from hp_assets.scene.verify import PORTRAITS_VERSION, SCENE_VERSION

# CardDef fields of the tile's material, the first one a card fills is it
TILE_FIELDS = (("leaderboard", "m_LeaderboardTileFullPortraitPath"), ("historyTile", "m_HistoryTileFullPortraitPath"))
TILE_SHADER = "Custom/HistoryTilePortrait"
# a hero card's rarity -> the hero frame actor it wears (`hero.frame`, `hero.frame.epic`, `hero.frame.legendary`):
# the video's EPIC skins wear Epic's gold edge and the FREE Blackthorn the Default's silver one (QA P2g Q1); the rule
# is the video's, not read from the client's code; RARE (none in the video) is taken as Default
FRAMES = {"EPIC": "epic", "LEGENDARY": "legendary"}


def read_json(file: Path) -> dict | None:
    return json.loads(file.read_text(encoding="utf-8")) if file.is_file() else None


def carddef_tiles(defs: dict[str, dict[str, str]], heroes: set[str]) -> dict[str, dict]:
    """Card id -> {portrait, field?, material?} for the heroes' CardDefs (`art.carddefs`): the portrait's reference
    (`<name>.<ext>:<guid>`), and the name of the tile material the first of `TILE_FIELDS` names."""
    found: dict[str, dict] = {}
    for card, fields in defs.items():
        if card not in heroes:
            continue
        entry = found[card] = {"portrait": fields.get("m_PortraitTexturePath", "")}
        for field, name in TILE_FIELDS:
            if name in fields:
                entry.update(field=field, material=portrait_name(fields[name]))
                break
    return found


class ArtFiles:
    """The pack's art as the art step wrote it: `art-sources.json` lists each file (`art/<card>.webp`) by the card
    that owns it and the texture it holds; a card sharing a portrait with another (a skin, the placeholder) draws
    that card's file, as the art step aliases it by the portrait's GUID. `references` (card -> its CardDef's portrait
    reference) gives the GUID of each client file: the art step names a file after the first card of its GUID."""

    def __init__(self, root: Path, sources: dict[str, str] | None, references: dict[str, str] | None = None) -> None:
        self.root, self.sources = root, sources
        self.by_name: dict[str, str] = {}
        self.by_guid: dict[str, str] = {}
        for card, label in sorted((sources or {}).items()):
            self.by_name.setdefault(label.rsplit(":", 1)[-1], card)
            if not label.startswith("hsjson:") and (guid := asset_guid((references or {}).get(card, ""))):
                self.by_guid.setdefault(guid, card)

    def of(self, card: str, portrait: str) -> str | None:
        """The card whose art file is `card`'s (`portrait`: its CardDef reference); None without one (no
        art-sources: the card itself)."""
        if self.sources is None or card in self.sources:
            return card
        guid = asset_guid(portrait)
        return self.by_guid.get(guid) if guid else self.by_name.get(portrait_name(portrait))

    def same_pixels(self, card: str, texture) -> bool:
        """Whether art/<card>.webp holds the texture's very pixels (the same texture in two bundles): the art step's
        lossy file is the art encoding of them, byte for byte (the same pixels give the same bytes); a lossless file
        (a pack built before P2h) holds them."""
        file = self.root / "art" / f"{card}.webp"
        if not file.is_file():
            return False
        data, image = file.read_bytes(), texture.read().image
        if webp_lossy(data):
            return data == art_webp(image)
        with Image.open(file) as art:
            mine = np.asarray(art.convert("RGBA"))
        theirs = np.asarray(image.convert("RGBA"))
        return mine.shape == theirs.shape and bool(np.array_equal(mine, theirs))


def tile_portrait(builder, card: str, tile: dict, files: ArtFiles) -> dict:
    """One card's tile portrait: its material read through the scene's pool. The texture the material points at is
    drawn from the pack's art when the art file is that very texture (`art-sources.json`: the same bundle and name, or
    a texture of the same name with the same pixels: two bundles can hold one texture, QA P2g), else it goes into the
    pool (`tex`)."""
    rows = builder.index.by_name.get(("Material", tile["material"])) or []
    if not rows:
        return {"from": tile["field"], "material": tile["material"], "error": "material is not in the object index"}
    obj = builder.unity.get(rows[0].bundle, rows[0].path_id)
    tree = builder.unity.tree(obj)
    props = material_properties(tree)
    shader = builder.unity.deref(obj, tree["m_Shader"])
    floats, slot = props["floats"], props["textures"].get("_MainTex", {})
    texture = None
    for name, env in tree["m_SavedProperties"].get("m_TexEnvs", []):
        if name == "_MainTex":
            texture = builder.unity.deref(obj, env["m_Texture"])
    result: dict = {
        "from": tile["field"], "material": tile["material"], "source": builder.unity.label(obj),
        "shader": builder.shader_name(shader) if shader is not None else None,
        "st": [number(float(v)) for v in [*slot.get("scale", [1.0, 1.0]), *slot.get("offset", [0.0, 0.0])]],
        "scale": number(float(floats.get("_Scale", 1.0))),
        "offset": [number(float(floats.get("_OffsetX", 0.0))), number(float(floats.get("_OffsetY", 0.0)))],
        "color": [number(float(v)) for v in props["colors"].get("_Color", [1.0, 1.0, 1.0, 1.0])],
    }
    own = files.of(card, tile["portrait"])
    if texture is None:  # 6 materials of 37.2 name no texture: the framing goes with the card's own art
        result.update(texture=None, textureSource=None, art=own)
        return result
    label, name = builder.unity.label(texture), builder.unity.name_of(texture)
    result.update(texture=name, textureSource=label)
    if files.sources is None:  # no art step to compare with: by the name, as the art step finds portraits
        if name == portrait_name(tile["portrait"]):
            result["art"] = own
            return result
    else:
        guid = builder.unity.guid_of(texture)
        holder = files.by_guid.get(guid) if guid else None
        if holder is None and not guid and files.sources.get(files.by_name.get(name, "")) == label:
            holder = files.by_name[name]  # a texture its bundle names no GUID for: by its bundle and name
        if holder is not None:
            result["art"] = holder
            return result
        holder = files.by_name.get(name)  # one texture of this name in two bundles, or another of the same name
        if holder is not None and files.same_pixels(holder, texture):
            result.update(art=holder, textureSource=files.sources[holder], materialTexture=label)
            return result
    result["tex"] = builder.pool.texture(texture)["id"]
    return result


def fallback(card: str, entry: dict, portraits: dict[str, dict], art: str | None) -> dict | None:
    """A hero card whose CardDef names no tile material (QA P2g Q5: 4 playable skins, Aranna's tokens, the
    placeholder, Bob's skins): its hero's tile (`parent`) when it draws the card's own art (a skin sharing its hero's
    portrait), else the card's own art at the mesh's UVs (`default`, no framing: the hero's framing is cut for another
    picture, QA P2g R1); none without art. The client's own fallback is code (not read)."""
    parent = entry.get("parent")
    if parent in portraits and (art is None or portraits[parent].get("art") == art):
        return {**copy.deepcopy(portraits[parent]), "from": "parent", "parent": parent}
    if art is None:
        return None
    return {"from": "default", "art": art, "st": [1.0, 1.0, 0.0, 0.0], "scale": 1.0, "offset": [0.0, 0.0],
            "color": [1.0, 1.0, 1.0, 1.0]}


def portraits_json(builder, client, root: Path, cache: Path | None = None) -> dict:
    """The `portraits.json` document: a tile portrait and a hero frame for every hero card of the pack's
    `cards.json` that has art. It reads `art-sources.json` of the pack: in the full build the scene step runs after
    the art step; the CardDefs come from `cache` when the art step read them."""
    cards = read_json(root / "cards.json") or {}
    heroes = {card for card, entry in cards.items() if entry["type"] == "HERO"}
    if heroes and not any("rarity" in cards[card] for card in heroes):  # review P2g m7: every frame would be default
        raise MissingObject(f"{root / 'cards.json'} has no rarity (built before P2g): the hero frames need it; build "
                            "the whole pack (python -m hp_assets.build), not the scene step alone")
    if not heroes:
        builder.log("  portraits: NO cards.json with heroes in the pack: no tile portraits (verify fails a pack "
                    "whose cards.json lists heroes and portraits.json does not)")
    started = time.monotonic()
    every = carddefs(client, cache, builder.guard) if heroes else {}  # the art step's: one read per client build
    scanned = time.monotonic() - started
    defs = carddef_tiles(every, heroes)
    files = ArtFiles(root, read_json(root / "art-sources.json"),
                     {card: fields["m_PortraitTexturePath"] for card, fields in every.items()
                      if "m_PortraitTexturePath" in fields})
    if files.sources is None:
        builder.log("  portraits: no art-sources.json: the art is matched to a tile's texture by its name only")
    result = {card: tile_portrait(builder, card, defs[card], files)
              for card in sorted(defs) if "material" in defs[card]}

    def depth(card: str) -> int:
        """How many heroes up a card's `parent` chain goes: a hero takes its fallback before its skins do, which may
        take it from the hero (review P2g n6)."""
        hops, parent = 0, cards[card].get("parent")
        while parent in heroes and hops < len(heroes):
            hops, parent = hops + 1, cards[parent].get("parent")
        return hops

    for card in sorted(heroes - set(result), key=lambda card: (depth(card), card)):
        art = files.of(card, defs.get(card, {}).get("portrait", ""))
        if (entry := fallback(card, cards[card], result, art)) is not None:
            result[card] = entry
    for card, entry in result.items():
        entry["frame"] = FRAMES.get(cards[card].get("rarity") or "", "default")
    builder.log(f"  portraits: {len(result)} of {len(heroes)} hero cards "
                f"({sum(1 for d in defs.values() if 'material' in d)} with a tile material of their own, "
                f"{sum(1 for c in result.values() if 'tex' in c)} drawn from a texture of their own); CardDefs read "
                f"in {scanned:.1f} s")
    return {"version": PORTRAITS_VERSION, "sceneVersion": SCENE_VERSION, "shader": TILE_SHADER,
            "cards": dict(sorted(result.items()))}
