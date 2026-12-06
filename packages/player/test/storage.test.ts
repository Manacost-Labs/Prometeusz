// AC15: the browser keeps the speed and the language, nothing else; blocked storage changes nothing.
import { describe, expect, it } from 'vitest';
import { LANG_KEY, readLang, readSpeed, SPEED_KEY, writeLang, writeSpeed, type KeyValue } from '../src/storage.ts';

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
  });
});
