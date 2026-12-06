// The hover preview takes only what the scene answers by the contract, and stands where design.md §П5 puts it.
import { describe, expect, it } from 'vitest';
import { previewBox, validSpot } from '../src/ui/preview.ts';

describe('what the scene answered', () => {
  it('a card id and a finite outline', () => {
    const spot = { cardId: 'BG21_001', left: 10, top: 20, width: 100, height: 140 };

    expect(validSpot(spot)).toEqual(spot);
  });

  it.each([
    ['nothing', null],
    ['a bare id (another contract)', 'BG21_001'],
    ['no id', { left: 1, top: 1, width: 1, height: 1 }],
    ['an id that is not one', { cardId: '../x', left: 1, top: 1, width: 1, height: 1 }],
    ['an id of another type', { cardId: 42, left: 1, top: 1, width: 1, height: 1 }],
    ['no outline', { cardId: 'BG21_001' }],
    ['an outline that is not a number', { cardId: 'BG21_001', left: Number.NaN, top: 1, width: 1, height: 1 }],
  ])('%s → no preview', (_, answer) => {
    expect(validSpot(answer)).toBeNull();
  });
});

describe('where the preview stands', () => {
  const layer = { left: 0, top: 0, width: 1600, height: 1000 };
  const canvas = { left: 100, top: 50, width: 1400 };

  it('right of the object with a gap of 12, centred on its height, 20 % of the board wide', () => {
    const box = previewBox({ cardId: 'A', left: 300, top: 400, width: 120, height: 150 }, canvas, layer);

    expect(box.width).toBe(280);
    expect(box.left).toBe(100 + 300 + 120 + 12);
    expect(box.top).toBeCloseTo(50 + 400 + 75 - (280 * 558) / 404 / 2);
  });

  it('left of the object near the right edge; never out of the layer', () => {
    const right = previewBox({ cardId: 'A', left: 1250, top: 0, width: 120, height: 150 }, canvas, layer);
    const top = previewBox({ cardId: 'A', left: 300, top: -500, width: 120, height: 150 }, canvas, layer);

    expect(right.left).toBe(100 + 1250 - 12 - right.width);
    expect(top.top).toBe(8);
  });

  it('180 to 300 px wide', () => {
    const spot = { cardId: 'A', left: 0, top: 0, width: 10, height: 10 };

    expect(previewBox(spot, { ...canvas, width: 500 }, layer).width).toBe(180);
    expect(previewBox(spot, { ...canvas, width: 3000 }, layer).width).toBe(300);
  });
});
