"""The client's sounds as the game plays them: SoundDefs, the clips they name, and the FSM actions that play them.

A sound in the client is a GameObject with an AudioSource and a `SoundDef` MonoBehaviour. The AudioSource holds no
clip; the SoundDef names it by asset reference (`m_AudioClip: "<name>.wav:<guid>"`, or a weighted list in
`m_RandomClips`) and gives a random volume and pitch range. The GUID is looked up in the asset catalog
(`Data/Win/asset_manifest.unity3d`, `base_assets_catalog`: GUID -> bundle), and in that bundle's container (GUID ->
AudioClip): FMOD sound banks of Vorbis, 48 kHz.

A card's sounds come from its CardDef: `m_PlayEffectDef`, `m_AttackEffectDef` and `m_DeathEffectDef` list
`m_SoundSpellPaths` (`Play.prefab:<guid>`, `Play_Underlay.prefab:<guid>`): prefabs whose SoundDefs all play at once
(the card's voice and its underlay). Voice lines sit in `*_enus-*` and `*_ruru-*` bundles; the `ruru` catalog
(`asset_manifest_ruru.unity3d`) maps the same GUID to the Russian one.

A board effect plays its sounds from its PlayMakerFSM (`AudioPlayClipAction`, `AudioPlaythroughAction`,
`AudioPlayAction`, `AudioPlayRandomClipAction`, `AudioLoadAndPlayAction`): a SoundDef prefab, a clip, or the
AudioSource on a node of the effect ("owner": the FSM's own node).
"""

from __future__ import annotations

import ntpath
from collections.abc import Callable
from dataclasses import dataclass, field, replace

from hp_assets.art import asset_guid
from hp_assets.scene import fsm as fsm_source

CATALOG_FILE = "asset_manifest.unity3d"
LOCALE_CATALOGS = {"ruru": "asset_manifest_ruru.unity3d"}
CATALOG_NAMES = ("base_assets_catalog", "asset_catalog_locale_")
CARD_SOUND_FIELDS = {"play": "m_PlayEffectDef", "attack": "m_AttackEffectDef", "death": "m_DeathEffectDef"}
# the second has other clips for some adventures (the victory screen); the usual ones are where a SoundDef has them
SOUND_DEFS = ("SoundDef", "ScenarioSpecificSoundDef")
CONFIG_BUNDLE = "essential_base_global-prefab-0.unity3d"  # SoundConfig and MusicConfig
AUDIO_ACTIONS = ("AudioPlayClipAction", "AudioPlaythroughAction", "AudioPlayAction", "AudioPlayRandomClipAction",
                 "AudioLoadAndPlayAction")


class SoundError(Exception):
    """The client's catalog cannot be read: the step builds nothing (exit 1)."""


@dataclass(frozen=True)
class ClipRef:
    """One AudioClip of the client: its catalog GUID (or bundle and path id for a clip an FSM names directly)."""

    bundle: str
    path_id: int
    name: str

    @property
    def source(self) -> str:
        return f"{self.bundle}:{self.name}"


@dataclass
class Sound:
    """One sound as the game plays it: one clip picked from `clips` (by `weights`), at `volume`, a pitch in
    `pitch`, `delay` seconds after the event."""

    clips: list[ClipRef]
    weights: list[float] = field(default_factory=list)
    volume: float = 1.0
    pitch: tuple[float, float] = (1.0, 1.0)
    delay: float = 0.0
    source: str = ""


def _float(value, default: float) -> float:
    if isinstance(value, dict):
        value = value.get("value", default)
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else default


def catalog_map(tree: dict) -> dict[str, tuple[str, str]]:
    """An asset catalog -> GUID -> (bundle file name, the GUID its container keys it by). The base catalog keys an
    asset by its own GUID; a locale catalog (`asset_catalog_locale_ruru`) gives the localized asset of a base GUID
    (`baseGuid`) a GUID of its own."""
    names = tree.get("m_bundleNames") or []
    result = {}
    for item in tree.get("m_assets") or []:
        index = item.get("bundleId", -1)
        if 0 <= index < len(names):
            result[item.get("baseGuid") or item["guid"]] = (names[index], item["guid"])
    return result


class SoundReader:
    """Reads sounds through the scene's `Unity` (typetrees of the client's MonoBehaviours, references followed)."""

    def __init__(self, unity, client, locale: str = "", log: Callable[[str], None] = print) -> None:
        self.unity = unity
        self.client = client
        self.log = log
        self.locale = locale
        self.catalog = self.read_catalog(CATALOG_FILE)
        if locale and locale in LOCALE_CATALOGS:
            self.catalog = {**self.catalog, **self.read_catalog(LOCALE_CATALOGS[locale])}
        self._containers: dict[str, dict[str, int]] = {}
        self._defs: dict[tuple[str, int], list[Sound]] = {}
        self.unresolved: set[str] = set()

    def read_catalog(self, name: str) -> dict[str, tuple[str, str]]:
        path = self.client.bundles_dir / name
        if not path.is_file():
            raise SoundError(f"{path} is missing: not a Hearthstone client of this layout")
        for obj in self.client.load(path).objects:
            if obj.type.name == "MonoBehaviour":
                tree = obj.read_typetree()
                if str(tree.get("m_Name", "")).startswith(CATALOG_NAMES):
                    return catalog_map(tree)
        raise SoundError(f"{path} holds no asset catalog")

    def with_locale(self, locale: str) -> SoundReader:
        """A reader that resolves voice lines through the `locale` catalog (same Unity, same caches of objects)."""
        other = object.__new__(SoundReader)
        other.__dict__.update(self.__dict__)
        other.locale = locale
        other._defs = {}
        if locale in LOCALE_CATALOGS:
            other.catalog = {**self.catalog, **self.read_catalog(LOCALE_CATALOGS[locale])}
        return other

    # assets by reference ------------------------------------------------------------------------------------------

    def container(self, bundle: str) -> dict[str, int]:
        if bundle not in self._containers:
            found: dict[str, int] = {}
            for obj in self.unity.objects(bundle).values():
                if obj.type.name == "AssetBundle":
                    for key, entry in self.unity.tree(obj).get("m_Container", []):
                        found.setdefault(key, entry["asset"]["m_PathID"])
            self._containers[bundle] = found
        return self._containers[bundle]

    def asset(self, reference: str):
        """The object an asset reference (`<name>.<ext>:<guid>`) names; None when the catalog or the bundle does not
        have it (kept in `unresolved`)."""
        guid = asset_guid(reference)
        bundle, key = self.catalog.get(guid, ("", ""))
        if not guid or not bundle:
            self.unresolved.add(reference)
            return None
        try:
            path_id = self.container(bundle).get(key)
            obj = self.unity.get(bundle, path_id) if path_id else None
        except (OSError, LookupError, ValueError) as error:  # a bundle that is not there, an object id it lacks
            self.log(f"  sound {reference}: {error}")
            obj = None
        if obj is None:
            self.unresolved.add(reference)
        return obj

    def clip(self, reference: str) -> ClipRef | None:
        obj = self.asset(reference)
        if obj is None or obj.type.name != "AudioClip":
            return None
        return ClipRef(self.unity.bundle_of(obj), obj.path_id, self.unity.name_of(obj))

    def clip_of(self, obj) -> ClipRef:
        return ClipRef(self.unity.bundle_of(obj), obj.path_id, self.unity.name_of(obj))

    # SoundDefs ----------------------------------------------------------------------------------------------------

    def components(self, game_object) -> list:
        tree = self.unity.tree(game_object)
        result = []
        for item in tree.get("m_Component") or []:
            obj = self.unity.deref(game_object, item.get("component"))
            if obj is not None:
                result.append(obj)
        return result

    def children(self, game_object) -> list:
        for component in self.components(game_object):
            if component.type.name in ("Transform", "RectTransform"):
                kids = []
                for pointer in self.unity.tree(component).get("m_Children") or []:
                    child = self.unity.deref(component, pointer)
                    owner = self.unity.deref(child, self.unity.tree(child).get("m_GameObject")) if child else None
                    if owner is not None:
                        kids.append(owner)
                return kids
        return []

    def game_object(self, obj):
        """The GameObject of a component (or the object itself)."""
        if obj is None or obj.type.name == "GameObject":
            return obj
        return self.unity.deref(obj, self.unity.tree(obj).get("m_GameObject"))

    def sound_def(self, game_object) -> Sound | None:
        """The sound of one GameObject: its SoundDef's clips, with its AudioSource's volume and pitch."""
        source_volume, source_pitch, definition = 1.0, 1.0, None
        for component in self.components(game_object):
            if component.type.name == "AudioSource":
                tree = self.unity.tree(component)
                source_volume, source_pitch = _float(tree.get("m_Volume"), 1.0), _float(tree.get("m_Pitch"), 1.0)
            elif component.type.name == "MonoBehaviour" and self.unity.script_class(component) in SOUND_DEFS:
                definition = self.unity.tree(component)
        if definition is None:
            return None
        references = [(definition.get("m_AudioClip") or "", 1.0)] if definition.get("m_AudioClip") else []
        references += [(item.get("m_Clip") or "", _float(item.get("m_Weight"), 1.0))
                       for item in definition.get("m_RandomClips") or [] if item.get("m_Clip")]
        clips, weights = [], []
        for reference, weight in references:
            clip = self.clip(reference)
            if clip is not None:
                clips.append(clip)
                weights.append(weight)
        if not clips:
            return None
        low_v, high_v = (_float(definition.get(k), 1.0) for k in ("m_RandomVolumeMin", "m_RandomVolumeMax"))
        low_p, high_p = (_float(definition.get(k), 1.0) for k in ("m_RandomPitchMin", "m_RandomPitchMax"))
        return Sound(clips, weights, volume=source_volume * (low_v + high_v) / 2,
                     pitch=(source_pitch * low_p, source_pitch * high_p), source=self.unity.label(game_object))

    def state_delays(self, game_object) -> dict[int, float]:
        """The GameObjects whose sound a SpellState on `game_object` plays late: path id -> seconds after the state
        begins (the crowd's cheer comes 0.1 s after a hard hit)."""
        result = {}
        for component in self.components(game_object):
            if component.type.name != "MonoBehaviour" or self.unity.script_class(component) != "SpellState":
                continue
            for item in self.unity.tree(component).get("m_AudioSources") or []:
                owner = self.game_object(self.unity.deref(component, item.get("m_AudioSource")))
                if owner is not None:
                    result[owner.path_id] = _float(item.get("m_StartDelaySec"), 0.0)
        return result

    def hierarchy_sounds(self, game_object, node: str | None = None) -> list[Sound]:
        """Every SoundDef with a clip in a prefab's hierarchy (a card's sound spell plays them together: the voice
        and its underlay); `node` keeps only the GameObjects of that name (or of that end of a
        path: `Audio/Sound1`)."""
        key = (game_object.assets_file.name, game_object.path_id)
        if node is None and key in self._defs:
            return self._defs[key]
        sounds: list[tuple[int, Sound]] = []
        delays: dict[int, float] = {}
        stack, seen = [(game_object, "")], set()
        while stack:
            current, parent = stack.pop(0)
            if current.path_id in seen:
                continue
            seen.add(current.path_id)
            path = f"{parent}/{self.unity.name_of(current)}"
            delays |= self.state_delays(current)
            if node is None or path.endswith(f"/{node}"):
                sound = self.sound_def(current)
                if sound is not None:
                    sounds.append((current.path_id, sound))
            stack.extend((child, path) for child in self.children(current))
        found = [replace(sound, delay=sound.delay + delays[owner]) if delays.get(owner) else sound
                 for owner, sound in sounds]
        if node is None:
            self._defs[key] = found
        return found

    def prefab(self, bundle: str, name: str):
        """A root GameObject of `bundle` by name; None when it is not there."""
        for obj in self.unity.objects(bundle).values():
            if obj.type.name != "Transform":
                continue
            tree = self.unity.tree(obj)
            if tree["m_Father"]["m_PathID"]:
                continue
            owner = self.unity.deref(obj, tree["m_GameObject"])
            if owner is not None and self.unity.name_of(owner) == name:
                return owner
        return None

    # FSM sounds ---------------------------------------------------------------------------------------------------

    def fsms(self, root) -> list[tuple[str, object]]:
        """(node path, PlayMakerFSM) of a prefab, root first."""
        result = []
        stack = [(root, self.unity.name_of(root))]
        seen = set()
        while stack:
            current, path = stack.pop(0)
            if current.path_id in seen:
                continue
            seen.add(current.path_id)
            for component in self.components(current):
                if component.type.name == "MonoBehaviour" and self.unity.script_class(component) == "PlayMakerFSM":
                    result.append((path, component))
            stack.extend((child, f"{path}/{self.unity.name_of(child)}") for child in self.children(current))
        return result

    def state_sounds(self, root, state: str, fsm: str | None = None) -> list[Sound]:
        """The sounds a state of a prefab's FSM plays: the FSM on the node `fsm` (the end of its path), else the first
        one with a state of that name."""
        for path, behaviour in self.fsms(root):
            if fsm is not None and not f"/{path}".endswith(f"/{fsm}"):
                continue
            if any(s["name"] == state for s in self.unity.tree(behaviour)["fsm"].get("states", [])):
                return self.action_sounds(behaviour, state)
        return []

    def action_sounds(self, behaviour, state: str) -> list[Sound]:
        """The sounds the enabled audio actions of one state of a PlayMakerFSM play, `delay` their own delay."""
        tree = self.unity.tree(behaviour)
        owner = self.game_object(behaviour)
        found = next((s for s in tree["fsm"].get("states", []) if s["name"] == state), None)
        if found is None:
            return []
        data = found["actionData"]
        enabled = data.get("actionEnabled", [])
        result: list[Sound] = []

        def ref(pointer):
            return self.unity.deref(behaviour, pointer) if isinstance(pointer, dict) else None

        for index, full_name in enumerate(data.get("actionNames", [])):
            action = full_name.rsplit(".", 1)[-1]
            if action not in AUDIO_ACTIONS or (index < len(enabled) and not enabled[index]):
                continue
            items = fsm_source.param_items(data, ref, index)
            result += self.sounds_of_action(action, items, owner)
        return result

    def sounds_of_action(self, action: str, items: list[tuple[str, str, object]], owner) -> list[Sound]:
        params = {name: value for name, _, value in items if name}
        delay = _float(params.get("m_Delay"), 0.0)
        scale = _float(params.get("m_VolumeScale", params.get("m_Volume")), 1.0)
        tone = _float(params.get("m_Pitch"), 1.0)  # AudioPlayClipAction: on top of the SoundDef's own

        def target(value):
            if value == "owner":
                return owner
            return self.game_object(value) if value is not None and hasattr(value, "type") else None

        sounds: list[Sound] = []
        if action == "AudioPlayRandomClipAction":
            defs = [value for name, kind, value in items if not name and kind in ("ObjectReference", "FsmObject")]
            weights = [_float(value, 1.0) for name, kind, value in items if not name and kind == "FsmFloat"]
            clips, chosen = [], []
            for position, value in enumerate(defs):
                game_object = target(value)
                sound = self.sound_def(game_object) if game_object is not None else None
                if sound is not None:
                    clips += sound.clips
                    chosen += [weights[position] if position < len(weights) else 1.0] * len(sound.clips)
            if clips:
                low_v, high_v = _float(params.get("m_MinVolume"), 1.0), _float(params.get("m_MaxVolume"), 1.0)
                low_p, high_p = _float(params.get("m_MinPitch"), 1.0), _float(params.get("m_MaxPitch"), 1.0)
                sounds.append(Sound(clips, chosen, volume=(low_v + high_v) / 2, pitch=(low_p, high_p), delay=delay,
                                    source=f"{self.unity.label(owner)}:{action}"))
            return sounds
        if action == "AudioLoadAndPlayAction":
            name = params.get("m_PrefabName")
            prefab = self.asset(name) if isinstance(name, str) else None
            found = self.hierarchy_sounds(self.game_object(prefab)) if prefab is not None else []
        elif action == "AudioPlayClipAction":
            game_object = target(params.get("m_Sound"))
            found = [s for s in [self.sound_def(game_object)] if s] if game_object is not None else []
        else:  # AudioPlaythroughAction, AudioPlayAction: a one-shot clip, a one-shot SoundDef, else the node's own
            clip = params.get("m_OneShotClip")
            template = target(params.get("m_OneShotSound"))
            base = self.sound_def(template) if template is not None else None
            if clip is not None and hasattr(clip, "type") and clip.type.name == "AudioClip":
                found = [Sound([self.clip_of(clip)], [1.0], volume=base.volume if base else 1.0,
                               pitch=base.pitch if base else (1.0, 1.0), source=self.unity.label(clip))]
            elif base is not None:
                found = [base]
            else:
                game_object = target(params.get("m_GameObject"))
                found = [s for s in [self.sound_def(game_object)] if s] if game_object is not None else []
        for sound in found:
            sounds.append(Sound(sound.clips, sound.weights, volume=sound.volume * scale,
                                pitch=(sound.pitch[0] * tone, sound.pitch[1] * tone), delay=delay + sound.delay,
                                source=sound.source))
        return sounds

    # the client's settings -----------------------------------------------------------------------------------------

    def config(self, name: str) -> dict:
        """The fields of `SoundConfig` or `MusicConfig` (a prefab and its behaviour of one name)."""
        root = self.prefab(CONFIG_BUNDLE, name)
        for component in self.components(root) if root is not None else []:
            if component.type.name == "MonoBehaviour" and self.unity.script_class(component) == name:
                return self.unity.tree(component)
        raise SoundError(f"{CONFIG_BUNDLE} has no {name}")

    def playlist(self, number: int) -> dict[str, Sound]:
        """The `music` and the `ambience` of a playlist (MusicPlaylistType): one sound, any track of it."""
        rows = [row for row in self.config("MusicConfig")["m_playlists"] if row["m_type"] == number]
        result: dict[str, Sound] = {}
        for track in rows[0]["m_tracks"] if rows else []:
            prefab = self.game_object(self.asset(track["m_name"]))
            for sound in self.hierarchy_sounds(prefab) if prefab is not None else []:
                kind = "ambience" if track["m_trackType"] == 1 else "music"
                known = result.setdefault(kind, Sound([], [], sound.volume * track["m_volume"], sound.pitch,
                                                      source=f"MusicConfig:{number}"))
                known.clips += sound.clips
                known.weights += [1.0] * len(sound.clips)
        return result

    def playback_limits(self, wanted: list[ClipRef]) -> list[tuple[int, list[tuple[ClipRef, float]]]]:
        """SoundConfig's groups with a clip of `wanted`: (how many of the group play at once, [(clip, the share of
        its length, 0 to 1, in which a playing one counts)])."""
        names = {clip.name for clip in wanted}
        result = []
        for group in self.config("SoundConfig")["m_PlaybackLimitDefs"]:
            found = []
            for item in group["m_ClipDefs"]:
                if item["m_Path"].split(":")[0].rsplit(".", 1)[0] not in names:
                    continue
                clip = self.clip(item["m_Path"])
                if clip in wanted:
                    found.append((clip, _float(item["m_ExclusivePlaybackThreshold"], 0.0)))
            if found:
                result.append((group["m_Limit"], found))
        return result

    # cards --------------------------------------------------------------------------------------------------------

    def card_sounds(self, carddef: dict) -> dict[str, list[Sound]]:
        """{play, attack, death} -> the sounds of a CardDef's sound spells."""
        result: dict[str, list[Sound]] = {}
        for key, field_name in CARD_SOUND_FIELDS.items():
            paths = (carddef.get(field_name) or {}).get("m_SoundSpellPaths") or []
            sounds: list[Sound] = []
            for path in paths:
                prefab = self.game_object(self.asset(path)) if path else None
                if prefab is not None:
                    sounds += self.hierarchy_sounds(prefab)
            if sounds:
                result[key] = sounds
        return result


def bundle_name(path: str) -> str:
    return ntpath.basename(path)
