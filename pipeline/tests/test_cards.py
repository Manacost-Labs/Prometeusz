"""AC6 on a HearthstoneJSON subset built here: Battlegrounds filter, golden pairs, names, art and its misses."""

import io
import json
import os
import time
from pathlib import Path

import numpy as np
from PIL import Image

from hp_assets import art, cards
from hp_assets.build import build_art
from hp_assets.manifest import lossless_webp, webp_lossy
from hp_assets.verify import Check, check_armor

ENGLISH = [
    {"id": "BG19_010", "dbfId": 70790, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION", "techLevel": 2,
     "attack": 3, "health": 2, "mechanics": ["DEATHRATTLE"], "races": ["BEAST"], "battlegroundsPremiumDbfId": 70801},
    {"id": "BG19_010_G", "dbfId": 70801, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION",
     "techLevel": 2, "attack": 6, "health": 4, "mechanics": ["DEATHRATTLE"], "races": ["BEAST"],
     "battlegroundsNormalDbfId": 70790},
    {"id": "TB_BaconShop_HERO_50", "dbfId": 57950, "name": "Tess Greymane", "set": "BATTLEGROUNDS", "type": "HERO",
     "health": 30},
    {"id": "BG22_HERO_007_SKIN_At", "dbfId": 57951, "name": "Midsummer Naga Queen", "set": "BATTLEGROUNDS",
     "type": "HERO", "battlegroundsSkinParentId": 57950, "rarity": "EPIC"},
    {"id": "TB_BaconUps_001", "dbfId": 58000, "name": "Old golden", "set": "TB", "type": "MINION",
     "race": "MECHANICAL"},
    {"id": "BGS_004", "dbfId": 59000, "name": "Wrath Weaver", "set": "CORE", "type": "MINION"},
    {"id": "CORE_CS2_029", "dbfId": 1000, "name": "Fireball", "set": "CORE", "type": "SPELL"},
    {"id": "GAME_005", "dbfId": 1746, "name": "The Coin", "set": "CORE", "type": "SPELL"},
]
RUSSIAN = [
    {"id": "BG19_010", "name": "Сточная крыса"},
    {"id": "BG19_010_G", "name": "Сточная крыса"},
    {"id": "TB_BaconShop_HERO_50", "name": "Седогрив"},
    {"id": "BG99_RU_ONLY", "name": "Только в ruRU", "set": "BATTLEGROUNDS"},
]


def test_only_battlegrounds_cards_from_the_english_list_enter_the_pack():
    built = cards.build_cards(ENGLISH, RUSSIAN)
    assert list(built) == ["BG19_010", "BG19_010_G", "BG22_HERO_007_SKIN_At", "BGS_004", "TB_BaconShop_HERO_50",
                           "TB_BaconUps_001"]
    assert "BG99_RU_ONLY" not in built


def test_a_card_carries_the_contract_fields():
    rat = cards.build_cards(ENGLISH, RUSSIAN)["BG19_010"]
    assert rat == {
        "dbfId": 70790,
        "name": {"ru": "Сточная крыса", "en": "Sewer Rat"},
        "type": "MINION",
        "techLevel": 2,
        "attack": 3,
        "health": 2,
        "mechanics": ["DEATHRATTLE"],
        "races": ["BEAST"],
        "golden": "BG19_010_G",
        "normal": None,
        "parent": None,
        "rarity": None,
    }


def test_a_hero_skin_names_its_hero_through_the_skin_parent_dbf_id():
    """Review P2f m1: a skin whose hero is not its id without `_SKIN_*` (BG22_HERO_007_SKIN_At -> BG22_HERO_007t)."""
    built = cards.build_cards(ENGLISH, RUSSIAN)
    assert built["BG22_HERO_007_SKIN_At"]["parent"] == "TB_BaconShop_HERO_50"
    assert built["BG22_HERO_007_SKIN_At"]["rarity"] == "EPIC"  # its frame follows it (QA P2g Q1)
    assert built["TB_BaconShop_HERO_50"]["parent"] is None


def test_golden_and_normal_pair_through_the_premium_dbf_id():
    built = cards.build_cards(ENGLISH, RUSSIAN)
    assert built["BG19_010_G"]["normal"] == "BG19_010"
    assert built["BG19_010_G"]["golden"] is None
    assert built["TB_BaconShop_HERO_50"]["golden"] is None


def test_missing_values_default_and_a_legacy_race_becomes_a_list():
    built = cards.build_cards(ENGLISH, RUSSIAN)
    assert built["TB_BaconUps_001"]["races"] == ["MECHANICAL"]
    assert built["TB_BaconUps_001"]["name"] == {"ru": "Old golden", "en": "Old golden"}
    assert built["TB_BaconShop_HERO_50"]["attack"] == 0
    assert built["TB_BaconShop_HERO_50"]["mechanics"] == []


def test_cards_json_is_stable_utf8():
    built = cards.build_cards(ENGLISH, RUSSIAN)
    data = cards.cards_json(built)
    assert data == cards.cards_json(cards.build_cards(list(reversed(ENGLISH)), RUSSIAN))
    assert "Сточная крыса" in data.decode("utf-8")


class FakeHsjson:
    """HearthstoneJSON with the given (version, locale) pairs; records every URL asked."""

    def __init__(self, *available: tuple[str, str]):
        self.available = set(available)
        self.calls: list[str] = []

    def __call__(self, url: str) -> bytes | None:
        self.calls.append(url)
        version, locale = url.split("/")[-3:-1]
        if (version, locale) not in self.available:
            return None
        return json.dumps(ENGLISH if locale == "enUS" else RUSSIAN).encode()


def test_cards_come_from_the_client_build_and_are_kept(tmp_path):
    fetch = FakeHsjson(("258741", "enUS"), ("258741", "ruRU"))
    english, russian, version = cards.load_cards(tmp_path, "258741", fetch)
    assert (english[0]["id"], russian[0]["name"], version) == ("BG19_010", "Сточная крыса", "258741")
    cards.load_cards(tmp_path, "258741", fetch)
    assert fetch.calls == ["https://api.hearthstonejson.com/v1/258741/enUS/cards.json",
                           "https://api.hearthstonejson.com/v1/258741/ruRU/cards.json"]


def test_latest_is_the_fallback_for_both_locales(tmp_path):
    notes = []
    fetch = FakeHsjson(("latest", "enUS"), ("latest", "ruRU"))
    _, _, version = cards.load_cards(tmp_path, "258741", fetch, log=notes.append)
    assert version == "latest"
    assert "https://api.hearthstonejson.com/v1/latest/ruRU/cards.json" in fetch.calls
    assert "258741" in notes[0]


def test_one_locale_missing_for_the_build_makes_both_latest(tmp_path):
    fetch = FakeHsjson(("258741", "enUS"), ("latest", "enUS"), ("latest", "ruRU"))
    _, _, version = cards.load_cards(tmp_path, "258741", fetch, log=lambda _: None)
    assert version == "latest"
    assert fetch.calls[-2:] == ["https://api.hearthstonejson.com/v1/latest/enUS/cards.json",
                                "https://api.hearthstonejson.com/v1/latest/ruRU/cards.json"]


def test_an_old_latest_is_fetched_again_for_every_locale(tmp_path):
    fetch = FakeHsjson(("latest", "enUS"), ("latest", "ruRU"))
    cards.load_cards(tmp_path, "258741", fetch, log=lambda _: None)
    stale = time.time() - 30 * 3600
    for locale in ("enUS", "ruRU"):
        os.utime(tmp_path / f"cards.latest.{locale}.json", (stale, stale))
    fetch.calls.clear()
    cards.load_cards(tmp_path, "258741", fetch, log=lambda _: None)
    assert "https://api.hearthstonejson.com/v1/latest/ruRU/cards.json" in fetch.calls
    assert "https://api.hearthstonejson.com/v1/latest/enUS/cards.json" in fetch.calls


def test_the_build_replaces_latest_once_hearthstonejson_has_it(tmp_path):
    fetch = FakeHsjson(("latest", "enUS"), ("latest", "ruRU"))
    assert cards.load_cards(tmp_path, "258741", fetch, log=lambda _: None)[2] == "latest"
    fetch.available |= {("258741", "enUS"), ("258741", "ruRU")}
    assert cards.load_cards(tmp_path, "258741", fetch)[2] == "258741"


def jpeg(color: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (512, 512), color).save(buffer, "JPEG")
    return buffer.getvalue()


class FakeArt:
    def __init__(self, present: set[str], colors: dict[str, str] | None = None):
        self.present = present
        self.colors = colors or {}
        self.asked: list[str] = []

    def __call__(self, url: str) -> bytes | None:
        card_id = url.rsplit("/", 1)[1].removesuffix(".jpg")
        self.asked.append(card_id)
        return jpeg(self.colors.get(card_id, "red")) if card_id in self.present else None


def subset(*ids: str) -> dict:
    built = cards.build_cards(ENGLISH, RUSSIAN)
    return {card: built[card] for card in ids}


def test_art_keeps_its_size_and_the_rest_is_listed_missing(tmp_path):
    fetch = FakeArt({"BG19_010", "TB_BaconShop_HERO_50"}, {"TB_BaconShop_HERO_50": "blue"})
    result = build_art(tmp_path / "pack", tmp_path / "cache", cards.build_cards(ENGLISH, RUSSIAN), 2, fetch)

    assert (result["count"], result["cards"]) == (2, 2)
    assert result["missing"] == ["BG19_010_G", "BG22_HERO_007_SKIN_At", "BGS_004", "TB_BaconUps_001"]
    assert (result["pattern"], result["size"]) == ("art/{cardId}.webp", 512)
    assert result["fallback"] == ["BG19_010", "TB_BaconShop_HERO_50"]
    for card_id in ("BG19_010", "TB_BaconShop_HERO_50"):
        with Image.open(tmp_path / "pack" / "art" / f"{card_id}.webp") as image:
            assert (image.format, image.size) == ("WEBP", (512, 512))
    assert not (tmp_path / "pack" / "art" / "BGS_004.webp").exists()
    sources = json.loads((tmp_path / "pack" / "art-sources.json").read_text(encoding="utf-8"))
    assert sources == {"BG19_010": "hsjson:art/512x/BG19_010",
                       "TB_BaconShop_HERO_50": "hsjson:art/512x/TB_BaconShop_HERO_50"}


def test_cards_with_the_same_picture_share_one_file(tmp_path):
    fetch = FakeArt({"BG19_010", "BG19_010_G"})
    result = build_art(tmp_path / "pack", tmp_path / "cache", subset("BG19_010", "BG19_010_G"), 2, fetch)
    assert result["alias"] == {"BG19_010_G": "BG19_010"}
    assert (result["count"], result["cards"]) == (1, 2)
    assert sorted(p.name for p in (tmp_path / "pack" / "art").iterdir()) == ["BG19_010.webp"]


def test_a_card_that_leaves_the_client_s_portrait_for_hearthstonejson_gets_the_hearthstonejson_picture(tmp_path):
    """Review P2i m1: the build runs on hard links of the live pack, so `art/<card>.webp` of the last build (the
    client's portrait, newer than the cached jpg) is there; the fallback must not keep it under its new source."""
    pack, cache = tmp_path / "pack", tmp_path / "cache"
    (pack / "art").mkdir(parents=True)
    client_file = pack / "art" / "BG19_010.webp"
    client_file.write_bytes(art.art_webp(Image.new("RGB", (512, 512), "red")))
    (cache / "art512").mkdir(parents=True)
    original = cache / "art512" / "BG19_010.jpg"
    original.write_bytes(jpeg("blue"))
    day_ago = time.time() - 86400
    os.utime(original, (day_ago, day_ago))  # the jpg of earlier builds, older than the client's file

    section = build_art(pack, cache, subset("BG19_010"), 1, FakeArt(set()))
    assert section["fallback"] == ["BG19_010"]
    sources = json.loads((pack / "art-sources.json").read_text(encoding="utf-8"))
    assert sources == {"BG19_010": "hsjson:art/512x/BG19_010"}
    with Image.open(client_file) as image:
        r, g, b = image.convert("RGB").getpixel((5, 5))
    assert b > 200 and r < 40, (r, g, b)


def test_enchantments_get_no_art(tmp_path):
    enchantment = {"id": "BG19_010e", "dbfId": 9, "name": "Rat buff", "set": "BATTLEGROUNDS", "type": "ENCHANTMENT"}
    built = cards.build_cards([*ENGLISH, enchantment], RUSSIAN)
    fetch = FakeArt({"BG19_010e"})
    result = build_art(tmp_path / "pack", tmp_path / "cache", built, 2, fetch)
    assert "BG19_010e" not in fetch.asked
    assert "BG19_010e" not in result["missing"]
    assert (result["excludedTypes"], result["excluded"]) == (["ENCHANTMENT"], 1)


def test_art_is_lossy_webp_close_to_the_original(tmp_path):
    section = build_art(tmp_path / "pack", tmp_path / "cache", subset("BG19_010"), 1, FakeArt({"BG19_010"}))
    assert section["encoding"] == art.ENCODING
    packed_file = tmp_path / "pack" / "art" / "BG19_010.webp"
    assert webp_lossy(packed_file.read_bytes()) is True
    with Image.open(tmp_path / "cache" / "art512" / "BG19_010.jpg") as original:
        expected = np.asarray(original.convert("RGB"), dtype=np.int16)
    with Image.open(packed_file) as packed:
        assert np.abs(np.asarray(packed.convert("RGB"), dtype=np.int16) - expected).max() <= 3


def test_a_pack_of_another_art_encoding_gets_every_file_again(tmp_path):
    """A pack built before P2h: its manifest names no art encoding and its art is lossless. A HearthstoneJSON file is
    the encoding of its original whatever the manifest says: the same bytes stand untouched, other bytes (P2h's
    lossless file, the client's picture of review P2i m1) are written again."""
    pack = tmp_path / "pack"
    build_art(pack, tmp_path / "cache", subset("BG19_010"), 1, FakeArt({"BG19_010"}))
    target = pack / "art" / "BG19_010.webp"
    (pack / "manifest.json").write_text(json.dumps({"art": {"encoding": art.ENCODING}}), encoding="utf-8")
    written = target.stat().st_mtime_ns
    build_art(pack, tmp_path / "cache", subset("BG19_010"), 1, FakeArt({"BG19_010"}))
    assert target.stat().st_mtime_ns == written  # the same bytes: nothing rewritten
    target.write_bytes(lossless_webp(Image.new("RGB", (512, 512), "red")))  # newer than its original
    (pack / "manifest.json").write_text(json.dumps({"art": {"pattern": "art/{cardId}.webp"}}), encoding="utf-8")
    build_art(pack, tmp_path / "cache", subset("BG19_010"), 1, FakeArt({"BG19_010"}))
    assert webp_lossy(target.read_bytes()) is True


def test_the_art_block_lists_odd_sizes_aliases_and_client_sources():
    client_file = art.ArtFile("A", "cardtexture_base_global-1-texture-0.unity3d:HS26-001_M", 512, 512)
    section, per_file = art.art_section(
        ["A", "A_G", "C", "D"], ["X"],
        {"A": client_file, "A_G": client_file, "C": art.ArtFile("C", "hsjson:art/512x/C", 256, 256)},
    )
    assert (section["size"], section["count"], section["cards"], section["missing"]) == (512, 2, 3, ["D"])
    assert section["encoding"] == {"format": "webp", "quality": 85, "method": 6, "alphaQuality": 100, "exact": True}
    assert section["alias"] == {"A_G": "A"}
    assert section["sizes"] == {"C": [256, 256]}
    assert section["fallback"] == ["C"]
    assert per_file == {"A": "cardtexture_base_global-1-texture-0.unity3d:HS26-001_M", "C": "hsjson:art/512x/C"}


def test_a_portrait_path_names_its_texture():
    assert art.portrait_name("HS26-058_M.tif:02537bd0b6644d268c292b668fe1c50b") == "HS26-058_M"
    assert art.portrait_name("HS11-067_M.psd:2ca666d9") == "HS11-067_M"


def test_a_miss_is_not_asked_again_within_a_week(tmp_path):
    fetch = FakeArt(set())
    art.fetch_art(["BGS_004"], tmp_path, fetch=fetch)
    art.fetch_art(["BGS_004"], tmp_path, fetch=fetch)
    assert fetch.asked == ["BGS_004"]


def test_an_unsafe_card_id_never_reaches_a_url_or_a_file_name(tmp_path):
    fetch = FakeArt({"../evil"})
    assert art.fetch_art(["../evil"], tmp_path, fetch=fetch) == {"../evil": None}
    assert fetch.asked == []


def test_a_card_dropped_from_hearthstonejson_loses_its_old_art(tmp_path):
    fetch = FakeArt({"BG19_010", "TB_BaconShop_HERO_50"}, {"TB_BaconShop_HERO_50": "blue"})
    build_art(tmp_path / "pack", tmp_path / "cache", subset("BG19_010", "TB_BaconShop_HERO_50"), 2, fetch)
    result = build_art(tmp_path / "pack", tmp_path / "cache", subset("BG19_010"), 2, fetch)
    assert result["count"] == 1
    assert sorted(p.name for p in (tmp_path / "pack" / "art").iterdir()) == ["BG19_010.webp"]


HEROES = [  # A with skins, B armoured only in the client, C (Patchwerk) with no armor anywhere, T a tutorial hero
    {"id": "BG_HERO_A", "dbfId": 1, "name": "A", "set": "BATTLEGROUNDS", "type": "HERO", "battlegroundsHero": True,
     "armor": 12},
    {"id": "BG_HERO_A_SKIN_1", "dbfId": 2, "name": "A1", "set": "BATTLEGROUNDS", "type": "HERO",
     "battlegroundsSkinParentId": 1},
    {"id": "BG_HERO_A_SKIN_2", "dbfId": 3, "name": "A2", "set": "BATTLEGROUNDS", "type": "HERO",
     "battlegroundsSkinParentId": 1, "armor": 10},
    {"id": "BG_HERO_B", "dbfId": 4, "name": "B", "set": "BATTLEGROUNDS", "type": "HERO", "battlegroundsHero": True},
    {"id": "BG_HERO_B_SKIN_1", "dbfId": 5, "name": "B1", "set": "BATTLEGROUNDS", "type": "HERO",
     "battlegroundsSkinParentId": 4},
    {"id": "TB_BaconShop_HERO_34", "dbfId": 6, "name": "Patchwerk", "set": "BATTLEGROUNDS", "type": "HERO",
     "battlegroundsHero": True},
    {"id": "TB_BaconShop_HERO_10_Tutorial", "dbfId": 7, "name": "T", "set": "BATTLEGROUNDS", "type": "HERO"},
    {"id": "BG_MINION", "dbfId": 8, "name": "M", "set": "BATTLEGROUNDS", "type": "MINION", "attack": 1, "health": 1},
]


def test_playable_heroes_and_their_skins_carry_their_starting_armor():
    """P2h: the hero choice shows each hero's armor on its shield (video 0:02: 12/20/15/18); the replay does not
    carry it. HearthstoneJSON's `armor` first, then the client's ARMOR tag, then (a skin) its hero's; 0 only for
    `NO_ARMOR` (Patchwerk)."""
    built = cards.build_cards(HEROES, [], client_armor={4: 7, 3: 99})
    armor = {card: entry.get("armor") for card, entry in built.items()}
    assert armor == {"BG_HERO_A": 12, "BG_HERO_A_SKIN_1": 12, "BG_HERO_A_SKIN_2": 10, "BG_HERO_B": 7,
                     "BG_HERO_B_SKIN_1": 7, "TB_BaconShop_HERO_34": 0, "TB_BaconShop_HERO_10_Tutorial": None,
                     "BG_MINION": None}
    assert sorted(card for card, entry in built.items() if entry.get("battlegroundsHero")) == [
        "BG_HERO_A", "BG_HERO_B", "TB_BaconShop_HERO_34"]
    assert "armor" not in built["BG_MINION"] and "battlegroundsHero" not in built["BG_HERO_A_SKIN_1"]


def test_the_dragon_of_a_battlegrounds_minion_is_its_elite_flag():
    """docs/fidelity.md 5: a Battlegrounds minion has no rarity; its ELITE tag is what says "legendary"."""
    minion = {"id": "BG_X", "dbfId": 1, "name": "X", "set": "BATTLEGROUNDS", "type": "MINION"}
    built = cards.build_cards([{**minion, "elite": True}, {**minion, "id": "BG_Y", "dbfId": 2}], [])
    assert built["BG_X"]["elite"] is True and built["BG_X"]["rarity"] is None
    assert "elite" not in built["BG_Y"]


def test_a_playable_hero_with_armor_in_no_source_gets_none_and_fails_verify():
    """Review P2h m1: a new hero before HearthstoneJSON has its armor, its client tag not found. It used to get a
    silent 0; now cards.json has no armor for it or its skin, and verify names both."""
    built = cards.build_cards(HEROES, [], client_armor={})  # B's tag is gone
    assert "armor" not in built["BG_HERO_B"] and "armor" not in built["BG_HERO_B_SKIN_1"]
    check = Check(Path())
    check_armor(check, built, cards.HERO_FIELDS)
    assert check.problems == ["cards.json: 2 playable Battlegrounds heroes or skins without armor: "
                              "['BG_HERO_B', 'BG_HERO_B_SKIN_1']"]


def test_verify_wants_armor_on_every_playable_hero_and_its_skins():
    built = cards.build_cards(HEROES, [], client_armor={4: 7})
    check = Check(Path())
    assert check_armor(check, built, cards.HERO_FIELDS) == "2/3"  # Patchwerk has none
    assert check.problems == []
    del built["BG_HERO_B_SKIN_1"]["armor"]
    built["TB_BaconShop_HERO_34"]["armor"] = -1
    check_armor(check, built)
    assert check.problems == ["cards.json: 2 playable Battlegrounds heroes or skins without armor: "
                              "['BG_HERO_B_SKIN_1', 'TB_BaconShop_HERO_34']"]
    unmarked = Check(Path())
    check_armor(unmarked, {card: {k: v for k, v in entry.items() if k != "battlegroundsHero"}
                           for card, entry in built.items()})
    assert unmarked.problems == ["cards.json marks no playable Battlegrounds hero (battlegroundsHero) among 7 hero "
                                 "cards: their armor cannot be checked"]
    before_p2h = Check(Path())
    check_armor(before_p2h, cards.build_cards(ENGLISH, RUSSIAN))  # no hero of this list is playable: nothing to want
    assert before_p2h.problems == []


def test_verify_takes_armor_0_only_from_no_armor_and_its_skins():
    built = cards.build_cards(HEROES, [], client_armor={4: 7})
    built["BG_HERO_PATCH_SKIN"] = {**built["BG_HERO_A_SKIN_1"], "parent": "TB_BaconShop_HERO_34", "armor": 0}
    check = Check(Path())
    check_armor(check, built, cards.HERO_FIELDS)
    assert check.problems == []
    built["BG_HERO_B"]["armor"] = 0  # `armor or 0` back in the build
    check_armor(check, built, cards.HERO_FIELDS)
    assert check.problems == ["cards.json: 1 playable Battlegrounds heroes or skins with armor 0 outside "
                              "cards.NO_ARMOR: ['BG_HERO_B']"]


def test_a_pack_that_lists_the_hero_fields_is_checked_when_the_source_renamed_them():
    """Review P2h m1: HearthstoneJSON renames `battlegroundsHero`; no card has either field. A cards.json of a pack
    without the marker is taken for one built before P2h; the marker of a pack built since P2i is not."""
    renamed = [{("isBattlegroundsHero" if key == "battlegroundsHero" else key): value for key, value in card.items()
                if key != "armor"} for card in HEROES]
    built = cards.build_cards(renamed, [], client_armor={})
    assert not any("armor" in entry or "battlegroundsHero" in entry for entry in built.values())
    old = Check(Path())
    assert check_armor(old, built) is None and old.problems == []
    marked = Check(Path())
    check_armor(marked, built, cards.HERO_FIELDS)
    assert marked.problems == ["cards.json marks no playable Battlegrounds hero (battlegroundsHero) among 7 hero "
                               "cards: their armor cannot be checked"]
