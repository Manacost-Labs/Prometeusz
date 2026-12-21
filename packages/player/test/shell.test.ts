// The viewer's settings (src/shell/settings.ts): kept in the browser, the system's reduced motion unless chosen.
import { describe, expect, it } from 'vitest';
import { pixelRatioOf, reducedOf, ViewerSettings } from '../src/shell/settings.ts';
import { MOTION_KEY, QUALITY_KEY, readMotion, readQuality, writeMotion, writeQuality, type KeyValue } from '../src/storage.ts';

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

/** `prefers-reduced-motion` of a system the test switches. */
class System {
  matches = false;
  readonly listeners = new Set<() => void>();
  readonly win = { matchMedia: () => this as unknown as MediaQueryList };
  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }

  set(matches: boolean): void {
    this.matches = matches;
    for (const listener of this.listeners) listener();
  }
}

describe('the viewer\'s settings in storage', () => {
  it('quality and motion under their keys; anything else kept reads as auto', () => {
    const store = new Store();
    expect(readQuality(store)).toBe('auto');
    expect(readMotion(store)).toBe('auto');
    writeQuality('low', store);
    writeMotion('reduce', store);
    expect(Object.fromEntries(store.items)).toEqual({ [QUALITY_KEY]: 'low', [MOTION_KEY]: 'reduce' });
    expect(readQuality(store)).toBe('low');
    expect(readMotion(store)).toBe('reduce');
    store.setItem(QUALITY_KEY, 'ultra');
    store.setItem(MOTION_KEY, '');
    expect(readQuality(store)).toBe('auto');
    expect(readMotion(store)).toBe('auto');
  });

  it('storage that throws or is missing: auto, no error', () => {
    expect(() => { writeQuality('high', blocked); writeMotion('full', blocked); }).not.toThrow();
    expect(readQuality(blocked)).toBe('auto');
    expect(readMotion(undefined)).toBe('auto');
  });
});

describe('ViewerSettings', () => {
  it('the scene\'s pixel ratio by the quality', () => {
    expect(pixelRatioOf('auto', 1)).toBe(1);
    expect(pixelRatioOf('auto', 3)).toBe(2);
    expect(pixelRatioOf('high', 1)).toBe(1.5);
    expect(pixelRatioOf('high', 1.75)).toBe(1.75);
    expect(pixelRatioOf('high', 3)).toBe(2);
    expect(pixelRatioOf('low', 3)).toBe(1);
    expect(pixelRatioOf('auto', Number.NaN)).toBe(1);
    expect(pixelRatioOf('auto', 0)).toBe(1);
  });

  it('reduced motion: the system\'s unless the viewer chose', () => {
    expect(reducedOf('auto', true)).toBe(true);
    expect(reducedOf('auto', false)).toBe(false);
    expect(reducedOf('reduce', false)).toBe(true);
    expect(reducedOf('full', true)).toBe(false);
  });

  it('a change of quality is kept and redraws the board at the new ratio', () => {
    const store = new Store();
    const settings = new ViewerSettings(null, store);
    let redraws = 0;
    const off = settings.shell().onDisplay?.(() => { redraws++; });
    settings.setQuality('auto');
    expect(redraws).toBe(0);
    settings.setQuality('low');
    expect(redraws).toBe(1);
    expect(settings.shell().pixelRatio?.(2)).toBe(1);
    expect(store.getItem(QUALITY_KEY)).toBe('low');
    off?.();
    settings.setQuality('high');
    expect(redraws).toBe(1);
    expect(new ViewerSettings(null, store).quality).toBe('high');
  });

  it('the player hears reduced motion as the viewer chose it over the system', () => {
    const system = new System();
    const store = new Store();
    const settings = new ViewerSettings(system.win, store);
    const query = settings.shell().motion;
    const heard: boolean[] = [];
    const listener = (e: { matches: boolean }): void => { heard.push(e.matches); };
    query?.addEventListener('change', listener);
    expect(query?.matches).toBe(false);

    system.set(true);
    expect(query?.matches).toBe(true);
    settings.setMotion('full');
    expect(query?.matches).toBe(false);
    system.set(false);
    system.set(true);
    settings.setMotion('reduce');
    settings.setMotion('auto');
    expect(heard).toEqual([true, false, true]);
    expect(store.getItem(MOTION_KEY)).toBe('auto');

    query?.removeEventListener('change', listener);
    system.set(false);
    expect(heard).toHaveLength(3);
    settings.dispose();
    expect(system.listeners.size).toBe(0);
  });

  it('marks the player\'s host with the choice, for the shell\'s own animations', () => {
    const settings = new ViewerSettings(null, new Store());
    const host = { dataset: {} } as HTMLElement;
    settings.mark(host);
    expect(host.dataset['hpMotion']).toBe('auto');
    settings.setMotion('reduce');
    expect(host.dataset['hpMotion']).toBe('reduce');
  });

  it('the panel\'s part carries the page\'s language, link and picker', () => {
    const settings = new ViewerSettings(null, new Store());
    const share = (step: number): string => `?step=${String(step)}`;
    const panel = settings.shell({ share }).panel;
    expect(panel?.viewer).toBe(settings);
    expect(panel?.share?.(4)).toBe('?step=4');
    expect(panel?.lang).toBeUndefined();
    expect(panel?.open).toBeUndefined();
  });
});
