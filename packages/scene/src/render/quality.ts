// How sharp the board is drawn: texture filtering at the camera's angle, and the pixel ratio of the canvas.

/** Anisotropic filtering wanted for board and card textures: the table is seen at a slant, where 4 blurs the far half. */
export const ANISOTROPY_WANTED = 8;

/** Below this many device pixels (at 1.5x) a canvas at a device pixel ratio under 1.5 is drawn at 1.5x: the inline page. */
export const SUPERSAMPLE_MAX_PIXELS = 2_100_000;

let anisotropyNow = 4;

/** The anisotropy textures get; the view sets it from what the GPU allows (`setAnisotropy`). */
export function anisotropy(): number {
  return anisotropyNow;
}

/** The GPU's most (`capabilities.getMaxAnisotropy()`), capped at `ANISOTROPY_WANTED`; at least 1. */
export function setAnisotropy(gpuMax: number): void {
  anisotropyNow = Math.max(1, Math.min(ANISOTROPY_WANTED, Math.floor(gpuMax) || 1));
}

/**
 * The canvas's pixel ratio: the device's, from 1 to 2, but 1.5 for a small canvas on a screen under 1.5 (the page in
 * the app or on the site, about 1200 x 675): card names and stats get 1.5x the pixels there, while a full window at 1x
 * stays at 1x and keeps its frame rate. A compact GPU draws at the device ratio up to the same pixel budget,
 * with no extra samples. Small high-DPI screens keep their sharp text.
 */
export function renderRatio(cssWidth: number, cssHeight: number, dpr: number, compact = false): number {
  const r = Math.min(Math.max(dpr || 1, 1), 2);
  if (compact) return Math.min(r, Math.sqrt(SUPERSAMPLE_MAX_PIXELS / Math.max(1, cssWidth * cssHeight)));
  if (r >= 1.5) return r;
  return cssWidth * cssHeight * 1.5 * 1.5 <= SUPERSAMPLE_MAX_PIXELS ? 1.5 : r;
}
