// createScene's failure paths without WebGL: the view and the kit are replaced through `createSceneWith`, images load
// through a stand-in <img> the test answers. What a rejected createScene does to the canvas (review M5), late pictures
// after it (m15, QA Q9), a pack-error before anyone listened (m14).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplayScene, SceneOptions } from '../src/index.ts';
import { PackError } from '../src/pack.ts';
import type { ActorContext } from '../src/render/actors.ts';
import { createSceneWith, type SceneDeps, type SceneViewPart } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

const BASE = 'http://localhost/replay-assets/b/';
const BOARD = `${BASE}scene/tex/board.webp`;
const LATER = `${BASE}scene/tex/later.webp`;

/** Stand-in <img> elements by URL; the test fires their load or error. */
class Images {
  readonly byUrl = new Map<string, { fire(kind: 'load' | 'error'): void }>();

  element(): unknown {
    const byUrl = this.byUrl;
    const listeners = new Map<string, (this: unknown, e: unknown) => void>();
    const img = {
      addEventListener: (kind: string, fn: (this: unknown, e: unknown) => void) => { listeners.set(kind, fn); },
      removeEventListener: (kind: string) => { listeners.delete(kind); },
      set src(url: string) {
        byUrl.set(url, { fire: (kind) => { listeners.get(kind)?.call(img, { type: kind }); } });
      },
    };
    return img;
  }

  fire(url: string, kind: 'load' | 'error'): void {
    const img = this.byUrl.get(url);
    if (!img) throw new Error(`no image asked for ${url}`);
    img.fire(kind);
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

const kit: SceneDeps['kit'] = () => Promise.resolve({ boards: { tavern: [], combat: [] }, templates: {} });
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
