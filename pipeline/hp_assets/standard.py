"""The standard game's cards for the pack (P2l): Standard, Wild and Arena, every card a game can show.

The replay of a standard game names any collectible card of any set (Wild and Arena reach back to the first one) and
every card those create (tokens, generated spells, hero powers, transformed heroes): the cards of HearthstoneJSON whose
set is a game set, enchantments left out (the recorder never writes them). Their art goes into the pack's common
`art/` (client portraits through CardDef, as for Battlegrounds), loaded per card when a game shows it; their data into
`standard/cards.json` and their text into `standard/text.<lang>.json`, loaded when a standard game opens.
"""

from __future__ import annotations

import json
from pathlib import Path

from hp_assets.cards import is_battlegrounds
from hp_assets.manifest import sha256_hex, write_if_changed

FOLDER = "standard"
CARDS_FILE = f"{FOLDER}/cards.json"
TEXT_FILE = FOLDER + "/text.{lang}.json"
LANGS = {"ru": "ruRU", "en": "enUS"}
# Sets no standard game shows: Mercenaries, Battlegrounds (also every BG/BGS_/TB_Bacon id), Tavern Brawl, the solo
# missions and tutorial, the credits, the Taverns of Time event and the cosmetic pets (the replay records no pet).
EXCLUDED_SETS = ("LETTUCE", "BATTLEGROUNDS", "TB", "MISSIONS", "TUTORIAL", "CREDITS", "TAVERNS_OF_TIME", "PET")
TYPES = ("MINION", "SPELL", "WEAPON", "HERO", "HERO_POWER", "LOCATION")
# HearthstoneJSON fields kept per card (when set): the hand card's gems and banners, the board's stats, the frame by
# class, the rarity gem, the legendary dragon, the race plate, the Death Knight's rune banner (`runeCost`: {blood,
# frost, unholy}, the runes set), a minion's Spell Damage (`spellDamage`: what the player adds to a spell's `$N` in a
# replay that does not record the player's spell power). `art` (the pack's file) is added by `build_cards`.
FIELDS = ("cost", "attack", "health", "durability", "armor", "rarity", "set", "cardClass", "classes", "mechanics",
          "races", "spellSchool", "collectible", "elite", "techLevel", "runeCost", "spellDamage")


def is_standard(card: dict) -> bool:
    """A card a standard game (Standard, Wild, Arena) can show."""
    return (card.get("type") in TYPES and card.get("set") not in EXCLUDED_SETS and not is_battlegrounds(card)
            and "id" in card)


def select(english: list[dict]) -> list[dict]:
    return sorted((card for card in english if is_standard(card)), key=lambda c: c["id"])


def entry(card: dict, russian_name: str | None, art: str | None) -> dict:
    name = card.get("name", "")
    result: dict = {"dbfId": card.get("dbfId", 0), "name": {"ru": russian_name or name, "en": name},
                    "type": card["type"]}
    races = card.get("races") or ([card["race"]] if card.get("race") else [])
    for field in FIELDS:
        value = races if field == "races" else card.get(field)
        if field == "runeCost" and isinstance(value, dict):
            value = {rune: count for rune, count in sorted(value.items()) if count} or None
        if value not in (None, [], "", False) and not (field == "classes" and len(value) < 2):
            result[field] = value
    result["art"] = art
    return result


def build_cards(english: list[dict], russian: list[dict], art_file) -> dict[str, dict]:
    """`{cardId: entry}`; `art_file(cardId)` is the card's file in `art/` (without `.webp`) or None."""
    russian_names = {card["id"]: card.get("name") for card in russian}
    return {card["id"]: entry(card, russian_names.get(card["id"]), art_file(card["id"])) for card in select(english)}


def build_texts(english: list[dict], russian: list[dict], ids: set[str]) -> dict[str, dict[str, str]]:
    """lang -> {cardId: HearthstoneJSON's card text (its markup kept: `<b>`, `[x]`, `$`, `#`, `@`)} for the cards
    that have text."""
    result = {}
    for lang, cards in (("en", english), ("ru", russian)):
        result[lang] = {card["id"]: card["text"] for card in sorted(cards, key=lambda c: c["id"])
                        if card["id"] in ids and card.get("text")}
    return result


def document(data: dict) -> bytes:
    return (json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def write(root: Path, english: list[dict], russian: list[dict], art: dict, source: str) -> dict:
    """Writes `standard/` and returns the manifest's `standard` section. `art` is the manifest's `art` section (its
    `alias` and `missing` name each card's file)."""
    alias, missing = art.get("alias", {}), set(art.get("missing", []))

    def art_file(card_id: str) -> str | None:
        return None if card_id in missing else alias.get(card_id, card_id)

    cards = build_cards(english, russian, art_file)
    texts = build_texts(english, russian, set(cards))
    data = document(cards)
    write_if_changed(root / CARDS_FILE, data)
    section: dict = {
        "cards": {"file": CARDS_FILE, "sha256": sha256_hex(data), "count": len(cards)},
        "text": {},
        "source": source,
        "types": list(TYPES),
        "excludedSets": list(EXCLUDED_SETS),
        "sets": sorted({card["set"] for card in cards.values() if card.get("set")}),
        "art": {"cards": sum(1 for card in cards.values() if card["art"]),
                "missing": sum(1 for card in cards.values() if not card["art"])},
        "board": "standard",
    }
    for lang in LANGS:
        text = document(texts[lang])
        file = TEXT_FILE.format(lang=lang)
        write_if_changed(root / file, text)
        section["text"][lang] = {"file": file, "sha256": sha256_hex(text), "count": len(texts[lang])}
    return section


def check(check, section: dict | None, art: dict) -> dict:
    """verify: the files, each card's fields and art against the pack's `art` section, the text keys."""
    if not section:
        return {}
    root = check.root
    entry_ = section.get("cards", {})
    check.file("standard.cards", entry_)
    path = root / entry_.get("file", "")
    cards = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    if entry_.get("count") != len(cards):
        check.fail(f"standard.cards.count is {entry_.get('count')}, the file holds {len(cards)}")
    alias, missing = art.get("alias", {}), set(art.get("missing", []))
    art_dir = root / "art"
    for card_id, card in cards.items():
        if card.get("type") not in TYPES or set(card.get("name", {})) != {"ru", "en"} or "dbfId" not in card:
            check.fail(f"standard card {card_id}: type, name ru/en or dbfId is wrong")
            continue
        want = None if card_id in missing else alias.get(card_id, card_id)
        if card.get("art") != want:
            check.fail(f"standard card {card_id}: art {card.get('art')!r}, the art section says {want!r}")
        elif want is not None and not (art_dir / f"{want}.webp").is_file():
            check.fail(f"standard card {card_id}: art/{want}.webp is missing")
    for lang in LANGS:
        text_entry = section.get("text", {}).get(lang, {})
        check.file(f"standard.text.{lang}", text_entry)
        text_path = root / text_entry.get("file", "")
        texts = json.loads(text_path.read_text(encoding="utf-8")) if text_path.is_file() else {}
        if unknown := sorted(set(texts) - set(cards)):
            check.fail(f"standard.text.{lang} names cards not in standard/cards.json: {unknown[:5]}")
        if text_entry.get("count") != len(texts):
            check.fail(f"standard.text.{lang}.count is {text_entry.get('count')}, the file holds {len(texts)}")
    return {"standardCards": len(cards), "standardArt": sum(1 for card in cards.values() if card.get("art"))}


def card_types(root: Path, section: dict | None) -> dict[str, dict]:
    """cardId -> {type} of the standard cards, for the art check (art for a card of either mode)."""
    if not section:
        return {}
    path = root / section.get("cards", {}).get("file", CARDS_FILE)
    if not path.is_file():
        return {}
    return {card_id: {"type": card.get("type")} for card_id, card in json.loads(path.read_text("utf-8")).items()}
