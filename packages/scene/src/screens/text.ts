// Words on the screens (the hero names on their ribbons, "Choose a Hero", Reroll, Confirm, the armor's number,
// "1st Place!!!"): pictures of whole strings the pipeline draws with the client's font for every language (P2f,
// docs/assets.md "Text pictures"), never a font file. A screen asks for a picture by key; a pack without it, or without
// the key, gives none and the screen keeps the place empty.
import { inPack, type Lang } from '../pack.ts';

/** Keys of the pack's `text.strings` the screens draw. */
export const TEXT = {
  chooseHero: 'heroChoice.title',
  /** The lobby's minion types under the hero choice's title (`minionTypesKey`). */
  minionTypes: (types: readonly string[]): string => minionTypesKey(types),
  reroll: 'heroChoice.reroll',
  confirm: 'heroChoice.confirm',
  /** "1st Place!!!" ... "8th Place" by our final place. */
  place: (n: number): string => `place.${n}`,
  /** A hero card's name as the client writes it on the hero's ribbon. */
  name: (cardId: string): string => `heroName.${cardId}`,
  /** The armor's number on its shield (0-99). */
  armor: (n: number): string => `armor.${n}`,
  /** A hero's health on its gem (0-99). */
  health: (n: number): string => `health.${n}`,
  /** The Recruit sign's name, the end turn plate's word in a combat, a Discover's headline and Hide. */
  recruit: 'phase.recruit',
  endTurnCombat: 'endTurn.combat',
  chooseOne: 'choice.title',
  hide: 'choice.hide',
} as const;

/**
 * The picture of the lobby's minion types in the hero choice banner's `CaptionText` (0:02: "Aberrations, Demons, /
 * Elementals, Quilboar, / Undead"): `heroChoice.minionTypes.` and the file's keys upper-cased, once each, in ordinal
 * order, joined by commas, whatever the file's order (the pipeline writes the pictures so; review P4i m4). '' without
 * keys or with a key that is not a word of capitals.
 */
export function minionTypesKey(types: readonly string[] | null | undefined): string {
  const keys = [...new Set((types ?? []).map((t) => t.toUpperCase()))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return keys.length > 0 && keys.every((k) => /^[A-Z_]+$/.test(k)) ? `heroChoice.minionTypes.${keys.join(',')}` : '';
}

/**
 * The key of the name on a hero's ribbon: its hero's, not its skin's (recording 0:02: "N'Zoth" over `…HERO_93_SKIN_D`),
 * the skin's `parent` (`heroOf`), else the id without `_SKIN_…`; the skin's own name when the pack has no picture of it.
 */
export function heroNameKey(cardId: string, heroOf: ((id: string) => string) | undefined, has: (key: string) => boolean): string {
  if (!cardId) return '';
  const base = TEXT.name(heroOf?.(cardId) || cardId.replace(/_SKIN_[A-Z0-9]+$/, ''));
  return has(base) ? base : TEXT.name(cardId);
}

/**
 * A picture of a string: its file, its size in the local units of the `UberText` node it is drawn at, and its style's
 * `box` (the texture a `renderOn` style is rendered into spans it, the picture centred).
 */
export interface TextPicture {
  url: string;
  size: readonly [number, number];
  box: readonly [number, number] | null;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The picture of `key` in `lang` from the manifest's `text.strings`; null when the pack has no `text` section, no such
 * string or no picture of it in the language, or its file would leave the pack.
 */
export function textPicture(manifest: unknown, base: string, lang: Lang, key: string): TextPicture | null {
  if (!isObject(manifest) || !isObject(manifest.text) || !isObject(manifest.text.strings)) return null;
  const entry = manifest.text.strings[key];
  const own = isObject(entry) ? entry[lang] : undefined;
  if (!isObject(own) || typeof own.file !== 'string' || !Array.isArray(own.size)) return null;
  const [w, h] = own.size as unknown[];
  if (typeof w !== 'number' || typeof h !== 'number' || !(w > 0) || !(h > 0)) return null;
  const style = isObject(entry) && typeof entry.style === 'string' && isObject(manifest.text.styles) ? manifest.text.styles[entry.style] : null;
  const [bw, bh] = isObject(style) && Array.isArray(style.box) ? (style.box as unknown[]) : [];
  const box = typeof bw === 'number' && typeof bh === 'number' && bw > 0 && bh > 0 ? [bw, bh] as const : null;
  try {
    return { url: inPack(own.file, base), size: [w, h], box };
  } catch {
    return null;
  }
}
