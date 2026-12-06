"""Golden cards composed from the client's golden hand card (P2f): the painter, the card text, the renders step."""

import numpy as np
import pytest
from PIL import Image
from text_fakes import face

from hp_assets.manifest import lossless_webp
from hp_assets.renders import build_renders
from hp_assets.renders.golden import (
    SOURCE,
    Fit,
    Scene,
    card_text,
    paint,
    place,
    rich_lines,
    to_image,
    tokens,
)
from hp_assets.text import Chain
from hp_assets.verify import Check, check_renders

FIT = Fit(100.0, 0.0, 7.76)  # 512 x 776 pixels over x 0..5.12, z 0..7.76


def quad_scene(root, quads):
    """A scene of quads in the XZ plane: (name, (x0, z0, x1, z1), y, shader, colour RGBA or a texture name)."""
    meshes, materials, textures, nodes = [], [], [], []
    (root / "scene" / "mesh").mkdir(parents=True)
    (root / "scene" / "tex").mkdir(parents=True)
    for index, (name, (x0, z0, x1, z1), y, shader, colour) in enumerate(quads):
        pos = np.array([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], np.float32)
        uv = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)
        indices = np.array([0, 1, 2, 0, 2, 3], np.uint32)
        data = pos.tobytes() + uv.tobytes() + indices.tobytes()
        mesh_file = f"scene/mesh/{name}.bin"
        (root / mesh_file).write_bytes(data)
        meshes.append({"id": f"m{index}", "name": name, "vcount": 4, "pos": [0, 3], "uv0": [48, 2],
                       "sub": [[80, 6]], "file": mesh_file})
        texture_name = colour if isinstance(colour, str) else f"{name}_tex"
        image = Image.new("RGBA", (8, 8), (255, 255, 255, 255) if isinstance(colour, str) else colour)
        tex_file = f"scene/tex/{name}.webp"
        (root / tex_file).write_bytes(lossless_webp(image))
        textures.append({"id": f"t{index}", "name": texture_name, "w": 8, "h": 8, "file": tex_file})
        materials.append({"id": f"mat{index}", "name": name, "shader": shader,
                          "tex": {"_MainTex": {"tex": f"t{index}", "scale": [1, 1], "offset": [0, 0]}}})
        nodes.append({"path": f"Card/{name}", "mesh": f"m{index}", "mats": [f"mat{index}"], "visible": True,
                      "m": np.eye(4).reshape(-1).tolist()})
    return Scene(root, {"meshes": meshes, "materials": materials, "textures": textures,
                        "actors": {"card": {"nodes": nodes, "transforms": []}}})


def pixel(image: Image.Image, x: float, z: float) -> tuple:
    return image.getpixel((round((x - FIT.x0) * FIT.ppu), round((FIT.top - z) * FIT.ppu)))


def test_the_portrait_is_a_uv_map_the_card_fills_and_nearer_parts_cover_it(tmp_path):
    scene = quad_scene(tmp_path, [
        ("Portrait", (1, 4, 3, 6), 0.0, "Custom/Card/Unlit", "GenFX_white32x32"),
        ("Frame", (2, 4, 4, 6), 0.1, "Custom/Card/Unlit", (200, 0, 0, 255)),
    ])
    colour, slots = paint(scene, scene.parts(scene.instance("actors", "card"), lambda n: True), FIT)
    art = Image.new("RGBA", (64, 64), (0, 0, 0, 255))
    art.paste((0, 200, 0, 255), (0, 0, 32, 64))  # left half green, right half black
    slots["portrait"].fill(colour, art)
    image = to_image(colour)
    assert pixel(image, 1.5, 5) == (0, 200, 0, 255)  # the left half of the art, uncovered
    assert pixel(image, 2.5, 5) == (200, 0, 0, 255)  # the frame lies over the portrait
    assert pixel(image, 0.5, 5)[3] == 0


def test_a_multiply_shadow_darkens_and_a_transparent_part_goes_over_the_rest(tmp_path):
    scene = quad_scene(tmp_path, [
        ("Frame", (1, 1, 3, 3), 0.1, "Custom/Card/Unlit", (200, 100, 0, 255)),
        ("Shadow", (1, 1, 2, 3), 0.2, "Hero/Multiply/Multiply", (128, 128, 128, 255)),
        ("Plate", (2.5, 1, 3, 3), -1.0, "Hero/Unlit_Transparent", (0, 0, 255, 255)),
    ])
    colour, _ = paint(scene, scene.parts(scene.instance("actors", "card"), lambda n: True), FIT)
    image = to_image(colour)
    assert pixel(image, 1.5, 2)[:3] == (100, 50, 0)
    assert pixel(image, 2.2, 2)[:3] == (200, 100, 0)
    assert pixel(image, 2.8, 2)[:3] == (0, 0, 255)  # behind the frame, drawn over it as the transparent queue is


def test_a_strip_without_material_takes_the_card_s_render_texture_over_the_rest(tmp_path):
    scene = quad_scene(tmp_path, [
        ("Banner", (1, 1, 3, 2), 0.2, "Custom/Card/Unlit", (50, 50, 50, 255)),
        ("CurvedText", (1, 1, 3, 2), 0.0, "Custom/Card/Unlit", (0, 0, 0, 255)),
    ])
    actor = scene.instance("actors", "card")
    actor["nodes"][1]["mats"] = [None]
    parts = scene.parts(actor, lambda n: True, empty=True)
    colour, slots = paint(scene, parts, FIT, {"Card/CurvedText": "name"})
    texture = Image.new("RGBA", (40, 10), (0, 0, 0, 0))
    texture.paste((255, 255, 255, 255), (0, 0, 20, 10))  # text on the left half only
    slots["name"].fill(colour, texture)
    image = to_image(colour)
    assert pixel(image, 1.5, 1.5)[:3] == (255, 255, 255)
    assert pixel(image, 2.5, 1.5)[:3] == (50, 50, 50)


def test_a_picture_is_placed_centred_on_its_node_in_the_node_plane():
    canvas = Image.new("RGBA", (512, 776))
    picture = Image.new("RGBA", (20, 10), (255, 0, 0, 255))
    rotate = np.array([[1, 0, 0, 2], [0, 0, 1, 0], [0, 1, 0, 3], [0, 0, 0, 1]], float)  # local y -> z (up the card)
    place(canvas, picture, 0.05, rotate, FIT)
    assert pixel(canvas, 2.0, 3.0)[:3] == (255, 0, 0)
    assert pixel(canvas, 2.45, 3.0)[3] == 255 and pixel(canvas, 2.55, 3.0)[3] == 0  # 20 px x 0.05 = 1 unit wide
    assert pixel(canvas, 2.0, 3.2)[3] == 255 and pixel(canvas, 2.0, 3.3)[3] == 0


def test_card_text_keeps_bold_and_italic_and_drops_the_number_marks():
    text, manual = card_text("[x]<b>Rally:</b> Deal $2_damage.\n<i>(Twice per combat.)</i>")
    assert manual
    assert text == "<b>Rally:</b> Deal 2\u00a0damage.\n<i>(Twice per combat.)</i>"
    paragraphs = tokens(text)
    words = [(t.text, t.bold, t.italic) for t in paragraphs[0] if t.text.strip()]
    assert words[:2] == [("Rally:", True, False), ("Deal ", False, False)]
    assert all(t.italic for t in paragraphs[1])


def test_the_description_wraps_at_words_unless_the_card_breaks_its_own_lines():
    chain = Chain([face()])
    text = "After you play a Demon, deal 1 damage to your hero and gain +2/+2, twice."
    lines = rich_lines(text, False, 10.0, chain, 64)
    assert len(lines) > 1
    widths = [sum(chain.faces[0].at(64).getlength(t.text.rstrip()) for t in line) for line in lines]
    assert max(widths) <= 10.0 * 64 + 1
    assert len(rich_lines("one two\nthree", True, 0.1, chain, 64)) == 2


class FakeGolden:
    """GoldenRenders' surface for the renders step: draws a flat colour per card and language."""

    def __init__(self, cards_drawn):
        self.cards_drawn, self.composer, self.drawn, self.prepared = list(cards_drawn), None, [], []
        self.version = "1"

    def prepare(self, image):
        self.prepared.append(image.size)
        self.composer = object()

    def picture(self, card, locale, lang):
        self.drawn.append((card, lang))
        return Image.new("RGBA", (512, 776), (200, 160, 40, 255))

    def stamp(self, card, locale, lang):
        return f"{card}:{self.version}"

    def section(self, present):
        return {"source": SOURCE, "fit": {"ppu": 1.0}, "cards": sorted(present & set(self.cards_drawn))}


CARDS = {
    "BG19_010": {"type": "MINION", "normal": None, "golden": "BG19_010_G"},
    "BG19_010_G": {"type": "MINION", "normal": "BG19_010", "golden": None},
}
ENGLISH = [{"id": "BG19_010", "text": "x", "cost": 1}, {"id": "BG19_010_G", "text": "y", "cost": 1}]


def png(colour=(30, 90, 200, 255)) -> bytes:
    import io

    buffer = io.BytesIO()
    Image.new("RGBA", (512, 776), colour).save(buffer, "PNG")
    return buffer.getvalue()


def renders_of(tmp_path, golden, asked):
    def fetch(url):
        asked.append(url)
        return png() if "/bgs/" in url and url.endswith("/BG19_010.png") else None

    return build_renders(tmp_path / "pack", tmp_path / "cache", CARDS, "latest", "37.2.0.1", 1, fetch,
                         log=lambda _: None, english=ENGLISH, cdn_source=lambda card: False, golden=golden)


def test_golden_cards_are_composed_instead_of_asked_from_hearthstonejson(tmp_path):
    asked: list[str] = []
    golden = FakeGolden(["BG19_010_G"])
    section = renders_of(tmp_path, golden, asked)
    assert not [url for url in asked if "BG19_010_G" in url]
    assert golden.prepared == [(512, 776)]  # fitted on the normal minion's bgs render
    assert section["composed"] == {"source": SOURCE, "fit": {"ppu": 1.0}, "cards": ["BG19_010_G"]}
    assert section["count"] == {"ru": 2, "en": 2}
    assert section["missing"] == {"ru": [], "en": []}
    with Image.open(tmp_path / "pack" / "renders" / "ru" / "BG19_010_G.webp") as image:
        assert image.size == (512, 776)
    check = Check(tmp_path / "pack")
    summary = check_renders(check, section, CARDS)
    assert check.problems == []
    assert summary["rendersComposed"] == 1


def test_a_rebuild_draws_no_unchanged_golden_card_again_and_a_changed_one_once(tmp_path):
    golden = FakeGolden(["BG19_010_G"])
    renders_of(tmp_path, golden, [])
    file = tmp_path / "pack" / "renders" / "en" / "BG19_010_G.webp"
    written = file.stat().st_mtime_ns
    again = FakeGolden(["BG19_010_G"])
    renders_of(tmp_path, again, [])
    assert again.drawn == [] and file.stat().st_mtime_ns == written
    changed = FakeGolden(["BG19_010_G"])
    changed.version = "2"
    renders_of(tmp_path, changed, [])
    assert changed.drawn == [("BG19_010_G", "ru"), ("BG19_010_G", "en")]


def test_a_golden_card_no_longer_composed_loses_its_file_and_is_missing(tmp_path):
    renders_of(tmp_path, FakeGolden(["BG19_010_G"]), [])
    section = renders_of(tmp_path, FakeGolden([]), [])
    assert not (tmp_path / "pack" / "renders" / "en" / "BG19_010_G.webp").exists()
    assert section["missing"]["en"] == ["BG19_010_G"]
    assert section["composed"]["cards"] == []


@pytest.mark.parametrize(("change", "problem"), [
    (lambda s: s["composed"].update(source="hsjson:x"), "renders.composed source"),
    (lambda s: s["composed"].update(cards=["BG19_010"]), "not golden minions"),
])
def test_verify_fails_a_composed_section_that_does_not_match(tmp_path, change, problem):
    section = renders_of(tmp_path, FakeGolden(["BG19_010_G"]), [])
    change(section)
    check = Check(tmp_path / "pack")
    check_renders(check, section, CARDS)
    assert any(problem in p for p in check.problems), check.problems


def test_verify_fails_a_composed_card_without_its_file(tmp_path):
    section = renders_of(tmp_path, FakeGolden(["BG19_010_G"]), [])
    (tmp_path / "pack" / "renders" / "ru" / "BG19_010_G.webp").unlink()
    section["count"]["ru"] = 1
    section["missing"]["ru"] = []
    check = Check(tmp_path / "pack")
    check_renders(check, section, CARDS)
    assert any("without a ru file" in p for p in check.problems), check.problems

