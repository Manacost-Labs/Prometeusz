"""Portrait mask, atlas crop, mesh projection and the digits atlas on images drawn in the test."""

import numpy as np
import pytest
from fakes import FakeClient, FakeObject
from PIL import Image, ImageDraw, ImageFont

from hp_assets.extract import ObjectNotFound, crop_image, find_object, load_keys
from hp_assets.fonts import GLYPHS, render_numbers
from hp_assets.mask import ApertureError, portrait_mask
from hp_assets.mesh import View, render


def framed(hole=(20, 20, 43, 59), size=(64, 80)) -> Image.Image:
    image = Image.new("RGBA", size, (180, 140, 40, 255))
    ImageDraw.Draw(image).rectangle(hole, fill=(0, 0, 0, 0))
    return image


def test_the_mask_fills_the_aperture_and_grows_two_pixels_under_the_rim():
    alpha = np.asarray(portrait_mask(framed()).getchannel("A"))
    rows, columns = np.nonzero(alpha)
    assert (columns.min(), rows.min(), columns.max(), rows.max()) == (18, 18, 45, 61)
    assert alpha[40, 32] == 255
    assert alpha[5, 5] == 0


def test_a_half_transparent_rim_counts_as_hole_up_to_alpha_145():
    image = framed()
    ImageDraw.Draw(image).rectangle((18, 18, 19, 61), fill=(0, 0, 0, 145))
    alpha = np.asarray(portrait_mask(image, grow=0).getchannel("A"))
    assert alpha[30, 18] == 255
    ImageDraw.Draw(image).rectangle((18, 18, 19, 61), fill=(0, 0, 0, 146))
    alpha = np.asarray(portrait_mask(image, grow=0).getchannel("A"))
    assert alpha[30, 18] == 0


def test_an_open_frame_is_refused():
    with pytest.raises(ApertureError):
        portrait_mask(framed(hole=(20, 0, 43, 59)))


def test_an_opaque_seed_is_refused():
    with pytest.raises(ApertureError):
        portrait_mask(framed(), seed=(2, 2))


def test_crop_cuts_an_atlas_without_resampling():
    atlas = Image.new("RGBA", (16, 16))
    atlas.putpixel((5, 6), (1, 2, 3, 4))
    piece = crop_image(atlas, (5, 6, 3, 2))
    assert piece.size == (3, 2)
    assert piece.getpixel((0, 0)) == (1, 2, 3, 4)
    with pytest.raises(ValueError):
        crop_image(atlas, (10, 10, 8, 8))


QUAD = np.array([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], dtype=float)
QUAD_UV = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=float)
QUAD_FACES = [[(0, 0), (1, 1), (2, 2)], [(0, 0), (2, 2), (3, 3)]]


def test_a_quad_mesh_projects_its_texture_upright():
    texture = Image.new("RGBA", (2, 2))
    texture.putpixel((0, 0), (255, 0, 0, 255))  # top-left texel = v 1
    texture.putpixel((1, 1), (0, 0, 255, 255))  # bottom-right texel = v 0
    image = render(QUAD, QUAD_UV, QUAD_FACES, texture, View("xy", False, (0, 0, 1, 1), 40))
    assert image.size == (40, 40)
    assert image.getpixel((5, 5)) == (255, 0, 0, 255)
    assert image.getpixel((34, 34)) == (0, 0, 255, 255)


def test_flip_puts_the_minimum_of_the_second_axis_on_top():
    texture = Image.new("RGBA", (2, 2))
    texture.putpixel((0, 0), (255, 0, 0, 255))
    image = render(QUAD, QUAD_UV, QUAD_FACES, texture, View("xy", True, (0, 0, 1, 1), 40))
    assert image.getpixel((5, 34)) == (255, 0, 0, 255)


def test_what_lies_under_a_covering_mesh_is_cut_out():
    frame = QUAD.copy()  # at z 0, the frame's height axis for an "xy" view
    cover = np.array([[0.25, 0.25, 0.5], [0.75, 0.25, 0.5], [0.75, 0.75, 0.5], [0.25, 0.75, 0.5]], dtype=float)
    texture = Image.new("RGBA", (2, 2), (200, 160, 60, 255))
    image = render(frame, QUAD_UV, QUAD_FACES, texture, View("xy", False, (0, 0, 1, 1), 40), (cover, QUAD_FACES))
    assert image.getpixel((20, 20))[3] == 0
    assert image.getpixel((3, 3)) == (200, 160, 60, 255)


def test_the_digits_atlas_lists_every_glyph_inside_its_page():
    atlas = render_numbers(ImageFont.load_default(64), "Free")
    lines = atlas.fnt.splitlines()
    chars = [dict(part.split("=") for part in line.split()[1:]) for line in lines if line.startswith("char ")]
    assert [chr(int(c["id"])) for c in chars] == list(GLYPHS)
    assert 'page id=0 file="numbers.png"' in lines
    width, height = atlas.page.size
    assert (width, height & (height - 1)) == (512, 0)
    for char in chars:
        x, y, w, h = (int(char[k]) for k in ("x", "y", "width", "height"))
        assert w > 0 and h > 0 and x + w <= width and y + h <= height
        assert atlas.page.crop((x, y, x + w, y + h)).getchannel("A").getextrema()[1] == 255


def test_glyphs_are_white_with_a_dark_outline():
    atlas = render_numbers(ImageFont.load_default(64), "Free")
    pixels = np.asarray(atlas.page).reshape(-1, 4)
    opaque = {tuple(pixel[:3]) for pixel in pixels[pixels[:, 3] == 255]}
    assert (255, 255, 255) in opaque
    assert (14, 18, 13) in opaque


def test_keys_toml_parses_crops_options_and_sources(tmp_path):
    keys = tmp_path / "keys.toml"
    keys.write_text(
        """
[keys."minion.frame"]
bundle = "initial_bgs_global-1-texture-0.unity3d"
object = "Frame"
crop = [1, 2, 3, 4]
why = "the in-play frame"

[keys."minion.mask"]
kind = "derived"
derive = "minion.frame"
seed = [10, 20]
""",
        encoding="utf-8",
    )
    specs = load_keys(keys)
    assert specs["minion.frame"].crop == (1, 2, 3, 4)
    assert specs["minion.frame"].source == "initial_bgs_global-1-texture-0.unity3d:Frame"
    assert specs["minion.mask"].options == {"seed": [10, 20]}
    assert specs["minion.mask"].source == "derived:minion.frame"


def test_an_object_is_found_in_its_family_after_a_patch_renames_the_bundle():
    renamed = "initial_base_global-feedf00d-mesh-0.unity3d"
    mesh = FakeObject(5, "Mesh", "Hero_Mesh_Frame")
    client = FakeClient({renamed: [mesh], "initial_base_global-00000000-texture-0.unity3d": []})
    bundle, found = find_object(client, "initial_base_global-50c8f3bf-mesh-0.unity3d",
                                "initial_base_global-*-mesh-*.unity3d", "Mesh", "Hero_Mesh_Frame")
    assert (bundle, found) == (renamed, mesh)
    with pytest.raises(ObjectNotFound):
        find_object(client, "initial_base_global-50c8f3bf-mesh-0.unity3d", "", "Mesh", "Hero_Mesh_Frame")
