"""Card art for the pack: one lossy WebP per distinct portrait, at the source's own size.

The client's portrait first: the card's CardDef (`carddef_*` bundles, GameObject named by card id) names the texture in
`m_PortraitTexturePath` as `<name>.<ext>:<guid>`; the texture lives in a `cardtexture_*` bundle whose container keys
its objects by that GUID (QA P2h Q1: 37.2 holds two textures under each of 14 portrait names). HearthstoneJSON
`art/512x` only for cards the client has no portrait for. Cards that share a portrait (a golden minion and its normal
one) share one file: the manifest's `art.alias` maps the others to it.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import time
import warnings
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from hp_assets.cards import fetch_bytes
from hp_assets.client import no_guard
from hp_assets.manifest import lossy_webp, write_if_changed

ART_URL = "https://art.hearthstonejson.com/v1/512x/{card_id}.jpg"
HSJSON_SOURCE = "hsjson:art/512x/{cardId}"
# Where portraits are looked for, in order: a portrait no cardtexture bundle holds is looked for among the premium
# portraits (37.2: BG22_HERO_201_SKIN_F's GUID names a texture of portpremium_*).
PORTRAIT_BUNDLES = ("cardtexture_*-texture-*.unity3d", "portpremium_*-texture-*.unity3d")
CARDDEF_BUNDLES = "carddef_*.unity3d"
EXCLUDED_TYPES = ("ENCHANTMENT",)  # the replay recorder never writes enchantments (Hearthpulse, 05.12)
MISSING_DAYS = 7
CARD_ID = re.compile(r"^[A-Za-z0-9_]{1,64}$")
# Lossy q85 at the source's 512x512 (the size stays for 4K, coordinator 07.12): 39 KB a portrait against 194 KB
# lossless, PSNR 34.6 dB median (120 portraits of 37.2, method 6 in 134 ms against 99 ms and 4 % more for method 4;
# R6 finding 1; the pairs of P2h). Alpha and the colour under it stay as they are; an opaque portrait has no alpha.
ENCODING = {"format": "webp", "quality": 85, "method": 6, "alphaQuality": 100, "exact": True}
# CardDef fields the pack reads: the portrait (art), the leaderboard tile's materials (scene/portraits.py), the
# history tiles' (scene/history.py) and the signature portrait with its material (scene/signature.py)
CARDDEF_FIELDS = ("m_PortraitTexturePath", "m_LeaderboardTileFullPortraitPath", "m_HistoryTileFullPortraitPath",
                  "m_HistoryTileHalfPortraitPath", "m_HistoryTileFullSignaturePortraitPath",
                  "m_HistoryTileHalfSignaturePortraitPath", "m_SignaturePortraitTexturePath",
                  "m_SignaturePortraitMaterialPath")
# The form of `carddefs-<build>.json`; raise it with CARDDEF_FIELDS or the form of a value (2: the reference with its
# GUID, P2i; 3: the history tiles and the signature), so an older cache is read again rather than silently lacking a
# field.
CARDDEFS_VERSION = 3
# The form of `portraits-<build>.json` (where each portrait was found); 2: keyed by GUID, with the object's name and
# the digest of its file (P2i)
PORTRAITS_VERSION = 2


@dataclass(frozen=True)
class ArtFile:
    """One file in art/: named after the first card id that uses it."""

    card: str
    source: str
    width: int
    height: int


def art_webp(image: Image.Image) -> bytes:
    return lossy_webp(image, ENCODING["quality"], ENCODING["method"])


def portrait_name(asset_path: str) -> str:
    """`HS26-058_M.tif:02537bd0...` -> `HS26-058_M` (the texture's object name)."""
    return asset_path.split(":", 1)[0].rsplit(".", 1)[0]


def asset_guid(asset_path: str) -> str:
    """`HS26-058_M.tif:02537bd0...` -> `02537bd0...`: the key of the object in its bundle's container ("" without)."""
    return asset_path.split(":", 1)[1] if ":" in asset_path else ""


def portrait_key(asset_path: str) -> str:
    """What tells one portrait from another: its GUID, else (a reference without one) its name."""
    return asset_guid(asset_path) or portrait_name(asset_path)


def container_guids(objects) -> dict[int, str]:
    """Path id -> container key of a bundle's objects: the GUID a CardDef names them by (an empty map for a file
    without an AssetBundle object)."""
    for obj in objects:
        if obj.type.name == "AssetBundle":
            return {entry["asset"]["m_PathID"]: key for key, entry in obj.read_typetree().get("m_Container", [])}
    return {}


def read_carddefs(client, guard=no_guard) -> dict[str, dict[str, str]]:
    """Card id -> {CardDef field: asset reference `<name>.<ext>:<guid>`} of the `CARDDEF_FIELDS` a card's CardDef
    fills, for every CardDef of the client (a later behaviour of the same card overrides a field)."""
    found: dict[str, dict[str, str]] = {}
    for bundle in client.bundles(CARDDEF_BUNDLES):
        guard()
        objects = client.load(bundle).objects
        names = {obj.path_id: obj.peek_name() for obj in objects if obj.type.name == "GameObject"}
        for obj in objects:
            if obj.type.name != "MonoBehaviour":
                continue
            tree = obj.read_typetree()
            card = names.get(tree.get("m_GameObject", {}).get("m_PathID"))
            fields = {field: tree[field] for field in CARDDEF_FIELDS if tree.get(field)}
            if card is not None and fields:
                found.setdefault(card, {}).update(fields)
    return found


def carddefs(client, cache: Path | None, guard=no_guard) -> dict[str, dict[str, str]]:
    """`read_carddefs` once per client build: kept in `cache/carddefs-<build>.json`, so the art step and the scene's
    tile portraits (and a rebuild) read the CardDef bundles once (review P2g m5: 2.2 s warm, about 40 s from a cold
    disk); without `cache` (tests) they are read each time."""
    path = cache / f"carddefs-{client.build}.json" if cache is not None else None
    if path is not None and path.is_file():
        kept = json.loads(path.read_text(encoding="utf-8"))
        if kept.get("version") == CARDDEFS_VERSION:
            return kept["cards"]
    found = read_carddefs(client, guard)
    if path is not None:
        write_if_changed(path, json.dumps({"version": CARDDEFS_VERSION, "cards": found}, sort_keys=True,
                                          indent=0).encode("utf-8"))
    return found


def carddef_portraits(client, card_ids: set[str], guard=no_guard, cache: Path | None = None) -> dict[str, str]:
    """Card id -> portrait texture reference (`<name>.<ext>:<guid>`), for the cards in `card_ids` whose CardDef names
    one."""
    return {card: fields["m_PortraitTexturePath"] for card, fields in carddefs(client, cache, guard).items()
            if card in card_ids and "m_PortraitTexturePath" in fields}


def scan_portraits(objects, bundle: str, wanted: set[str]) -> list[tuple[str, str, str, int, int, bytes]]:
    """(key, bundle, name, w, h, WebP) of the wanted textures among one bundle's objects: `wanted` holds
    `portrait_key`s, a texture is found by its container GUID (two textures of one name are told apart; the object's
    name can differ from the CardDef's), or by its name for a reference without a GUID."""
    found = []
    guids = container_guids(objects)
    for obj in objects:
        if obj.type.name != "Texture2D":
            continue
        key = guids.get(obj.path_id, "")
        if key not in wanted:
            key = obj.peek_name()
        if key in wanted:
            image = obj.read().image
            found.append((key, bundle, obj.peek_name(), image.width, image.height, art_webp(image)))
    return found


def export_bundle(path: str, unity: str, wanted: set[str]) -> list[tuple[str, str, str, int, int, bytes]]:
    """Process worker: decodes and encodes; the main process writes, so two bundles never race for one file."""
    import UnityPy

    warnings.filterwarnings("ignore")
    UnityPy.config.FALLBACK_UNITY_VERSION = unity
    return scan_portraits(UnityPy.load(path).objects, Path(path).name, wanted)


def scanned(client, bundles: list[Path], wanted: set[str], jobs: int, guard) -> Iterable[list]:
    """Results per bundle in bundle order; `jobs` <= 1 reads in this process (tests, small runs)."""
    if jobs <= 1:
        for bundle in bundles:
            guard()
            yield scan_portraits(client.load(bundle).objects, bundle.name, wanted)
        return
    pool = ProcessPoolExecutor(jobs)
    try:
        count = len(bundles)
        for found in pool.map(export_bundle, map(str, bundles), [client.unity] * count, [wanted] * count):
            guard()
            yield found
    finally:
        pool.shutdown(cancel_futures=True)


def shared_files(by_key: dict[str, list[str]], known: dict[str, list | None], rank=None) -> dict[str, str]:
    """Key -> the card its file is named after: the first card of all keys found whose files hold the same bytes (37.2:
    a golden card and its normal one name two textures of the same pixels under two GUIDs), else its own first card.
    `rank` orders the cards (default: by id); `by_key` lists each key's cards in that order."""
    rank = rank or (lambda card: card)
    first: dict[str, str] = {}
    for key, cards in by_key.items():
        if known.get(key):
            digest = known[key][4]
            first[digest] = min(first.get(digest, cards[0]), cards[0], key=rank)
    return {key: first[known[key][4]] if known.get(key) else cards[0] for key, cards in by_key.items()}


def client_art(client, card_ids: set[str], art_dir: Path, cache: Path, jobs: int, guard=no_guard,
               again: bool = False, first: set[str] | None = None) -> dict:
    """Card id -> ArtFile for the cards whose portrait the client has. Where each texture was found (or that it was
    found nowhere) is kept per client build, so a rebuild opens only bundles whose files are missing; a portrait the
    kept list does not name yet is looked for again, and `again` (the encoding changed) writes every file anew. A file
    is named after the cards of `first` before the others (P2l: a Battlegrounds card keeps its file's name when a
    standard card shares the picture), then by id."""
    first = first or set()

    def rank(card: str) -> tuple[bool, str]:
        return card not in first, card

    references = carddef_portraits(client, card_ids, guard, cache)
    by_key: dict[str, list[str]] = defaultdict(list)
    for card in sorted(references, key=rank):
        by_key[portrait_key(references[card])].append(card)
    known_path = cache / f"portraits-{client.build}.json"
    kept = json.loads(known_path.read_text(encoding="utf-8")) if known_path.is_file() else {}
    known: dict[str, list | None] = kept["textures"] if kept.get("version") == PORTRAITS_VERSION else {}
    files = shared_files(by_key, known, rank)

    def holds(key: str) -> bool:
        """Whether the key's file holds what the list says: a build that failed after this step kept the list, not
        the files it wrote (the staging went; the pack can hold another picture under that name)."""
        file = art_dir / f"{files[key]}.webp"
        return file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == known[key][4]

    todo = {key for key in by_key if known.get(key, []) is not None and (again or key not in known or not holds(key))}
    passes = [client.bundles(pattern) for pattern in PORTRAIT_BUNDLES]
    if todo and all(key in known for key in todo):
        places = {known[key][0] for key in todo}
        passes = [[b for b in bundles if b.name in places] for bundles in passes]
    if todo:
        art_dir.mkdir(parents=True, exist_ok=True)
        written: set[str] = set()
        for bundles in passes:
            for found in scanned(client, bundles, todo - written, jobs, guard) if todo - written else ():
                for key, bundle, name, width, height, data in found:
                    if key not in written:  # the first bundle in name order wins, as the index does
                        write_if_changed(art_dir / f"{by_key[key][0]}.webp", data)
                        known[key] = [bundle, name, width, height, hashlib.sha256(data).hexdigest()]
                        written.add(key)
        for key in todo - written:
            known.setdefault(key, None)
        cache.mkdir(parents=True, exist_ok=True)
        write_if_changed(known_path, json.dumps({"version": PORTRAITS_VERSION, "textures": known}, sort_keys=True,
                                                indent=0).encode("utf-8"))
    files = shared_files(by_key, known, rank)
    owner = {cards[0]: key for key, cards in by_key.items()}
    result = {}
    for key, cards in by_key.items():
        if known.get(key) and (art_dir / f"{files[key]}.webp").is_file():
            bundle, name, width, height, _ = known[owner[files[key]]]
            for card in cards:
                result[card] = ArtFile(files[key], f"{bundle}:{name}", width, height)
    return result


def fetch_art(
    card_ids: Iterable[str],
    cache: Path,
    jobs: int = 8,
    fetch: Callable[[str], bytes | None] = fetch_bytes,
) -> dict[str, Path | None]:
    """512x originals in `cache/art512`, `None` for a card without art. A miss is remembered for a week."""
    folder = cache / "art512"
    folder.mkdir(parents=True, exist_ok=True)
    missing_path = folder / "missing.json"
    missing: dict[str, float] = json.loads(missing_path.read_text(encoding="utf-8")) if missing_path.is_file() else {}
    now = time.time()

    def one(card_id: str) -> tuple[str, Path | None, bool]:
        """(card id, original or None, whether HearthstoneJSON was asked now)."""
        path = folder / f"{card_id}.jpg"
        if not CARD_ID.match(card_id):
            return card_id, None, False
        if path.is_file():
            return card_id, path, False
        if now - missing.get(card_id, 0) < MISSING_DAYS * 86400:
            return card_id, None, False
        data = fetch(ART_URL.format(card_id=card_id))
        if data is None:
            return card_id, None, True
        Image.open(io.BytesIO(data)).verify()
        temporary = path.with_suffix(".part")
        temporary.write_bytes(data)
        temporary.replace(path)
        return card_id, path, True

    found: dict[str, Path | None] = {}
    with ThreadPoolExecutor(jobs) as pool:
        for card_id, path, asked in pool.map(one, sorted(set(card_ids))):
            found[card_id] = path
            if path is not None:
                missing.pop(card_id, None)
            elif asked:
                missing[card_id] = now
    write_if_changed(missing_path, json.dumps(missing, sort_keys=True, indent=0).encode("utf-8"))
    return found


def hsjson_art(card_ids: list[str], art_dir: Path, cache: Path, jobs: int, fetch) -> dict[str, ArtFile]:
    """Card id -> ArtFile from HearthstoneJSON; identical originals share one file. Each file is encoded again and
    kept only if its bytes are the same (the codec is deterministic, `write_if_changed`): a file of the card under
    that name from another source (the client's portrait of an earlier build, review P2i m1) never stays."""
    originals = {card: path for card, path in fetch_art(card_ids, cache, jobs, fetch).items() if path is not None}
    first_by_digest: dict[str, str] = {}
    for card in sorted(originals):
        first_by_digest.setdefault(hashlib.sha256(originals[card].read_bytes()).hexdigest(), card)
    art_dir.mkdir(parents=True, exist_ok=True)

    def convert(card: str) -> tuple[str, int, int]:
        with Image.open(originals[card]) as image:
            rgb = image.convert("RGB")
        write_if_changed(art_dir / f"{card}.webp", art_webp(rgb))
        return card, rgb.width, rgb.height

    with ThreadPoolExecutor(jobs) as pool:
        files = sorted(set(first_by_digest.values()))
        sizes = {card: (width, height) for card, width, height in pool.map(convert, files)}
    result = {}
    for card in originals:
        file = first_by_digest[hashlib.sha256(originals[card].read_bytes()).hexdigest()]
        result[card] = ArtFile(file, HSJSON_SOURCE.replace("{cardId}", file), *sizes[file])
    return result


def art_section(card_ids: list[str], excluded: list[str], art: dict[str, ArtFile]) -> tuple[dict, dict[str, str]]:
    """The manifest's `art` block and `art-sources.json` (file id -> source)."""
    files = {entry.card: entry for entry in art.values()}
    sizes = Counter((entry.width, entry.height) for entry in files.values())
    common = sizes.most_common(1)[0][0] if sizes else (512, 512)
    section = {
        "pattern": "art/{cardId}.webp",
        "encoding": dict(ENCODING),
        "alias": {card: entry.card for card, entry in sorted(art.items()) if entry.card != card},
        "size": common[0] if common[0] == common[1] else list(common),
        "count": len(files),
        "cards": len(art),
        "missing": sorted(set(card_ids) - set(art)),
        "excludedTypes": list(EXCLUDED_TYPES),
        "excluded": len(excluded),
        "sources": "art-sources.json",
        "fallback": sorted(card for card, entry in files.items() if entry.source.startswith("hsjson:")),
    }
    other = {card: [entry.width, entry.height] for card, entry in sorted(files.items())
             if (entry.width, entry.height) != common}
    if other:
        section["sizes"] = other
    return section, {card: entry.source for card, entry in sorted(files.items())}
