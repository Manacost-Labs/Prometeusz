import { describe, expect, it } from 'vitest';
import { CardTextures, FixedTextures, imageBitmapsWork, refusingBareArt, STAND_IN_CAPACITY } from '../src/assets.ts';
import { CARD_IMAGE_BASE } from '../src/pack.ts';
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

function cards(missing: string[] = [], local = new Set<string>()) {
  const source = new Pending();
  const cache = new TextureCache(source, 256);
  const log = { arrived: 0, missing: [] as string[], made: [] as (string | null)[], disposed: [] as string[] };
  const textures = new CardTextures<string>({
    cache,
    artUrl: (id) => `art/${id}.webp`,
    // A render from the pack first, then the CDN (P2c); BG_CDN_ONLY is one the pack lists as missing, BG_NOWHERE one
    // the CDN has only a placeholder for.
    renderUrls: (id) => (id === 'BG_NOWHERE' ? [] : id === 'BG_CDN_ONLY' ? [`cdn/${id}.webp`] : [`renders/ru/${id}.webp`, `cdn/${id}.webp`]),
    artMissing: new Set(missing),
    hasLocalArt: (id) => local.has(id),
    standIn: (name, render, portrait) => {
      log.made.push(name);
      if (portrait) return `picture:${portrait}`;
      return `${render ? 'r' : 'a'}:${name ?? 'slot'}:${log.made.length}`;
    },
    nameOf: (id) => id === 'BG_NOWHERE' && local.has(id) ? '' : `Name of ${id}`,
    arrived: () => { log.arrived++; },
    missing: (id) => { log.missing.push(id); },
    dispose: (t) => { log.disposed.push(t); },
  });
  return { source, cache, log, textures };
}

describe('card textures: what the actors get while art loads (QA Q1, Q7)', () => {
  it('a card without a render to ask for counts as failed at once: its actor draws it (no English renders)', () => {
    const { textures } = cards();
    expect(textures.renderFailed('BG_NOWHERE', 0)).toBe(true);
    expect(textures.renderFailed('BG_CDN_ONLY', 0)).toBe(false);
    expect(textures.renderFailed('../x', 0)).toBe(false);
  });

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

  it('a missing hand render uses its local portrait even if only the hand has appeared', async () => {
    const { source, cache, log, textures } = cards([], new Set(['BG_CDN_ONLY']));
    const id = 'BG_CDN_ONLY';
    const slot = textures.render(id);
    expect([...source.waiting.keys()]).toEqual(['cdn/BG_CDN_ONLY.webp']);
    source.fail('cdn/BG_CDN_ONLY.webp');
    await tick();
    expect(textures.render(id)).toBe(slot);
    expect([...source.waiting.keys()]).toEqual(['cdn/BG_CDN_ONLY.webp', 'art/BG_CDN_ONLY.webp']);
    const last = log.arrived;
    source.arrive('art/BG_CDN_ONLY.webp');
    await tick();
    expect(log.arrived).toBeGreaterThan(last);
    expect(textures.render(id)).toBe('picture:tex:art/BG_CDN_ONLY.webp');
    cache.clear();
    expect(textures.render(id)).toBe('picture:tex:art/BG_CDN_ONLY.webp');
    expect(cache.size).toBe(0);
    textures.dispose();
    expect(log.disposed.filter((x) => x.startsWith('picture:'))).toHaveLength(1);
  });

  it('a held or hidden hand never starts a fallback fetch. A failure redraws without retrying', async () => {
    const { source, log, textures } = cards([], new Set(['BG_NOWHERE', '', '../bad']));
    textures.render('');
    textures.render('../bad');
    textures.hold(true);
    textures.render('BG_NOWHERE');
    expect(source.waiting.size).toBe(0);
    textures.hold(false);
    textures.render('BG_NOWHERE');
    expect([...source.waiting.keys()]).toEqual(['art/BG_NOWHERE.webp']);
    const last = log.arrived;
    source.fail('art/BG_NOWHERE.webp');
    await tick();
    expect(log.arrived).toBeGreaterThan(last);
    expect(textures.render('BG_NOWHERE')).toMatch(/^r:\?:/);
    expect(textures.render('BG_NOWHERE')).toBe(textures.render('BG_NOWHERE'));
    expect(log.missing.filter((id) => id === 'BG_NOWHERE')).toHaveLength(1);
  });

  it('replaces a failed board portrait even if a hand fallback already reported the card', async () => {
    const { source, log, textures } = cards([], new Set(['BG_NOWHERE']));
    const id = 'BG_NOWHERE';
    const slot = textures.art(id);
    textures.render(id);
    const last = log.arrived;
    source.fail('art/BG_NOWHERE.webp');
    await tick();
    expect(log.arrived).toBeGreaterThan(last);
    expect(textures.art(id)).not.toBe(slot);
    expect(textures.render(id)).toMatch(/^r:\?:/);
    expect(log.missing).toEqual([id]);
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

    // No source at all (the CDN has only a placeholder): the named stand-in at once, nothing is asked.
    const asked = source.waiting.size;
    expect(textures.render('BG_NOWHERE')).toMatch(/^r:Name of BG_NOWHERE/);
    expect(source.waiting.size).toBe(asked);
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

describe('card pictures while the timeline is dragged (P4g, R6 finding 6)', () => {
  it('held: a picture not asked for yet is not asked for; one cached or already loading is still drawn; release redraws', async () => {
    const { source, cache, log, textures } = cards();
    textures.art('BG_A');
    source.arrive('art/BG_A.webp');
    await tick();
    cache.preload(['art/BG_B.webp']);
    textures.hold(true);
    expect(textures.art('BG_A')).toBe('tex:art/BG_A.webp');
    const slot = textures.art('BG_C');
    expect(source.waiting.has('art/BG_C.webp')).toBe(false);
    source.arrive('art/BG_B.webp');
    await tick();
    expect(textures.art('BG_B')).toBe('tex:art/BG_B.webp');
    const arrived = log.arrived;
    textures.hold(false);
    expect(log.arrived).toBe(arrived + 1);
    expect(textures.art('BG_C')).toBe(slot);
    expect(source.waiting.has('art/BG_C.webp')).toBe(true);
  });
});

describe("the CDN's bare art in the scene's loader (QA P2c Q5)", () => {
  type Pic = { url: string; width: number; height: number };
  function loader(sizes: Record<string, [number, number]>) {
    const disposed: string[] = [];
    const source = refusingBareArt<Pic>({
      load: (url) => Promise.resolve({ url, width: sizes[url]?.[0] ?? 0, height: sizes[url]?.[1] ?? 0 }),
      dispose: (t) => { disposed.push(t.url); },
    }, (t) => t, CARD_IMAGE_BASE);
    return { cache: new TextureCache(source, 256), disposed };
  }

  it('a square from the CDN fails the load and is freed; an upright one and any picture of the pack are kept', async () => {
    const square = `${CARD_IMAGE_BASE}BG36_345/thumb.webp`;
    const upright = `${CARD_IMAGE_BASE}BG26_135/thumb.webp`;
    const pack = 'http://localhost/replay-assets/b/art/BG36_345.webp';
    const { cache, disposed } = loader({ [square]: [360, 360], [upright]: [360, 497], [pack]: [512, 512] });
    expect(await cache.get(square)).toBeNull();
    expect(cache.hasFailed(square)).toBe(true);
    expect(disposed).toEqual([square]);
    expect(await cache.get(upright)).toMatchObject({ width: 360, height: 497 });
    expect(await cache.get(pack)).toMatchObject({ width: 512, height: 512 });
  });

  it('a card whose only CDN answer is the bare art ends with its named stand-in', async () => {
    const square = `${CARD_IMAGE_BASE}BG36_345/thumb.webp`;
    const { cache } = loader({ [square]: [360, 360] });
    const log: string[] = [];
    const textures = new CardTextures<Pic>({
      cache,
      artUrl: (id) => `art/${id}`,
      renderUrls: () => [square],
      artMissing: new Set(),
      standIn: (name) => ({ url: `stand-in:${name ?? 'slot'}`, width: 0, height: 0 }),
      nameOf: (id) => `Name of ${id}`,
      arrived: () => undefined,
      missing: (id) => { log.push(id); },
      dispose: () => undefined,
    });
    expect(textures.render('BG36_345').url).toBe('stand-in:slot');
    await tick();
    expect(textures.render('BG36_345').url).toBe('stand-in:Name of BG36_345');
    expect(log).toEqual(['BG36_345']);
  });
});

describe('fixed textures: required and optional (QA Q2)', () => {
  function fixed() {
    const done = new Map<string, (ok: boolean) => void>();
    const log = { arrived: 0, fatal: [] as string[], late: [] as string[] };
    const asked: string[] = [];
    const textures = new FixedTextures<string>({
      make: (url) => `t:${url}`,
      fill: (url, _t, cb) => { asked.push(url); done.set(url, cb); },
      arrived: () => { log.arrived++; },
      fatal: (url) => { log.fatal.push(url); },
      late: (url) => { log.late.push(url); },
    });
    return { done, log, textures, asked };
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
    const { textures, asked } = fixed();
    const a = textures.get('t.png', [true, true], true);
    expect(textures.get('t.png', [true, true], true)).toBe(a);
    textures.get('t.png', [false, true], true);
    expect([...textures.all()]).toHaveLength(2);
    expect(asked).toEqual(['t.png', 't.png']);
  });
});

describe('fixed textures named before they load (P4g: the warm-up, the combat table, the screens)', () => {
  function fixed() {
    const done = new Map<string, (ok: boolean) => void>();
    const asked: string[] = [];
    const textures = new FixedTextures<string>({
      make: (url) => `t:${url}`,
      fill: (url, _t, cb) => { asked.push(url); done.set(url, cb); },
      arrived: () => undefined,
      fatal: () => undefined,
      late: () => undefined,
    });
    return { done, asked, textures };
  }
  const key = (url: string): string => FixedTextures.key(url, [false, false]);

  it('ref makes the texture without asking for its picture; get and load ask once', async () => {
    const { done, asked, textures } = fixed();
    const t = textures.ref('combat.png', [false, false], true);
    expect(t).toBe('t:combat.png');
    expect(asked).toEqual([]);
    expect(textures.loaded([key('combat.png')])).toBe(false);
    const loading = textures.load([key('combat.png')]);
    expect(textures.get('combat.png', [false, false], true)).toBe(t);
    expect(asked).toEqual(['combat.png']);
    done.get('combat.png')?.(true);
    expect(await loading).toBeNull();
    expect(textures.loaded([key('combat.png')])).toBe(true);
  });

  it('settled waits only for the pictures asked for: a named one does not hold the first step', async () => {
    const { done, textures } = fixed();
    textures.ref('end-screen.png', [false, false], true);
    textures.get('tavern.png', [false, false], true);
    done.get('tavern.png')?.(true);
    expect(await textures.settled()).toBeNull();
    expect(textures.loaded([key('end-screen.png')])).toBe(false);
  });

  it('a required picture that fails: load gives its URL, loaded is true (the step does not wait forever)', async () => {
    const { done, textures } = fixed();
    textures.ref('combat.png', [false, false], true);
    textures.ref('fx.png', [false, false], false);
    const loading = textures.load([key('combat.png'), key('fx.png')]);
    done.get('fx.png')?.(false);
    done.get('combat.png')?.(false);
    expect(await loading).toBe('combat.png');
    expect(textures.loaded([key('combat.png'), key('fx.png')])).toBe(true);
    expect(textures.failed).toBe('combat.png');
  });

  it('a picture past its deadline is late, not broken: no pack error, the wait ends; if it still comes it is used', async () => {
    const done = new Map<string, (ok: boolean, late?: boolean) => void>();
    const log = { late: [] as string[], fatal: [] as string[], arrived: 0 };
    const textures = new FixedTextures<string>({
      make: (url) => `t:${url}`,
      fill: (url, _t, cb) => { done.set(url, cb); },
      arrived: () => { log.arrived++; },
      fatal: (url) => { log.fatal.push(url); },
      late: (url) => { log.late.push(url); },
    });
    textures.ref('combat.png', [false, false], true);
    const loading = textures.load([key('combat.png')]);
    done.get('combat.png')?.(false, true);
    expect(await loading).toBeNull();
    expect(textures.loaded([key('combat.png')])).toBe(true);
    expect(log).toEqual({ late: ['combat.png'], fatal: [], arrived: 0 });
    expect(textures.failed).toBeNull();
    done.get('combat.png')?.(true);
    expect(log.arrived).toBe(1);
  });

  it('a key never named counts as loaded', () => {
    const { textures } = fixed();
    expect(textures.loaded([key('nothing.png')])).toBe(true);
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
