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
