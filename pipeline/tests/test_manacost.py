import json
import os
import time

import pytest

from hp_assets import manacost


def api_card(card_id, dbf, **fields):
    card = {
        "id": card_id,
        "dbf": dbf,
        "name": {"ru": f"{card_id} ru", "en": f"{card_id} en"},
        "text": {"ru": "Наносит 6 ед. урона.", "en": "Deal 6 damage."},
        "type": "SPELL",
        "cost": 4,
        "attack": None,
        "health": None,
        "armor": None,
        "durability": None,
        "mechanics": [],
        "races": [],
        "battlegrounds": None,
        "sources": {},
    }
    card.update(fields)
    return card


def pages(*cards_by_page):
    """A fake fetch answering the API's pages in order; every other URL is a 404."""
    asked = []

    def fetch(url):
        asked.append(url)
        for number, cards in enumerate(cards_by_page, start=1):
            if url == manacost.PAGE_URL.format(page=number):
                total = sum(len(c) for c in cards_by_page)
                return json.dumps(
                    {
                        "data": cards,
                        "pagination": {"page": number, "has_next": number < len(cards_by_page), "total": total},
                    }
                ).encode()
        return None

    fetch.asked = asked
    return fetch


def hs(card_id, dbf, **fields):
    return {"id": card_id, "dbfId": dbf, "name": card_id, "type": "SPELL", "cost": 4, "set": "CORE", **fields}


def test_every_page_is_read_and_the_text_keeps_its_markup(tmp_path):
    raw = {
        "sources": {
            "catalog": {
                "hearthstonejson": {"enUS": {"text": "Deal $6 damage."}, "ruRU": {"text": "Наносит $6 ед. урона."}}
            }
        }
    }
    fetch = pages([api_card("CS2_029", 315, **raw)], [api_card("BG_X", 2)])
    cards = manacost.load_catalog(tmp_path, fetch, log=lambda _: None)
    assert [c["id"] for c in cards] == ["CS2_029", "BG_X"]
    assert cards[0]["text"] == {"en": "Deal $6 damage.", "ru": "Наносит $6 ед. урона."}
    # The API's display text drops the markup (`$6` as `6`): a card with no other text gets none from it.
    assert cards[1]["text"] == {}


def test_the_catalog_is_kept_a_day(tmp_path):
    fetch = pages([api_card("A", 1)])
    manacost.load_catalog(tmp_path, fetch, log=lambda _: None)
    manacost.load_catalog(tmp_path, fetch, log=lambda _: None)
    assert len(fetch.asked) == 1
    old = time.time() - 25 * 3600
    os.utime(tmp_path / manacost.CACHE_FILE, (old, old))
    manacost.load_catalog(tmp_path, fetch, log=lambda _: None)
    assert len(fetch.asked) == 2


def test_a_short_or_broken_list_is_refused(tmp_path):
    def short(url):
        return json.dumps({"data": [api_card("A", 1)], "pagination": {"has_next": False, "total": 5}}).encode()

    with pytest.raises(manacost.CatalogError):
        manacost.load_catalog(tmp_path, short, log=lambda _: None)
    with pytest.raises(manacost.CatalogError):
        manacost.load_catalog(tmp_path, lambda url: b'{"error": {"code": 400}}', log=lambda _: None)
    assert not (tmp_path / manacost.CACHE_FILE).exists()


def test_names_lose_the_x_mark_and_spaces():
    assert manacost.clean_name(" [x]Deprecated ") == "Deprecated"
    assert manacost.clean_name("   ") is None
    assert manacost.clean_name(None) is None


def test_the_api_s_values_replace_hearthstonejson_s_and_unknown_cards_stay_out():
    catalog = [
        manacost.compact(
            api_card(
                "CS2_029",
                315,
                cost=3,
                name={"ru": "Огненный шар", "en": "Fireball"},
                sources={"catalog": {"text": {"en": "Deal $7 damage.", "ru": "Наносит $7 ед. урона."}}},
            )
        ),
        manacost.compact(
            api_card(
                "BG_M",
                20,
                type="MINION",
                attack=3,
                health=2,
                cost=1,
                battlegrounds={"tavern_tier": 2, "golden_card_id": "BG_M_G", "base_card_id": None},
            )
        ),
        manacost.compact(
            api_card(
                "BG_M_G",
                21,
                type="MINION",
                attack=6,
                health=4,
                battlegrounds={"tavern_tier": 2, "golden_card_id": None, "base_card_id": "BG_M"},
            )
        ),
        manacost.compact(api_card("OLD_1", 99)),
        manacost.compact(api_card("LOOT_051", 30, armor=1, health=1)),
    ]
    english = [
        hs("CS2_029", 315, text="Deal $6 damage."),
        hs("BG_M", 20, type="MINION", attack=2, health=2, techLevel=1),
        hs("BG_M_G", 21, type="MINION", attack=4, health=4),
        hs("ENCH", 5, type="ENCHANTMENT"),
        hs("LOOT_051", 30),
    ]
    russian = [dict(c, name=c["id"] + "-ru") for c in english]
    en, ru, counts = manacost.overlay(english, russian, catalog)
    by = {c["id"]: c for c in en}
    assert (
        by["CS2_029"]["cost"] == 3
        and by["CS2_029"]["text"] == "Deal $7 damage."
        and by["CS2_029"]["name"] == "Fireball"
    )
    assert {c["id"]: c for c in ru}["CS2_029"]["name"] == "Огненный шар"
    assert (by["BG_M"]["attack"], by["BG_M"]["techLevel"], by["BG_M"]["battlegroundsPremiumDbfId"]) == (3, 2, 21)
    assert by["BG_M_G"]["battlegroundsNormalDbfId"] == 20
    assert by["ENCH"] == english[3]
    # A spell gets no armor or health it had none of.
    assert "armor" not in by["LOOT_051"] and "health" not in by["LOOT_051"]
    assert "OLD_1" not in by
    assert counts == {"cards": 5, "unknown": 1, "changed": 4}
    assert english[0]["cost"] == 4  # the input lists are left as they were


def test_without_the_api_the_build_keeps_hearthstonejson(tmp_path):
    english = [hs("CS2_029", 315)]
    en, _ru, data, catalog = manacost.with_catalog(
        english, english, tmp_path, lambda url: None, log=lambda _: None
    )
    assert catalog == [] and en is english and data["source"] == "hsjson" and "page 1" in data["error"]
    fetch = pages([manacost_card := api_card("CS2_029", 315, cost=2)])
    en, _, data, catalog = manacost.with_catalog(english, english, tmp_path, fetch, log=lambda _: None)
    assert [c["id"] for c in catalog] == ["CS2_029"]
    assert en[0]["cost"] == 2 and data == {
        "source": "manacost",
        "api": manacost.API_BASE,
        "cards": 1,
        "unknown": 0,
        "changed": 1,
    }
    assert manacost_card["cost"] == 2


def test_the_player_asks_the_api_only_for_the_renders_it_has():
    renders = {"normal": {"512": {"url": "x"}}, "golden": {"256": {"url": "y"}}}
    catalog = [
        manacost.compact(api_card("BG_A", 1, renders=renders)),
        manacost.compact(api_card("BG_A_G", 2, renders={"golden": {"512": {"url": "z"}}})),
        manacost.compact(api_card("BG_B", 3, renders={})),
        manacost.compact(api_card("TB_BaconUps_1", 4, renders={"normal": {"512": {"url": "w"}}})),
    ]
    assert catalog[0]["renders"] == ["normal"]
    entry = manacost.api_renders(catalog, {"BG_A", "BG_A_G", "BG_B", "TB_BaconUps_1", "BG_NONE"})
    # A golden card's render is in the API's golden folder: a normal one alone is not what the player asks.
    assert entry == {"base": manacost.RENDER_BASE, "size": 512, "cards": ["BG_A", "BG_A_G"]}
