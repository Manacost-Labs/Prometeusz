"""Exports the Battlegrounds 3D scene of the client into the pack (`scene/` and the manifest's `scene` section).

    python -m hp_assets.scene.build --game D:\\Hearthstone --out D:\\HeartLens-main\\hs-assets

Writes `<out>/<build>/scene/{scene,layout,clips,fsm}.json`, `scene/mesh/*.bin`, `scene/tex/*.webp` and replaces only
`scene` in an existing `manifest.json` (the full pack is `python -m hp_assets.build`, which calls `build_scene`).
Exit 2 while the game or Battle.net runs. A rebuild of the same client rewrites nothing.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import tomllib
from dataclasses import fields as dataclass_fields
from pathlib import Path

from hp_assets import client as hs
from hp_assets.art import art_webp
from hp_assets.census import ObjectIndex, load_index
from hp_assets.manifest import remove_unlisted, sha256_hex, write_if_changed, write_manifest
from hp_assets.scene import layout as layout_source
from hp_assets.scene.clips import clip_json
from hp_assets.scene.export import Instance, Part, Pool, PrefabWalker
from hp_assets.scene.fsm import EASE_TYPES, fsm_json
from hp_assets.scene.unity import Unity, load_cab_index, typetree_generator
from hp_assets.scene.verify import SCENE_VERSION

SPEC_FILE = Path(__file__).with_name("scene.toml")


def part_of(entry: dict) -> Part:
    known = {f.name for f in dataclass_fields(Part)}
    unknown = set(entry) - known - {"attach", "tag"}
    if unknown:
        raise ValueError(f"scene.toml: unknown fields {sorted(unknown)} in {entry.get('prefab')}")
    return Part(**{k: tuple(v) if isinstance(v, list) else v for k, v in entry.items() if k in known})


def find_root(unity: Unity, index: ObjectIndex, part: Part):
    """The root Transform of a prefab: from the object index by name, else from the bundle `scene.toml` names."""
    rows = index.by_name.get(("Prefab", part.prefab))
    if rows:
        return unity.get(rows[0].bundle, rows[0].path_id)
    if part.bundle:
        for obj in unity.objects(part.bundle).values():
            if obj.type.name != "Transform":
                continue
            transform = unity.tree(obj)
            if transform["m_Father"]["m_PathID"]:
                continue
            owner = unity.get(part.bundle, transform["m_GameObject"]["m_PathID"])
            if unity.name_of(owner) == part.prefab:
                return obj
    raise LookupError(f"prefab {part.prefab} is neither in the object index nor in {part.bundle or 'a named bundle'}"
                      " (run hp_assets.census and update scene.toml)")


def merged(instances: list[Instance]) -> Instance:
    """Several prefabs of one board as one instance; transform indices of later parts are shifted."""
    result = Instance(prefab="+".join(i.prefab for i in instances), source=instances[0].source)
    for instance in instances:
        shift = len(result.transforms)
        result.transforms += [{**t, "parent": t["parent"] + shift if t["parent"] >= 0 else -1}
                              for t in instance.transforms]
        result.nodes += [{**n, "t": n["t"] + shift} for n in instance.nodes]
        result.colliders += [{**c, "t": c["t"] + shift} for c in instance.colliders]
        for name in ("behaviours", "animations", "animators", "particles", "lights", "cameras", "fsms", "clips"):
            getattr(result, name).extend(getattr(instance, name))
    result.source = ", ".join(i.source for i in instances)
    return result


class SceneBuilder:
    def __init__(self, client, root: Path, cache: Path, index: ObjectIndex, spec: dict, log=print) -> None:
        self.unity = Unity(client, load_cab_index(client, cache, log), typetree_generator(client))
        self.index = index
        self.pool = Pool(self.unity, self.shader_name, root, art_webp)
        self.walker = PrefabWalker(self.unity, self.pool)
        self.root, self.spec, self.log = root, spec, log
        self.clips: dict[str, dict] = {}
        self.clip_sources: dict[str, str] = {}
        self.fsms: dict[str, dict] = {}

    def shader_name(self, shader) -> str | None:
        row = self.index.get("Shader", shader.path_id)
        if row is not None:
            return row.name
        return self.unity.tree(shader).get("m_ParsedForm", {}).get("m_Name")

    def walk(self, entry: dict, board: bool = False) -> Instance:
        part = part_of({"root_identity": not board, **entry})
        return self.walker.walk(find_root(self.unity, self.index, part), part)

    def add_clips(self, instance: Instance) -> None:
        for clip in instance.clips:
            self.add_clip(clip)

    def add_fsms(self, owner: str, instance: Instance) -> list[str]:
        keys = []
        for item in instance.fsms:
            obj = item["obj"]

            def ref(pointer, obj=obj):
                if pointer and pointer.get("m_FileID") == 0 and pointer.get("m_PathID") in instance.paths:
                    return {"node": instance.paths[pointer["m_PathID"]]}
                target = self.unity.deref(obj, pointer)
                if target is None:
                    return None
                if target.type.name == "AnimationClip":
                    self.add_clip(target)
                return self.unity.label(target)

            key = f"{owner}|{item['path']}"
            self.fsms[key] = {"owner": owner, "path": item["path"], **fsm_json(self.unity.tree(obj), ref)}
            keys.append(key)
        return keys

    def add_clip(self, clip) -> None:
        name = self.unity.name_of(clip)
        source = self.unity.label(clip)
        if name in self.clips:
            if self.clip_sources[name] != source:
                self.log(f"  clip {name}: {source} has the same name as {self.clip_sources[name]}; first kept")
            return
        self.clips[name] = clip_json(self.unity.tree(clip))
        self.clip_sources[name] = source

    def boards(self) -> dict:
        result = {}
        for name, entry in self.spec["boards"].items():
            instance = merged([self.walk(part, board=True) for part in entry["parts"]])
            self.add_clips(instance)
            data = instance.json()
            data["why"] = entry.get("why", "")
            result[name] = data
            self.log(f"  board {name}: {len(instance.nodes)} nodes")
        return result

    def actors(self) -> dict:
        result = {}
        for name, entry in self.spec["actors"].items():
            instance = self.walk(entry)
            self.add_clips(instance)
            data = instance.json()
            if "attach" in entry:
                data["attach"] = entry["attach"]
            data["fsm"] = self.add_fsms(f"actor:{name}", instance)
            data["why"] = entry.get("why", "")
            result[name] = data
            self.log(f"  actor {name}: {len(instance.nodes)} nodes")
        return result

    def spells(self) -> dict:
        result = {}
        for name, entry in self.spec["spells"].items():
            # attached to the actor root keeping the prefab's own root transform (Actor.LoadSpell, code)
            instance = self.walk({"root_identity": False, **entry})
            self.add_clips(instance)
            data = instance.json()
            data["tag"] = entry.get("tag")
            data["fsm"] = self.add_fsms(f"spell:{name}", instance)
            data["why"] = entry.get("why", "")
            result[name] = data
            self.log(f"  spell {name}: {len(instance.nodes)} nodes, {len(data['fsm'])} FSMs")
        return result

    def spell_table(self) -> list[dict]:
        """Card_Play_Ally_SpellTable: spell type -> spell prefab for every keyword the client knows."""
        entry = self.spec.get("spell_table")
        if not entry:
            return None
        instance = self.walk({**entry, "render": False})
        table = next((b for b in instance.behaviours if b["class"] == "SpellTable"), None)
        if table is None:
            raise LookupError(f"{entry['prefab']}: no SpellTable behaviour")
        # "Card_Play_Ally_Taunt.prefab:<guid>" -> the prefab's root name; the SpellType enum names are code
        return [{"type": row["m_Type"], "prefab": row["m_SpellPrefabName"].split(":", 1)[0].removesuffix(".prefab")}
                for row in table["fields"].get("m_Table", []) if row.get("m_SpellPrefabName")]

    def extra_clips(self) -> None:
        """Clips the spec names that no exported Animation component lists (hero attack, socket-in)."""
        wanted = [c for c in self.spec.get("clips", {}).get("names", []) if c not in self.clips]
        bundles = self.spec.get("clips", {}).get("bundles", [])
        for bundle in bundles:
            if not wanted:
                break
            for obj in self.unity.objects(bundle).values():
                if obj.type.name == "AnimationClip" and self.unity.name_of(obj) in wanted:
                    wanted.remove(self.unity.name_of(obj))
                    self.add_clip(obj)
        if wanted:
            raise LookupError(f"clips not found in {bundles}: {wanted} (update scene.toml)")


def document(root: Path, name: str, payload: dict) -> dict:
    data = (json.dumps(payload, ensure_ascii=False, indent=1, allow_nan=False) + "\n").encode("utf-8")
    file = f"scene/{name}.json"
    write_if_changed(root / file, data)
    return {"file": file, "sha256": sha256_hex(data)}


def build_scene(client, root: Path, cache: Path, jobs: int = 4, spec_file: Path = SPEC_FILE, log=print,
                index: ObjectIndex | None = None) -> dict:
    """Writes `scene/` of the pack and returns the manifest's `scene` section."""
    spec = tomllib.loads(spec_file.read_text(encoding="utf-8"))
    index = index or load_index(client, cache, jobs, log)
    builder = SceneBuilder(client, root, cache, index, spec, log)
    boards, actors, spells = builder.boards(), builder.actors(), builder.spells()
    layout = layout_source.layout_json(builder, spec["layout"])
    spell_table = builder.spell_table()
    builder.extra_clips()
    scene = {
        "version": SCENE_VERSION,
        "space": "unity",
        "camera": layout["camera"],
        "boards": boards,
        "actors": actors,
        "spells": spells,
        "spellTable": spell_table,
        **builder.pool.section(),
    }
    clips = {"version": SCENE_VERSION, "sources": dict(sorted(builder.clip_sources.items())),
             "clips": dict(sorted(builder.clips.items()))}
    fsm = {"version": SCENE_VERSION, "easeTypes": EASE_TYPES, "fsms": dict(sorted(builder.fsms.items()))}
    section = document(root, "scene", scene)
    section["layout"] = document(root, "layout", layout)
    section["clips"] = document(root, "clips", clips)
    section["fsm"] = document(root, "fsm", fsm)
    remove_unlisted(root / "scene" / "mesh", {Path(m["file"]).name for m in scene["meshes"]})
    remove_unlisted(root / "scene" / "tex", {Path(t["file"]).name for t in scene["textures"] if "file" in t})
    remove_unlisted(root / "scene", {"scene.json", "layout.json", "clips.json", "fsm.json"})
    section["counts"] = {
        "nodes": sum(len(i["nodes"]) for group in (boards, actors, spells) for i in group.values()),
        "meshes": len(scene["meshes"]),
        "materials": len(scene["materials"]),
        "textures": len(scene["textures"]),
        "clips": len(clips["clips"]),
        "fsms": len(fsm["fsms"]),
    }
    return section


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.scene.build", description=__doc__.splitlines()[0])
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--cache", type=Path, default=None, help="index and downloads (default: <out>/.cache)")
    parser.add_argument("--jobs", type=int, default=4)
    args = parser.parse_args(argv)

    if running := hs.running_processes():
        print(hs.client_running_message(running), file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    client = hs.open_client(args.game)
    root = args.out / client.build
    manifest_path = root / "manifest.json"
    if not manifest_path.is_file():
        print(f"{manifest_path} is missing: build the pack first (python -m hp_assets.build)", file=sys.stderr)
        return 1
    started = time.monotonic()
    with hs.machine_lock():
        if running := hs.running_processes():  # the game may have started while this run waited for the lock
            print(hs.client_running_message(running), file=sys.stderr)
            return hs.EXIT_CLIENT_RUNNING
        section = build_scene(client, root, args.cache or args.out / ".cache", args.jobs)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))  # under the lock: a full build may write it
        write_manifest(root, {**manifest, "scene": section})
    print(f"Scene {root / 'scene'}: {section['counts']}, {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
