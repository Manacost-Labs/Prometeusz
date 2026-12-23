// How wide and what colour the outline of a number is, by its `UberText` (docs/scene.md "Numbers"). Only an atlas with the
// outline apart (`fonts.numbers.outline`) can draw it; the older one has 5 px of black in its picture.
import type { SecInstance, SecScene } from './section.ts';

export interface NumLook {
  /** Pixels at the atlas's em (64). */
  readonly px: number;
  readonly color: readonly [number, number, number];
}

/** The atlas's em in pixels: what `px` counts in. */
const ATLAS_EM = 64;

/**
 * The outline is drawn in texels of the font's own raster, which is `m_FontSize` texels an em, so in the em it is
 * `m_OutlineSize` / `m_FontSize` times this. Measured on the recording (docs/assets.md "Text pictures"): 2.0 at 35 is
 * 0.064 em ("Choose a Hero"); the same number gives the health's 2.5 at 65 0.0431 em (measured 0.044) and the armor's 3.2
 * at 65 0.0551 em (0.0543).
 */
const TEXELS = 0.032 * 35;

export const outlinePx = (size: number, font: number): number => (font > 0 ? (size * TEXELS * ATLAS_EM) / font : 0);

/** `minion`, `hero`, `std.weapon` and the rest of the gems on the table: 2.5 at 65, black. */
export const STAT_LOOK: NumLook = { px: outlinePx(2.5, 65), color: [0, 0, 0] };

/** The look of an `UberText`'s fields; the gems' for what they do not say. */
export function lookOf(f: Readonly<Record<string, unknown>> | undefined): NumLook {
  const [size, font, c] = [f?.m_OutlineSize, f?.m_FontSize, f?.m_OutlineColor as Partial<Record<'r' | 'g' | 'b', number>> | undefined];
  if (typeof size !== 'number' || typeof font !== 'number') return STAT_LOOK;
  return { px: f?.m_Outline === 0 ? 0 : outlinePx(size, font), color: [c?.r ?? 0, c?.g ?? 0, c?.b ?? 0] };
}

/** The look of the `UberText` whose path ends with `end` in an actor, a spell or the standard board (`standard`); the gems' without it. */
export function numLook(section: SecScene | null | undefined, prefab: string, end: string): NumLook {
  const inst: SecInstance | undefined = section?.actors[prefab] ?? section?.spells[prefab] ?? (prefab === 'standard' ? section?.boards.standard : undefined);
  return lookOf(inst?.behaviours?.find((b) => b.class === 'UberText' && b.fields && b.path.endsWith(end))?.fields);
}
