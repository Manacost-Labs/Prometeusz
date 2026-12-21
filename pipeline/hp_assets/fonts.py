"""Raster digits for the stat crystals: a BMFont atlas (`numbers.png` + `numbers.fnt`) from the client's font.

The font file itself never leaves memory: it is not cached, packed or published (card decision "Шрифт цифр", legal
report L-B2). Glyphs are white with a dark outline, as on the crystals; the player tints buffed and damaged values.
"""

from __future__ import annotations

from dataclasses import dataclass

from PIL import Image, ImageDraw, ImageFont

GLYPHS = "0123456789+-,./kMB?"  # design.md: stats, "+2", "1,4k", "3/7", sizes; a secret's "?"
SIZE = 64
STROKE = 5
PADDING = 2
ATLAS_WIDTH = 512
FILL = (255, 255, 255, 255)
OUTLINE = (14, 18, 13, 255)  # the stat outline buildbgframe samples from the game (#0e120d)


@dataclass(frozen=True)
class NumbersAtlas:
    page: Image.Image
    fnt: str
    line_height: int


def render_numbers(font: ImageFont.FreeTypeFont, face: str, page_file: str = "numbers.png") -> NumbersAtlas:
    """`font` at `SIZE` px; the atlas rows are packed into `ATLAS_WIDTH`, height rounded up to a power of two."""
    ascent, descent = font.getmetrics()
    base = ascent + STROKE
    line_height = ascent + descent + 2 * STROKE

    cells = []
    for char in GLYPHS:
        left, top, right, bottom = font.getbbox(char, stroke_width=STROKE, anchor="ls")
        glyph = Image.new("RGBA", (right - left, bottom - top), (0, 0, 0, 0))
        ImageDraw.Draw(glyph).text(
            (-left, -top), char, font=font, fill=FILL, anchor="ls", stroke_width=STROKE, stroke_fill=OUTLINE
        )
        advance = round(font.getlength(char)) + STROKE
        cells.append((char, glyph, left, base + top, advance))

    x = y = row_height = 0
    placed = []
    for char, glyph, x_offset, y_offset, advance in cells:
        if x + glyph.width + PADDING > ATLAS_WIDTH:
            x, y, row_height = 0, y + row_height + PADDING, 0
        placed.append((char, glyph, x, y, x_offset, y_offset, advance))
        x += glyph.width + PADDING
        row_height = max(row_height, glyph.height)
    height = 1 << (y + row_height - 1).bit_length()
    page = Image.new("RGBA", (ATLAS_WIDTH, height), (0, 0, 0, 0))

    lines = [
        f'info face="{face}" size={SIZE} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 '
        f"padding=0,0,0,0 spacing={PADDING},{PADDING} outline={STROKE}",
        f"common lineHeight={line_height} base={base} scaleW={ATLAS_WIDTH} scaleH={height} pages=1 packed=0",
        f'page id=0 file="{page_file}"',
        f"chars count={len(placed)}",
    ]
    for char, glyph, gx, gy, x_offset, y_offset, advance in placed:
        page.alpha_composite(glyph, (gx, gy))
        lines.append(
            f"char id={ord(char)} x={gx} y={gy} width={glyph.width} height={glyph.height} "
            f"xoffset={x_offset} yoffset={y_offset} xadvance={advance} page=0 chnl=15"
        )
    return NumbersAtlas(page=page, fnt="\n".join(lines) + "\n", line_height=line_height)
