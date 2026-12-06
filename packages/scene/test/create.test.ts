// createScene's failure paths without WebGL: the view and the kit are replaced through `createSceneWith`, images load
// through a stand-in <img> the test answers. What a rejected createScene does to the canvas (review M5), late pictures
// after it (m15, QA Q9), a pack-error before anyone listened (m14).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplayScene, SceneOptions } from '../src/index.ts';
import type { SceneState } from '../src/model.ts';
import { CARD_IMAGE_BASE, PackError } from '../src/pack.ts';
import type { ActorContext } from '../src/render/actors.ts';
import { boardTurnAt, crossfadeAlpha } from '../src/choreo.ts';
import { createSceneWith, neededTemplates, StepScenes, type SceneDeps, type SceneViewPart } from '../src/scene.ts';
import { VIDEO } from '../src/timings.ts';
import { fixtureReplay } from './fixtures.ts';

const BASE = 'http://localhost/replay-assets/b/';
const BOARD = `${BASE}scene/tex/board.webp`;
const LATER = `${BASE}scene/tex/later.webp`;

/** Stand-in <img> elements by URL; the test fires their load or error. */
class Images {
  readonly byUrl = new Map<string, { fire(kind: 'load' | 'error', size?: { width: number; height: number }): void }>();

  element(): unknown {
    const byUrl = this.byUrl;
    const listeners = new Map<string, (this: unknown, e: unknown) => void>();
    const img = {
      width: 1, height: 1,
      addEventListener: (kind: string, fn: (this: unknown, e: unknown) => void) => { listeners.set(kind, fn); },
      removeEventListener: (kind: string) => { listeners.delete(kind); },
      set src(url: string) {
        byUrl.set(url, { fire: (kind, size) => {
          if (size) Object.assign(img, size);
          listeners.get(kind)?.call(img, { type: kind });
        } });
      },
    };
    return img;
  }

  fire(url: string, kind: 'load' | 'error', size?: { width: number; height: number }): void {
    const img = this.byUrl.get(url);
    if (!img) throw new Error(`no image asked for ${url}`);
    img.fire(kind, size);
  }
}

/** A view that records what the scene does to it; it asks for the table textures as the real boards do. */
function fakeView(log: { disposed: boolean[]; uploads: number }, extra: string[] = []): SceneDeps['view'] {
  return (_canvas: HTMLCanvasElement, ctx: ActorContext): SceneViewPart => {
    for (const url of [BOARD, ...extra]) ctx.tex({ url, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
    return {
      renderer: { initTexture: () => { log.uploads++; }, info: { programs: [] } },
      warmUp: () => undefined,
      resize: () => undefined,
      draw: () => undefined,
      frameBox: () => ({ x: 0, y: 0, w: 1600, h: 900, ratio: 1 }),
      screenOf: () => [0, 0],
      dispose: (lose = true) => { log.disposed.push(lose); },
    } as unknown as SceneViewPart;
  };
}

const kit: SceneDeps['kit'] = () => Promise.resolve({ boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve() });
const canvas = { addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as HTMLCanvasElement;
const options = (): SceneOptions => ({
  pack: { baseUrl: BASE, manifest: {} }, replay: fixtureReplay('battlegrounds-steps'), lang: 'ru',
  reducedMotion: true, marks: false, cards: null,
});

let images: Images;

beforeEach(() => {
  images = new Images();
  const element = (name: string): unknown => (name === 'img'
    ? images.element()
    : { getContext: (kind: string) => (kind.startsWith('webgl') ? { getExtension: () => null } : null), width: 0, height: 0 });
  vi.stubGlobal('document', { createElement: element, createElementNS: (_ns: string, name: string) => element(name) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets the scene ask for its images, then answers `table` for the board texture. */
async function start(deps: SceneDeps, table: 'load' | 'error'): Promise<ReplayScene> {
  const scene = createSceneWith(canvas, options(), deps);
  const outcome = scene.then(() => 'resolved', (e: unknown) => e);
  await vi.advanceTimersByTimeAsync(0);
  images.fire(BOARD, table);
  await vi.advanceTimersByTimeAsync(2500);
  const result = await outcome;
  if (result !== 'resolved') throw result;
  return scene;
}

describe('a rejected createScene keeps the canvas; dispose() loses it (review M5)', () => {
  it('a table texture fails: PackError, the view freed without losing the context; the same canvas then works', async () => {
    const first = { disposed: [] as boolean[], uploads: 0 };
    await expect(start({ kit, view: fakeView(first) }, 'error')).rejects.toBeInstanceOf(PackError);
    expect(first.disposed).toEqual([false]);

    const second = { disposed: [] as boolean[], uploads: 0 };
    const scene = await start({ kit, view: fakeView(second) }, 'load');
    expect(second.disposed).toEqual([]);
    scene.dispose();
    expect(second.disposed).toEqual([true]);
  });

  it('the warm-up fails after the renderer was made: the same error, the view freed without losing the context', async () => {
    const log = { disposed: [] as boolean[], uploads: 0 };
    const make = fakeView(log);
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), warmUp: () => { throw new Error('shader'); } });
    await expect(createSceneWith(canvas, options(), { kit, view })).rejects.toThrow('shader');
    expect(log.disposed).toEqual([false]);
  });

  it('a card picture of the rejected scene that comes late never reaches the renderer (review m15, QA Q9)', async () => {
    const first = { disposed: [] as boolean[], uploads: 0 };
    await expect(start({ kit, view: fakeView(first) }, 'error')).rejects.toBeInstanceOf(PackError);
    const cards = [...images.byUrl.keys()].filter((u) => u !== BOARD);
    expect(cards.length).toBeGreaterThan(0);
    const before = first.uploads;
    for (const url of cards) images.fire(url, 'load');
    await vi.advanceTimersByTimeAsync(0);
    expect(first.uploads).toBe(before);
  });
});

describe('a required texture that fails before anyone listens (review m14)', () => {
  it('reaches the first pack-error subscriber, once', async () => {
    const log = { disposed: [] as boolean[], uploads: 0 };
    const scene = await start({ kit, view: fakeView(log, [LATER]) }, 'load');
    images.fire(LATER, 'error');
    const first = vi.fn();
    const second = vi.fn();
    scene.on('pack-error', first);
    scene.on('pack-error', second);
    await vi.advanceTimersByTimeAsync(0);
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(LATER);
    expect(second).not.toHaveBeenCalled();
    scene.dispose();
  });
});

describe('the frame loop of createScene (QA P4c risk 2: the held frame is wired)', () => {
  it('the frame a step ends on draws nothing; the next draws the snapshot, and a step after a pause starts from it', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const log = { disposed: [] as boolean[], uploads: 0 };
    const drawn: SceneState[] = [];
    const make = fakeView(log);
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (s: SceneState) => { drawn.push(s); } });
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    const debug = (scene as unknown as { debug: { state(): SceneState } }).debug;
    const steps = new StepScenes(o.replay);
    // A step of a combat whose step before breaks a shield or hits: what a carry would change.
    const i = o.replay.steps.findIndex((s, k) => k > 0 && s.frame.kind === 'Attack' && o.replay.steps[k - 1]?.frame.kind === 'Attack');
    expect(i).toBeGreaterThan(0);
    const tick = (at: number): void => { now = at; frames.at(-1)?.(at); };
    void scene.show(i - 1, { animate: true, speed: 1 });
    tick(1);
    const before = drawn.length;
    tick(steps.duration(i - 1) + 2);
    // The step just ended: its snapshot waits a frame (playback.holdFrame), nothing is drawn.
    expect(drawn.length).toBe(before);
    tick(steps.duration(i - 1) + 20);
    expect(drawn.length).toBe(before + 1);
    const still = (s: SceneState): unknown => Object.values(s.objects).map((ob) => [ob.key, ob.splat, ob.shield]);
    expect(still(debug.state())).toEqual(still(steps.snapshot(i - 1)));
    // After that frame the next step starts from the table on screen, without the carry.
    void scene.show(i, { animate: true, speed: 1 });
    tick(steps.duration(i - 1) + 21);
    expect(still(debug.state())).toEqual(still(steps.snapshot(i - 1)));
    scene.dispose();
  });
});

describe('a square picture from the CDN is bare art, not a card (QA P2c R2)', () => {
  it('through createSceneWith: missing-art for that card, the picture never goes to the GPU', async () => {
    const log = { disposed: [] as boolean[], uploads: 0 };
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let ctx: ActorContext | null = null;
    const make = fakeView(log);
    const scene = await start({ kit, view: (c, x) => { ctx = x; return make(c, x); } }, 'load');
    const missing: string[] = [];
    scene.on('missing-art', (id) => { missing.push(id); });
    const cdn = [...images.byUrl.keys()].filter((u) => u.startsWith(CARD_IMAGE_BASE));
    expect(cdn.length).toBeGreaterThan(0);
    const url = cdn[0] as string;
    // The frames take the pictures that came before.
    for (let k = 0; k < 40; k++) frames.at(-1)?.(k * 16);
    const before = log.uploads;
    images.fire(url, 'load', { width: 360, height: 360 });
    await vi.advanceTimersByTimeAsync(0);
    // The actor asks for the card render: the stand-in, and the event once.
    const id = url.slice(CARD_IMAGE_BASE.length).split('/')[0] as string;
    (ctx as ActorContext | null)?.render(id);
    await vi.advanceTimersByTimeAsync(0);
    frames.at(-1)?.(500);
    expect(missing).toEqual([id]);
    expect(log.uploads).toBe(before);
    // A card picture (taller than wide) from the same CDN does go to the GPU.
    const other = cdn[1];
    if (other) {
      images.fire(other, 'load', { width: 404, height: 558 });
      // Pictures go to the GPU one a frame (QA K3b): with the next frame.
      await vi.advanceTimersByTimeAsync(0);
      expect(log.uploads).toBe(before);
      frames.at(-1)?.(1000);
      expect(log.uploads).toBe(before + 1);
    }
    scene.dispose();
  });
});

describe('the board turn cross-fades only while a step plays (review P4d m1, m3)', () => {
  it('a playing turn gives the view the old table\'s opacity by the step\'s time; a jump and reduced motion give 0; the kit gets neededTemplates', async () => {
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frames.push(cb); return frames.length; });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const fades: number[] = [];
    const make = fakeView({ disposed: [], uploads: 0 });
    const view: SceneDeps['view'] = (c, ctx) => ({ ...make(c, ctx), draw: (...a: unknown[]) => { fades.push(a[4] as number); } });
    let wanted: unknown = null;
    const spyKit: SceneDeps['kit'] = (...a) => { wanted = a[3]; return kit(...a); };
    const o = { ...options(), reducedMotion: false };
    const created = createSceneWith(canvas, o, { kit: spyKit, view });
    await vi.advanceTimersByTimeAsync(0);
    images.fire(BOARD, 'load');
    await vi.advanceTimersByTimeAsync(2500);
    const scene = await created;
    expect([...(wanted as Set<string>)].sort()).toEqual([...neededTemplates(o.replay)].sort());
    const steps = new StepScenes(o.replay);
    const i = o.replay.steps.findIndex((s) => s.frame.kind === 'CombatStart');
    const turn = boardTurnAt(steps.timeline(i)) as number;
    const tick = (at: number): number => { now = at; frames.at(-1)?.(at); return fades.at(-1) ?? NaN; };
    void scene.show(i, { animate: true, speed: 1 });
    tick(1);
    expect(tick(turn + 1 + 20)).toBeCloseTo(crossfadeAlpha(20), 1);
    expect(tick(turn + 1 + VIDEO.boardFade + 5)).toBe(0);
    void scene.show(i, { animate: false, speed: 1 });
    expect(tick(5000)).toBe(0);
    scene.setReducedMotion(true);
    void scene.show(i, { animate: true, speed: 1 });
    tick(5001);
    expect(tick(5001 + turn + 20)).toBe(0);
    scene.dispose();
  });
});
