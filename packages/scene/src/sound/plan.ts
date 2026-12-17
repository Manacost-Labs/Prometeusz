// The pack's sounds (docs/assets.md "Sounds": `sounds.json`) and what a cue plays from them. A pack without the
// section, an event or a card it does not name, a clip it does not list: silence, never an error.
import type { CardSoundKind, Cue } from './cues.ts';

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

/** A clip to start: its file, `when` s after the step's start at its speed, its gain and playback rate. */
export interface PlannedSound {
  readonly file: string;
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
 * The clips a step's cues start: `when` its cue's time plus the sound's delay, both at the playback speed (x2 plays
 * them twice as close); a clip the pack does not list is left out. `random` picks clips and pitches.
 */
export function planCues(index: SoundIndex, cues: readonly Cue[], lang: string, speed: number, random: () => number = Math.random): PlannedSound[] {
  const out: PlannedSound[] = [];
  for (const cue of cues) {
    for (const sound of cueSounds(index, cue, lang)) {
      const file = index.clips[pickClip(sound, random())];
      if (!file || sound.volume <= 0) continue;
      const [low, high] = sound.pitch ?? [1, 1];
      out.push({
        file,
        when: Math.max(0, cue.at / 1000 + (sound.delay ?? 0)) / speed,
        gain: sound.volume,
        rate: low === high ? low : low + (high - low) * random(),
      });
    }
  }
  return out.sort((a, b) => a.when - b.when);
}
