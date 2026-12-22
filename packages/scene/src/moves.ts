// Moves of the Battlegrounds table taken from the client's clips and spells (docs/scene.md "Timings", docs/fidelity.md
// session 5): their rows and the tracks they make. `choreo.ts` says when each plays.
import type { Builder, Lane, Track } from './choreo.ts';
import { ease } from './easing.ts';
import type { NumProp, Obj } from './model.ts';
import { CLIENT, PART, VIDEO } from './timings.ts';

type Num = Extract<keyof Obj, NumProp>;

/** A clip's keys [ms, value...] as linear tracks of `prop` from `start` (column `col` of the keys, scaled by `k`). */
export function keyed(b: Builder, key: string, prop: Num, start: number, keys: readonly (readonly number[])[], col: number, lane: Lane, k = 1): void {
  keys.forEach((row, i) => {
    const prev = keys[i - 1];
    if (!prev) return;
    const t0 = prev[0] ?? 0, t1 = row[0] ?? 0;
    if (t1 > t0) b.add(key, prop, start + t0, t1 - t0, (prev[col] ?? 0) * k, (row[col] ?? 0) * k, 'linear', lane);
  });
}

/**
 * `AllyInPlay_FinishAttack`, from the frame the attacker is back over its slot (`VIDEO.attackReturn`, the recording's 40 ms):
 * [ms, height (row units), size, Euler X, Y, Z]. It drops from 0.95 rolling to -31.5° and leans both ways as it lands.
 */
export const FINISH_ATTACK: readonly (readonly [number, number, number, number, number, number])[] = [
  [50, 0.945, 1.15, 6.3, -4.9, -21.9], [83, 0.766, 1.09, 15.1, -6.9, -30.5], [100, 0.685, 1.06, 17.6, -7.1, -31.5],
  [133, 0.535, 1, 20, -6.5, -28.5], [167, 0.398, 1, 18.9, -4.8, -21.2], [183, 0.332, 1, 16.9, -3.8, -16.8],
  [217, 0.203, 1, 7.2, -1.7, -7.7], [233, 0.138, 1, -1.8, -0.8, -3.5], [250, 0.072, 1, -7.5, 0, 0], [267, 0.024, 1, -7.1, 0.1, 0.4],
  [283, 0.004, 1, -3.6, 0, 0], [300, 0, 1, 0, 0, 0],
];

/** An attacking minion settles into its slot after the impact at `at`, from the pose it hit in (`lift`, `pop`). */
export function finishAttack(b: Builder, key: string, at: number, scale: number, lift: number, pop: number): void {
  const rows = (of: (r: (typeof FINISH_ATTACK)[number]) => number, first: number): number[][] => [[0, first], ...FINISH_ATTACK.map((r) => [r[0], of(r)])];
  keyed(b, key, 'lift', at, rows((r) => r[1] * scale, lift), 1, 'main');
  keyed(b, key, 'pop', at, rows((r) => (r[2] - 1) / 0.14, pop).filter((r) => (r[0] as number) <= 133), 1, 'main');
  keyed(b, key, 'tilt', at, rows((r) => r[3], 0), 1, 'main');
  keyed(b, key, 'rot', at, rows((r) => r[4], 0), 1, 'main');
  keyed(b, key, 'roll', at, rows((r) => r[5], 0), 1, 'main');
}

/**
 * `HeroPower_SuperFlip` (1 s), the clip a new upgrade button comes in with (`button.summon`; `button.death` hides the old one
 * at once): [ms, height, Euler X, Z]. Up to 3.2 through three turns about Z, then down nodding.
 */
export const SUPER_FLIP: readonly (readonly [number, number, number, number])[] = [
  [0, 0.105, 0, 0], [33, 0.54, 0, -43.8], [67, 1.002, 0, -89.9], [100, 1.451, 0, -151.5], [133, 1.847, 0, -228.8],
  [167, 2.15, 0, -317.9], [200, 2.365, 0, -415.2], [233, 2.529, 0, -517.3], [267, 2.649, 0, -620.5], [300, 2.733, 0, -721.4],
  [333, 2.79, 0, -816.5], [367, 2.827, 0, -902.2], [400, 2.852, 0, -975], [433, 2.873, 0, -1031.2], [467, 2.898, 0, -1067.7],
  [500, 2.935, 0, -1080.6], [550, 3.057, 1.4, -1080.7], [600, 3.17, 3.5, -1080.8], [633, 3.153, 3.1, -1080.9], [667, 3.002, 0, -1081],
  [700, 2.646, -8.6, -1081], [733, 2.12, -21.7, -1081], [767, 1.53, -35.1, -1081], [800, 0.981, -43.6, -1081], [833, 0.579, -42.1, -1081],
  [867, 0.405, -18, -1081], [900, 0.356, 13.1, -1081], [917, 0.325, 19.3, -1081], [950, 0.252, -2.8, -1081], [967, 0.218, -12.1, -1081],
  [983, 0.182, -8.1, -1081], [1000, 0.146, 0, -1081],
];

/** The tavern upgraded: the old button is gone at once, the next tier's flips in; after the last tier none comes. */
export function flipUpgrade(b: Builder): void {
  const key = 'btn:upgrade';
  const a = b.before(key);
  const z = b.after(key);
  if (a && !z) b.add(key, 'alpha', 0, 0, 1, 0, 'step', 'main');
  if (!a || !z || a.cardId === z.cardId) return;
  b.add(key, 'cardId', 0, 0, a.cardId, z.cardId, 'step', 'main');
  const [, rest, , turned] = SUPER_FLIP[SUPER_FLIP.length - 1] as (typeof SUPER_FLIP)[number];
  // From where the old one stood (the clip starts 0.04 lower).
  keyed(b, key, 'lift', 0, SUPER_FLIP.map(([ms, y]) => [ms, ms === 0 ? 0 : y - rest]), 1, 'main', z.scale);
  keyed(b, key, 'tilt', 0, SUPER_FLIP, 2, 'main');
  // Three whole turns that end upright (the clip's own last degree is left out).
  keyed(b, key, 'roll', 0, SUPER_FLIP.map(([ms, , , r]) => [ms, 1080 * (1 - r / turned)]), 1, 'main');
}

/** `AllyInHandDeathFast` (117 ms): a card played from the hand shoots up over the table, [ms, height]. */
export const HAND_OUT: readonly (readonly [number, number])[] = [[0, 0], [17, 0.459], [33, 0.984], [50, 1.526], [67, 2.035], [83, 2.46], [100, 2.752], [117, 2.86]];

/**
 * A minion played from the hand: the card comes over its slot (the player's drag), shoots up by `hand.summon.out.tier` and
 * comes down as the minion by the drop of `AllyInPlaySpawn`. The spawn starts as the card shoots up, so the card hangs at the
 * top for as long as the clip hangs there and nothing blinks (допущение: the client's joint of the two needs a recording).
 */
export const PLAY_OUT = {
  /** The card is let go: `hand.summon.out.tier` starts. */
  at: PART.playFlight - 117,
  /** The minion starts to drop: `AllyInPlaySpawn` is 250 ms in. */
  drop: PART.playFlight - 117 + 250,
  /** ...and lands (483 ms). */
  land: PART.playFlight - 117 + 483,
} as const;

/** The height and the lead a summoned minion starts from (`AllyInPlaySpawn` at 0 s, local units of the row). */
const SPAWN_FROM = { lift: 3.205, hang: 3.057, low: 0.702, z: 0.502 } as const;

/** `AllyInPlaySpawn` begun at `start`, from the end of its hang (`CLIENT.spawnHang`) on: its drop, and its turn all along. */
function dropIn(b: Builder, key: string, start: number, k: number, lane: Lane): void {
  const fall = start + CLIENT.spawnHang;
  b.add(key, 'lift', fall, CLIENT.spawnDrop, SPAWN_FROM.hang * k, SPAWN_FROM.low * k, 'inQuad', lane);
  b.add(key, 'lift', fall + CLIENT.spawnDrop, CLIENT.spawn - CLIENT.spawnHang - CLIENT.spawnDrop, SPAWN_FROM.low * k, 0, 'linear', lane);
  keyed(b, key, 'tilt', start, CLIENT.spawnTurn, 1, lane);
  keyed(b, key, 'roll', start, CLIENT.spawnTurn, 2, lane);
}

/**
 * New minions of a row land in their slot as `AllyInPlaySpawn` moves and turns them, unseen while they hang and showing
 * late in their drop (`VIDEO.summonShows`; whole as they land in 987), with the glow of
 * `Card_Play_Ally_Spawn_Minion`. The summon spell (`Actor_Summon_In`) holds the step `hold` ms.
 */
export function summons(b: Builder, start: number, keys: readonly string[], hold: number): number {
  if (keys.length === 0) return start;
  for (const key of keys) {
    const z = b.after(key) as Obj;
    // The clip moves the actor in its row's space (scale 0.92).
    const k = z.scale;
    b.add(key, 'alpha', start, 0, 0, 0, 'step', 'summon');
    b.add(key, 'alpha', start + VIDEO.summonShows, CLIENT.spawn - VIDEO.summonShows, 0, 1, 'linear', 'summon');
    b.add(key, 'lift', start, CLIENT.spawnHang, SPAWN_FROM.lift * k, SPAWN_FROM.hang * k, 'linear', 'summon');
    dropIn(b, key, start, k, 'summon');
    b.add(key, 'z', start, CLIENT.spawn, z.z + SPAWN_FROM.z * k, z.z, 'inQuad', 'summon');
    b.add(key, 'summon', start, CLIENT.summonGlowIn, 0, 1, 'linear', 'summon');
    // The glow's fade may outlast the spell: it does not hold the step (played on, the next step takes it over).
    b.add(key, 'summon', start + CLIENT.summonGlowIn, CLIENT.summonGlowOut, 1, 0, 'linear', 'tail');
    // The spell holds the step until it finishes: the minion stands in its slot meanwhile.
    b.add(key, 'lift', start + CLIENT.spawn, Math.max(hold - CLIENT.spawn, 0), 0, 0, 'step', 'summon');
  }
  return start + hold;
}

/** The card `a` of the hand becomes the minion `z` on the table (`PLAY_OUT`): its height, turn and look. */
export function playOut(b: Builder, key: string, a: Obj, z: Obj): void {
  const k = z.scale;
  const [ms, top] = HAND_OUT[HAND_OUT.length - 1] as (typeof HAND_OUT)[number];
  keyed(b, key, 'lift', PLAY_OUT.at, HAND_OUT, 1, 'main', k);
  b.add(key, 'lift', PLAY_OUT.at + ms, PLAY_OUT.drop - PLAY_OUT.at - ms, top * k, SPAWN_FROM.hang * k, 'linear', 'main');
  b.add(key, 'kind', PLAY_OUT.drop, 0, a.kind, z.kind, 'step', 'main');
  dropIn(b, key, PLAY_OUT.at, k, 'main');
}

/** Rows of Bob's and ours and our hand rearrange as the client moves them (`layout.json` `code`), easeOutExpo. */
export const SLIDE = {
  /** `playZone.transitionTime` 1 s: 82 % of the way is done in the first 250 ms. */
  row: 1000,
  /** `hand.animateTime` 0.35 s. */
  hand: 350,
} as const;

/** How long an object slides to its new place in the lane `slide`; null for one that moves as before. */
export function slideOf(o: Obj): number | null {
  if (o.kind === 'minion' || o.kind === 'spell') return SLIDE.row;
  return o.kind === 'hand' ? SLIDE.hand : null;
}

/**
 * Slides that outlast a tavern step, whose rest no step takes over: the same curve, stretched by the few percent it has left
 * at the step's end, so the row stands exactly in its place there and nothing jumps.
 */
export function fitSlides(tracks: readonly Track[], duration: number): Track[] {
  return tracks.map((tr) => {
    const left = duration - tr.start;
    if (tr.lane !== 'slide' || tr.dur <= left || left <= 0 || typeof tr.from !== 'number' || typeof tr.to !== 'number') return tr;
    return { ...tr, to: tr.from + (tr.to - tr.from) / ease(tr.ease, left / tr.dur) };
  });
}

/**
 * The next opponent's tile slides out and the last one's in (`actor:leaderboard.tile`, PopOut and PopIn): 0.25 s, linear
 * (iTween easeType 21).
 */
export const TILE_POP = 250;

/**
 * The tavern tier's badge on an upgrade (`actor:tier.badge`, state Action), all from the tier's change: iTween punches of the
 * root along z, of the shield about y and of the number's size, and the number's glow and colour. The badge's actor has to
 * draw them (`badgeAt`).
 */
export const TIER_BADGE = {
  push: { by: 0.1, ms: 1000 },
  swing: { by: -35, ms: 3200, delay: 50 },
  count: { by: 0.25, ms: 2000 },
  glow: 700,
  colour: { from: [1, 1, 0.794, 0.459], to: [0.337, 0.196, 0.145, 1] },
} as const;

/** iTween's punch: `by` ringing out over x 0..1 (period 0.3), 0 at both ends. */
export function punch(by: number, x: number): number {
  return x <= 0 || x >= 1 ? 0 : by * 2 ** (-10 * x) * Math.sin((x * 2 * Math.PI) / 0.3);
}

/** The badge `ms` after the tier changed: its root's z, the shield's turn about y (degrees), the number's size, glow and colour. */
export function badgeAt(ms: number): { z: number; turn: number; count: number; glow: number; colour: number[] } {
  const { push, swing, count, glow, colour } = TIER_BADGE;
  const u = Math.min(1, Math.max(0, ms / glow));
  return {
    z: punch(push.by, ms / push.ms), turn: punch(swing.by, (ms - swing.delay) / swing.ms), count: 1 + punch(count.by, ms / count.ms),
    glow: 1 - u, colour: colour.from.map((v, i) => v + ((colour.to[i] as number) - v) * u),
  };
}
