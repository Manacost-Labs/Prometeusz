"""Adds the game's sounds to a pack (`sounds/`, `sounds.json` and the manifest's `sounds` section).

    python -m hp_assets.sounds.build --out D:\\Hearthpulse\\hs-assets [--build 37.2.2.260747]
        [--cards bg|standard|all|none]

The pack must have its scene (`scene/particles.json`: the effects whose FSMs play the board's sounds). Like every
pipeline step it runs only with the game and Battle.net closed (exit 2, also when one starts meanwhile) and holds the
`Hearthpulse.LocalCheck` mutex (exit 3 when it cannot). The work goes into `<out>/.<build>.staging/` (hard links of
the live pack), verified, then swapped in; exit 1 without a pack or when the new pack fails verify, the live pack
stays as it was. A pack without the section plays silently: the sounds are an extra.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path

from hp_assets import client as hs
from hp_assets import sounds as sound_source
from hp_assets.manifest import remove_unlisted, write_if_changed, write_manifest
from hp_assets.renders.build import NoPack, live_pack
from hp_assets.sounds.reader import CARD_SOUND_FIELDS, SoundError, SoundReader

CARDDEF_BUNDLES = "carddef_*.unity3d"
CARD_SOUNDS_VERSION = 1
SOUND_TRACK = "SoundTimelineTrack"


def with_sounds(manifest: dict, section: dict) -> dict:
    """The manifest with `sounds` after `scene` (a rebuild keeps its place)."""
    result = {}
    for key, value in manifest.items():
        if key != "sounds":
            result[key] = value
        if key == "scene":
            result["sounds"] = section
    result.setdefault("sounds", section)
    return result


def read_card_sound_paths(client, guard=hs.no_guard) -> dict[str, dict[str, list[str]]]:
    """Card id -> {play, attack, death: the CardDef's `m_SoundSpellPaths`} of every CardDef that names one."""
    found: dict[str, dict[str, list[str]]] = {}
    for bundle in client.bundles(CARDDEF_BUNDLES):
        guard()
        objects = client.load(bundle).objects
        names = {obj.path_id: obj.peek_name() for obj in objects if obj.type.name == "GameObject"}
        for obj in objects:
            if obj.type.name != "MonoBehaviour":
                continue
            try:
                tree = obj.read_typetree()
            except Exception:  # a behaviour without a typetree is not a CardDef
                continue
            card = names.get(tree.get("m_GameObject", {}).get("m_PathID"))
            if card is None or "m_PlayEffectDef" not in tree:
                continue
            paths = {kind: [p for p in (tree.get(field) or {}).get("m_SoundSpellPaths") or [] if p]
                     for kind, field in CARD_SOUND_FIELDS.items()}
            paths = {kind: value for kind, value in paths.items() if value}
            if paths:
                found.setdefault(card, {}).update(paths)
    return found


def card_sound_paths(client, cache: Path | None, guard=hs.no_guard) -> dict[str, dict[str, list[str]]]:
    """`read_card_sound_paths` once per client build (`cache/cardsounds-<build>.json`)."""
    path = cache / f"cardsounds-{client.build}.json" if cache is not None else None
    if path is not None and path.is_file():
        kept = json.loads(path.read_text(encoding="utf-8"))
        if kept.get("version") == CARD_SOUNDS_VERSION:
            return kept["cards"]
    found = read_card_sound_paths(client, guard)
    if path is not None:
        write_if_changed(path, json.dumps({"version": CARD_SOUNDS_VERSION, "cards": found}, sort_keys=True,
                                          indent=0).encode("utf-8"))
    return found


def effect_sounds(reader: SoundReader, effects: dict, skip: set[str], log=print, guard=hs.no_guard) -> dict:
    """Effect key -> sounds (reader `Sound`s, `delay` from the effect's t = 0) its prefab's FSMs play: the driving
    FSM's states at the times particles.json gives them, another FSM's from its start (`fsm.timeline`)."""
    from hp_assets.scene import fsm as fsm_source

    result = {}
    for key, effect in sorted(effects.items()):
        if key in skip or ":" not in effect.get("source", ""):
            continue
        guard()
        bundle, name = effect["source"].split(":", 1)
        try:
            root = reader.prefab(bundle, name)
        except (OSError, LookupError, ValueError) as error:
            log(f"  effect {key}: {error}")
            continue
        if root is None:
            continue
        found = []
        for path, behaviour in reader.fsms(root):
            if path == effect.get("drivenBy"):
                states = effect.get("states") or []
            else:
                try:
                    tree = reader.unity.tree(behaviour)
                    states = fsm_source.timeline(fsm_source.fsm_json(tree, lambda pointer: None), None, path)["states"]
                except (KeyError, IndexError, TypeError, ValueError):
                    states = []
            for state, at in states:
                for sound in reader.action_sounds(behaviour, state):
                    sound.delay += float(at)
                    found.append(sound)
        if found:
            result[key] = found
    return result


def scene_prefab(scene: dict, name: str) -> tuple[str, str]:
    """(bundle, prefab) of the scene.json entry `<group>.<key>`."""
    group, _, key = name.partition(".")
    entry = scene.get(group, {}).get(key)
    if entry is None or ":" not in entry.get("source", ""):
        raise sound_source.SoundSpecError(f"scene.json has no {name}")
    bundle, prefab = entry["source"].split(", ")[0].split(":", 1)
    return bundle, prefab


def source_sounds(reader: SoundReader, source: sound_source.Source, effects: dict, cards: dict,
                  scene: dict | None = None) -> list:
    """The sounds of a spec source; `effects` the events resolved so far (key -> reader `Sound`s), `scene` the pack's
    scene.json."""
    if source.effect:
        sounds = effects.get(source.effect, [])
    elif source.card:
        sounds = cards.get(source.card, {}).get(source.kind, [])
    else:
        bundle, prefab = scene_prefab(scene or {}, source.scene) if source.scene else (source.bundle, source.prefab)
        root = reader.prefab(bundle, prefab)
        if root is None:
            raise sound_source.SoundSpecError(f"{bundle} has no prefab {prefab}")
        if source.state:
            sounds = reader.state_sounds(root, source.state, source.fsm)
        else:
            sounds = reader.hierarchy_sounds(root, source.node)
    return [type(s)(s.clips, s.weights, s.volume * source.volume,
                    (s.pitch[0] * source.pitch, s.pitch[1] * source.pitch), s.delay + source.delay, s.source)
            for s in sounds]


def finisher_sounds(reader: SoundReader, root: Path, manifest: dict, guard=hs.no_guard) -> dict[str, list]:
    """`finisher.<file>` (the scene's name for a finisher's effect) -> the sounds of its Timeline: the cues of its
    document in `scene/finishers/` name the SoundDefs in its prefab and their times."""
    index = ((manifest.get("scene") or {}).get("finishers") or {}).get("file")
    if not index or not (root / index).is_file():
        return {}
    result = {}
    for name, entry in json.loads((root / index).read_text(encoding="utf-8")).get("effects", {}).items():
        guard()
        document = json.loads((root / entry["file"]).read_text(encoding="utf-8"))
        prefab = reader.prefab(*document["effect"]["source"].split(":", 1))
        sounds = []
        for cue in document.get("cues", []):
            if cue["track"] == SOUND_TRACK:
                sounds += [replace(sound, delay=sound.delay + cue["t"])
                           for sound in reader.hierarchy_sounds(prefab, cue["name"])]
        if sounds:
            result[f"finisher.{name}"] = sounds
    return result


def wanted_cards(root: Path, manifest: dict, which: str, sets: list[str]) -> set[str]:
    """The cards whose sounds go in: `bg` the pack's cards.json, `standard` and the Constructed cards of `sets`,
    `all` and every Constructed card, `none` none."""
    if which == "none":
        return set()
    cards = set(json.loads((root / manifest.get("cards", "cards.json")).read_text(encoding="utf-8")))
    standard = (manifest.get("standard") or {}).get("cards") or {}
    if which in ("standard", "all") and standard.get("file") and (root / standard["file"]).is_file():
        constructed = json.loads((root / standard["file"]).read_text(encoding="utf-8"))
        if which == "standard":
            missing = set(sets) - {card.get("set") for card in constructed.values()}
            if missing or not sets:
                raise sound_source.SoundSpecError(f"standard_sets: no cards of {sorted(missing) or 'any set'}")
            constructed = {card for card, about in constructed.items() if about.get("set") in sets}
        cards |= set(constructed)
    return cards


def kept_clips(root: Path, manifest: dict) -> dict[str, dict]:
    """The clips the pack already has, in this encoding: `{id: entry}`."""
    path = root / ((manifest.get("sounds") or {}).get("file") or sound_source.INDEX_FILE)
    if not path.is_file():
        return {}
    index = json.loads(path.read_text(encoding="utf-8"))
    return index.get("clips", {}) if index.get("encoding") == sound_source.ENCODING else {}


def build_sounds(client, root: Path, cache: Path, which: str = "bg", spec: dict | None = None, log=print,
                 guard=hs.no_guard, unity=None) -> dict:
    """Writes `sounds/` and `sounds.json` into the pack in `root`; returns the manifest's `sounds` section."""
    from hp_assets.scene.build import client_unity

    spec = spec if spec is not None else sound_source.load_spec()
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    particles = ((manifest.get("scene") or {}).get("particles") or {}).get("file")
    if not particles or not (root / particles).is_file():
        raise NoPack(f"{root} has no scene particles (scene.particles): build the scene first")
    effects_doc = json.loads((root / particles).read_text(encoding="utf-8")).get("effects", {})
    scene_file = manifest["scene"].get("file")
    scene = json.loads((root / scene_file).read_text(encoding="utf-8")) if scene_file else {}
    unity = unity or client_unity(client, cache, log, guard)
    reader = SoundReader(unity, client, log=log)
    store = sound_source.ClipStore()

    started = time.monotonic()
    effects = effect_sounds(reader, effects_doc, set(spec.get("skip", [])), log, guard)
    effects |= finisher_sounds(reader, root, manifest, guard)
    for key, number in spec.get("playlists", {}).items():
        for kind, sound in reader.playlist(number).items():
            effects[key if kind == "music" else f"{key}.{kind}"] = [sound]
    log(f"  effects with sounds: {len(effects)} of {len(effects_doc)} ({time.monotonic() - started:.0f} s)")

    wanted = wanted_cards(root, manifest, which, spec.get("standard_sets", []))
    paths = card_sound_paths(client, cache, guard) if wanted or spec.get("events") else {}
    cards_json: dict[str, dict] = {}
    english: dict[str, dict] = {}
    for lang, locale in sound_source.LANGS.items():
        guard()
        localized = reader if not locale else reader.with_locale(locale)
        by_card = {}
        needed = wanted | {s["card"] for sources in spec.get("events", {}).values() for s in sources if s.get("card")}
        for card in sorted(needed & set(paths)):
            guard()
            sounds = localized.card_sounds({CARD_SOUND_FIELDS[k]: {"m_SoundSpellPaths": v}
                                            for k, v in paths[card].items()})
            if sounds:
                by_card[card] = sounds
        if lang == "en":
            english = by_card
        cards_json[lang] = {card: {kind: sound_source.unique_sounds(sound_source.sound_json(s, store) for s in sounds)
                                   for kind, sounds in kinds.items()}
                            for card, kinds in by_card.items() if card in wanted}
        took = time.monotonic() - started
        log(f"  cards with sounds ({lang}): {len(cards_json[lang])} of {len(wanted)} ({took:.0f} s)")

    # An `effect` source names an event as resolved so far: an effect's own sounds and the spec's sources before it.
    resolved = {key: list(sounds) for key, sounds in effects.items()}
    for key in spec.get("events", {}):
        found = []
        for source in sound_source.sources_of(spec, key):
            found += source_sounds(reader, source, resolved, english, scene)
        if not found:
            log(f"  event {key}: no sound found")
        resolved[key] = [*resolved.get(key, []), *found]
    events: dict[str, list[dict]] = {key: [sound_source.sound_json(s, store) for s in sounds]
                                     for key, sounds in resolved.items()}
    events = {key: sound_source.unique_sounds(value) for key, value in events.items() if value}

    def decode(clip) -> bytes:
        samples = unity.get(clip.bundle, clip.path_id).read().samples
        if not samples:
            raise ValueError("no samples")
        return next(iter(samples.values()))

    log(f"  encoding {len(store.refs)} clips")
    failed = set(store.write(root, decode, log, guard, kept_clips(root, manifest)))
    limits = [{"limit": limit, "clips": {store(clip): round(share, 3) for clip, share in group}}
              for limit, group in reader.playback_limits(list(store.refs.values()))]
    index = sound_source.index_json(events, cards_json, store.entries, failed, limits)
    removed = remove_unlisted(root / sound_source.FOLDER, {Path(e["file"]).name for e in index["clips"].values()})
    if removed:
        log(f"  removed {len(removed)} old clips")
    section = sound_source.section_json(root, index)
    if reader.unresolved:
        log(f"  {len(reader.unresolved)} sound references the catalog does not resolve (left out)")
    if failed:
        log(f"  {len(failed)} clips could not be decoded (left out)")
    return section


def sounds_into_pack(out: Path, build: str, cache: Path, game: Path | None, which: str, log=print,
                     guard=hs.no_guard) -> dict:
    """The sounds of the live `<out>/<build>/` rebuilt in its staging copy, verified, then swapped in."""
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
        client = hs.open_client(game)
        section = build_sounds(client, stage, cache, which, log=log, guard=guard)
        manifest = json.loads((stage / "manifest.json").read_text(encoding="utf-8"))
        write_manifest(stage, with_sounds(manifest, section))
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


def main(argv: list[str] | None = None, log: Callable[[str], None] = print) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.sounds.build", description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True, help="hs-assets folder")
    parser.add_argument("--build", default=None, help="pack folder name (default: current.json's)")
    parser.add_argument("--cache", type=Path, default=None, help="client indexes (default: <out>/.cache)")
    parser.add_argument("--game", type=Path, default=None, help="game folder (default: from the registry)")
    parser.add_argument("--cards", choices=("bg", "standard", "all", "none"), default="bg",
                        help="card voices: the Battlegrounds cards (default), and those of Standard, and every "
                             "Constructed one, or none")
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
            section = sounds_into_pack(args.out, build, cache, args.game, args.cards, log, guard)
    except hs.ClientRunning as error:
        print(error, file=sys.stderr)
        return hs.EXIT_CLIENT_RUNNING
    except hs.LockNotTaken as error:
        print(error, file=sys.stderr)
        return hs.EXIT_LOCK
    except (NoPack, BuildError, SoundError, sound_source.SoundSpecError, hs.ClientError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    log(f"Sounds {args.out / build / sound_source.FOLDER}: {section['count']} clips, "
        f"{section['bytes'] / 2**20:.1f} MB, {section['events']} events, cards "
        + ", ".join(f"{lang} {n}" for lang, n in section["cards"].items())
        + f", {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
