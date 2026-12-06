"""Golden minion cards composed from the client's golden hand card, for the cards HearthstoneJSON draws only as a
Constructed card or not at all (P2f).

HearthstoneJSON's `bgs` folder has no golden minions; its `render` folder draws the old ones with a plain frame and a
mana gem and the rest are missing. Here the client's own golden hand card (`actors["hand.minion.premium"]` of the
pack's scene: frame, portrait ring, name banner, description plate, race plate, gems) is drawn from above as the game's
camera sees it, with the tier flag of `spells["hand.tier"]` and the card's portrait, and its `UberText`s are written
with the client's fonts the way the game writes them: the name rendered to a texture on the banner's curved strip
(`Card_InHand_Ally_CurvedText`), the golden card's text (HearthstoneJSON, per language) in the description, the race
on its plate, the golden stats on the gems. The picture is placed in HearthstoneJSON's 512x776 frame (fitted on the
normal hand card against a `bgs` render), so a composed card stands where a downloaded one does. Nothing of
HearthstoneJSON's pictures is used.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from hp_assets.manifest import sha256_hex
from hp_assets.mesh import View, rasterise
from hp_assets.text import EM_SCALE, OUTLINE_EM, Chain, Style, draw, layout, node_matrix, style_of

ACTOR = "hand.minion.premium"
NORMAL_ACTOR = "hand.minion"
TIER_SPELL = "hand.tier"
SIZE = (512, 776)  # HearthstoneJSON's render
SUPERSAMPLE = 2
SOURCE = f"composed:{ACTOR}"
# Effects and parts the game shows only on events or for other cards.
HIDDEN = ("Gem_Burst", "Gem_Persistant", "RarityGem", "Unique_Ally_Dragon", "Gem_Mana")
TEXT_PX = 160  # pixels per em of the texts drawn for the composition (the card is 512 px wide)
NAME_TEXTURE = 300  # pixels per local unit of the name's render texture (UberText.m_Resolution of the name)
BOLD_EM = 0.03  # the description's <b>: a stroke of the fill colour this wide (UberText bolds by offset copies)
ITALIC_SHEAR = 0.2
# The stats' character size: the hand card's UberText says 6.5, the video's golden card (2:56) shows 0.83 of that,
# the size the in-play minion's m_AttackNumberOverrideSizes gives Battlegrounds (Max 5.5).
STAT_SIZE = 5.5
RACE_STRINGS = {"BEAST": "GLOBAL_RACE_PET"}  # HearthstoneJSON race -> client string, else GLOBAL_RACE_<race>


class ComposeError(Exception):
    """The scene lacks the golden hand card or a part of it: no golden card is composed."""


@dataclass(frozen=True)
class Fit:
    """Scene units -> HearthstoneJSON pixels: x right, z up, `ppu` pixels per unit from (`x0`, `top`)."""

    ppu: float
    x0: float
    top: float

    def view(self) -> View:
        width, height = SIZE
        return View("xz", False, (self.x0, self.top - height / self.ppu, self.x0 + width / self.ppu, self.top),
                    self.ppu)

    def pixel(self, point) -> tuple[float, float]:
        return (point[0] - self.x0) * self.ppu, (self.top - point[2]) * self.ppu

    def json(self) -> dict:
        return {"ppu": round(self.ppu, 4), "x0": round(self.x0, 5), "top": round(self.top, 5)}


@dataclass
class Part:
    path: str
    points: np.ndarray
    uv0: np.ndarray | None
    uv1: np.ndarray | None
    triangles: np.ndarray
    material: dict


class Scene:
    """The pack's scene: meshes, materials and textures by id, read from `root` once."""

    def __init__(self, root: Path, scene: dict) -> None:
        self.root, self.scene = root, scene
        self.meshes = {m["id"]: m for m in scene.get("meshes", [])}
        self.materials = {m["id"]: m for m in scene.get("materials", [])}
        self.textures = {t["id"]: t for t in scene.get("textures", [])}
        self._images: dict[str, Image.Image] = {}
        self._arrays: dict[str, tuple] = {}

    def instance(self, section: str, key: str) -> dict:
        found = self.scene.get(section, {}).get(key)
        if not found:
            raise ComposeError(f"the scene has no {section}.{key}")
        return found

    def image(self, texture_id: str) -> Image.Image:
        if texture_id not in self._images:
            entry = self.textures[texture_id]
            with Image.open(self.root / entry["file"]) as image:
                self._images[texture_id] = image.convert("RGBA")
        return self._images[texture_id]

    def mesh(self, mesh_id: str) -> tuple:
        if mesh_id not in self._arrays:
            mesh = self.meshes[mesh_id]
            data = (self.root / mesh["file"]).read_bytes()

            def channel(name: str):
                if name not in mesh:
                    return None
                offset, width = mesh[name]
                return np.frombuffer(data, "<f4", mesh["vcount"] * width, offset).reshape(-1, width)

            subs = [np.frombuffer(data, "<u4", count, offset).reshape(-1, 3) for offset, count in mesh["sub"]]
            self._arrays[mesh_id] = (channel("pos"), channel("uv0"), channel("uv1"), subs)
        return self._arrays[mesh_id]

    def parts(self, instance: dict, show: Callable[[dict], bool], empty: bool = False) -> list[Part]:
        """Submeshes of the shown nodes in the instance root's space; `empty` keeps slots without a material (a
        strip the game renders a texture onto)."""
        parts = []
        for node in instance.get("nodes", []):
            if not show(node):
                continue
            positions, uv0, uv1, subs = self.mesh(node["mesh"])
            matrix = np.array(node["m"], dtype=np.float64).reshape(4, 4).T
            points = (matrix @ np.c_[positions, np.ones(len(positions))].T).T[:, :3]
            for index, triangles in enumerate(subs):
                material = node["mats"][index] if index < len(node["mats"]) else None
                if material is not None or empty:
                    entry = self.materials[material] if material is not None else {"name": "", "tex": {}}
                    parts.append(Part(node["path"], points, uv0, uv1, triangles, entry))
        return parts


def fit_layout(scene: Scene, bgs_render: Image.Image) -> Fit:
    """Where HearthstoneJSON draws the normal hand card: its body's sides give the scale and x, the best overlap of
    the body with the render's opaque pixels the top."""
    body = scene.parts(scene.instance("actors", NORMAL_ACTOR), lambda n: n["path"].endswith("RootObject/Mesh"))
    if not body:
        raise ComposeError(f"actors.{NORMAL_ACTOR} has no RootObject/Mesh")
    points = np.concatenate([part.points for part in body])
    low, high = points.min(axis=0), points.max(axis=0)
    opaque = np.asarray(bgs_render.convert("RGBA"))[..., 3] > 128
    rows = range(SIZE[1] // 3, SIZE[1] * 3 // 4, 8)  # the sides, between the tier flag and the gems
    left = float(np.mean([np.argmax(opaque[y]) for y in rows]))
    right = float(np.mean([SIZE[0] - np.argmax(opaque[y][::-1]) for y in rows]))
    ppu = (right - left) / (high[0] - low[0])
    x0 = low[0] - left / ppu
    faces = [face for part in body for face in faces_of(part)]
    vertices = body[0].points  # the submeshes of one node share its vertices

    def overlap(top: float) -> float:
        view = Fit(ppu, x0, top).view()
        _, _, covered = rasterise(vertices, None, faces, None, view, 1)
        covered = covered[:SIZE[1], :SIZE[0]]
        return float((covered & opaque).sum() / max(1, (covered | opaque).sum()))

    tops = np.linspace(high[2], high[2] + 0.6, 61)
    best = max(tops, key=overlap)
    return Fit(float(ppu), float(x0), float(best))


def faces_of(part: Part) -> list:
    return [[(a, a), (b, b), (c, c)] for a, b, c in part.triangles]


def sample(part: Part, uv, texture: Image.Image, slot: dict, view: View):
    scale, offset = np.array(slot.get("scale", [1, 1])), np.array(slot.get("offset", [0, 0]))
    return rasterise(part.points, uv * scale + offset, faces_of(part), texture, view, SUPERSAMPLE)


UV_SIZE = 1024  # texels of the UV maps of the parts a card fills in (its portrait, its name)


def uv_texture() -> Image.Image:
    """A texture whose texel (x, y) holds x in red and green and y in blue and alpha: sampling it gives the texel."""
    x, y = np.meshgrid(np.arange(UV_SIZE), np.arange(UV_SIZE))
    pixels = np.stack((x >> 8, x & 255, y >> 8, y & 255), axis=-1).astype(np.uint8)
    return Image.fromarray(pixels, "RGBA")


@dataclass
class Slot:
    """A part the card fills in: where it shows, the texel of its UV map there and what multiplies it."""

    shown: np.ndarray  # bool, supersampled canvas
    texels: np.ndarray  # (n, 2) x, y in UV_SIZE texels, top row first
    factor: np.ndarray | None  # (n, 3) the material's second texture through uv1
    blend: bool  # drawn over the rest with the filled-in texture's alpha (the name's render texture)

    def fill(self, colour: np.ndarray, image: Image.Image) -> None:
        pixels = np.asarray(image.convert("RGBA"), np.float32) / 255
        h, w = pixels.shape[:2]
        values = pixels[np.minimum(self.texels[:, 1] * h // UV_SIZE, h - 1),
                        np.minimum(self.texels[:, 0] * w // UV_SIZE, w - 1)]
        if self.factor is not None:
            values[:, :3] *= self.factor
        if self.blend:
            under = colour[self.shown]
            alpha = values[:, 3:]
            under[:, :3] = values[:, :3] * alpha + under[:, :3] * (1 - alpha)
            under[:, 3:] = alpha + under[:, 3:] * (1 - alpha)
            colour[self.shown] = under
        else:
            colour[self.shown, :3], colour[self.shown, 3] = values[:, :3], 1.0


def paint(scene: Scene, parts: list[Part], fit: Fit, slots: dict[str, str] | None = None,
          textures: dict[str, Image.Image] | None = None) -> tuple[np.ndarray, dict[str, Slot]]:
    """(RGBA float pixels, supersampled; the slots) of `parts` as the game's camera sees them: nearer opaque
    fragments win, a `Multiply` shader darkens what is under it, transparent shaders and parts given a texture by
    node path (`textures`) are drawn over the rest in order. A material's second texture multiplies through uv1
    (the portrait's oval mask). `slots` names the parts the card fills in (a `_MainTex` placeholder `GenFX_white*`
    is the portrait, "portrait"): they are left as UV maps."""
    view = fit.view()
    width, height = SIZE[0] * SUPERSAMPLE, SIZE[1] * SUPERSAMPLE
    colour = np.zeros((height, width, 4), np.float32)
    depth = np.full((height, width), -np.inf)
    owner = np.full((height, width), -1)
    later, captured = [], {}
    coder = None
    for index, part in enumerate(parts):
        main = part.material.get("tex", {}).get("_MainTex")
        slot = (slots or {}).get(part.path)
        if slot is None and main is not None and scene.textures[main["tex"]]["name"].startswith("GenFX_white"):
            slot = "portrait"
        if part.uv0 is None or (main is None and slot is None and not (textures and part.path in textures)):
            continue
        if slot is not None:
            coder = coder or uv_texture()
            image = coder
        else:
            image = textures[part.path] if textures and part.path in textures else scene.image(main["tex"])
        layer, fragment, covered = sample(part, part.uv0, image, main or {}, view)
        layer, fragment, covered = layer[:height, :width], fragment[:height, :width], covered[:height, :width]
        rgba = layer.astype(np.float32) / 255
        factor = None
        second = part.material.get("tex", {}).get("_SecondTex")
        if second is not None and part.uv1 is not None and "Mod2x" not in part.material.get("name", ""):
            other, _, _ = sample(part, part.uv1, scene.image(second["tex"]), second, view)
            factor = other[:height, :width, :3].astype(np.float32) / 255
            rgba[..., :3] *= factor
        shader = part.material.get("shader", "")
        if slot is not None:
            texels = layer.astype(np.int64)
            texels = np.stack(((texels[..., 0] << 8) | texels[..., 1], (texels[..., 2] << 8) | texels[..., 3]), -1)
            captured[slot] = (index, covered, texels, factor, main is None)
            if main is None:  # a strip without a material: the card's render texture goes over the rest
                continue
            hit = covered & (fragment > depth)
            owner[hit], depth[hit] = index, fragment[hit]
            colour[hit] = 0.0
        elif "Multiply" in shader:  # a shadow: darkens what is under it
            hit = covered & (fragment > depth)
            colour[hit, :3] *= rgba[hit, :3]
        elif "Transparent" in shader or (textures and part.path in textures):
            later.append((rgba, covered))
        else:  # the texture's alpha is a mask of the shader (the gems' scroller), not transparency
            hit = covered & (fragment > depth)
            colour[hit, :3], colour[hit, 3] = rgba[hit, :3], 1.0
            depth[hit], owner[hit] = fragment[hit], index
    for rgba, covered in later:
        alpha = rgba[..., 3:] * covered[..., None]
        colour[..., :3] = rgba[..., :3] * alpha + colour[..., :3] * (1 - alpha)
        colour[..., 3:] = alpha + colour[..., 3:] * (1 - alpha)
    result = {}
    for name, (index, covered, texels, factor, blend) in captured.items():
        shown = covered if blend else owner == index
        result[name] = Slot(shown, texels[shown], factor[shown] if factor is not None else None, blend)
    return colour, result


def to_image(colour: np.ndarray) -> Image.Image:
    image = Image.fromarray(np.clip(colour * 255 + 0.5, 0, 255).astype(np.uint8), "RGBA")
    return image.convert("RGBa").reduce(SUPERSAMPLE).convert("RGBA")


TAG = re.compile(r"(</?[bi]>)")


PLURAL = re.compile(r"\|4\(([^)]*)\)")
COUNTER = re.compile(r"\{\d+\}")
NUMBER = re.compile(r"(\d+)\D*$")
NBSP = "\u00a0"
SHY = "\u00ad"  # a soft hyphen: `[d]`, where a word may break
VARIANT_HEAD = 10  # characters of a text's start that open each of its variants again


def plural_form(number: int, forms: list[str], locale: str) -> str:
    """The client's `|4(...)` form for `number`: ruRU one / few / many (1, 2-4, else; 11-14 are many), other locales
    one / other."""
    if locale == "ruRU":
        if number % 10 == 1 and number % 100 != 11:
            index = 0
        elif 2 <= number % 10 <= 4 and not 12 <= number % 100 <= 14:
            index = 1
        else:
            index = 2
    else:
        index = 0 if number == 1 else 1
    return forms[min(index, len(forms) - 1)].strip()


def first_variant(raw: str) -> str:
    """The text a card shows first, of the variants HearthstoneJSON keeps for a text that changes in play: split by the
    game's `@`, or in Battlegrounds by a number before the text starts again (BG35_801_G `…<i>(4 left!)</i>4Once you
    buy…`; QA P2f Q8)."""
    prefix = "[x]" if raw.startswith("[x]") else ""
    body = raw.removeprefix(prefix).split("@")[0]
    head = body[:VARIANT_HEAD]
    if len(head) == VARIANT_HEAD and (found := re.compile(
            rf"\d+(?=(?:\[x\])?{re.escape(head)})").search(body, 1)):
        body = body[:found.start()]
    return prefix + body


def card_text(raw: str, locale: str = "enUS") -> tuple[str, bool]:
    """HearthstoneJSON text -> (text with <b>/<i> kept, manual breaks only), as the card in the hand reads it (QA
    P2f Q1). `[x]` at the start means the breaks are the card's own; a later one (and the non-breaking spaces padding
    it) joins two texts and goes. `|4(one,few,many)` takes the form of the number before it. A counter `{N}` the game
    fills during play goes with the parentheses around it. `$`, `#` mark numbers the game changes (spell damage), `_`
    is a non-breaking space, `[d]` a soft hyphen (QA P2f Q7). Only the first variant of the text is read."""
    raw = first_variant(raw)
    manual = raw.startswith("[x]")
    text = raw.removeprefix("[x]").replace("$", "").replace("#", "").replace("_", NBSP).replace("[d]", SHY)
    text = re.sub(rf"[ {NBSP}]*\[x\][ {NBSP}]*", " ", text)
    text = re.sub(r"</?(?!b>|i>|/b>|/i>)[^>]*>", "", text)  # other tags (none in 37.2)

    def form(match: re.Match) -> str:
        before = NUMBER.search(re.sub(r"<[^>]*>", "", text[:match.start()]))
        return plural_form(int(before.group(1)) if before else 2, match.group(1).split(","), locale)

    text = PLURAL.sub(form, text)
    while counter := COUNTER.search(text):
        start, end = text.rfind("(", 0, counter.start()), text.find(")", counter.end())
        if start < 0 or end < 0:
            text = text[:counter.start()] + text[counter.end():]
            continue
        end += 1
        if text[:start].endswith("<i>") and text[end:].startswith("</i>"):
            start, end = start - 3, end + 4
        text = text[:start].rstrip(" " + NBSP) + text[end:]
    if not manual:  # the spaces a removed [x] leaves at a line break; a manual text keeps its own indents
        text = re.sub(rf"[ {NBSP}]*\n[ {NBSP}]*", "\n", text)
    return text.strip(" " + NBSP), manual


@dataclass(frozen=True)
class Token:
    text: str
    bold: bool
    italic: bool


def tokens(text: str) -> list[list[Token]]:
    """Paragraphs of words with their style (a word keeps its trailing space; a soft hyphen ends a piece of one)."""
    bold = italic = False
    paragraphs: list[list[Token]] = [[]]
    for piece in TAG.split(text):
        if piece in ("<b>", "</b>", "<i>", "</i>"):
            bold = piece == "<b>" if "b" in piece else bold
            italic = piece == "<i>" if "i" in piece else italic
            continue
        for index, paragraph in enumerate(piece.split("\n")):
            if index:
                paragraphs.append([])
            for word in re.findall(rf"[^\s{SHY}]+{SHY}|[^\s{SHY}]+\s*|\s+|{SHY}", paragraph):
                paragraphs[-1].append(Token(word, bold, italic))
    return paragraphs


def token_width(token: Token, chain: Chain, px: int) -> float:
    return sum(face.at(px).getlength(run) for face, run in chain.runs(token.text, set()))


def shown(token: Token, last: bool) -> Token:
    """The token as drawn: its soft hyphen a `-` at the end of a line, else nothing."""
    text = token.text[:-1] + "-" if last and token.text.endswith(SHY) else token.text
    return Token(text.replace(SHY, ""), token.bold, token.italic)


def rich_lines(text: str, manual: bool, width_em: float | None, chain: Chain, px: int) -> list[list[Token]]:
    """Lines of the text in `width_em`: broken at words, or for a card that breaks its own lines only at a soft hyphen
    when a line is too wide (BG20_201_G ru `приме-`); a line breaks at the last place it may before what does not
    fit."""
    lines: list[list[Token]] = []
    for paragraph in tokens(text):
        line: list[Token] = []
        used = 0.0
        for token in paragraph:
            ink = token_width(shown(Token(token.text.rstrip(), token.bold, token.italic), True), chain, px)
            if width_em is not None and line and token.text.strip() and used + ink > width_em * px:
                following = [*line[1:], token]
                cut = max((i for i in range(1, len(line) + 1) if following[i - 1].text.strip()
                           and (not manual or line[i - 1].text.endswith(SHY))), default=0)
                if cut:
                    lines.append(line[:cut])
                    line = line[cut:]
                    used = sum(token_width(shown(t, False), chain, px) for t in line)
            line.append(token)
            used += token_width(shown(token, False), chain, px)
        lines.append(line)
    return [[shown(t, i == len(line) - 1) for i, t in enumerate(line)] for line in lines]


def rich_picture(text: str, manual: bool, style: Style, chain: Chain,
                 box: tuple[float, float]) -> tuple[Image.Image, float]:
    """(picture, local units per pixel) of the description: wrapped in `box` (unless the card breaks its own lines),
    scaled down until it fits, each word drawn with its font, bold as a stroke of the fill, italic sheared."""
    px = TEXT_PX
    em = style.em * chain.size
    line_height = chain.faces[0].line_spacing * style.line_spacing * chain.line

    def block(scale: float):
        lines = rich_lines(text, manual, box[0] / (em * scale) if style.wrap else None, chain, px)
        widest = max((sum(token_width(t, chain, px) for t in line) for line in lines), default=0) / px
        return lines, widest, len(lines) * line_height

    scale = 1.0
    lines, width, height = block(scale)
    for _ in range(40):
        if width * em * scale <= box[0] and height * em * scale <= box[1]:
            break
        scale *= 0.97
        lines, width, height = block(scale)
    margin = px
    image = Image.new("RGBA", (math.ceil(width * px) + 2 * margin, math.ceil(height * px) + 2 * margin))
    fill = tuple(round(c * 255) for c in style.fill)
    ascent = chain.faces[0].ascent * px
    for index, line in enumerate(lines):
        line_width = sum(token_width(t, chain, px) for t in line)
        x = margin + (width * px - line_width) / 2
        y = margin + index * line_height * px + ascent
        for token in line:  # each word on its own picture, so an italic one is sheared about its baseline
            run_width = token_width(token, chain, px)
            piece = Image.new("RGBA", (math.ceil(run_width + 2 * margin), math.ceil(2 * margin + px)))
            pen = ImageDraw.Draw(piece)
            cx, baseline = margin, margin / 2 + ascent
            for face, run in chain.runs(token.text, set()):
                stroke = BOLD_EM * px if token.bold else 0
                pen.text((cx, baseline), run, font=face.at(px), fill=fill, anchor="ls", stroke_width=stroke,
                         stroke_fill=fill)
                cx += face.at(px).getlength(run)
            if token.italic:
                piece = piece.transform(piece.size, Image.Transform.AFFINE,
                                        (1, ITALIC_SHEAR, -ITALIC_SHEAR * baseline, 0, 1, 0), Image.Resampling.BICUBIC)
            image.alpha_composite(piece, (round(x - margin), round(y - baseline)))
            x += run_width
    return image, em * scale / px


def place(canvas: Image.Image, picture: Image.Image, unit: float, matrix: np.ndarray, fit: Fit) -> None:
    """Draws `picture` (`unit` local units per pixel, centred on the node) in the node's local XY plane."""
    w, h = picture.size

    def to_canvas(px: float, py: float) -> tuple[float, float]:
        local = np.array([(px - w / 2) * unit, (h / 2 - py) * unit, 0.0, 1.0])
        return fit.pixel(matrix @ local)

    origin, right, down = to_canvas(0, 0), to_canvas(1, 0), to_canvas(0, 1)
    forward = np.array([[right[0] - origin[0], down[0] - origin[0]], [right[1] - origin[1], down[1] - origin[1]]])
    inverse = np.linalg.inv(forward)
    offset = -inverse @ np.array(origin)
    coefficients = (inverse[0, 0], inverse[0, 1], offset[0], inverse[1, 0], inverse[1, 1], offset[1])
    layer = picture.transform(canvas.size, Image.Transform.AFFINE, coefficients, Image.Resampling.BICUBIC)
    canvas.alpha_composite(layer)


def uber(instance: dict, suffix: str) -> tuple[dict, int]:
    """(fields, transform index) of the instance's UberText whose path ends in `suffix`."""
    for behaviour in instance.get("behaviours", []):
        if behaviour.get("class") == "UberText" and behaviour.get("path", "").endswith(suffix):
            path = behaviour["path"]
            index = next(i for i, t in enumerate(instance["transforms"]) if t["path"] == path)
            return behaviour["fields"], index
    raise ComposeError(f"no UberText {suffix} in actors.{ACTOR}")


@dataclass(frozen=True)
class Golden:
    """What one golden card shows."""

    card: str
    name: str
    text: str
    races: list[str]  # client race names
    tier: int
    attack: int
    health: int
    art: Image.Image


@dataclass
class Frame:
    """The golden card of one tier and number of races, before the card fills in its portrait and name."""

    colour: np.ndarray
    portrait: Slot
    name: Slot


class Composer:
    """Draws golden cards from the pack's scene with the client's fonts (`fonts(ref, locale)`)."""

    def __init__(self, scene: Scene, fit: Fit, fonts: Callable[[str, str], Chain]) -> None:
        self.scene, self.fit, self.fonts = scene, fit, fonts
        self.actor = scene.instance("actors", ACTOR)
        self.tier = scene.instance("spells", TIER_SPELL)
        self.frames: dict[tuple[int, int], Frame] = {}
        self.strip = self.node(self.actor, "/Card_InHand_Ally_CurvedText")
        # The golden card's race plates carry the switcher's material, whose texture does not fit their UVs; their
        # UVs are those of the golden plates of the name banner's atlas (one race) and of the Battlegrounds
        # multi-tribe atlas (two), which the video's golden card shows (2:56).
        banner = self.node(self.actor, "/NameBanner_mesh")
        multi = self.node(scene.instance("actors", NORMAL_ACTOR), "/Multi_RacePlate_mesh")
        self.plates = {
            self.node(self.actor, "/RacePlate_mesh")["path"]: self.texture_of(banner),
            self.node(self.actor, "/Multi_RacePlate_mesh")["path"]: self.texture_of(multi),
        }

    @staticmethod
    def node(instance: dict, suffix: str) -> dict:
        for node in instance.get("nodes", []):
            if node["path"].endswith(suffix):
                return node
        raise ComposeError(f"no node {suffix} in {instance.get('prefab')}")

    def texture_of(self, node: dict) -> Image.Image:
        material = self.scene.materials.get(node["mats"][0]) if node["mats"] and node["mats"][0] else None
        if not material or "_MainTex" not in material.get("tex", {}):
            raise ComposeError(f"{node['path']} has no texture")
        return self.scene.image(material["tex"]["_MainTex"]["tex"])

    def style(self, suffix: str, locale: str) -> tuple[Style, Chain, np.ndarray]:
        fields, index = uber(self.actor, suffix)
        style = style_of(suffix, fields, locale, ("actors", ACTOR, suffix), TEXT_PX)
        chain = self.fonts(fields["m_Font"]["ref"], locale)
        return style, chain, node_matrix(self.actor["transforms"], index)

    def frame(self, tier: int, races: int) -> Frame:
        key = (tier, min(races, 2))
        if key not in self.frames:
            plate = {0: None, 1: "/RacePlate_mesh", 2: "/Multi_RacePlate_mesh"}[key[1]]

            def show(node: dict) -> bool:
                path = node["path"]
                if any(part in path for part in HIDDEN):
                    return False
                if path.endswith("RacePlate_mesh"):
                    return plate is not None and path.endswith(plate)
                return bool(node.get("visible")) or node is self.strip

            def show_tier(node: dict) -> bool:
                path = node["path"]
                if any(part in path for part in HIDDEN):
                    return False
                if "/Stars/" in path:
                    return f"/Stars/Lv{tier}/" in path
                return bool(node.get("visible"))

            parts = self.scene.parts(self.actor, show, empty=True) + self.scene.parts(self.tier, show_tier)
            colour, slots = paint(self.scene, parts, self.fit, {self.strip["path"]: "name"}, self.plates)
            if "portrait" not in slots or "name" not in slots:
                raise ComposeError(f"actors.{ACTOR} lacks its portrait or its name strip")
            self.frames[key] = Frame(colour, slots["portrait"], slots["name"])
        return self.frames[key]

    def name_texture(self, name: str, locale: str) -> Image.Image:
        """The name as the game renders it to a texture: the UberText's box at `NAME_TEXTURE` texels a unit."""
        style, chain, _ = self.style("NameUberText", locale)
        missing: set[str] = set()
        block = layout(name, style, chain, missing)
        picture = draw(block, style, chain, missing).image
        unit = style.em * chain.size * block.scale / style.px
        box = (round(style.box[0] * NAME_TEXTURE), round(style.box[1] * NAME_TEXTURE))
        texture = Image.new("RGBA", box, (0, 0, 0, 0))
        scaled = picture.resize((max(1, round(picture.width * unit * NAME_TEXTURE)),
                                 max(1, round(picture.height * unit * NAME_TEXTURE))), Image.Resampling.LANCZOS)
        texture.alpha_composite(scaled, ((box[0] - scaled.width) // 2, (box[1] - scaled.height) // 2))
        return texture

    def flat(self, canvas: Image.Image, suffix: str, text: str, locale: str, size: float | None = None) -> None:
        style, chain, matrix = self.style(suffix, locale)
        if size is not None:  # a character size the game sets for Battlegrounds
            style = replace(style, em=style.em * size / float(uber(self.actor, suffix)[0]["m_CharacterSize"]))
        missing: set[str] = set()
        block = layout(text, style, chain, missing)
        picture = draw(block, style, chain, missing).image
        place(canvas, picture, style.em * chain.size * block.scale / style.px, matrix, self.fit)

    def description(self, canvas: Image.Image, card: Golden, locale: str) -> None:
        if not card.text:
            return
        style, chain, matrix = self.style("PowersUberText", locale)
        fields, _ = uber(self.actor, "PowersUberText")
        box = style.box
        if card.races and fields.get("m_Underwear"):
            box = (box[0], box[1] * (1 - float(fields.get("m_UnderwearHeight", 0.2))))
        text, manual = card_text(card.text, locale)
        picture, unit = rich_picture(text, manual, style, chain, box)
        lift = (style.box[1] - box[1]) / 2  # the block stays above the race plate
        place(canvas, picture, unit, matrix @ np.array([[1, 0, 0, 0], [0, 1, 0, lift], [0, 0, 1, 0], [0, 0, 0, 1]]),
              self.fit)

    def compose(self, card: Golden, locale: str) -> Image.Image:
        frame = self.frame(card.tier, len(card.races))
        colour = frame.colour.copy()
        frame.portrait.fill(colour, card.art)
        frame.name.fill(colour, self.name_texture(card.name, locale))
        canvas = to_image(colour)
        self.description(canvas, card, locale)
        if card.races:
            plate = "Multi_RaceUberText" if len(card.races) > 1 else "RaceUberText"
            self.flat(canvas, plate, "\n".join(card.races), locale)
        self.flat(canvas, "AttackUberText", str(card.attack), locale, STAT_SIZE)
        self.flat(canvas, "HealthUberText", str(card.health), locale, STAT_SIZE)
        return canvas


def race_names(races: list[str], strings: dict[str, str]) -> list[str]:
    return [strings.get(RACE_STRINGS.get(race, f"GLOBAL_RACE_{race}"), race.title()) for race in races]


def race_tags(cards: dict[str, dict]) -> set[str]:
    return {RACE_STRINGS.get(race, f"GLOBAL_RACE_{race}") for data in cards.values() for race in data.get("races", [])}


def art_image(root: Path, art: dict, card: str) -> Image.Image | None:
    file = root / "art" / f"{art.get('alias', {}).get(card, card)}.webp"
    if not file.is_file():
        return None
    with Image.open(file) as image:
        return image.convert("RGBA")


def card_texts(by_locale: dict[str, list[dict]], cards: dict[str, dict]) -> dict[str, dict[str, str]]:
    """HearthstoneJSON's text of each golden minion, per locale."""
    golden = set(golden_minions(cards))
    return {locale: {c["id"]: c.get("text") or "" for c in listed if c.get("id") in golden}
            for locale, listed in by_locale.items()}


def golden_minions(cards: dict[str, dict]) -> list[str]:
    """Golden minions of `cards.json` (a `normal` pair)."""
    return sorted(card for card, data in cards.items() if data.get("type") == "MINION" and data.get("normal"))


COMPOSE_VERSION = 3  # raise when the drawing changes: every golden card is drawn again (3: variants, `[d]`, QA Q7/Q8)


class GoldenRenders:
    """The renders step's golden cards: which are composed and their pictures. `texts` holds HearthstoneJSON's card
    text per locale, `fonts(ref, locale)` and `strings(locale, tags)` read the client."""

    def __init__(self, root: Path, cards: dict[str, dict], art: dict, texts: dict[str, dict[str, str]],
                 fonts: Callable[[str, str], Chain], strings: Callable[[str, set[str]], dict[str, str]]) -> None:
        self.root, self.cards, self.art, self.texts = root, cards, art, texts
        self.fonts, self.strings = fonts, strings
        self.composer: Composer | None = None
        self.scene_sha = ""
        self.races: dict[str, dict[str, str]] = {}
        self.font_refs: list[str] = []
        self._fonts: dict[str, list] = {}
        self.cards_drawn = [card for card in golden_minions(cards)
                            if (root / "art" / f"{art.get('alias', {}).get(card, card)}.webp").is_file()]

    def prepare(self, bgs_render: Image.Image | None, fit: Fit | None = None) -> Fit:
        """Reads the scene and fits it on the `bgs` render of the reference minion (or takes `fit`, the pack's own from
        an earlier build); before the first picture."""
        scene_file = self.root / "scene" / "scene.json"
        if not scene_file.is_file():
            raise ComposeError(f"{scene_file} is missing: the golden cards are drawn from the pack's scene")
        scene = Scene(self.root, json.loads(scene_file.read_text(encoding="utf-8")))
        # What the pictures are drawn from: the three instances and the meshes, materials and textures they use (with
        # their files' sha256), so a change to another actor draws no golden card again.
        used = [scene.scene.get(group, {}).get(key) or {} for group, key in
                (("actors", ACTOR), ("actors", NORMAL_ACTOR), ("spells", TIER_SPELL))]
        nodes = [node for instance in used for node in instance.get("nodes", [])]
        materials = sorted({m for node in nodes for m in node.get("mats", []) if m})
        textures = sorted({slot["tex"] for m in materials for slot in scene.materials[m].get("tex", {}).values()})
        pools = [[scene.meshes[n["mesh"]] for n in nodes], [scene.materials[m] for m in materials],
                 [scene.textures[t] for t in textures if t in scene.textures]]
        self.scene_sha = sha256_hex(json.dumps([used, pools], sort_keys=True).encode("utf-8"))
        self.font_refs = sorted({ref for instance in used for behaviour in instance.get("behaviours", [])
                                 if behaviour.get("class") == "UberText"
                                 and (ref := ((behaviour.get("fields") or {}).get("m_Font") or {}).get("ref"))})
        self._fonts = {}
        if fit is None:
            if bgs_render is None:
                raise ComposeError("no bgs render and no earlier fit to place the golden cards with")
            fit = fit_layout(scene, bgs_render)
        self.composer = Composer(scene, fit, self.fonts)
        tags = race_tags({card: self.cards[card] for card in self.cards_drawn})
        self.races = {locale: self.strings(locale, tags) for locale in self.texts}
        for card in self.cards_drawn:  # every frame once, before pictures are drawn in parallel
            self.composer.frame(self.tier(card), len(self.cards[card].get("races", [])))
        return fit

    def tier(self, card: str) -> int:
        data = self.cards[card]
        return int(data.get("techLevel") or self.cards.get(data.get("normal"), {}).get("techLevel") or 1)

    def picture(self, card: str, locale: str, lang: str) -> Image.Image:
        if self.composer is None:
            raise ComposeError("GoldenRenders.prepare was not called")
        data = self.cards[card]
        golden = Golden(card, data["name"][lang], self.texts.get(locale, {}).get(card, ""),
                        race_names(data.get("races", []), self.races.get(locale, {})), self.tier(card),
                        int(data.get("attack") or 0), int(data.get("health") or 0),
                        art_image(self.root, self.art, card))
        return self.composer.compose(golden, locale)

    def font_digest(self, locale: str) -> list:
        """Each font the scene's UberTexts name, in the language: its faces by their bytes (memory only) and the
        language's `FontDefinition` modifiers (review P2f m8); once per language."""
        if locale not in self._fonts:
            chains = [(ref, self.fonts(ref, locale)) for ref in self.font_refs]
            self._fonts[locale] = [[ref, [[face.source, sha256_hex(face.data)[:16]] for face in chain.faces],
                                    chain.size, chain.line, chain.outline] for ref, chain in chains]
        return self._fonts[locale]

    def stamp(self, card: str, locale: str, lang: str) -> str:
        """A digest of what the card's picture is drawn from: a card whose digest is unchanged is not drawn again.
        It covers the drawing (`COMPOSE_VERSION`, the text constants), the scene, the fit, the fonts (bytes and the
        language's modifiers), the card's name, text, client race names, tier, stats and portrait (QA P2f Q2)."""
        data = self.cards[card]
        art = self.root / "art" / f"{self.art.get('alias', {}).get(card, card)}.webp"
        constants = [EM_SCALE, OUTLINE_EM, TEXT_PX, NAME_TEXTURE, BOLD_EM, ITALIC_SHEAR, STAT_SIZE, SUPERSAMPLE]
        inputs = [COMPOSE_VERSION, constants, self.scene_sha, self.composer.fit.json() if self.composer else None,
                  self.font_digest(locale), data["name"][lang], self.texts.get(locale, {}).get(card, ""),
                  race_names(data.get("races", []), self.races.get(locale, {})), self.tier(card),
                  data.get("attack"), data.get("health"), sha256_hex(art.read_bytes())]
        return sha256_hex(json.dumps(inputs, ensure_ascii=False).encode("utf-8"))[:16]

    def section(self, present: set[str]) -> dict:
        """The manifest's `renders.composed`: the source, the fit on HearthstoneJSON's frame and the cards drawn."""
        return {"source": SOURCE, "fit": self.composer.fit.json() if self.composer else None,
                "cards": sorted(present & set(self.cards_drawn))}
