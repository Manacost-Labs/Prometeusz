"""Card art for the pack: one lossless WebP per distinct portrait, at the source's own size.

The client's portrait first: the card's CardDef (`carddef_*` bundles, GameObject named by card id) names the texture in
`m_PortraitTexturePath`, the texture lives in `cardtexture_*` bundles. HearthstoneJSON `art/512x` only for cards the
client has no portrait for. Cards that share a portrait (a golden minion and its normal one) share one file: the
manifest's `art.alias` maps the others to it.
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
from hp_assets.manifest import write_if_changed

ART_URL = "https://art.hearthstonejson.com/v1/512x/{card_id}.jpg"
HSJSON_SOURCE = "hsjson:art/512x/{cardId}"
PORTRAIT_BUNDLES = "cardtexture_*-texture-*.unity3d"
CARDDEF_BUNDLES = "carddef_*.unity3d"
EXCLUDED_TYPES = ("ENCHANTMENT",)  # the replay recorder never writes enchantments (Hearthpulse, 05.12)
MISSING_DAYS = 7
CARD_ID = re.compile(r"^[A-Za-z0-9_]{1,64}$")
WEBP_METHOD = 2  # lossless either way; 6 is 20x slower for 15 % less (512x512 portraits, measured 05.12)


@dataclass(frozen=True)
class ArtFile:
    """One file in art/: named after the first card id that uses it."""

    card: str
    source: str
    width: int
    height: int


def art_webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", lossless=True, quality=100, method=WEBP_METHOD, exact=True)
    return buffer.getvalue()


def portrait_name(asset_path: str) -> str:
    """`HS26-058_M.tif:02537bd0...` -> `HS26-058_M` (the texture's object name)."""
    return asset_path.split(":", 1)[0].rsplit(".", 1)[0]


def carddef_portraits(client, card_ids: set[str], guard=no_guard) -> dict[str, str]:
    """Card id -> portrait texture name, for the cards in `card_ids` whose CardDef names one."""
    portraits = {}
    for bundle in client.bundles(CARDDEF_BUNDLES):
        guard()
        objects = client.load(bundle).objects
        names = {obj.path_id: obj.peek_name() for obj in objects if obj.type.name == "GameObject"}
        for obj in objects:
            if obj.type.name != "MonoBehaviour":
                continue
            tree = obj.read_typetree()
            card = names.get(tree.get("m_GameObject", {}).get("m_PathID"))
            if card in card_ids and tree.get("m_PortraitTexturePath"):
                portraits[card] = portrait_name(tree["m_PortraitTexturePath"])
    return portraits


def scan_portraits(objects, bundle: str, wanted: set[str]) -> list[tuple[str, str, int, int, bytes]]:
    """(name, bundle, w, h, WebP) of the wanted textures among one bundle's objects."""
    found = []
    for obj in objects:
        if obj.type.name == "Texture2D" and obj.peek_name() in wanted:
            image = obj.read().image
            found.append((obj.peek_name(), bundle, image.width, image.height, art_webp(image)))
    return found


def export_bundle(path: str, unity: str, wanted: set[str]) -> list[tuple[str, str, int, int, bytes]]:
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


def client_art(client, card_ids: set[str], art_dir: Path, cache: Path, jobs: int, guard=no_guard) -> dict:
    """Card id -> ArtFile for the cards whose portrait the client has. Where each texture was found (or that it was
    found nowhere) is kept per client build, so a rebuild opens only bundles whose files are missing."""
    portraits = carddef_portraits(client, card_ids, guard)
    by_name: dict[str, list[str]] = defaultdict(list)
    for card in sorted(portraits):
        by_name[portraits[card]].append(card)
    known_path = cache / f"portraits-{client.build}.json"
    known: dict[str, list | None] = json.loads(known_path.read_text(encoding="utf-8")) if known_path.is_file() else {}
    todo = {name for name, cards in by_name.items()
            if known.get(name, []) is not None and not (art_dir / f"{cards[0]}.webp").is_file()}
    bundles = client.bundles(PORTRAIT_BUNDLES)
    if todo and all(name in known for name in todo):
        bundles = [b for b in bundles if b.name in {known[name][0] for name in todo}]
    if todo:
        art_dir.mkdir(parents=True, exist_ok=True)
        written: set[str] = set()
        for found in scanned(client, bundles, todo, jobs, guard):
            for name, bundle, width, height, data in found:
                if name not in written:  # the first bundle in name order wins, as the index does
                    write_if_changed(art_dir / f"{by_name[name][0]}.webp", data)
                    known[name] = [bundle, width, height]
                    written.add(name)
        for name in todo - written:
            known.setdefault(name, None)
        cache.mkdir(parents=True, exist_ok=True)
        write_if_changed(known_path, json.dumps(known, sort_keys=True, indent=0).encode("utf-8"))
    result = {}
    for name, cards in by_name.items():
        if known.get(name) and (art_dir / f"{cards[0]}.webp").is_file():
            bundle, width, height = known[name]
            for card in cards:
                result[card] = ArtFile(cards[0], f"{bundle}:{name}", width, height)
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
    """Card id -> ArtFile from HearthstoneJSON; identical originals share one file."""
    originals = {card: path for card, path in fetch_art(card_ids, cache, jobs, fetch).items() if path is not None}
    first_by_digest: dict[str, str] = {}
    for card in sorted(originals):
        first_by_digest.setdefault(hashlib.sha256(originals[card].read_bytes()).hexdigest(), card)
    art_dir.mkdir(parents=True, exist_ok=True)

    def convert(card: str) -> tuple[str, int, int]:
        with Image.open(originals[card]) as image:
            rgb = image.convert("RGB")
        target = art_dir / f"{card}.webp"
        if not target.is_file() or target.stat().st_mtime < originals[card].stat().st_mtime:
            write_if_changed(target, art_webp(rgb))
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
