"""Leaderboard tile portraits (`scene/portraits.json`): how each hero's art is framed in its leaderboard tile.

A hero's CardDef names the material its tile shows (`m_LeaderboardTileFullPortraitPath`, else
`m_HistoryTileFullPortraitPath`): shader `Custom/HistoryTilePortrait` on the hero's own portrait, framed by the
material's `_MainTex` scale/offset and its `_Scale`, `_OffsetX`, `_OffsetY`. The tile prefab's own portrait material
(`Hero/Unlit/Unlit_Texture` on a template) is what the code puts it in place of. Only asset data is read: CardDef fields
and material properties; the shader's arithmetic is in docs/assets.md (from its DXBC).
"""

from __future__ import annotations

import json
from pathlib import Path

from hp_assets.model import material_properties
from hp_assets.scene.clips import number
from hp_assets.scene.verify import PORTRAITS_VERSION, SCENE_VERSION

CARDDEF_BUNDLES = "carddef_*.unity3d"
# CardDef fields of the tile's material, the first one a card fills is it
TILE_FIELDS = (("leaderboard", "m_LeaderboardTileFullPortraitPath"), ("historyTile", "m_HistoryTileFullPortraitPath"))
TILE_SHADER = "Custom/HistoryTilePortrait"


def asset_name(path: str) -> str:
    """`HS21-104A_Leaderboard_Portrait.mat:<guid>` -> `HS21-104A_Leaderboard_Portrait`."""
    return path.split(":", 1)[0].rsplit(".", 1)[0]


def heroes_of(root: Path) -> set[str]:
    """The HERO cards of the pack's `cards.json` (heroes and their skins); none without the file."""
    file = root / "cards.json"
    if not file.is_file():
        return set()
    return {card for card, entry in json.loads(file.read_text(encoding="utf-8")).items() if entry["type"] == "HERO"}


def carddef_tiles(client, heroes: set[str], guard) -> dict[str, dict]:
    """Card id -> {field, material, portrait} for the heroes whose CardDef names a tile material."""
    found: dict[str, dict] = {}
    for bundle in client.bundles(CARDDEF_BUNDLES):
        guard()
        objects = client.load(bundle).objects
        names = {obj.path_id: obj.peek_name() for obj in objects if obj.type.name == "GameObject"}
        for obj in objects:
            if obj.type.name != "MonoBehaviour":
                continue
            tree = obj.read_typetree()
            card = names.get(tree.get("m_GameObject", {}).get("m_PathID"))
            if card not in heroes:
                continue
            for field, name in TILE_FIELDS:
                if tree.get(name):
                    found[card] = {"field": field, "material": asset_name(tree[name]),
                                   "portrait": asset_name(tree.get("m_PortraitTexturePath") or "")}
                    break
    return found


def tile_portrait(builder, card: str, tile: dict) -> dict:
    """One card's tile portrait: its material read through the scene's pool (a texture other than the card's own
    portrait goes into the pool, `tex`; the card's own is its `art`)."""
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
    if texture is None:  # 6 materials of 37.2 name no texture: the framing goes with the card's own art
        result.update(texture=None, art=card)
        return result
    name = builder.unity.name_of(texture)
    result["texture"] = name
    if name == tile["portrait"]:
        result["art"] = card
    else:
        entry = builder.pool.texture(texture)
        result["tex"] = entry["id"]
    return result


def portraits_json(builder, client, root: Path) -> dict:
    """The `portraits.json` document: every hero card of the pack's `cards.json` whose CardDef names a tile
    material."""
    heroes = heroes_of(root)
    tiles = carddef_tiles(client, heroes, builder.guard) if heroes else {}
    cards = {card: tile_portrait(builder, card, tiles[card]) for card in sorted(tiles)}
    builder.log(f"  portraits: {len(cards)} of {len(heroes)} hero cards, "
                f"{sum(1 for c in cards.values() if 'tex' in c)} with a texture of their own")
    return {"version": PORTRAITS_VERSION, "sceneVersion": SCENE_VERSION, "shader": TILE_SHADER, "cards": cards}
