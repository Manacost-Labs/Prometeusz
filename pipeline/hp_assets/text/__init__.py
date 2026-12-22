"""Pictures of the scene's strings drawn with the client's font: `text/<lang>/<key>.webp` and the manifest's `text`.

The client draws hero names, the hero choice texts, the end screen places and the armor and health numbers with
`UberText`, a text mesh of its own that the scene section exports as fields only. Each string is drawn here for its
`UberText` (font, size, colours, outline, box, wrapping) in each language, with the font the client uses in that
language: the `UberText`'s own, or the language's `FontDefinition` of that name (ruRU: Benguiat for Belwe). The font
bytes stay in memory: no font file and no glyph atlas is written (legal report L-B2), only these strings.

Two numbers are measured on the owner's video, not read from the client's code: `EM_SCALE` (an em in the `UberText`'s
local units per font size x character size: the hero names wrap where the video wraps them) and `OUTLINE_EM` (an
outline width in em per unit of `m_OutlineSize`); `OUTLINE_FIT` corrects it for a style the video outlines thinner.
"""

from __future__ import annotations

import io
import itertools
import json
import math
import struct
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field, replace
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from hp_assets.manifest import remove_unlisted, sha256_hex, write_if_changed

PATTERN = "text/{lang}/{key}.webp"
LOCALES = {"ru": "ruRU", "en": "enUS"}  # the player's language -> the client's locale
LOCALE_IDS = {"enUS": 0, "ruRU": 7}  # Blizzard.T5.Localization.Locale, for UberText.m_LocaleAdjustments
EM_SCALE = 0.001
OUTLINE_EM = 0.032
# style -> (factor on its outline width, why): a style whose outline on the video is not m_OutlineSize x OUTLINE_EM.
OUTLINE_FIT = {
    "armor": (0.53, "measured on the video (QA P2g Q4): the hero choice's armor 12 at 0:03, the stem of the 1: outline "
                    "/ stem 0.332 by the half-level width, 0.337 by the dip's area, against 0.62-0.63 of the raster at "
                    "OUTLINE_EM (6.55 px of outline on a 10.4 px stem); QA's repeat measures the hero choice thinner "
                    "(about 0.44) and accepts 0.53 for the tavern's armor"),
    "health": (0.55, "measured on the video (QA P2g R2): our hero's health 30 at 20.5 s, the 0: 0.51 by its right "
                     "stroke on free background, 0.59 by its whole outline (its left side runs into the 3's outline, "
                     "where an earlier measure read 0.68)"),
}
FIT_STEPS = 40  # bisection steps of the scale a block is fitted into its box with

# style -> (scene section, instance key, UberText node path, pixels per em)
STYLES = {
    "heroName": ("actors", "hero.choice", "Bacon_Leaderboard_Hero/RootObject/NameUberText", 64),
    "bannerHeadline": ("actors", "hero.choice.banner", "Mulligan_Banner_Choose/BannerBacon/Banner/HeadlineText", 96),
    "bannerCaption": ("actors", "hero.choice.banner", "Mulligan_Banner_Choose/BannerBacon/Banner/CaptionText", 64),
    "rerollButton": ("actors", "hero.choice.reroll", "Button_Framed_Bacon_Reroll/ButtonFramed/Button/ButtonText", 64),
    "confirmButton": ("actors", "hero.choice.confirm",
                      "MulliganManager/ConfirmButton/BlueButtonContainer/Button_text", 64),
    "placeBanner": ("actors", "place.screen", "BaconTwoScoop/TwoScoop/Root/VictoryBanner/VictoryText", 96),
    "armor": ("spells", "hero.armor", "Hero_Armor/Armor/ArmorText", 64),
    "health": ("actors", "hero", "Card_Play_Bacon_Hero/RootObject/HealthObject/HealthUberText", 64),
    "phaseRecruit": ("actors", "phase.banner",
                     "BaconTurnIndicator/RootObject/Shop/RecruitCurvedText/Recruit_bottom_text", 96),
    "phaseCombat": ("actors", "phase.banner", "BaconTurnIndicator/RootObject/Combat/Combat_text", 96),
    "choiceHeadline": ("actors", "choice.banner", "Mulligan_Banner_Choose/BannerMulligan/HeadlineText", 96),
    "hideButton": ("actors", "choice.hide", "MulliganButton/Button_FloatyButton/UberText", 64),
    "endTurnButton": ("actors", "end.turn.button", "EndTurnButton/ButtonContainer/ButtonMesh/MyTurnText", 64),
    # P2l, the standard game: the end turn button as the prefab draws it (END TURN in black, no outline) and its
    # waiting side (ENEMY TURN), "Your Turn" (three layers rendered into the indicator's texture), the end screens'
    # banners, the Fatigue card, the mulligan banner's caption, "Secret!" on the banner of a revealed secret (three
    # layers as "Your Turn"; every class's banner has the same three)
    "endTurnStandard": ("actors", "end.turn.button", "EndTurnButton/ButtonContainer/ButtonMesh/MyTurnText", 64),
    "endTurnWaiting": ("actors", "end.turn.button", "EndTurnButton/ButtonContainer/ButtonMesh/WaitingText", 64),
    "yourTurnBottom": ("actors", "std.turn", "TurnIndicator/Bottom", 96),
    "yourTurnMiddle": ("actors", "std.turn", "TurnIndicator/Middle", 96),
    "yourTurnTop": ("actors", "std.turn", "TurnIndicator/Top", 96),
    "victoryBanner": ("actors", "std.victory", "VictoryTwoScoop/TwoScoop/VictoryBanner/VictoryText", 96),
    "defeatBanner": ("actors", "std.defeat", "DefeatTwoScoop/TwoScoop/DefeatWoodBanner/DefeatText", 96),
    "fatigueName": ("actors", "std.fatigue", "Card_Hand_Fatigue/RootObject/NameUberText", 64),
    "fatigueText": ("actors", "std.fatigue", "Card_Hand_Fatigue/RootObject/PowersUberText", 64),
    "secretBottom": ("effects", "std.secret.banner.mage", "Secret_Banner_Mage/Root/UberText/Bottom", 96),
    "secretMiddle": ("effects", "std.secret.banner.mage", "Secret_Banner_Mage/Root/UberText/Middle", 96),
    "secretTop": ("effects", "std.secret.banner.mage", "Secret_Banner_Mage/Root/UberText/Top", 96),
    "choiceCaption": ("actors", "choice.banner", "Mulligan_Banner_Choose/BannerMulligan/CaptionText", 64),
}
# UberText fields the code sets at run time, taken from the video where the prefab says otherwise.
WHITE, BLACK = {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0}, {"r": 0.0, "g": 0.0, "b": 0.0, "a": 1.0}
OVERRIDES = {
    "hideButton": ({"m_TextColor": WHITE},
                   "the prefab keeps the text clear (alpha 0) until the code shows the button; the video's Hide is "
                   "white (2:54)"),
    "endTurnButton": ({"m_TextColor": WHITE, "m_Outline": 1, "m_OutlineColor": BLACK},
                      "the prefab's END TURN is black without an outline; the video's Combat plate is white with a "
                      "black outline (0:14)"),
}
# key -> (style, client string tag)
CLIENT_STRINGS = {
    "heroChoice.title": ("bannerHeadline", "GAMEPLAY_BACON_MULLIGAN_CHOOSE_HERO_BANNER"),
    "heroChoice.reroll": ("rerollButton", "GLUE_BACON_REROLL"),
    "heroChoice.confirm": ("confirmButton", "GLOBAL_CONFIRM"),
    **{f"place.{n}": ("placeBanner", f"GAMEPLAY_END_OF_GAME_PLACE_{n}") for n in range(1, 9)},
    "phase.recruit": ("phaseRecruit", "GAMEPLAY_BACON_SHOP_PHASE_NAME"),
    "phase.combat": ("phaseCombat", "GAMEPLAY_BACON_COMBAT_PHASE_NAME"),
    "choice.title": ("choiceHeadline", "GAMEPLAY_CHOOSE_ONE"),
    "choice.hide": ("hideButton", "GLOBAL_HIDE"),
    "choice.show": ("hideButton", "GLOBAL_SHOW"),
    "endTurn.recruit": ("endTurnButton", "GAMEPLAY_BACON_SHOP_END_TURN_BUTTON_TEXT"),
    "endTurn.combat": ("endTurnButton", "GAMEPLAY_BACON_COMBAT_END_TURN_BUTTON_TEXT"),
    # P2l, the standard game
    "endTurn.end": ("endTurnStandard", "GAMEPLAY_END_TURN"),
    "endTurn.enemy": ("endTurnWaiting", "GAMEPLAY_ENEMY_TURN"),
    "turn.yours.bottom": ("yourTurnBottom", "GAMEPLAY_YOUR_TURN"),
    "turn.yours.middle": ("yourTurnMiddle", "GAMEPLAY_YOUR_TURN"),
    "turn.yours.top": ("yourTurnTop", "GAMEPLAY_YOUR_TURN"),
    "secret.bottom": ("secretBottom", "GAMEPLAY_SECRET_BANNER_TITLE"),
    "secret.middle": ("secretMiddle", "GAMEPLAY_SECRET_BANNER_TITLE"),
    "secret.top": ("secretTop", "GAMEPLAY_SECRET_BANNER_TITLE"),
    "victory": ("victoryBanner", "GAMEPLAY_END_OF_GAME_VICTORY"),
    "defeat": ("defeatBanner", "GAMEPLAY_END_OF_GAME_DEFEAT"),
    "fatigue.title": ("fatigueName", "GAMEPLAY_FATIGUE_TITLE"),
    "mulligan.title": ("choiceHeadline", "GAMEPLAY_MULLIGAN_STARTING_HAND"),
    "mulligan.subtitle": ("choiceCaption", "GAMEPLAY_MULLIGAN_SUBTITLE"),
}
# P2l: key prefix -> (style, client string tag, values): one picture per value, the string's `{0}` replaced by it
# (the Fatigue card's damage: GAMEPLAY_FATIGUE_TEXT "Out of cards! Take {0} damage.").
FORMATTED = {"fatigue.text": ("fatigueText", "GAMEPLAY_FATIGUE_TEXT", range(1, 31))}
NUMBERS = {"armor": range(100), "health": range(100)}
# The lobby's minion types under the hero choice's headline (the owner: minion types, not tribes; P2i): a picture for
# every LOBBY_TYPES of the Battlegrounds types, keyed by their race names in alphabetical order, as the replay's
# summary.tribes names them. MINION_TYPE_TAGS: each type's plural name (the client's GameStrings race map, 37.2).
MINION_TYPES_KEY = "heroChoice.minionTypes"
MINION_TYPES_STYLE = "bannerCaption"
LOBBY_TYPES = 5
MINION_TYPE_TAGS = {
    "ABERRATION": "GLOBAL_RACE_ABERRATION_BATTLEGROUNDS", "BEAST": "GLOBAL_RACE_PET_BATTLEGROUNDS",
    "DEMON": "GLOBAL_RACE_DEMON_BATTLEGROUNDS", "DRAGON": "GLOBAL_RACE_DRAGON_BATTLEGROUNDS",
    "ELEMENTAL": "GLOBAL_RACE_ELEMENTAL_BATTLEGROUNDS", "MECHANICAL": "GLOBAL_RACE_MECHANICAL_BATTLEGROUNDS",
    "MURLOC": "GLOBAL_RACE_MURLOC_BATTLEGROUNDS", "NAGA": "GLOBAL_RACE_NAGA_BATTLEGROUNDS",
    "PIRATE": "GLOBAL_RACE_PIRATE_BATTLEGROUNDS", "QUILBOAR": "GLOBAL_RACE_QUILBOARS_BATTLEGROUNDS",
    "UNDEAD": "GLOBAL_RACE_UNDEAD_BATTLEGROUNDS",
}
HERO_STYLE = "heroName"
# Lossless; method 2 writes a string in 10 ms against 0.8 s for method 6, 2 % larger (measured 06.12).
ENCODING = {"format": "webp", "lossless": True, "quality": 80, "method": 2}


class TextError(Exception):
    """The client lacks a string, a font or an `UberText` the section needs: the pack keeps the text it had."""


def cmap_chars(data: bytes) -> frozenset[int]:
    """Code points a TrueType/OpenType font maps (its `cmap` subtables of format 4 and 12)."""
    if data[:4] == b"ttcf":
        data = data[struct.unpack_from(">I", data, 12)[0]:]
    tables = struct.unpack_from(">H", data, 4)[0]
    cmap = next((struct.unpack_from(">I", data, 12 + 16 * i + 8)[0] for i in range(tables)
                 if data[12 + 16 * i:16 + 16 * i] == b"cmap"), None)
    if cmap is None:
        return frozenset()
    chars: set[int] = set()
    for i in range(struct.unpack_from(">H", data, cmap + 2)[0]):
        start = cmap + struct.unpack_from(">I", data, cmap + 4 + 8 * i + 4)[0]
        fmt = struct.unpack_from(">H", data, start)[0]
        if fmt == 4:
            segments = struct.unpack_from(">H", data, start + 6)[0] // 2
            ends = struct.unpack_from(f">{segments}H", data, start + 14)
            starts = struct.unpack_from(f">{segments}H", data, start + 16 + 2 * segments)
            deltas = struct.unpack_from(f">{segments}h", data, start + 16 + 4 * segments)
            ranges = start + 16 + 6 * segments
            offsets = struct.unpack_from(f">{segments}H", data, ranges)
            for s, (begin, end, delta, offset) in enumerate(zip(starts, ends, deltas, offsets, strict=True)):
                for code in range(begin, min(end, 0xFFFE) + 1):
                    if offset:
                        glyph = struct.unpack_from(">H", data, ranges + 2 * s + offset + 2 * (code - begin))[0]
                        glyph = (glyph + delta) & 0xFFFF if glyph else 0
                    else:
                        glyph = (code + delta) & 0xFFFF
                    if glyph:
                        chars.add(code)
        elif fmt == 12:
            for g in range(struct.unpack_from(">I", data, start + 12)[0]):
                begin, end, _ = struct.unpack_from(">III", data, start + 16 + 12 * g)
                chars.update(range(begin, end + 1))
    return frozenset(chars)


@dataclass
class Face:
    """One font of the client: its bytes (memory only), the code points it maps and Unity's metrics in em."""

    source: str  # <bundle>:<Font>
    data: bytes = field(repr=False)
    line_spacing: float  # Font.m_LineSpacing / m_FontSize
    ascent: float  # Font.m_Ascent / m_FontSize
    chars: frozenset[int] = field(init=False, repr=False)
    _sizes: dict[int, ImageFont.FreeTypeFont] = field(init=False, default_factory=dict, repr=False)

    def __post_init__(self) -> None:
        self.chars = cmap_chars(self.data)

    def at(self, px: int) -> ImageFont.FreeTypeFont:
        if px not in self._sizes:
            self._sizes[px] = ImageFont.truetype(io.BytesIO(self.data), px)
        return self._sizes[px]


@dataclass
class Chain:
    """A font with its Unity fallbacks and the `FontDefinition` modifiers of the language (1.0 without one)."""

    faces: list[Face]
    size: float = 1.0  # m_FontSizeModifier x m_CharacterSizeModifier
    line: float = 1.0  # m_LineSpaceModifier
    outline: float = 1.0  # m_OutlineModifier

    def face(self, char: str) -> Face | None:
        return next((f for f in self.faces if ord(char) in f.chars), None)

    def runs(self, line: str, missing: set[str]) -> list[tuple[Face, str]]:
        """The line cut where the font that draws it changes; a character no font has is left out (`missing`)."""
        runs: list[tuple[Face, str]] = []
        for char in line:
            face = self.face(char)
            if face is None:
                if not char.isspace():
                    missing.add(char)
                    continue
                face = self.faces[0]
            if runs and runs[-1][0] is face:
                runs[-1] = (face, runs[-1][1] + char)
            else:
                runs.append((face, char))
        return runs


@dataclass(frozen=True)
class Style:
    """What one `UberText` says about its text, with the language's adjustments applied."""

    name: str
    uber: tuple[str, str, str]  # scene section, key, node path
    px: int
    em: float  # local units per em
    box: tuple[float, float]
    wrap: bool
    fit: bool
    line_spacing: float  # UberText.m_LineSpacing
    align: int
    anchor: int
    fill: tuple[float, float, float, float]
    outline: tuple[float, float, float, float] | None
    outline_width: float  # em
    shadow: dict | None  # color, offset [x, y] em, blur em


def color(value: dict) -> tuple[float, float, float, float]:
    return tuple(round(float(value.get(c, 0.0)), 6) for c in "rgba")


def style_of(name: str, fields: dict, locale: str, uber: tuple[str, str, str], px: int) -> Style:
    """The style of one `UberText` (its `fields` in scene.json) in `locale`: `m_LocaleAdjustments` of that locale
    change the font size, line spacing, outline and box (other adjustment fields are not applied)."""
    font_size, line_spacing = float(fields["m_FontSize"]), float(fields.get("m_LineSpacing", 1.0))
    outline_size, box = float(fields.get("m_OutlineSize", 0.0)), (float(fields["m_Width"]), float(fields["m_Height"]))
    adjustments = (fields.get("m_LocalizedSettings") or {}).get("m_LocaleAdjustments") or []
    for adjust in adjustments if isinstance(adjustments, list) else []:
        if isinstance(adjust, dict) and adjust.get("m_Locale") == LOCALE_IDS.get(locale):
            font_size *= float(adjust.get("m_FontSizeModifier", 1.0))
            line_spacing *= float(adjust.get("m_LineSpaceModifier", 1.0))
            outline_size *= float(adjust.get("m_OutlineModifier", 1.0))
            box = (float(adjust.get("m_Width") or box[0]), float(adjust.get("m_Height") or box[1]))
    shadow = None
    if fields.get("m_Shadow"):
        shadow = {"color": list(color(fields.get("m_ShadowColor", {}))),
                  "offset": [0.0, round(float(fields.get("m_ShadowOffset", 0.0)) * OUTLINE_EM, 6)],
                  "blur": round(float(fields.get("m_ShadowBlur", 0.0)) * OUTLINE_EM, 6)}
    return Style(
        name=name, uber=uber, px=px, em=font_size * float(fields["m_CharacterSize"]) * EM_SCALE, box=box,
        wrap=bool(fields.get("m_WordWrap")), fit=bool(fields.get("m_ResizeToFit")), line_spacing=line_spacing,
        align=int(fields.get("m_Alignment", 1)), anchor=int(fields.get("m_Anchor", 1)),
        fill=color(fields.get("m_TextColor", {})),
        outline=color(fields.get("m_OutlineColor", {})) if fields.get("m_Outline") else None,
        outline_width=outline_size * OUTLINE_EM if fields.get("m_Outline") else 0.0, shadow=shadow)


@dataclass(frozen=True)
class Layout:
    lines: list[str]
    scale: float  # of the em, from `fit`
    width: float  # em, the widest line's advance
    height: float  # em, lines x line height


def advance(line: str, chain: Chain, missing: set[str]) -> float:
    """The line's advance in em."""
    return sum(face.at(1000).getlength(run) for face, run in chain.runs(line, missing)) / 1000


def wrap(text: str, width: float | None, chain: Chain, missing: set[str]) -> list[str]:
    """Hard breaks kept; with `width` (em) words go to the next line where a line would be wider."""
    lines: list[str] = []
    for paragraph in text.split("\n"):
        if width is None:
            lines.append(paragraph)
            continue
        line = ""
        for word in paragraph.split(" "):
            candidate = f"{line} {word}" if line else word
            if line and advance(candidate, chain, missing) > width:
                lines.append(line)
                line = word
            else:
                line = candidate
        lines.append(line)
    return lines


def layout(text: str, style: Style, chain: Chain, missing: set[str]) -> Layout:
    """The text wrapped in the style's box and, with `fit`, scaled down until the block fits the box."""
    em = style.em * chain.size
    line_height = chain.faces[0].line_spacing * style.line_spacing * chain.line

    def at(scale: float) -> Layout:
        lines = wrap(text, style.box[0] / (em * scale) if style.wrap else None, chain, missing)
        return Layout(lines, scale, max(advance(line, chain, missing) for line in lines), len(lines) * line_height)

    def fits(block: Layout) -> bool:
        unit = em * block.scale
        return block.width * unit <= style.box[0] + 1e-9 and block.height * unit <= style.box[1] + 1e-9

    whole = at(1.0)
    if not style.fit or fits(whole):
        return whole
    low, high = 0.0, 1.0
    best = None
    for _ in range(FIT_STEPS):
        middle = (low + high) / 2
        block = at(middle)
        if fits(block):
            low, best = middle, block
        else:
            high = middle
    return best or at(high)


def text_webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", lossless=True, quality=ENCODING["quality"], method=ENCODING["method"], exact=True)
    return buffer.getvalue()


def rgba8(value: Iterable[float]) -> tuple[int, ...]:
    return tuple(max(0, min(255, round(c * 255))) for c in value)


@dataclass(frozen=True)
class Picture:
    image: Image.Image
    pad: int
    baseline: int


def draw(block: Layout, style: Style, chain: Chain, missing: set[str]) -> Picture:
    """The block at `style.px` per em: outline (and shadow) under the fill, `pad` pixels around the block on every side
    (the larger of what the outline, the shadow and the glyphs' overhang need)."""
    px = style.px
    line_px = chain.faces[0].line_spacing * style.line_spacing * chain.line * px
    ascent = chain.faces[0].ascent * px
    stroke = style.outline_width * chain.outline * px
    margin = math.ceil(stroke + px)  # room for overhang, measured below
    width, height = math.ceil(block.width * px), math.ceil(block.height * px)
    size = (width + 2 * margin, height + 2 * margin)
    shape = Image.new("L", size, 0)  # glyphs with their outline
    fill = Image.new("L", size, 0)
    shape_draw, fill_draw = ImageDraw.Draw(shape), ImageDraw.Draw(fill)
    for index, line in enumerate(block.lines):
        runs = chain.runs(line, missing)
        line_width = sum(face.at(px).getlength(run) for face, run in runs)
        x = margin + (width - line_width) * style.align / 2  # UberText alignment: 0 left, 1 centre, 2 right
        y = margin + index * line_px + ascent
        for face, run in runs:
            font = face.at(px)
            if stroke > 0:
                shape_draw.text((x, y), run, font=font, fill=255, anchor="ls", stroke_width=stroke, stroke_fill=255)
            else:
                shape_draw.text((x, y), run, font=font, fill=255, anchor="ls")
            fill_draw.text((x, y), run, font=font, fill=255, anchor="ls")
            x += font.getlength(run)
    layers = []
    if style.shadow:
        dx, dy = (round(v * px) for v in style.shadow["offset"])
        blur = style.shadow["blur"] * px
        shadow = Image.new("L", size, 0)
        shadow.paste(shape, (dx, dy))
        if blur > 0:
            shadow = shadow.filter(ImageFilter.GaussianBlur(blur))
        layers.append((shadow, style.shadow["color"]))
    if stroke > 0 and style.outline is not None:
        layers.append((shape, style.outline))
    layers.append((fill, style.fill))
    picture = Image.new("RGBA", size, (0, 0, 0, 0))
    for mask, rgba in layers:
        r, g, b, a = rgba8(rgba)
        layer = Image.new("RGBA", size, (r, g, b, 0))
        layer.putalpha(mask.point(lambda v, a=a: v * a // 255))
        picture.alpha_composite(layer)
    box = picture.getbbox(alpha_only=True) or (margin, margin, margin + width, margin + height)
    pad = max(margin - box[0], margin - box[1], box[2] - margin - width, box[3] - margin - height, 0) + 1
    cut = margin - pad
    picture = picture.crop((cut, cut, size[0] - cut, size[1] - cut))
    return Picture(picture, pad, round(pad + ascent))


def entry(text: str, block: Layout, style: Style, chain: Chain, picture: Picture, file: str, data: bytes) -> dict:
    em = style.em * chain.size * block.scale
    unit = em / style.px
    return {"text": text, "lines": block.lines, "file": file, "w": picture.image.width, "h": picture.image.height,
            "sha256": sha256_hex(data), "pad": picture.pad, "baseline": picture.baseline,
            "size": [round(picture.image.width * unit, 5), round(picture.image.height * unit, 5)],
            "block": [round(block.width * em, 5), round(block.height * em, 5)]}


def quat_matrix(q) -> np.ndarray:
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def node_matrix(transforms: list[dict], index: int) -> np.ndarray:
    """A transform relative to its instance root (the root's own transform is not applied, as for actor nodes)."""
    matrix = np.eye(4)
    while index >= 0 and transforms[index]["parent"] >= 0:
        t = transforms[index]
        local = np.eye(4)
        local[:3, :3] = quat_matrix(t["r"]) * np.array(t["s"])
        local[:3, 3] = t["p"]
        matrix = local @ matrix
        index = t["parent"]
    return matrix


def text_plane(scene: dict, section: str, key: str, path: str) -> str:
    """`xy` when the node's XY plane lies on the board (its Y along the board), else `xz`: Reroll and Confirm are
    unrotated, their XY plane stands up, and the game shows them lying flat. The prefab root's rotation counts: the
    Hide button's and the phase sign's roots are turned 90 degrees about X, which lays their texts flat."""
    transforms = (scene.get(section, {}).get(key) or {}).get("transforms", [])
    index = next((i for i, t in enumerate(transforms) if t["path"] == path), None)
    if index is None:
        return "xy"
    root = index
    while transforms[root]["parent"] >= 0:
        root = transforms[root]["parent"]
    up = (quat_matrix(transforms[root]["r"]) * np.array(transforms[root]["s"])) @ node_matrix(transforms, index)[:3, 1]
    return "xz" if abs(up[1]) > 0.7 * max(np.linalg.norm(up), 1e-9) else "xy"


def read_strings(folder: Path, tags: set[str]) -> dict[str, str]:
    """`TAG\\tTEXT\\t...` lines of the client's `Strings/<locale>/*.txt`: the text of each wanted tag (`\\n` as a
    line break)."""
    found: dict[str, str] = {}
    for path in sorted(folder.glob("*.txt")):
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            tag, _, rest = line.partition("\t")
            if tag in tags and tag not in found:
                found[tag] = rest.split("\t", 1)[0].replace("\\n", "\n")
    return found


def minion_types_text(names: list[str]) -> str:
    """The caption of a lobby's minion types as the client builds it (the Battlegrounds game entity's mulligan detail
    text, 37.2): the names in ordinal order, joined by ", "; a line breaks before a name once it holds more than 20
    characters (40 for more than five types), the ", " before the break kept."""
    limit = 40 if len(names) > 5 else 20
    text, length = "", 0
    for number, name in enumerate(sorted(names)):
        if length > limit:
            text, length = text + "\n", 0
        part = name if number == len(names) - 1 else name + ", "
        text, length = text + part, length + len(part)
    return text


def wanted(cards: dict[str, dict]) -> dict[str, tuple[str, str]]:
    """key -> (style, source) of every string the section holds for `cards.json`. A hero skin (`parent` set) has no
    name of its own: the choice's ribbon shows its hero's (review P2f m1)."""
    keys = {f"heroName.{card}": (HERO_STYLE, f"cards.json:{card}")
            for card, data in sorted(cards.items()) if data.get("type") == "HERO" and not data.get("parent")}
    keys.update({key: (style, f"strings:{tag}") for key, (style, tag) in CLIENT_STRINGS.items()})
    keys.update({f"{prefix}.{value}": (style, f"strings:{tag}|{value}")
                 for prefix, (style, tag, values) in FORMATTED.items() for value in values})
    keys.update({f"{style}.{n}": (style, "number") for style, numbers in NUMBERS.items() for n in numbers})
    keys.update({f"{MINION_TYPES_KEY}.{','.join(types)}": (MINION_TYPES_STYLE, "minionTypes")
                 for types in itertools.combinations(sorted(MINION_TYPE_TAGS), LOBBY_TYPES)})
    return keys


def read_scene(path: Path) -> dict:
    """The pack's `scene/scene.json` with the `effects` of the particles.json beside it: the secret's banner has its
    `UberText`s in an effect."""
    scene = json.loads(path.read_text(encoding="utf-8"))
    particles = path.with_name("particles.json")
    if particles.is_file():
        scene["effects"] = json.loads(particles.read_text(encoding="utf-8")).get("effects", {})
    return scene


def find_uber(scene: dict, section: str, key: str, path: str) -> dict | None:
    instance = scene.get(section, {}).get(key) or {}
    for behaviour in instance.get("behaviours", []):
        if behaviour.get("class") == "UberText" and behaviour.get("path") == path and behaviour.get("fields"):
            return behaviour["fields"]
    return None


def uber_fields(scene: dict, section: str, key: str, path: str) -> dict:
    if (fields := find_uber(scene, section, key, path)) is None:
        raise TextError(f"no UberText {path} in scene {section}.{key}: the scene section changed (hp_assets/text "
                        "STYLES)")
    return fields


def font_name(fields: dict) -> str:
    """The `UberText`'s font as `<bundle>:<Font>` (`m_Font.ref`)."""
    ref = (fields.get("m_Font") or {}).get("ref", "")
    if ":" not in ref:
        raise TextError(f"UberText font {fields.get('m_Font')!r} is not a client font")
    return ref


def build_text(root: Path, scene: dict, cards: dict[str, dict], strings: Callable[[str, set[str]], dict[str, str]],
               fonts: Callable[[str, str], Chain], log=print, guard=lambda force=False: None,
               strict: bool = True) -> dict:
    """Writes `root/text/<lang>/*.webp` and returns the manifest's `text`. `strings(locale, tags)` reads the client's
    strings, `fonts(font, locale)` the font chain the client draws `font` with in `locale`. A style whose `UberText`
    is not in the scene stops the step; with `strict` off (`text.build` on a pack whose scene has not got a new
    actor yet) its strings wait: the style is listed in `pending` (review P2f m3)."""
    pending = sorted(name for name, (section, key, path, _) in STYLES.items()
                     if find_uber(scene, section, key, path) is None)
    if pending and strict:
        uber_fields(scene, *STYLES[pending[0]][:3])
    if pending:
        log(f"Text: the scene has no UberText for {pending}: their strings wait for a scene build (text.build again)")
    keys = {key: value for key, value in wanted(cards).items() if value[0] not in pending}
    styles_out: dict[str, dict] = {}
    strings_out: dict[str, dict] = {key: {"style": style, "source": source} for key, (style, source) in keys.items()}
    counts, missing_out = {}, {}
    for lang, locale in LOCALES.items():
        guard()
        tags = ({tag for _, tag in CLIENT_STRINGS.values()} | set(MINION_TYPE_TAGS.values())
                | {tag for _, tag, _ in FORMATTED.values()})
        texts = strings(locale, tags)
        if absent := sorted(tags - set(texts)):
            raise TextError(f"the client's {locale} strings lack {absent}")
        folder = root / "text" / lang
        written: set[str] = set()
        missing_chars: dict[str, list[str]] = {}
        for style_name, (section, key, path, px) in STYLES.items():
            if style_name in pending:
                continue
            changed, why = OVERRIDES.get(style_name, ({}, ""))
            fields = {**uber_fields(scene, section, key, path), **changed}
            chain = fonts(font_name(fields), locale)
            style = style_of(style_name, fields, locale, (section, key, path), px)
            outline_fit, outline_why = OUTLINE_FIT.get(style_name, (1.0, ""))
            style = replace(style, outline_width=style.outline_width * outline_fit)
            render_on = (fields.get("m_RenderOnObject") or {}).get("node") if fields.get("m_RenderToTexture") else None
            out = styles_out.setdefault(style_name, {
                "uberText": {"section": section, "key": key, "path": path}, "font": {}, "px": px,
                "em": {}, "box": {}, "wrap": style.wrap, "fit": style.fit,
                "lineHeight": {}, "align": style.align, "anchor": style.anchor, "fill": list(style.fill),
                "outline": list(style.outline) if style.outline else None,
                "outlineWidth": round(style.outline_width, 6), "shadow": style.shadow,
                "plane": text_plane(scene, section, key, path), "renderOn": render_on})
            if changed:
                out["overrides"] = {"fields": changed, "why": why}
            if outline_fit != 1.0:
                out["outlineFit"] = {"scale": outline_fit, "why": outline_why}
            out["font"][lang] = chain.faces[0].source
            out["em"][lang] = round(style.em * chain.size, 6)  # m_LocaleAdjustments and FontDefinition per language
            out["box"][lang] = list(style.box)
            out["lineHeight"][lang] = round(chain.faces[0].line_spacing * style.line_spacing * chain.line, 6)
            for string_key, (string_style, source) in keys.items():
                if string_style != style_name:
                    continue
                if source.startswith("cards.json:"):
                    text = cards[source.split(":", 1)[1]]["name"][lang]
                elif source.startswith("strings:"):
                    tag, _, value = source.split(":", 1)[1].partition("|")
                    text = texts[tag].replace("{0}", value) if value else texts[tag]
                elif source == "minionTypes":
                    types = string_key.removeprefix(MINION_TYPES_KEY + ".").split(",")
                    text = minion_types_text([texts[MINION_TYPE_TAGS[race]] for race in types])
                else:
                    text = string_key.rsplit(".", 1)[1]
                missing: set[str] = set()
                block = layout(text, style, chain, missing)
                picture = draw(block, style, chain, missing)
                data = text_webp(picture.image)
                file = PATTERN.format(lang=lang, key=string_key)
                write_if_changed(root / file, data)
                written.add(Path(file).name)
                strings_out[string_key][lang] = entry(text, block, style, chain, picture, file, data)
                for char in sorted(missing):
                    missing_chars.setdefault(char, []).append(string_key)
        remove_unlisted(folder, written)
        counts[lang] = len(written)
        missing_out[lang] = missing_chars
        log(f"Text {locale}: {len(written)} strings" + (f", characters no font has: {''.join(missing_chars)}"
                                                         if missing_chars else ""))
    remove_unlisted(root / "text", set())
    return {"pattern": PATTERN, "locales": dict(LOCALES), "encoding": dict(ENCODING), "emScale": EM_SCALE,
            "outlineEm": OUTLINE_EM,
            "styles": styles_out, "strings": strings_out, "count": counts, "missingGlyphs": missing_out,
            "pending": pending}
