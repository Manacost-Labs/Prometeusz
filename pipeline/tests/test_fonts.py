"""The digits atlases: the page as the player always drew it, and the one with the outline apart."""

import re

import numpy as np
from PIL import ImageFont

from hp_assets.fonts import GLYPHS, SPREAD, STROKE, distances, render_numbers, render_outline


def chars(fnt: str) -> dict[int, dict[str, int]]:
    rows = (re.findall(r"(\w+)=(-?\d+)", line) for line in fnt.splitlines() if line.startswith("char "))
    return {int(row[0][1]): {k: int(v) for k, v in row} for row in rows}


def test_both_atlases_put_a_glyph_in_the_same_place():
    font = ImageFont.load_default(64)
    plain, outline = render_numbers(font, "Belwe", "numbers.png"), render_outline(font, "Belwe", "numbers.outline.png")
    assert plain.line_height == outline.line_height and 'file="numbers.outline.png"' in outline.fnt
    a, b, more = chars(plain.fnt), chars(outline.fnt), SPREAD - STROKE
    assert a.keys() == b.keys() == {ord(c) for c in GLYPHS}
    for code, glyph in a.items():
        wide = b[code]
        assert (wide["xoffset"], wide["yoffset"]) == (glyph["xoffset"] - more, glyph["yoffset"] - more)
        assert (wide["width"], wide["height"]) == (glyph["width"] + 2 * more, glyph["height"] + 2 * more)
        assert wide["xadvance"] == glyph["xadvance"]


def test_green_cut_at_the_stroke_is_the_outline_of_the_plain_atlas():
    font = ImageFont.load_default(64)
    plain, outline = render_numbers(font, "Belwe", "a.png"), render_outline(font, "Belwe", "b.png")
    a, b, more = chars(plain.fnt)[ord("3")], chars(outline.fnt)[ord("3")], SPREAD - STROKE
    old = np.asarray(plain.page)[a["y"]:a["y"] + a["height"], a["x"]:a["x"] + a["width"]]
    new = np.asarray(outline.page)[b["y"] + more:, b["x"] + more:][:a["height"], :a["width"]]
    drawn = new[..., 1] / 255 > 1 - STROKE / SPREAD
    assert np.mean(drawn != (old[..., 3] > 127)) < 0.03
    assert np.mean((new[..., 0] > 127) != (old[..., 0] > 127)) < 0.01


def test_distances_are_to_the_edge_and_zero_inside():
    shape = np.zeros((8, 40), dtype=bool)
    shape[:, :8] = True  # two pixels wide at four times the size
    row = distances(shape, (10, 2))[0]
    assert row[0] == row[1] == 0 and abs(row[2] - 0.625) < 0.02 and abs(row[9] - 7.625) < 0.02
