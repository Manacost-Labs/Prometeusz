"""Raster digits for the stat crystals: a BMFont atlas (`numbers.png` + `numbers.fnt`) from the client's font.

The font file itself never leaves memory: it is not cached, packed or published (card decision "Шрифт цифр", legal
report L-B2). Glyphs are white with a dark outline, as on the crystals; the player tints buffed and damaged values.
`render_outline` is the same digits with the outline apart (`numbers.outline.png` + `.fnt`): the fill, and how far a
pixel is from it, so that the player draws an outline of any width and colour.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFont

GLYPHS = "0123456789+-,./kMB?"  # design.md: stats, "+2", "1,4k", "3/7", sizes; a secret's "?"
SIZE = 64
STROKE = 5
PADDING = 2
ATLAS_WIDTH = 512
FILL = (255, 255, 255, 255)
SPREAD = 9  # px of the outline page round a glyph: the widest m_OutlineSize of the stats, 4.0 x 0.032 em, is 8.2 px
FINE = 4  # the distances are measured on the glyph drawn this many times larger
OUTLINE = (14, 18, 13, 255)  # the stat outline buildbgframe samples from the game (#0e120d)


@dataclass(frozen=True)
class NumbersAtlas:
    page: Image.Image
    fnt: str
    line_height: int


def render_numbers(font: ImageFont.FreeTypeFont, face: str, page_file: str = "numbers.png") -> NumbersAtlas:
    """`font` at `SIZE` px; the atlas rows are packed into `ATLAS_WIDTH`, height rounded up to a power of two."""
    cells = []
    for char in GLYPHS:
        left, top, right, bottom = font.getbbox(char, stroke_width=STROKE, anchor="ls")
        glyph = Image.new("RGBA", (right - left, bottom - top), (0, 0, 0, 0))
        ImageDraw.Draw(glyph).text(
            (-left, -top), char, font=font, fill=FILL, anchor="ls", stroke_width=STROKE, stroke_fill=OUTLINE
        )
        cells.append((char, glyph, left, top))
    return pack(font, face, page_file, cells, STROKE)


def render_outline(font: ImageFont.FreeTypeFont, face: str, page_file: str) -> NumbersAtlas:
    """The digits on the lines and advances of `render_numbers`. Red is the glyph's fill; green is 1 on it and falls
    to 0 at `SPREAD` px from its edge: an outline of w px is where green is above 1 - w / SPREAD."""
    fine = font.font_variant(size=font.size * FINE)
    cells = []
    for char in GLYPHS:
        left, top, right, bottom = font.getbbox(char, stroke_width=SPREAD, anchor="ls")
        size = (right - left, bottom - top)
        fill = Image.new("L", size, 0)
        ImageDraw.Draw(fill).text((-left, -top), char, font=font, fill=255, anchor="ls")
        large = Image.new("L", (size[0] * FINE, size[1] * FINE), 0)
        ImageDraw.Draw(large).text((-left * FINE, -top * FINE), char, font=fine, fill=255, anchor="ls")
        near = np.clip(1 - distances(np.asarray(large) > 127, size) / SPREAD, 0, 1)
        green = Image.fromarray(np.round(near * 255).astype(np.uint8))
        cells.append((char, Image.merge("RGBA", (fill, green, Image.new("L", size, 0), Image.new("L", size, 255))),
                      left, top))
    return pack(font, face, page_file, cells, SPREAD)


def distances(inside: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Distance in px from the centre of each pixel of `size` to the shape `inside`, drawn `FINE` times larger."""
    width, height = size
    padded = np.pad(inside, 1)
    core = padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
    y, x = np.nonzero(inside & ~core)  # the shape's border
    border = np.stack([(x + 0.5) / FINE, (y + 0.5) / FINE], axis=1)
    centres = np.stack(np.meshgrid(np.arange(width) + 0.5, np.arange(height) + 0.5), axis=-1).reshape(-1, 2)
    result = np.concatenate([np.sqrt(((part[:, None] - border[None]) ** 2).sum(axis=-1)).min(axis=1)
                             for part in np.array_split(centres, max(1, len(centres) // 512))])
    at = (centres * FINE).astype(int)
    result[inside[at[:, 1], at[:, 0]]] = 0
    return result.reshape(height, width)


def pack(font: ImageFont.FreeTypeFont, face: str, page_file: str, cells: list[tuple], outline: int) -> NumbersAtlas:
    """The page and `.fnt` of `cells` (character, picture, its left and top from the pen on the base line). The base
    line, line height and advances are `render_numbers`' for both pages."""
    ascent, descent = font.getmetrics()
    base = ascent + STROKE
    line_height = ascent + descent + 2 * STROKE

    x = y = row_height = 0
    placed = []
    for char, glyph, left, top in cells:
        if x + glyph.width + PADDING > ATLAS_WIDTH:
            x, y, row_height = 0, y + row_height + PADDING, 0
        placed.append((char, glyph, x, y, left, base + top, round(font.getlength(char)) + STROKE))
        x += glyph.width + PADDING
        row_height = max(row_height, glyph.height)
    height = 1 << (y + row_height - 1).bit_length()
    page = Image.new("RGBA", (ATLAS_WIDTH, height), (0, 0, 0, 0))

    lines = [
        f'info face="{face}" size={SIZE} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 '
        f"padding=0,0,0,0 spacing={PADDING},{PADDING} outline={outline}",
        f"common lineHeight={line_height} base={base} scaleW={ATLAS_WIDTH} scaleH={height} pages=1 packed=0",
        f'page id=0 file="{page_file}"',
        f"chars count={len(placed)}",
    ]
    for char, glyph, gx, gy, x_offset, y_offset, advance in placed:
        page.paste(glyph, (gx, gy))
        lines.append(
            f"char id={ord(char)} x={gx} y={gy} width={glyph.width} height={glyph.height} "
            f"xoffset={x_offset} yoffset={y_offset} xadvance={advance} page=0 chnl=15"
        )
    return NumbersAtlas(page=page, fnt="\n".join(lines) + "\n", line_height=line_height)
