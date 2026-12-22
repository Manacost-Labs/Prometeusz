// How sharp the board is drawn: texture filtering at the camera's angle, the pixel ratio of the canvas, and the
// low-quality tier for weak GPUs, software renderers (SwiftShader) and phones.

/** Viewer-selected rendering quality tier. */
export type RenderQuality = 'auto' | 'high' | 'low';

/** Anisotropic filtering wanted for board and card textures: the table is seen at a slant, where 4 blurs the far half. */
export const ANISOTROPY_WANTED = 8;

/** Below this many device pixels (at 1.5x) a canvas at a device pixel ratio under 1.5 is drawn at 1.5x: the inline page. */
export const SUPERSAMPLE_MAX_PIXELS = 2_100_000;

/** The most a small canvas is drawn at on a denser screen (a phone at 3x): past it the eye sees no more. */
export const FINE_MAX_RATIO = 3;

/** Pixel budget for low quality (~1075 x 605 on a 16:9 board): cuts fill rate 3-4x while keeping numbers legible. */
export const LOW_MAX_PIXELS = 650_000;
/** Minimum horizontal device pixels kept on narrow phone screens in low quality so card text and stats stay readable. */
export const LOW_MIN_WIDTH = 540;
/** Lower bound on pixel ratio in low quality on large screens (avoids blurry stat digits). */
export const LOW_MIN_RATIO = 0.65;
/** Upper bound on pixel ratio in low quality on narrow high-DPI phone screens. */
export const LOW_NARROW_MAX_RATIO = 1.4;
/**
 * What low quality draws on a phone's screen (`fineCanvas`) instead: up to 1.6x within this many pixels. The board of a
 * phone held upright (393 x 283) gets 628 x 452 for 540 x 388, for 8 % of SwiftShader's frame rate (42.3 to 39.0 FPS).
 */
export const LOW_FINE_MAX_RATIO = 1.6;
export const LOW_FINE_PIXELS = 285_000;

/** What `gl.RENDERER` says when the browser hides the GPU: Chromium and Safari, Firefox before 92. */
const MASKED_RENDERER = /^(WebKit WebGL|Mozilla)?$/;
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render driver|lavapipe|mesa offscreen/i;

let anisotropyNow = 4;
let gpuAnisotropyMax = 4;

/** The anisotropy textures get; the view sets it from what the GPU allows (`setAnisotropy`). */
export function anisotropy(): number {
  return anisotropyNow;
}

/** The GPU's most (`capabilities.getMaxAnisotropy()`), capped at `ANISOTROPY_WANTED`; `1` in low quality. */
export function setAnisotropy(gpuMax: number, low = false): void {
  gpuAnisotropyMax = Math.max(1, Math.min(ANISOTROPY_WANTED, Math.floor(gpuMax) || 1));
  anisotropyNow = low ? 1 : gpuAnisotropyMax;
}

/** Switch texture anisotropy when toggling low quality at runtime. */
export function applyAnisotropyQuality(low: boolean): number {
  anisotropyNow = low ? 1 : gpuAnisotropyMax;
  return anisotropyNow;
}

/** True when the WebGL renderer string belongs to a CPU software rasterizer (SwiftShader, llvmpipe, etc.). */
export function isSoftwareRenderer(rendererName: string): boolean {
  return SOFTWARE_RENDERER.test(rendererName);
}

/** Minimal WebGL context surface needed to read the renderer name. */
export interface RendererContext {
  readonly RENDERER: number;
  getExtension(name: string): unknown;
  getParameter(pname: number): unknown;
}

/**
 * The GPU's name: `gl.RENDERER`, or the unmasked one where the browser hides it. The extension is asked for only then:
 * Firefox names the GPU in `gl.RENDERER` and warns in the console about the extension.
 */
export function detectRenderer(gl: RendererContext): string {
  try {
    const base = gl.getParameter(gl.RENDERER);
    const name = typeof base === 'string' ? base : '';
    if (!MASKED_RENDERER.test(name)) return name;
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL?: number } | null;
    if (ext && typeof ext.UNMASKED_RENDERER_WEBGL === 'number') {
      const unmasked = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked) return unmasked;
    }
    return name;
  } catch {
    return '';
  }
}

/** Whether low-quality rendering is active for the chosen tier on this device. */
export function isLowQuality(quality: RenderQuality, software: boolean): boolean {
  return quality === 'low' || (quality === 'auto' && software);
}

/**
 * Pixel ratio for low quality: drops below 1x on large canvases within `LOW_MAX_PIXELS` (no 1.5x supersampling),
 * while preserving a readability floor (`LOW_MIN_WIDTH`) on small phone boards so card text and stat numbers stay crisp.
 */
export function lowRenderRatio(cssWidth: number, cssHeight: number, dpr: number): number {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const w = Math.max(1, cssWidth);
  const h = Math.max(1, cssHeight);
  const budget = Math.sqrt(LOW_MAX_PIXELS / (w * h));
  if (fineCanvas(w, h, safeDpr)) return Math.max(1, Math.min(LOW_FINE_MAX_RATIO, Math.sqrt(LOW_FINE_PIXELS / (w * h))));
  if (w < LOW_MIN_WIDTH && safeDpr > 1) {
    const floor = Math.min(safeDpr, LOW_NARROW_MAX_RATIO, LOW_MIN_WIDTH / w);
    return Math.min(budget, floor);
  }
  return Math.max(LOW_MIN_RATIO, Math.min(1, safeDpr, budget));
}

/**
 * Whether a canvas (or the screen it can fill) is a phone's: denser than 2x and so small that 2x leaves part of
 * `SUPERSAMPLE_MAX_PIXELS` free. It is drawn sharper than 2x (`renderRatio`) and with MSAA (`msaaFor` in `view.ts`).
 */
export function fineCanvas(cssWidth: number, cssHeight: number, dpr: number): boolean {
  return dpr > 2 && cssWidth * cssHeight * 4 < SUPERSAMPLE_MAX_PIXELS;
}

/** The screen's short side (CSS pixels) up to which the client's phone layout applies (`armorShift`). */
export const PHONE_SCREEN = 500;

/** Whether the page is on a phone, upright or on its side. */
export function phoneScreen(screen: { readonly width: number; readonly height: number } | null | undefined): boolean {
  const side = screen ? Math.min(screen.width, screen.height) : 0;
  return side > 0 && side <= PHONE_SCREEN;
}

/**
 * The canvas's pixel ratio: the device's, from 1 to 2, but 1.5 for a small canvas on a screen under 1.5 (the page in
 * the app or on the site, about 1200 x 675): card names and stats get 1.5x the pixels there, while a full window at 1x
 * stays at 1x and keeps its frame rate. A compact GPU draws at the device ratio up to the same pixel budget,
 * with no extra samples. A small canvas on a denser screen (`fineCanvas`: a phone at 3x) is drawn at the screen's own
 * ratio, up to `FINE_MAX_RATIO`, as far as the same budget goes. In low quality (`quality === 'low'`),
 * `lowRenderRatio` lowers pixel ratio and resolution while keeping card text legible.
 */
export function renderRatio(cssWidth: number, cssHeight: number, dpr: number, compact = false, quality: RenderQuality = 'auto'): number {
  if (quality === 'low') return lowRenderRatio(cssWidth, cssHeight, dpr);
  if (fineCanvas(cssWidth, cssHeight, dpr)) {
    return Math.min(dpr, FINE_MAX_RATIO, Math.sqrt(SUPERSAMPLE_MAX_PIXELS / Math.max(1, cssWidth * cssHeight)));
  }
  const r = Math.min(Math.max(dpr || 1, 1), 2);
  if (quality === 'high') return Math.max(1.5, r);
  if (compact) return Math.min(r, Math.sqrt(SUPERSAMPLE_MAX_PIXELS / Math.max(1, cssWidth * cssHeight)));
  if (r >= 1.5) return r;
  return cssWidth * cssHeight * 1.5 * 1.5 <= SUPERSAMPLE_MAX_PIXELS ? 1.5 : r;
}
