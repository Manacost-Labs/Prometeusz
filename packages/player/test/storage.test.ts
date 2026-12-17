// AC15: the browser keeps the speed, the sound and the language, nothing else; blocked storage changes nothing.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLUME, LANG_KEY, MUTED_KEY, readLang, readSound, readSpeed, SPEED_KEY, VOLUME_KEY, writeLang, writeSound, writeSpeed,
  type KeyValue,
} from '../src/storage.ts';

class Store implements KeyValue {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const blocked: KeyValue = {
  getItem: () => { throw new DOMException('denied', 'SecurityError'); },
  setItem: () => { throw new DOMException('denied', 'QuotaExceededError'); },
};

describe('what the player keeps', () => {
  it('the speed and the language, under two keys', () => {
    const store = new Store();
    writeSpeed(4, store);
    writeLang('en', store);

    expect([...store.items.keys()].sort()).toEqual([LANG_KEY, SPEED_KEY].sort());
    expect(readSpeed(store)).toBe(4);
    expect(readLang(store)).toBe('en');
  });

  it('defaults for nothing kept or something else kept', () => {
    const store = new Store();
    expect(readSpeed(store)).toBe(1);
    expect(readLang(store)).toBeUndefined();

    store.setItem(SPEED_KEY, '3');
    store.setItem(LANG_KEY, 'de');
    expect(readSpeed(store)).toBe(1);
    expect(readLang(store)).toBeUndefined();
  });

  it('storage that throws or is missing: defaults, no error', () => {
    expect(() => { writeSpeed(2, blocked); writeLang('ru', blocked); }).not.toThrow();
    expect(readSpeed(blocked)).toBe(1);
    expect(readLang(blocked)).toBeUndefined();
    expect(readSpeed(undefined)).toBe(1);
    expect(() => { writeSound({ muted: false, volume: 0.3 }, blocked); }).not.toThrow();
    expect(readSound(blocked)).toEqual({ muted: true, volume: DEFAULT_VOLUME });
    expect(readSound(undefined)).toEqual({ muted: true, volume: DEFAULT_VOLUME });
  });

  it('the sound: muted on the first visit, then as it was left', () => {
    const store = new Store();
    expect(readSound(store)).toEqual({ muted: true, volume: DEFAULT_VOLUME });

    writeSound({ muted: false, volume: 0.25 }, store);
    expect([...store.items.keys()].sort()).toEqual([MUTED_KEY, VOLUME_KEY].sort());
    expect(readSound(store)).toEqual({ muted: false, volume: 0.25 });

    writeSound({ muted: true, volume: 0.25 }, store);
    expect(readSound(store)).toEqual({ muted: true, volume: 0.25 });
  });

  it('a kept volume out of range or not a number: the default', () => {
    const store = new Store();
    for (const bad of ['0', '-1', '2', 'loud', '']) {
      store.setItem(VOLUME_KEY, bad);
      expect(readSound(store).volume).toBe(DEFAULT_VOLUME);
    }
    store.setItem(MUTED_KEY, 'yes');
    expect(readSound(store).muted).toBe(true);
  });
});
