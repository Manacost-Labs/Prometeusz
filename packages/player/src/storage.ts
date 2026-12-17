import { isLang, type Lang } from './i18n/index.ts';
import { isSpeed, type Speed } from './player/speed.ts';

// The only things the player keeps in the browser (AC15): the speed, the sound (muted, its volume), and on the dev page
// the language. Storage may be
// missing or throw (private windows, blocked site data): then nothing is kept and the defaults apply.

export const SPEED_KEY = 'hp-replay:speed';
export const LANG_KEY = 'hp-replay:lang';
export const MUTED_KEY = 'hp-replay:muted';
export const VOLUME_KEY = 'hp-replay:volume';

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
