"""The standard game's hand cards' words (P2w): each card's name and text drawn with the client's fonts as the game
writes them on its hand card, one picture per card and language (`standard/words/<lang>/<cardId>.webp`).

    python -m hp_assets.words --out D:\\HeartLens-main\\hs-assets [--game D:\\Hearthstone] [--jobs 8]

The hand card actor of the card's type (`std.hand.<type>` of the pack's scene) gives the two `UberText`s: the name
(`NameBanner_mesh/NameUberText`, which the game renders to a texture on the banner's curved strip) and the text
(`Description_mesh/PowersUberText`). Each is laid out in its box the way the golden cards' are (`renders.golden`:
the name with `text.layout`/`text.draw`, the text with `<b>`/`<i>` by `rich_picture`), then put in its box at `UNIT`
texels a local unit. A picture is grey masks stacked, not colours (lossy WebP keeps grey at full resolution,
colour at half): the name's glyphs with their outline, the name's fill, then the text, then a minion's race plate
(`RacePlate_mesh/RaceUberText`, or `Multi_RacePlate_mesh/Multi_RaceUberText` for two races, a line each: the client's
`GLOBAL_RACE_*` strings) glyphs and fill; the scene colours them with
the styles' fill and outline (`layout` in the section: rectangles in texels). Only whole words are written, no font
or glyph atlas (L-B2). The full build (`python -m hp_assets.build`) runs this as one of its steps; this command adds
them to an existing pack the way `hp_assets.text.build` does (game closed, mutex, staging, verify, swap).
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import sys
import time
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path

from PIL import Image

from hp_assets.manifest import sha256_hex

DIR = "standard/words"
PATTERN = "standard/words/{lang}/{cardId}.webp"
UNIT = 220  # texels per local unit of the UberText (the hand card is ~2.4 units wide: ~530 px)
QUALITY = 88
VERSION = 2  # raise when the drawing changes: every picture is drawn again (2: the race plate's words)
STYLE_PX = 160  # pixels per em the words are drawn at before they are put in their box
LANGS = {"ru": "ruRU", "en": "enUS"}
ACTORS = {"MINION": "std.hand.minion", "SPELL": "std.hand.spell", "WEAPON": "std.hand.weapon",
          "LOCATION": "std.hand.location", "HERO": "std.hand.hero"}
NAME = "/Mesh/NameBanner_mesh/NameUberText"
TEXT = "/Mesh/Description_mesh/PowersUberText"
# The race plates' UberTexts (a minion's): one race on `RacePlate_mesh`, two or more on `Multi_RacePlate_mesh`, a line
# each (as the golden cards', `renders.golden`).
RACE = "/RacePlate_mesh/RaceUberText"
MULTI_RACE = "/Multi_RacePlate_mesh/Multi_RaceUberText"
RACE_STRINGS = {"BEAST": "GLOBAL_RACE_PET"}  # HearthstoneJSON race -> client string, else GLOBAL_RACE_<race>


class WordsError(Exception):
    pass


@dataclass
class Kind:
    """One card type's two UberTexts in one language."""

    name: object  # text.Style
    name_chain: object  # text.Chain
    text: object
    text_chain: object
    race: object = None  # the race plates' (a minion's): one race, two or more; None for the other types
    race_chain: object = None
    multi: object = None
    multi_chain: object = None
    underwear: float = 0.0  # the text's `m_UnderwearHeight` (a share of its box the race plate takes) when set

    def size(self, which: str) -> tuple[int, int]:
        box = getattr(self, which).box
        return max(1, round(box[0] * UNIT)), max(1, round(box[1] * UNIT))

    def strip(self) -> int:
        """The height of the race strip: a plate's words with their outline, then their fill (one plate a card)."""
        if self.race is None or self.multi is None:
            return 0
        return max(self.size("race")[1], self.size("multi")[1])

    def sheet(self) -> tuple[int, int]:
        (nw, nh), (tw, th) = self.size("name"), self.size("text")
        width = max(nw, tw, *(self.size(w)[0] for w in ("race", "multi") if self.strip()))
        return width, 2 * nh + th + 2 * self.strip()


def uber(scene: dict, key: str, suffix: str) -> dict:
    for behaviour in (scene.get("actors", {}).get(key) or {}).get("behaviours", []):
        if behaviour.get("class") == "UberText" and behaviour.get("path", "").endswith(suffix):
            return behaviour
    raise WordsError(f"no UberText {suffix} in actors.{key}")


def race_text(races: list[str]) -> str:
    """The plate's words: the client's race names, a line each (the multi-race plate holds two)."""
    return "\n".join(races)


def race_names(races: list[str], strings: dict[str, str]) -> list[str]:
    """The client's names (`GLOBAL_RACE_*` of `Strings/<locale>`) of HearthstoneJSON's races."""
    return [strings.get(RACE_STRINGS.get(race, f"GLOBAL_RACE_{race}"), race.title()) for race in races]


def race_tags(cards: dict[str, dict]) -> set[str]:
    return {RACE_STRINGS.get(race, f"GLOBAL_RACE_{race}") for data in cards.values() for race in data.get("races", [])}


def fresh(chain):
    """The chain with faces of their own (no FreeType object yet): what a worker process is sent."""
    from hp_assets.text import Chain, Face

    return Chain([Face(f.source, f.data, f.line_spacing, f.ascent) for f in chain.faces], chain.size, chain.line,
                 chain.outline)


def kinds(scene: dict, fonts: Callable, locale: str) -> dict[str, Kind]:
    from hp_assets.text import style_of

    result = {}
    for card_type, key in ACTORS.items():
        if key not in scene.get("actors", {}):
            continue
        name, text = uber(scene, key, NAME), uber(scene, key, TEXT)
        plates = {}
        if card_type == "MINION":
            for which, suffix in (("race", RACE), ("multi", MULTI_RACE)):
                plate = uber(scene, key, suffix)
                plates[which] = style_of(suffix.rsplit("/", 1)[1], plate["fields"], locale,
                                         ("actors", key, plate["path"]), STYLE_PX)
                plates[f"{which}_chain"] = fresh(fonts(plate["fields"]["m_Font"]["ref"], locale))
            if text["fields"].get("m_Underwear"):
                plates["underwear"] = float(text["fields"].get("m_UnderwearHeight") or 0.0)
        result[card_type] = Kind(
            style_of("NameUberText", name["fields"], locale, ("actors", key, name["path"]), STYLE_PX),
            fresh(fonts(name["fields"]["m_Font"]["ref"], locale)),
            style_of("PowersUberText", text["fields"], locale, ("actors", key, text["path"]), STYLE_PX),
            fresh(fonts(text["fields"]["m_Font"]["ref"], locale)), **plates)
    return result


def boxed(picture: Image.Image, unit: float, size: tuple[int, int]) -> Image.Image:
    """`picture` (`unit` local units a pixel) centred in a box of `size` texels; what overflows is cut."""
    box = Image.new("RGBA", size, (0, 0, 0, 0))
    scale = unit * UNIT
    scaled = picture.resize((max(1, round(picture.width * scale)), max(1, round(picture.height * scale))),
                            Image.Resampling.LANCZOS)
    x, y = (size[0] - scaled.width) // 2, (size[1] - scaled.height) // 2
    if x < 0 or y < 0:  # the outline's overhang: the middle of it
        scaled = scaled.crop((max(0, -x), max(0, -y), max(0, -x) + min(size[0], scaled.width),
                              max(0, -y) + min(size[1], scaled.height)))
        x, y = max(0, x), max(0, y)
    box.alpha_composite(scaled, (x, y))
    return box


def luminance(rgba) -> float:
    return 0.299 * rgba[0] + 0.587 * rgba[1] + 0.114 * rgba[2]


def masks(image: Image.Image, fill, outline) -> tuple[Image.Image, Image.Image]:
    """(fill coverage, glyph coverage) of a picture drawn in `fill` over `outline` (0..1 colours)."""
    alpha = image.getchannel("A")
    low, high = luminance(outline or fill) * 255, luminance(fill) * 255
    if outline is None or abs(high - low) < 8:
        return alpha, alpha
    import numpy as np

    rgb = np.asarray(image.convert("RGB"), dtype=np.float32)
    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    share = np.clip((lum - low) / (high - low), 0.0, 1.0)
    red = np.rint(np.asarray(alpha, dtype=np.float32) * share).astype(np.uint8)
    return Image.fromarray(red), alpha


def outlined(words: str, style, chain, size: tuple[int, int]) -> tuple[Image.Image, Image.Image]:
    """(fill, glyphs with their outline) of one-style words in a box of `size` texels."""
    from hp_assets.text import draw, layout

    missing: set[str] = set()
    block = layout(words, style, chain, missing)
    drawn = draw(block, style, chain, missing).image
    return masks(boxed(drawn, style.em * chain.size * block.scale / style.px, size), style.fill, style.outline)


def text_box(kind: Kind, races: list[str]) -> tuple[float, float]:
    """The text's box: a minion with a race keeps the bottom of it for the plate (the UberText's underwear; the
    game narrows the lines it reaches, here the box is cut by its height, as the golden cards')."""
    box = kind.text.box
    if races and kind.underwear:
        return box[0], box[1] * (1 - kind.underwear)
    return box[0], box[1]


def picture(kind: Kind, name: str, raw: str, locale: str, races: list[str] | None = None) -> Image.Image:
    """The card's words, grey masks stacked: the name's glyphs with their outline, the name's fill, the text, then (a
    minion's) the race plate's glyphs with their outline and its fill. `races`: the client's race names."""
    from hp_assets.renders.golden import card_text, rich_picture

    races = races or []
    width, height = kind.sheet()
    nw, nh = kind.size("name")
    tw, th = kind.size("text")
    sheet = Image.new("L", (width, height))
    if name:
        fill, shape = outlined(name, kind.name, kind.name_chain, (nw, nh))
        sheet.paste(shape, (0, 0))
        sheet.paste(fill, (0, nh))
    if raw:
        style, chain = kind.text, kind.text_chain
        text, manual = card_text(raw, locale)
        if text:
            box = text_box(kind, races)
            drawn, unit = rich_picture(text, manual, style, chain, box)
            # the cut box is the top of the text's: the block stays above the race plate
            sheet.paste(boxed(drawn, unit, (tw, max(1, round(box[1] * UNIT)))).getchannel("A"), (0, 2 * nh))
    if races and kind.strip():
        which = "multi" if len(races) > 1 else "race"
        style, chain = getattr(kind, which), getattr(kind, f"{which}_chain")
        fill, shape = outlined(race_text(races), style, chain, kind.size(which))
        top = 2 * nh + th
        sheet.paste(shape, (0, top))
        sheet.paste(fill, (0, top + kind.strip()))
    return sheet


def encode(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=QUALITY, method=6)
    return buffer.getvalue()


def font_digest(chain) -> list:
    return [[f.source, sha256_hex(f.data)[:16]] for f in chain.faces] + [chain.size, chain.line, chain.outline]


def kind_digest(kind: Kind) -> str:
    styles = [asdict(kind.name), asdict(kind.text), font_digest(kind.name_chain), font_digest(kind.text_chain)]
    if kind.strip():
        styles += [asdict(kind.race), asdict(kind.multi), font_digest(kind.race_chain), font_digest(kind.multi_chain),
                   kind.underwear]
    return sha256_hex(json.dumps([VERSION, UNIT, QUALITY, STYLE_PX, styles], sort_keys=True,
                                 default=str).encode("utf-8"))[:16]


def stamp(kind_sha: str, name: str, raw: str, races: list[str] | None = None) -> str:
    inputs = [kind_sha, name, raw] + ([races] if races else [])
    return sha256_hex(json.dumps(inputs, ensure_ascii=False).encode("utf-8"))[:16]


def colour(value) -> list[float] | None:
    return [round(float(c), 4) for c in value] if value is not None else None


def section_layout(kind: Kind) -> dict:
    (nw, nh), (tw, th) = kind.size("name"), kind.size("text")
    result = {
        "name": {"shape": [0, 0, nw, nh], "fill": [0, nh, nw, nh], "box": [round(v, 4) for v in kind.name.box],
                 "colour": colour(kind.name.fill), "outline": colour(kind.name.outline or kind.name.fill)},
        "text": {"shape": [0, 2 * nh, tw, th], "box": [round(v, 4) for v in kind.text.box],
                 "colour": colour(kind.text.fill)},
        "size": list(kind.sheet()),
    }
    if kind.strip():
        top = 2 * nh + th
        for key, which in (("race", "race"), ("multiRace", "multi")):
            style = getattr(kind, which)
            w, h = kind.size(which)
            result[key] = {"shape": [0, top, w, h], "fill": [0, top + kind.strip(), w, h],
                           "box": [round(v, 4) for v in style.box], "colour": colour(style.fill),
                           "outline": colour(style.outline or style.fill)}
        # the text's box a minion with a race draws in (from the top of the text's): the scene places it there
        result["text"]["raced"] = round(1 - kind.underwear, 4)
    return result


_KINDS: dict[str, dict[str, Kind]] = {}


def _init(all_kinds: dict[str, dict[str, Kind]]) -> None:
    _KINDS.clear()
    _KINDS.update(all_kinds)


def _draw(task: tuple) -> tuple[str, str, int]:
    lang, card, card_type, name, raw, races, path = task
    data = encode(picture(_KINDS[lang][card_type], name, raw, LANGS[lang], races))
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix(".tmp")
    temp.write_bytes(data)
    os.replace(temp, target)
    return lang, card, len(data)


def write(root: Path, fonts: Callable, cache: Path, jobs: int = 4, guard=lambda force=False: None,
          log=print, strings: Callable | None = None) -> dict | None:
    """Writes `standard/words/` for the pack in `root` (its scene and `standard/` written) and returns the section
    (`standard.words`); None for a scene without the hand card actors (no pictures, the old ones go). A card whose
    picture is drawn from the same inputs as before (`<cache>/words/<lang>.json`) is not drawn again; files of cards
    no longer listed go. `strings(locale, tags)`: the client's strings (the race names); without them a minion's
    race plate has no words."""
    scene_file = root / "scene" / "scene.json"
    cards_file = root / "standard" / "cards.json"
    if not scene_file.is_file() or not cards_file.is_file():
        raise WordsError("the words need the pack's scene and standard/cards.json")
    scene = json.loads(scene_file.read_text(encoding="utf-8"))
    cards = json.loads(cards_file.read_text(encoding="utf-8"))
    if not any(key in scene.get("actors", {}) for key in ACTORS.values()):
        shutil.rmtree(root / DIR, ignore_errors=True)
        return None
    all_kinds = {lang: kinds(scene, fonts, locale) for lang, locale in LANGS.items()}
    section = {"pattern": PATTERN, "unit": UNIT, "version": VERSION, "layout": {}, "count": {}}
    tasks: list[tuple] = []
    stamps_new: dict[str, dict[str, str]] = {}
    kept: dict[str, set[str]] = {}
    tags = race_tags(cards)
    for lang, by_type in all_kinds.items():
        texts = json.loads((root / "standard" / f"text.{lang}.json").read_text(encoding="utf-8"))
        names = strings(LANGS[lang], tags) if strings is not None and tags else {}
        section["layout"][lang] = {t: section_layout(k) for t, k in by_type.items()}
        shas = {t: kind_digest(k) for t, k in by_type.items()}
        stamps_file = cache / "words" / f"{lang}.json"
        old = json.loads(stamps_file.read_text(encoding="utf-8")) if stamps_file.is_file() else {}
        stamps_new[lang] = {}
        kept[lang] = set()
        for card, data in sorted(cards.items()):
            card_type = data.get("type")
            if card_type not in by_type:
                continue
            name, raw = (data.get("name") or {}).get(lang, ""), texts.get(card, "")
            races = race_names(data.get("races", []), names) if names and by_type[card_type].strip() else []
            digest = stamp(shas[card_type], name, raw, races)
            stamps_new[lang][card] = digest
            kept[lang].add(f"{card}.webp")
            path = root / PATTERN.format(lang=lang, cardId=card)
            if old.get(card) != digest or not path.is_file():
                tasks.append((lang, card, card_type, name, raw, races, str(path)))
        section["count"][lang] = len(kept[lang])
    for lang in LANGS:
        folder = root / DIR / lang
        if folder.is_dir():
            for file in folder.iterdir():
                if file.name not in kept.get(lang, set()):
                    file.unlink()
    log(f"words: {len(tasks)} pictures to draw ({sum(section['count'].values())} in all)")
    started = time.monotonic()
    if tasks:
        guard()
        with ProcessPoolExecutor(max(1, jobs), initializer=_init, initargs=(all_kinds,)) as pool:
            for index, _ in enumerate(pool.map(_draw, tasks, chunksize=64), 1):
                if index % 2000 == 0:
                    guard()
                    log(f"words: {index}/{len(tasks)}, {time.monotonic() - started:.0f} s")
    for lang, stamps in stamps_new.items():
        stamps_file = cache / "words" / f"{lang}.json"
        stamps_file.parent.mkdir(parents=True, exist_ok=True)
        stamps_file.write_text(json.dumps(stamps, sort_keys=True), encoding="utf-8")
    return section


def check(check, section: dict | None) -> None:
    """verify: the pattern, each language's layout, and as many pictures as the section counts."""
    if not section:
        return
    if section.get("pattern") != PATTERN:
        check.fail(f"standard.words.pattern is {section.get('pattern')!r}")
        return
    for lang in LANGS:
        layout = section.get("layout", {}).get(lang)
        if not isinstance(layout, dict) or not layout:
            check.fail(f"standard.words.layout.{lang} is missing")
        folder = check.root / DIR / lang
        found = 0
        for file in folder.iterdir() if folder.is_dir() else ():
            if file.suffix == ".webp" and file.is_file():
                check.listed.add(f"{DIR}/{lang}/{file.name}")
                found += 1
        if found != section.get("count", {}).get(lang):
            check.fail(f"standard.words.count.{lang} is {section.get('count', {}).get(lang)}, {folder} holds {found}")


def words_into_pack(client, out: Path, cache: Path, jobs: int, guard, log=print) -> dict:
    """The words of the live `<out>/<build>/` drawn in its staging copy, verified, then swapped in (as
    `text.build.text_into_pack`)."""
    from hp_assets.build import BuildError, rename, stage_from, swap_in
    from hp_assets.manifest import write_manifest
    from hp_assets.text.client import client_sources
    from hp_assets.verify import verify

    live = out / client.build
    stage = out / f".{client.build}.staging"
    old = out / f".{client.build}.old"
    if old.is_dir() and not live.exists():
        rename(old, live)
    if not (live / "manifest.json").is_file():
        raise WordsError(f"{live / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    try:
        stage_from(live, stage)
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        if not manifest.get("standard"):
            raise WordsError("the pack has no standard section")
        fonts, strings = client_sources(client, cache, guard, log)
        section = write(stage, fonts, cache, jobs, guard, log, strings)
        if section is None:
            raise WordsError("the pack's scene has no hand card actors (std.hand.*)")
        manifest["standard"] = {**manifest["standard"], "words": section}
        write_manifest(stage, manifest)
        problems, _ = verify(stage, client.build, current=False)
        if problems:
            raise BuildError("the new pack fails verify, the live one is kept:\n  " + "\n  ".join(problems[:20]))
        guard(force=True)
        swap_in(stage, live, old)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    shutil.rmtree(old, ignore_errors=True)
    return section


def main(argv: list[str] | None = None) -> int:
    from hp_assets import client as hs

    parser = argparse.ArgumentParser(prog="python -m hp_assets.words", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--cache", type=Path, default=None, help="index (default: <out>/.cache)")
    parser.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) - 1), help="drawing processes")
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    from hp_assets.build import BuildError

    guard = hs.ClosedGuard()
    started = time.monotonic()
    try:
        guard(force=True)
        client = hs.open_client(args.game)
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            section = words_into_pack(client, args.out, args.cache or args.out / ".cache", args.jobs, guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, WordsError, BuildError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Words {args.out / client.build / DIR}: {section['count']}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
