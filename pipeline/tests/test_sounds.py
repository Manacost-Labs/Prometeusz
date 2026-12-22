"""Sounds (`sounds/`, `sounds.json`, the manifest's `sounds`) on synthetic data: a tone made here, sounds as the reader
gives them, a spec written here. No client is read."""

import io
import json
from types import SimpleNamespace

import numpy as np
import pytest

from hp_assets import sounds as sound_source
from hp_assets.manifest import sha256_hex
from hp_assets.sounds import build as sound_build
from hp_assets.sounds.reader import ClipRef, Sound, SoundReader
from hp_assets.verify import Check


def tone(rate: int = 44100, seconds: float = 0.25, channels: int = 2) -> bytes:
    import soundfile

    t = np.arange(int(rate * seconds), dtype=np.float32) / rate
    wave = 0.3 * np.sin(2 * np.pi * 440 * t).astype(np.float32)
    data = np.stack([wave] * channels, axis=1) if channels > 1 else wave
    out = io.BytesIO()
    soundfile.write(out, data, rate, format="WAV", subtype="PCM_16")
    return out.getvalue()


def test_clip_id_is_safe_and_tells_sources_apart():
    a = sound_source.clip_id("Hit Large/01 (v2)", "b.unity3d:1")
    b = sound_source.clip_id("Hit Large/01 (v2)", "b.unity3d:2")
    assert a.startswith("Hit_Large_01_v2_.")
    assert a != b
    assert sound_source.clip_id("", "x").startswith("clip.")
    assert len(sound_source.clip_id("x" * 300, "x").split(".")[0]) == 80


def test_mono_and_resampled():
    stereo = np.array([[1.0, 0.0], [0.5, 0.5]], dtype=np.float32)
    assert sound_source.mono(stereo).tolist() == [0.5, 0.5]
    assert sound_source.mono(np.array([0.25], dtype=np.float32)).tolist() == [0.25]
    data = np.linspace(0, 1, 441, dtype=np.float32)
    up = sound_source.resampled(data, 44100)
    assert up.size == 480 and up[0] == 0 and up[-1] == pytest.approx(1)
    assert sound_source.resampled(data, 48000) is data


def test_encode_is_ogg_opus_mono_48k():
    import soundfile

    data, seconds = sound_source.encode(tone())
    assert data[:4] == b"OggS" and b"OpusHead" in data[:64]
    assert seconds == pytest.approx(0.25, abs=0.01)
    info = soundfile.info(io.BytesIO(data))
    assert (info.channels, info.samplerate) == (1, 48000)


def clip(name: str, path_id: int = 1) -> ClipRef:
    return ClipRef("fx.unity3d", path_id, name)


def test_sound_json_keeps_only_what_differs():
    store = sound_source.ClipStore()
    plain = sound_source.sound_json(Sound([clip("a")], [1.0], 0.8), store)
    assert plain == {"clips": [store(clip("a"))], "volume": 0.8}
    full = sound_source.sound_json(Sound([clip("a"), clip("b", 2)], [1.0, 3.0], 1.0, (0.9, 1.1), 0.25), store)
    assert full["weights"] == [1.0, 3.0] and full["pitch"] == [0.9, 1.1] and full["delay"] == 0.25
    assert sorted(store.refs) == sorted(full["clips"])


def test_unique_sounds_and_without_clips():
    a = {"clips": ["x"], "volume": 1}
    assert sound_source.unique_sounds([a, dict(a), {"clips": ["y"], "volume": 1}]) == [a, {"clips": ["y"], "volume": 1}]
    sounds = [{"clips": ["x", "y"], "weights": [1, 2], "volume": 1}, {"clips": ["y"], "volume": 1}]
    assert sound_source.without_clips(sounds, {"y"}) == [{"clips": ["x"], "weights": [1], "volume": 1}]


def test_index_section_and_verify(tmp_path):
    store = sound_source.ClipStore()
    events = {"death": [sound_source.sound_json(Sound([clip("boom")]), store)],
              "gone": [sound_source.sound_json(Sound([clip("bad", 9)]), store)]}
    cards = {"en": {"BG_1": {"play": [sound_source.sound_json(Sound([clip("hello", 3)]), store)]}}}
    bad = store(clip("bad", 9))
    failed = store.write(tmp_path, lambda ref: b"not audio" if ref.name == "bad" else tone(), log=lambda _: None)
    assert failed == [bad]
    index = sound_source.index_json(events, cards, store.entries, set(failed))
    assert sorted(index["events"]) == ["death"]
    assert sorted(index["clips"]) == sorted(k for k in store.refs if k != bad)
    entry = index["clips"][events["death"][0]["clips"][0]]
    assert entry["file"].startswith("sounds/") and entry["file"].endswith(".ogg")
    assert entry["source"] == "fx.unity3d:boom"
    assert entry["sha256"] == sha256_hex((tmp_path / entry["file"]).read_bytes())

    section = sound_source.section_json(tmp_path, index)
    assert section["file"] == "sounds.json" and section["count"] == 2 and section["events"] == 1
    assert section["cards"] == {"en": 1}
    assert json.loads((tmp_path / "sounds.json").read_text(encoding="utf-8")) == index

    check = Check(tmp_path)
    assert sound_source.check(check, section) == {"soundClips": 2, "soundEvents": 1}
    assert check.problems == []
    assert sound_source.check(Check(tmp_path), None) == {}

    # A clip named but not listed, a clip outside sounds/, a wrong count: verify says so.
    index["events"]["death"][0]["clips"].append("ghost")
    index["clips"]["odd"] = {"file": "art/odd.webp", "sha256": "", "bytes": 1, "source": "x"}
    section = {**sound_source.section_json(tmp_path, index), "count": 99}
    check = Check(tmp_path)
    sound_source.check(check, section)
    assert any("ghost" in p for p in check.problems)
    assert any("odd" in p for p in check.problems)
    assert any("count" in p for p in check.problems)


def test_load_spec(tmp_path):
    spec = sound_source.load_spec()
    assert sound_source.sources_of(spec, "hero.impact")[0].effect == "impact"
    sources = [s for key in spec["events"] for s in sound_source.sources_of(spec, key)]
    assert all((s.bundle and s.prefab) or s.scene or s.effect or s.card for s in sources)
    bad = tmp_path / "bad.toml"
    bad.write_text('[[events.x]]\nprefab = "P"\n', encoding="utf-8")
    with pytest.raises(sound_source.SoundSpecError, match="names a bundle"):
        sound_source.load_spec(bad)
    bad.write_text('[[events.x]]\neffect = "e"\nloud = 2\n', encoding="utf-8")
    with pytest.raises(sound_source.SoundSpecError, match="unknown fields"):
        sound_source.load_spec(bad)


def test_with_sounds_keeps_its_place_after_scene():
    section = {"file": "sounds.json"}
    manifest = sound_build.with_sounds({"build": "1", "scene": {}, "fonts": {}}, section)
    assert list(manifest) == ["build", "scene", "sounds", "fonts"]
    again = sound_build.with_sounds({"build": "1", "sounds": {"old": 1}, "scene": {}, "fonts": {}}, section)
    assert list(again) == ["build", "scene", "sounds", "fonts"] and again["sounds"] == section
    assert sound_build.with_sounds({"build": "1"}, section) == {"build": "1", "sounds": section}


def test_source_sounds_chain_effects_cards_and_prefabs():
    boom = Sound([clip("boom")], [1.0], 0.5, (1.0, 1.0), 0.1, "fx")
    hit = Sound([clip("hit", 2)], [1.0], 1.0)
    reader = SimpleNamespace(prefab=lambda bundle, name: "root" if name == "Hit" else None,
                             hierarchy_sounds=lambda root, node: [hit])
    effects = {"impact": [boom]}

    via_effect = sound_build.source_sounds(reader, sound_source.Source(effect="impact", delay=0.2, volume=0.5),
                                           effects, {})
    assert [(s.clips, s.volume, s.delay) for s in via_effect] == [(boom.clips, 0.25, pytest.approx(0.3))]
    assert boom.volume == 0.5 and boom.delay == 0.1  # the effect's own sounds stay as they were
    via_card = sound_build.source_sounds(reader, sound_source.Source(card="BG_1", kind="death"), effects,
                                         {"BG_1": {"death": [hit]}})
    assert via_card[0].clips == hit.clips
    assert sound_build.source_sounds(reader, sound_source.Source(effect="nothing"), effects, {}) == []
    via_prefab = sound_build.source_sounds(reader, sound_source.Source(bundle="b", prefab="Hit"), effects, {})
    assert via_prefab[0].clips == hit.clips
    with pytest.raises(sound_source.SoundSpecError, match="no prefab"):
        sound_build.source_sounds(reader, sound_source.Source(bundle="b", prefab="Gone"), effects, {})


def test_a_source_names_a_state_of_a_scene_entry():
    """The ice of a frozen minion breaks: State `Death` of the FSM on the prefab scene.json names; volume and pitch of
    the action come with it, the source's own on top."""
    crack = Sound([clip("SFX_Shatter")], [1.0], 0.7, (0.9, 1.1))
    asked = []

    def state_sounds(root, state, fsm):
        asked.append((root, state, fsm))
        return [crack]

    reader = SimpleNamespace(prefab=lambda bundle, name: (bundle, name), state_sounds=state_sounds)
    scene = {"spells": {"std.hero.frozen": {"source": "b.unity3d:Card_Play_Hero_Frozen, c.unity3d:More"}}}
    source = sound_source.Source(scene="spells.std.hero.frozen", state="Death", pitch=2.0)
    (sound,) = sound_build.source_sounds(reader, source, {}, {}, scene)
    assert asked == [(("b.unity3d", "Card_Play_Hero_Frozen"), "Death", None)]
    assert (sound.volume, sound.pitch) == (0.7, (1.8, 2.2))
    with pytest.raises(sound_source.SoundSpecError, match=r"no spells\.gone"):
        sound_build.source_sounds(reader, sound_source.Source(scene="spells.gone"), {}, {}, scene)


def test_a_clip_action_has_a_pitch_of_its_own():
    """The purchase: mana_crystal_refresh at 1.2 of its pitch (AudioPlayClipAction m_Pitch)."""
    reader = SoundReader.__new__(SoundReader)
    owner = SimpleNamespace(type=SimpleNamespace(name="GameObject"))
    reader.sound_def = lambda game_object: Sound([clip("mana")], [1.0], 0.5, (0.9, 1.1))
    items = [("m_Sound", "FsmGameObject", owner), ("m_Volume", "FsmFloat", 0.8), ("m_Pitch", "FsmFloat", 1.2)]
    (sound,) = reader.sounds_of_action("AudioPlayClipAction", items, owner)
    assert sound.volume == pytest.approx(0.4) and sound.pitch == pytest.approx((1.08, 1.32))
    (plain,) = reader.sounds_of_action("AudioPlayClipAction", items[:1], owner)
    assert plain.pitch == (0.9, 1.1)


def test_a_finisher_plays_the_sounds_of_its_timeline(tmp_path):
    folder = tmp_path / "scene" / "finishers"
    folder.mkdir(parents=True)
    (folder / "index.json").write_text(json.dumps({"effects": {"Big": {"file": "scene/finishers/Big.json"}}}))
    (folder / "Big.json").write_text(json.dumps({"effect": {"source": "b:Big"}, "cues": [
        {"track": "SoundTimelineTrack", "name": "Big_Impact", "t": 1.727},
        {"track": "CameraShaker2Track", "name": "Shake", "t": 1.0}]}))
    manifest = {"scene": {"finishers": {"file": "scene/finishers/index.json"}}}
    reader = SimpleNamespace(prefab=lambda bundle, name: (bundle, name),
                             hierarchy_sounds=lambda root, node: [Sound([clip(node)], [1.0], 0.5)])
    (sound,) = sound_build.finisher_sounds(reader, tmp_path, manifest)["finisher.Big"]
    assert (sound.clips, sound.volume, sound.delay) == ([clip("Big_Impact")], 0.5, 1.727)
    assert sound_build.finisher_sounds(reader, tmp_path, {"scene": {}}) == {}


def test_the_clients_limits_and_playlists():
    """SoundConfig: of the clips of a group so many at once; only the clips of the pack are kept. MusicConfig: the
    tavern's playlist is one sound, any of its tracks, and an ambience."""
    reader = SoundReader.__new__(SoundReader)
    clips = {"a": clip("a"), "b": clip("b", 2), "far": clip("far", 3)}
    configs = {
        "SoundConfig": {"m_PlaybackLimitDefs": [
            {"m_Limit": 2, "m_ClipDefs": [{"m_Path": f"{n}.wav:guid", "m_ExclusivePlaybackThreshold": 0.2}
                                          for n in ("a", "far")]},
            {"m_Limit": 1, "m_ClipDefs": [{"m_Path": "far.wav:guid", "m_ExclusivePlaybackThreshold": 0.1}]}]},
        "MusicConfig": {"m_playlists": [{"m_type": 236, "m_tracks": [
            {"m_name": "a", "m_trackType": 0, "m_volume": 0.5}, {"m_name": "b", "m_trackType": 0, "m_volume": 0.5},
            {"m_name": "far", "m_trackType": 1, "m_volume": 1.0}]}]}}
    reader.config = configs.get
    reader.clip = lambda reference: clips[reference.split(".")[0]]
    reader.asset = reader.game_object = lambda name: name
    reader.hierarchy_sounds = lambda name: [Sound([clips[name]], [1.0], 0.8)]
    assert reader.playback_limits([clips["a"], clips["b"]]) == [(2, [(clips["a"], 0.2)])]
    music = reader.playlist(236)
    assert (music["music"].clips, music["music"].volume) == ([clips["a"], clips["b"]], 0.4)
    assert music["ambience"].clips == [clips["far"]]
    assert reader.playlist(1) == {}


def test_a_sound_waits_for_its_place_in_the_spell_s_state():
    """The crowd cheers 0.1 s after the hit: the SpellState's delay of its AudioSource."""
    trees = {"state": {"m_AudioSources": [{"m_AudioSource": "crowd", "m_StartDelaySec": 0.1},
                                          {"m_AudioSource": "hit", "m_StartDelaySec": 0.0}]}}
    unity = SimpleNamespace(script_class=lambda obj: "SpellState", tree=lambda obj: trees[obj.name],
                            deref=lambda owner, pointer: nodes[pointer], name_of=lambda obj: obj.name)
    nodes = {name: SimpleNamespace(name=name, path_id=i, assets_file=SimpleNamespace(name="f"),
                                   type=SimpleNamespace(name="GameObject"))
             for i, name in enumerate(("root", "crowd", "hit"))}
    state = SimpleNamespace(name="state", type=SimpleNamespace(name="MonoBehaviour"))
    reader = SoundReader.__new__(SoundReader)
    reader.unity, reader._defs = unity, {}
    reader.components = lambda obj: [state] if obj.name == "root" else []
    reader.children = lambda obj: [nodes["crowd"], nodes["hit"]] if obj.name == "root" else []
    reader.sound_def = lambda obj: None if obj.name == "root" else Sound([clip(obj.name)], [1.0], 1.0)
    heard = [(s.clips[0].name, s.delay) for s in reader.hierarchy_sounds(nodes["root"])]
    assert heard == [("crowd", 0.1), ("hit", 0.0)]


def test_a_rebuild_leaves_the_clips_the_pack_has(tmp_path):
    def build(kept):
        store = sound_source.ClipStore()
        key = store(clip("a"))
        store.write(tmp_path, lambda c: calls.append(c.name) or tone(), kept=kept)
        return key, store.entries

    calls: list[str] = []
    key, first = build(None)
    assert build(first) == (key, first) and calls == ["a"]
    (tmp_path / first[key]["file"]).write_bytes(b"damaged")
    build(first)
    assert calls == ["a", "a"]


def test_the_cards_with_voices(tmp_path):
    (tmp_path / "cards.json").write_text('{"BG_1": {}}', encoding="utf-8")
    (tmp_path / "standard.json").write_text('{"C_1": {"set": "CORE"}, "W_1": {"set": "NAXX"}}', encoding="utf-8")
    manifest = {"standard": {"cards": {"file": "standard.json"}}}
    wanted = {which: sound_build.wanted_cards(tmp_path, manifest, which, ["CORE"])
              for which in ("none", "bg", "standard", "all")}
    assert wanted == {"none": set(), "bg": {"BG_1"}, "standard": {"BG_1", "C_1"}, "all": {"BG_1", "C_1", "W_1"}}
    with pytest.raises(sound_source.SoundSpecError, match="NEXT"):
        sound_build.wanted_cards(tmp_path, manifest, "standard", ["CORE", "NEXT"])


def test_a_rebuild_keeps_the_sounds_of_the_live_pack(tmp_path):
    from hp_assets.build import kept_sounds

    assert kept_sounds(tmp_path) is None
    section = {"file": "sounds.json", "count": 2}
    (tmp_path / "manifest.json").write_text(json.dumps({"sounds": section}), encoding="utf-8")
    # The index is gone: the section is not carried over.
    assert kept_sounds(tmp_path) is None
    (tmp_path / "sounds.json").write_text("{}", encoding="utf-8")
    assert kept_sounds(tmp_path) == section
