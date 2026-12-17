"""The hand cards' words (P2w): boxes, masks, the section's layout and its check."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

from PIL import Image

from hp_assets import words


def kind(name_box=(1.9, 0.3), text_box=(1.95, 0.87)) -> words.Kind:
    style = lambda box, fill, outline: SimpleNamespace(box=box, fill=fill, outline=outline)  # noqa: E731
    return words.Kind(style(name_box, (1.0, 1.0, 1.0, 1.0), (0.0, 0.0, 0.0, 1.0)), None,
                      style(text_box, (0.1176, 0.0912, 0.0646, 1.0), None), None)


def test_sheet_stacks_the_name_twice_then_the_text():
    k = kind()
    (nw, nh), (tw, th) = k.size("name"), k.size("text")
    assert (nw, nh) == (round(1.9 * words.UNIT), round(0.3 * words.UNIT))
    assert k.sheet() == (max(nw, tw), 2 * nh + th)
    layout = words.section_layout(k)
    assert layout["name"]["fill"] == [0, nh, nw, nh]
    assert layout["text"]["shape"] == [0, 2 * nh, tw, th]
    assert layout["size"] == list(k.sheet())
    assert layout["name"]["outline"] == [0.0, 0.0, 0.0, 1.0]


def minion() -> words.Kind:
    k = kind()
    plate = lambda h: SimpleNamespace(box=(0.85, h), fill=(1.0, 1.0, 1.0, 1.0), outline=(0.08, 0.06, 0.04, 1.0))  # noqa: E731
    k.race, k.multi, k.underwear = plate(0.17), plate(0.27), 0.17
    return k


def test_a_minion_s_sheet_adds_the_race_strip_under_the_text():
    k = minion()
    (nw, nh), (tw, th) = k.size("name"), k.size("text")
    rh, mh = k.size("race")[1], k.size("multi")[1]
    assert k.strip() == max(rh, mh) == mh
    assert k.sheet() == (max(nw, tw), 2 * nh + th + 2 * mh)
    layout = words.section_layout(k)
    top = 2 * nh + th
    assert layout["race"]["shape"] == [0, top, k.size("race")[0], rh]
    assert layout["race"]["fill"] == [0, top + mh, k.size("race")[0], rh]
    assert layout["multiRace"]["fill"] == [0, top + mh, k.size("multi")[0], mh]
    assert layout["multiRace"]["box"] == [0.85, 0.27]
    assert layout["text"]["raced"] == 0.83
    assert "race" not in words.section_layout(kind()) and "raced" not in words.section_layout(kind())["text"]


def test_the_text_box_keeps_its_bottom_for_the_race_plate():
    k = minion()
    assert words.text_box(k, []) == (1.95, 0.87)
    assert words.text_box(k, ["Beast"]) == (1.95, 0.87 * 0.83)
    assert words.text_box(kind(), ["Beast"]) == (1.95, 0.87)


def test_race_names_come_from_the_client_strings_a_line_each():
    strings = {"GLOBAL_RACE_PET": "P", "GLOBAL_RACE_UNDEAD": "U"}
    assert words.race_tags({"A": {"races": ["BEAST"]}, "B": {"races": ["UNDEAD", "DRAGON"]}, "C": {}}) == {
        "GLOBAL_RACE_PET", "GLOBAL_RACE_UNDEAD", "GLOBAL_RACE_DRAGON"}
    assert words.race_names(["BEAST", "UNDEAD", "DRAGON"], strings) == ["P", "U", "Dragon"]
    assert words.race_text(["U", "D"]) == "U\nD"


def test_the_stamp_changes_with_the_races_and_keeps_older_stamps():
    assert words.stamp("k", "n", "t") == words.stamp("k", "n", "t", [])
    assert words.stamp("k", "n", "t", ["U"]) != words.stamp("k", "n", "t")


def test_boxed_centres_and_cuts_what_overflows():
    picture = Image.new("RGBA", (10, 4), (255, 255, 255, 255))
    small = words.boxed(picture, 1 / words.UNIT, (20, 10))
    assert small.size == (20, 10)
    assert small.getbbox() == (5, 3, 15, 7)
    wide = words.boxed(picture, 4 / words.UNIT, (20, 10))
    assert wide.size == (20, 10) and wide.getpixel((0, 5))[3] == 255


def test_masks_split_fill_from_outline_by_brightness():
    image = Image.new("RGBA", (3, 1))
    image.putpixel((0, 0), (255, 255, 255, 255))  # fill
    image.putpixel((1, 0), (0, 0, 0, 255))  # outline
    image.putpixel((2, 0), (0, 0, 0, 0))  # nothing
    fill, shape = words.masks(image, (1, 1, 1, 1), (0, 0, 0, 1))
    assert [fill.getpixel((x, 0)) for x in range(3)] == [255, 0, 0]
    assert [shape.getpixel((x, 0)) for x in range(3)] == [255, 255, 0]
    same, alpha = words.masks(image, (0.1, 0.1, 0.1, 1), None)
    assert [same.getpixel((x, 0)) for x in range(3)] == [alpha.getpixel((x, 0)) for x in range(3)] == [255, 255, 0]


def test_check_lists_the_pictures_and_counts_them(tmp_path: Path):
    for lang in words.LANGS:
        folder = tmp_path / words.DIR / lang
        folder.mkdir(parents=True)
        (folder / "CS2_029.webp").write_bytes(b"x")
    failures: list[str] = []
    check = SimpleNamespace(root=tmp_path, listed=set(), fail=failures.append)
    layout = {"MINION": words.section_layout(kind())}
    section = {"pattern": words.PATTERN, "layout": {lang: layout for lang in words.LANGS},
               "count": {lang: 1 for lang in words.LANGS}}
    words.check(check, section)
    assert failures == []
    assert check.listed == {f"{words.DIR}/{lang}/CS2_029.webp" for lang in words.LANGS}
    words.check(check, {**section, "count": {"ru": 2, "en": 1}})
    assert len(failures) == 1 and "count.ru" in failures[0]
