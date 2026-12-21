"""Build a separate Battlegrounds appearance overlay from local resources. Never update the input pack."""

import argparse
import json
import re
import sys
from pathlib import Path

from hp_assets import client as hs
from hp_assets.census import load_index
from hp_assets.manifest import manifest_bytes, sha256_hex, write_if_changed, write_manifest
from hp_assets.scene.build import SceneBuilder, SceneError, client_unity
from hp_assets.scene.export import MissingObject
from hp_assets.scene.table_styles import HEIGHT, STYLES, WIDTH, table_bytes

DEFAULT = "Default_C_Board"
TAVERN = "Default_1T_Board"
TABLE = "BATTLEGROUNDS_BOARD_SKIN"


def read_file(root: Path, relative: str) -> dict:
    file = (root / relative).resolve()
    if not file.is_relative_to(root.resolve()):
        raise SceneError(f"Outside the source pack: {relative}")
    return json.loads(file.read_bytes())


def prefab(value: str) -> str:
    """The desktop fields have values such as 'Default_C_Board.prefab:<guid>'."""
    name = value.split(":", 1)[0].replace("\\", "/").rsplit("/", 1)[-1].removesuffix(".prefab")
    if name and (not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_ -]{0,95}", name) or "_Phone" in name):
        raise SceneError(f"Invalid desktop board prefab {name!r}")
    return name


def skin_rows(records: list[dict]) -> list[tuple[int, str, str]]:
    """Only DBF ids paired with the desktop prefab in the same record. Never number the prefab census."""
    rows: dict[int, tuple[str, str]] = {}
    seen: set[str] = set()
    for rec in records:
        combat = prefab(rec.get("m_fullBoardPrefab") or "")
        if not combat:
            continue
        key = next((rec[k] for k in ("ID", "Id", "id", "m_ID", "m_id", "m_Id") if k in rec), None)
        if type(key) is not int or not 0 < key <= 0x7FFFFFFF or key in rows or combat in seen:
            raise SceneError(f"{TABLE}: missing or duplicate id/prefab for {combat}")
        if (key == 1) != (combat == DEFAULT):
            raise SceneError(f"{TABLE}: conflicting default id for {combat}")
        rows[key] = (combat, prefab(rec.get("m_fullTavernBoardPrefab") or "") or TAVERN)
        seen.add(combat)
    return [(key, *row) for key, row in sorted(rows.items()) if key != 1]


def database(client, unity) -> list[dict]:
    for obj in client.load(client.bundles_dir / "dbf.unity3d").objects:
        if obj.type.name == "MonoBehaviour" and obj.peek_name() == TABLE:
            return unity.tree(obj)["Records"]
    raise SceneError(f"No {TABLE} in dbf.unity3d")


def title(name: str) -> str:
    clean = re.sub(r"(_1C|_1)?(_Board)?( 1)?$", "", name)
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", clean)


def save_skin(out: Path, key: str, entry: dict, boards: dict, pool: dict) -> dict:
    """Write a small per-skin document; paths inside the pool always refer to the pack root."""
    for phase, board in boards.items():
        if not any(n.get("visible") for n in board["nodes"]):
            raise SceneError(f"{key}: no visible {phase} meshes")
    data = manifest_bytes({"version": 1, "boards": boards, **pool})
    file = f"scene/skins/{key}/board.json"
    write_if_changed(out / file, data)
    return {**entry, "file": file, "sha256": sha256_hex(data)}


def native_skin(builder: SceneBuilder, out: Path, key: int, combat: str, tavern: str) -> dict:
    """A missing custom tavern means keep the player's regular tavern, including its animated corners."""
    boards = {"combat": builder.walk({"prefab": combat}, board=True).json()}
    entry = {"prefab": combat, "dbfId": key, "name": {"en": title(combat)}}
    if tavern != TAVERN:
        boards["tavern"] = builder.walk({"prefab": tavern}, board=True).json()
        entry["tavern"] = tavern
    builder.pose_states([boards])
    pool = builder.pool.section()
    for item in pool["meshes"] + pool["textures"]:
        if "file" in item:
            item["file"] = f"scene/skins/{key}/" + item["file"]
    return save_skin(out, str(key), entry, boards, pool)


def native_boards(client, out: Path, cache: Path, wanted: set[int], guard) -> list[dict]:
    unity = client_unity(client, cache, guard=guard)
    rows = skin_rows(database(client, unity))
    if wanted:
        unknown = wanted - {key for key, _, _ in rows}
        if unknown:
            raise SceneError(f"Unknown extra skin ids in {TABLE}: {sorted(unknown)}")
    if not rows:
        raise SceneError(f"{TABLE} has no extra desktop boards")
    index = load_index(client, cache, jobs=1, guard=guard)
    catalog = []
    for key, combat, tavern in rows:
        if wanted and key not in wanted:
            continue
        guard(force=True)
        builder = SceneBuilder(unity, index, out / "scene" / "skins" / str(key), {}, guard=guard)
        catalog.append(native_skin(builder, out, key, combat, tavern))
    return catalog


def visible_branch(instance: dict, nodes: list[dict], offset: int = 0) -> tuple[list[dict], list[dict]]:
    """Keep the rendered nodes and their ancestors only, preserving the original parent-before-child order."""
    transforms = instance["transforms"]
    used = set()
    for node in nodes:
        index = node["t"]
        while index != -1 and index not in used:
            if not 0 <= index < len(transforms) or transforms[index]["parent"] >= index:
                raise SceneError("Invalid board hierarchy")
            used.add(index)
            index = transforms[index]["parent"]
    mapped = {old: new for new, old in enumerate(sorted(used), offset)}
    branch = [{**transforms[i], "parent": mapped.get(transforms[i]["parent"], -1)} for i in mapped]
    return branch, [{**n, "t": mapped[n["t"]]} for n in nodes]


def local_scenery(scene: dict, out: Path) -> dict:
    """Keep both Battlegrounds play surfaces and their controls; replace their scenery with Stormwind's.

    Unlike the viewer's built-in Stormwind preset this keeps the changing surface, using the standard tabletop.
    Reference pack files in place. No mesh, texture, recording id or fictional DBF row is generated.
    """
    standard = scene["boards"].get("standard", {})
    scenery = [n for n in standard.get("nodes", []) if n.get("visible") and re.match(
        r"STW/(TableTop$|Board_STW/(STW_(Church|ClockTower|GryphonTower|Inn)Projected|Ground_)"
        r"|Clickables/(Lamp_Clickable|STW_Flag|STW_InnDoor|WellBucket_Clickable|STW_WellDamage"
        r"|STW_ClockTowerClickable|ClockTower_Damage|STW_ShingleFall)/)", n["path"]
    ) and "STW_Gryphon_Animated" not in n["path"]]
    if not scenery:
        raise SceneError("The pack has no Stormwind scenery")
    boards = {}
    for phase in ("combat", "tavern"):
        original = scene["boards"][phase]
        base = [n for n in original["nodes"] if n.get("visible") and not re.search(
            r"/(Corners/|[^/]*GroundCorners_|TableTop$)", n["path"])]
        if not base:
            raise SceneError(f"No {phase} board in the source pack")
        transforms, surface = visible_branch(original, base)
        extra, decor = visible_branch(standard, scenery, len(transforms))
        boards[phase] = {
            "transforms": transforms + extra,
            "nodes": surface + decor,
            "behaviours": [b for b in original.get("behaviours", []) if (b.get("fields") or {}).get("m_AmbientColor")],
        }
    entry = {"prefab": "Viewer_StormwindScenery", "viewer": True,
             "name": {"en": "Stormwind surroundings", "ru": "Окрестности Штормграда"}}
    return save_skin(out, "surroundings", entry, boards, board_pool(scene, boards))


def board_pool(scene: dict, boards: dict) -> dict:
    """Include just the mesh, texture and material descriptions the selected boards use."""
    nodes = [n for board in boards.values() for n in board["nodes"]]
    meshes = {n["mesh"] for n in nodes}
    materials = {m for n in nodes for m in n["mats"] if m}
    defs = [m for m in scene["materials"] if m["id"] in materials]
    textures = {slot["tex"] for m in defs for slot in m["tex"].values() if slot}
    return {
        "meshes": [m for m in scene["meshes"] if m["id"] in meshes], "materials": defs,
        "textures": [t for t in scene["textures"] if t["id"] in textures],
    }


def table_style(scene: dict, out: Path, style: str) -> dict:
    """A complete version 1 document for earlier viewers. Current viewers reuse the live table and its rigs."""
    boards = {}
    materials, textures = [], []
    for phase in ("combat", "tavern"):
        original = scene["boards"][phase]
        transforms, nodes = visible_branch(original, [n for n in original["nodes"] if n.get("visible")])
        surfaces = [node for node in nodes if re.search(r"/PlaySurface\d+$", node["path"])]
        if not surfaces or any(len(n["mats"]) != 1 for n in surfaces):
            raise SceneError(f"No usable {phase} play surface in the source pack")
        key = f"Viewer_{style}_{phase}"
        for node in surfaces:
            node["mats"] = [key]
        boards[phase] = {
            "transforms": transforms, "nodes": nodes,
            "behaviours": [b for b in original.get("behaviours", []) if (b.get("fields") or {}).get("m_AmbientColor")],
        }
        data = table_bytes(style, phase)
        path = f"scene/skins/{style}/{phase}.webp"
        write_if_changed(out / path, data)
        textures.append({
            "id": key, "file": path, "name": key, "sha256": sha256_hex(data), "quality": 90,
            "w": WIDTH, "h": HEIGHT, "wrap": [1, 1], "source": f"derived:{style}.{phase}",
        })
        materials.append({
            "id": key, "name": key, "shader": "Hero/Diffuse/Diffuse", "queue": 2000, "floats": {}, "colors": {},
            "tex": {"_MainTex": {"tex": key, "scale": [1, 1], "offset": [0, 0]}},
        })
    pool = board_pool(scene, boards)
    pool["materials"].extend(materials)
    pool["textures"].extend(textures)
    english, russian = STYLES[style]
    entry = {"prefab": f"Viewer_{style}", "viewer": True, "name": {"en": english, "ru": russian}}
    return save_skin(out, style, entry, boards, {**pool, "surfaceOnly": True})


def overlay(pack: Path, out: Path, *, game: Path | None = None, wanted: set[int] | None = None,
            scenery: bool = False, table_styles: bool = False, guard=hs.no_guard) -> dict:
    pack, out = pack.resolve(), out.resolve()
    if out.is_relative_to(pack) or pack.is_relative_to(out) or (out.exists() and any(out.iterdir())):
        raise SceneError("Use a fresh output directory separate from the source pack")
    if not game and (wanted or not (scenery or table_styles)):
        raise SceneError("Use --scenery or --table-styles for pack-only input, --game for additional DBF boards")
    manifest = read_file(pack, "manifest.json")
    section = manifest["scene"]
    if section.get("boardSkins"):
        raise SceneError("Use the original pack without a previous appearance overlay")
    catalog = []
    if game:
        guard(force=True)
        client = hs.open_client(game)
        if client.build != manifest["client"]["build"]:
            raise SceneError("The supplied client and source pack must have the same build")
        # Work in a separate cache. If available, reuse the pack's existing local indexes without modifying them.
        cache = out.with_name(out.name + "-work")
        if cache.resolve().is_relative_to(pack) or cache.exists() or cache.is_symlink():
            raise SceneError("Choose a fresh output name with a free -work sibling")
        for source in (f"index-{client.build}.csv", f"cabs-{client.build}.json"):
            original = pack.parent / ".cache" / source
            if original.is_file():
                write_if_changed(cache / source, original.read_bytes())
        catalog.extend(native_boards(client, out, cache, wanted or set(), guard))
    if scenery or table_styles:
        scene = read_file(pack, section["file"])
        if scenery:
            catalog.append(local_scenery(scene, out))
        if table_styles:
            catalog.extend(table_style(scene, out, style) for style in STYLES)
    if section.get("layout"):
        light = read_file(pack, section["layout"]["file"]).get("light")
        if light:
            section["lighting"] = light
    section["boardSkins"] = catalog
    guard(force=True)
    return write_manifest(out, manifest)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, required=True, help="existing build directory containing manifest.json")
    parser.add_argument("--out", type=Path, required=True, help="fresh overlay directory outside the pack")
    parser.add_argument("--scenery", action="store_true", help="add the scenery preset from the pack alone")
    parser.add_argument("--table-styles", action="store_true", help="add three original viewer table surfaces")
    parser.add_argument("--game", type=Path, help="explicit local source of the same build, for native board skins")
    parser.add_argument("--skin", type=int, action="append", help="include only this DBF id (repeatable, default all)")
    hs.add_lock_timeout(parser)
    args = parser.parse_args(argv)
    try:
        # A pack-only preview never opens the client or publishes anything. Only a client read needs a patch guard.
        guard = hs.ClosedGuard() if args.game else hs.no_guard
        guard(force=True)
        with hs.step_lock(args.lock_timeout):
            result = overlay(args.pack, args.out, game=args.game, wanted=set(args.skin or []),
                             scenery=args.scenery, table_styles=args.table_styles, guard=guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, SceneError, MissingObject, ValueError, OSError, KeyError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Appearance overlay {args.out}: {len(result['scene']['boardSkins'])} boards")
    return 0


if __name__ == "__main__":
    sys.exit(main())
