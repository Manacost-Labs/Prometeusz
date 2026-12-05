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
LATEST_HOURS = 24
BG_PREFIXES = ("BG", "BGS_", "TB_Bacon")
USER_AGENT = "hearthpulse-replay-assets/0.1"


def fetch_bytes(url: str, attempts: int = 3) -> bytes | None:
    """The body of `url`, or None on 404; other failures (also a dropped connection) are retried, then raised."""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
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


def load_locale(cache: Path, locale: str, version: str, fetch: Callable[[str], bytes | None] = fetch_bytes,
                log=print) -> tuple[list[dict], str]:
    """(cards, version): HearthstoneJSON's data for the client's build number, kept for good once fetched; `latest`,
    kept a day, only when HearthstoneJSON has no data for that build yet (the day of a patch)."""
    pinned = cache / f"cards.{version}.{locale}.json"
    if pinned.is_file():
        return json.loads(pinned.read_text(encoding="utf-8")), version
    if (data := fetch(CARDS_URL.format(version=version, locale=locale))) is not None:
        store(pinned, data)
        return json.loads(data), version
    latest = cache / f"cards.latest.{locale}.json"
    log(f"HearthstoneJSON has no cards for build {version} yet: using latest for {locale}")
    if not latest.is_file() or time.time() - latest.stat().st_mtime > LATEST_HOURS * 3600:
        if (data := fetch(CARDS_URL.format(version="latest", locale=locale))) is None:
            raise RuntimeError(f"HearthstoneJSON has no cards.json for {locale}")
        store(latest, data)
    return json.loads(latest.read_text(encoding="utf-8")), "latest"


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
        }
    return result


def cards_json(cards: dict[str, dict]) -> bytes:
    return (json.dumps(cards, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")
