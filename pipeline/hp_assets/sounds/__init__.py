"""Game sounds for the pack: the board's sounds and the cards' voices, encoded small for the browser.

The sounds are the client's own (`reader.py`: SoundDefs, the clips they name, the FSM actions that play them). Each
clip becomes one Ogg Opus file, mono, under `sounds/<name>.<hash>.ogg`; `sounds.json` says which sound plays for
what (docs/assets.md "Sounds"):

- `events`: an effect of `scene/particles.json` plays the sounds its FSM plays, at the time of the state that plays
  them; `sounds.toml` adds sources for an effect whose sound the game plays from code (the attack's impact) and names
  board events no effect covers (the turn's start, the tavern's refresh);
- `cards`: per language, a card's `play`, `attack` and `death` sounds from its CardDef (its voice and its underlay).

A sound is `{clips, weights?, volume, pitch?, delay?}`: one clip picked by weight, at `volume`, a pitch picked in
`pitch`, `delay` seconds after the event. The manifest's `sounds` section names `sounds.json` and counts the files.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import tomllib
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from hp_assets.manifest import sha256_hex, write_if_changed

SPEC_FILE = Path(__file__).with_name("sounds.toml")
INDEX_FILE = "sounds.json"
FOLDER = "sounds"
VERSION = 1
SAMPLE_RATE = 48000  # Opus runs at 48 kHz; the client's clips are 48 kHz
# libsndfile's Opus compression level: 0.85 is about 44 kbps on noise, less on the game's sounds (VBR)
COMPRESSION_LEVEL = 0.85
ENCODING = {"codec": "opus", "container": "ogg", "channels": 1, "rate": SAMPLE_RATE, "level": COMPRESSION_LEVEL}
LANGS = {"en": "", "ru": "ruru"}  # player language -> catalog locale of the voices ("" the base catalog: enUS)
CARD_KINDS = ("play", "attack", "death")
SAFE = re.compile(r"[^0-9A-Za-z_.-]+")


class SoundSpecError(Exception):
    """sounds.toml names something the client does not have, or is not of its form."""


@dataclass(frozen=True)
class Source:
    """A spec source: a prefab's SoundDefs (`bundle` + `prefab`, or `scene`: the prefab of an entry of scene.json such
    as `spells.frozen`; `node` one GameObject of it), what a state of its FSM plays (`state`, `fsm` the node of the
    FSM), a card's sounds (`card` + `kind`), or an effect's (`effect`); at `delay` s, `volume` and `pitch` times its
    own."""

    bundle: str = ""
    prefab: str = ""
    scene: str = ""
    node: str | None = None
    state: str = ""
    fsm: str | None = None
    card: str = ""
    kind: str = "play"
    effect: str = ""
    delay: float = 0.0
    volume: float = 1.0
    pitch: float = 1.0


def load_spec(path: Path = SPEC_FILE) -> dict:
    spec = tomllib.loads(path.read_text(encoding="utf-8"))
    for key, sources in spec.get("events", {}).items():
        if not isinstance(sources, list):
            raise SoundSpecError(f"events.{key}: a list of sources")
        for source in sources:
            fields = set(source) - set(Source.__dataclass_fields__)
            if fields:
                raise SoundSpecError(f"events.{key}: unknown fields {sorted(fields)}")
            if not (source.get("prefab") and source.get("bundle")) \
                    and not any(source.get(name) for name in ("scene", "card", "effect")):
                raise SoundSpecError(f"events.{key}: a source names a bundle and a prefab, a scene entry, a card or "
                                     "an effect")
    return spec


def sources_of(spec: dict, key: str) -> list[Source]:
    return [Source(**source) for source in spec.get("events", {}).get(key, [])]


def clip_id(name: str, source: str) -> str:
    """The file stem of a clip: its name and a hash of where it is (two clips of one name stay two files)."""
    digest = hashlib.sha1(source.encode("utf-8")).hexdigest()[:8]
    return f"{SAFE.sub('_', name)[:80] or 'clip'}.{digest}"


def mono(samples: np.ndarray) -> np.ndarray:
    """Float samples (frames x channels or frames) as one channel: the channels' mean."""
    data = np.asarray(samples, dtype=np.float32)
    return data.mean(axis=1, dtype=np.float32) if data.ndim == 2 else data


def resampled(data: np.ndarray, rate: int, target: int = SAMPLE_RATE) -> np.ndarray:
    """Linear resampling to `target` (the client's clips are 48 kHz already; a 44.1 or 22 kHz one is not)."""
    if rate == target or data.size == 0:
        return data
    count = max(1, round(data.size * target / rate))
    positions = np.linspace(0, data.size - 1, count)
    return np.interp(positions, np.arange(data.size), data).astype(np.float32)


def encode(wav: bytes) -> tuple[bytes, float]:
    """A clip's WAV bytes (UnityPy's `AudioClip.samples`) -> (Ogg Opus mono bytes, seconds)."""
    import soundfile

    data, rate = soundfile.read(io.BytesIO(wav), dtype="float32", always_2d=False)
    data = resampled(mono(data), rate)
    out = io.BytesIO()
    soundfile.write(out, data, SAMPLE_RATE, format="OGG", subtype="OPUS", compression_level=COMPRESSION_LEVEL)
    return out.getvalue(), round(data.size / SAMPLE_RATE, 3)


def sound_json(sound, ids: Callable[[object], str]) -> dict:
    """A reader `Sound` as sounds.json keeps it; `ids` gives a clip's id (and keeps the clip for encoding)."""
    result: dict = {"clips": [ids(clip) for clip in sound.clips], "volume": round(float(sound.volume), 3)}
    if len(set(sound.weights)) > 1:
        result["weights"] = [round(float(w), 3) for w in sound.weights]
    low, high = sound.pitch
    if round(low, 3) != 1 or round(high, 3) != 1:
        result["pitch"] = [round(float(low), 3), round(float(high), 3)]
    if sound.delay:
        result["delay"] = round(float(sound.delay), 3)
    return result


def unique_sounds(sounds: Iterable[dict]) -> list[dict]:
    """The same sound listed twice (two FSMs of an effect play one SoundDef) plays once."""
    seen, result = set(), []
    for sound in sounds:
        key = json.dumps(sound, sort_keys=True)
        if key not in seen:
            seen.add(key)
            result.append(sound)
    return result


class ClipStore:
    """The clips the sounds name: ids, their source, and their files once encoded."""

    def __init__(self) -> None:
        self.refs: dict[str, object] = {}  # id -> reader ClipRef
        self.entries: dict[str, dict] = {}

    def __call__(self, clip) -> str:
        key = clip_id(clip.name, f"{clip.bundle}:{clip.path_id}")
        self.refs.setdefault(key, clip)
        return key

    def write(self, root: Path, decode: Callable[[object], bytes], log: Callable[[str], None] = print,
              guard: Callable[..., None] = lambda force=False: None, kept: dict[str, dict] | None = None) -> list[str]:
        """Encodes every clip into `root/sounds/`; returns the clips that could not be decoded (left out). `kept`:
        the entries of the pack's own sounds.json, whose files stay as they are (a pack is of one client build, and
        a new encoding of the same clip has other bytes: the Ogg stream's serial number is random)."""
        failed = []
        for index, (key, clip) in enumerate(sorted(self.refs.items())):
            if index % 50 == 0:
                guard()
            relative = f"{FOLDER}/{key}.ogg"
            entry = (kept or {}).get(key)
            if entry and entry.get("source") == clip.source and (root / relative).is_file() \
                    and sha256_hex((root / relative).read_bytes()) == entry.get("sha256"):
                self.entries[key] = entry
                continue
            try:
                data, seconds = encode(decode(clip))
            except Exception as error:  # an FMOD bank UnityPy cannot read: the sound plays without it
                log(f"  clip {clip.source}: {error}")
                failed.append(key)
                continue
            write_if_changed(root / relative, data)
            self.entries[key] = {"file": relative, "sha256": sha256_hex(data), "bytes": len(data),
                                 "seconds": seconds, "source": clip.source}
            if (index + 1) % 500 == 0:
                log(f"  {index + 1}/{len(self.refs)} clips")
        return failed


def without_clips(sounds: list[dict], missing: set[str]) -> list[dict]:
    """The sounds with the clips that failed to encode left out (a sound left without a clip is dropped)."""
    result = []
    for sound in sounds:
        kept = [i for i, clip in enumerate(sound["clips"]) if clip not in missing]
        if not kept:
            continue
        item = {**sound, "clips": [sound["clips"][i] for i in kept]}
        if "weights" in sound:
            item["weights"] = [sound["weights"][i] for i in kept]
        result.append(item)
    return result


def index_json(events: dict[str, list[dict]], cards: dict[str, dict[str, dict[str, list[dict]]]],
               clips: dict[str, dict], missing: set[str] = frozenset(), limits: list[dict] = ()) -> dict:
    """sounds.json: {version, encoding, clips, events, cards: {lang: {cardId: {play, attack, death}}}, limits}."""
    kept_events = {key: s for key, s in ((k, without_clips(v, missing)) for k, v in sorted(events.items())) if s}
    kept_cards: dict[str, dict] = {}
    for lang, by_card in sorted(cards.items()):
        kept_cards[lang] = {}
        for card, kinds in sorted(by_card.items()):
            entry = {kind: s for kind, s in ((k, without_clips(v, missing)) for k, v in kinds.items()) if s}
            if entry:
                kept_cards[lang][card] = entry
    named = {clip for s in kept_events.values() for sound in s for clip in sound["clips"]}
    named |= {clip for by_card in kept_cards.values() for kinds in by_card.values() for s in kinds.values()
              for sound in s for clip in sound["clips"]}
    return {"version": VERSION, "encoding": ENCODING, "clips": {k: clips[k] for k in sorted(named) if k in clips},
            "events": kept_events, "cards": kept_cards,
            "limits": [{**group, "clips": left} for group in limits
                       if (left := {k: v for k, v in group["clips"].items() if k in named and k in clips})]}


def section_json(root: Path, index: dict) -> dict:
    """The manifest's `sounds`: the index file and what it holds."""
    data = (json.dumps(index, ensure_ascii=False, separators=(",", ":"), sort_keys=False) + "\n").encode("utf-8")
    write_if_changed(root / INDEX_FILE, data)
    return {
        "file": INDEX_FILE,
        "sha256": sha256_hex(data),
        "encoding": ENCODING,
        "count": len(index["clips"]),
        "bytes": sum(entry["bytes"] for entry in index["clips"].values()),
        "events": len(index["events"]),
        "cards": {lang: len(by_card) for lang, by_card in index["cards"].items()},
    }


def check(check, section: dict | None) -> dict:
    """verify: sounds.json and every clip it names (sha256, inside `sounds/`, Ogg); a pack without sounds passes."""
    if section is None:
        return {}
    check.file("sounds", section)
    path = check.root / section.get("file", INDEX_FILE)
    if not path.is_file():
        return {}
    index = json.loads(path.read_text(encoding="utf-8"))
    clips = index.get("clips", {})
    for key, entry in clips.items():
        if not str(entry.get("file", "")).startswith(f"{FOLDER}/") or not entry.get("file", "").endswith(".ogg"):
            check.fail(f"sounds.clips.{key}: file {entry.get('file')!r} is not under {FOLDER}/ as .ogg")
            continue
        check.file(f"sounds.clips.{key}", entry)
        if not entry.get("source"):
            check.fail(f"sounds.clips.{key}: no source")
    named = [clip for sounds in index.get("events", {}).values() for sound in sounds for clip in sound["clips"]]
    named += [clip for by_card in index.get("cards", {}).values() for kinds in by_card.values()
              for sounds in kinds.values() for sound in sounds for clip in sound["clips"]]
    for clip in sorted(set(named) - set(clips)):
        check.fail(f"sounds: clip {clip} is named but not listed")
    if section.get("count") != len(clips):
        check.fail(f"sounds.count {section.get('count')} is not {len(clips)}")
    return {"soundClips": len(clips), "soundEvents": len(index.get("events", {}))}
