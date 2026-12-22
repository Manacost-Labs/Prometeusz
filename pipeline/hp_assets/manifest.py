"""The asset pack contract: `manifest.json`, its keys and sources, and writes that leave unchanged files alone."""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import re
import zlib
from dataclasses import dataclass
from pathlib import Path

import brotli
from PIL import Image

SCHEMA = 1
REQUIRED_KEYS = (
    "board.tavern",
    "minion.frame",
    "minion.frame.golden",
    "minion.mask",
    "minion.attack",
    "minion.health",
    "minion.taunt",
    "minion.shield",
    "hero.frame",
    "fx.damage",
)
OPTIONAL_KEYS = (
    "board.combat",
    "minion.taunt.golden",
    "minion.reborn",
    "minion.poison",
    "minion.venom",
    "minion.windfury",
    "minion.stealth",
    "minion.frozen",
    "minion.deathrattle",
    "minion.tier",
    "hero.health",
    "hero.armor",
    "hero.power.frame",
    "trinket.frame",
    "bob.portrait",
    "tavern.star",
    "button.refresh",
    "button.freeze",
    "button.upgrade",
    "gold.coin",
    "choice.glow",
)
# The card's decision allows the wiki images (Hearthpulse BgKeywords) only for these when the client has nothing usable.
WIKI_KEYS = frozenset(
    {"minion.frame", "minion.frame.golden", "minion.attack", "minion.health", "minion.taunt", "minion.taunt.golden",
     "minion.shield"}
)
# an object's name may hold a colon (37.2: the mesh `ribbon:pPlane2` of a standard board, P2l)
CLIENT_OBJECT = r"[\w.-]+\.(?:unity3d|assets):.+"
CLIENT_SOURCE = re.compile(rf"^{CLIENT_OBJECT}$")
IMAGE_SOURCE = re.compile(rf"^(?:{CLIENT_OBJECT}|mesh:[\w.-]+\.unity3d:[^+]+\+.+|derived:[\w.]+|wiki:[\w.-]+)$")
ART_SOURCE = re.compile(rf"^(?:{CLIENT_OBJECT}|hsjson:art/512x/[A-Za-z0-9_]+)$")
# The lowest WebP quality a lossy file of the pack may say it has: the owner's condition is compression nobody sees,
# and the pairs of P2h showed q85 portraits and renders and q90 scene pictures unseen (QA P2h Q3).
QUALITY_FLOOR = 85
# Every JSON and scene mesh also as Brotli 11 and gzip 9 beside it, for a host's `brotli_static`/`gzip_static` (R6
# finding 5: JSON at the start 5.5 -> 0.33 MB; meshes 989 -> 356 KB, handover P2h). `files` are fnmatch patterns of a
# path in the pack. The build writes copies for a pattern without `/` in every folder (`rglob`) and for one with `/`
# in that folder only (`glob`); verify's `fnmatchcase` lets `*` cross folders, so a file the build skips (a mesh in a
# subfolder of scene/mesh) fails verify loudly (review P2i n6).
PRECOMPRESSED = {"files": ["*.json", "scene/mesh/*.bin", "scene/meshes.*.bin"], "suffixes": [".br", ".gz"]}


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write_if_changed(path: Path, data: bytes) -> bool:
    """Writes through a temporary file only when the bytes differ, so a rebuild keeps files and their times."""
    if path.is_file() and path.read_bytes() == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".part")
    temporary.write_bytes(data)
    temporary.replace(path)
    return True


def lossless_webp(image: Image.Image) -> bytes:
    """As in the game: no resampling, alpha kept, colour under transparent pixels kept (`exact`)."""
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return buffer.getvalue()


def lossy_webp(image: Image.Image, quality: int, method: int = 6) -> bytes:
    """Lossy colour, alpha without loss (`alpha_quality` 100); libwebp leaves the alpha plane out of an opaque
    picture. The colour under transparent pixels is kept (`exact`): shaders and the golden cards read it where alpha
    is a mask, not transparency (the anomaly frame, the stat gems: 26 textures of 37.2, P2h). The same pixels give
    the same bytes."""
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=quality, alpha_quality=100, method=method, exact=True)
    return buffer.getvalue()


def webp_lossy(data: bytes) -> bool | None:
    """Whether a WebP file is lossy (a `VP8 ` chunk) or lossless (`VP8L`); None when it is not a WebP."""
    if len(data) < 16 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    offset = 12
    while offset + 8 <= len(data):
        chunk, size = data[offset:offset + 4], int.from_bytes(data[offset + 4:offset + 8], "little")
        if chunk == b"VP8 ":
            return True
        if chunk == b"VP8L":
            return False
        offset += 8 + size + (size & 1)
    return None


def source_allowed(key: str, source: str) -> bool:
    if not IMAGE_SOURCE.match(source):
        return False
    return not source.startswith("wiki:") or key in WIKI_KEYS


@dataclass(frozen=True)
class PackImage:
    key: str
    image: Image.Image
    source: str
    source_sha256: str = ""  # of the file a `wiki:` image was read from: which version of it the pack holds


def image_entries(root: Path, images: list[PackImage]) -> dict[str, dict]:
    entries = {}
    for item in sorted(images, key=lambda i: i.key):
        if not source_allowed(item.key, item.source):
            raise ValueError(f"{item.key}: source {item.source!r} is not allowed")
        data = lossless_webp(item.image)
        file = f"ui/{item.key}.webp"
        write_if_changed(root / file, data)
        entries[item.key] = {
            "file": file,
            "w": item.image.width,
            "h": item.image.height,
            "sha256": sha256_hex(data),
            "source": item.source,
        }
        if item.source_sha256:
            entries[item.key]["sourceSha256"] = item.source_sha256
    return entries


def manifest_bytes(manifest: dict) -> bytes:
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_manifest(root: Path, manifest: dict) -> dict:
    """Keeps the previous `created` when nothing else changed, so a rebuild rewrites nothing. The manifest is the
    last file a step writes: the compressed copies of every JSON and mesh of the pack follow it (`precompress`), and a
    pack that has the host's download index (`files.json`, hp_assets.files) gets it written again: a step that adds or
    changes some files (the finishers, the sounds) must not leave a host the old list."""
    from hp_assets import files  # it builds on this module

    manifest = {**manifest, "precompressed": PRECOMPRESSED}
    path = root / "manifest.json"
    if path.is_file():
        previous = json.loads(path.read_text(encoding="utf-8"))
        if {**previous, "created": None} == {**manifest, "created": None}:
            manifest = {**manifest, "created": previous["created"]}
    write_if_changed(path, manifest_bytes(manifest))
    precompress(root)
    if (root / files.INDEX).is_file():
        files.write_index(root, manifest.get("client", {}).get("build"))
    return manifest


def compressed(data: bytes, suffix: str, text: bool = True) -> bytes:
    """The bytes of `<file><suffix>`; the same input gives the same bytes (gzip without a time or a name). `text`
    tunes Brotli for JSON, else for binary data (a mesh)."""
    if suffix == ".br":
        return brotli.compress(data, quality=11, mode=brotli.MODE_TEXT if text else brotli.MODE_GENERIC)
    if suffix == ".gz":
        return gzip.compress(data, compresslevel=9, mtime=0)
    raise ValueError(f"no compression for {suffix}")


def unpacks_to(data: bytes, suffix: str, original: bytes) -> bool:
    """Whether a compressed copy unpacks to exactly `original` (a broken copy does not)."""
    try:
        return (brotli.decompress(data) if suffix == ".br" else gzip.decompress(data)) == original
    except (brotli.error, OSError, EOFError, zlib.error):
        return False


def precompressed_files(root: Path, patterns: str | list[str]) -> list[Path]:
    """The files of the pack the `precompressed` patterns name (a manifest before P2i names one string)."""
    patterns = [patterns] if isinstance(patterns, str) else patterns
    return sorted({path for pattern in patterns
                   for path in (root.glob(pattern) if "/" in pattern else root.rglob(pattern)) if path.is_file()})


def precompress(root: Path) -> int:
    """Writes `<file>.br` and `<file>.gz` next to every file of the pack `PRECOMPRESSED` names (a copy that already
    unpacks to the file stays as it is: Brotli 11 takes seconds, unpacking milliseconds) and removes those whose file
    is gone; returns the number of files."""
    files = precompressed_files(root, PRECOMPRESSED["files"])
    for path in files:
        data = path.read_bytes()
        for suffix in PRECOMPRESSED["suffixes"]:
            copy = path.with_name(path.name + suffix)
            if not (copy.is_file() and unpacks_to(copy.read_bytes(), suffix, data)):
                write_if_changed(copy, compressed(data, suffix, path.suffix == ".json"))
    for suffix in PRECOMPRESSED["suffixes"]:
        for copy in precompressed_files(root, [pattern + suffix for pattern in PRECOMPRESSED["files"]]):
            if not copy.with_name(copy.name.removesuffix(suffix)).is_file():
                copy.unlink()
    return len(files)


def write_current(out: Path, build: str) -> None:
    write_if_changed(out / "current.json", (json.dumps({"build": build}) + "\n").encode("utf-8"))


def remove_unlisted(folder: Path, keep: set[str]) -> list[str]:
    """Deletes files of an earlier build run that the new manifest no longer lists (renamed keys, dropped cards);
    the compressed copies of a kept file stay (`precompress` renews them)."""
    keep = keep | {name + suffix for name in keep for suffix in PRECOMPRESSED["suffixes"]}
    removed = []
    if folder.is_dir():
        for path in folder.iterdir():
            if path.is_file() and path.name not in keep:
                path.unlink()
                removed.append(path.name)
    return removed
