import { decodePng, encodePng, type Picture } from './png.ts';

/**
 * A pixel has changed when one of its channels moved by more than this (of 255). Two runs on one machine give the same
 * bytes (docs/goldens.md, "The threshold"), so the tolerance hides no noise of ours: it is the rounding of one blend, which a
 * change of the order of equal layers may give and no eye sees.
 */
export const TOLERANCE = 2;
/** So many changed pixels make a changed scene: one is enough, the clock and the seeds leave nothing to chance. */
export const CHANGED_PIXELS = 1;

export interface Difference {
  /** Pixels past the tolerance. */
  pixels: number;
  /** Their share of the picture, 0–1. */
  share: number;
  /** The largest step of a channel, 0–255. */
  most: number;
  /** Where they are: left, top, width, height. */
  box: [number, number, number, number];
  /** The new picture, dark and grey, with the changed pixels in red. */
  marked: Buffer;
}

/** Null when the pictures are the same within the tolerance. */
export function difference(was: Buffer, now: Buffer): Difference | null {
  if (was.equals(now)) return null;
  const a = decodePng(was), b = decodePng(now);
  if (a.width !== b.width || a.height !== b.height) {
    return { pixels: b.width * b.height, share: 1, most: 255, box: [0, 0, b.width, b.height], marked: now };
  }
  const marked: Picture = { width: b.width, height: b.height, data: new Uint8Array(b.data.length) };
  let pixels = 0, most = 0;
  let left = b.width, top = b.height, right = -1, bottom = -1;
  for (let i = 0; i < b.data.length; i += 4) {
    let step = 0;
    for (let c = 0; c < 4; c++) step = Math.max(step, Math.abs((a.data[i + c] as number) - (b.data[i + c] as number)));
    most = Math.max(most, step);
    if (step > TOLERANCE) {
      pixels++;
      const x = (i / 4) % b.width, y = Math.floor(i / 4 / b.width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      marked.data.set([255, 90 - Math.min(90, step), 40, 255], i);
    } else {
      const grey = ((b.data[i] as number) + (b.data[i + 1] as number) + (b.data[i + 2] as number)) / 9;
      marked.data.set([grey, grey, grey, 255], i);
    }
  }
  if (pixels < CHANGED_PIXELS) return null;
  return {
    pixels, share: pixels / (b.width * b.height), most,
    box: [left, top, right - left + 1, bottom - top + 1], marked: encodePng(marked),
  };
}
