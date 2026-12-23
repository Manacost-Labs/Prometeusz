import { project, TEAM_TILE, type Vec3 } from './layout.ts';
import type { Obj, ObjKind, Tone } from './model.ts';
import { isHalf } from './constructed/history-look.ts';

// Which card is under a point of the frame: for the player's full-card preview (design.md §П5, contract «Сцена»
// `cardAt`). Each object's outline is its footprint on the table (world units at scale 1, measured on the client's
// meshes in R3D: minion 1.505 x 1.99, hero 1.38 x 1.51, Bob 1.58 x 1.8; P2d's tavern spell token with its flag 125 x 160 px
// at (1165, 391) of 1920 x 1080 over its slot at (1163, 407), the leaderboard tile 78 px, the trinket medallion a
// ring of radius 0.826) projected by the game camera; the third number moves the outline up from the object's root.

const FOOTPRINT: Readonly<Record<ObjKind, readonly [number, number, number?]>> = {
  minion: [1.5, 2.0],
  spell: [1.55, 1.98, 0.2],
  hero: [1.38, 1.51],
  bob: [1.58, 1.8],
  heroPower: [1.2, 1.2],
  button: [1.0, 1.3],
  hand: [2.0, 3.03],
  choice: [2.0, 3.03],
  trinket: [1.65, 1.65],
  leader: [0.87, 0.87],
  portal: [0, 0],
  weapon: [1.3, 1.3],
  counter: [0.8, 0.8],
  // An offered hero's portrait (screens without a card id are never under the cursor).
  screen: [1.38, 1.51],
  // P2l's table (P4t): a location as a minion, a secret's gem; decks, mana and screens are no card under the cursor.
  location: [1.5, 2.0],
  secret: [0.9, 0.9],
  deck: [0, 0],
  mana: [0, 0],
  cnScreen: [0, 0],
  // A tile of the history column: its collider, a half one's beside it (`HISTORY_HALF`).
  history: [0.5, 0.49],
};

/** The collider of an attack's or a trigger's tile. */
const HISTORY_HALF = [0.5, 0.25] as const;

/** The outline of an object in a `width` x `height` frame: left, top, right, bottom (px). */
export function outline(o: Obj, width: number, height: number): [number, number, number, number] {
  const [w, h, dz = 0] = o.kind === 'history' && isHalf(o) ? HISTORY_HALF : o.team > 0 ? TEAM_TILE.size : FOOTPRINT[o.kind];
  const s = o.scale * (1 + 0.14 * o.pop);
  const y = o.y + o.lift;
  const z = o.z + dz * s;
  const corners: Vec3[] = [
    [o.x - (w * s) / 2, y, z - (h * s) / 2], [o.x + (w * s) / 2, y, z - (h * s) / 2],
    [o.x - (w * s) / 2, y, z + (h * s) / 2], [o.x + (w * s) / 2, y, z + (h * s) / 2],
  ];
  const px = corners.map((c) => project(c, width, height));
  const xs = px.map((p) => p[0]);
  const ys = px.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The visible object under (x, y) of a `width` x `height` frame, the one nearest the camera first; null for none. */
export function objectAt(objects: Iterable<Obj>, x: number, y: number, width: number, height: number): Obj | null {
  let best: Obj | null = null;
  for (const o of objects) {
    if (o.alpha < 0.5 || !o.cardId) continue;
    const [l, t, r, b] = outline(o, width, height);
    if (x < l || x > r || y < t || y > b) continue;
    if (!best || o.y + o.lift > best.y + best.lift) best = o;
  }
  return best;
}

/** The 16:9 frame in the canvas' drawing buffer (device px) and the buffer's pixels per CSS pixel. */
export interface FrameBox { x: number; y: number; w: number; h: number; ratio: number }

/**
 * `cardAt` of the contract: the card under a CSS point of the canvas and its outline in CSS px; `hero`: a hero card (a
 * leaderboard tile, ours, the opponent's, an offered hero, Bob), never a render: the scene draws the card itself or
 * none (`previewHero`).
 */
export interface CardSpot {
  premium?: number;
  cardId: string; left: number; top: number; width: number; height: number; hero: boolean;
  /** What the card is on the table and whose (the player tells the app's page: `hp-replay-card`). */
  kind?: ObjKind;
  side?: Obj['side'];
  /**
   * A Battlegrounds minion's live stats when one differs from the render's printed ones (buffed or damaged): the
   * preview lays them over the render (`RENDER_GEMS`).
   */
  stats?: CardStats;
  /**
   * A Constructed hand card's live cost when it differs from the one the render prints; `type` and `premium` tell where
   * the render prints it (`costGem`).
   */
  cost?: CardCost;
}

export interface CardCost { value: number; tone: Tone; type: string; premium: number }

/** A minion's live attack and health and how they compare with the printed ones; `golden`: a golden card's render. */
export interface CardStats { attack: number; health: number; attackTone: Tone; healthTone: Tone; golden: boolean; constructed?: boolean }

/** The minions of a Battlegrounds table whose preview is their card render with live stats. */
const STAT_KINDS: ReadonlySet<ObjKind> = new Set(['minion', 'hand', 'choice']);

/** A minion's stats for its preview, or none when both are as printed (or it has no face). */
export function cardStats(o: Obj): CardStats | undefined {
  if (!STAT_KINDS.has(o.kind) || o.cardId === '' || (o.attackTone === 'plain' && o.healthTone === 'plain')) return undefined;
  return { attack: o.attack, health: o.health, attackTone: o.attackTone, healthTone: o.healthTone, golden: o.golden };
}

/** Objects whose card pops out under the cursor as the hero card the scene draws (P4f): the heroes and their tiles. */
export function hasHeroCard(o: Pick<Obj, 'kind'>): boolean {
  return o.kind === 'hero' || o.kind === 'leader';
}

/**
 * Objects whose card is a hero card: the pack has no render of it, and the CDN's is the Constructed card (a mana gem,
 * no text; owner's bug P4f), so none is shown. Besides the heroes and their tiles, the hero choice's offered heroes
 * (the only screens with a card under the cursor) and Bob (P4s).
 */
export function isHeroCard(o: Pick<Obj, 'kind'>): boolean {
  return hasHeroCard(o) || o.kind === 'screen' || o.kind === 'bob';
}

/** The object with a card under (cssX, cssY) of the canvas, the tavern buttons left out; null for none. */
export function pointedAt(objects: Iterable<Obj>, cssX: number, cssY: number, frame: FrameBox): Obj | null {
  const x = cssX * frame.ratio - frame.x;
  const y = cssY * frame.ratio - frame.y;
  if (x < 0 || y < 0 || x > frame.w || y > frame.h) return null;
  return objectAt([...objects].filter((ob) => ob.kind !== 'button'), x, y, frame.w, frame.h);
}

/**
 * The card under (cssX, cssY): minions, heroes, hero powers, Bob, hand, choice, tavern spells, trinkets,
 * leaderboard heroes (not the tavern buttons); a golden minion answers the golden card's id.
 */
export function cardAt(
  objects: Iterable<Obj>, cssX: number, cssY: number, frame: FrameBox, goldenOf: (id: string) => string,
): CardSpot | null {
  const o = pointedAt(objects, cssX, cssY, frame);
  return o ? spotOf(o, frame, goldenOf) : null;
}

/** An already picked object's bounds and card data in canvas CSS coordinates. */
export function spotOf(o: Obj, frame: FrameBox, goldenOf: (id: string) => string): CardSpot {
  const [l, t, r, b] = outline(o, frame.w, frame.h);
  const stats = cardStats(o);
  return {
    hero: isHeroCard(o),
    ...(o.premium && { premium: o.premium }),
    cardId: o.golden ? goldenOf(o.cardId) : o.cardId,
    kind: o.kind,
    side: o.side,
    ...(stats && { stats }),
    left: (frame.x + l) / frame.ratio,
    top: (frame.y + t) / frame.ratio,
    width: (r - l) / frame.ratio,
    height: (b - t) / frame.ratio,
  };
}
