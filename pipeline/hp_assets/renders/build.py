"""Adds the card renders to an existing pack (`renders/` and the manifest's `renders` section).

    python -m hp_assets.renders.build --out D:\\HeartLens-main\\hs-assets [--build 37.2.0.258741]

The full build (`python -m hp_assets.build`) does the same as one of its steps. The cards are the pack's `cards.json`,
the HearthstoneJSON version its `cardsSource`; the golden minions are composed from the pack's scene with the client's
fonts and strings (`renders.golden`, `--game`). Like every pipeline step it runs only with the
game and Battle.net closed (exit 2, also when one starts meanwhile) and holds the `Hearthpulse.LocalCheck` mutex. The
work goes into `<out>/.<build>.staging/` (hard links of the live pack), verified, then swapped in. Exit 1 without a
pack, when HearthstoneJSON cannot be read or when the new pack fails verify; the live pack stays as it was.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from pathlib import Path

from hp_assets import client as hs
from hp_assets.cards import fetch_bytes
from hp_assets.manifest import write_manifest
from hp_assets.renders import BUILD, RenderError, build_renders, english_cards
from hp_assets.renders.golden import ComposeError, GoldenRenders, card_texts, golden_minions
from hp_assets.text import TextError


class NoPack(Exception):
    """No pack to add the renders to: the command builds nothing (exit 1)."""


def with_renders(manifest: dict, section: dict) -> dict:
    """The manifest with `renders` in the place the full build gives it (after `art`)."""
    result = {}
    for key, value in manifest.items():
        if key != "renders":
            result[key] = value
        if key == "art":
            result["renders"] = section
    result.setdefault("renders", section)
    return result


def live_pack(out: Path, build: str | None) -> str:
    """The build whose pack gets the renders: `build`, else current.json's. Checked before the mutex is waited for."""
    if build is None:
        path = out / "current.json"
        if not path.is_file():
            raise NoPack(f"{path} is missing: build the pack first (python -m hp_assets.build) or pass --build")
        build = json.loads(path.read_text(encoding="utf-8")).get("build", "")
    if not isinstance(build, str) or not BUILD.fullmatch(build) or ".." in build:
        raise NoPack(f"{build!r} is not a pack folder name")
    if not (out / build / "manifest.json").is_file() and not (out / f".{build}.old" / "manifest.json").is_file():
        raise NoPack(f"{out / build / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    return build


def renders_into_pack(out: Path, build: str, cache: Path, jobs: int, fetch=fetch_bytes, log=print,
                      guard=hs.no_guard, cdn_source=None, sources=None) -> dict:
    """The renders of the live `<out>/<build>/` rebuilt in its staging copy, verified, then swapped in, as the full
    build does (`hp_assets.build.build`: the same staging, swap and recovery of a swap stopped half way).
    `sources()` gives the client's (fonts, strings) for the golden cards (`renders.golden`); without it they are taken
    from HearthstoneJSON as before P2f."""
    # hp_assets.build imports hp_assets.renders for the full build, so its helpers are imported here
    from hp_assets.build import BuildError, rename, stage_from, swap_in
    from hp_assets.verify import verify

    live = out / build
    stage = out / f".{build}.staging"
    old = out / f".{build}.old"
    if old.is_dir() and not live.exists():
        rename(old, live)  # an earlier swap stopped half way
    if not (live / "manifest.json").is_file():
        raise NoPack(f"{live / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    try:
        stage_from(live, stage)
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        cards = json.loads((stage / manifest.get("cards", "cards.json")).read_text(encoding="utf-8"))
        cards_version = manifest.get("cardsSource", "hsjson:latest").removeprefix("hsjson:")
        golden = None
        if sources is not None and golden_minions(cards):
            texts = {locale: english_cards(cache, cards_version, fetch, log, locale) for locale in ("enUS", "ruRU")}
            fonts, strings = sources()
            golden = GoldenRenders(stage, cards, manifest.get("art", {}), card_texts(texts, cards), fonts, strings)
        section = build_renders(stage, cache, cards, cards_version, build, jobs, fetch, log,
                                english=texts["enUS"] if golden else None, cdn_source=cdn_source, guard=guard,
                                golden=golden)
        write_manifest(stage, with_renders(manifest, section))
        problems, _ = verify(stage, build, current=False)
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
    parser = argparse.ArgumentParser(prog="python -m hp_assets.renders.build", description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--build", default=None, help="pack folder name (default: current.json's)")
    parser.add_argument("--cache", type=Path, default=None, help="downloads (default: <out>/.cache)")
    parser.add_argument("--jobs", type=int, default=4, help="encoding threads")
    parser.add_argument("--game", type=Path, default=None,
                        help="game folder for the golden cards' fonts and strings (default: from the registry)")
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    from hp_assets.build import BuildError

    guard = hs.ClosedGuard()
    started = time.monotonic()
    try:
        build = live_pack(args.out, args.build)
        guard(force=True)
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            cache = args.cache or args.out / ".cache"

            def sources():
                from hp_assets.text.client import client_sources

                return client_sources(hs.open_client(args.game), cache, guard)

            section = renders_into_pack(args.out, build, cache, args.jobs, guard=guard, sources=sources)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (NoPack, RenderError, BuildError, ComposeError, TextError, hs.ClientError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    count, missing = section["count"], section["missing"]
    print(f"Renders {args.out / build / 'renders'} ({section['version']}): "
          + ", ".join(f"{lang} {count[lang]} files, {len(missing[lang])} missing" for lang in count)
          + f", CDN placeholders {len(section['cdnPlaceholder'])}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
