// Where the things only a Constructed table has stand (P4r): the opponent's hand of card backs, the decks, the
// weapons, the secrets, the card being played, the mulligan's row and the counters. The rest is the Battlegrounds
// combat table's (`../layout.ts`: the rows, heroes, hero powers, our hand), which is the client's `BoardStandardGame`
// zones. Points are set in pixels of a 1920 x 1080 frame as the game shows them and put on the table by the camera
// (`unproject`); the Constructed client was not measured yet: every number here is "калибровать" until P2l's data and a
// recording of a Constructed game (handover-P4r).
import type { CnSide } from '@hearthpulse/hpr';
import { CAMERA, FRIENDLY_HERO, OPPOSING_HERO, type Vec3 } from '../layout.ts';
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

/**
 * P2l's table (P4t): where the standard game's things stand by the client's data — the zones and bones of
 * `BoardStandardGame` in the pack's `scene/layout.json` (37.2.0.258741, PC overrides applied there) and the hand rules of
 * its `code` (`hand.scale` 0.62, `hand.opponentScale` 0.682). What the client's code places (the opponent's fan, the
 * secrets round the portrait, the crystals' step, the mulligan's row) is marked калибровка.
 */
export const STD = {
  /** `Zone_Friendly_Weapon`, `Zone_Opposing_Weapon` (scale 1). */
  weapon: { L: [-9.965751, 0.120605, -8.11207], O: [-9.79, 0.070786, -1.39] } as Readonly<Record<CnSide, Vec3>>,
  /** `Zone_Friendly_Deck`, `Zone_Opposing_Deck`: the deck's thickness parts are placed relative to these points. */
  deck: { L: [-0.391496, -0.553904, -6.036421], O: [-0.391496, -0.553904, -2.700118] } as Readonly<Record<CnSide, Vec3>>,
  /** The deck's count over its top (the client shows it only as a tooltip: ours by the task). калибровка */
  deckCount: { L: [-0.6, 0.6, -6.05], O: [-0.6, 0.6, -2.72] } as Readonly<Record<CnSide, Vec3>>,
  /** `Zone_Opposing_Hand` (x scale 0.713) and the card backs' scale (`code.hand.opponentScale`). */
  oppHand: { center: [-7.753502, 0.604956, 1.261893] as Vec3, width: 12 * 0.712826, scale: 0.682 },
  /** Our hand's cards (`code.hand.scale`) on the Battlegrounds fan of the recording (`handPlace`, the same `ZoneHand`). */
  handScale: 0.62,
  /**
   * The hand card's height scale (`code.hand.scaleY`): the client squashes a card in the hand to 0.125 of its depth, so
   * its raised banner and gems stay under the next card of the fan.
   */
  handScaleY: 0.125,
  /** `BigCardPosition`: the card the opponent plays, and a spell of ours, shown large. */
  big: { at: [-10.933346, 7.340513, -4.651274] as Vec3, scale: 1.174142 },
  /**
   * `ManaCrystalMgr`: our first crystal; the step (калибровка: the recording's coins of the same rack, 30 px) and scale.
   * The client has this one row, ours: the opponent's side of the table has only its counter (no rack in the board's
   * mesh, `TooltipZones/EnemyManaRack` 1.25 wide as the counter against 4.71 of `MyManaRack`).
   */
  mana: { first: [-3.674102, 0.067664, -10.03144] as Vec3, step: 0.33, scale: 0.815272 },
  /** `ManaCounter_Friendly`, `ManaCounter_Opposing`: "x/y". */
  manaCounter: { L: [-4.459967, 0.325595, -9.972935], O: [-4.745553, 0.313952, 0.526957] } as Readonly<Record<CnSide, Vec3>>,
  /** `EndTurnButton`. */
  endTurn: [-1.053632, 0.240152, -4.359367] as Vec3,
  /** `FatigueCardBone`. */
  fatigue: [-7.76, 9.2, -5.27] as Vec3,
  /** `ChoiceBanner`: the mulligan's banner (the Discover's own place, `screens/layout.ts`). */
  banner: [-7.755752, 4.371788, -1.8] as Vec3,
  /** The Your Turn indicator in the middle of the frame (the Recruit sign's place of the recording, P4e). калибровка */
  turn: [-7.72, 4.58, -4.93] as Vec3,
  /**
   * The mulligan's cards: 3 or 4 in equal shares of a row, by the client's own screen (docs/scene.md "Behind the end
   * screen"): 257 px of 1920 from card to card, 215 px of card (`px` counts the actor's margins too), their centres at 510.
   * That is `StartingHandZone`, 10 wide, seen some 3 over the table. The height here only keeps the row over the veil.
   */
  mulligan: { x: 967, width: 1028, y: 510, height: 5.0, px: 260 },
  /**
   * The veil behind the mulligan: over the table's tallest part (`Church_mesh`, 4.5). The Battlegrounds one lies lower
   * (2.0): its tables have no towers.
   */
  veil: [-7.8, 4.7, -5] as Vec3,
} as const;

/**
 * The world width of a hand card actor at scale 1 (`Card_Hand_Ally`'s frame): 1.92, measured on its render (a card
 * scaled to 250 px drew 204 px at 2.35). калибровка
 */
export const STD_CARD_W = 1.92;

/**
 * Our hand on P2l's table: `Zone_Friendly_Hand` (-8.149, 2.872, -9.714), the cards at `code.hand.scale`, their centres
 * spread over at most `width`, tilted up to `angleOfCards` (40°) over the whole fan, the outer ones lower by the square
 * of their distance from the middle over 6 n (`code.hand.arc`) times `arc`.
 */
const STD_HAND = { center: [-8.149088, 2.871613, -9.713717] as Vec3, width: 4.8, step: 0.78, angle: 40, perCard: 8, arc: 2 } as const;

/**
 * How much higher a card of our hand lies than the one before it. The name of a prefab rises to 0.15 over its card (0.24
 * of the oldest signature frame), the picture of a signature card lies at 0.005; squashed (`handScaleY`) that is 0.03:
 * with less the name goes through the next card.
 */
export const HAND_OVER = 0.03;

/**
 * Card `i` of `n` of our hand. Measured on a 1920×1080 frame of the client with six cards (the cards overlap by a
 * third: centres 98 px apart, 0.78 here; each turned 8° from the next, the whole fan `angleOfCards`; the outer ones
 * ≈ 45 px lower, twice `code.hand.arc`): калибровка. More cards keep the fan within the zone's collider (4.8 wide) and
 * its 40°; fewer keep the step and the 8°.
 */
export function stdHandPlace(i: number, n: number): { pos: Vec3; rot: number } {
  const [cx, cy, cz] = STD_HAND.center;
  const mid = (n - 1) / 2;
  const off = i - mid;
  const step = n > 1 ? Math.min(STD_HAND.step, STD_HAND.width / (n - 1)) : 0;
  const per = n > 1 ? Math.min(STD_HAND.perCard, STD_HAND.angle / (n - 1)) : 0;
  const dz = n > 1 ? (-(off * off) / (6 * n)) * STD_HAND.arc : 0;
  return { pos: [cx + off * step, cy + off * HAND_OVER, cz + dz], rot: off * per };
}

/** Card `i` of `n` of the opponent's hand on P2l's table: backs along `Zone_Opposing_Hand`, a fan opening downwards. */
export function stdOppHand(i: number, n: number): { pos: Vec3; rot: number } {
  const [cx, cy, cz] = STD.oppHand.center;
  const mid = (n - 1) / 2;
  const off = i - mid;
  const step = n > 1 ? Math.min(1.05, STD.oppHand.width / n) : 0;
  const u = mid > 0 ? off / mid : 0;
  // The outer cards a little higher on screen (+z) and turned, as the client's fan (калибровка).
  return { pos: [cx - Math.max(0, Math.min(1, (n - 5) / 2)) * 0.95 - off * step, cy + i * 0.01, cz + 0.15 * u * u], rot: 180 + off * (n > 6 ? 3 : 5) };
}

/** Secret `i` of `n` round the top of the side's hero portrait (the client's `ZoneSecret`: калибровка). */
export function stdSecret(side: CnSide, i: number, n: number): Vec3 {
  const [x, y, z] = SECRET_ZONE[side];
  const hero = side === 'L' ? FRIENDLY_HERO.center : OPPOSING_HERO.center;
  const r = z - hero[2];
  const a = ((i - (n - 1) / 2) * 32 * Math.PI) / 180;
  return [x + Math.sin(a) * r * 1.05, y, hero[2] + Math.cos(a) * r];
}

/** Card `i` of `n` of the mulligan's row on P2l's table. */
export function stdMulligan(i: number, n: number): Vec3 {
  const m = STD.mulligan;
  return unproject(m.x + (i - (n - 1) / 2) * (m.width / n), m.y, m.height);
}

/** Where a thing at `at` stands to look the same at height `y`, nearer the camera, and its scale there. */
export function raised(at: Vec3, y: number): { at: Vec3; scale: number } {
  const [cx, cy, cz] = CAMERA.pos;
  const k = (y - cy) / (at[1] - cy);
  return { at: [cx + (at[0] - cx) * k, y, cz + (at[2] - cz) * k], scale: k };
}

/** The mulligan's banner: at its bone `ChoiceBanner` as the camera sees it, over the veil. */
export const STD_BANNER = raised(STD.banner, 5.0);

/**
 * Your Turn's scale: the client's `TurnStartManager` grows the indicator (its words are 0.17 wide in the prefab) to
 * ≈ 430 px of 1920 for its words (калибровка: no recording of the standard game).
 */
export const STD_TURN_SCALE = pxWidth(STD.turn, 430) / 0.17084;
export const STD_MULLIGAN_SCALE = pxWidth(unproject(STD.mulligan.x, STD.mulligan.y, STD.mulligan.height), STD.mulligan.px) / STD_CARD_W;

/**
 * One em of a number's `UberText` in the units of its node (`m_FontSize` x `m_CharacterSize` x `UBER_EM`), where it is not
 * `STAT_EM` (65 x 6.5): a hand card's cost 65 x 8, a golden weapon's stats and a golden hero power's cost 50 x 8, the
 * mana counters 40 x 7. The node's own scale comes with its anchor (`Num`'s `uber`).
 */
export const STD_EM = { cost: 0.52, premium: 0.4, mana: 0.28 } as const;
