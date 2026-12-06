import { describe, expect, it } from 'vitest';
import { CardTextures, FixedTextures, imageBitmapsWork, STAND_IN_CAPACITY } from '../src/assets.ts';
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
    // A render from the pack first, then the CDN (P2c); BG_CDN_ONLY is one the pack lists as missing.
    renderUrls: (id) => (id === 'BG_CDN_ONLY' ? [`cdn/${id}.webp`] : [`renders/ru/${id}.webp`, `cdn/${id}.webp`]),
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

  it('the scene hears of a texture whose load the preload started (QA Q1′)', async () => {
    const { source, cache, log, textures } = cards();
    cache.preload(['art/BG_A.webp']);
    const slot = textures.art('BG_A');
    expect(textures.art('BG_A')).toBe(slot);
    expect(log.arrived).toBe(0);
    source.arrive('art/BG_A.webp');
    await tick();
    expect(log.arrived).toBe(1);
    expect(textures.art('BG_A')).toBe('tex:art/BG_A.webp');
  });

  it('an id that is not a card id is never put into a URL: the stand-in (review N5)', () => {
    const { source, log, textures } = cards();
    expect(textures.render('..')).toMatch(/^r:Name of \.\./);
    expect(textures.art('BG/../x')).toMatch(/^a:Name of BG/);
    expect(source.waiting.size).toBe(0);
    expect(log.missing).toEqual(['..', 'BG/../x']);
  });

  it('a card without art gets its named stand-in, reported once', async () => {
    const { source, log, textures } = cards(['BG_NOART']);
    expect(textures.art('BG_NOART')).toMatch(/^a:Name of BG_NOART/);
    expect(textures.art('BG_NOART')).toBe(textures.art('BG_NOART'));
    textures.render('BG_X');
    source.fail('renders/ru/BG_X.webp');
    await tick();
    textures.render('BG_X');
    source.fail('cdn/BG_X.webp');
    await tick();
    expect(textures.render('BG_X')).toMatch(/^r:Name of BG_X/);
    expect(log.missing).toEqual(['BG_NOART', 'BG_X']);
  });

  it('a render comes from the pack; the CDN only when the pack has none, then the named stand-in (P2c)', async () => {
    const { source, log, textures } = cards();
    const slot = textures.render('BG_A');
    expect([...source.waiting.keys()]).toEqual(['renders/ru/BG_A.webp']);
    source.arrive('renders/ru/BG_A.webp');
    await tick();
    expect(textures.render('BG_A')).toBe('tex:renders/ru/BG_A.webp');
    expect(source.waiting.has('cdn/BG_A.webp')).toBe(false);

    // The pack's file fails: the scene draws again and the next frame asks the CDN, without a stand-in in between.
    expect(textures.render('BG_B')).toBe(slot);
    source.fail('renders/ru/BG_B.webp');
    await tick();
    expect(log.arrived).toBe(2);
    expect(log.missing).toEqual([]);
    expect(textures.render('BG_B')).toBe(slot);
    source.arrive('cdn/BG_B.webp');
    await tick();
    expect(textures.render('BG_B')).toBe('tex:cdn/BG_B.webp');

    // Listed as missing by the pack: straight to the CDN; failing there too gives the dark plate with the name.
    textures.render('BG_CDN_ONLY');
    expect(source.waiting.has('renders/ru/BG_CDN_ONLY.webp')).toBe(false);
    source.fail('cdn/BG_CDN_ONLY.webp');
    await tick();
    expect(textures.render('BG_CDN_ONLY')).toMatch(/^r:Name of BG_CDN_ONLY/);
    expect(log.missing).toEqual(['BG_CDN_ONLY']);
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

  it('a required failure is known at once, before every load settles (review m14); an optional one is not', () => {
    const { done, textures } = fixed();
    textures.get('ui/gold.png', [true, true], false);
    textures.get('textures/board.png', [false, false], true);
    textures.get('textures/slow.png', [false, false], true);
    done.get('ui/gold.png')?.(false);
    expect(textures.failed).toBeNull();
    done.get('textures/board.png')?.(false);
    expect(textures.failed).toBe('textures/board.png');
  });

  it('one load per URL and wrap mode', () => {
    const { textures } = fixed();
    const a = textures.get('t.png', [true, true], true);
    expect(textures.get('t.png', [true, true], true)).toBe(a);
    textures.get('t.png', [false, true], true);
    expect([...textures.all()]).toHaveLength(2);
  });
});

describe('ImageBitmap only where three.js itself takes it (review m12)', () => {
  const UA = {
    chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    safari166: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
    safari17: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    firefox97: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:97.0) Gecko/20100101 Firefox/97.0',
    firefox98: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:98.0) Gecko/20100101 Firefox/98.0',
  };

  it('Chrome, Safari 17, Firefox 98: ImageBitmap; Safari 16.6, Firefox 97, no createImageBitmap: TextureLoader', () => {
    expect(imageBitmapsWork(UA.chrome, true)).toBe(true);
    expect(imageBitmapsWork(UA.safari17, true)).toBe(true);
    expect(imageBitmapsWork(UA.firefox98, true)).toBe(true);
    expect(imageBitmapsWork(UA.safari166, true)).toBe(false);
    expect(imageBitmapsWork(UA.firefox97, true)).toBe(false);
    expect(imageBitmapsWork(UA.chrome, false)).toBe(false);
  });
});
