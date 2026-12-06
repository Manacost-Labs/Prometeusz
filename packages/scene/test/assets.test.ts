import { describe, expect, it } from 'vitest';
import { CardTextures, FixedTextures, STAND_IN_CAPACITY } from '../src/assets.ts';
import { TextureCache, type TextureSource } from '../src/textures.ts';

/** Loads that finish when the test says so. */
class Pending implements TextureSource<string> {
  readonly waiting = new Map<string, { ok: (t: string) => void; fail: (e: Error) => void }>();
  readonly disposed: string[] = [];

  load(url: string): Promise<string> {
    return new Promise((ok, fail) => this.waiting.set(url, { ok, fail }));
  }

  dispose(t: string): void {
    this.disposed.push(t);
  }

  arrive(url: string): void {
    this.waiting.get(url)?.ok(`tex:${url}`);
  }

  fail(url: string): void {
    this.waiting.get(url)?.fail(new Error('404'));
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function cards(missing: string[] = []) {
  const source = new Pending();
  const cache = new TextureCache(source, 256);
  const log = { arrived: 0, missing: [] as string[], made: [] as (string | null)[], disposed: [] as string[] };
  const textures = new CardTextures<string>({
    cache,
    artUrl: (id) => `art/${id}.webp`,
    renderUrl: (id) => `render/${id}.png`,
    artMissing: new Set(missing),
    standIn: (name, render) => {
      log.made.push(name);
      return `${render ? 'r' : 'a'}:${name ?? 'slot'}:${log.made.length}`;
    },
    nameOf: (id) => `Name of ${id}`,
    arrived: () => { log.arrived++; },
    missing: (id) => { log.missing.push(id); },
    dispose: (t) => { log.disposed.push(t); },
  });
  return { source, cache, log, textures };
}

describe('card textures: what the actors get while art loads (QA Q1, Q7)', () => {
  it('the shared dark slot while loading, the art once it arrives, and the scene is told to draw again', async () => {
    const { source, log, textures } = cards();
    const first = textures.art('BG_A');
    const second = textures.art('BG_B');
    // One slot for every card that is loading: not a texture per card.
    expect(first).toBe(second);
    expect(log.made).toEqual([null]);
    expect(log.arrived).toBe(0);
    source.arrive('art/BG_A.webp');
    await tick();
    // Under reduced motion nothing else redraws the scene: the arrival must (QA Q1).
    expect(log.arrived).toBe(1);
    expect(textures.art('BG_A')).toBe('tex:art/BG_A.webp');
  });

  it('a card without art gets its named stand-in, reported once', async () => {
    const { source, log, textures } = cards(['BG_NOART']);
    expect(textures.art('BG_NOART')).toMatch(/^a:Name of BG_NOART/);
    expect(textures.art('BG_NOART')).toBe(textures.art('BG_NOART'));
    textures.render('BG_X');
    source.fail('render/BG_X.png');
    await tick();
    expect(textures.render('BG_X')).toMatch(/^r:Name of BG_X/);
    expect(log.missing).toEqual(['BG_NOART', 'BG_X']);
  });

  it(`named stand-ins are bounded (${STAND_IN_CAPACITY}) and the evicted ones disposed; dispose frees the rest`, () => {
    const ids = Array.from({ length: STAND_IN_CAPACITY + 10 }, (_, i) => `BG_${i}`);
    const { log, textures } = cards(ids);
    for (const id of ids) textures.art(id);
    expect(textures.standIns).toBe(STAND_IN_CAPACITY);
    expect(log.disposed).toHaveLength(10);
    expect(log.disposed[0]).toMatch(/^a:Name of BG_0:/);
    textures.dispose();
    expect(textures.standIns).toBe(0);
    expect(log.disposed).toHaveLength(10 + STAND_IN_CAPACITY);
  });
});

describe('fixed textures: required and optional (QA Q2)', () => {
  function fixed() {
    const done = new Map<string, (ok: boolean) => void>();
    const log = { arrived: 0, fatal: [] as string[] };
    const textures = new FixedTextures<string>({
      make: (url, _clamp, cb) => { done.set(url, cb); return `t:${url}`; },
      arrived: () => { log.arrived++; },
      fatal: (url) => { log.fatal.push(url); },
    });
    return { done, log, textures };
  }

  it('an optional image that fails is silent: no pack error, the scene goes on', async () => {
    const { done, log, textures } = fixed();
    textures.get('ui/gold.png', [true, true], false);
    textures.get('textures/board.png', [false, false], true);
    done.get('ui/gold.png')?.(false);
    done.get('textures/board.png')?.(true);
    expect(await textures.settled()).toBeNull();
    expect(log.fatal).toEqual([]);
    expect(log.arrived).toBe(1);
  });

  it('a required texture of the table that fails is fatal, even when it fails late', async () => {
    const { done, log, textures } = fixed();
    textures.get('textures/board.png', [false, false], true);
    const settled = textures.settled();
    done.get('textures/board.png')?.(false);
    expect(await settled).toBe('textures/board.png');
    expect(log.fatal).toEqual(['textures/board.png']);
  });

  it('one load per URL and wrap mode', () => {
    const { textures } = fixed();
    const a = textures.get('t.png', [true, true], true);
    expect(textures.get('t.png', [true, true], true)).toBe(a);
    textures.get('t.png', [false, true], true);
    expect([...textures.all()]).toHaveLength(2);
  });
});
