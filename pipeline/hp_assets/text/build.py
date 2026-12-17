"""Adds the text pictures to an existing pack (`text/` and the manifest's `text` section).

    python -m hp_assets.text.build --out D:\\HeartLens-main\\hs-assets [--game D:\\Hearthstone]

The full build (`python -m hp_assets.build`) does the same as one of its steps. It reads the client's fonts and strings,
so it runs only with the game and Battle.net closed (exit 2, also when one starts meanwhile) and holds the
`Hearthpulse.LocalCheck` mutex. The pack's own `scene/scene.json` gives the `UberText`s and `cards.json` the hero
names. The work goes into `<out>/.<build>.staging/` (hard links of the live pack), verified, then swapped in. Exit 1
without a pack of the client's build, when the client lacks a string or a font, or when the new pack fails verify;
the live pack stays as it was.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from pathlib import Path

from hp_assets import client as hs
from hp_assets.manifest import write_manifest
from hp_assets.text import TextError, build_text
from hp_assets.text.client import client_sources


def with_text(manifest: dict, section: dict) -> dict:
    """The manifest with `text` in the place the full build gives it (after `renders`)."""
    result = {}
    for key, value in manifest.items():
        if key != "text":
            result[key] = value
        if key == "renders":
            result["text"] = section
    result.setdefault("text", section)
    return result


def with_language_numbers(root: Path, fonts: dict, faces) -> dict:
    """The manifest's `fonts` with the languages' digits atlases renewed (`build.language_numbers`); the files of a
    language that no longer has one go."""
    from hp_assets.build import language_numbers
    from hp_assets.manifest import remove_unlisted

    numbers = fonts.get("numbers")
    if not isinstance(numbers, dict):
        return fonts
    base = {name: entry for name, entry in fonts.items() if not name.startswith("numbers.")}
    result = {**base, **language_numbers(root, faces, str(numbers.get("source", "")).split(":")[-1])}
    remove_unlisted(root / "fonts", {Path(f["file"]).name for f in result.values()}
                    | {Path(f["page"]["file"]).name for f in result.values()})
    return result


def pack_text(root: Path, cards: dict, fonts, strings, guard=hs.no_guard, log=print, strict: bool = True) -> dict:
    """The text section of the pack in `root` (its scene already written) from the client's `fonts` and `strings`
    (`text.client.client_sources`)."""
    scene_file = root / "scene" / "scene.json"
    if not scene_file.is_file():
        raise TextError(f"{scene_file} is missing: the text step needs the pack's scene")
    scene = json.loads(scene_file.read_text(encoding="utf-8"))
    return build_text(root, scene, cards, strings, fonts, log, guard, strict)


def text_into_pack(client, out: Path, cache: Path, guard, log=print) -> dict:
    """The text of the live `<out>/<build>/` rebuilt in its staging copy, verified, then swapped in, as the full build
    does (`hp_assets.build.build`: the same staging, swap and recovery of a swap stopped half way)."""
    from hp_assets.build import BuildError, rename, stage_from, swap_in
    from hp_assets.verify import verify

    live = out / client.build
    stage = out / f".{client.build}.staging"
    old = out / f".{client.build}.old"
    if old.is_dir() and not live.exists():
        rename(old, live)  # an earlier swap stopped half way
    if not (live / "manifest.json").is_file():
        raise TextError(f"{live / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    try:
        stage_from(live, stage)
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        cards = json.loads((stage / manifest.get("cards", "cards.json")).read_text(encoding="utf-8"))
        fonts, strings = client_sources(client, cache, guard, log)
        section = pack_text(stage, cards, fonts, strings, guard, log, strict=False)
        manifest = with_text(manifest, section)
        manifest["fonts"] = with_language_numbers(stage, manifest.get("fonts", {}), fonts)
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
    parser = argparse.ArgumentParser(prog="python -m hp_assets.text.build", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--cache", type=Path, default=None, help="index (default: <out>/.cache)")
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    from hp_assets.build import BuildError

    guard = hs.ClosedGuard()
    started = time.monotonic()
    try:
        guard(force=True)
        client = hs.open_client(args.game)
        if not (args.out / client.build / "manifest.json").is_file():
            raise TextError(f"{args.out / client.build / 'manifest.json'} is missing: build the pack first")
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            section = text_into_pack(client, args.out, args.cache or args.out / ".cache", guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, TextError, BuildError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Text {args.out / client.build / 'text'}: {section['count']}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
