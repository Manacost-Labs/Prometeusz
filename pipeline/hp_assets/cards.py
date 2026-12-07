"""Battlegrounds card data for the pack from HearthstoneJSON `cards.json` (enUS and ruRU)."""

from __future__ import annotations

import http.client
import json
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path

CARDS_URL = "https://api.hearthstonejson.com/v1/{version}/{locale}/cards.json"
LOCALES = ("enUS", "ruRU")
LATEST_HOURS = 24
BG_PREFIXES = ("BG", "BGS_", "TB_Bacon")
USER_AGENT = "hearthpulse-replay-assets/0.1"


def fetch_bytes(url: str, attempts: int = 3, limit: int | None = None) -> bytes | None:
    """The body of `url`, or None on 404; other failures (also a dropped connection) are retried, then raised. A body
    longer than `limit` bytes raises ValueError without being read further."""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                data = response.read() if limit is None else response.read(limit + 1)
                if limit is not None and len(data) > limit:
                    raise ValueError(f"{url}: the body is over {limit} bytes")
                return data
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if attempt + 1 == attempts:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException):
            if attempt + 1 == attempts:
                raise
        time.sleep(1 + attempt)
    return None


def is_battlegrounds(card: dict) -> bool:
    return card.get("set") == "BATTLEGROUNDS" or card["id"].startswith(BG_PREFIXES)


def load_cards(cache: Path, version: str, fetch: Callable[[str], bytes | None] = fetch_bytes,
               log=print) -> tuple[list[dict], list[dict], str]:
    """(enUS, ruRU, version), both locales of one HearthstoneJSON version: the client's build number once
    HearthstoneJSON has both (kept for good), else `latest` for both (kept a day, refetched when older)."""
    pinned = [pinned_locale(cache, locale, version, fetch) for locale in LOCALES]
    if all(cards is not None for cards in pinned):
        return pinned[0], pinned[1], version
    log(f"HearthstoneJSON has no cards for build {version} in every locale yet: using latest")
    english, russian = (latest_locale(cache, locale, fetch) for locale in LOCALES)
    return english, russian, "latest"


def pinned_locale(cache: Path, locale: str, version: str, fetch) -> list[dict] | None:
    path = cache / f"cards.{version}.{locale}.json"
    if not path.is_file():
        if (data := fetch(CARDS_URL.format(version=version, locale=locale))) is None:
            return None
        store(path, data)
    return json.loads(path.read_text(encoding="utf-8"))


def latest_locale(cache: Path, locale: str, fetch) -> list[dict]:
    path = cache / f"cards.latest.{locale}.json"
    if not path.is_file() or time.time() - path.stat().st_mtime > LATEST_HOURS * 3600:
        if (data := fetch(CARDS_URL.format(version="latest", locale=locale))) is None:
            raise RuntimeError(f"HearthstoneJSON has no cards.json for {locale}")
        store(path, data)
    return json.loads(path.read_text(encoding="utf-8"))


def store(path: Path, data: bytes) -> None:
    json.loads(data)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".part")
    temporary.write_bytes(data)
    temporary.replace(path)


def build_cards(english: list[dict], russian: list[dict]) -> dict[str, dict]:
    """`{cardId: entry}` for every Battlegrounds card HearthstoneJSON lists, keyed and ordered by card id."""
    russian_names = {card["id"]: card.get("name") for card in russian}
    id_by_dbf = {card["dbfId"]: card["id"] for card in english if "dbfId" in card}
    result = {}
    for card in sorted(english, key=lambda c: c["id"]):
        if not is_battlegrounds(card):
            continue
        name = card.get("name", "")
        races = card.get("races") or ([card["race"]] if card.get("race") else [])
        result[card["id"]] = {
            "dbfId": card.get("dbfId", 0),
            "name": {"ru": russian_names.get(card["id"]) or name, "en": name},
            "type": card.get("type", ""),
            "techLevel": card.get("techLevel", 0),
            "attack": card.get("attack", 0),
            "health": card.get("health", 0),
            "mechanics": card.get("mechanics", []),
            "races": races,
            "golden": id_by_dbf.get(card.get("battlegroundsPremiumDbfId")),
            "normal": id_by_dbf.get(card.get("battlegroundsNormalDbfId")),
            "parent": id_by_dbf.get(card.get("battlegroundsSkinParentId")),  # a hero skin's hero
            "rarity": card.get("rarity"),  # a hero skin's frame follows it (QA P2g Q1)
        }
    return result


def cards_json(cards: dict[str, dict]) -> bytes:
    return (json.dumps(cards, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")
