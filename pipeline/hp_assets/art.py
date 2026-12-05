"""Card art for the pack, one lossless WebP per card at the source's own size.

The client's portrait first: the card's CardDef (`carddef_*` bundles, GameObject named by card id) names the texture in
`m_PortraitTexturePath`, the texture lives in `cardtexture_*` bundles. HearthstoneJSON `art/512x` only for cards the
client has no portrait for.
"""

from __future__ import annotations

import io
import json
import re
import time
import warnings
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from hp_assets.cards import fetch_bytes
from hp_assets.manifest import write_if_changed

ART_URL = "https://art.hearthstonejson.com/v1/512x/{card_id}.jpg"
HSJSON_SOURCE = "hsjson:art/512x/{cardId}"
PORTRAIT_BUNDLES = "cardtexture_*-texture-*.unity3d"
CARDDEF_BUNDLES = "carddef_*.unity3d"
MISSING_DAYS = 7
CARD_ID = re.compile(r"^[A-Za-z0-9_]{1,64}$")
WEBP_METHOD = 2  # lossless either way; 6 is 20x slower for 15 % less (512x512 portraits, measured 05.12)


def art_webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", lossless=True, quality=100, method=WEBP_METHOD, exact=True)
    return buffer.getvalue()


def portrait_name(asset_path: str) -> str:
    """`HS26-058_M.tif:02537bd0...` -> `HS26-058_M` (the texture's object name)."""
    return asset_path.split(":", 1)[0].rsplit(".", 1)[0]


def carddef_portraits(client, card_ids: set[str]) -> dict[str, str]:
    """Card id -> portrait texture name, for the cards in `card_ids` whose CardDef names one."""
    portraits = {}
    for bundle in client.bundles(CARDDEF_BUNDLES):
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


def export_bundle(path: str, unity: str, wanted: dict[str, list[str]], art_dir: str) -> list[tuple[str, str, int, int]]:
    """Process worker: writes art/<card>.webp for every wanted texture in one bundle; (name, bundle, w, h) found."""
    import UnityPy

    warnings.filterwarnings("ignore")
    UnityPy.config.FALLBACK_UNITY_VERSION = unity
    found = []
    for obj in UnityPy.load(path).objects:
        if obj.type.name != "Texture2D" or obj.peek_name() not in wanted:
            continue
        name = obj.peek_name()
        image = obj.read().image
        data = art_webp(image)
        for card in wanted[name]:
            write_if_changed(Path(art_dir) / f"{card}.webp", data)
        found.append((name, Path(path).name, image.width, image.height))
    return found


def client_art(client, card_ids: set[str], art_dir: Path, cache: Path, jobs: int) -> dict[str, tuple[str, int, int]]:
    """Card id -> (source, w, h) for the portraits taken from the client. Known locations are cached per build, so a
    rebuild opens only the bundles whose cards have no file yet."""
    portraits = carddef_portraits(client, card_ids)
    by_name: dict[str, list[str]] = defaultdict(list)
    for card, name in portraits.items():
        by_name[name].append(card)
    known_path = cache / f"portraits-{client.build}.json"
    known: dict[str, list] = json.loads(known_path.read_text(encoding="utf-8")) if known_path.is_file() else {}
    todo = {name: cards for name, cards in by_name.items()
            if name not in known or not all((art_dir / f"{c}.webp").is_file() for c in cards)}
    bundles = client.bundles(PORTRAIT_BUNDLES)
    if todo and all(name in known for name in todo):
        bundles = [b for b in bundles if b.name in {known[name][0] for name in todo}]
    if todo:
        art_dir.mkdir(parents=True, exist_ok=True)
        with ProcessPoolExecutor(jobs) as pool:
            for found in pool.map(export_bundle, map(str, bundles), [client.unity] * len(bundles),
                                  [todo] * len(bundles), [str(art_dir)] * len(bundles)):
                for name, bundle, width, height in found:
                    known[name] = [bundle, width, height]
        cache.mkdir(parents=True, exist_ok=True)
        write_if_changed(known_path, json.dumps(known, sort_keys=True, indent=0).encode("utf-8"))
    result = {}
    for card, name in portraits.items():
        if name in known and (art_dir / f"{card}.webp").is_file():
            bundle, width, height = known[name]
            result[card] = (f"{bundle}:{name}", width, height)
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


def hsjson_art(card_ids: list[str], art_dir: Path, cache: Path, jobs: int, fetch) -> dict[str, tuple[str, int, int]]:
    originals = {card: path for card, path in fetch_art(card_ids, cache, jobs, fetch).items() if path is not None}
    art_dir.mkdir(parents=True, exist_ok=True)

    def convert(card: str) -> tuple[str, tuple[str, int, int]]:
        with Image.open(originals[card]) as image:
            rgb = image.convert("RGB")
        target = art_dir / f"{card}.webp"
        if not target.is_file() or target.stat().st_mtime < originals[card].stat().st_mtime:
            write_if_changed(target, art_webp(rgb))
        return card, (HSJSON_SOURCE.replace("{cardId}", card), rgb.width, rgb.height)

    with ThreadPoolExecutor(jobs) as pool:
        return dict(pool.map(convert, sorted(originals)))


def art_section(card_ids: list[str], sources: dict[str, tuple[str, int, int]]) -> tuple[dict, dict[str, str]]:
    """The manifest's `art` block and the per-card sources file (`art-sources.json`)."""
    sizes = Counter((w, h) for _, w, h in sources.values())
    common = sizes.most_common(1)[0][0] if sizes else (512, 512)
    section = {
        "pattern": "art/{cardId}.webp",
        "size": common[0] if common[0] == common[1] else list(common),
        "count": len(sources),
        "missing": sorted(set(card_ids) - set(sources)),
        "sources": "art-sources.json",
        "fallback": sorted(card for card, (source, _, _) in sources.items() if source.startswith("hsjson:")),
    }
    other = {card: [w, h] for card, (_, w, h) in sorted(sources.items()) if (w, h) != common}
    if other:
        section["sizes"] = other
    return section, {card: source for card, (source, _, _) in sorted(sources.items())}
