"""Checks a built asset pack against its manifest.

    python -m hp_assets.verify D:\\Hearthpulse\\hs-assets\\<build>

Exit 0 when the pack matches the contract, 1 with one line per problem otherwise. Every file in the pack must be one
the manifest names (directly, through a material, or as art); a font file is never allowed (legal report L-B2).
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import re
import sys
from pathlib import Path

from PIL import Image

from hp_assets import files, manacost
from hp_assets import sounds as sound_source
from hp_assets import standard as standard_source
from hp_assets import words as standard_words
from hp_assets.cards import NO_ARMOR
from hp_assets.manifest import (
    ART_SOURCE,
    CLIENT_SOURCE,
    PRECOMPRESSED,
    QUALITY_FLOOR,
    REQUIRED_KEYS,
    SCHEMA,
    sha256_hex,
    source_allowed,
    unpacks_to,
    webp_lossy,
)
from hp_assets.renders import CARD_ID, KINDS, LOCALES, PATTERN, RENDER_SIZE, SIZE_SLACK
from hp_assets.renders.golden import SOURCE as COMPOSED_SOURCE
from hp_assets.scene.verify import check_scene
from hp_assets.text.verify import check_text

CARD_FIELDS = ("dbfId", "name", "type", "techLevel", "attack", "health", "mechanics", "races", "golden", "normal")
ART_PATTERN = "art/{cardId}.webp"
FONT_FILES = (".ttf", ".otf", ".ttc", ".woff", ".woff2")
RENDER_SOURCE = re.compile(r"^hsjson:\{kind\}/(latest|[0-9]+)/\{locale\}/512x/\{cardId\}$")


# A pack for the site lies in `<build>-<first 8 of its manifest's sha256>`: two packs of one build differ by it.
SITE_FOLDER = re.compile(r"^(?P<build>.+)-(?P<sha>[0-9a-f]{8})$")


class Check:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.problems: list[str] = []
        self.listed: set[str] = set()

    def fail(self, problem: str) -> None:
        self.problems.append(problem)

    def file(self, label: str, entry: dict, source=None) -> None:
        """The file exists inside the pack, its sha256 matches, an image is `w` x `h`, the source has its form."""
        relative = entry.get("file", "")
        path = (self.root / relative).resolve()
        if source is not None and not source.match(entry.get("source", "")):
            self.fail(f"{label}: source {entry.get('source')!r} is not allowed")
        if not relative or not path.is_relative_to(self.root.resolve()) or not path.is_file():
            self.fail(f"{label}: file {relative!r} is missing")
            return
        self.listed.add(relative)
        if entry.get("sha256") != sha256_hex(path.read_bytes()):
            self.fail(f"{label}: sha256 of {relative} does not match")
        if "w" in entry or "h" in entry:
            with Image.open(path) as image:
                if image.size != (entry.get("w"), entry.get("h")):
                    self.fail(f"{label}: {relative} is {image.width}x{image.height}, manifest says "
                              f"{entry.get('w')}x{entry.get('h')}")


def check_armor(check: Check, cards: dict, fields: list | tuple = ()) -> str | None:
    """Every playable Battlegrounds hero (`battlegroundsHero`) and every skin of one carries its starting `armor`, a
    whole number from 0, and 0 only for `cards.NO_ARMOR` and their skins (P2h, review m1). A pack whose manifest
    lists `armor` in `cardFields` (built since P2i) marks playable heroes among its hero cards; a cards.json without
    the marker that carries neither field was built before P2h and is not checked. Returns the summary
    `<armoured>/<playable>`."""
    if "armor" not in fields and not any("armor" in card or "battlegroundsHero" in card for card in cards.values()):
        return None
    playable = {card_id for card_id, card in cards.items() if card.get("battlegroundsHero")}
    if not playable and (heroes := sum(1 for card in cards.values() if card.get("type") == "HERO")):
        check.fail(f"cards.json marks no playable Battlegrounds hero (battlegroundsHero) among {heroes} hero cards: "
                   "their armor cannot be checked")
    wanted = sorted(card_id for card_id, card in cards.items()
                    if card.get("type") == "HERO" and (card_id in playable or card.get("parent") in playable))
    if bad := [card_id for card_id in wanted
               if type(cards[card_id].get("armor")) is not int or cards[card_id]["armor"] < 0]:
        check.fail(f"cards.json: {len(bad)} playable Battlegrounds heroes or skins without armor: {bad[:5]}")
    if zero := [card_id for card_id in wanted if cards[card_id].get("armor") == 0
                and not NO_ARMOR & {card_id, cards[card_id].get("parent")}]:
        check.fail(f"cards.json: {len(zero)} playable Battlegrounds heroes or skins with armor 0 outside "
                   f"cards.NO_ARMOR: {zero[:5]}")
    armoured = sum(1 for card_id in playable if (cards[card_id].get("armor") or 0) > 0)
    return f"{armoured}/{len(playable)}"


def check_art(check: Check, art: dict, cards: dict) -> None:
    size = art.get("size")
    if art.get("pattern") != ART_PATTERN or not size:
        check.fail(f"art pattern/size are {art.get('pattern')!r}/{size!r}")
        return
    expected = tuple(size) if isinstance(size, list) else (size, size)
    art_dir = check.root / "art"
    files = sorted(art_dir.glob("*.webp")) if art_dir.is_dir() else []
    present = {f.stem for f in files}
    alias = art.get("alias", {})
    missing = set(art.get("missing", []))
    excluded = set(art.get("excludedTypes", []))
    if art.get("count") != len(files):
        check.fail(f"art.count is {art.get('count')}, art/ holds {len(files)} files")
    if bad := sorted(card for card, file in alias.items() if file not in present or card in present):
        check.fail(f"art.alias points at no file or shadows one: {bad[:5]}")
    covered = present | set(alias)
    if covered & missing:
        check.fail(f"art listed as missing but present: {sorted(covered & missing)[:5]}")
    if unknown := sorted((covered | missing) - set(cards)):
        check.fail(f"art for cards not in cards.json: {unknown[:5]}")
    wanted = {card for card, data in cards.items() if data.get("type") not in excluded}
    if without := sorted(wanted - covered - missing):
        check.fail(f"cards with neither art nor a missing entry: {without[:5]}")
    if shipped := sorted(card for card in covered if cards.get(card, {}).get("type") in excluded):
        check.fail(f"art for an excluded card type: {shipped[:5]}")
    if not set(art.get("fallback", [])) <= present:
        check.fail("art.fallback names cards without a file")
    sources_name = art.get("sources", "art-sources.json")
    sources_path = check.root / sources_name
    sources = json.loads(sources_path.read_text(encoding="utf-8")) if sources_path.is_file() else {}
    check.listed.add(sources_name)
    if set(sources) != present:
        check.fail(f"{sources_name} does not list exactly the files in art/")
    if bad := [card for card, source in sources.items() if not ART_SOURCE.match(source)]:
        check.fail(f"art sources not allowed: {bad[:5]}")
    sizes = art.get("sizes", {})
    encoding = art.get("encoding")  # a pack built before P2h names none: its art is lossless
    lossy = encoding is not None and not encoding.get("lossless")
    if lossy:
        check_quality(check, "art.encoding", encoding)
    for file in files:
        check.listed.add(f"art/{file.name}")
        with Image.open(file) as image:
            want = tuple(sizes.get(file.stem, expected))
            if image.size != want:
                check.fail(f"art/{file.name} is {image.width}x{image.height}, expected {want[0]}x{want[1]}")
        if encoding is not None and webp_lossy(file.read_bytes()) is not lossy:
            check.fail(f"art/{file.name} is not {'lossy' if lossy else 'lossless'} WebP as art.encoding says "
                       f"({encoding}): a file of the previous encoding was kept")


def check_quality(check: Check, label: str, encoding: dict) -> None:
    """A lossy encoding names a whole quality from `QUALITY_FLOOR` (QA P2h Q3)."""
    quality = encoding.get("quality")
    if not (type(quality) is int and quality >= QUALITY_FLOOR):
        check.fail(f"{label} quality {quality!r} is under the pack's floor {QUALITY_FLOOR}")


def check_renders(check: Check, renders: dict | None, cards: dict) -> dict:
    """`renders/<lang>/<cardId>.webp`: one file or one `missing` entry per card of the listed types, at its size."""
    if renders is None:  # a pack built before the renders: the player takes them from the site's CDN
        return {}
    source = RENDER_SOURCE.match(renders.get("source", ""))
    if "encoding" in renders:  # a pack built before P2c names none
        check_quality(check, "renders.encoding", renders["encoding"])
    if renders.get("pattern") != PATTERN or renders.get("locales") != LOCALES:
        check.fail(f"renders pattern/locales are {renders.get('pattern')!r}/{renders.get('locales')!r}")
    if not source or source.group(1) != renders.get("version"):
        check.fail(f"renders source {renders.get('source')!r} is not HearthstoneJSON's render of version "
                   f"{renders.get('version')!r}")
    kinds = renders.get("kinds", [])
    if not isinstance(kinds, list) or not kinds or not set(kinds) <= set(KINDS):
        check.fail(f"renders kinds are {kinds!r}, HearthstoneJSON's folders are {list(KINDS)}")
    size = renders.get("size")
    if not (isinstance(size, list) and len(size) == 2 and all(isinstance(n, int) for n in size)
            and all(abs(n - want) <= SIZE_SLACK for n, want in zip(size, RENDER_SIZE, strict=True))):
        check.fail(f"renders size is {size!r}, a render is {RENDER_SIZE[0]}x{RENDER_SIZE[1]}")
        return {}
    types = set(renders.get("types", []))
    wanted = {card for card, data in cards.items() if data.get("type") in types and CARD_ID.fullmatch(card)}
    counts, missing_counts, all_missing, presents = {}, {}, set(), {}
    for lang in LOCALES:
        folder = check.root / "renders" / lang
        files = sorted(folder.glob("*.webp")) if folder.is_dir() else []
        present = {f.stem for f in files}
        presents[lang] = present
        missing = set(renders.get("missing", {}).get(lang, []))
        counts[lang], missing_counts[lang] = len(files), len(missing)
        all_missing |= missing
        if renders.get("count", {}).get(lang) != len(files):
            check.fail(f"renders.count.{lang} is {renders.get('count', {}).get(lang)}, renders/{lang} holds "
                       f"{len(files)} files")
        if both := sorted(present & missing):
            check.fail(f"renders {lang} listed as missing but present: {both[:5]}")
        if other := sorted((present | missing) - wanted):
            check.fail(f"renders {lang} for cards not in cards.json or of another type: {other[:5]}")
        if without := sorted(wanted - present - missing):
            check.fail(f"cards with neither a render ({lang}) nor a missing entry: {without[:5]}")
        sizes = renders.get("sizes", {}).get(lang, {})
        for file in files:
            check.listed.add(f"renders/{lang}/{file.name}")
            with Image.open(file) as image:
                want = tuple(sizes.get(file.stem, size))
                if image.format != "WEBP" or image.size != want:
                    check.fail(f"renders/{lang}/{file.name} is {image.format} {image.width}x{image.height}, "
                               f"expected WEBP {want[0]}x{want[1]}")
    composed = renders.get("composed")
    if composed is not None:
        drawn = set(composed.get("cards", []))
        if composed.get("source") != COMPOSED_SOURCE:
            check.fail(f"renders.composed source {composed.get('source')!r} is not {COMPOSED_SOURCE!r}")
        if not drawn <= {card for card in wanted if cards[card].get("type") == "MINION" and cards[card].get("normal")}:
            check.fail(f"renders.composed names cards that are not golden minions: {sorted(drawn)[:5]}")
        for lang, present in presents.items():
            if absent := sorted(drawn - present):
                check.fail(f"renders.composed cards without a {lang} file: {absent[:5]}")
    placeholders = renders.get("cdnPlaceholder", [])
    if (not isinstance(placeholders, list) or not all(isinstance(card, str) for card in placeholders)
            or not set(placeholders) <= all_missing):
        check.fail("renders.cdnPlaceholder names a card that is not missing a render")
    api = renders.get("api")
    if api is not None:
        api_cards = api.get("cards") if isinstance(api, dict) else None
        named = isinstance(api_cards, list) and all(isinstance(c, str) and CARD_ID.fullmatch(c) for c in api_cards)
        if not named or not set(api_cards) <= all_missing:
            check.fail("renders.api names a card that is not missing a render")
        if not isinstance(api, dict) or api.get("base") != manacost.RENDER_BASE:
            check.fail(f"renders.api base is not {manacost.RENDER_BASE}")
    return {"renders": ", ".join(f"{lang} {n}" for lang, n in counts.items()),
            "rendersComposed": len((composed or {}).get("cards", [])),
            "rendersMissing": ", ".join(f"{lang} {n}" for lang, n in missing_counts.items()),
            "cdnPlaceholder": len(placeholders) if isinstance(placeholders, list) else 0}


def check_models(check: Check, models: dict) -> None:
    seen: set[str] = set()

    def once(label: str, entry: dict) -> bool:
        if entry.get("file") in seen:
            return False
        seen.add(entry.get("file"))
        check.file(label, entry, CLIENT_SOURCE)
        return True

    for key, model in models.items():
        if not model.get("nodes"):
            check.fail(f"models.{key} has no nodes")
        for node in model.get("nodes", []):
            label = f"models.{key} {node.get('path')}"
            if len(node.get("matrix", [])) != 16:
                check.fail(f"{label}: matrix is not 4x4")
            once(label, node.get("mesh", {}))
            for material in node.get("materials", []):
                if "missing" in material or not once(label, material):
                    continue
                path = check.root / material.get("file", "")
                if not path.is_file():
                    continue
                for slot, texture in json.loads(path.read_text(encoding="utf-8")).get("textures", {}).items():
                    if "file" in texture:
                        once(f"{material['file']} {slot}", texture)


def check_precompressed(check: Check, precompressed: dict | None) -> None:
    """Each listed file `PRECOMPRESSED` names that has a `.br` or `.gz` beside it unpacks from it to its very bytes;
    a file the manifest's own `precompressed` names (P2h: every JSON; P2i: and the scene's meshes) has both. A copy
    checked here is listed; a copy without its file stays unlisted."""
    declared = (precompressed or {}).get("files", [])
    declared = [declared] if isinstance(declared, str) else declared
    patterns = [*PRECOMPRESSED["files"], *declared]
    for relative in sorted(name for name in check.listed if any(fnmatch.fnmatchcase(name, p) for p in patterns)):
        path = check.root / relative
        if not path.is_file():
            continue
        data = path.read_bytes()
        for suffix in PRECOMPRESSED["suffixes"]:
            copy = path.with_name(path.name + suffix)
            if not copy.is_file():
                if any(fnmatch.fnmatchcase(relative, p) for p in declared):
                    check.fail(f"{relative}{suffix} is missing (manifest.precompressed)")
                continue
            check.listed.add(relative + suffix)
            if not unpacks_to(copy.read_bytes(), suffix, data):
                check.fail(f"{relative}{suffix} does not unpack to {relative}: compressed before its last change")


def check_unlisted(check: Check) -> None:
    for path in sorted(check.root.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(check.root).as_posix()
        if path.suffix.lower() in FONT_FILES:
            check.fail(f"font file in the pack: {relative}")
        elif relative not in check.listed:
            check.fail(f"unlisted file in the pack: {relative}")


def verify(root: Path, build: str | None = None, current: bool = True) -> tuple[list[str], dict]:
    """Problems and a summary. `build` defaults to the folder's (`<build>` or `SITE_FOLDER`); `current` checks that
    ../current.json names the folder."""
    check = Check(root)
    folder = build or root.name
    site = None if build else SITE_FOLDER.match(folder)
    build = site["build"] if site else folder
    path = root / "manifest.json"
    if not path.is_file():
        return [f"{path} is missing"], {}
    check.listed.add("manifest.json")
    # The host's download index (hp_assets.files), written last of a build.
    check.listed.add("files.json")
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if site and site["sha"] != (sha := sha256_hex(path.read_bytes())[:8]):
        check.fail(f"folder {folder} is not named by its manifest.json, whose sha256 starts with {sha}")
    if manifest.get("schema") != SCHEMA:
        check.fail(f"schema is {manifest.get('schema')!r}, expected {SCHEMA}")
    client = manifest.get("client", {})
    for field in ("product", "build", "unity"):
        if not client.get(field):
            check.fail(f"client.{field} is empty")
    if client.get("build") != build:
        check.fail(f"client.build {client.get('build')!r} is not {build!r}")

    images = manifest.get("images", {})
    for key in REQUIRED_KEYS:
        if key not in images:
            check.fail(f"required key {key} is missing")
    for key, entry in images.items():
        if not source_allowed(key, entry.get("source", "")):
            check.fail(f"{key}: source {entry.get('source')!r} is not allowed")
        check.file(key, entry)

    cards_name = manifest.get("cards", "cards.json")
    cards_path = root / cards_name
    cards = json.loads(cards_path.read_text(encoding="utf-8")) if cards_path.is_file() else {}
    check.listed.add(cards_name)
    if not cards:
        check.fail(f"{cards_name} is missing or empty")
    for card_id, card in cards.items():
        absent = [field for field in CARD_FIELDS if field not in card]
        if absent or set(card.get("name", {})) != {"ru", "en"}:
            check.fail(f"cards.json {card_id}: fields {absent or ['name.ru/en']} are missing")
    hero_armor = check_armor(check, cards, manifest.get("cardFields", []))

    standard_section = manifest.get("standard")
    # the art covers both modes' cards (P2l): a standard card's art is checked as a Battlegrounds card's is
    check_art(check, manifest.get("art", {}), {**standard_source.card_types(root, standard_section), **cards})
    standard = standard_source.check(check, standard_section, manifest.get("art", {}))
    standard_words.check(check, (standard_section or {}).get("words"))
    renders = check_renders(check, manifest.get("renders"), cards)
    text = check_text(check, manifest.get("text"), cards, manifest.get("scene"), current)
    check_models(check, manifest.get("models", {}))
    scene = check_scene(check, manifest.get("scene"), build)
    sounds = sound_source.check(check, manifest.get("sounds"))
    for name, font in manifest.get("fonts", {}).items():
        check.file(f"fonts.{name}", font, CLIENT_SOURCE)
        if "page" in font:
            check.file(f"fonts.{name}.page", font["page"])
        if outline := font.get("outline"):  # packs from 2026-12-22 on
            check.file(f"fonts.{name}.outline", outline)
            check.file(f"fonts.{name}.outline.page", outline["page"])
    check_precompressed(check, manifest.get("precompressed"))
    check_unlisted(check)
    if why := files.stale(root):
        check.fail(f"{files.INDEX} is stale: {why}; run python -m hp_assets.files {root}")

    if current:
        pointer = root.parent / "current.json"
        if not pointer.is_file() or json.loads(pointer.read_text(encoding="utf-8")).get("build") != folder:
            check.fail(f"{pointer} does not point at {folder}")
    art = manifest.get("art", {})
    summary = {"images": len(images), "models": len(manifest.get("models", {})), "artFiles": art.get("count"),
               "artCards": art.get("cards"), "artFallback": len(art.get("fallback", [])),
               "artMissing": len(art.get("missing", [])), **renders, **text, "cards": len(cards),
               **({"heroArmor": hero_armor} if hero_armor else {}), **standard,
               "fonts": len(manifest.get("fonts", {})), **scene, **sounds}
    return check.problems, summary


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
