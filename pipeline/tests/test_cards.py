"""AC6 on a HearthstoneJSON subset built here: Battlegrounds filter, golden pairs, names, art and its misses."""

import io
import json

from PIL import Image

from hp_assets import art, cards
from hp_assets.build import build_art

ENGLISH = [
    {"id": "BG19_010", "dbfId": 70790, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION", "techLevel": 2,
     "attack": 3, "health": 2, "mechanics": ["DEATHRATTLE"], "races": ["BEAST"], "battlegroundsPremiumDbfId": 70801},
    {"id": "BG19_010_G", "dbfId": 70801, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION",
     "techLevel": 2, "attack": 6, "health": 4, "mechanics": ["DEATHRATTLE"], "races": ["BEAST"],
     "battlegroundsNormalDbfId": 70790},
    {"id": "TB_BaconShop_HERO_50", "dbfId": 57950, "name": "Tess Greymane", "set": "BATTLEGROUNDS", "type": "HERO",
     "health": 30},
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
    assert list(built) == ["BG19_010", "BG19_010_G", "BGS_004", "TB_BaconShop_HERO_50", "TB_BaconUps_001"]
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
    }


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


def test_the_locale_is_cached_for_a_day(tmp_path):
    calls = []

    def fetch(url):
        calls.append(url)
        return json.dumps(ENGLISH).encode()

    assert cards.load_locale(tmp_path, "enUS", fetch)[0]["id"] == "BG19_010"
    cards.load_locale(tmp_path, "enUS", fetch)
    assert calls == ["https://api.hearthstonejson.com/v1/latest/enUS/cards.json"]


def jpeg(color: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (512, 512), color).save(buffer, "JPEG")
    return buffer.getvalue()


class FakeArt:
    def __init__(self, present: set[str]):
        self.present = present
        self.asked: list[str] = []

    def __call__(self, url: str) -> bytes | None:
        card_id = url.rsplit("/", 1)[1].removesuffix(".jpg")
        self.asked.append(card_id)
        return jpeg("red") if card_id in self.present else None


def test_art_keeps_its_size_and_the_rest_is_listed_missing(tmp_path):
    ids = sorted(cards.build_cards(ENGLISH, RUSSIAN))
    fetch = FakeArt({"BG19_010", "BG19_010_G", "TB_BaconShop_HERO_50"})
    result = build_art(tmp_path / "pack", tmp_path / "cache", ids, 2, fetch)

    assert result["count"] == 3
    assert result["missing"] == ["BGS_004", "TB_BaconUps_001"]
    assert (result["pattern"], result["size"]) == ("art/{cardId}.webp", 512)
    assert result["fallback"] == ["BG19_010", "BG19_010_G", "TB_BaconShop_HERO_50"]
    for card_id in ("BG19_010", "BG19_010_G", "TB_BaconShop_HERO_50"):
        with Image.open(tmp_path / "pack" / "art" / f"{card_id}.webp") as image:
            assert (image.format, image.size) == ("WEBP", (512, 512))
    assert not (tmp_path / "pack" / "art" / "BGS_004.webp").exists()
    sources = json.loads((tmp_path / "pack" / "art-sources.json").read_text(encoding="utf-8"))
    assert sources["BG19_010"] == "hsjson:art/512x/BG19_010"


def test_art_converts_without_loss(tmp_path):
    build_art(tmp_path / "pack", tmp_path / "cache", ["BG19_010"], 1, FakeArt({"BG19_010"}))
    with Image.open(tmp_path / "cache" / "art512" / "BG19_010.jpg") as original:
        expected = original.convert("RGB").tobytes()
    with Image.open(tmp_path / "pack" / "art" / "BG19_010.webp") as packed:
        assert packed.convert("RGB").tobytes() == expected


def test_the_art_block_lists_odd_sizes_and_client_sources():
    section, per_card = art.art_section(
        ["A", "B", "C", "D"],
        {"A": ("cardtexture_base_global-1-texture-0.unity3d:HS26-001_M", 512, 512),
         "B": ("cardtexture_base_global-1-texture-0.unity3d:HS26-002_M", 512, 512),
         "C": ("hsjson:art/512x/C", 256, 256)},
    )
    assert (section["size"], section["count"], section["missing"]) == (512, 3, ["D"])
    assert section["sizes"] == {"C": [256, 256]}
    assert section["fallback"] == ["C"]
    assert per_card["A"] == "cardtexture_base_global-1-texture-0.unity3d:HS26-001_M"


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
    fetch = FakeArt({"BG19_010", "BG19_010_G"})
    build_art(tmp_path / "pack", tmp_path / "cache", ["BG19_010", "BG19_010_G"], 2, fetch)
    result = build_art(tmp_path / "pack", tmp_path / "cache", ["BG19_010"], 2, fetch)
    assert result["count"] == 1
    assert sorted(p.name for p in (tmp_path / "pack" / "art").iterdir()) == ["BG19_010.webp"]
