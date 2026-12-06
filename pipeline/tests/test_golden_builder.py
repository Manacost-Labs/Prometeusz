"""The golden card builder itself (review P2f M2, QA Q3): what GoldenRenders puts on a card, its digest, the fit on
HearthstoneJSON's frame and the frame the Composer picks, on a synthetic golden hand card made of quads."""

import json

import numpy as np
import pytest
from PIL import Image
from text_fakes import FONT, face, uber_fields

from hp_assets.manifest import lossless_webp
from hp_assets.renders.golden import ACTOR, NORMAL_ACTOR, TIER_SPELL, Fit, GoldenRenders, Scene, fit_layout
from hp_assets.text import Chain

GOLD, DARK, BLUE, RED, WHITE = (200, 160, 40, 255), (40, 40, 40, 255), (0, 0, 255, 255), (255, 0, 0, 255), (
    250, 250, 250, 255)
FLAT = [0.7071068, 0.0, 0.0, 0.7071068]  # 90 degrees about X: a text node's Y along the card's Z
ROOT = "Card_Hand_Ally_Premium/RootObject"
BODY = (-1.0, -1.5, 1.0, 1.5)
PLATE = (-0.4, -1.4, 0.4, -1.2)
FIT = Fit(206.0, -1.0 - 50 / 206.0, 1.5 + 80 / 206.0)  # BODY in bgs_render()


class SceneMaker:
    """Pools and instances of quads in the XZ plane, written under `root/scene/`."""

    def __init__(self, root):
        self.root, self.scene = root, {"meshes": [], "materials": [], "textures": [], "actors": {}, "spells": {}}
        (root / "scene" / "mesh").mkdir(parents=True)
        (root / "scene" / "tex").mkdir(parents=True)

    def quad(self, group, key, path, rect, y, colour=GOLD, shader="Custom/Card/Unlit", visible=True, texture=None,
             material=True):
        index = len(self.scene["meshes"])
        x0, z0, x1, z1 = rect
        pos = np.array([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], np.float32)
        uv = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)
        data = pos.tobytes() + uv.tobytes() + np.array([0, 1, 2, 0, 2, 3], np.uint32).tobytes()
        (self.root / f"scene/mesh/q{index}.bin").write_bytes(data)
        self.scene["meshes"].append({"id": f"m{index}", "name": f"q{index}", "vcount": 4, "pos": [0, 3],
                                     "uv0": [48, 2], "sub": [[80, 6]], "file": f"scene/mesh/q{index}.bin"})
        mats = [None]
        if material:
            image = Image.new("RGBA", (8, 8), colour)
            (self.root / f"scene/tex/t{index}.webp").write_bytes(lossless_webp(image))
            self.scene["textures"].append({"id": f"t{index}", "name": texture or f"t{index}", "w": 8, "h": 8,
                                           "file": f"scene/tex/t{index}.webp", "sha256": str(colour)})
            self.scene["materials"].append({"id": f"mat{index}", "name": f"mat{index}", "shader": shader,
                                            "tex": {"_MainTex": {"tex": f"t{index}", "scale": [1, 1],
                                                                 "offset": [0, 0]}}})
            mats = [f"mat{index}"]
        instance = self.scene[group].setdefault(key, {"nodes": [], "transforms": [], "behaviours": []})
        instance["nodes"].append({"path": path, "mesh": f"m{index}", "mats": mats, "visible": visible,
                                  "m": np.eye(4).reshape(-1).tolist()})

    def text(self, path, position, **fields):
        instance = self.scene["actors"][ACTOR]
        transforms = instance["transforms"]
        if not transforms:
            transforms += [{"path": "Card_Hand_Ally_Premium", "parent": -1, "p": [0, 0, 0], "r": [0, 0, 0, 1],
                            "s": [1, 1, 1]},
                           {"path": ROOT, "parent": 0, "p": [0, 0, 0], "r": [0, 0, 0, 1], "s": [1, 1, 1]}]
        transforms.append({"path": f"{ROOT}/{path}", "parent": 1, "p": list(position), "r": FLAT, "s": [1, 1, 1]})
        instance["behaviours"].append({"path": f"{ROOT}/{path}", "class": "UberText",
                                       "fields": uber_fields(m_Font={"ref": FONT}, **fields)})

    def write(self):
        (self.root / "scene" / "scene.json").write_text(json.dumps(self.scene), encoding="utf-8")
        return self.scene


def golden_card(root, body=GOLD) -> dict:
    """The golden hand card, the normal one (its body places the card, its two-tribe plate) and the tier flag."""
    maker = SceneMaker(root)
    maker.quad("actors", ACTOR, f"{ROOT}/Mesh", BODY, 0.0, body)
    maker.quad("actors", ACTOR, f"{ROOT}/Mesh/PortraitFrame_mesh", (-0.5, 0.3, 0.5, 1.3), 0.05,
               texture="GenFX_white32x32")
    maker.quad("actors", ACTOR, f"{ROOT}/Mesh/NameBanner_mesh", (-0.9, -0.05, 0.9, 0.2), 0.1, DARK)
    maker.quad("actors", ACTOR, f"{ROOT}/Mesh/NameBanner_mesh/Card_InHand_Ally_CurvedText", (-0.9, -0.05, 0.9, 0.2),
               0.09, visible=False, material=False)
    maker.quad("actors", ACTOR, f"{ROOT}/RacePlate_mesh", PLATE, 0.12, RED, "Hero/Unlit_Transparent", False)
    maker.quad("actors", ACTOR, f"{ROOT}/Multi_RacePlate_mesh", PLATE, 0.12, RED, "Hero/Unlit_Transparent", False)
    maker.quad("actors", NORMAL_ACTOR, "Card_Hand_Ally/RootObject/Mesh", BODY, 0.0)
    maker.quad("actors", NORMAL_ACTOR, "Card_Hand_Ally/RootObject/Multi_RacePlate_mesh", PLATE, 0.12, BLUE,
               "Hero/Unlit_Transparent", False)
    tier = "Card_Hand_Ally_TechLevelManaGem/TechLevelSpellRoot/Shield/Root"
    maker.quad("spells", TIER_SPELL, f"{tier}/Bacon_TechLevel_Shield_Unlit", (-1.0, 1.1, -0.6, 1.5), 0.2, DARK)
    maker.quad("spells", TIER_SPELL, f"{tier}/Stars/Lv1/Star", (-0.95, 1.2, -0.85, 1.4), 0.3, RED, visible=False)
    maker.quad("spells", TIER_SPELL, f"{tier}/Stars/Lv2/Star", (-0.75, 1.2, -0.65, 1.4), 0.3, WHITE, visible=False)
    for name, position in (("Mesh/NameBanner_mesh/NameUberText", (0.0, 0.2, 0.07)),
                           ("Mesh/Description_mesh/PowersUberText", (0.0, 0.2, -0.6)),
                           ("RacePlate_mesh/RaceUberText", (0.0, 0.2, -1.3)),
                           ("Multi_RacePlate_mesh/Multi_RaceUberText", (0.0, 0.2, -1.3)),
                           ("AttackObject/AttackUberText", (-0.8, 0.2, -1.3)),
                           ("HealthObject/HealthUberText", (0.8, 0.2, -1.3))):
        maker.text(name, position, m_Width=1.9, m_Height=0.3, m_CharacterSize=5.0 if "Powers" not in name else 3.0)
    return maker.write()


def fonts(ref, locale):
    return Chain([face(ref)])


def strings(locale, tags):
    return {"GLOBAL_RACE_PET": "Beast", "GLOBAL_RACE_DEMON": "Demon", "GLOBAL_RACE_MURLOC": "Murloc"}


CARDS = {
    "BG1": {"type": "MINION", "normal": None, "golden": "BG1_G", "techLevel": 2, "attack": 1, "health": 3,
            "races": ["BEAST"], "name": {"en": "Rat", "ru": "Rat"}},
    "BG1_G": {"type": "MINION", "normal": "BG1", "golden": None, "techLevel": 0, "attack": 2, "health": 6,
              "races": ["BEAST"], "name": {"en": "Golden Rat", "ru": "Golden Rat"}},
    "BG2_G": {"type": "MINION", "normal": "BG2", "golden": None, "techLevel": 1, "attack": 4, "health": 4,
              "races": [], "name": {"en": "No Art", "ru": "No Art"}},
}
ART = {"alias": {"BG1_G": "BG1"}}
TEXTS = {"enUS": {"BG1_G": "Gain <b>+2/+2</b>."}, "ruRU": {"BG1_G": "Gain <b>+2/+2</b>."}}


def bgs_render() -> Image.Image:
    """HearthstoneJSON's frame for BODY: the body 412 px wide from x 50, its top at y 80."""
    image = Image.new("RGBA", (512, 776), (0, 0, 0, 0))
    image.paste((90, 90, 90, 255), (50, 80, 462, 698))
    return image


@pytest.fixture
def pack(tmp_path):
    root = tmp_path / "pack"
    root.mkdir()
    golden_card(root)
    (root / "art").mkdir()
    Image.new("RGBA", (64, 64), (0, 200, 0, 255)).save(root / "art" / "BG1.webp", "WEBP", lossless=True)
    return root


def renders(root, cards=CARDS, texts=TEXTS, string_source=strings, font_source=fonts):
    return GoldenRenders(root, json.loads(json.dumps(cards)), ART, json.loads(json.dumps(texts)), font_source,
                         string_source)


def test_the_body_of_the_normal_card_fits_hearthstonejson_s_frame(pack):
    scene = Scene(pack, json.loads((pack / "scene" / "scene.json").read_text(encoding="utf-8")))
    fit = fit_layout(scene, bgs_render())
    assert fit.ppu == pytest.approx(206.0, abs=0.5)
    assert fit.x0 == pytest.approx(-1.0 - 50 / 206.0, abs=0.01)
    assert fit.top == pytest.approx(1.5 + 80 / 206.0, abs=0.011)  # searched, not the body's own top


def test_a_card_takes_the_golden_stats_the_normal_tier_and_the_client_s_race_names(pack):
    golden = renders(pack)
    assert golden.cards_drawn == ["BG1_G"]  # BG2_G has no portrait in the pack
    golden.prepare(bgs_render())
    drawn = []
    golden.composer.compose = lambda card, locale: drawn.append(card) or Image.new("RGBA", (512, 776))
    golden.picture("BG1_G", "enUS", "en")
    [card] = drawn
    assert (card.card, card.name, card.text) == ("BG1_G", "Golden Rat", "Gain <b>+2/+2</b>.")
    assert (card.attack, card.health, card.tier, card.races) == (2, 6, 2, ["Beast"])
    assert card.art.getpixel((5, 5)) == (0, 200, 0, 255)


def test_an_earlier_fit_places_the_card_without_a_render(pack):
    golden = renders(pack)
    fit = Fit(206.0, -1.25, 1.9)
    assert golden.prepare(None, fit) == fit and golden.composer.fit == fit


EARLIER_FIT = Fit(206.0, -1.25, 1.9)


def stamp_of(root, fit=EARLIER_FIT, **kw):
    golden = renders(root, **kw)
    golden.prepare(None, fit)
    return golden.stamp("BG1_G", "enUS", "en")


def test_the_digest_follows_every_input_of_the_picture_and_nothing_else(pack, tmp_path):
    """QA P2f Q2/Q3, review m8/m9: a changed name, text, tier, stat, fit, portrait, scene, race name, font or the
    language's font modifier draws the card again."""
    base = stamp_of(pack)
    assert stamp_of(pack) == base
    for card, field, value in (("BG1_G", "name", {"en": "Other Rat", "ru": "Rat"}), ("BG1", "techLevel", 3),
                               ("BG1_G", "attack", 3), ("BG1_G", "health", 7)):
        changed = json.loads(json.dumps(CARDS))
        changed[card][field] = value
        assert stamp_of(pack, cards=changed) != base, field
    assert stamp_of(pack, fit=Fit(206.0, -1.25, 1.91)) != base
    assert stamp_of(pack, texts={"enUS": {"BG1_G": "Gain +4/+4."}}) != base
    assert stamp_of(pack, string_source=lambda locale, tags: {"GLOBAL_RACE_PET": "Zver"}) != base

    def other_font(ref, locale):
        changed = face(ref)
        changed.data = changed.data + b"\0"
        return Chain([changed])

    assert stamp_of(pack, font_source=other_font) != base
    assert stamp_of(pack, font_source=lambda ref, locale: Chain([face(ref)], size=1.3)) != base
    Image.new("RGBA", (64, 64), (1, 2, 3, 255)).save(pack / "art" / "BG1.webp", "WEBP", lossless=True)
    assert stamp_of(pack) != base
    other = tmp_path / "other"
    other.mkdir()
    golden_card(other, body=(10, 10, 10, 255))
    (other / "art").mkdir()
    (other / "art" / "BG1.webp").write_bytes((pack / "art" / "BG1.webp").read_bytes())
    assert stamp_of(other) != stamp_of(pack)


def picture(pack, tier=2, races=("BEAST",)):
    cards = json.loads(json.dumps(CARDS))
    cards["BG1"]["techLevel"] = tier
    cards["BG1_G"]["races"] = list(races)
    golden = renders(pack, cards=cards)
    golden.prepare(None, FIT)
    return golden.picture("BG1_G", "enUS", "en")


def at(image, x, z):
    return image.getpixel(tuple(round(v) for v in FIT.pixel((x, 0, z))))


def region(image, x0, z0, x1, z1) -> np.ndarray:
    left, top = FIT.pixel((x0, 0, z1))
    right, bottom = FIT.pixel((x1, 0, z0))
    return np.asarray(image.crop((round(left), round(top), round(right), round(bottom))))


def test_the_composer_picks_the_race_plate_and_the_tier_s_stars(pack):
    """One tribe: the golden name banner's atlas on the plate; two: the normal card's multi-tribe plate; none: no
    plate. The tier's stars only."""
    one, two, none = picture(pack, races=("BEAST",)), picture(pack, races=("BEAST", "DEMON")), picture(pack, races=())
    assert at(one, 0.38, -1.38)[:3] == DARK[:3]
    assert at(two, 0.38, -1.38)[:3] == BLUE[:3]
    assert at(none, 0.38, -1.38)[:3] == GOLD[:3]
    first, second = picture(pack, tier=1), picture(pack, tier=2)
    assert at(first, -0.9, 1.3)[:3] == RED[:3] and at(first, -0.7, 1.3)[:3] == DARK[:3]
    assert at(second, -0.7, 1.3)[:3] == WHITE[:3] and at(second, -0.9, 1.3)[:3] == DARK[:3]


def test_the_composed_card_holds_the_portrait_and_its_texts(pack):
    image = picture(pack)
    assert image.size == (512, 776)
    assert at(image, 0.0, 0.8)[:3] == (0, 200, 0)  # the portrait in its oval
    assert image.getpixel((5, 5))[3] == 0  # outside the card
    white = (region(image, -0.9, -0.05, 0.9, 0.2)[..., :3] > 230).all(axis=-1)
    assert white.any()  # the name on its strip
    assert (region(image, -1.0, -1.45, -0.6, -1.15)[..., :3] > 230).all(axis=-1).any()  # the golden attack
