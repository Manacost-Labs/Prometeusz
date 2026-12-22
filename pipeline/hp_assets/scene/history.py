"""The column of played cards at the left of the standard game (`scene/history.json`): how each card's portrait is cut
for its tile.

A tile is one of three prefabs (`actors."std.history.*"`), whose portrait is material 1 of the mesh. The code puts
there the material the card's CardDef names (`m_HistoryTileFullPortraitPath` for a whole tile, `...HalfPortraitPath`
for a half one, `...SignaturePortraitPath` for a signature card), shader `Custom/HistoryTilePortrait`:
uv' = ((uv + (_OffsetX, _OffsetY)) * _Scale) * _MainTex_ST.xy + _MainTex_ST.zw. Kept here multiplied out, four numbers
a tile: uv' = uv * (a, b) + (c, d). A card without a material keeps the prefab's (`default`) with its own portrait.
Where a tile stands and when it comes is code: `layout.code.history`, docs/assets.md "The history column".
"""

from __future__ import annotations

from pathlib import Path

from hp_assets.art import asset_guid, carddefs
from hp_assets.model import material_properties
from hp_assets.scene.export import MissingObject
from hp_assets.scene.portraits import ArtFiles, read_json
from hp_assets.scene.verify import HISTORY_VERSION, SCENE_VERSION
from hp_assets.standard import CARDS_FILE

TILE_SHADER = "Custom/HistoryTilePortrait"
TILES = {"full": "m_HistoryTileFullPortraitPath", "half": "m_HistoryTileHalfPortraitPath"}
SIGNATURE_TILES = {"full": "m_HistoryTileFullSignaturePortraitPath", "half": "m_HistoryTileHalfSignaturePortraitPath"}
DIGITS = 4  # of a 512-pixel portrait: a twentieth of a pixel


def crop(properties: dict) -> list[float]:
    """The four numbers of a tile material (`material_properties`)."""
    slot, floats = properties["textures"].get("_MainTex", {}), properties["floats"]
    scale = float(floats.get("_Scale", 1.0))
    shift = (float(floats.get("_OffsetX", 0.0)), float(floats.get("_OffsetY", 0.0)))
    size, offset = slot.get("scale", [1.0, 1.0]), slot.get("offset", [0.0, 0.0])
    return [round(v, DIGITS) + 0.0 for v in (
        *(scale * float(s) for s in size),
        *(shift[i] * scale * float(size[i]) + float(offset[i]) for i in (0, 1)))]


class TileMaterials:
    """The tile materials by their references (`<name>.mat:<guid>`), each read once: many cards share one."""

    def __init__(self, builder, asset) -> None:
        self.unity, self.asset = builder.unity, asset
        self.shader_name, self.guard = builder.shader_name, builder.guard
        self.known: dict[str, tuple | None] = {}

    def read(self, reference: str) -> tuple[list[float], object | None] | None:
        """(crop, the texture it names or None); None for a reference the client does not hold or another shader."""
        if reference not in self.known:
            self.guard()
            self.known[reference] = self._read(reference)
        return self.known[reference]

    def _read(self, reference: str) -> tuple | None:
        obj = self.asset(reference)
        if obj is None:
            return None
        tree = self.unity.tree(obj)
        shader = self.unity.deref(obj, tree["m_Shader"])
        if shader is None or self.shader_name(shader) != TILE_SHADER:
            return None
        texture = next((self.unity.deref(obj, env["m_Texture"])
                        for name, env in tree["m_SavedProperties"].get("m_TexEnvs", []) if name == "_MainTex"), None)
        return crop(material_properties(tree)), texture


def tile_crops(materials: TileMaterials, fields: dict[str, str], names: dict[str, str], default: list[float],
               same_picture) -> list[float] | None:
    """The eight numbers of a card (whole tile, half tile) by the CardDef fields `names`; None when neither tile has
    a material cut for the card's own picture (`same_picture(texture)`)."""
    result: list[float] = []
    found = False
    for kind, field in names.items():
        read = materials.read(fields[field]) if field in fields else None
        if read is None or not same_picture(read[1]):
            result += default[:4] if kind == "full" else default[4:]
            continue
        found = True
        result += read[0]
    return result if found else None


def history_json(builder, client, root: Path, asset, cache: Path | None = None) -> dict:
    """The `history.json` document for the standard cards of the pack (`standard/cards.json`); `asset` finds an object
    by its reference (`SoundReader.asset`)."""
    cards = read_json(root / CARDS_FILE)
    if not cards:
        raise MissingObject(f"{root / CARDS_FILE} is missing: the history tiles are cut for its cards; build the whole "
                            "pack (python -m hp_assets.build)")
    every = carddefs(client, cache, builder.guard)
    files = ArtFiles(root, read_json(root / "art-sources.json"),
                     {card: fields["m_PortraitTexturePath"] for card, fields in every.items()
                      if "m_PortraitTexturePath" in fields})
    materials = TileMaterials(builder, asset)
    default: list[float] = []
    for kind, reference in builder.spec["history"]["default"].items():
        rows = builder.index.by_name.get(("Material", reference))
        if not rows:
            raise MissingObject(f"history: material {reference} ({kind}) is not in the object index")
        tree = builder.unity.tree(builder.unity.get(rows[0].bundle, rows[0].path_id))
        default += crop(material_properties(tree))
    crops, signature, art, other = {}, {}, {}, 0
    for card in sorted(cards):
        fields = every.get(card)
        if not fields or "m_PortraitTexturePath" not in fields:
            continue
        own, held = cards[card].get("art"), set()

        def shown(texture, own=own, held=held) -> bool:
            """The texture is the card's art, or another file of the pack's art (kept in `held`)."""
            if texture is None:  # the code gives such a material the card's portrait
                return True
            guid = builder.unity.guid_of(texture)
            holder = files.by_guid.get(guid) if guid else files.by_name.get(builder.unity.name_of(texture))
            if holder is not None and holder != own:
                held.add(holder)
            return holder is not None

        if (numbers := tile_crops(materials, fields, TILES, default, shown)) is not None:
            crops[card] = numbers
            if len(held) == 1:
                art[card] = held.pop()
        elif any(field in fields for field in TILES.values()):
            other += 1
        if portrait := asset_guid(fields.get("m_SignaturePortraitTexturePath", "")):
            numbers = tile_crops(materials, fields, SIGNATURE_TILES, default,
                                 lambda t, g=portrait: t is None or builder.unity.guid_of(t) == g)
            if numbers is not None:
                signature[card] = numbers
    builder.log(f"  history: {len(crops)} of {len(cards)} standard cards have a tile cut of their own, {len(art)} of "
                f"another card's picture; {other} are cut for a picture the pack does not have (they take the "
                f"default); {len(signature)} signature tiles")
    return {"version": HISTORY_VERSION, "sceneVersion": SCENE_VERSION, "shader": TILE_SHADER, "default": default,
            "cards": crops, "art": art, "signature": signature}
