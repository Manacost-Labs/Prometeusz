"""Exports the Battlegrounds finishers of `scene.toml` `[finishers]` into the pack (docs/finishers.md).

    python -m hp_assets.scene.finishers --game D:\\Hearthstone --out D:\\Hearthpulse\\hs-assets

A finisher (the strike a hero makes at the end of a combat) is a row of the client's BATTLEGROUNDS_FINISHER table; its
settings name a prefab per size and side. Writes `scene/finishers/index.json` (finisher id -> effects), one document
per effect with the meshes, materials, textures and clips it needs, and the manifest's `scene.finishers`: a player
downloads only the finishers its replay has. The full scene build writes the same; this command adds them to an
existing pack without rebuilding the rest, through the same staging copy, verify and swap. Exit 2 while the game or
Battle.net runs.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
import tomllib
from pathlib import Path

from hp_assets import client as hs
from hp_assets.census import load_index
from hp_assets.manifest import remove_unlisted, write_manifest
from hp_assets.scene import director
from hp_assets.scene.build import SPEC_FILE, SceneBuilder, SceneError, client_unity, document
from hp_assets.scene.clips import number
from hp_assets.scene.export import MissingObject, fields
from hp_assets.scene.particles import EffectBuilder
from hp_assets.scene.verify import FINISHERS_VERSION

TABLE = "BATTLEGROUNDS_FINISHER"
FOLDER = "scene/finishers"
# FinisherGameplaySettings field -> the variant in the index (the KO and first-place prefabs are not exported)
VARIANTS = {"SmallPrefab": "small", "SmallOpponentPrefab": "smallOpponent",
            "LargePrefab": "large", "LargeOpponentPrefab": "largeOpponent"}
LARGE_FROM = 15  # damage from which the client takes the large prefab


def prefab_name(value: str | None) -> str:
    """`<name>.prefab:<guid>` or `<name>.asset:<guid>` -> the name."""
    return (value or "").split(":", 1)[0].replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0]


def finisher_rows(records: list[dict], wanted: list[int]) -> dict[int, str]:
    """Finisher id -> the name of its settings asset, for the ids of `scene.toml`."""
    rows = {record["m_ID"]: prefab_name(record.get("m_gameplaySettings")) for record in records}
    if missing := [key for key in wanted if not rows.get(key)]:
        raise MissingObject(f"{TABLE} has no settings for {missing} (update scene.toml)")
    return {key: rows[key] for key in wanted}


class FinisherBuilder(EffectBuilder):
    """An effect whose FSM starts a Timeline: the timeline's tracks join the ops of its run."""

    def __init__(self, builder) -> None:
        super().__init__(builder)
        self.found: dict[str, dict] = {}

    def extend(self, key: str, entry: dict, instance, owner: str, fsm: dict, run: dict) -> dict:
        ops, played = self.timelines(key, entry, instance, owner, fsm, run)
        states = {state["name"]: state for state in fsm["states"]}
        ends = [t + (delay if isinstance(delay := action["params"].get("m_Delay"), int | float) else 0.0)
                for name, t in run["states"] for action in states[name]["actions"]
                if action["action"] == "SpellFinishAction" and action.get("enabled", True)]
        if not ends:
            raise MissingObject(f"finisher {key}: its FSM has no SpellFinishAction, the time of the damage is unknown")
        cues = [self.cue(playable, instance, track, clip, t) for playable, tracks, t in played for track in tracks
                for clip in track["clips"] if track["class"] not in (*director.ACTIVATE, director.ANIMATE)]
        self.found[key] = {"damageAt": number(ends[0]), "cues": sorted(cues, key=lambda cue: cue["t"])}
        return {**run, "ops": ops}

    def cue(self, owner, instance, track: dict, clip: dict, at: float) -> dict:
        """A clip of a track the player does not draw (camera, sound): its class, name and time, a shake's numbers."""
        cue = {"track": track["class"], "name": clip["name"], "t": number(at + clip["t"]),
               "duration": clip["duration"]}
        if track["class"] == director.SHAKE:
            cue["fields"] = fields(self.unity, owner, {k: v for k, v in clip["asset"].items() if k not in (
                "m_GameObject", "m_Script", "m_Enabled", "m_Name")}, instance.paths)
        return cue


def used_pool(effect: dict, section: dict, clips: dict) -> dict:
    """The meshes, materials, textures and clips one effect names, out of the pool all finishers share."""
    names: set[str] = set()

    def visit(value) -> None:
        if isinstance(value, dict):
            for item in value.values():
                visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif isinstance(value, str):
            names.add(value)

    visit(effect)
    materials = [m for m in section["materials"] if m["id"] in names]
    textures = names | {slot["tex"] for m in materials for slot in m["tex"].values() if slot}
    return {"meshes": [m for m in section["meshes"] if m["id"] in names], "materials": materials,
            "textures": [t for t in section["textures"] if t["id"] in textures],
            "clips": {k: v for k, v in clips.items() if k in names}}


def read_table(client, unity) -> list[dict]:
    for obj in client.load(client.bundles_dir / "dbf.unity3d").objects:
        if obj.type.name == "MonoBehaviour" and obj.peek_name() == TABLE:
            return unity.tree(obj)["Records"]
    raise MissingObject(f"no {TABLE} in dbf.unity3d")


def read_settings(client, unity, names: set[str], guard) -> dict[str, dict]:
    """The settings assets of those names (`FinisherGameplaySettings`), from the Battlegrounds bundles."""
    found: dict[str, dict] = {}
    skipped = ("texture", "mesh", "audio", "movie", "sound", "shader", "material")
    for bundle in sorted(client.bundles_dir.glob("*bgs*.unity3d")):
        if any(word in bundle.name for word in skipped):
            continue
        guard()
        for obj in unity.objects(bundle.name).values():
            if obj.type.name != "MonoBehaviour":
                continue
            name = obj.peek_name()
            if name in names and name not in found:
                found[name] = unity.tree(obj)
        if len(found) == len(names):
            break
    if missing := sorted(names - set(found)):
        raise MissingObject(f"finisher settings {missing} are in no Battlegrounds bundle")
    return found


def build_finishers(client, unity, index, root: Path, spec: dict, log=print, guard=hs.no_guard) -> dict | None:
    """Writes `scene/finishers/` and returns the manifest's `scene.finishers`; None without `[finishers]`."""
    wanted = spec.get("finishers", {}).get("ids", [])
    if not wanted:
        return None
    rows = finisher_rows(read_table(client, unity), wanted)
    settings = read_settings(client, unity, set(rows.values()), guard)
    folder = root / FOLDER
    builder = SceneBuilder(unity, index, folder, spec, log, guard)
    effects = FinisherBuilder(builder)
    built: dict[str, dict] = {}
    finishers: dict[str, dict] = {}
    for key, name in rows.items():
        tree = settings[name]
        entry: dict = {"settings": name, "impact": bool(tree.get("ShowImpactEffects"))}
        for field, variant in VARIANTS.items():
            prefab = prefab_name(tree.get(field))
            if not prefab:
                continue
            entry[variant] = prefab
            if prefab not in built:
                built[prefab] = effects.effect(prefab, {"prefab": prefab, "finish": True, "timeline": True})
                log(f"  finisher {prefab}: {len(built[prefab]['systems'])} systems, damage at "
                    f"{effects.found[prefab]['damageAt']} s, length {built[prefab]['length']} s")
        entry["notExported"] = sorted(field for field, value in tree.items()
                                      if field.endswith("Prefab") and field not in VARIANTS and prefab_name(value))
        finishers[str(key)] = entry
    section, clips = builder.pool.section(), builder.pool.clips_json()
    for item in section["meshes"] + section["textures"]:
        if "file" in item:
            item["file"] = f"{FOLDER}/{item['file']}"
    listed = {}
    for prefab, effect in built.items():
        payload = {"version": FINISHERS_VERSION, "space": "unity", **effects.found[prefab], "effect": effect,
                   **used_pool(effect, section, clips)}
        listed[prefab] = {**document(root, f"finishers/{prefab}", payload, indent=None),
                          "damageAt": effects.found[prefab]["damageAt"], "length": effect["length"]}
    entry = document(root, "finishers/index", {"version": FINISHERS_VERSION, "largeFrom": LARGE_FROM,
                                               "finishers": finishers, "effects": listed})
    remove_unlisted(folder, {"index.json", *(f"{prefab}.json" for prefab in listed)})
    for kind, items in (("mesh", section["meshes"]), ("tex", section["textures"])):
        remove_unlisted(folder / "scene" / kind, {Path(item["file"]).name for item in items if "file" in item})
    return entry


def finishers_into_pack(client, out: Path, cache: Path, guard, log=print) -> dict:
    """The finishers added to the live pack `<out>/<build>/`: a staging copy, verified, then swapped in."""
    from hp_assets.build import BuildError, stage_from, swap_in
    from hp_assets.verify import verify

    live = out / client.build
    stage, old = out / f".{client.build}.staging", out / f".{client.build}.old"
    if not (live / "manifest.json").is_file():
        raise SceneError(f"{live / 'manifest.json'} is missing: build the pack first (python -m hp_assets.build)")
    spec = tomllib.loads(SPEC_FILE.read_text(encoding="utf-8"))
    try:
        stage_from(live, stage)
        index = load_index(client, cache, 1, log, guard=guard)
        unity = client_unity(client, cache, log, guard)
        entry = build_finishers(client, unity, index, stage, spec, log, guard)
        if entry is None:
            raise SceneError("scene.toml has no [finishers]")
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        manifest["scene"]["finishers"] = entry
        write_manifest(stage, manifest)
        problems, _ = verify(stage, client.build, current=False)
        if problems:
            raise BuildError("the new pack fails verify, the live one is kept:\n  " + "\n  ".join(problems[:40]))
        guard(force=True)
        swap_in(stage, live, old)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    shutil.rmtree(old, ignore_errors=True)
    return entry


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.scene.finishers", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder with a built pack")
    parser.add_argument("--cache", type=Path, default=None, help="index and downloads (default: <out>/.cache)")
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
            entry = finishers_into_pack(client, args.out, args.cache or args.out / ".cache", guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (hs.ClientError, SceneError, MissingObject, BuildError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Finishers {args.out / client.build / entry['file']}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
