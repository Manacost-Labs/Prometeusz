import { isLang, type Lang } from './i18n/index.ts';
import { isSpeed, type Speed } from './player/speed.ts';

// The only things the player keeps in the browser (AC15): the speed, the sound (muted, its volume), the viewer's
// settings (quality, motion) and the language chosen on a page that lets the viewer choose it. Storage may be
// missing or throw (private windows, blocked site data): then nothing is kept and the defaults apply.

export const SPEED_KEY = 'hp-replay:speed';
export const LANG_KEY = 'hp-replay:lang';
export const MUTED_KEY = 'hp-replay:muted';
export const VOLUME_KEY = 'hp-replay:volume';
export const QUALITY_KEY = 'hp-replay:quality';
export const MOTION_KEY = 'hp-replay:motion';

/** How sharp the board is drawn: by the device, sharper (heavier), or lighter (faster on a phone or a weak laptop). */
export type Quality = 'auto' | 'high' | 'low';
/** Animation: as the system asks (`prefers-reduced-motion`), always reduced, or always full. */
export type MotionChoice = 'auto' | 'reduce' | 'full';

export const QUALITIES: readonly Quality[] = ['auto', 'high', 'low'];
export const MOTIONS: readonly MotionChoice[] = ['auto', 'reduce', 'full'];

/** The volume the sound has until one is chosen; muted until it is turned on. */
export const DEFAULT_VOLUME = 0.6;

/** The player's sound: muted on the first visit, then as it was left. */
export interface SoundSetting {
  muted: boolean;
  /** 0..1. */
  volume: number;
}

/** The store; tests pass a fake. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function store(): KeyValue | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readSpeed(kv: KeyValue | undefined = store()): Speed {
  try {
    const value = Number(kv?.getItem(SPEED_KEY));
    return isSpeed(value) ? value : 1;
  } catch {
    return 1;
  }
}

export function writeSpeed(speed: Speed, kv: KeyValue | undefined = store()): void {
  try {
    kv?.setItem(SPEED_KEY, String(speed));
  } catch {
    // Not kept: the speed stays for this page only.
  }
}

export function readLang(kv: KeyValue | undefined = store()): Lang | undefined {
  try {
    const value = kv?.getItem(LANG_KEY);
    return isLang(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeLang(lang: Lang, kv: KeyValue | undefined = store()): void {
  try {
    kv?.setItem(LANG_KEY, lang);
  } catch {
    // Not kept: the language stays for this page only.
  }
}

export function readSound(kv: KeyValue | undefined = store()): SoundSetting {
  try {
    const muted = kv?.getItem(MUTED_KEY) !== 'false';
    const kept = kv?.getItem(VOLUME_KEY);
    const volume = kept === null || kept === undefined || kept === '' ? Number.NaN : Number(kept);
    return { muted, volume: Number.isFinite(volume) && volume > 0 && volume <= 1 ? volume : DEFAULT_VOLUME };
  } catch {
    return { muted: true, volume: DEFAULT_VOLUME };
  }
}

export function writeSound(sound: SoundSetting, kv: KeyValue | undefined = store()): void {
  try {
    kv?.setItem(MUTED_KEY, String(sound.muted));
    kv?.setItem(VOLUME_KEY, String(sound.volume));
  } catch {
    // Not kept: the sound stays for this page only.
  }
}

/** One of `allowed` kept under `key`, else `fallback` (nothing kept, something else kept, storage that throws). */
function readChoice<T extends string>(key: string, allowed: readonly T[], fallback: T, kv: KeyValue | undefined): T {
  try {
    const value = kv?.getItem(key);
    return allowed.find(a => a === value) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeChoice(key: string, value: string, kv: KeyValue | undefined): void {
  try {
    kv?.setItem(key, value);
  } catch {
    // Not kept: the choice stays for this page only.
  }
}

export function readQuality(kv: KeyValue | undefined = store()): Quality {
  return readChoice(QUALITY_KEY, QUALITIES, 'auto', kv);
}

export function writeQuality(quality: Quality, kv: KeyValue | undefined = store()): void {
  writeChoice(QUALITY_KEY, quality, kv);
}

export function readMotion(kv: KeyValue | undefined = store()): MotionChoice {
  return readChoice(MOTION_KEY, MOTIONS, 'auto', kv);
}

export function writeMotion(motion: MotionChoice, kv: KeyValue | undefined = store()): void {
  writeChoice(MOTION_KEY, motion, kv);
}
