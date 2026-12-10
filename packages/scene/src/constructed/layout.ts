// Where the things only a Constructed table has stand (P4r): the opponent's hand of card backs, the decks, the
// weapons, the secrets, the card being played, the mulligan's row and the counters. The rest is the Battlegrounds
// combat table's (`../layout.ts`: the rows, heroes, hero powers, our hand), which is the client's `BoardStandardGame`
// zones. Points are set in pixels of a 1920 x 1080 frame as the game shows them and put on the table by the camera
// (`unproject`); the Constructed client was not measured yet: every number here is "калибровать" until P2l's data and a
// recording of a Constructed game (handover-P4r).
import type { CnSide } from '@hearthpulse/hpr';
import { FRIENDLY_HERO, OPPOSING_HERO, type Vec3 } from '../layout.ts';
import { pxWidth, SECRET_ZONE, unproject } from '../screens/layout.ts';

/** A card render's width in world units at scale 1 (the flat card of `FlatActor`). */
const CARD_W = 2.0;

/** The scale of a flat card `px` pixels wide at `at`. */
export function cardScale(at: Vec3, px: number): number {
  return pxWidth(at, px) / CARD_W;
}

/** The opponent's hand: card backs in a fan along the top edge, their lower halves in the frame. калибровать */
const OPP_HAND = { x: 960, y: 22, height: 0.6, px: 104, step: 74, tilt: 6 } as const;

/** Card `i` of `n` of the opponent's hand: a fan opening downwards, the outer cards higher. */
export function oppHandPlace(i: number, n: number): { pos: Vec3; rot: number; scale: number } {
  const mid = (n - 1) / 2;
  const off = i - mid;
  const step = n > 7 ? (OPP_HAND.step * 6) / (n - 1) : OPP_HAND.step;
  const u = mid > 0 ? off / mid : 0;
  const pos = unproject(OPP_HAND.x - off * step, OPP_HAND.y - 10 * u * u, OPP_HAND.height + i * 0.01);
  return { pos, rot: 180 + off * OPP_HAND.tilt * (n > 5 ? 0.6 : 1), scale: cardScale(pos, OPP_HAND.px) };
}

/** The decks: a card back lying on its side at the table's right edge, ours lower. калибровать */
export const DECK: Readonly<Record<CnSide, Vec3>> = { L: unproject(1700, 600, 0.05), O: unproject(1700, 395, 0.05) };
export const DECK_SCALE = cardScale(DECK.L, 118);
/** The deck's count over it. */
export const DECK_COUNT: Readonly<Record<CnSide, Vec3>> = { L: unproject(1700, 600, 0.4), O: unproject(1700, 395, 0.4) };

/** A weapon: left of its hero, at the height of the portrait (the client's `ZoneWeapon`). калибровать */
export const WEAPON: Readonly<Record<CnSide, Vec3>> = { L: unproject(790, 828, 0.25), O: unproject(790, 205, 0.25) };
export const WEAPON_SCALE = 1.0;

/** Secrets and a quest in a row over the hero (the client's `ZoneSecret`, where the Deity's sigil stands in BG). */
export function secretPlace(side: CnSide, i: number, n: number): Vec3 {
  const [x, y, z] = SECRET_ZONE[side];
  return [x + (i - (n - 1) / 2) * 0.62, y, z];
}
export const SECRET_SCALE = 0.42;

/** The card being played, shown large left of the table's middle (the client shows the opponent's there). калибровать */
export const PLAYED: Vec3 = unproject(470, 470, 3.65);
export const PLAYED_SCALE = cardScale(PLAYED, 300);

/** The mulligan's cards in a row over the table (the client's `MulliganManager`), 3 or 4 of them. калибровать */
const MULLIGAN = { x: 960, y: 500, height: 3.65, px: 250, step: 300 } as const;
export function mulliganPlace(i: number, n: number): Vec3 {
  return unproject(MULLIGAN.x + (i - (n - 1) / 2) * MULLIGAN.step, MULLIGAN.y, MULLIGAN.height);
}
export const MULLIGAN_SCALE = cardScale(unproject(MULLIGAN.x, MULLIGAN.y, MULLIGAN.height), MULLIGAN.px);

/** The opponent's mana as "n/m" at the top right (ours is the table's own counter). калибровать */
export const OPP_MANA: Vec3 = unproject(1330, 48, 0.3);

/** Ours and the opponent's hero, for what goes towards them. */
export const HERO: Readonly<Record<CnSide, Vec3>> = { L: FRIENDLY_HERO.center, O: OPPOSING_HERO.center };
