/**
 * The share of the 16:9 frame's width a phone held upright always shows. The table with the leaderboard or the decks
 * takes the frame's middle 0.12 to 0.87; the rest is the room around it (packages/scene/test/portrait.test.ts).
 */
export const PORTRAIT_SHARE = 0.78;

/** The canvas in CSS px, and the least share of the 16:9 frame's width it shows (`ReplayScene.resize`). */
export interface BoardSize { w: number; h: number; visible: number }

/**
 * The canvas for a stage of `width` x `height`: the largest 16:9 board that fits. `portrait` (a phone held upright)
 * uses the height left over: the canvas grows taller at the same width and the scene cuts the frame's empty sides.
 */
export function boardSize(width: number, height: number, portrait = false): BoardSize {
  const w = Math.floor(Math.min(width, (height * 16) / 9));
  const h = Math.floor((w * 9) / 16);
  if (!portrait || w < Math.floor(width)) return { w, h, visible: 1 };
  return { w, h: Math.floor(Math.min(height, (w * 9) / 16 / PORTRAIT_SHARE)), visible: PORTRAIT_SHARE };
}
