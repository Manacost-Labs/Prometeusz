"""Card data from the Manacost API (https://api.hs-manacost.ru/docs): the pack's source of card names, texts and stats.

The API answers every card of the game with its names and texts in both languages, its stats and its Battlegrounds
fields; `include=sources` adds the HearthstoneJSON record it was built from (`sources.catalog.hearthstonejson`), whose
text keeps the markup the scene reads (`$6`, `#3`, `{0}`, `@`, `[x]`). `load_catalog` reads all pages (200 cards each)
and keeps a compact copy in the cache for a day; `overlay` lays it over HearthstoneJSON's lists, which stay the
fallback for the cards and fields the API does not have (enchantments, hidden tags such as the skin parent).
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from pathlib import Path

API_BASE = "https://api.hs-manacost.ru/v1"
PAGE_URL = API_BASE + "/cards?per_page=200&sort=dbf&include=sources&page={page}"
CACHE_FILE = "catalog.json"
FRESH_HOURS = 24
# The API has about 13 000 cards (65 pages, 17.12.2026); a catalog past this many pages is refused as broken.
MAX_PAGES = 400
LOCALES = {"enUS": "en", "ruRU": "ru"}
# The API's render folders the player reads (docs section 09): a card's own render, a golden card's golden one.
RENDER_KINDS = ("normal", "golden")
RENDER_BASE = API_BASE + "/renders/"
# Stats the API states for a card (null: not known); an overlay replaces HearthstoneJSON's value with them.
STATS = ("cost", "attack", "health", "armor", "durability")


class CatalogError(RuntimeError):
    """The API answered something that is not its card list."""


def clean_name(name: object) -> str | None:
    """A name as the API docs say to show it: no leading `[x]`, no spaces at the ends; None when nothing is left."""
    if not isinstance(name, str):
        return None
    name = name.strip()
    if name[:3].lower() == "[x]":
        name = name[3:].strip()
    return name or None


def compact(card: dict) -> dict | None:
    """What the pack needs of one card of the API, or None for a card without an id."""
    card_id = card.get("id")
    if not isinstance(card_id, str) or not card_id:
        return None
    sources = card.get("sources") if isinstance(card.get("sources"), dict) else {}
    catalog = sources.get("catalog") if isinstance(sources.get("catalog"), dict) else {}
    hsjson = catalog.get("hearthstonejson") if isinstance(catalog.get("hearthstonejson"), dict) else {}
    raw_text = catalog.get("text") if isinstance(catalog.get("text"), dict) else {}
    names = card.get("name") if isinstance(card.get("name"), dict) else {}
    bg = card.get("battlegrounds") if isinstance(card.get("battlegrounds"), dict) else None
    entry: dict = {
        "id": card_id,
        "dbf": card.get("dbf"),
        "type": card.get("type"),
        "set": card.get("set"),
        "class": card.get("class"),
        "rarity": card.get("rarity"),
        "collectible": card.get("collectible"),
        "mechanics": card.get("mechanics") or [],
        "races": card.get("races") or [],
        "spellSchool": card.get("spell_school"),
    }
    for stat in STATS:
        entry[stat] = card.get(stat)
    entry["name"] = {}
    entry["text"] = {}
    for locale, lang in LOCALES.items():
        record = hsjson.get(locale) if isinstance(hsjson.get(locale), dict) else {}
        name = clean_name(names.get(lang))
        if name:
            entry["name"][lang] = name
        # The text with its markup only (HearthstoneJSON's record, else the catalog's): the API's display text has
        # `$6` as `6`, so the scene could not add spell damage to it.
        text = record.get("text") or raw_text.get(lang)
        if isinstance(text, str) and text:
            entry["text"][lang] = text
    renders = card.get("renders") if isinstance(card.get("renders"), dict) else {}
    kinds = [kind for kind in RENDER_KINDS if isinstance(renders.get(kind), dict) and "512" in renders[kind]]
    if kinds:
        entry["renders"] = kinds
    if bg is not None:
        entry["bg"] = {
            "techLevel": bg.get("tavern_tier"),
            "golden": bg.get("golden_card_id"),
            "normal": bg.get("base_card_id"),
        }
    return entry


def fetch_catalog(fetch: Callable[..., bytes | None], log=print) -> list[dict]:
    cards: list[dict] = []
    page = 1
    while True:
        if page > MAX_PAGES:
            raise CatalogError(f"the API lists over {MAX_PAGES} pages")
        data = fetch(PAGE_URL.format(page=page))
        if data is None:
            raise CatalogError(f"the API has no page {page}")
        body = json.loads(data)
        if (
            not isinstance(body, dict)
            or not isinstance(body.get("data"), list)
            or not isinstance(body.get("pagination"), dict)
        ):
            raise CatalogError(f"page {page} is not a card list")
        cards.extend(c for c in map(compact, body["data"]) if c is not None)
        if not body["pagination"].get("has_next"):
            break
        page += 1
    total = body["pagination"].get("total")
    if isinstance(total, int) and len(cards) != total:
        raise CatalogError(f"the API lists {total} cards, its pages hold {len(cards)}")
    log(f"Manacost API: {len(cards)} cards in {page} pages")
    return cards


def load_catalog(cache: Path, fetch: Callable[..., bytes | None], log=print) -> list[dict]:
    """The API's cards, from the cache when it is under a day old (else fetched again and kept)."""
    path = cache / CACHE_FILE
    if path.is_file() and time.time() - path.stat().st_mtime < FRESH_HOURS * 3600:
        return json.loads(path.read_text(encoding="utf-8"))
    cards = fetch_catalog(fetch, log)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".part")
    temporary.write_text(json.dumps(cards, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.replace(path)
    return cards


def overlay(english: list[dict], russian: list[dict], catalog: list[dict]) -> tuple[list[dict], list[dict], dict]:
    """HearthstoneJSON's enUS and ruRU lists of the client's build with the API's names, texts, stats, tavern tiers and
    golden pairs in place of theirs. A card of the API the lists lack is left out: it is not in this build (the API
    keeps the cards of old builds, `archive_build`). Returns the lists and a count:
    `{"cards", "unknown", "changed"}`."""
    by_id = {entry["id"]: entry for entry in catalog}
    dbf_by_id = {entry["id"]: entry["dbf"] for entry in catalog if isinstance(entry.get("dbf"), int)}
    changed: set[str] = set()
    result = {}
    for locale, cards in (("enUS", english), ("ruRU", russian)):
        lang = LOCALES[locale]
        out = []
        for card in cards:
            card_id = card.get("id")
            entry = by_id.get(card_id)
            if entry is None:
                out.append(card)
                continue
            merged = _apply(dict(card), entry, lang, dbf_by_id)
            if merged != card:
                changed.add(card_id)
            out.append(merged)
        result[locale] = out
    unknown = len({e["id"] for e in catalog} - {c.get("id") for c in english})
    return result["enUS"], result["ruRU"], {"cards": len(catalog), "unknown": unknown, "changed": len(changed)}


def _apply(card: dict, entry: dict, lang: str, dbf_by_id: dict[str, int]) -> dict:
    name = entry["name"].get(lang)
    if name:
        card["name"] = name
    text = entry["text"].get(lang)
    if text:
        card["text"] = text
    for stat in STATS:
        # A spell gets no stat it had none of (the API gives a Spellstone armor and health).
        if isinstance(entry.get(stat), int) and (stat in card or stat == "cost" or card.get("type") != "SPELL"):
            card[stat] = entry[stat]
    bg = entry.get("bg")
    if bg:
        if isinstance(bg.get("techLevel"), int) and bg["techLevel"] > 0:
            card["techLevel"] = bg["techLevel"]
        golden = dbf_by_id.get(bg.get("golden"))
        if golden is not None and golden != card.get("dbfId"):
            card["battlegroundsPremiumDbfId"] = golden
        normal = dbf_by_id.get(bg.get("normal"))
        if normal is not None and normal != card.get("dbfId"):
            card["battlegroundsNormalDbfId"] = normal
    return card


def with_catalog(
    english: list[dict], russian: list[dict], cache: Path, fetch: Callable[..., bytes | None], log=print
) -> tuple[list[dict], list[dict], dict, list[dict]]:
    """The lists with the API's data over them, the manifest's `cardsData` entry and the API's cards. When the API
    cannot be read the lists stay HearthstoneJSON's, the build goes on and `cardsData.source` says so (`"hsjson"`,
    with the error; no cards)."""
    try:
        catalog = load_catalog(cache, fetch, log)
    except (CatalogError, OSError, ValueError) as error:  # URLError and HTTPError are OSErrors; bad JSON a ValueError
        log(f"Manacost API could not be read, the cards stay HearthstoneJSON's: {error}")
        return english, russian, {"source": "hsjson", "error": str(error)[:200]}, []
    english, russian, counts = overlay(english, russian, catalog)
    return english, russian, {"source": "manacost", "api": API_BASE, **counts}, catalog


def render_kind(card_id: str) -> str:
    """The API's folder of a card's render: a golden Battlegrounds card's (`…_G`, `TB_BaconUps_…`) is `golden`."""
    return "golden" if card_id.endswith("_G") or card_id.startswith("TB_BaconUps_") else "normal"


def api_renders(catalog: list[dict], cards: set[str]) -> dict:
    """The renders section's `api` entry: of `cards` (those the pack has no render of), the ones the API has a render
    of in the folder the player asks (`render_kind`). The player asks the API for these only: no request for a 404."""
    have = {entry["id"]: entry.get("renders", []) for entry in catalog}
    return {
        "base": RENDER_BASE,
        "size": 512,
        "cards": sorted(card for card in cards if render_kind(card) in have.get(card, [])),
    }
