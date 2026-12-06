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

  function setup(): { preview: HoverPreview; spot: { value: CardSpot | null }; img: FakeImg; move: () => void } {
    const handlers = new Map<string, (e: unknown) => void>();
    const classes: string[] = [];
    const img = {
      className: '', alt: '', decoding: '', src: '', naturalWidth: 512, naturalHeight: 776, style: {} as Record<string, string>,
      classes, classList: { add: (c: string) => { classes.push(c); } },
      setAttribute: () => undefined, remove: () => undefined, decode: () => Promise.resolve(),
    };
    const box = (width: number, height: number): DOMRect => ({ left: 0, top: 0, width, height }) as DOMRect;
    const doc = { createElement: () => img, defaultView: { addEventListener: () => undefined, removeEventListener: () => undefined } };
    const canvas = {
      addEventListener: (type: string, fn: (e: unknown) => void) => { handlers.set(type, fn); },
      removeEventListener: () => undefined,
      getBoundingClientRect: () => box(1600, 900),
    };
    const layer = { append: () => undefined, getBoundingClientRect: () => box(1600, 1000) };
    const spot: { value: CardSpot | null } = { value: { cardId: 'BG21_001', left: 300, top: 400, width: 120, height: 150 } };
    const scene = { cardAt: () => spot.value } as unknown as ReplayScene;
    // A list of sources or a URL base, whichever the preview takes: either gives a picture here.
    const sources = (() => ['https://cdn.invalid/BG21_001.webp']) as never;
    const preview = new HoverPreview(doc as unknown as Document, layer as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, scene, sources);
    const move = (): void => { handlers.get('pointermove')?.({ pointerType: 'mouse', clientX: 350, clientY: 450 }); };
    return { preview, spot, img, move };
  }

  it('follows its card to where the step moved it', async () => {
    const { preview, spot, img, move } = setup();
    move();
    await vi.advanceTimersByTimeAsync(200);
    const top = img.style.top;
    expect(top).toBeDefined();
    spot.value = { cardId: 'BG21_001', left: 300, top: 250, width: 120, height: 150 };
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
