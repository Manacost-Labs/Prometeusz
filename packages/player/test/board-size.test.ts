import { describe, expect, it } from 'vitest';
import { boardSize, PORTRAIT_SHARE } from '../src/player/board-size.ts';

describe('the canvas for a stage', () => {
  it('is the largest 16:9 board that fits, wherever the page is no phone held upright', () => {
    expect(boardSize(393, 409)).toEqual({ w: 393, h: 221, visible: 1 });
    expect(boardSize(1366, 635)).toEqual({ w: 1128, h: 634, visible: 1 });
  });

  it('upright, a phone gets a taller canvas of the same width: the table is 1.28 times larger', () => {
    // iPhone 15 in Safari and Pixel 8 in Chrome, above the player's panel.
    expect(boardSize(393, 409, true)).toEqual({ w: 393, h: 283, visible: PORTRAIT_SHARE });
    expect(boardSize(412, 589, true)).toEqual({ w: 412, h: 297, visible: PORTRAIT_SHARE });
  });

  it('takes only the height there is, and changes nothing where there is none left over', () => {
    expect(boardSize(393, 250, true).h).toBe(250);
    expect(boardSize(393, 221, true)).toEqual(boardSize(393, 221));
    expect(boardSize(600, 230, true)).toEqual(boardSize(600, 230));
  });
});
