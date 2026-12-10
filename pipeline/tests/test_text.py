"""The text section: client strings drawn with the client's font for the scene's UberTexts (P2f)."""

import json
import math
import shutil
from types import SimpleNamespace

import numpy as np
import pytest
from conftest import ALL_MINION_TYPE_TAGS
from PIL import Image, ImageFont
from text_fakes import CARDS, FONT, face, fonts, strings, text_scene, uber_fields

from hp_assets import text
from hp_assets.client import ClientRunning
from hp_assets.manifest import lossy_webp, sha256_hex
from hp_assets.text import (
    Chain,
    TextError,
    build_text,
    cmap_chars,
    draw,
    layout,
    read_strings,
    style_of,
    text_plane,
)
from hp_assets.text.client import ClientFonts, fallback_chain
from hp_assets.text.verify import check_text
from hp_assets.verify import Check

UBER = ("actors", "hero.choice", "Bacon_Leaderboard_Hero/RootObject/NameUberText")


def style(**changes):
    return style_of("heroName", uber_fields(**changes), "enUS", UBER, 64)


def test_the_cmap_lists_what_the_font_maps():
    chars = cmap_chars(ImageFont.load_default(10).font_bytes)
    assert ord("A") in chars and ord("z") in chars
    assert ord("Ж") not in chars


def test_a_name_wider_than_the_box_wraps_at_a_word_and_keeps_its_size():
    chain = Chain([face()])
    block = layout("Death Speaker Blackthorn", style(), chain, set())
    assert block.lines == ["Death Speaker", "Blackthorn"]
    assert block.scale == 1.0
    assert layout("Rokara", style(), chain, set()).lines == ["Rokara"]


def test_a_block_taller_than_its_box_shrinks_until_it_fits():
    chain = Chain([face()])
    tall = style(m_Height=0.2, m_WordWrap=0)
    block = layout("Reroll", tall, chain, set())
    assert block.lines == ["Reroll"]
    assert block.height * tall.em * block.scale == pytest.approx(0.2, rel=1e-3)
    assert layout("Reroll", style(m_Height=0.2, m_WordWrap=0, m_ResizeToFit=0), chain, set()).scale == 1.0


def test_shrinking_lets_more_words_share_a_line():
    chain = Chain([face()])
    narrow = style(m_Width=0.9, m_Height=0.25)
    block = layout("Death Speaker Blackthorn", narrow, chain, set())
    assert block.scale < 1.0
    assert block.width * narrow.em * block.scale <= 0.9 + 1e-6
    assert block.height * narrow.em * block.scale <= 0.25 + 1e-6


def test_the_locale_adjustment_of_the_language_applies_and_others_do_not():
    adjust = {"m_LocaleAdjustments": [{"m_Locale": 7, "m_FontSizeModifier": 0.5, "m_LineSpaceModifier": 2.0,
                                       "m_OutlineModifier": 2.0, "m_Width": 0.0, "m_Height": 0.9}]}
    russian = style_of("x", uber_fields(m_LocalizedSettings=adjust), "ruRU", UBER, 64)
    english = style_of("x", uber_fields(m_LocalizedSettings=adjust), "enUS", UBER, 64)
    assert russian.em == pytest.approx(english.em / 2)
    assert (russian.line_spacing, russian.outline_width, russian.box) == (2.0, 2 * english.outline_width, (1.6, 0.9))


def test_a_character_the_font_lacks_comes_from_its_fallback_or_is_listed():
    without_z = face(chars="".join(chr(c) for c in range(32, 127) if chr(c) != "Z"))
    missing = set()
    runs = Chain([without_z, face("b:Fallback")]).runs("N'Zoth", missing)
    assert [(f.source, run) for f, run in runs] == [(FONT, "N'"), ("b:Fallback", "Z"), (FONT, "oth")]
    assert not missing
    Chain([without_z]).runs("N'Zoth Ж", missing)
    assert missing == {"Z", "Ж"}


def test_the_picture_holds_the_block_centred_with_its_outline_under_the_fill():
    chain = Chain([face()])
    named = style()
    block = layout("Rokara", named, chain, set())
    picture = draw(block, named, chain, set())
    image = np.asarray(picture.image)
    width, height = round(block.width * 64), round(block.height * 64)
    assert abs(picture.image.width - 2 * picture.pad - width) <= 1
    assert abs(picture.image.height - 2 * picture.pad - height) <= 1
    edge = np.concatenate([image[0, :, 3], image[-1, :, 3], image[:, 0, 3], image[:, -1, 3]])
    assert edge.max() == 0  # nothing of the outline is cut
    opaque = image[..., 3] == 255
    colours = {tuple(px) for px in image[opaque][:, :3]}
    assert (255, 255, 255) in colours and (0, 0, 0) in colours  # white fill, black outline
    assert picture.baseline == round(picture.pad + 0.978 * 64)


def test_a_shadow_is_drawn_below_the_text():
    chain = Chain([face()])
    shaded = style(m_Outline=0, m_Shadow=1, m_ShadowOffset=4.0, m_ShadowBlur=0.0,
                   m_ShadowColor={"r": 0.0, "g": 0.0, "b": 1.0, "a": 1.0})
    picture = draw(layout("I", shaded, chain, set()), shaded, chain, set())
    image = np.asarray(picture.image)
    blue = np.argwhere((image[..., 2] > 200) & (image[..., 0] < 50) & (image[..., 3] > 200))
    white = np.argwhere((image[..., :3] > 200).all(-1) & (image[..., 3] > 200))
    assert blue[:, 0].max() > white[:, 0].max()


def test_client_strings_are_read_by_tag_with_line_breaks(tmp_path):
    (tmp_path / "GLUE.txt").write_text("TAG\tTEXT\tCOMMENT\nGLUE_BACON_REROLL\tReroll\t\nOTHER\tx\n", encoding="utf-8")
    (tmp_path / "GAMEPLAY.txt").write_text("GLOBAL_CONFIRM\tOne\\nTwo\tcomment\n", encoding="utf-8-sig")
    assert read_strings(tmp_path, {"GLUE_BACON_REROLL", "GLOBAL_CONFIRM", "ABSENT"}) == {
        "GLUE_BACON_REROLL": "Reroll", "GLOBAL_CONFIRM": "One\nTwo"}


def build(root, cards=CARDS, **kw):
    return build_text(root, text_scene(), cards, kw.pop("strings", strings), kw.pop("fonts", fonts), log=lambda _: None,
                      **kw)


def test_the_section_draws_every_hero_name_and_client_string_in_both_languages(tmp_path):
    section = build(tmp_path)
    keys = set(section["strings"])
    assert {"heroName.BG20_HERO_100", "heroName.TB_BaconShop_HERO_56", "heroChoice.title", "heroChoice.reroll",
            "heroChoice.confirm", "place.1", "place.8", "armor.0", "armor.99", "health.99"} <= keys
    assert "heroName.BG19_010" not in keys
    assert section["count"] == {"ru": len(keys), "en": len(keys)}
    blackthorn = section["strings"]["heroName.TB_BaconShop_HERO_56"]
    assert blackthorn["style"] == "heroName" and blackthorn["source"] == "cards.json:TB_BaconShop_HERO_56"
    assert blackthorn["en"]["lines"] == ["Death Speaker", "Blackthorn"]
    assert blackthorn["ru"]["text"] == "Blackthorn"
    with Image.open(tmp_path / blackthorn["en"]["file"]) as image:
        assert image.format == "WEBP" and image.size == (blackthorn["en"]["w"], blackthorn["en"]["h"])
    styles = section["styles"]
    assert styles["heroName"]["font"] == {"ru": FONT.replace("Belwe_Outline", "BNT85_Outline"), "en": FONT}
    assert styles["armor"]["uberText"] == {"section": "spells", "key": "hero.armor",
                                           "path": "Hero_Armor/Armor/ArmorText"}
    assert section["strings"]["armor.12"]["en"]["text"] == "12"
    unit = styles["heroName"]["em"]["en"] / 64
    assert blackthorn["en"]["size"] == [round(blackthorn["en"]["w"] * unit, 5), round(blackthorn["en"]["h"] * unit, 5)]


def test_the_armor_and_health_outlines_are_thinned_to_the_video_and_say_why(tmp_path):
    # every UberText of the fake scene has the same fields: only OUTLINE_FIT tells the styles apart
    section = build(tmp_path)
    styles = section["styles"]
    armor, health, name = styles["armor"], styles["health"], styles["heroName"]
    assert name["outlineWidth"] == pytest.approx(3.0 * 0.032) and "outlineFit" not in name
    assert armor["outlineWidth"] == pytest.approx(3.0 * 0.032 * 0.53)
    assert health["outlineWidth"] == pytest.approx(3.0 * 0.032 * 0.55)
    assert armor["outlineFit"]["scale"] == 0.53 and "0.332" in armor["outlineFit"]["why"]
    armor_file = tmp_path / section["strings"]["armor.12"]["en"]["file"]
    health_file = tmp_path / section["strings"]["health.12"]["en"]["file"]
    def outline_pixels(file) -> int:
        with Image.open(file) as image:
            rgba = np.asarray(image.convert("RGBA"))
        return int(((rgba[..., 3] > 128) & (rgba[..., :3].max(axis=2) < 64)).sum())

    assert outline_pixels(armor_file) < outline_pixels(health_file)  # the same glyphs, less outline around them


def test_a_rebuild_rewrites_no_picture_and_drops_strings_no_longer_wanted(tmp_path):
    build(tmp_path)
    before = {p: p.stat().st_mtime_ns for p in (tmp_path / "text").rglob("*.webp")}
    fewer = {k: v for k, v in CARDS.items() if k != "BG20_HERO_100"}
    build(tmp_path, fewer)
    after = {p: p.stat().st_mtime_ns for p in (tmp_path / "text").rglob("*.webp")}
    gone = {tmp_path / "text" / lang / "heroName.BG20_HERO_100.webp" for lang in ("ru", "en")}
    assert set(before) - set(after) == gone
    assert all(after[p] == before[p] for p in after)


def test_a_client_string_missing_in_a_language_stops_the_step(tmp_path):
    def partial(locale, tags):
        found = strings(locale, tags)
        if locale == "ruRU":
            del found["GLOBAL_CONFIRM"]
        return found

    with pytest.raises(TextError, match="GLOBAL_CONFIRM"):
        build(tmp_path, strings=partial)


def test_an_uber_text_gone_from_the_scene_stops_the_step(tmp_path):
    scene = text_scene()
    del scene["spells"]["hero.armor"]
    with pytest.raises(TextError, match="ArmorText"):
        build_text(tmp_path, scene, CARDS, strings, fonts, log=lambda _: None)


def test_without_strict_a_style_whose_uber_text_is_not_in_the_scene_waits(tmp_path):
    """Review P2f m3: text.build on a pack whose scene has not got a new actor yet draws the rest and lists the
    style as pending; verify reports it, not fails it."""
    scene = text_scene()
    del scene["spells"]["hero.armor"]
    section = build_text(tmp_path, scene, CARDS, strings, fonts, log=lambda _: None, strict=False)
    assert section["pending"] == ["armor"] and "armor" not in section["styles"]
    assert "armor.1" not in section["strings"] and "health.1" in section["strings"]
    (tmp_path / "scene").mkdir()
    (tmp_path / "scene" / "scene.json").write_text(json.dumps(scene), encoding="utf-8")
    check = Check(tmp_path)
    summary = check_text(check, section, CARDS, {"file": "scene/scene.json"})
    assert check.problems == [] and summary["textPending"] == ["armor"]
    live = Check(tmp_path)  # review P2f m7: the live pack's own check does not pass a waiting style
    check_text(live, section, CARDS, {"file": "scene/scene.json"}, current=True)
    assert live.problems == ["text styles ['armor'] wait for their strings: run python -m hp_assets.text.build"]


def test_a_hero_skin_has_no_name_picture_its_ribbon_shows_its_hero_s(tmp_path):
    """Review P2f m1: the choice's ribbon of a skin shows its hero's name: heroName.<parent>."""
    section = build(tmp_path)
    assert "heroName.BG22_HERO_007_SKIN_At" not in section["strings"]
    assert section["strings"]["heroName.TB_BaconShop_HERO_56"]["en"]["text"] == "Death Speaker Blackthorn"


def test_em_and_box_are_per_language(tmp_path):
    """QA P2f Q6: a ruRU adjustment of the box reaches the Russian strings only."""
    scene = text_scene()
    reroll = scene["actors"]["hero.choice.reroll"]["behaviours"][0]["fields"]
    reroll["m_LocalizedSettings"] = {"m_LocaleAdjustments": [{"m_Locale": 7, "m_Width": 2.0, "m_Height": 0.0,
                                                              "m_FontSizeModifier": 0.5}]}
    section = build_text(tmp_path, scene, CARDS, strings, fonts, log=lambda _: None)
    style = section["styles"]["rerollButton"]
    assert style["box"]["ru"] == [2.0, 0.5] and style["box"]["en"] == [1.6, 0.5]
    assert style["em"]["ru"] == pytest.approx(style["em"]["en"] / 2)


def test_the_game_starting_during_the_step_stops_it(tmp_path):
    calls = []

    def guard(force=False):
        calls.append(force)
        if len(calls) == 2:
            raise ClientRunning(["Hearthstone.exe"])

    with pytest.raises(ClientRunning):
        build(tmp_path, guard=guard)


def write_scene(root):
    (root / "scene").mkdir(parents=True, exist_ok=True)
    (root / "scene" / "scene.json").write_text(json.dumps(text_scene()), encoding="utf-8")


def checked(root, section, cards=CARDS):
    check = Check(root)
    summary = check_text(check, section, cards, {"file": "scene/scene.json"})
    return check, summary


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    """One pack with its scene and text section; tests change copies of the section only."""
    root = tmp_path_factory.mktemp("text-pack")
    write_scene(root)
    return root, build(root)


def test_verify_passes_the_section_and_lists_its_files(built):
    root, section = built
    check, summary = checked(root, section)
    assert check.problems == []
    count = len(section["strings"])
    assert summary == {"text": f"ru {count}, en {count}", "textMissingGlyphs": 0, "textPending": []}
    assert len([f for f in check.listed if f.startswith("text/")]) == 2 * count


@pytest.mark.parametrize(("change", "problem"), [
    (lambda s, c: s["strings"].pop("heroName.BG20_HERO_100"), "text lacks 1 strings"),
    (lambda s, c: c.update({"BG99_HERO": {"type": "HERO", "name": {"en": "X", "ru": "X"}}}), "text lacks 1 strings"),
    (lambda s, c: s["strings"]["place.1"].update(source="strings:OTHER"), "style/source"),
    (lambda s, c: s["styles"]["armor"]["uberText"].update(path="Hero_Armor/Gone"), "no UberText"),
    (lambda s, c: s["styles"]["armor"]["font"].update(ru="BNT85_Outline"), "not a client font"),
    (lambda s, c: s["strings"]["armor.1"]["en"].update(sha256="0" * 64), "sha256 of text/en/armor.1.webp"),
    (lambda s, c: s["strings"]["armor.1"]["ru"].update(w=1), "manifest says 1x"),
    (lambda s, c: s["count"].update(en=1), "text.count.en is 1"),
    (lambda s, c: s["strings"]["choice.hide"]["ru"].update(block=[9.0, 0.1]), "larger than its UberText's box"),
    # review P2f m7: no hero name at all, and heroName not pending
    (lambda s, c: [s["styles"].pop("heroName")] + [s["strings"].pop(k) for k in list(s["strings"])
                                                    if k.startswith("heroName.")],
     "text styles ['heroName'] are neither drawn nor pending"),
])
def test_verify_fails_a_section_that_does_not_match_the_pack(built, change, problem):
    root, section = built
    section, cards = json.loads(json.dumps(section)), json.loads(json.dumps(CARDS))
    change(section, cards)
    check, _ = checked(root, section, cards)
    assert any(problem in p for p in check.problems), check.problems


def test_verify_wants_the_text_pictures_lossless(built, tmp_path):
    """R6: lossy text pictures are larger (1.25 -> 1.70 MB) and soften the letters; they stay lossless (P2h)."""
    root, section = built
    copy = tmp_path / "pack"
    shutil.copytree(root, copy)
    picture = section["strings"]["armor.1"]["en"]
    with Image.open(copy / picture["file"]) as image:
        data = lossy_webp(image.convert("RGBA"), 90)
    (copy / picture["file"]).write_bytes(data)
    section = json.loads(json.dumps(section))
    section["strings"]["armor.1"]["en"]["sha256"] = sha256_hex(data)
    check, _ = checked(copy, section)
    assert check.problems == ["text armor.1 en: text/en/armor.1.webp is lossy WebP, the text pictures are lossless"]


def test_a_pack_without_the_section_passes_and_reports_nothing(tmp_path):
    check, summary = checked(tmp_path, None)
    assert (check.problems, summary) == ([], {})


class FakeFont:
    def __init__(self, path_id, name, objects, fallbacks=(), data=b"font"):
        self.path_id, self.type, self.name = path_id, SimpleNamespace(name="Font"), name
        self.assets_file = SimpleNamespace(objects=objects)
        self.fields = SimpleNamespace(m_Name=name, m_FontSize=24.0, m_LineSpacing=30.0, m_Ascent=24.0,
                                      m_FontData=data, m_FallbackFonts=[SimpleNamespace(m_FileID=0, m_PathID=p)
                                                                        for p in fallbacks])

    def peek_name(self):
        return self.name

    def read(self):
        return self.fields


def font_bytes():
    return ImageFont.load_default(10).font_bytes


def test_a_font_brings_its_fallbacks_once_in_order():
    objects = {}
    objects[1] = FakeFont(1, "Belwe_Outline", objects, fallbacks=(2, 3), data=font_bytes())
    objects[2] = FakeFont(2, "BlizzardGlobal", objects, fallbacks=(1,), data=font_bytes())
    objects[3] = FakeFont(3, "Belwe", objects, data=font_bytes())
    faces = fallback_chain(objects[1], "global.unity3d")
    assert [f.source for f in faces] == ["global.unity3d:Belwe_Outline", "global.unity3d:BlizzardGlobal",
                                         "global.unity3d:Belwe"]
    assert (faces[0].line_spacing, faces[0].ascent) == (1.25, 1.0)


class FakeUnity:
    """Bundles of fonts and FontDefinitions, read as the scene's Unity reads them."""

    def __init__(self, tmp_path, bundles):
        self.bundles = bundles
        self.env = SimpleNamespace(client=SimpleNamespace(bundles_dir=tmp_path))
        for name in bundles:
            (tmp_path / name).write_bytes(b"")

    def objects(self, bundle):
        return self.bundles[bundle]

    def script_class(self, obj):
        return obj.script

    def tree(self, obj):
        return obj.tree

    def deref(self, owner, pointer):
        return owner.assets_file.objects.get(pointer["m_PathID"])


def test_a_font_definition_of_the_language_replaces_the_font_with_its_modifiers(tmp_path):
    global_objects, russian_objects = {}, {}
    global_objects[1] = FakeFont(1, "Belwe_Outline", global_objects, data=font_bytes())
    russian_objects[5] = FakeFont(5, "BNT85_Outline", russian_objects, data=font_bytes())
    definition = SimpleNamespace(path_id=6, type=SimpleNamespace(name="MonoBehaviour"), script="FontDefinition",
                                 assets_file=SimpleNamespace(objects=russian_objects),
                                 peek_name=lambda: "Belwe_Outline",
                                 tree={"m_Font": {"m_FileID": 0, "m_PathID": 5}, "m_FontSizeModifier": 0.9,
                                       "m_CharacterSizeModifier": 1.0, "m_LineSpaceModifier": 1.1,
                                       "m_OutlineModifier": 1.0})
    russian_objects[6] = definition
    unity = FakeUnity(tmp_path, {"essential_base_global-content-0.unity3d": global_objects,
                                 "essential_base_ruru-content-0.unity3d": russian_objects})
    client_fonts = ClientFonts(unity)
    russian = client_fonts(FONT, "ruRU")
    english = client_fonts(FONT, "enUS")
    assert russian.faces[0].source == "essential_base_ruru-content-0.unity3d:BNT85_Outline"
    assert (russian.size, russian.line, russian.outline) == (0.9, 1.1, 1.0)
    assert english.faces[0].source == FONT and (english.size, english.line) == (1.0, 1.0)



def unrotated(path, rotation=(0.0, 0.0, 0.0, 1.0), root=(0.0, 0.0, 0.0, 1.0)):
    return {"actors": {"card": {"transforms": [
        {"path": "Root", "parent": -1, "p": [0, 0, 0], "r": list(root), "s": [1, 1, 1]},
        {"path": path, "parent": 0, "p": [0.1, 0.2, 0.0], "r": list(rotation), "s": [1, 1, 1]}]}}}


def test_a_widget_text_whose_xy_plane_stands_up_lies_flat_in_xz_and_a_card_text_in_xy():
    """Review P4e: Reroll and Confirm are unrotated (their XY plane stands up); the game shows them flat."""
    assert text_plane(unrotated("Root/ButtonText"), "actors", "card", "Root/ButtonText") == "xz"
    turned = unrotated("Root/NameUberText", (0.7071068, 0.0, 0.0, 0.7071068))  # 90 degrees about X: Y -> Z
    assert text_plane(turned, "actors", "card", "Root/NameUberText") == "xy"


def test_the_prefab_root_s_rotation_counts_for_the_plane():
    """P4e: the Hide button's text node is unrotated under `MulliganButton`, whose root is turned 90 degrees about X
    (37.2), so the text lies on the board: `xy`, not `xz` (that stands it on its edge)."""
    hide = unrotated("Root/UberText", root=(0.7071068, 0.0, 0.0, 0.7071068))
    assert text_plane(hide, "actors", "card", "Root/UberText") == "xy"
    # a node turned back by -90 degrees under that root stands up again
    both = unrotated("Root/UberText", (0.7071068, 0.0, 0.0, -0.7071068), (0.7071068, 0.0, 0.0, 0.7071068))
    assert text_plane(both, "actors", "card", "Root/UberText") == "xz"


def test_the_section_records_the_plane_the_strip_and_the_fields_the_code_sets(tmp_path):
    scene = text_scene()
    hide = scene["actors"]["choice.hide"]["behaviours"][0]["fields"]
    hide["m_TextColor"] = {"r": 1.0, "g": 1.0, "b": 1.0, "a": 0.0}  # as the prefab keeps it
    recruit = scene["actors"]["phase.banner"]["behaviours"][0]["fields"]
    recruit.update(m_RenderToTexture=1, m_RenderOnObject={"node": "BaconTurnIndicator/RootObject/Shop/Strip"})
    section = build_text(tmp_path, scene, CARDS, strings, fonts, log=lambda _: None)
    styles = section["styles"]
    assert styles["hideButton"]["fill"] == [1.0, 1.0, 1.0, 1.0]
    assert styles["hideButton"]["overrides"]["fields"]["m_TextColor"]["a"] == 1.0
    assert "overrides" not in styles["heroName"]
    assert styles["phaseRecruit"]["renderOn"] == "BaconTurnIndicator/RootObject/Shop/Strip"
    assert styles["heroName"]["renderOn"] is None and styles["heroName"]["plane"] == "xy"
    for key in ("choice.title", "choice.hide", "choice.show", "phase.recruit", "phase.combat", "endTurn.combat"):
        assert {"ru", "en"} <= set(section["strings"][key])


def test_a_fitted_text_never_leaves_its_box(tmp_path):
    section = build_text(tmp_path, text_scene(), CARDS, strings, fonts, log=lambda _: None)
    for key, entry in section["strings"].items():
        style = section["styles"][entry["style"]]
        for lang in ("ru", "en"):
            width, height = entry[lang]["block"]
            if style["fit"]:
                box = style["box"][lang]
                assert width <= box[0] + 1e-4 and height <= box[1] + 1e-4, key


def test_the_lobby_s_minion_types_are_one_picture_for_every_five_of_the_client_s_types(tmp_path):
    """P2i (handover P4i): the hero choice's caption, `heroChoice.minionTypes.<RACES>` with the races in alphabetical
    order as the replay's summary.tribes names them; the text as the client builds it (video 0:02: Aberrations,
    Demons, / Elementals, Quilboar, / Undead)."""
    assert len(ALL_MINION_TYPE_TAGS) == 11 and len(text.MINION_TYPE_TAGS) == 6  # 6 here (conftest)
    # the two the client's race map names otherwise (37.2): a build with a wrong tag stops at the text step
    assert (ALL_MINION_TYPE_TAGS["BEAST"], ALL_MINION_TYPE_TAGS["QUILBOAR"]) == (
        "GLOBAL_RACE_PET_BATTLEGROUNDS", "GLOBAL_RACE_QUILBOARS_BATTLEGROUNDS")
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(text, "MINION_TYPE_TAGS", ALL_MINION_TYPE_TAGS)
        assert sum(1 for key in text.wanted({}) if key.startswith("heroChoice.minionTypes.")) == 462 == math.comb(11, 5)
    section = text.build_text(tmp_path, text_scene(), CARDS, strings, fonts, log=lambda line: None)
    assert sum(1 for key in section["strings"] if key.startswith("heroChoice.minionTypes.")) == 6
    entry = section["strings"]["heroChoice.minionTypes.ABERRATION,BEAST,DEMON,DRAGON,ELEMENTAL"]
    assert entry["style"] == "bannerCaption" and entry["source"] == "minionTypes"
    assert entry["en"]["text"] == "Aberrations, Beasts, \nDemons, Dragons, Elementals"
    caption = section["styles"]["bannerCaption"]["uberText"]["path"]
    assert caption == "Mulligan_Banner_Choose/BannerBacon/Banner/CaptionText"
    assert (tmp_path / "text" / "ru" / "heroChoice.minionTypes.ABERRATION,BEAST,DEMON,DRAGON,ELEMENTAL.webp").is_file()
    video = ["Undead", "Quilboar", "Elementals", "Demons", "Aberrations"]  # 0:02, in the client's order below
    assert text.minion_types_text(video) == "Aberrations, Demons, \nElementals, Quilboar, \nUndead"
    six = ["Beasts", "Demons", "Dragons", "Mechs", "Murlocs", "Pirates"]  # more than five types: 40 characters a line
    assert text.minion_types_text(six) == "Beasts, Demons, Dragons, Mechs, Murlocs, \nPirates"


def test_a_caption_line_of_exactly_twenty_characters_does_not_break():
    """Review P2i m2: the client breaks before a name once the line holds MORE than 20 characters (its loop tests
    `length > 20`, read again in the 37.2 client for P2j); 154 of the 924 pictures of 37.2 depend on it."""
    assert len("Beasts, Elementals, ") == 20
    assert text.minion_types_text(["Beasts", "Elementals", "Mechs"]) == "Beasts, Elementals, Mechs"
    assert len("Beasts, Elementalss, ") == 21
    assert text.minion_types_text(["Beasts", "Elementalss", "Mechs"]) == "Beasts, Elementalss, \nMechs"
    # the review's two captions of the client's strings (at >= 20 they would break one name earlier)
    en = ["Aberrations", "Beasts", "Demons", "Elementals", "Mechs"]
    assert text.minion_types_text(en) == "Aberrations, Beasts, \nDemons, Elementals, Mechs"
    ru = ["Аберрации", "Драконы", "Звери", "Механизмы", "Элементали"]
    assert text.minion_types_text(ru) == "Аберрации, Драконы, Звери, \nМеханизмы, Элементали"  # noqa: RUF001


def test_each_minion_type_takes_the_client_s_string_of_its_race():
    """Review P2i n2: all eleven tags of the client's race map (37.2), not only the two named otherwise."""
    assert ALL_MINION_TYPE_TAGS == {
        "ABERRATION": "GLOBAL_RACE_ABERRATION_BATTLEGROUNDS", "BEAST": "GLOBAL_RACE_PET_BATTLEGROUNDS",
        "DEMON": "GLOBAL_RACE_DEMON_BATTLEGROUNDS", "DRAGON": "GLOBAL_RACE_DRAGON_BATTLEGROUNDS",
        "ELEMENTAL": "GLOBAL_RACE_ELEMENTAL_BATTLEGROUNDS", "MECHANICAL": "GLOBAL_RACE_MECHANICAL_BATTLEGROUNDS",
        "MURLOC": "GLOBAL_RACE_MURLOC_BATTLEGROUNDS", "NAGA": "GLOBAL_RACE_NAGA_BATTLEGROUNDS",
        "PIRATE": "GLOBAL_RACE_PIRATE_BATTLEGROUNDS", "QUILBOAR": "GLOBAL_RACE_QUILBOARS_BATTLEGROUNDS",
        "UNDEAD": "GLOBAL_RACE_UNDEAD_BATTLEGROUNDS",
    }


def test_the_key_names_the_types_in_ordinal_order_whatever_the_order_of_the_map():
    """Review P2i n3: the scene's key (`minionTypesKey`) sorts the replay's types; the pipeline's must not lean on the
    map being written in order."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(text, "MINION_TYPE_TAGS", dict(reversed(list(ALL_MINION_TYPE_TAGS.items()))))
        reversed_keys = {key for key in text.wanted({}) if key.startswith("heroChoice.minionTypes.")}
        shuffled = list(ALL_MINION_TYPE_TAGS.items())
        shuffled = shuffled[5:] + shuffled[:5]
        patch.setattr(text, "MINION_TYPE_TAGS", dict(shuffled))
        shuffled_keys = {key for key in text.wanted({}) if key.startswith("heroChoice.minionTypes.")}
    assert reversed_keys == shuffled_keys and len(shuffled_keys) == 462
    for key in shuffled_keys:
        races = key.removeprefix("heroChoice.minionTypes.").split(",")
        assert races == sorted(races), key


def test_the_standard_game_s_strings_are_drawn_and_the_fatigue_damage_fills_its_number(tmp_path):
    """P2l: END TURN / ENEMY TURN, Your Turn in three layers, the end screens, the mulligan banner and the Fatigue
    card; GAMEPLAY_FATIGUE_TEXT once per damage 1-30 with `{0}` replaced."""
    section = build(tmp_path)
    strings_ = section["strings"]
    assert {"endTurn.end", "endTurn.enemy", "turn.yours.bottom", "turn.yours.middle", "turn.yours.top", "victory",
            "defeat", "fatigue.title", "mulligan.title", "mulligan.subtitle"} <= set(strings_)
    assert strings_["endTurn.end"]["style"] == "endTurnStandard" and strings_["endTurn.end"]["en"]["text"] == "END TURN"
    assert section["styles"]["endTurnStandard"].get("overrides") is None  # the prefab's own look, not Battlegrounds'
    assert section["styles"]["endTurnButton"]["overrides"]["fields"]["m_Outline"] == 1
    fatigue = [key for key in strings_ if key.startswith("fatigue.text.")]
    assert len(fatigue) == 30
    assert strings_["fatigue.text.7"]["source"] == "strings:GAMEPLAY_FATIGUE_TEXT|7"
    assert strings_["fatigue.text.7"]["en"]["text"] == "Out of cards! Take 7 damage."
    assert section["styles"]["fatigueText"]["uberText"]["key"] == "std.fatigue"
