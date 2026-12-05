"""Checks a built asset pack against its manifest.

    python -m hp_assets.verify D:\\HeartLens-main\\hs-assets\\<build>

Exit 0 when the pack matches the contract, 1 with one line per problem otherwise.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

from hp_assets.manifest import REQUIRED_KEYS, SCHEMA, sha256_hex, source_allowed

CARD_FIELDS = ("dbfId", "name", "type", "techLevel", "attack", "health", "mechanics", "races", "golden", "normal")
ART_PATTERN = "art/{cardId}.webp"


def check_file(root: Path, label: str, entry: dict, problems: list[str]) -> None:
    """The file exists inside the pack, its sha256 matches and, for an image, its size is `w` x `h`."""
    relative = entry.get("file", "")
    path = (root / relative).resolve()
    if not relative or not path.is_relative_to(root.resolve()) or not path.is_file():
        problems.append(f"{label}: file {relative!r} is missing")
        return
    data = path.read_bytes()
    if entry.get("sha256") != sha256_hex(data):
        problems.append(f"{label}: sha256 of {relative} does not match")
    if "w" in entry or "h" in entry:
        with Image.open(path) as image:
            if image.size != (entry.get("w"), entry.get("h")):
                problems.append(f"{label}: {relative} is {image.width}x{image.height}, manifest says {entry.get('w')}x"
                                f"{entry.get('h')}")


def check_art(root: Path, art: dict, cards: dict) -> list[str]:
    problems = []
    size = art.get("size")
    if art.get("pattern") != ART_PATTERN or not size:
        return [f"art pattern/size are {art.get('pattern')!r}/{size!r}"]
    expected = tuple(size) if isinstance(size, list) else (size, size)
    art_dir = root / "art"
    files = sorted(art_dir.glob("*.webp")) if art_dir.is_dir() else []
    present = {f.stem for f in files}
    missing = set(art.get("missing", []))
    if art.get("count") != len(files):
        problems.append(f"art.count is {art.get('count')}, art/ holds {len(files)} files")
    if present & missing:
        problems.append(f"art listed as missing but present: {sorted(present & missing)[:5]}")
    if unknown := sorted((present | missing) - set(cards)):
        problems.append(f"art for cards not in cards.json: {unknown[:5]}")
    if cards and (without := sorted(set(cards) - present - missing)):
        problems.append(f"cards with neither art nor a missing entry: {without[:5]}")
    if not set(art.get("fallback", [])) <= present:
        problems.append("art.fallback names cards without a file")
    sources_path = root / art.get("sources", "art-sources.json")
    sources = json.loads(sources_path.read_text(encoding="utf-8")) if sources_path.is_file() else {}
    if set(sources) != present:
        problems.append(f"{sources_path.name} does not list exactly the cards in art/")
    if bad := [card for card, source in sources.items() if not source_allowed("art", source)]:
        problems.append(f"art sources not allowed: {bad[:5]}")
    sizes = art.get("sizes", {})
    for file in files:
        with Image.open(file) as image:
            want = tuple(sizes.get(file.stem, expected))
            if image.size != want:
                problems.append(f"art/{file.name} is {image.width}x{image.height}, expected {want[0]}x{want[1]}")
    return problems


def check_models(root: Path, models: dict) -> list[str]:
    problems: list[str] = []
    checked: set[str] = set()

    def once(label: str, entry: dict) -> None:
        if entry.get("file") not in checked:
            checked.add(entry.get("file"))
            check_file(root, label, entry, problems)

    for key, model in models.items():
        if not model.get("nodes"):
            problems.append(f"models.{key} has no nodes")
        for node in model.get("nodes", []):
            label = f"models.{key} {node.get('path')}"
            if len(node.get("matrix", [])) != 16:
                problems.append(f"{label}: matrix is not 4x4")
            once(label, node.get("mesh", {}))
            for material in node.get("materials", []):
                if "missing" in material:
                    continue
                once(label, material)
                path = root / material.get("file", "")
                if path.is_file():
                    for slot, texture in json.loads(path.read_text(encoding="utf-8")).get("textures", {}).items():
                        if "file" in texture:
                            once(f"{material['file']} {slot}", texture)
    return problems


def verify(root: Path) -> tuple[list[str], dict]:
    problems: list[str] = []
    path = root / "manifest.json"
    if not path.is_file():
        return [f"{path} is missing"], {}
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest.get("schema") != SCHEMA:
        problems.append(f"schema is {manifest.get('schema')!r}, expected {SCHEMA}")
    client = manifest.get("client", {})
    for field in ("product", "build", "unity"):
        if not client.get(field):
            problems.append(f"client.{field} is empty")
    if client.get("build") != root.name:
        problems.append(f"client.build {client.get('build')!r} is not the folder name {root.name!r}")

    images = manifest.get("images", {})
    problems += [f"required key {key} is missing" for key in REQUIRED_KEYS if key not in images]
    for key, entry in images.items():
        if not source_allowed(key, entry.get("source", "")):
            problems.append(f"{key}: source {entry.get('source')!r} is not allowed")
        check_file(root, key, entry, problems)

    cards_path = root / manifest.get("cards", "cards.json")
    cards = json.loads(cards_path.read_text(encoding="utf-8")) if cards_path.is_file() else {}
    if not cards:
        problems.append(f"{cards_path.name} is missing or empty")
    for card_id, card in cards.items():
        absent = [field for field in CARD_FIELDS if field not in card]
        if absent or set(card.get("name", {})) != {"ru", "en"}:
            problems.append(f"cards.json {card_id}: fields {absent or ['name.ru/en']} are missing")

    problems += check_art(root, manifest.get("art", {}), cards)
    problems += check_models(root, manifest.get("models", {}))

    for name, font in manifest.get("fonts", {}).items():
        check_file(root, f"fonts.{name}", font, problems)
        if "page" in font:
            check_file(root, f"fonts.{name}.page", font["page"], problems)

    current = root.parent / "current.json"
    if not current.is_file() or json.loads(current.read_text(encoding="utf-8")).get("build") != root.name:
        problems.append(f"{current} does not point at {root.name}")
    art = manifest.get("art", {})
    summary = {"images": len(images), "models": len(manifest.get("models", {})), "art": art.get("count"),
               "artFallback": len(art.get("fallback", [])), "artMissing": len(art.get("missing", [])),
               "cards": len(cards), "fonts": len(manifest.get("fonts", {}))}
    return problems, summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.verify", description=__doc__.splitlines()[0])
    parser.add_argument("pack", type=Path, help="hs-assets/<build> folder")
    args = parser.parse_args(argv)
    problems, summary = verify(args.pack)
    for problem in problems:
        print(f"FAIL {problem}")
    size = sum(f.stat().st_size for f in args.pack.rglob("*") if f.is_file()) if args.pack.is_dir() else 0
    print(", ".join(f"{k} {v}" for k, v in summary.items()) + f", {size / 2**20:.1f} MB")
    print("OK" if not problems else f"{len(problems)} problem(s)")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
