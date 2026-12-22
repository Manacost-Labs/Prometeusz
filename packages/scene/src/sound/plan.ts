// The pack's sounds (docs/assets.md "Sounds": `sounds.json`) and what a cue plays from them. A pack without the
// section, an event or a card it does not name, a clip it does not list: silence, never an error.
import { CUE_MERGE_MS, type CardSoundKind, type Cue, type Warp } from './cues.ts';

/** One sound: a clip picked by weight, at `volume`, its pitch picked in `pitch`, `delay` s after its cue (x1). */
export interface SoundDef {
  readonly clips: readonly string[];
  readonly weights?: readonly number[];
  readonly volume: number;
  readonly pitch?: readonly [number, number];
  readonly delay?: number;
}

export interface SoundIndex {
  /** Clip id -> its file in the pack. */
  readonly clips: Readonly<Record<string, string>>;
  readonly events: Readonly<Record<string, readonly SoundDef[]>>;
  /** Language -> card id -> its sounds by kind. */
  readonly cards: Readonly<Record<string, Readonly<Record<string, Partial<Record<CardSoundKind, readonly SoundDef[]>>>>>>;
}

/**
 * A clip to start: its file, `when` s after the step's start at its speed, its gain and playback rate. `from`: when its
 * event comes (its delay runs from there); `group`: the sound it is one of, whichever clip was picked.
 */
export interface PlannedSound {
  readonly file: string;
  readonly group: string;
  readonly from: number;
  readonly when: number;
  readonly gain: number;
  readonly rate: number;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The manifest's `sounds` section: its index file, else null (a pack built without sounds). */
export function soundsFile(manifest: unknown): string | null {
  const section = isObject(manifest) && isObject(manifest.sounds) ? manifest.sounds : null;
  return section && typeof section.file === 'string' && section.file !== '' ? section.file : null;
}

function soundDef(v: unknown): SoundDef | null {
  if (!isObject(v) || !Array.isArray(v.clips)) return null;
  const clips = v.clips.filter((c): c is string => typeof c === 'string');
  if (clips.length === 0) return null;
  const weights = Array.isArray(v.weights) && v.weights.length === clips.length && v.weights.every((w) => typeof w === 'number' && w >= 0)
    ? (v.weights as number[]) : undefined;
  const pitch = Array.isArray(v.pitch) && v.pitch.length === 2 && v.pitch.every((p) => typeof p === 'number' && p > 0)
    ? [v.pitch[0] as number, v.pitch[1] as number] as const : undefined;
  return {
    clips,
    volume: typeof v.volume === 'number' && v.volume >= 0 ? v.volume : 1,
    ...(weights ? { weights } : {}),
    ...(pitch ? { pitch } : {}),
    ...(typeof v.delay === 'number' && v.delay > 0 ? { delay: v.delay } : {}),
  };
}

function defs(v: unknown): SoundDef[] {
  return Array.isArray(v) ? v.map(soundDef).filter((d): d is SoundDef => d !== null) : [];
}

/** sounds.json as the scene uses it; what is not of its form is left out. */
export function readSoundIndex(json: unknown): SoundIndex {
  const clips: Record<string, string> = {};
  const events: Record<string, SoundDef[]> = {};
  const cards: Record<string, Record<string, Partial<Record<CardSoundKind, SoundDef[]>>>> = {};
  if (!isObject(json)) return { clips, events, cards };
  if (isObject(json.clips)) {
    for (const [id, entry] of Object.entries(json.clips)) {
      if (isObject(entry) && typeof entry.file === 'string') clips[id] = entry.file;
    }
  }
  if (isObject(json.events)) for (const [key, list] of Object.entries(json.events)) events[key] = defs(list);
  if (isObject(json.cards)) {
    for (const [lang, byCard] of Object.entries(json.cards)) {
      if (!isObject(byCard)) continue;
      const out: Record<string, Partial<Record<CardSoundKind, SoundDef[]>>> = (cards[lang] = {});
      for (const [card, kinds] of Object.entries(byCard)) {
        if (!isObject(kinds)) continue;
        out[card] = { play: defs(kinds.play), attack: defs(kinds.attack), death: defs(kinds.death) };
      }
    }
  }
  return { clips, events, cards };
}

/** The sounds of a cue: an event's, or a card's in `lang` (else in English, the base voices). */
export function cueSounds(index: SoundIndex, cue: Cue, lang: string): readonly SoundDef[] {
  if ('event' in cue) return index.events[cue.event] ?? [];
  const own = index.cards[lang]?.[cue.card]?.[cue.kind];
  return own && own.length > 0 ? own : index.cards.en?.[cue.card]?.[cue.kind] ?? [];
}

/** One clip of a sound by its weights; `r` in [0, 1). */
export function pickClip(sound: SoundDef, r: number): string {
  const weights = sound.weights;
  if (!weights) return sound.clips[Math.min(Math.floor(r * sound.clips.length), sound.clips.length - 1)] as string;
  const total = weights.reduce((a, b) => a + b, 0);
  let left = r * total;
  for (let i = 0; i < sound.clips.length; i++) {
    left -= weights[i] as number;
    if (left < 0) return sound.clips[i] as string;
  }
  return sound.clips[sound.clips.length - 1] as string;
}

/**
 * What the pack leaves out of the client's effects (37.2, `fsm.json`): the pitch of `AudioPlayClipAction`
 * (`m_Pitch`, dropped by the pipeline's reader), by event and clip name. A pack that names a pitch wins.
 */
const PITCH: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'coins.buy': { mana_crystal_refresh: 1.2, CoinBag_Underlay_Play_2: 1.3 },
  sell: { GadgetzanAuctioneer_card_spawn_coins_No_Delay: 1.1 },
  'triple.merge': { BG_StarMissile_1: 0.9 },
};

/** Delays the pack does not name: the shield's glass breaks 0.6 s into its effect (`SHIELD_SHARDS`), whose data has no sound. */
const DELAY: Readonly<Record<string, number>> = { 'divine.shield.pop': 0.6 };

/**
 * The client's own limits (s): `m_InstanceLimited`, one instance within `m_InstanceLimitedDuration`. What has none
 * plays once within `CUE_MERGE_MS`: one clip twice at one moment is only twice as loud.
 */
const LIMIT_S: Readonly<Record<string, number>> = {
  'divine.shield.pop': 0.2,
  'hero.deity.action': 0.2,
  'hero.deity.birth': 0.2,
  'std.location.death': 0.2,
  'std.location.summon': 0.1,
  'std.location.summon.opponent': 0.1,
  'triple.spawn': 0.3,
};

function pitchOf(sound: SoundDef, clip: string, event: string | null): readonly [number, number] {
  if (sound.pitch) return sound.pitch;
  // A clip's id is its name and a hash (`Coin_Missile_Sound.1f2e3d4c`).
  const own = event === null ? undefined : PITCH[event]?.[clip.replace(/\.[^.]*$/, '')];
  return own === undefined ? [1, 1] : [own, own];
}

/** The real time (s) at which an effect drawn on `warp` reaches its own time `t`: the first moment it is there. */
export function unwarp(warp: Warp, t: number): number {
  if (warp(0) >= t) return 0;
  let low = 0, high = t;
  if (warp(high) < t) return t;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (warp(mid) < t) low = mid;
    else high = mid;
  }
  return high;
}

/**
 * The clips a step's cues start: `when` its cue's time plus the sound's delay (on the effect's drawn clock), both at
 * the playback speed (x2 plays them twice as close); a clip the pack does not list is left out, and so is a sound
 * that has just played (`LIMIT_S`). `random` picks clips and pitches.
 */
export function planCues(index: SoundIndex, cues: readonly Cue[], lang: string, speed: number, random: () => number = Math.random): PlannedSound[] {
  const all: { sound: PlannedSound; at: number; limit: number }[] = [];
  for (const cue of cues) {
    const event = 'event' in cue ? cue.event : null;
    const warp = 'event' in cue ? cue.warp : undefined;
    for (const sound of cueSounds(index, cue, lang)) {
      const clip = pickClip(sound, random());
      const file = index.clips[clip];
      if (!file || sound.volume <= 0) continue;
      const own = sound.delay ?? (event === null ? 0 : DELAY[event] ?? 0);
      const at = Math.max(0, cue.at / 1000 + (warp ? unwarp(warp, own) : own));
      const [low, high] = pitchOf(sound, clip, event);
      all.push({
        at,
        limit: Math.max(CUE_MERGE_MS / 1000, event === null ? 0 : LIMIT_S[event] ?? 0),
        sound: {
          file,
          group: sound.clips.join('|'),
          from: Math.max(0, cue.at / 1000) / speed,
          when: at / speed,
          gain: sound.volume,
          rate: low === high ? low : low + (high - low) * random(),
        },
      });
    }
  }
  all.sort((a, b) => a.at - b.at);
  const last = new Map<string, number>();
  return all.filter(({ sound, at, limit }) => {
    const before = last.get(sound.group);
    if (before !== undefined && at - before < limit) return false;
    last.set(sound.group, at);
    return true;
  }).map((p) => p.sound);
}
