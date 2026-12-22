// The hover preview keeps up with the table while a step plays (gaps.md B5, QA P4c Q2, review m4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardSpot, ReplayScene } from '../src/scene/index.ts';
import { HoverPreview } from '../src/ui/preview.ts';
import { FOLLOW_MS, PreviewFollow } from '../src/ui/preview-follow.ts';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('when the preview is checked', () => {
  it('when a step starts, every 100 ms while it animates, when it ends; not again for the same state', () => {
    const check = vi.fn();
    const follow = new PreviewFollow(check);
    follow.update(5, true);
    expect(check).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(FOLLOW_MS * 3);
    expect(check).toHaveBeenCalledTimes(4);
    follow.update(5, true);
    expect(check).toHaveBeenCalledTimes(4);
    follow.update(5, false);
    expect(check).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(FOLLOW_MS * 3);
    expect(check).toHaveBeenCalledTimes(5);
  });

  it('autoplay: the next step starting as the last one ends keeps one timer running through both', () => {
    const check = vi.fn();
    const follow = new PreviewFollow(check);
    follow.update(5, true);
    follow.update(5, false);
    follow.update(6, true);
    expect(check).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(FOLLOW_MS);
    expect(check).toHaveBeenCalledTimes(4);
  });

  it('a new scene stops the timer and checks the next state again', () => {
    const check = vi.fn();
    const follow = new PreviewFollow(check);
    follow.update(5, true);
    follow.reset();
    vi.advanceTimersByTime(FOLLOW_MS * 2);
    expect(check).toHaveBeenCalledTimes(1);
    follow.update(5, true);
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe('the preview of a card the table moves', () => {
  interface FakeImg { style: Record<string, string>; classList: { add(c: string): void }; classes: string[] }

  function setup(decode = (): Promise<void> => Promise.resolve()): {
    preview: HoverPreview; spot: { value: CardSpot | null }; img: FakeImg; move: () => void; leave: () => void; shown: () => number; made: () => number;
  } {
    const handlers = new Map<string, (e: unknown) => void>();
    const classes: string[] = [];
    let appended = 0;
    let made = 0;
    const img = {
      className: '', alt: '', decoding: '', src: '', naturalWidth: 512, naturalHeight: 776, style: {} as Record<string, string>,
      classes, classList: { add: (c: string) => { classes.push(c); } },
      setAttribute: () => undefined, remove: () => undefined, decode,
    };
    const box = (width: number, height: number): DOMRect => ({ left: 0, top: 0, width, height }) as DOMRect;
    const doc = { createElement: () => { made++; return img; }, defaultView: { addEventListener: () => undefined, removeEventListener: () => undefined } };
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) => { handlers.set(type, fn); },
      removeEventListener: () => undefined,
      getBoundingClientRect: () => box(1600, 900),
    };
    const layer = { append: () => { appended++; }, getBoundingClientRect: () => box(1600, 1000) };
    const spot: { value: CardSpot | null } = { value: { cardId: 'BG21_001', left: 300, top: 400, width: 120, height: 150, hero: false } };
    const scene = { cardAt: () => spot.value } as unknown as ReplayScene;
    // A list of sources or a URL base, whichever the preview takes: either gives a picture here.
    const sources = (() => ['https://cdn.invalid/BG21_001.webp']) as never;
    const preview = new HoverPreview(doc as unknown as Document, layer as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, scene, sources);
    const move = (): void => { handlers.get('pointermove')?.({ pointerType: 'mouse', clientX: 350, clientY: 450 }); };
    const leave = (): void => { handlers.get('pointerleave')?.({}); };
    return { preview, spot, img, move, leave, shown: () => appended, made: () => made };
  }
  const card = (cardId: string): CardSpot => ({ cardId, left: 300, top: 400, width: 120, height: 150, hero: false });

  it('a pointer that came before the step was on the table is looked at again once it is', async () => {
    const { preview, spot, move, shown } = setup();
    preview.setShown(false);
    spot.value = null;
    move();
    await vi.advanceTimersByTimeAsync(200);
    spot.value = card('BG21_001');
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown()).toBe(0);
    preview.setShown(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(shown()).toBe(1);
  });

  it('a pointer that rested through the step, or left meanwhile, gets no preview from it', async () => {
    const { preview, spot, move, leave, shown } = setup();
    spot.value = null;
    move();
    preview.setShown(false);
    spot.value = card('BG21_001');
    preview.setShown(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(shown()).toBe(0);
    preview.setShown(false);
    spot.value = null;
    move();
    leave();
    spot.value = card('BG21_001');
    preview.setShown(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(shown()).toBe(0);
  });

  it('a step shown at once takes the preview of a card it removed', async () => {
    const { preview, spot, img, move, shown } = setup();
    move();
    await vi.advanceTimersByTimeAsync(200);
    expect(shown()).toBe(1);
    preview.setShown(false);
    preview.refresh();
    expect(img.classes).toEqual([]);
    spot.value = null;
    preview.setShown(true);
    expect(img.classes).toEqual(['hp-preview--out']);
  });

  it('a picture that comes after its card has gone is not shown', async () => {
    let come = (): void => undefined;
    const { spot, move, shown } = setup(() => new Promise(resolve => { come = resolve; }));
    move();
    await vi.advanceTimersByTimeAsync(200);
    spot.value = null;
    come();
    await vi.advanceTimersByTimeAsync(10);
    expect(shown()).toBe(0);
  });

  it('a picture that was late is asked for again on the same card; one the site refused is not', async () => {
    let answer: Promise<void> = new Promise(() => undefined);
    const { move, shown, made } = setup(() => answer);
    move();
    await vi.advanceTimersByTimeAsync(1300);
    expect([made(), shown()]).toEqual([1, 0]);
    answer = Promise.resolve();
    move();
    await vi.advanceTimersByTimeAsync(200);
    expect([made(), shown()]).toEqual([2, 1]);

    const refused = setup(() => Promise.reject(new Error('404')));
    refused.move();
    await vi.advanceTimersByTimeAsync(1300);
    refused.move();
    await vi.advanceTimersByTimeAsync(1300);
    expect(refused.made()).toBe(1);
  });

  it('follows its card to where the step moved it', async () => {
    const { preview, spot, img, move } = setup();
    move();
    await vi.advanceTimersByTimeAsync(200);
    const top = img.style.top;
    expect(top).toBeDefined();
    spot.value = { cardId: 'BG21_001', left: 300, top: 250, width: 120, height: 150, hero: false };
    preview.refresh();
    expect(img.style.top).not.toBe(top);
    expect(img.classes).toEqual([]);
  });

  it('goes when another card or none is under the pointer', async () => {
    const { preview, spot, img, move } = setup();
    move();
    await vi.advanceTimersByTimeAsync(200);
    spot.value = null;
    preview.refresh();
    expect(img.classes).toEqual(['hp-preview--out']);
  });
});

describe('a hero under the pointer: its card is the scene\'s own (P4f)', () => {
  it('no picture is made; the scene draws the card while the hero is under the pointer, and takes it away after', async () => {
    const handlers = new Map<string, (e: unknown) => void>();
    const made: string[] = [];
    const doc = {
      createElement: () => { made.push('img'); return {}; },
      defaultView: { addEventListener: () => undefined, removeEventListener: () => undefined },
    };
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) => { handlers.set(type, fn); },
      removeEventListener: () => undefined,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900 }) as DOMRect,
    };
    const layer = { append: () => undefined, getBoundingClientRect: () => canvas.getBoundingClientRect() };
    const spot: { value: CardSpot | null } = { value: { cardId: 'BG27_HERO_801', left: 250, top: 400, width: 80, height: 80, hero: true } };
    const asked: ({ x: number; y: number } | null)[] = [];
    const scene = {
      cardAt: () => spot.value,
      previewHero: (at: { x: number; y: number } | null) => { asked.push(at); return at !== null; },
    } as unknown as ReplayScene;
    const preview = new HoverPreview(doc as unknown as Document, layer as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, scene, () => ['https://cdn.invalid/x.webp']);
    handlers.get('pointermove')?.({ pointerType: 'mouse', clientX: 290, clientY: 440 });
    await vi.advanceTimersByTimeAsync(200);
    expect(asked).toEqual([{ x: 290, y: 440 }]);
    expect(made).toEqual([]);
    // The table moves, the hero stays under the pointer: the card stays, bound again to the hero there (m5).
    preview.refresh();
    expect(asked).toEqual([{ x: 290, y: 440 }, { x: 290, y: 440 }]);
    spot.value = null;
    preview.refresh();
    expect(asked.at(-1)).toBeNull();
    preview.dispose();
  });
});

describe('the hero card follows the pointer (review P4f m5)', () => {
  function setup(sources: (id: string) => string[]): {
    move: (x: number, spot: CardSpot | null) => void; asked: ({ x: number; y: number } | null)[]; preview: HoverPreview;
  } {
    const handlers = new Map<string, (e: unknown) => void>();
    const doc = { createElement: () => ({}), defaultView: { addEventListener: () => undefined, removeEventListener: () => undefined } };
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) => { handlers.set(type, fn); },
      removeEventListener: () => undefined,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900 }) as DOMRect,
    };
    const layer = { append: () => undefined, getBoundingClientRect: () => canvas.getBoundingClientRect() };
    const current: { spot: CardSpot | null } = { spot: null };
    const asked: ({ x: number; y: number } | null)[] = [];
    const scene = {
      cardAt: () => current.spot,
      previewHero: (at: { x: number; y: number } | null) => { asked.push(at); return at !== null; },
    } as unknown as ReplayScene;
    const preview = new HoverPreview(doc as unknown as Document, layer as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, scene, sources);
    const move = (x: number, spot: CardSpot | null): void => {
      current.spot = spot;
      handlers.get('pointermove')?.({ pointerType: 'mouse', clientX: x, clientY: 400 });
    };
    return { move, asked, preview };
  }
  const hero = (id: string): CardSpot => ({ cardId: id, left: 0, top: 0, width: 80, height: 80, hero: true });

  it('from a tile to the hero on the table with the same card: asked again at the new point', async () => {
    const { move, asked, preview } = setup(() => []);
    move(300, hero('BG27_HERO_801'));
    await vi.advanceTimersByTimeAsync(200);
    move(900, hero('BG27_HERO_801'));
    expect(asked).toEqual([{ x: 300, y: 400 }, { x: 900, y: 400 }]);
    preview.dispose();
  });

  it('the point is the pointer as the delay ends, not as it began', async () => {
    const { move, asked, preview } = setup(() => []);
    move(300, hero('BG27_HERO_801'));
    move(320, hero('BG27_HERO_801'));
    await vi.advanceTimersByTimeAsync(200);
    expect(asked).toEqual([{ x: 320, y: 400 }]);
    preview.dispose();
  });

  it('from a hero to a card with no picture: the hero card goes', async () => {
    const { move, asked, preview } = setup(() => []);
    move(300, hero('BG27_HERO_801'));
    await vi.advanceTimersByTimeAsync(200);
    move(500, { cardId: 'BG21_001', left: 450, top: 350, width: 100, height: 100, hero: false });
    await vi.advanceTimersByTimeAsync(1200);
    expect(asked.at(-1)).toBeNull();
    preview.dispose();
  });
});
