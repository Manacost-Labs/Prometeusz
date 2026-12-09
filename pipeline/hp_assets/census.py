"""Census of the client objects the asset keys can come from: an index, contact sheets and a report per key.

    python -m hp_assets.census --game D:\\Hearthstone --out <task>\\census-P2 --report <task>\\census-P2.md

Reads only the bundle families in `FAMILIES`, never the whole Data\\Win folder. The index is kept per build
(`index-<build>.csv`) and reused, so the contact sheets and the report can be redone without reading every bundle.
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
import tomllib
import warnings
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw

from hp_assets import client as hs
from hp_assets.extract import KeySpec, load_keys, object_image
from hp_assets.model import load_models

FAMILIES = (
    *(f"{family}-*-{kind}-*.unity3d" for family in ("initial_bgs_global", "initial_base_global")
      for kind in ("texture", "mesh", "material", "prefab")),
    "essential_base_global-*.unity3d",
    "cardasset_*.unity3d",
    "*-shader-*.unity3d",
)
INDEXED_TYPES = ("Texture2D", "Sprite", "Mesh", "Font", "Material", "Shader")
COLUMNS = ("bundle", "type", "name", "path_id", "width", "height", "detail")
THUMB = 160
SHEET_COLUMNS = 6


@dataclass(frozen=True)
class Row:
    bundle: str
    type: str
    name: str
    path_id: int
    width: int
    height: int
    detail: str


def index_file(path: str, unity: str) -> list[Row]:
    import UnityPy

    warnings.filterwarnings("ignore")
    UnityPy.config.FALLBACK_UNITY_VERSION = unity
    rows = []
    bundle = Path(path).name
    objects = UnityPy.load(path).objects
    for obj in objects:
        kind = obj.type.name
        if kind not in INDEXED_TYPES:
            continue
        try:
            rows.append(describe(bundle, kind, obj))
        except Exception as error:  # a broken object is listed, not fatal
            rows.append(Row(bundle, kind, obj.peek_name() or "", obj.path_id, 0, 0, f"unreadable: {error}"))
    if "-prefab-" in bundle:
        rows += prefab_roots(bundle, objects)
    return rows


def prefab_roots(bundle: str, objects) -> list[Row]:
    """`Prefab` rows: each root GameObject of a prefab bundle, keyed by its root Transform's path id."""
    names = {obj.path_id: obj.peek_name() or "" for obj in objects if obj.type.name == "GameObject"}
    rows = []
    for obj in objects:
        if obj.type.name != "Transform":
            continue
        transform = obj.read_typetree()
        if not transform["m_Father"]["m_PathID"]:
            name = names.get(transform["m_GameObject"]["m_PathID"], "")
            rows.append(Row(bundle, "Prefab", name, obj.path_id, 0, 0, f"children={len(transform['m_Children'])}"))
    return rows


def describe(bundle: str, kind: str, obj) -> Row:
    data = obj.read()
    width = height = 0
    detail = ""
    if kind == "Texture2D":
        width, height = data.m_Width, data.m_Height
        detail = getattr(data.m_TextureFormat, "name", str(data.m_TextureFormat))
    elif kind == "Sprite":
        width, height = round(data.m_Rect.width), round(data.m_Rect.height)
        detail = f"texture={data.m_RD.texture.path_id}"
    elif kind == "Mesh":
        detail = f"vertices={data.m_VertexData.m_VertexCount}"
    elif kind == "Font":
        detail = f"fontdata={len(data.m_FontData or b'')}"
    elif kind == "Shader":
        return Row(bundle, kind, data.m_ParsedForm.m_Name, obj.path_id, 0, 0, "")
    return Row(bundle, kind, getattr(data, "m_Name", "") or "", obj.path_id, width, height, detail)


def census_files(client: hs.Client) -> list[Path]:
    files = sorted({path for pattern in FAMILIES for path in client.bundles(pattern)})
    return [*files, client.data_dir / "resources.assets"]


def build_index(client: hs.Client, jobs: int, log=print, guard=hs.no_guard) -> list[Row]:
    files = census_files(client)
    log(f"Census: {len(files)} files, {sum(f.stat().st_size for f in files) / 2**20:.0f} MB, {jobs} processes")
    rows: list[Row] = []
    pool = ProcessPoolExecutor(jobs)
    try:
        for done, part in enumerate(pool.map(index_file, map(str, files), [client.unity] * len(files)), 1):
            guard()
            rows.extend(part)
            if done % 100 == 0:
                log(f"  {done}/{len(files)}")
    finally:
        pool.shutdown(cancel_futures=True)
    return sorted(rows, key=lambda r: (r.bundle, r.type, r.name, r.path_id))


def write_index(rows: list[Row], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(COLUMNS)
        for row in rows:
            writer.writerow((row.bundle, row.type, row.name, row.path_id, row.width, row.height, row.detail))


def read_index(path: Path) -> list[Row]:
    with path.open(newline="", encoding="utf-8") as stream:
        return [
            Row(r["bundle"], r["type"], r["name"], int(r["path_id"]), int(r["width"]), int(r["height"]), r["detail"])
            for r in csv.DictReader(stream)
        ]


class ObjectIndex:
    """Client objects by type and path id or name: resolves PPtrs across bundles (path ids are client-wide hashes;
    in 37.2 81 (type, path id) pairs repeat, mostly shaders; the first row in bundle order wins)."""

    def __init__(self, rows: list[Row]) -> None:
        self.by_id: dict[tuple[str, int], Row] = {}
        self.by_name: dict[tuple[str, str], list[Row]] = defaultdict(list)
        for row in rows:
            self.by_id.setdefault((row.type, row.path_id), row)
            self.by_name[(row.type, row.name)].append(row)

    def get(self, kind: str, path_id: int) -> Row | None:
        return self.by_id.get((kind, path_id))

    def named(self, kind: str, name: str) -> Row:
        rows = self.by_name.get((kind, name))
        if not rows:
            raise LookupError(f"no {kind} named {name!r} in the index")
        return rows[0]


def load_index(client: hs.Client, cache: Path, jobs: int, log=print, guard=hs.no_guard) -> ObjectIndex:
    """The object index of this client build, built once (several minutes) and kept in `cache`."""
    path = cache / f"index-{client.build}.csv"
    if not path.is_file():
        write_index(build_index(client, jobs, log, guard), path)
    return ObjectIndex(read_index(path))


def candidates(rows: list[Row], spec: KeySpec) -> list[Row]:
    if not spec.look:
        return []
    pattern = re.compile(spec.look, re.IGNORECASE)
    return [r for r in rows if r.type in ("Texture2D", "Sprite", "Mesh") and pattern.search(r.name)]


def contact_sheet(client: hs.Client, rows: list[Row], title: str) -> Image.Image:
    """Thumbnails on a checkerboard so alpha shows; one bundle load per bundle."""
    by_bundle: dict[str, list[Row]] = defaultdict(list)
    for row in rows:
        by_bundle[row.bundle].append(row)
    thumbs: dict[tuple[str, int], Image.Image | None] = {}
    for bundle, wanted in by_bundle.items():
        path = client.data_dir / bundle if bundle.endswith(".assets") else client.bundles_dir / bundle
        objects = {obj.path_id: obj for obj in client.load(path).objects}
        for row in wanted:
            image = None
            if row.type in ("Texture2D", "Sprite") and row.path_id in objects:
                try:
                    image = object_image(objects[row.path_id])
                except Exception:
                    image = None
            thumbs[(row.bundle, row.path_id)] = image

    cell_w, cell_h = THUMB + 8, THUMB + 40
    columns = min(SHEET_COLUMNS, max(1, len(rows)))
    lines = (len(rows) + columns - 1) // columns
    sheet = Image.new("RGBA", (columns * cell_w, 24 + lines * cell_h), (24, 24, 28, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text((6, 6), title, fill=(255, 255, 255, 255))
    for index, row in enumerate(rows):
        x, y = (index % columns) * cell_w + 4, 24 + (index // columns) * cell_h
        board = checkerboard(THUMB)
        image = thumbs.get((row.bundle, row.path_id))
        if image is not None:
            image = image.copy()
            image.thumbnail((THUMB, THUMB))
            board.alpha_composite(image.convert("RGBA"), ((THUMB - image.width) // 2, (THUMB - image.height) // 2))
        sheet.alpha_composite(board, (x, y))
        draw.text((x, y + THUMB + 2), f"{index + 1}. {row.name[:26]}", fill=(255, 255, 255, 255))
        draw.text((x, y + THUMB + 16), f"{row.type} {row.width}x{row.height}", fill=(180, 180, 180, 255))
    return sheet


def checkerboard(size: int, step: int = 10) -> Image.Image:
    board = Image.new("RGBA", (size, size), (90, 90, 90, 255))
    draw = ImageDraw.Draw(board)
    for y in range(0, size, step):
        for x in range((y // step) % 2 * step, size, step * 2):
            draw.rectangle((x, y, x + step - 1, y + step - 1), fill=(130, 130, 130, 255))
    return board


def report(client: hs.Client, specs: dict[str, KeySpec], models: dict, rows: list[Row], found: dict[str, list[Row]],
           files: int) -> str:
    counts = Counter(row.type for row in rows)
    prefabs = {row.name: row.bundle for row in rows if row.type == "Prefab"}
    lines = [
        f"# Перепись P2: объекты клиента для ключей пакета ({client.build})",
        "",
        f"Клиент `{client.game}`, продукт `{client.product}`, сборка `{client.build}`, Unity `{client.unity}`. "
        f"Прочитано файлов: {files} (семейства: {', '.join(f'`{p}`' for p in FAMILIES)}, `resources.assets`). "
        "Кандидаты — объекты, чьё имя подходит под `look` ключа в `pipeline/keys.toml`; контактный лист — "
        "`census-P2/<ключ>.png` (номер на листе = номер строки). Выбор и причина — `object` и `why` ключа.",
        "",
        "Объектов в индексе: " + ", ".join(f"{kind} {count}" for kind, count in sorted(counts.items())) + ".",
        "",
        "## Модели (`[models.*]`)",
        "",
        "Узлы префабов: сетка → glTF, материалы по подсеткам → JSON, их текстуры без изменений.",
        "",
        "| Ключ | Префаб | Узлы | Почему |",
        "|---|---|---|---|",
        *(f"| `{key}` | `{prefabs.get(spec.prefab, '?')}:{spec.prefab}` | {', '.join(f'`{n}`' for n in spec.nodes)} "
          f"| {spec.why or '—'} |" for key, spec in models.items()),
        "",
        "## Плоские картинки (`[keys.*]`)",
        "",
    ]
    for key, spec in specs.items():
        rows = found.get(key, [])
        chosen = spec.source or "—"
        lines += [f"### `{key}`", "", f"Выбран: `{chosen}`" + (f" — {spec.why}" if spec.why else ""), ""]
        if not rows:
            lines += ["Кандидатов по имени нет." if spec.look else "Ключ без поиска по имени.", ""]
            continue
        lines += ["| # | Бандл | Объект | Тип | Размер |", "|---|---|---|---|---|"]
        for number, row in enumerate(rows, 1):
            lines.append(f"| {number} | `{row.bundle}` | `{row.name}` | {row.type} | {row.width}×{row.height} |")
        lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.census", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None)
    parser.add_argument("--out", type=Path, required=True, help="folder for the index and contact sheets")
    parser.add_argument("--report", type=Path, default=None, help="census report (Markdown)")
    parser.add_argument("--keys", type=Path, default=Path(__file__).resolve().parents[1] / "keys.toml")
    parser.add_argument("--only", default="", help="comma-separated keys for the sheets")
    parser.add_argument("--jobs", type=int, default=4)
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)

    guard = hs.ClosedGuard()
    try:
        guard(force=True)
        client = hs.open_client(args.game)
        with hs.step_lock(args.lock_timeout):
            guard(force=True)
            census(client, args, guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except hs.ClientError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


def census(client: hs.Client, args, guard) -> None:
    specs = load_keys(args.keys)
    index_path = args.out / f"index-{client.build}.csv"
    if index_path.is_file():
        rows = read_index(index_path)
    else:
        rows = build_index(client, args.jobs, guard=guard)
        write_index(rows, index_path)
    print(f"Index: {len(rows)} objects in {index_path}")
    only = {k for k in args.only.split(",") if k}
    found = {key: candidates(rows, spec) for key, spec in specs.items()}
    for key, rows_for_key in found.items():
        if rows_for_key and (not only or key in only):
            guard()
            contact_sheet(client, rows_for_key, f"{key} - {client.build}").save(args.out / f"{key}.png")
    if args.report:
        models = load_models(tomllib.loads(args.keys.read_text(encoding="utf-8")))
        text = report(client, specs, models, rows, found, len(census_files(client)))
        args.report.write_text(text, encoding="utf-8")
        print(f"Report: {args.report}")


if __name__ == "__main__":
    sys.exit(main())
