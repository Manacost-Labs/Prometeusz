import { outline } from '../hit.ts';
import type { Obj } from '../model.ts';
import { unproject, VIDEO_H, VIDEO_W } from '../screens/layout.ts';
import { cardScale, STD_CARD_W } from './layout.ts';
import { handTemplate } from './recipes.ts';
import { cardLook } from './standard.ts';
import type { StdCardInfo } from './snapshot.ts';

// The card under the cursor where its language has no render to show (`renderUrls` empty: the public renders are
// Russian): the scene draws the card itself with the pack's words, as it does in the hand, instead of the player's <img>.

/** Its key among the scene's actors; `cn:`, so it is never taken for a card of the hand. */
export const PREVIEW_KEY = 'cn:preview';

/**
 * The card's width in px of the 1920-wide frame, its gap from the object and its margins there, at the height of the
 * Discover's cards: the player's own preview is 20 % of the board (design.md §П5). калибровка
 */
const SIZE = { px: 300, ratio: 1.5, gap: 24, margin: 24, height: 3.1 } as const;

const KINDS: ReadonlySet<Obj['kind']> = new Set(['minion', 'weapon', 'location', 'hero', 'history']);

/** An object in play, or a tile of the history column, whose card the scene can draw: the hand's are raised, a Discover's are already whole cards. */
export function drawnPreview(o: Pick<Obj, 'kind' | 'cardId'>, info: StdCardInfo | undefined): boolean {
  return KINDS.has(o.kind) && o.cardId !== '' && typeof info?.cost === 'number' && !!info.cardClass
    && handTemplate(info.type ?? '', false) !== null;
}

/** The card of `o` beside it: on its right, on its left at the frame's right edge, kept inside the frame. */
export function cardPreview(o: Obj, info: StdCardInfo | undefined, into?: Obj): Obj {
  const [l, t, r, b] = outline(o, VIDEO_W, VIDEO_H);
  const half = SIZE.px / 2;
  const tall = half * SIZE.ratio;
  const right = r + SIZE.gap + half;
  const px = right + half > VIDEO_W - SIZE.margin ? l - SIZE.gap - half : right;
  const py = Math.min(Math.max((t + b) / 2, SIZE.margin + tall), VIDEO_H - SIZE.margin - tall);
  const at = unproject(px, py, SIZE.height);
  return Object.assign(into ?? { ...o }, o, {
    key: PREVIEW_KEY, kind: 'choice', x: at[0], y: at[1], z: at[2], scale: cardScale(at, SIZE.px) * 2 / STD_CARD_W,
    look: cardLook({ cardId: o.cardId, type: info?.type ?? '', cost: info?.cost ?? 0 }, info), used: false,
    rot: 0, tilt: 0, roll: 0, alpha: 1, lift: 0, pop: 0, flash: 0, dissolve: 0, summon: 0, hurt: 0, outline: 0, sheath: 0,
    splat: 0, splatValue: 0,
  } satisfies Partial<Obj>);
}
