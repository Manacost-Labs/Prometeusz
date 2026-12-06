"""Adds the card renders to an existing pack (`renders/` and the manifest's `renders` section).

    python -m hp_assets.renders.build --out D:\\HeartLens-main\\hs-assets [--build 37.2.0.258741]

The full build (`python -m hp_assets.build`) does the same as one of its steps. The client is not read: the cards are
the pack's `cards.json`, the HearthstoneJSON version its `cardsSource`, so the game may run meanwhile. The work holds
the `Hearthpulse.LocalCheck` mutex and goes into `<out>/.<build>.staging/` (hard links of the live pack), verified,
then swapped in. Exit 1 without a pack, when HearthstoneJSON cannot be read or when the new pack fails verify; the
live pack stays as it was. A rebuild with the cache in place rewrites nothing.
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
from hp_assets.renders import RenderError, build_renders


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


def current_build(out: Path) -> str:
    path = out / "current.json"
    if not path.is_file():
        raise NoPack(f"{path} is missing: build the pack first (python -m hp_assets.build) or pass --build")
    return json.loads(path.read_text(encoding="utf-8"))["build"]


def renders_into_pack(out: Path, build: str, cache: Path, jobs: int, fetch=fetch_bytes, log=print) -> dict:
    """The renders of the live `<out>/<build>/` rebuilt in its staging copy, verified, then swapped in, as the full
    build does (`hp_assets.build.build`: the same staging, swap and recovery of a swap stopped half way)."""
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
        section = build_renders(stage, cache, cards, cards_version, build, jobs, fetch, log)
        write_manifest(stage, with_renders(manifest, section))
        problems, _ = verify(stage, build, current=False)
        if problems:
            raise BuildError("the new pack fails verify, the live one is kept:\n  " + "\n  ".join(problems[:20]))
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
    args = parser.parse_args(argv)

    from hp_assets.build import BuildError

    started = time.monotonic()
    try:
        build = args.build or current_build(args.out)
        with hs.machine_lock():
            section = renders_into_pack(args.out, build, args.cache or args.out / ".cache", args.jobs)
    except (NoPack, RenderError, BuildError, OSError) as error:  # OSError: also HearthstoneJSON unreachable
        print(error, file=sys.stderr)
        return 1
    count, missing = section["count"], section["missing"]
    print(f"Renders {args.out / build / 'renders'} ({section['version']}): "
          + ", ".join(f"{lang} {count[lang]} files, {len(missing[lang])} missing" for lang in count)
          + f", {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
