"""P2l: the standard game's cards (Standard, Wild, Arena) and their art in the pack."""

import json

import pytest

from hp_assets import art, standard
from hp_assets.verify import Check

ENGLISH = [
    {"id": "CORE_CS2_029", "dbfId": 1000, "name": "Fireball", "set": "CORE", "type": "SPELL", "cost": 4,
     "cardClass": "MAGE", "rarity": "COMMON", "collectible": True, "text": "Deal $6 damage.", "spellSchool": "FIRE"},
    {"id": "EX1_116", "dbfId": 559, "name": "Leeroy Jenkins", "set": "LEGACY", "type": "MINION", "cost": 5,
     "attack": 6, "health": 2, "rarity": "LEGENDARY", "elite": True, "mechanics": ["BATTLECRY", "CHARGE"],
     "cardClass": "NEUTRAL", "collectible": True, "text": "<b>Charge</b>.", "race": "MURLOC"},
    {"id": "EX1_116t", "dbfId": 560, "name": "Whelp", "set": "LEGACY", "type": "MINION", "cost": 1, "attack": 1,
     "health": 1, "cardClass": "NEUTRAL"},
    {"id": "CS2_106", "dbfId": 401, "name": "Fiery War Axe", "set": "LEGACY", "type": "WEAPON", "cost": 3,
     "attack": 3, "durability": 2, "cardClass": "WARRIOR", "collectible": True},
    {"id": "YOD_001", "dbfId": 9000, "name": "Two classes", "set": "YEAR_OF_THE_DRAGON", "type": "SPELL",
     "classes": ["DRUID", "HUNTER"], "multiClassGroup": "X", "cardClass": "DRUID"},
    {"id": "EX1_116e", "dbfId": 561, "name": "Enchanted", "set": "LEGACY", "type": "ENCHANTMENT"},
    {"id": "BG19_010", "dbfId": 70790, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION"},
    {"id": "BGS_004", "dbfId": 59000, "name": "Wrath Weaver", "set": "CORE", "type": "MINION"},
    {"id": "LT21_01", "dbfId": 80000, "name": "Merc", "set": "LETTUCE", "type": "MINION"},
    {"id": "TB_Brawl", "dbfId": 80001, "name": "Brawl", "set": "TB", "type": "SPELL"},
    {"id": "PET_01", "dbfId": 80002, "name": "Pet", "set": "PET", "type": "MINION"},
    {"id": "HERO_08", "dbfId": 637, "name": "Jaina Proudmoore", "set": "HERO_SKINS", "type": "HERO", "health": 30,
     "cardClass": "MAGE", "collectible": True},
]
RUSSIAN = [{"id": "CORE_CS2_029", "name": "Огненный шар", "text": "Наносит $6 ед. урона."},
           {"id": "EX1_116", "name": "Лирой Дженкинс", "text": "<b>Рывок</b>."}]
ART = {"alias": {"EX1_116t": "EX1_116"}, "missing": ["YOD_001"]}


def test_a_standard_card_is_any_shown_card_of_a_game_set():
    ids = [card["id"] for card in standard.select(ENGLISH)]
    assert ids == ["CORE_CS2_029", "CS2_106", "EX1_116", "EX1_116t", "HERO_08", "YOD_001"]


def test_an_entry_keeps_the_fields_a_card_shows_and_its_art_file():
    cards = standard.build_cards(ENGLISH, RUSSIAN, lambda card: {"EX1_116t": "EX1_116"}.get(card, card))
    leeroy = cards["EX1_116"]
    assert leeroy == {"dbfId": 559, "name": {"ru": "Лирой Дженкинс", "en": "Leeroy Jenkins"}, "type": "MINION",
                      "cost": 5, "attack": 6, "health": 2, "rarity": "LEGENDARY", "set": "LEGACY",
                      "cardClass": "NEUTRAL", "mechanics": ["BATTLECRY", "CHARGE"], "races": ["MURLOC"],
                      "collectible": True, "elite": True, "art": "EX1_116"}
    assert cards["EX1_116t"]["art"] == "EX1_116" and cards["EX1_116t"]["name"]["ru"] == "Whelp"
    assert cards["CS2_106"]["durability"] == 2 and "health" not in cards["CS2_106"]
    assert cards["YOD_001"]["classes"] == ["DRUID", "HUNTER"]
    assert "classes" not in cards["CORE_CS2_029"] and "text" not in cards["CORE_CS2_029"]


def test_a_death_knight_card_keeps_its_runes_without_the_empty_ones():
    knight = {"id": "RLK_025", "dbfId": 90000, "name": "Frost Strike", "set": "RETURN_OF_THE_LICH_KING",
              "type": "SPELL", "cost": 2, "cardClass": "DEATHKNIGHT", "runeCost": {"blood": 0, "frost": 1, "unholy": 2}}
    none = {**knight, "id": "RLK_026", "runeCost": {"blood": 0, "frost": 0, "unholy": 0}}
    cards = standard.build_cards([*ENGLISH, knight, none], RUSSIAN, lambda card: card)
    assert cards["RLK_025"]["runeCost"] == {"frost": 1, "unholy": 2}
    assert "runeCost" not in cards["RLK_026"] and "runeCost" not in cards["CORE_CS2_029"]


def test_the_section_writes_the_data_and_the_text_per_language(tmp_path):
    section = standard.write(tmp_path, ENGLISH, RUSSIAN, ART, "hsjson:258741")
    cards = json.loads((tmp_path / "standard/cards.json").read_text(encoding="utf-8"))
    assert section["cards"]["count"] == len(cards) == 6
    assert cards["YOD_001"]["art"] is None and cards["EX1_116t"]["art"] == "EX1_116"
    assert section["art"] == {"cards": 5, "missing": 1}
    en = json.loads((tmp_path / "standard/text.en.json").read_text(encoding="utf-8"))
    ru = json.loads((tmp_path / "standard/text.ru.json").read_text(encoding="utf-8"))
    assert en == {"CORE_CS2_029": "Deal $6 damage.", "EX1_116": "<b>Charge</b>."}
    assert ru["CORE_CS2_029"] == "Наносит $6 ед. урона." and section["text"]["ru"]["count"] == 2
    assert section["sets"] == ["CORE", "HERO_SKINS", "LEGACY", "YEAR_OF_THE_DRAGON"]
    assert section["board"] == "standard" and section["source"] == "hsjson:258741"


@pytest.fixture
def pack(tmp_path):
    section = standard.write(tmp_path, ENGLISH, RUSSIAN, ART, "hsjson:258741")
    (tmp_path / "art").mkdir()
    for card in ("CORE_CS2_029", "CS2_106", "EX1_116", "HERO_08"):
        (tmp_path / "art" / f"{card}.webp").write_bytes(b"x")
    return tmp_path, section


def test_verify_passes_the_section_and_counts_its_cards(pack):
    root, section = pack
    check = Check(root)
    summary = standard.check(check, section, ART)
    assert check.problems == []
    assert summary == {"standardCards": 6, "standardArt": 5}
    assert {"standard/cards.json", "standard/text.ru.json", "standard/text.en.json"} <= check.listed


@pytest.mark.parametrize("change, problem", [
    (lambda root, art_: (root / "art" / "CS2_106.webp").unlink(), "art/CS2_106.webp is missing"),
    (lambda root, art_: art_["alias"].update(EX1_116t="CS2_106"), "art 'EX1_116', the art section says 'CS2_106'"),
    (lambda root, art_: art_["missing"].append("HERO_08"), "art 'HERO_08', the art section says None"),
    (lambda root, art_: (root / "standard/text.en.json").write_text('{"X": "y"}\n', encoding="utf-8"),
     "sha256 of standard/text.en.json does not match"),
])
def test_verify_fails_a_section_that_does_not_match_the_pack(pack, change, problem):
    root, section = pack
    art_ = json.loads(json.dumps(ART))
    change(root, art_)
    check = Check(root)
    standard.check(check, section, art_)
    assert any(problem in p for p in check.problems), check.problems


def test_a_shared_picture_keeps_the_name_of_the_card_ranked_first():
    """A Battlegrounds card keeps its file's name when a standard card with a smaller id shares the picture."""
    by_key = {"guid-a": ["BGS_004", "AT_001"], "guid-b": ["AT_002"]}
    known = {"guid-a": ["b", "n", 512, 512, "same"], "guid-b": ["b", "n", 512, 512, "same"]}
    first = {"BGS_004"}
    assert art.shared_files(by_key, known, lambda card: (card not in first, card)) == {"guid-a": "BGS_004",
                                                                                         "guid-b": "BGS_004"}
    assert art.shared_files(by_key, known) == {"guid-a": "AT_002", "guid-b": "AT_002"}


def test_a_minion_keeps_its_spell_damage():
    kobold = {"id": "CS2_142", "dbfId": 672, "name": "Kobold Geomancer", "type": "MINION", "cost": 2, "set": "CORE",
              "spellDamage": 1, "mechanics": ["SPELLPOWER"]}
    cards = standard.build_cards([kobold, {**kobold, "id": "CS2_189", "spellDamage": 0}], [], lambda _: None)
    assert cards["CS2_142"]["spellDamage"] == 1 and "spellDamage" not in cards["CS2_189"]
