"""Builds the replay player's asset pack from the installed Hearthstone client.

    python -m hp_assets.build --game D:\\Hearthstone --out D:\\HeartLens-main\\hs-assets

Writes `<out>/<build>/` (manifest.json, models/, materials/, textures/, ui/, art/, cards.json, fonts/) and
`<out>/current.json`. Exit 2 while the game or Battle.net runs. A rebuild of the same client rewrites nothing.
"""

from __future__ import annotations

import argparse
import functools
import io
import json
import os
import sys
import time
import tomllib
from datetime import UTC, datetime
from pathlib import Path

from PIL import Image, ImageFont

from hp_assets import art as art_source
from hp_assets import cards as card_source
from hp_assets import client as hs
from hp_assets.census import load_index
from hp_assets.extract import KeySpec, crop_image, find_object, load_keys, object_image
from hp_assets.fonts import GLYPHS, render_numbers
from hp_assets.fonts import SIZE as FONT_SIZE
from hp_assets.manifest import (
    SCHEMA,
    PackImage,
    image_entries,
    lossless_webp,
    remove_unlisted,
    sha256_hex,
    write_current,
    write_if_changed,
    write_manifest,
)
from hp_assets.mask import portrait_mask
from hp_assets.mesh import View, mesh_bounds, parse_obj, render
from hp_assets.model import ModelExporter, load_models

DEFAULT_OUT = Path(os.environ.get("HP_ASSETS_DIR", r"D:\HeartLens-main\hs-assets"))
WIKI_DIR = Path(r"D:\HeartLens-main\HeartLens-main\src\Hearthpulse.App\Assets\BgKeywords")
KEYS_FILE = Path(__file__).resolve().parents[1] / "keys.toml"


def mesh_sprite(client: hs.Client, spec: KeySpec, load) -> Image.Image:
    """Orthographic render of `spec.mesh` with `spec.object` as its texture (the 2D fallback of a 3D part)."""
    _, mesh = find_object(client, spec.mesh_bundle, "", "Mesh", spec.mesh, load)
    _, texture = find_object(client, spec.bundle, spec.family, "Texture2D", spec.object, load)
    vertices, uvs, faces = parse_obj(mesh.read().export())
    options = spec.options
    axes = options.get("axes", "xz")
    bounds = tuple(options["bounds"]) if "bounds" in options else mesh_bounds(vertices, axes)
    view = View(axes, options.get("flip", True), bounds, options.get("ppu", 200))
    cover = None
    if "cover" in options:
        _, cover_mesh = find_object(client, spec.mesh_bundle, "", "Mesh", options["cover"], load)
        cover_vertices, _, cover_faces = parse_obj(cover_mesh.read().export())
        cover = (cover_vertices, cover_faces)
    return render(vertices, uvs, faces, object_image(texture), view, cover)


def client_image(client: hs.Client, spec: KeySpec, load) -> PackImage:
    if spec.kind == "texture":
        bundle, obj = find_object(client, spec.bundle, spec.family, "Texture2D", spec.object, load)
        return PackImage(spec.key, crop_image(object_image(obj), spec.crop), f"{bundle}:{spec.object}")
    if spec.kind == "mesh":
        return PackImage(spec.key, crop_image(mesh_sprite(client, spec, load), spec.crop), spec.source)
    if spec.kind == "wiki":
        with Image.open(WIKI_DIR / spec.wiki) as image:
            return PackImage(spec.key, image.convert("RGBA"), spec.source)
    raise ValueError(f"{spec.key}: kind {spec.kind} is not read from the client")


def collect_images(client: hs.Client, specs: dict[str, KeySpec]) -> list[PackImage]:
    load = functools.cache(client.load)
    images = {key: client_image(client, spec, load) for key, spec in specs.items() if spec.kind != "derived"}
    for key, spec in specs.items():
        if spec.kind == "derived":
            seed = tuple(spec.options["seed"]) if "seed" in spec.options else None
            images[key] = PackImage(key, portrait_mask(images[spec.derive].image, seed), spec.source)
    return list(images.values())


def collect_models(client: hs.Client, root: Path, raw_keys: dict, cache: Path, jobs: int) -> dict:
    specs = load_models(raw_keys)
    if not specs:
        return {}
    exporter = ModelExporter(client, load_index(client, cache, jobs), root, write_if_changed, lossless_webp)
    models = {key: exporter.model(spec) for key, spec in specs.items()}
    remove_unlisted(root / "models", {Path(e["file"]).name for e in exporter.meshes.values()})
    remove_unlisted(root / "materials", {Path(e["file"]).name for e in exporter.materials.values() if "file" in e})
    remove_unlisted(root / "textures", {Path(e["file"]).name for e in exporter.textures.values() if "file" in e})
    return models


def numbers_font(client: hs.Client, font: dict) -> ImageFont.FreeTypeFont:
    """The client font at the atlas size, read into memory only (never written anywhere)."""
    face = next(
        o.read() for o in client.load(client.data_dir / font["assets"]).objects
        if o.type.name == "Font" and o.peek_name() == font["object"]
    )
    return ImageFont.truetype(io.BytesIO(bytes(face.m_FontData)), FONT_SIZE)


def write_fonts(root: Path, font: ImageFont.FreeTypeFont, spec: dict) -> dict:
    atlas = render_numbers(font, spec["object"])
    buffer = io.BytesIO()
    atlas.page.save(buffer, "PNG", optimize=True)
    page = buffer.getvalue()
    fnt = atlas.fnt.encode("utf-8")
    write_if_changed(root / "fonts" / "numbers.png", page)
    write_if_changed(root / "fonts" / "numbers.fnt", fnt)
    remove_unlisted(root / "fonts", {"numbers.png", "numbers.fnt"})
    return {
        "numbers": {
            "file": "fonts/numbers.fnt",
            "sha256": sha256_hex(fnt),
            "page": {"file": "fonts/numbers.png", "w": atlas.page.width, "h": atlas.page.height,
                     "sha256": sha256_hex(page)},
            "glyphs": GLYPHS,
            "lineHeight": atlas.line_height,
            "source": f"{spec['assets']}:{spec['object']}",
        }
    }


def build_art(root: Path, cache: Path, card_ids: list[str], jobs: int, fetch, client: hs.Client | None = None) -> dict:
    """Client portraits first, HearthstoneJSON for the rest; writes art/ and art-sources.json, returns `art`."""
    art_dir = root / "art"
    sources = art_source.client_art(client, set(card_ids), art_dir, cache, jobs) if client else {}
    rest = [card for card in card_ids if card not in sources]
    sources.update(art_source.hsjson_art(rest, art_dir, cache, jobs, fetch))
    remove_unlisted(art_dir, {f"{card}.webp" for card in sources})
    section, per_card = art_source.art_section(card_ids, sources)
    write_if_changed(root / section["sources"], (json.dumps(per_card, indent=0) + "\n").encode("utf-8"))
    return section


def build(client: hs.Client, out: Path, keys_file: Path, cache: Path, jobs: int, fetch=card_source.fetch_bytes,
          client_art: bool = True) -> dict:
    """The whole pack; `fetch` reads HearthstoneJSON and `client_art` reads portraits (tests turn both off)."""
    root = out / client.build
    raw_keys = tomllib.loads(keys_file.read_text(encoding="utf-8"))
    entries = image_entries(root, collect_images(client, load_keys(keys_file)))
    remove_unlisted(root / "ui", {Path(e["file"]).name for e in entries.values()})
    models = collect_models(client, root, raw_keys, cache, jobs)
    numbers = raw_keys["fonts"]["numbers"]
    fonts = write_fonts(root, numbers_font(client, numbers), numbers)

    english = card_source.load_locale(cache / "hsjson", "enUS", fetch)
    russian = card_source.load_locale(cache / "hsjson", "ruRU", fetch)
    cards = card_source.build_cards(english, russian)
    write_if_changed(root / "cards.json", card_source.cards_json(cards))
    art = build_art(root, cache, sorted(cards), jobs, fetch, client if client_art else None)

    manifest = {
        "schema": SCHEMA,
        "client": {"product": client.product, "build": client.build, "unity": client.unity},
        "created": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "images": entries,
        "models": models,
        "flipbooks": {},
        "art": art,
        "cards": "cards.json",
        "fonts": fonts,
    }
    manifest = write_manifest(root, manifest)
    write_current(out, client.build)
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.build", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="hs-assets folder (default: HP_ASSETS_DIR)")
    parser.add_argument("--keys", type=Path, default=KEYS_FILE)
    parser.add_argument("--cache", type=Path, default=None, help="index and downloads (default: <out>/.cache)")
    parser.add_argument("--jobs", type=int, default=4)
    args = parser.parse_args(argv)

    if running := hs.running_processes():
        print(hs.client_running_message(running), file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    client = hs.open_client(args.game)
    started = time.monotonic()
    with hs.machine_lock():
        manifest = build(client, args.out, args.keys, args.cache or args.out / ".cache", args.jobs)
    art = manifest["art"]
    print(
        f"Pack {args.out / client.build}: {len(manifest['images'])} images, {len(manifest['models'])} models, "
        f"art {art['count']} ({len(art['fallback'])} from HearthstoneJSON, missing {len(art['missing'])}), "
        f"{time.monotonic() - started:.0f} s"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
