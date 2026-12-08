"""Card renders for the pack: the whole card (frame, text, stats) that the hand, the choice, Bob's spells and the hover
preview show, one WebP per card and interface language under `renders/<lang>/<cardId>.webp`.

The pictures are HearthstoneJSON's renders (512x776 RGBA), from the first of its folders that has the card:
`bgs/<version>/<locale>/512x/<id>.png`, the card as Battlegrounds shows it, then `render/...`, the card as Constructed
shows it (golden minions and old cards, which `bgs` lacks). Heroes are not taken (Constructed has them as a blank
card) and neither is a Constructed card with no cost and no text: the site's CDN draws those. For the cards left
without a render the CDN's picture is read once a day: those it does not draw as a card are `cdnPlaceholder`. Golden
minions are composed from the pack's scene with the client's fonts instead (`renders.golden`, P2f).
"""

from __future__ import annotations

import functools
import hashlib
import io
import json
import re
import shutil
import time
import urllib.request
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from hp_assets import cards as card_source
from hp_assets.cards import USER_AGENT, fetch_bytes
from hp_assets.client import no_guard
from hp_assets.manifest import remove_unlisted, sha256_hex, write_if_changed

RENDER_URL = "https://art.hearthstonejson.com/v1/{kind}/{version}/{locale}/512x/{card_id}.png"
KINDS = ("bgs", "render")  # HearthstoneJSON's render folders, asked in this order
SOURCE = "hsjson:{{kind}}/{version}/{{locale}}/512x/{{cardId}}"
CDN_URL = "https://cdn.hearthpulse.net/api/card-image/{card_id}/thumb.webp"
MAX_CDN_BYTES = 2 * 2**20
# The CDN's generated cards without art have their art window white: 0.66-0.77 of it, 0.00 on real cards (06.12).
WHITE_WINDOW = 0.3
PATTERN = "renders/{lang}/{cardId}.webp"
LOCALES = {"ru": "ruRU", "en": "enUS"}  # the player's language -> HearthstoneJSON locale
# Card types that can be in the hand, the choice, Bob's row or under the pointer (cards.json of the pack).
TYPES = ("MINION", "SPELL", "BATTLEGROUND_SPELL", "HERO", "HERO_POWER", "BATTLEGROUND_TRINKET",
         "BATTLEGROUND_QUEST_REWARD", "BATTLEGROUND_ANOMALY", "BATTLEGROUND_HERO_BUDDY")
CARD_ID = re.compile(r"[A-Za-z0-9_]{1,64}")  # fullmatch
VERSION = re.compile(r"latest|[0-9]+")  # fullmatch
BUILD = re.compile(r"[0-9A-Za-z][0-9A-Za-z._-]{0,63}")  # fullmatch, the player's rule for a pack folder
HTTP_JOBS = 8  # at most this many requests at once
# Lossy at q90 is 62 KB a card against 268 KB lossless, the text unchanged at 2x zoom (measured 06.12, handover-P2c);
# q85 takes 20 % less again (BGS_004 ru 68 -> 54 KB, the densest ru text 75 -> 60 KB), its text and gems not told
# apart from the original at 2x and 4x (the pairs of P2h, R6 finding 1).
ENCODING = {"format": "webp", "quality": 85, "method": 4, "alphaQuality": 100}
RENDER_SIZE = (512, 776)
SIZE_SLACK = 4  # HearthstoneJSON has a few 512x774
MAX_RENDER_BYTES = 4 * 2**20  # a render is about 0.5 MB
DAY = 86400.0
MISSING_DAYS = 7  # a 404 is not asked again for this long once HearthstoneJSON has the build's cards
PATCH_DAY_MISSING_DAYS = 1  # until then (patch day): new cards may get their renders any time
PROBE_DAYS = 1
CDN_DAYS = 1
PROBES = 3
# The normal minion whose bgs render places the golden cards in HearthstoneJSON's frame (review P2f m4: one card
# for every build, so the fit does not follow whichever render a run fetched).
FIT_CARD = "BGS_004"
ERROR_SHARE = 0.02  # more cards than this losing or not getting a render (failed requests) stop the build


class RenderError(Exception):
    """HearthstoneJSON could not be read: the pack keeps the renders it had."""


def wanted_cards(cards: dict[str, dict]) -> list[str]:
    """Card ids of `cards.json` whose type can be shown as a whole card, sorted."""
    return sorted(card for card, data in cards.items() if data.get("type") in TYPES and CARD_ID.fullmatch(card))


def probe_cards(cards: dict[str, dict]) -> list[str]:
    """Shop minions with a golden pair: HearthstoneJSON has a render of each of them when it has any."""
    return [card for card in wanted_cards(cards)
            if cards[card].get("type") == "MINION" and cards[card].get("golden") and cards[card].get("techLevel")]


def blank_cards(english: list[dict]) -> set[str]:
    """Cards whose Constructed render is a blank card: no cost and no text (QA P2c Q2: heroes and the like)."""
    return {card["id"] for card in english if not card.get("cost") and not card.get("text")}


def kinds_of(cards: dict[str, dict], blank: set[str],
             composed: set[str] = frozenset()) -> Callable[[str], tuple[str, ...]]:
    """The folders a card's render may come from: none for a hero or a composed golden card, `bgs` only for a
    blank card."""
    def kinds(card: str) -> tuple[str, ...]:
        if cards[card].get("type") == "HERO" or card in composed:
            return ()
        return KINDS[:1] if card in blank else KINDS

    return kinds


def render_url(kind: str, version: str, locale: str, card: str) -> str:
    return RENDER_URL.format(kind=kind, version=version, locale=locale, card_id=card)


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def pick_version(cards_version: str, probes: list[str], fetch, cache: Path, now: float) -> str:
    """`cards_version` when HearthstoneJSON serves renders of that build (asked for a few cards once a day), else
    `latest`. Offline the answer of the last probe stands, or `latest`."""
    if cards_version == "latest":
        return "latest"
    path = cache / "probe.json"
    known = read_json(path)
    entry = known.get(cards_version)
    if entry and now - entry[1] < PROBE_DAYS * DAY:
        return entry[0]
    try:
        found = any(fetch(render_url(KINDS[0], cards_version, "enUS", card)) is not None
                    for card in probes[:PROBES])
    except Exception:  # offline: nothing to learn now
        return entry[0] if entry else "latest"
    version = cards_version if found else "latest"
    known[cards_version] = [version, now]
    write_if_changed(path, json.dumps(known, sort_keys=True).encode("utf-8"))
    return version


def cache_key(version: str, build: str) -> str:
    """A pinned version never changes; `latest` is kept per client build, so a patch fetches the renders again. Within
    a build a card's original is asked again only when its data changed (`stamps`)."""
    return version if version != "latest" else f"latest-{build}"


STAMP_FIELDS = ("name", "text", "cost", "attack", "health", "techLevel")


def stamps_of(english: list[dict]) -> Callable[[str], str]:
    """A card id -> a digest of its HearthstoneJSON data (name, text, stats): an original fetched for other data is
    stale (review P2c m9: on patch day `latest` moves while the build stays)."""
    digests = {card["id"]: hashlib.sha256(json.dumps([card.get(f) for f in STAMP_FIELDS], ensure_ascii=False)
                                          .encode("utf-8")).hexdigest()[:16] for card in english if "id" in card}
    return lambda card: digests.get(card, "")


def check_picture(data: bytes) -> bool:
    """A whole PNG of a render's size."""
    if len(data) > MAX_RENDER_BYTES:
        return False
    Image.open(io.BytesIO(data)).verify()
    with Image.open(io.BytesIO(data)) as image:
        width, height = image.size
    return abs(width - RENDER_SIZE[0]) <= SIZE_SLACK and abs(height - RENDER_SIZE[1]) <= SIZE_SLACK


def fetch_renders(card_ids: Iterable[str], url: Callable[[str], str], folder: Path, fetch, now: float,
                  stamp: Callable[[str], str] = lambda card: "", missing_days: float = MISSING_DAYS,
                  jobs: int = HTTP_JOBS) -> tuple[dict[str, Path], list[str], list[str]]:
    """(card id -> original, ids the folder has no render of, ids whose request failed or gave no usable picture).

    An original stands while its card's data is the one it was fetched for (`stamp`); a changed card is asked again
    and keeps its original until a new one comes. A request that fails for a card already known (an original or a 404)
    is no failure: the last answer stands (review P2c m10). Only a card never seen can fail."""
    folder.mkdir(parents=True, exist_ok=True)
    missing_path, stamps_path = folder / "missing.json", folder / "stamps.json"
    missing: dict[str, float] = read_json(missing_path)
    # A cache from before the stamps: its originals count as fetched for the data of now.
    stamps: dict[str, str] = (read_json(stamps_path) if stamps_path.is_file()
                              else {path.stem: stamp(path.stem) for path in folder.glob("*.png")})

    def one(card: str) -> tuple[str, str]:
        path = folder / f"{card}.png"
        have = path.is_file()
        if have and stamps.get(card) == stamp(card):
            return card, "cached"
        if now - missing.get(card, 0) < missing_days * DAY:
            return card, "stale" if have else "missing"
        try:
            data = fetch(url(card))
            usable = data is not None and check_picture(data)
        except Exception:  # known cards keep their last answer; a new card's failure is counted
            return card, "stale" if have else "missing" if card in missing else "error"
        if data is None:
            return card, "stale-404" if have else "404"
        if not usable:
            return card, "stale" if have else "error"
        temporary = path.with_suffix(".part")
        temporary.write_bytes(data)
        temporary.replace(path)
        return card, "fetched"

    found: dict[str, Path] = {}
    absent: list[str] = []
    errors: list[str] = []
    with ThreadPoolExecutor(max(1, min(jobs, HTTP_JOBS))) as pool:
        for card, state in pool.map(one, sorted(set(card_ids))):
            if state in ("cached", "fetched", "stale", "stale-404"):
                found[card] = folder / f"{card}.png"
            if state == "fetched":
                stamps[card] = stamp(card)
            if state in ("cached", "fetched"):
                missing.pop(card, None)
            elif state in ("404", "stale-404"):
                missing[card] = now
            elif state == "error":
                errors.append(card)
            if state in ("404", "missing"):
                absent.append(card)
    write_if_changed(missing_path, json.dumps(missing, sort_keys=True, indent=0).encode("utf-8"))
    write_if_changed(stamps_path, json.dumps(stamps, sort_keys=True, indent=0).encode("utf-8"))
    return found, absent, errors


def fetch_locale(card_ids: list[str], kinds: Callable[[str], tuple[str, ...]], version: str, locale: str,
                 folder: Path, fetch, now: float, missing_days: float,
                 stamp: Callable[[str], str]) -> tuple[dict[str, tuple[Path, str]], list[str], list[str]]:
    """(card id -> (original, kind) from the first of its kinds that has it, ids none has, ids whose request failed).
    A card whose request failed takes the original a later kind already has on disk, without asking (review m1)."""
    chosen: dict[str, tuple[Path, str]] = {}
    errors: list[str] = []
    left = {card: kinds(card) for card in card_ids}
    for index, kind in enumerate(KINDS):
        def url(card: str, kind: str = kind) -> str:
            return render_url(kind, version, locale, card)

        ask = [card for card, allowed in left.items() if kind in allowed]
        found, _, failed = fetch_renders(ask, url, folder / kind / locale, fetch, now, stamp, missing_days)
        for card, path in found.items():
            chosen[card] = (path, kind)
            del left[card]
        for card in failed:
            later = [(folder / k / locale / f"{card}.png", k) for k in KINDS[index + 1:] if k in left[card]]
            cached = next(((path, k) for path, k in later if path.is_file()), None)
            if cached:
                chosen[card] = cached
            else:
                errors.append(card)
            del left[card]
    return chosen, sorted(left), sorted(errors)


def draws_card(image: Image.Image) -> bool:
    """Whether a CDN picture is a card: upright (its bare art is a square) and with art in the art window (its
    generated cards without art leave it white). The Battlegrounds hero frames it generates (330x429) are cards."""
    width, height = image.size
    if width == 0 or height / width < 1.2:
        return False
    pixels = np.asarray(image.convert("RGBA"))
    window = pixels[int(height * 0.12):int(height * 0.42), int(width * 0.25):int(width * 0.75)]
    white = ((window[..., :3] >= 240).all(axis=-1) & (window[..., 3] > 200)).mean()
    return bool(white < WHITE_WINDOW)


def cdn_draws(card: str) -> bool:
    """Whether the site's CDN draws a card as a card: not `X-Card-Image-Source: placeholder` ("no image") and
    `draws_card` (its `fallback` may be the bare art, a card without art or a good hero frame). Errors are raised."""
    request = urllib.request.Request(CDN_URL.format(card_id=card), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        source = response.headers.get("X-Card-Image-Source", "")
        data = response.read(MAX_CDN_BYTES + 1)
    if source == "placeholder" or len(data) > MAX_CDN_BYTES:
        return False
    with Image.open(io.BytesIO(data)) as image:
        return draws_card(image)


def cdn_placeholders(card_ids: Iterable[str], cache_file: Path, ask: Callable[[str], bool], now: float) -> list[str]:
    """Cards the CDN does not draw as a card (a placeholder, the bare art, a card without art): the player shows the
    stand-in for them without asking the CDN. Each card is asked again after a day."""
    known: dict[str, list] = read_json(cache_file)

    def one(card: str) -> tuple[str, bool | None, bool]:
        """(card, whether the CDN draws it, None when unknown, whether the CDN was asked now)."""
        entry = known.get(card)
        last = entry[0] if entry and isinstance(entry[0], bool) else None
        if last is not None and now - entry[1] < CDN_DAYS * DAY:
            return card, last, False
        try:
            return card, ask(card), True
        except Exception:  # the CDN is the fallback: offline, the last answer stands, else the card is not listed
            return card, last, False

    with ThreadPoolExecutor(HTTP_JOBS) as pool:
        answers = list(pool.map(one, sorted(set(card_ids))))
    for card, draws, asked in answers:
        if asked:
            known[card] = [draws, now]
    write_if_changed(cache_file, json.dumps(known, sort_keys=True, indent=0).encode("utf-8"))
    return sorted(card for card, draws, _ in answers if draws is False)


def render_webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=ENCODING["quality"], method=ENCODING["method"],
               alpha_quality=ENCODING["alphaQuality"])
    return buffer.getvalue()


def encode(originals: dict[str, Path], target_dir: Path, jobs: int, again: bool,
           keep: set[str] = frozenset()) -> dict[str, tuple[int, int]]:
    """Card id -> (w, h) of `target_dir/<id>.webp`; encodes a card whose file is absent or older than its original,
    every card when `again` (the encoding changed). `keep`: files left as they are. Files of other cards are removed."""
    target_dir.mkdir(parents=True, exist_ok=True)

    def one(card: str) -> tuple[str, tuple[int, int]]:
        target = target_dir / f"{card}.webp"
        source = originals.get(card)
        if source and (again or not target.is_file() or target.stat().st_mtime < source.stat().st_mtime):
            with Image.open(source) as image:
                rgba = image.convert("RGBA")
            write_if_changed(target, render_webp(rgba))
            return card, rgba.size
        with Image.open(target) as image:
            return card, image.size

    with ThreadPoolExecutor(max(1, jobs)) as pool:
        sizes = dict(pool.map(one, sorted(set(originals) | keep)))
    remove_unlisted(target_dir, {f"{card}.webp" for card in sizes})
    return sizes


def renders_section(version: str, sizes: dict[str, dict[str, tuple[int, int]]], missing: dict[str, list[str]],
                    placeholders: list[str], composed: dict | None = None) -> dict:
    """The manifest's `renders` block: one common size and the files that differ, per language."""
    common_counter = Counter(size for per_lang in sizes.values() for size in per_lang.values())
    common = common_counter.most_common(1)[0][0] if common_counter else RENDER_SIZE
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
        "cdnPlaceholder": sorted(placeholders),
    }
    if composed is not None:
        section["composed"] = composed
    other = {lang: {card: list(size) for card, size in sorted(per_lang.items()) if size != common}
             for lang, per_lang in sizes.items()}
    if any(other.values()):
        section["sizes"] = {lang: files for lang, files in other.items() if files}
    return section


def previous_encoding(root: Path) -> dict | None:
    """The encoding of the renders the folder holds now (the live pack's, through the staging links)."""
    return (read_json(root / "manifest.json").get("renders") or {}).get("encoding")


def english_cards(cache: Path, cards_version: str, fetch, log=print, locale: str = "enUS") -> list[dict]:
    """HearthstoneJSON's cards (enUS, or `locale`) of the pack's version, from the pipeline's cache when it has them;
    `latest` older than a day is fetched again, and offline the cached one of any age stands (review P2c m10)."""
    try:
        if cards_version == "latest":
            return card_source.latest_locale(cache / "hsjson", locale, fetch)
        cards = card_source.pinned_locale(cache / "hsjson", locale, cards_version, fetch)
    except Exception as error:
        stale = cache / "hsjson" / f"cards.latest.{locale}.json"
        if cards_version == "latest" and stale.is_file():
            log(f"HearthstoneJSON cards could not be read ({error}): using the cached latest ones")
            return json.loads(stale.read_text(encoding="utf-8"))
        raise RenderError(f"HearthstoneJSON cards {cards_version} could not be read: {error}") from error
    if cards is None:
        raise RenderError(f"HearthstoneJSON has no cards {cards_version}")
    return cards


def previous_fit(root: Path):
    """The fit the pack's golden cards were placed with (`renders.composed.fit` of the manifest in `root`)."""
    from hp_assets.renders.golden import Fit

    fit = ((read_json(root / "manifest.json").get("renders") or {}).get("composed") or {}).get("fit")
    return Fit(fit["ppu"], fit["x0"], fit["top"]) if isinstance(fit, dict) and fit.get("ppu") else None


def compose_golden(golden, chosen: dict[str, tuple[Path, str]], root: Path, target_dir: Path, locale: str,
                   lang: str, stamps: dict, log=print) -> dict[str, tuple[int, int]]:
    """The golden cards `golden` (`renders.golden.GoldenRenders`) composes, written to `target_dir`. A card is drawn
    again unless its file is the one written last time (`stamps`: input digest and the file's sha256, so a build
    that failed after drawing does not leave the live pack's older picture standing, review P2f M1)."""
    if golden.composer is None:
        path, kind = chosen.get(FIT_CARD, (None, None))
        fit = previous_fit(root)
        if kind == "bgs":
            with Image.open(path) as image:
                golden.prepare(image.convert("RGBA"))
        elif fit is not None:  # the reference render is not at hand (offline, a failed request): keep the place
            log(f"Golden cards: no bgs render of {FIT_CARD}, the earlier fit stands")
            golden.prepare(None, fit)
        else:
            log(f"Golden cards: no bgs render of {FIT_CARD} to fit the card on and no earlier fit, none composed")
            return {}
    sizes: dict[str, tuple[int, int]] = {}
    drawn = 0
    for card in golden.cards_drawn:
        target = target_dir / f"{card}.webp"
        stamp = golden.stamp(card, locale, lang)
        if target.is_file() and stamps.get(lang, {}).get(card) == [stamp, sha256_hex(target.read_bytes())]:
            with Image.open(target) as image:
                sizes[card] = image.size
            continue
        data = render_webp(golden.picture(card, locale, lang))
        write_if_changed(target, data)
        stamps.setdefault(lang, {})[card] = [stamp, sha256_hex(data)]
        with Image.open(target) as image:
            sizes[card] = image.size
        drawn += 1
    log(f"Golden cards {locale}: {len(sizes)} composed ({drawn} drawn now)")
    return sizes


def build_renders(root: Path, cache: Path, cards: dict[str, dict], cards_version: str, build: str, jobs: int,
                  fetch: Callable[[str], bytes | None] = fetch_bytes, log=print, clock=time.time,
                  english: list[dict] | None = None, cdn_source: Callable[[str], bool] | None = None,
                  guard=no_guard, golden=None) -> dict:
    """Downloads what the cache lacks, writes `root/renders/<lang>/*.webp` and returns the manifest's `renders`.
    `golden` (`renders.golden.GoldenRenders`) composes the golden minions instead of HearthstoneJSON's renders."""
    if not VERSION.fullmatch(cards_version) or not BUILD.fullmatch(build) or ".." in build:
        raise RenderError(f"cards version {cards_version!r} or build {build!r} is not one")
    if english is None:
        english = english_cards(cache, cards_version, fetch, log)  # cards.json is larger than a render's limit
    if fetch is fetch_bytes:
        fetch = functools.partial(fetch_bytes, limit=MAX_RENDER_BYTES)
    now = clock()
    card_ids = wanted_cards(cards)
    composed = set(golden.cards_drawn) if golden is not None else set()
    kinds = kinds_of(cards, blank_cards(english), composed)
    renders_cache = cache / "renders"
    version = pick_version(cards_version, probe_cards(cards), fetch, renders_cache, now)
    if version != cards_version:
        log(f"HearthstoneJSON has no renders for {cards_version}: using {version}")
    folder = renders_cache / cache_key(version, build)
    stamp = stamps_of(english)
    missing_days = PATCH_DAY_MISSING_DAYS if cards_version == "latest" else MISSING_DAYS
    again = previous_encoding(root) not in (None, ENCODING)
    stamps_file = renders_cache / f"composed-{build}.json"
    stamps = {} if again else read_json(stamps_file)
    sizes, missing = {}, {}
    for lang, locale in LOCALES.items():
        guard()
        target_dir = root / "renders" / lang
        chosen, absent, errors = fetch_locale(card_ids, kinds, version, locale, folder, fetch, now, missing_days,
                                              stamp)
        kept = {card for card in errors if (target_dir / f"{card}.webp").is_file()}
        lost = [card for card in errors if card not in kept]
        if len(lost) > ERROR_SHARE * max(1, len(card_ids)):
            raise RenderError(f"{len(lost)} of {len(card_ids)} {locale} renders could not be downloaded "
                              f"(first: {lost[:3]}); the pack keeps the renders it had")
        drawn = {card for card in composed if (target_dir / f"{card}.webp").is_file()}
        sizes[lang] = encode({card: path for card, (path, _) in chosen.items()}, target_dir, jobs, again,
                             kept | drawn)
        if composed:
            guard()
            done = compose_golden(golden, chosen, root, target_dir, locale, lang, stamps, log)
            for card in drawn - set(done):  # composed before, not now: the file goes
                (target_dir / f"{card}.webp").unlink()
                sizes[lang].pop(card, None)
            sizes[lang].update(done)
            absent = sorted(set(absent) - set(done))
        missing[lang] = absent + lost
        per_kind = Counter(kind for _, kind in chosen.values())
        log(f"Renders {locale}: {len(chosen) + len(kept)} of {len(card_ids)} cards ("
            + ", ".join(f"{kind} {per_kind[kind]}" for kind in KINDS)
            + f", kept {len(kept)}), {len(absent)} without a render, {len(errors)} failed")
    remove_unlisted(root / "renders", set())
    guard()
    without = set(missing["ru"]) | set(missing["en"])
    placeholders = cdn_placeholders(without, folder / "cdn.json", cdn_source or cdn_draws, now)
    log(f"CDN: {len(without) - len(placeholders)} of the {len(without)} cards without a render are cards there")
    for other in renders_cache.iterdir():  # only now: a failed run keeps the cache it had
        if other.is_dir() and other != folder:
            log(f"Removing the render cache of another version: {other.name}")
            shutil.rmtree(other)
    if golden is not None:
        write_if_changed(stamps_file, json.dumps(stamps, sort_keys=True, indent=0).encode("utf-8"))
    return renders_section(version, sizes, missing, placeholders,
                           golden.section(set(sizes.get("ru", {})) & set(sizes.get("en", {})))
                           if golden is not None else None)
