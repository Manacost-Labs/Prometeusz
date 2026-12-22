"""Builds the replay player's asset pack from the installed Hearthstone client.

    python -m hp_assets.build --game D:\\Hearthstone --out D:\\Hearthpulse\\hs-assets [--wiki-dir DIR]

Builds `<out>/.<build>.staging/` next to the live `<out>/<build>/` (unchanged files are hard links of the live ones),
verifies it, swaps it in and only then writes `<out>/current.json`. Exit 2 while the game or Battle.net runs, also when
one starts during the build: the live pack stays as it was. A rebuild of the same client rewrites nothing.
"""

from __future__ import annotations

import argparse
import functools
import io
import json
import os
import shutil
import sys
import time
import tomllib
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from PIL import Image, ImageFont

from hp_assets import art as art_source
from hp_assets import cards as card_source
from hp_assets import client as hs
from hp_assets import manacost
from hp_assets import standard as standard_source
from hp_assets import words as standard_words
from hp_assets.census import load_index
from hp_assets.extract import KeySpec, crop_image, find_object, load_keys, object_image
from hp_assets.files import write_index
from hp_assets.fonts import GLYPHS, SPREAD, NumbersAtlas, render_numbers, render_outline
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
from hp_assets.mesh import View, mesh_bounds, render
from hp_assets.model import MeshData, ModelExporter, load_models, read_mesh
from hp_assets.renders import RenderError, build_renders
from hp_assets.renders.golden import ComposeError, GoldenRenders, card_texts
from hp_assets.scene.build import build_scene
from hp_assets.scene.export import MissingObject
from hp_assets.text import TextError
from hp_assets.text import client as text_client
from hp_assets.text.build import pack_text
from hp_assets.verify import verify

DEFAULT_OUT = Path(os.environ.get("HP_ASSETS_DIR", r"D:\Hearthpulse\hs-assets"))
KEYS_FILE = Path(__file__).resolve().parents[1] / "keys.toml"


class BuildError(Exception):
    """The keys or the inputs do not give a pack that passes verify; the live pack is left as it was."""


class PackBusy(BuildError):
    """A file of the live pack or of the new one stays open (a dev server, a browser, a scanner): the swap is undone."""


def mesh_sprite(client: hs.Client, spec: KeySpec, load) -> Image.Image:
    """Orthographic render of `spec.mesh` (or one submesh) with `spec.object` as its texture: the 2D fallback of a
    3D part. What lies under `cover` (another mesh) or `cover_submesh` (the portrait disk) is cut out."""
    _, mesh_object = find_object(client, spec.mesh_bundle, spec.mesh_family, "Mesh", spec.mesh, load)
    _, texture = find_object(client, spec.bundle, spec.family, "Texture2D", spec.object, load)
    mesh = read_mesh(mesh_object.read())
    vertices = mirrored(mesh)
    options = spec.options
    faces = triangles(mesh, options.get("submesh"))
    axes = options.get("axes", "xz")
    bounds = tuple(options["bounds"]) if "bounds" in options else mesh_bounds(vertices, axes)
    view = View(axes, options.get("flip", True), bounds, options.get("ppu", 200))
    cover = None
    if "cover_submesh" in options:
        cover = (vertices, triangles(mesh, options["cover_submesh"]))
    elif "cover" in options:
        _, cover_object = find_object(client, spec.mesh_bundle, spec.mesh_family, "Mesh", options["cover"], load)
        cover_mesh = read_mesh(cover_object.read())
        cover = (mirrored(cover_mesh), triangles(cover_mesh, None))
    return render(vertices, mesh.uvs[0], faces, object_image(texture), view, cover)


def mirrored(mesh: MeshData) -> np.ndarray:
    """Positions with X negated, the handedness `View` and the glTF export use."""
    return mesh.positions.astype(np.float64) * np.array([-1.0, 1.0, 1.0])


def triangles(mesh: MeshData, submesh: int | None) -> list:
    """Faces of one submesh (all when None) as the rasteriser's (vertex, uv) corners."""
    chosen = mesh.triangles if submesh is None else [mesh.triangles[submesh]]
    return [[(a, a), (b, b), (c, c)] for part in chosen for a, b, c in part]


def wiki_image(spec: KeySpec, wiki_dir: Path | None) -> PackImage:
    """A fallback image from Hearthpulse's BgKeywords, pinned by `wiki_sha256` so a changed file stops the build."""
    if wiki_dir is None:
        raise BuildError(f"{spec.key} needs the wiki images: pass --wiki-dir or set HP_WIKI_DIR")
    if not (wiki_dir / spec.wiki).is_file():
        raise BuildError(f"{spec.key}: {wiki_dir / spec.wiki} does not exist (--wiki-dir / HP_WIKI_DIR)")
    data = (wiki_dir / spec.wiki).read_bytes()
    digest = sha256_hex(data)
    if spec.wiki_sha256 and digest != spec.wiki_sha256:
        raise BuildError(f"{spec.key}: {wiki_dir / spec.wiki} is not the pinned version (sha256 {digest})")
    with Image.open(io.BytesIO(data)) as image:
        return PackImage(spec.key, image.convert("RGBA"), spec.source, digest)


def check_wiki(specs: dict[str, KeySpec], wiki_dir: Path | None) -> None:
    """Before the mutex wait and any client read: the wiki folder is given and holds the pinned files."""
    for spec in specs.values():
        if spec.kind == "wiki":
            wiki_image(spec, wiki_dir)


def client_image(client: hs.Client, spec: KeySpec, load, wiki_dir: Path | None) -> PackImage:
    if spec.kind == "texture":
        bundle, obj = find_object(client, spec.bundle, spec.family, "Texture2D", spec.object, load)
        return PackImage(spec.key, crop_image(object_image(obj), spec.crop), f"{bundle}:{spec.object}")
    if spec.kind == "mesh":
        return PackImage(spec.key, crop_image(mesh_sprite(client, spec, load), spec.crop), spec.source)
    if spec.kind == "wiki":
        return wiki_image(spec, wiki_dir)
    raise ValueError(f"{spec.key}: kind {spec.kind} is not read from the client")


def collect_images(client: hs.Client, specs: dict[str, KeySpec], wiki_dir: Path | None, guard) -> list[PackImage]:
    load = functools.cache(client.load)
    images = {}
    for key, spec in specs.items():
        if spec.kind != "derived":
            guard()
            images[key] = client_image(client, spec, load, wiki_dir)
    for key, spec in specs.items():
        if spec.kind == "derived":
            seed = tuple(spec.options["seed"]) if "seed" in spec.options else None
            images[key] = PackImage(key, portrait_mask(images[spec.derive].image, seed), spec.source)
    return list(images.values())


def collect_models(client: hs.Client, root: Path, raw_keys: dict, cache: Path, jobs: int, guard) -> dict:
    specs = load_models(raw_keys)
    if not specs:
        return {}
    exporter = ModelExporter(client, load_index(client, cache, jobs, guard=guard), root, write_if_changed,
                             lossless_webp)
    models = {}
    for key, spec in specs.items():
        guard()
        models[key] = exporter.model(spec)
    remove_unlisted(root / "models", {Path(e["file"]).name for e in exporter.meshes.values()})
    remove_unlisted(root / "materials", {Path(e["file"]).name for e in exporter.materials.values() if "file" in e})
    remove_unlisted(root / "textures", {Path(e["file"]).name for e in exporter.textures.values() if "file" in e})
    return models


def collect_scene(client: hs.Client, root: Path, cache: Path, jobs: int, guard) -> dict:
    """The 3D scene (`scene/`, P2b): boards, actor templates, layout, clips and FSMs."""
    return build_scene(client, root, cache, jobs, guard=guard)


def client_sources(client: hs.Client, cache: Path, guard):
    """(fonts, strings) of the client for the text pictures and the golden cards (P2f)."""
    return text_client.client_sources(client, cache, guard)


ARMOR_TAG = 292  # GameTag.ARMOR (python-hearthstone's enums)


def client_card_tags(client: hs.Client, cache: Path, guard) -> dict[int, int]:
    """dbfId -> ARMOR in the client's `CARD_TAG` table (`dbf.unity3d`, a ScriptableObject read through the typetree
    generator, as the scene's behaviours): the stand-in for a hero armor HearthstoneJSON lacks."""
    from hp_assets.scene.build import client_unity

    unity = client_unity(client, cache, guard=guard)
    guard()
    for obj in client.load(client.bundles_dir / "dbf.unity3d").objects:
        if obj.type.name == "MonoBehaviour" and obj.peek_name() == "CARD_TAG":
            rows = unity.tree(obj)["Records"]
            return {row["m_cardId"]: row["m_tagValue"] for row in rows if row["m_tagId"] == ARMOR_TAG}
    raise BuildError("dbf.unity3d has no CARD_TAG table")


def collect_text(root: Path, cards: dict, fonts, strings, guard) -> dict:
    """The text pictures (`text/`, P2f): the scene's strings drawn with the client's fonts."""
    return pack_text(root, cards, fonts, strings, guard)


def numbers_font(client: hs.Client, font: dict) -> ImageFont.FreeTypeFont:
    """The client font at the atlas size, read into memory only (never written anywhere)."""
    for obj in client.load(client.data_dir / font["assets"]).objects:
        if obj.type.name == "Font" and obj.peek_name() == font["object"]:
            return ImageFont.truetype(io.BytesIO(bytes(obj.read().m_FontData)), FONT_SIZE)
    raise BuildError(f"no Font {font['object']} in {font['assets']}")


def atlas_entry(root: Path, atlas: NumbersAtlas, stem: str) -> dict:
    """Writes `fonts/<stem>.png` + `.fnt`; their paths, hashes and the page's size."""
    buffer = io.BytesIO()
    atlas.page.save(buffer, "PNG", optimize=True)
    page = buffer.getvalue()
    fnt = atlas.fnt.encode("utf-8")
    write_if_changed(root / "fonts" / f"{stem}.png", page)
    write_if_changed(root / "fonts" / f"{stem}.fnt", fnt)
    return {
        "file": f"fonts/{stem}.fnt",
        "sha256": sha256_hex(fnt),
        "page": {
            "file": f"fonts/{stem}.png", "w": atlas.page.width, "h": atlas.page.height, "sha256": sha256_hex(page),
        },
    }


def numbers_entry(root: Path, font: ImageFont.FreeTypeFont, face: str, stem: str, source: str) -> dict:
    """The digits atlas of `font` and the one with the outline apart (`outline`): the manifest entry."""
    atlas = render_numbers(font, face, f"{stem}.png")
    outline = render_outline(font, face, f"{stem}.outline.png")
    return {
        **atlas_entry(root, atlas, stem),
        "glyphs": GLYPHS,
        "lineHeight": atlas.line_height,
        "source": source,
        "outline": {**atlas_entry(root, outline, f"{stem}.outline"), "spread": SPREAD},
    }


# The stat digits are an `UberText` in `Belwe_Outline` (`HealthUberText`, `AttackUberText`, `CostUberText`).
STAT_FONT = "essential_base_global-content-0.unity3d:Belwe_Outline"


def language_numbers(root: Path, faces, global_object: str) -> dict:
    """`numbers.<lang>` for each language whose client draws the stat font with another font (a `FontDefinition`:
    ruRU's `BNT85_Outline`, Benguiat, docs/assets.md "Text pictures"): the same atlas in that font, read into memory
    only. A language drawing Belwe itself has none (the scene uses `numbers`)."""
    from hp_assets.text import LOCALES

    out = {}
    for lang, locale in LOCALES.items():
        chain = faces(STAT_FONT, locale)
        face = chain.faces[0]
        name = face.source.split(":", 1)[1]
        if name == global_object:
            continue
        font = ImageFont.truetype(io.BytesIO(face.data), max(8, round(FONT_SIZE * chain.size)))
        out[f"numbers.{lang}"] = {**numbers_entry(root, font, name, f"numbers.{lang}", face.source), "lang": lang}
    return out


def write_fonts(root: Path, font: ImageFont.FreeTypeFont, spec: dict, languages: dict | None = None) -> dict:
    """The digits atlas (`numbers`) and the languages' own (`language_numbers`); other files of `fonts/` go."""
    fonts = {"numbers": numbers_entry(root, font, spec["object"], "numbers", f"{spec['assets']}:{spec['object']}"),
             **(languages or {})}
    remove_unlisted(root / "fonts", font_files(fonts))
    return fonts


def font_files(fonts: dict) -> set[str]:
    """The names in `fonts/` of the manifest's `fonts`: each atlas and the one with its outline apart (a pack built
    before session 6 has none)."""
    atlases = [a for f in fonts.values() for a in (f, f.get("outline")) if a]
    return {Path(f).name for a in atlases for f in (a["file"], a["page"]["file"])}


def art_encoded_otherwise(root: Path) -> bool:
    """Whether the art the folder holds (the live pack's, through the staging links) was written with another
    encoding than `art.ENCODING`; a pack built before P2h names none (lossless). Without a manifest there is no art."""
    path = root / "manifest.json"
    if not path.is_file():
        return False
    previous = (json.loads(path.read_text(encoding="utf-8")).get("art") or {}).get("encoding")
    return previous != art_source.ENCODING


def build_art(root: Path, cache: Path, cards: dict, jobs: int, fetch, client: hs.Client | None = None,
              guard=hs.no_guard, standard_ids: list[str] | tuple = ()) -> dict:
    """Client portraits first, HearthstoneJSON for the rest; writes art/ and art-sources.json, returns `art`. Art of
    another encoding is written again, every file. `standard_ids` (P2l) are the standard game's cards: their art joins
    the same folder, a file shared with a Battlegrounds card keeps the Battlegrounds card's name."""
    art_dir = root / "art"
    excluded = sorted(card for card, data in cards.items() if data.get("type") in art_source.EXCLUDED_TYPES)
    card_ids = sorted((set(cards) - set(excluded)) | set(standard_ids))
    again = art_encoded_otherwise(root)
    first = set(cards) - set(excluded)
    art = art_source.client_art(client, set(card_ids), art_dir, cache, jobs, guard, again, first) if client else {}
    rest = [card for card in card_ids if card not in art]
    art.update(art_source.hsjson_art(rest, art_dir, cache, jobs, fetch))
    remove_unlisted(art_dir, {f"{entry.card}.webp" for entry in art.values()})
    section, per_file = art_source.art_section(card_ids, excluded, art)
    write_if_changed(root / section["sources"], (json.dumps(per_file, indent=0) + "\n").encode("utf-8"))
    return section


def build(client: hs.Client, out: Path, keys_file: Path, cache: Path, jobs: int, fetch=card_source.fetch_bytes,
          client_art: bool = True, wiki_dir: Path | None = None, guard=hs.no_guard) -> dict:
    """The whole pack into `<out>/.<build>.staging`, verified, then swapped in; `fetch` reads HearthstoneJSON and
    `client_art` reads portraits (tests turn both off)."""
    live = out / client.build
    stage = out / f".{client.build}.staging"
    old = out / f".{client.build}.old"
    if old.is_dir() and not live.exists():
        rename(old, live)  # an earlier swap stopped half way
    try:
        stage_from(live, stage)
        manifest = build_stage(client, stage, keys_file, cache, jobs, fetch, client_art, wiki_dir, guard)
        guard(force=True)
        swap_in(stage, live, old)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    write_current(out, client.build)
    shutil.rmtree(old, ignore_errors=True)
    return manifest


def kept_sounds(stage: Path) -> dict | None:
    """The live pack's `sounds` section (`hp_assets.sounds.build`, a separate step) when its index is in the staged
    copy: a rebuild keeps the sounds instead of leaving their files unlisted. Verify checks them as before."""
    try:
        section = json.loads((stage / "manifest.json").read_text(encoding="utf-8")).get("sounds")
    except (OSError, ValueError):
        return None
    if not isinstance(section, dict) or not isinstance(section.get("file"), str):
        return None
    return section if (stage / section["file"]).is_file() else None


def build_stage(client: hs.Client, stage: Path, keys_file: Path, cache: Path, jobs: int, fetch, client_art: bool,
                wiki_dir: Path | None, guard) -> dict:
    raw_keys = tomllib.loads(keys_file.read_text(encoding="utf-8"))
    sounds = kept_sounds(stage)
    entries = image_entries(stage, collect_images(client, load_keys(keys_file), wiki_dir, guard))
    remove_unlisted(stage / "ui", {Path(e["file"]).name for e in entries.values()})
    models = collect_models(client, stage, raw_keys, cache, jobs, guard)
    version = client.build.rsplit(".", 1)[-1]
    english, russian, cards_version = card_source.load_cards(cache / "hsjson", version, fetch)
    english, russian, cards_data, catalog = manacost.with_catalog(english, russian, cache / "manacost", fetch)
    cards = card_source.build_cards(english, russian, client_card_tags(client, cache, guard))
    write_if_changed(stage / "cards.json", card_source.cards_json(cards))
    numbers = raw_keys["fonts"]["numbers"]
    numbers_face = numbers_font(client, numbers)
    guard()
    standard_ids = [card["id"] for card in standard_source.select(english)]  # P2l
    art = build_art(stage, cache, cards, jobs, fetch, client if client_art else None, guard, standard_ids)
    standard = standard_source.write(stage, english, russian, art, f"hsjson:{cards_version}")
    # after cards.json and art-sources.json: the tile portraits read the heroes and the art's textures
    scene = collect_scene(client, stage, cache, jobs, guard)
    faces, strings = client_sources(client, cache, guard)
    fonts = write_fonts(stage, numbers_face, numbers, language_numbers(stage, faces, numbers["object"]))
    golden = GoldenRenders(stage, cards, art, card_texts({"enUS": english, "ruRU": russian}, cards), faces, strings)
    renders = build_renders(stage, cache, cards, cards_version, client.build, jobs, fetch, english=english, guard=guard,
                            golden=golden)
    if renders is not None and catalog:
        missing = set(renders.get("missing", {}).get("ru", [])) | set(renders.get("missing", {}).get("en", []))
        renders["api"] = manacost.api_renders(catalog, missing)
    text = collect_text(stage, cards, faces, strings, guard)
    words = standard_words.write(stage, faces, cache, jobs, guard, strings=strings)  # P2w
    if words:
        standard = {**standard, "words": words}

    manifest = {
        "schema": SCHEMA,
        "client": {"product": client.product, "build": client.build, "unity": client.unity},
        "created": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "images": entries,
        "models": models,
        "scene": scene,
        **({"sounds": sounds} if sounds else {}),
        "flipbooks": {},
        "art": art,
        "renders": renders,
        "text": text,
        "cards": "cards.json",
        "cardsSource": f"hsjson:{cards_version}",
        "cardsData": cards_data,
        "cardFields": list(card_source.HERO_FIELDS),
        "fonts": fonts,
        "standard": standard,
    }
    manifest = write_manifest(stage, manifest)
    write_index(stage, client.build)
    problems, _ = verify(stage, client.build, current=False)
    if problems:
        raise BuildError("the new pack fails verify, the live one is kept:\n  " + "\n  ".join(problems[:20]))
    return manifest


def stage_from(live: Path, stage: Path) -> None:
    """A fresh staging folder holding hard links of the live pack's files (copies where links fail)."""
    if stage.exists():
        shutil.rmtree(stage)
    stage.mkdir(parents=True)
    if not live.is_dir():
        return
    for path in live.rglob("*"):
        target = stage / path.relative_to(live)
        if path.is_dir():
            target.mkdir(exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(path, target)
        except OSError:
            shutil.copy2(path, target)


SWAP_ATTEMPTS = 5
SWAP_PAUSE = 0.5  # s; Windows refuses to rename a folder while a file in it is open


def rename(source: Path, target: Path) -> None:
    for attempt in range(SWAP_ATTEMPTS):
        try:
            source.rename(target)
            return
        except PermissionError as error:
            if attempt + 1 == SWAP_ATTEMPTS:
                raise PackBusy(f"cannot move {source}: a file in it is open ({error.strerror}). Close the dev server "
                               "and browser tabs reading the pack, then run the build again.") from error
            time.sleep(SWAP_PAUSE)


def swap_in(stage: Path, live: Path, old: Path) -> None:
    """`live` -> `old`, `stage` -> `live`; when the second step fails, `old` goes back so `live` always exists."""
    shutil.rmtree(old, ignore_errors=True)
    if live.exists():
        rename(live, old)
    try:
        rename(stage, live)
    except BaseException:
        if old.is_dir() and not live.exists():
            old.rename(live)
        raise


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.build", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="hs-assets folder (default: HP_ASSETS_DIR)")
    parser.add_argument("--keys", type=Path, default=KEYS_FILE)
    parser.add_argument("--cache", type=Path, default=None, help="index and downloads (default: <out>/.cache)")
    parser.add_argument("--wiki-dir", type=Path, default=os.environ.get("HP_WIKI_DIR"),
                        help="Hearthpulse's Assets/BgKeywords for the wiki fallbacks (default: HP_WIKI_DIR)")
    parser.add_argument("--jobs", type=int, default=4)
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    wiki_dir = Path(args.wiki_dir) if args.wiki_dir else None
    guard = hs.ClosedGuard()
    started = time.monotonic()
    try:
        check_wiki(load_keys(args.keys), wiki_dir)
        guard(force=True)
        client = hs.open_client(args.game)
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            manifest = build(client, args.out, args.keys, args.cache or args.out / ".cache", args.jobs,
                             wiki_dir=wiki_dir, guard=guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, BuildError, MissingObject, RenderError, TextError, ComposeError) as error:
        print(error, file=sys.stderr)
        return 1
    art, renders = manifest["art"], manifest["renders"]
    print(
        f"Pack {args.out / client.build}: {len(manifest['images'])} images, {len(manifest['models'])} models, "
        f"art {art['count']} files for {art['cards']} cards ({len(art['fallback'])} from HearthstoneJSON, "
        f"missing {len(art['missing'])}), renders {renders['count']} ({renders['version']}), "
        f"cards {manifest['cardsSource']}, {time.monotonic() - started:.0f} s"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
