"""Card renders for the pack: the whole card (frame, text, stats) that the hand, the choice, Bob's spells and the hover
preview show, one WebP per card and interface language under `renders/<lang>/<cardId>.webp`.

The pictures are HearthstoneJSON's renders (512x776 RGBA), from the first of its folders that has the card:
`bgs/<version>/<locale>/512x/<id>.png`, the card as Battlegrounds shows it (the tavern tier, not a mana cost), then
`render/...`, the card as Constructed shows it (golden minions, heroes and old cards, which `bgs` lacks). The version is
the one `cardsSource` names when HearthstoneJSON serves renders of it, else `latest`. Originals are kept in
`<cache>/renders/<key>/<kind>/<locale>/`; a 404 is remembered there for a week. The client is not read.
"""

from __future__ import annotations

import io
import json
import re
import shutil
import time
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from hp_assets.cards import fetch_bytes
from hp_assets.manifest import remove_unlisted, write_if_changed

RENDER_URL = "https://art.hearthstonejson.com/v1/{kind}/{version}/{locale}/512x/{card_id}.png"
KINDS = ("bgs", "render")  # HearthstoneJSON's render folders, asked in this order
SOURCE = "hsjson:{{kind}}/{version}/{{locale}}/512x/{{cardId}}"
PATTERN = "renders/{lang}/{cardId}.webp"
LOCALES = {"ru": "ruRU", "en": "enUS"}  # the player's language -> HearthstoneJSON locale
# Card types that can be in the hand, the choice, Bob's row or under the pointer (cards.json of the pack).
TYPES = ("MINION", "SPELL", "BATTLEGROUND_SPELL", "HERO", "HERO_POWER", "BATTLEGROUND_TRINKET",
         "BATTLEGROUND_QUEST_REWARD", "BATTLEGROUND_ANOMALY", "BATTLEGROUND_HERO_BUDDY")
CARD_ID = re.compile(r"^[A-Za-z0-9_]{1,64}$")
HTTP_JOBS = 8  # at most this many requests to HearthstoneJSON at once
# Lossy at q90 is 62 KB a card against 268 KB lossless, the text unchanged at 2x zoom (measured 06.12, handover-P2c).
ENCODING = {"format": "webp", "quality": 90, "method": 4, "alphaQuality": 100}
MISSING_DAYS = 7
PROBES = 3
ERROR_SHARE = 0.02  # more failed requests than this (after retries) stop the build: the network is down


class RenderError(Exception):
    """HearthstoneJSON could not be read: the pack keeps the renders it had."""


def wanted_cards(cards: dict[str, dict]) -> list[str]:
    """Card ids of `cards.json` whose type can be shown as a whole card, sorted."""
    return sorted(card for card, data in cards.items() if data.get("type") in TYPES and CARD_ID.match(card))


def probe_cards(cards: dict[str, dict]) -> list[str]:
    """Shop minions with a golden pair: HearthstoneJSON has a render of each of them when it has any."""
    return [card for card in wanted_cards(cards)
            if cards[card].get("type") == "MINION" and cards[card].get("golden") and cards[card].get("techLevel")]


def render_url(kind: str, version: str, locale: str, card: str) -> str:
    return RENDER_URL.format(kind=kind, version=version, locale=locale, card_id=card)


def pick_version(cards_version: str, probes: list[str], fetch: Callable[[str], bytes | None]) -> str:
    """`cards_version` when HearthstoneJSON serves renders of that build (asked for a few cards), else `latest`."""
    if cards_version == "latest":
        return "latest"
    for card in probes[:PROBES]:
        if fetch(render_url(KINDS[0], cards_version, "enUS", card)) is not None:
            return cards_version
    return "latest"


def cache_key(version: str, build: str) -> str:
    """A pinned version never changes; `latest` is kept per client build, so a patch fetches the renders again."""
    return version if version != "latest" else f"latest-{build}"


def fetch_renders(card_ids: Iterable[str], url: Callable[[str], str], folder: Path, fetch, now: float,
                  jobs: int = HTTP_JOBS) -> tuple[dict[str, Path], list[str], list[str]]:
    """(card id -> original, ids the folder has no render of, ids whose request failed after the retries)."""
    folder.mkdir(parents=True, exist_ok=True)
    missing_path = folder / "missing.json"
    missing: dict[str, float] = json.loads(missing_path.read_text(encoding="utf-8")) if missing_path.is_file() else {}

    def one(card: str) -> tuple[str, str]:
        path = folder / f"{card}.png"
        if path.is_file():
            return card, "cached"
        if now - missing.get(card, 0) < MISSING_DAYS * 86400:
            return card, "missing"
        try:
            data = fetch(url(card))
            if data is None:
                return card, "404"
            Image.open(io.BytesIO(data)).verify()
        except Exception:  # one card's failure is counted; too many stop the build
            return card, "error"
        temporary = path.with_suffix(".part")
        temporary.write_bytes(data)
        temporary.replace(path)
        return card, "fetched"

    found: dict[str, Path] = {}
    absent: list[str] = []
    errors: list[str] = []
    with ThreadPoolExecutor(max(1, min(jobs, HTTP_JOBS))) as pool:
        for card, state in pool.map(one, sorted(set(card_ids))):
            if state in ("cached", "fetched"):
                found[card] = folder / f"{card}.png"
                missing.pop(card, None)
            elif state == "error":
                errors.append(card)
            else:
                absent.append(card)
                if state == "404":
                    missing[card] = now
    write_if_changed(missing_path, json.dumps(missing, sort_keys=True, indent=0).encode("utf-8"))
    return found, absent, errors


def fetch_locale(card_ids: list[str], version: str, locale: str, folder: Path, fetch,
                 now: float) -> tuple[dict[str, tuple[Path, str]], list[str], list[str]]:
    """(card id -> (original, kind) from the first kind that has it, ids no kind has, ids whose request failed).
    A failed card is not asked of the next kind: it is asked again next time, and the first kind still wins."""
    chosen: dict[str, tuple[Path, str]] = {}
    errors: list[str] = []
    left = card_ids
    for kind in KINDS:
        def url(card: str, kind: str = kind) -> str:
            return render_url(kind, version, locale, card)

        found, absent, failed = fetch_renders(left, url, folder / kind / locale, fetch, now)
        chosen.update({card: (path, kind) for card, path in found.items()})
        errors += failed
        left = absent
    return chosen, sorted(left), sorted(errors)


def render_webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=ENCODING["quality"], method=ENCODING["method"],
               alpha_quality=ENCODING["alphaQuality"])
    return buffer.getvalue()


def encode(originals: dict[str, Path], target_dir: Path, jobs: int, again: bool) -> dict[str, tuple[int, int]]:
    """Card id -> (w, h) of `target_dir/<id>.webp`; encodes a card whose file is absent or older than its original,
    every card when `again` (the encoding changed). Files of other cards are removed."""
    target_dir.mkdir(parents=True, exist_ok=True)

    def one(card: str) -> tuple[str, tuple[int, int]]:
        source, target = originals[card], target_dir / f"{card}.webp"
        if again or not target.is_file() or target.stat().st_mtime < source.stat().st_mtime:
            with Image.open(source) as image:
                rgba = image.convert("RGBA")
            write_if_changed(target, render_webp(rgba))
            return card, rgba.size
        with Image.open(target) as image:
            return card, image.size

    with ThreadPoolExecutor(max(1, jobs)) as pool:
        sizes = dict(pool.map(one, sorted(originals)))
    remove_unlisted(target_dir, {f"{card}.webp" for card in sizes})
    return sizes


def renders_section(version: str, sizes: dict[str, dict[str, tuple[int, int]]], missing: dict[str, list[str]],
                    kinds: dict[str, dict[str, str]]) -> dict:
    """The manifest's `renders` block: one common size and the files that differ, per language; `byKind` lists the
    cards whose file comes from a later kind than the first."""
    common_counter = Counter(size for per_lang in sizes.values() for size in per_lang.values())
    common = common_counter.most_common(1)[0][0] if common_counter else (512, 776)
    section = {
        "pattern": PATTERN,
        "locales": dict(LOCALES),
        "version": version,
        "source": SOURCE.format(version=version),
        "kinds": list(KINDS),
        "types": list(TYPES),
        "encoding": dict(ENCODING),
        "size": list(common),
        "count": {lang: len(sizes.get(lang, {})) for lang in LOCALES},
        "missing": {lang: sorted(missing.get(lang, [])) for lang in LOCALES},
        "byKind": {lang: {kind: sorted(card for card, k in kinds.get(lang, {}).items() if k == kind)
                          for kind in KINDS[1:]} for lang in LOCALES},
    }
    other = {lang: {card: list(size) for card, size in sorted(per_lang.items()) if size != common}
             for lang, per_lang in sizes.items()}
    if any(other.values()):
        section["sizes"] = {lang: files for lang, files in other.items() if files}
    return section


def previous_encoding(root: Path) -> dict | None:
    """The encoding of the renders the folder holds now (the live pack's, through the staging links)."""
    path = root / "manifest.json"
    if not path.is_file():
        return None
    return (json.loads(path.read_text(encoding="utf-8")).get("renders") or {}).get("encoding")


def build_renders(root: Path, cache: Path, cards: dict[str, dict], cards_version: str, build: str, jobs: int,
                  fetch: Callable[[str], bytes | None] = fetch_bytes, log=print, clock=time.time) -> dict:
    """Downloads what the cache lacks, writes `root/renders/<lang>/*.webp` and returns the manifest's `renders`."""
    card_ids = wanted_cards(cards)
    version = pick_version(cards_version, probe_cards(cards), fetch)
    if version != cards_version:
        log(f"HearthstoneJSON has no renders for {cards_version}: using {version}")
    folder = cache / "renders" / cache_key(version, build)
    if (cache / "renders").is_dir():
        for other in (cache / "renders").iterdir():
            if other.is_dir() and other != folder:
                log(f"Removing the render cache of another version: {other.name}")
                shutil.rmtree(other)
    now = clock()
    again = previous_encoding(root) not in (None, ENCODING)
    sizes, missing, kinds = {}, {}, {}
    for lang, locale in LOCALES.items():
        chosen, absent, errors = fetch_locale(card_ids, version, locale, folder, fetch, now)
        if len(errors) > ERROR_SHARE * max(1, len(card_ids)):
            raise RenderError(f"{len(errors)} of {len(card_ids)} {locale} renders could not be downloaded "
                              f"(first: {errors[:3]}); the pack keeps the renders it had")
        sizes[lang] = encode({card: path for card, (path, _) in chosen.items()}, root / "renders" / lang, jobs, again)
        missing[lang] = absent + errors
        kinds[lang] = {card: kind for card, (_, kind) in chosen.items()}
        per_kind = Counter(kinds[lang].values())
        log(f"Renders {locale}: {len(chosen)} of {len(card_ids)} cards ("
            + ", ".join(f"{kind} {per_kind[kind]}" for kind in KINDS)
            + f"), {len(absent)} without a render, {len(errors)} failed")
    remove_unlisted(root / "renders", set())
    return renders_section(version, sizes, missing, kinds)
