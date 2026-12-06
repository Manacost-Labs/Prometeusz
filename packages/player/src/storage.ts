import { isLang, type Lang } from './i18n/index.ts';
import { isSpeed, type Speed } from './player/speed.ts';

// The only things the player keeps in the browser (AC15): the speed, and on the dev page the language. Storage may be
// missing or throw (private windows, blocked site data): then nothing is kept and the defaults apply.

export const SPEED_KEY = 'hp-replay:speed';
export const LANG_KEY = 'hp-replay:lang';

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
