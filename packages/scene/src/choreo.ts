import type { BgChange, BgStep, CnStepKind, StepKind } from '@hearthpulse/hpr';
import { ease, type Ease } from './easing.ts';
import { roundSurvivors, swapRows, transfer } from './duos.ts';
import { FRIENDLY_PLAY, HERO_HIT_LIFT, HERO_STOP, MINION_STOP, OPPOSING_HERO, type Vec3 } from './layout.ts';
import { battlecry, isLook, lookTurns } from './looks.ts';
import type { Mark } from './marks.ts';
import { finishAttack, fitSlides, flipUpgrade, keyed, playOut, PLAY_OUT, slideOf, summons, TILE_POP } from './moves.ts';
import { NUM_PROPS, STEP_PROPS, type GlobalProp, type NumProp, type Obj, type SceneState, type StepProp } from './model.ts';
import type { Jolt } from './render/shake.ts';
import { choreoScreens } from './screens/choreo.ts';
import { KEYS, roleOf } from './screens/objects.ts';
import { SCREEN_MS } from './screens/timings.ts';
import { restorePowers, ringBadge, showTile } from './tavern-tails.ts';
import { CAST, CLIENT, endRoundLead, KIND_MS, PART, PAUSE, SPAWN_IN, SPAWN_IN_TURN, TRIPLE, VIDEO } from './timings.ts';

// A step's animation is a set of tracks over the still scenes before and after it (design.md §П1, AC10, AC11):
// every track names one field of one object, so the scene at any time is a pure function of the timeline and the
// time, and the last track of every field ends on the value of the snapshot after the step. Splats, breaking shields
// and the hero's way back outlive their step: when the next step of the combat is played right on, it takes over what
// is left of them (`Timeline.carry`, docs/scene.md "Timings").

export type Lane =
  | 'flash' | 'windup' | 'lunge' | 'impact' | 'damage' | 'shield' | 'death' | 'summon' | 'shift' | 'pulse' | 'stat'
  | 'main' | 'appear' | 'leave' | 'choice' | 'leaders' | 'board' | 'tail' | 'carry'
  // A hero knocked out at the combat's end: hidden as its crater opens.
  | 'crater'
  // The copies of a triple flying together and the golden card coming out of them.
  | 'triple'
  // A spell of ours going out in its glow (`Card_Hand_Coin_SummonOut`).
  | 'cast'
  // Rows and the hand rearranging (`moves.ts` `SLIDE`).
  | 'slide'
  // The changes of a look (`looks.ts`).
  | 'look';

/** Lanes that do not lengthen their step; the lane `carry` holds what the step before handed over. */
export const LINGER: ReadonlySet<Lane> = new Set(['damage', 'shield', 'tail', 'carry', 'slide', 'look']);

export type Val = number | string | boolean;

export interface Track {
  /** Object key; `''` is the scene itself (board, gold, tier, place). */
  key: string;
  prop: NumProp | StepProp | GlobalProp;
  start: number;
  dur: number;
  from: Val;
  to: Val;
  ease: Ease;
  lane: Lane;
}

/** The finisher a hero ends a combat with instead of its own lunge (`fx/finishers.ts`, docs/finishers.md). */
export interface Strike {
  /** Its effect among the loaded ones. */
  readonly effect: string;
  /** Its root's own turn about Y in the prefab, degrees. */
  readonly yaw: number;
  /** From its start to the damage, ms. */
  readonly damageAt: number;
  /** The usual sparks show on the hero it hits. */
  readonly impact: boolean;
  /** Its camera shakes, s from its start. */
  readonly shakes?: readonly Jolt[];
}

/** What a Constructed play was aimed at (`constructed/aim.ts`): our marks shown from `start` to `end` of its step. */
export interface Aim {
  marks: readonly Mark[];
  start: number;
  end: number;
}

export interface Timeline {
  /** The step's kind: a Battlegrounds one, or a Constructed one (`constructed/choreo.ts`). */
  kind: StepKind | CnStepKind;
  prev: SceneState;
  next: SceneState;
  tracks: readonly Track[];
  /** Time of the impact (attack, targeted play, power, trigger, hero hit), null when the step has none. */
  impact: number | null;
  /** End of the last track plus the pause; never shorter than the kind's own action plus the pause. */
  duration: number;
  /** Splats, breaking shields and the hero's way back still running at the end, timed from it, for the next step. */
  carry: readonly Track[];
  /** The finisher of a combat end and when it starts, ms. */
  strike?: Strike & { readonly start: number };
  /** A targeted Constructed play's arrow and ring, drawn while the step plays. */
  aim?: Aim | undefined;
  /** The cards that trigger in a Constructed step, each with its effect and when it starts, ms (`constructed/triggers.ts`). */
  stars?: readonly { readonly key: string; readonly effect: string; readonly at: number }[] | undefined;
}

/** What a step takes over from the step before it. */
export interface StepContext {
  /** The `carry` of the step played right before; the step takes what `taken` says. */
  carry?: readonly Track[] | undefined;
  /** The step before, to know whether a combat end follows the hero's own attack. */
  before?: BgStep | undefined;
  /** The end of round's stars are drawn (a pack with particles): a combat end waits for them; else 920 ms as before. */
  stars?: boolean | undefined;
  /** The finisher this combat ends with; without one the hero lunges as ever. */
  strike?: Strike | undefined;
  /** The normal card of a golden one (the pack's cards.json); null when it does not say. */
  normalOf?: ((golden: string) => string | null) | undefined;
  /** The card has a battlecry (the pack's cards.json): it glows as the played minion lands. */
  cries?: ((cardId: string) => boolean) | undefined;
  /** The step after this one turns the table (its snapshot's board differs): a freeze's wipe plays out before it. */
  turnsNext?: boolean | undefined;
  /** The share of the 16:9 frame's width on screen (1 when absent): where the partner's badge is. */
  visible?: number | undefined;
}

type Num = Extract<keyof Obj, NumProp>;

/** Tracks of one step under construction (the Constructed choreography builds with it too). */
export class Builder {
  readonly tracks: Track[] = [];
  readonly touched = new Set<string>();
  /** Tracks handed over by the step before (not counted as this step's own, `has` does not see them). */
  readonly carried = new Set<Track>();
  readonly prev: SceneState;
  readonly next: SceneState;

  constructor(prev: SceneState, next: SceneState) {
    this.prev = prev;
    this.next = next;
  }

  add(key: string, prop: Track['prop'], start: number, dur: number, from: Val, to: Val, how: Ease, lane: Lane): void {
    this.tracks.push({ key, prop, start, dur, from, to, ease: how, lane });
    this.touched.add(`${key}|${prop}`);
  }

  has(key: string, prop: string): boolean {
    return this.touched.has(`${key}|${prop}`);
  }

  before(key: string): Obj | undefined {
    return this.prev.objects[key];
  }

  after(key: string): Obj | undefined {
    return this.next.objects[key];
  }

  /** The object as it is at the start of the step, or as it will be when it enters. */
  start(key: string): Obj | undefined {
    return this.prev.objects[key] ?? this.next.objects[key];
  }

  /** A bump of a numeric effect field: 0 -> peak -> 0. */
  bump(key: string, prop: Num, start: number, dur: number, peak: number, lane: Lane): void {
    const up = Math.max(dur * 0.4, 1);
    this.add(key, prop, start, up, 0, peak, 'outQuad', lane);
    this.add(key, prop, start + up, dur - up, peak, 0, 'inQuad', lane);
  }

  /** Moves an object from where it is now to where it ends, over `dur`. */
  travel(key: string, start: number, dur: number, how: Ease, lane: Lane, props: readonly Num[] = ['x', 'y', 'z']): void {
    const a = this.start(key);
    const b = this.after(key);
    if (!a || !b) return;
    for (const p of props) {
      if (a[p] !== b[p]) this.add(key, p, start, dur, a[p], b[p], how, lane);
    }
  }

  /** An object of the next scene enters: hidden until `start`, then lands from `lift` and fades in. */
  enter(key: string, start: number, dur: number, lift: number, lane: Lane): void {
    this.add(key, 'alpha', start, Math.min(dur, PART.appear), 0, 1, 'linear', lane);
    if (lift !== 0) this.add(key, 'lift', start, dur, lift, 0, 'outQuad', lane);
  }

  /** An object of the previous scene leaves: rises by `lift` and fades out, gone at `start + dur`. */
  leave(key: string, start: number, dur: number, lift: number, lane: Lane): void {
    this.add(key, 'alpha', start, dur, 1, 0, 'linear', lane);
    if (lift !== 0) this.add(key, 'lift', start, dur, 0, lift, 'inQuad', lane);
  }

  global(prop: GlobalProp, at: number, lane: Lane): void {
    const a = this.prev[prop];
    const b = this.next[prop];
    if (a !== b) this.add('', prop, at, 0, a, b, 'step', lane);
  }
}

const ROW_KINDS = new Set(['minion', 'spell']);

function ids(changes: readonly BgChange[], kind: BgChange['kind']): Set<number> {
  const out = new Set<number>();
  for (const c of changes) if (c.kind === kind && 'id' in c) out.add(c.id);
  return out;
}

/** Cards whose DAMAGE (or a hero's armor) went up in the step, with the hit it shows. */
function hits(b: Builder, changes: readonly BgChange[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of changes) {
    if (c.kind !== 'tag' || (c.tag !== 'DAMAGE' && c.tag !== 'ARMOR')) continue;
    const key = `c${c.id}`;
    const a = b.before(key);
    if (!a) continue;
    const z = b.after(key) ?? a;
    const lost = a.health - z.health + Math.max(a.armor - z.armor, 0);
    if (lost > 0) out.set(key, lost);
  }
  return out;
}

/** A tavern step's actor or the attacker's key. */
export function keyOf(id: number | undefined): string | null {
  return id === undefined ? null : `c${id}`;
}

interface Times {
  /** When numbers of hit cards change and splats appear. */
  impact: number | null;
  /** Neighbours close up or open a slot. */
  shift: number;
  /** New objects without their own animation enter. */
  enter: number;
  /** A combat end's wait for the stars before the hero rises. */
  lead: number;
  /** A combat end knocked a hero out: the table stays while its debris fly (`VIDEO.heroKnockedOut`). */
  knocked: boolean;
  /** A minion played from the hand lands: the step's numbers and buffs wait for it. */
  land: number;
  /** The finisher the combat ends with, once it is timed. */
  strike?: Strike & { readonly start: number };
}

function center(o: Obj): Vec3 {
  return [o.x, o.y, o.z];
}

export { keyed, summons } from './moves.ts';

/**
 * The attack: a minion waits for its birth state after the rise, is back in its slot 40 ms after the impact and
 * settles there; the hero leans back as it hits and comes back over `CLIENT.heroMoveBack` (lane `tail`).
 */
export function attack(b: Builder, attacker: string, defender: string, hero: boolean): number {
  const a = b.before(attacker) ?? b.after(attacker);
  const d = b.before(defender) ?? b.after(defender);
  const ready = hero ? VIDEO.heroRise : VIDEO.readyAttack;
  const throwAt = hero ? VIDEO.heroThrow : CLIENT.attackBirth;
  const impact = throwAt + CLIENT.moveToTarget;
  if (!a || !d) return impact;
  // A minion: `AllyInPlay_ReadyAttack`, rise 0.3007 and grow x1.14 (pop 1 = the clip's full grow), and on its way to
  // x1.18 at the impact (`VIDEO.attackGrow`). The hero rises to the camera (video 1146-1149: larger than itself) and
  // comes down over the other hero as it is thrown: ours by `HeroAttack_Attack_Friendly`, the opponent's by
  // `HeroAttack_Attack_Opponent` (review P4c m8: lower, leaning the other way).
  const theirs = hero && a.side === 'O';
  const high = theirs ? CLIENT.heroHighOpponent : CLIENT.heroHigh;
  const lean = theirs ? CLIENT.heroTiltOpponent : VIDEO.heroLean;
  const lift = hero ? HERO_HIT_LIFT : 0.3007;
  const grow = hero ? 1 : VIDEO.attackGrow;
  b.add(attacker, 'lift', 0, ready, 0, hero ? high : lift, 'outQuad', 'windup');
  b.add(attacker, 'pop', 0, ready, 0, 1, 'outQuad', 'windup');
  // An attacking minion is outlined in red from its rise to its impact (recording 841-880, second attack 1058-1061; the
  // client's `HighlightState` silhouette: its colour and shape are code, not in the pack).
  if (!hero) {
    b.add(attacker, 'outline', 0, 0, 0, 1, 'step', 'windup');
    b.add(attacker, 'outline', impact, 0, 1, 0, 'step', 'main');
  }
  if (hero) b.add(attacker, 'lift', throwAt, CLIENT.moveToTarget, high, lift, 'linear', 'lunge');
  else b.add(attacker, 'pop', throwAt, CLIENT.moveToTarget, 1, grow, 'linear', 'lunge');
  // To the target, stopping short of its center (`MINION_STOP`, `HERO_STOP`: frames 881 and 1153). It returns to its
  // slot after the step, which moves when a minion is summoned into its row during the attack.
  const from = center(a);
  const home = center(b.after(attacker) ?? a);
  const to = center(d);
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dz) || 1;
  const stop = Math.min(hero ? HERO_STOP : MINION_STOP, len);
  const hitX = to[0] - (dx / len) * stop;
  const hitZ = to[2] - (dz / len) * stop;
  b.add(attacker, 'x', throwAt, CLIENT.moveToTarget, from[0], hitX, 'linear', 'lunge');
  b.add(attacker, 'z', throwAt, CLIENT.moveToTarget, from[2], hitZ, 'linear', 'lunge');
  if (hero) {
    b.add(attacker, 'tilt', throwAt, CLIENT.moveToTarget, 0, lean, 'linear', 'lunge');
    b.add(attacker, 'tilt', impact, CLIENT.heroTiltBack, lean, 0, 'outQuad', 'main');
    for (const [p, v0, v1] of [['x', hitX, home[0]], ['z', hitZ, home[2]], ['lift', lift, 0], ['pop', 1, 0]] as const) {
      b.add(attacker, p, impact, CLIENT.heroMoveBack, v0, v1, 'outExpo', 'tail');
    }
  } else {
    b.add(attacker, 'x', impact, VIDEO.attackReturn, hitX, home[0], 'outQuad', 'main');
    b.add(attacker, 'z', impact, VIDEO.attackReturn, hitZ, home[2], 'outQuad', 'main');
    finishAttack(b, attacker, impact, a.scale, lift, grow);
  }
  // A hit minion that lives plays `AllyAttack_IMPACT_Hit`: it bounces twice, grows and rocks. A hero has no such clip
  // (1153-1172), a divine shield takes the hit without it (881-893), a minion the hit kills stands (1061-1092; QA P4f Q1).
  const after = b.after(defender);
  if (d.kind === 'minion' && after && after.health > 0 && after.health < d.health) {
    keyed(b, defender, 'lift', impact, CLIENT.hitLift, 1, 'impact', d.scale);
    keyed(b, defender, 'pop', impact, CLIENT.hitPop, 1, 'impact');
    keyed(b, defender, 'tilt', impact, CLIENT.hitTurn, 1, 'impact');
    keyed(b, defender, 'roll', impact, CLIENT.hitTurn, 2, 'impact');
  }
  return impact;
}

/** The tavern tier the leaderboard shows for the hero `cardId`, 0 when it is not there. */
function tierOf(b: Builder, cardId: string): number {
  return Object.values(b.prev.objects).find((o) => o.kind === 'leader' && o.cardId === cardId)?.tier ?? 0;
}

/**
 * The hero's attack gem: `tier` from the start, `damage` from `burst` until `back` (recording 18.4 -> 19.0 s "1" then
 * "3", 877.6 -> 878.5 s "6" then "12"). The file keeps no hero attack: its ATK only goes back to 0.
 */
function heroGem(b: Builder, key: string, tier: number, damage: number, burst: number, back: number): void {
  const a = b.before(key);
  if (!a) return;
  const first = tier > 0 && tier < damage ? tier : a.attack;
  if (first !== a.attack) b.add(key, 'attack', 0, 0, a.attack, first, 'step', 'stat');
  b.add(key, 'attack', Math.max(burst, 0), 0, first, damage, 'step', 'stat');
  b.add(key, 'attack', back, 0, damage, b.after(key)?.attack ?? a.attack, 'step', 'tail');
  // The number is green, as an attack above the card's (gaps.md G23; review P4f m3).
  b.add(key, 'attackTone', 0, 0, a.attackTone, 'buffed', 'step', 'stat');
  b.add(key, 'attackTone', back, 0, 'buffed', b.after(key)?.attackTone ?? a.attackTone, 'step', 'tail');
}

/** One splat: in at `at` with its number; the next attack takes it off (`fadeCarried`), else it goes `VIDEO.splat` later. */
function splat(b: Builder, key: string, at: number, value: number): void {
  b.add(key, 'splatValue', at, 0, 0, value, 'step', 'damage');
  b.add(key, 'splat', at, VIDEO.splatGrow, 0, 1, 'splatPop', 'damage');
  b.add(key, 'splat', at + VIDEO.splat - VIDEO.splatFade, VIDEO.splatFade, 1, 0, 'linear', 'damage');
  b.add(key, 'splatValue', at + VIDEO.splat, 0, value, 0, 'step', 'damage');
}

/** Splats of the hit cards, and "−0" on a divine shield that took the hit (video 14.733 s); a hero's 50 ms later. */
function splats(b: Builder, at: number, changes: readonly BgChange[]): void {
  const hit = hits(b, changes);
  for (const [key, value] of hit) splat(b, key, b.before(key)?.kind === 'hero' ? at + VIDEO.heroSplat : at, value);
  for (const key of popped(b)) if (!hit.has(key)) splat(b, key, at, 0);
}

/** Divine shields lost in the step. */
export function popped(b: Builder): string[] {
  return Object.entries(b.prev.objects).filter(([key, a]) => a.shield === 1 && b.after(key)?.shield === 0).map(([key]) => key);
}

/** A lost divine shield stays whole after the hit, then breaks. */
function shields(b: Builder, at: number): void {
  for (const key of popped(b)) b.add(key, 'shield', at + VIDEO.shieldHold, VIDEO.shieldGone, 1, 0, 'inQuad', 'shield');
}

/**
 * The next attacker rises: the splats left by the steps before fade (video 1136 -> 1141) from where they are, their
 * number kept until they are gone; a splat already fading goes on fading, never brighter (review P4c m7: no "−0").
 */
function fadeCarried(b: Builder): void {
  const byKey = new Map<string, { alpha: Track[]; value: Track[] }>();
  for (const tr of b.carried) {
    // The Deity's progress (its `splat`, P1c) is no splat: it stays its own time.
    if ((tr.prop !== 'splat' && tr.prop !== 'splatValue') || roleOf(tr.key) === 'deity') continue;
    let g = byKey.get(tr.key);
    if (!g) byKey.set(tr.key, (g = { alpha: [], value: [] }));
    (tr.prop === 'splat' ? g.alpha : g.value).push(tr);
  }
  const byStart = (x: Track, y: Track): number => x.start - y.start;
  for (const [key, { alpha, value }] of byKey) {
    if (alpha.length === 0) continue;
    alpha.sort(byStart);
    value.sort(byStart);
    const a0 = Math.min(Number(evaluate(alpha, 0)), 1);
    const v0 = value.length > 0 ? evaluate(value, 0) : 0;
    // A number the carried tracks already took away (its splat still fading) leaves nothing to show: no "−0" of a
    // splat that had a number. One they take away later ends the fade by then. ("−0" of a broken shield stays.)
    const resets = value.filter((tr) => tr.to === 0 && tr.from !== 0);
    const gone = resets.some((tr) => tr.start <= 0);
    const end = gone ? 0 : Math.min(VIDEO.splatFade * a0, resets.find((tr) => tr.start > 0)?.start ?? Infinity);
    b.add(key, 'splat', 0, end, a0, 0, end > 0 ? 'linear' : 'step', 'damage');
    b.add(key, 'splatValue', 0, 0, v0, v0, 'step', 'damage');
    b.add(key, 'splatValue', end, 0, v0, 0, 'step', 'damage');
  }
}

/** Deaths: the dying stand still from `start`, then vanish within a frame (no darkening; video 18.717 s). */
function deaths(b: Builder, start: number, dead: readonly string[]): number {
  if (dead.length === 0) return start;
  for (const key of dead) b.add(key, 'alpha', start, VIDEO.vanish, 1, 0, 'linear', 'death');
  return start + VIDEO.vanish;
}

/** Hand, row or offer cards that are new in the next scene (a step-specific animation may have taken them). */
function newKeys(b: Builder, kinds: ReadonlySet<string>, side?: string): string[] {
  return Object.values(b.next.objects)
    .filter((o) => !(o.key in b.prev.objects) && kinds.has(o.kind) && (side === undefined || o.side === side))
    .map((o) => o.key);
}

function goneKeys(b: Builder, test: (o: Obj) => boolean): string[] {
  return Object.values(b.prev.objects).filter((o) => !(o.key in b.next.objects) && test(o)).map((o) => o.key);
}

/**
 * New offers show tiny at the height of the row in a compact line from under Bob to the right, each next one
 * `ROW_GAP` further, then spread into their slots (video 39566 -> 39580; after a combat 26566 -> 26578; at 39568 the
 * first five at x 960 / 1030 / 1100 / 1165 / 1230 of 1920). Their size and height follow `refresh.in`'s clip
 * (`SPAWN_IN`): past their size and up, back, a float and down, wobbling by one of its three variants (`SPAWN_IN_TURN`,
 * picked by the card's id where the client draws at random); their tier flag once they are down. All of it within
 * the step (QA P4h Q1: the tavern's steps carry nothing on, a float cut at the step's end dropped the row 5 px in a
 * frame and showed the flags there): the row's step lasts until its flags.
 */
function fromBob(b: Builder, keys: readonly string[], start: number): void {
  const bx = OPPOSING_HERO.center[0];
  const c = SPAWN_IN;
  keys.forEach((key, i) => {
    const z = b.after(key) as Obj;
    const s = start + VIDEO.rowAppear + i * VIDEO.rowStagger;
    const dur = start + VIDEO.rowIn - s;
    b.add(key, 'alpha', s, 0, 0, 1, 'step', 'main');
    b.add(key, 'x', s, dur, bx + i * ROW_GAP, z.x, 'outQuad', 'main');
    b.add(key, 'scale', s, c.peak, z.scale * VIDEO.rowFrom, z.scale * c.size, 'outQuad', 'main');
    b.add(key, 'scale', s + c.hold, c.down - c.hold, z.scale * c.size, z.scale, 'inOutQuad', 'main');
    b.add(key, 'lift', s, c.peak, z.lift, z.lift + c.height, 'outQuad', 'main');
    b.add(key, 'lift', s + c.hold, c.down - c.hold, z.lift + c.height, z.lift + c.float, 'inOutQuad', 'main');
    b.add(key, 'lift', s + c.hover, c.land - c.hover, z.lift + c.float, z.lift, 'inOutQuad', 'main');
    const turn = SPAWN_IN_TURN[z.id % SPAWN_IN_TURN.length] ?? [];
    keyed(b, key, 'tilt', s, turn, 1, 'main');
    keyed(b, key, 'roll', s, turn, 2, 'main');
    if (z.tier > 0) b.add(key, 'tier', s + c.flag, 0, 0, z.tier, 'step', 'main');
  });
}

/** The gap of the compact line new offers start in: 67.5 px of 1920 at the row's depth (88 px a unit). */
const ROW_GAP = 0.77;

/**
 * The card of the step changed its id on the way (a tavern spell bought into the hand, a card played from the hand
 * as a new entity): the old object (same card, matching `from`) flies to the new one's place and hands over.
 */
function handOver(b: Builder, actor: string, from: (o: Obj) => boolean, flight: number, total: number): void {
  const z = b.after(actor) as Obj;
  const src = goneKeys(b, (o) => o.cardId === z.cardId && from(o))[0];
  if (!src) return;
  const a = b.before(src) as Obj;
  // Picked up, it is the card it becomes (a tavern spell's token is a card render in flight, recording 34.4 s).
  if (a.kind !== z.kind) b.add(src, 'kind', 0, 0, a.kind, z.kind, 'step', 'main');
  b.add(src, 'x', 0, flight, a.x, z.x, 'inOutQuad', 'main');
  b.add(src, 'y', 0, flight, a.y, z.y, 'inOutQuad', 'main');
  b.add(src, 'z', 0, flight, a.z, z.z, 'inOutQuad', 'main');
  b.add(src, 'scale', 0, flight, a.scale, z.scale, 'inOutQuad', 'main');
  b.add(src, 'rot', 0, flight, a.rot, z.rot, 'inOutQuad', 'main');
  b.add(src, 'lift', 0, flight, 0, 0.4, 'outQuad', 'main');
  b.add(src, 'alpha', flight - 1, 1, 1, 0, 'linear', 'main');
  b.add(actor, 'alpha', flight, 0, 0, 1, 'step', 'main');
  b.add(actor, 'lift', flight, total - flight, 0.4, 0, 'outQuad', 'main');
}

function choreoTavern(b: Builder, step: BgStep, kind: StepKind, t: Times, visible = 1): void {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  switch (kind) {
    case 'Pass':
    case 'Receive':
      transfer(b, actor, kind, visible);
      break;
    case 'Buy': {
      if (actor && b.before(actor) && b.after(actor)) {
        // A frozen one breaks out of its ice as it leaves the row.
        if (b.before(actor)?.frozen && !b.after(actor)?.frozen) b.add(actor, 'frozen', 0, 0, true, false, 'step', 'main');
        b.travel(actor, 0, PART.buyFlight, 'inOutQuad', 'main', ['x', 'y', 'z', 'scale', 'rot']);
        // The bought minion flies as its card (recording 34.4 s), not as the minion it was in Bob's row.
        b.add(actor, 'kind', 0, 0, (b.before(actor) as Obj).kind, (b.after(actor) as Obj).kind, 'step', 'main');
        b.add(actor, 'lift', 0, PART.buyFlight, 0, 0.4, 'outQuad', 'main');
        b.add(actor, 'lift', PART.buyFlight, KIND_MS.Buy - PART.buyFlight, 0.4, 0, 'outQuad', 'main');
      } else if (actor && b.after(actor)) {
        // A card that gets a new id in the hand (tavern spells): the offer flies there, the hand card takes over.
        handOver(b, actor, (o) => o.side === 'B', PART.buyFlight, KIND_MS.Buy);
      }
      b.global('gold', PART.buyFlight, 'main');
      break;
    }
    case 'Sell': {
      // `Bacon_Sell_Impact_MinionAnim` (`supers.sell`, P2g): the sold minion is hidden at once and its coins burst
      // where it stood (fx `sell`); no flight to Bob (the drag is the player's hand). The coin of `coins.sell` flies to
      // our hero in 0.3 s and the gold changes as it lands.
      if (actor && b.before(actor) && !b.after(actor)) b.add(actor, 'alpha', 0, 0, 1, 0, 'step', 'main');
      t.shift = 0;
      b.global('gold', PART.sellCoin, 'main');
      break;
    }
    case 'Play': {
      const a = actor ? b.before(actor) : undefined;
      const z = actor ? b.after(actor) : undefined;
      if (actor && a && z) {
        // Hand -> slot: over the slot, up, down as the minion (`PLAY_OUT`).
        for (const p of ['x', 'z', 'y', 'rot', 'scale'] as const) b.add(actor, p, 0, PART.playFlight, a[p], z[p], 'outQuad', 'main');
        if (z.kind === 'minion') {
          playOut(b, actor, a, z);
          t.land = PLAY_OUT.land;
        } else {
          b.add(actor, 'lift', 0, PART.playFlight, 0, 1, 'outQuad', 'main');
          b.add(actor, 'lift', PART.playFlight, PART.playLand, 1, 0, 'inQuad', 'main');
          b.add(actor, 'kind', PART.playFlight, 0, a.kind, z.kind, 'step', 'main');
        }
      } else if (actor && !a && z) {
        handOver(b, actor, (o) => o.kind === 'hand', PART.playFlight, KIND_MS.Play);
      } else if (actor && a && !z) {
        // A spell: to the middle of the table, rising in its glow, hidden as its rays burst (`Card_Hand_Coin_SummonOut`,
        // spell type 161; `fx/track.ts` plays the effect along the lane `cast`).
        b.add(actor, 'x', 0, PART.playFlight, a.x, FRIENDLY_PLAY.center[0], 'outQuad', 'main');
        b.add(actor, 'z', 0, PART.playFlight, a.z, FRIENDLY_PLAY.center[2] + 0.6, 'outQuad', 'main');
        b.add(actor, 'rot', 0, PART.playFlight, a.rot, 0, 'outQuad', 'main');
        b.add(actor, 'lift', 0, CAST.rise, a.lift, a.lift + CAST.lift, 'outQuad', 'cast');
        b.add(actor, 'alpha', CAST.out, 0, a.alpha, 0, 'step', 'cast');
      }
      if (target && target !== actor) {
        t.impact = Math.max(PART.playImpact, t.land);
        b.bump(target, 'flash', t.impact, PART.flash, 1, 'impact');
      }
      break;
    }
    case 'Refresh': {
      for (const key of goneKeys(b, (o) => o.side === 'B')) b.leave(key, 0, VIDEO.rowOut, 0, 'leave');
      fromBob(b, newKeys(b, ROW_KINDS, 'B'), 0);
      b.bump('btn:refresh', 'pop', 0, KIND_MS.Refresh, 0.6, 'flash');
      b.global('gold', 0, 'main');
      break;
    }
    case 'Upgrade': {
      flipUpgrade(b);
      const half = KIND_MS.Upgrade / 2;
      if (b.before('bob') && b.after('bob')) {
        b.add('bob', 'tier', half, 0, (b.before('bob') as Obj).tier, (b.after('bob') as Obj).tier, 'step', 'main');
      }
      b.global('tier', half, 'main');
      b.global('gold', half, 'main');
      break;
    }
    case 'Freeze': {
      b.bump('btn:freeze', 'pop', 0, PART.flash, 0.6, 'flash');
      for (const o of Object.values(b.next.objects)) {
        const a = b.before(o.key);
        if (a && a.frozen !== o.frozen) {
          b.add(o.key, 'frozen', KIND_MS.Freeze / 2, 0, a.frozen, o.frozen, 'step', 'main');
          b.bump(o.key, 'flash', 0, KIND_MS.Freeze, 0.8, 'main');
        }
      }
      break;
    }
    case 'Move': {
      if (actor && b.before(actor) && b.after(actor)) {
        b.bump(actor, 'lift', 0, KIND_MS.Move, 0.5, 'main');
        b.travel(actor, 0, KIND_MS.Move, 'inOutQuad', 'main', ['x']);
      }
      t.shift = 0;
      break;
    }
    case 'HeroPower':
    case 'Use': {
      if (actor) {
        b.bump(actor, 'flash', 0, PART.flash, 1, 'flash');
        b.bump(actor, 'pop', 0, PART.flash, 0.5, 'flash');
        const a = b.before(actor);
        const z = b.after(actor);
        if (a && z && a.used !== z.used) b.add(actor, 'used', PART.flash / 2, 0, a.used, z.used, 'step', 'main');
      }
      if (target && target !== actor) b.bump(target, 'flash', PART.powerImpact, KIND_MS[kind] - PART.powerImpact, 1, 'impact');
      t.impact = PART.powerImpact;
      break;
    }
    case 'Trigger': {
      if (actor) {
        b.bump(actor, 'flash', 0, PART.flash, 1, 'flash');
      }
      t.impact = PART.flash;
      break;
    }
    case 'TurnStart': {
      // The table turns over in 0.13 s, then Bob hands out his row. After the hero choice the game first brings our
      // hero into its socket in the dark: the table lights up 1.3 s after the pick (P4h, recording 7.6 -> 8.9).
      const intro = Object.keys(b.prev.objects).some((k) => roleOf(k) === 'hero' && !(k in b.next.objects)) ? SCREEN_MS.intro.light : 0;
      // The whole table turns (`VIDEO.boardSwap`, `boardFade`): the combat's objects stand whole until the swap and fade
      // with it over the tavern, whose Bob and buttons stand whole under it (QA P4l Q6: Bob over the leaving opponent;
      // a fade of Bob would show his socket's orange plate, QA P4k). The opponent's medallion goes with its table, never
      // over Bob (review P4k m2).
      const swap = intro + VIDEO.boardSwap;
      for (const key of goneKeys(b, (o) => o.side === 'O' || o.key === KEYS.deity('O'))) b.leave(key, swap, 0, 0, 'leave');
      b.global('board', swap, 'board');
      b.global('phase', swap, 'board');
      for (const key of ['bob', 'btn:upgrade', 'btn:refresh', 'btn:freeze', 'portal']) {
        if (b.after(key) && !b.before(key)) b.enter(key, swap, 0, 0, 'main');
      }
      fromBob(b, newKeys(b, ROW_KINDS, 'B'), intro + VIDEO.boardTurn);
      b.global('gold', swap, 'main');
      b.global('tier', swap, 'main');
      restorePowers(b, swap);
      t.enter = swap;
      break;
    }
    case 'Choice':
      // What the pick gives comes after it (the hand card and the trinket: `discoverIn`). A choice at a turn's start holds
      // Bob's row back: he hands it out as he does at any start.
      if (frame.choice?.kind === 'HERO') break;
      t.shift = t.enter = SCREEN_MS.discoverPick;
      for (const key of goneKeys(b, (o) => o.kind === 'heroPower')) b.leave(key, t.enter, 0, 0, 'leave');
      fromBob(b, newKeys(b, ROW_KINDS, 'B'), t.enter);
      break;
    default:
      break;
  }
}

function choreoCombat(b: Builder, step: BgStep, kind: StepKind, t: Times, heroHitBefore: boolean, stars: boolean, strike?: Strike): void {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  switch (kind) {
    case 'CombatStart': {
      // The table turns over in 0.13 s with the opponent already on it, as a whole (`VIDEO.boardSwap`, `boardFade`):
      // Bob's row and the buttons stand whole until the swap and fade with the tavern over the combat, whose opponent
      // and its medallion (review P4k m2) stand whole under it. The first attack waits 0.48 s.
      const swap = VIDEO.boardSwap;
      for (const key of goneKeys(b, (o) => o.side === 'B' || o.kind === 'bob' || o.kind === 'button' || o.kind === 'portal')) {
        b.leave(key, swap, 0, 0, 'leave');
      }
      b.global('board', swap, 'board');
      b.global('phase', swap, 'board');
      b.global('glow', swap, 'board');
      for (const o of Object.values(b.next.objects)) {
        if (o.key in b.prev.objects) continue;
        const theirs = o.side === 'O' && (o.kind === 'hero' || o.kind === 'heroPower' || ROW_KINDS.has(o.kind));
        if (theirs || o.key === KEYS.deity('O')) b.enter(o.key, swap, 0, 0, 'main');
      }
      t.enter = swap;
      break;
    }
    case 'Attack': {
      if (actor && target) {
        const hero = b.start(actor)?.kind === 'hero';
        t.impact = attack(b, actor, target, hero);
        // The attacking hero shows its attack on its gem (recording 1136-1165: "3").
        const damage = hits(b, step.changes).get(target) ?? 0;
        if (hero && damage > 0) heroGem(b, actor, 0, damage, 0, t.impact + CLIENT.heroMoveBack);
      } else {
        t.impact = PART.attackImpact;
      }
      break;
    }
    case 'Trigger': {
      if (actor) {
        b.bump(actor, 'flash', 0, PART.flash, 1, 'flash');
      }
      t.impact = PART.flash;
      break;
    }
    case 'CombatEnd': {
      const won = frame.result === 'WIN';
      const lost = frame.result === 'LOSS';
      const amount = won ? frame.dealt : lost ? frame.taken : 0;
      const ours = Object.values(b.prev.objects).find((o) => o.kind === 'hero' && o.side === 'L');
      const theirs = Object.values(b.prev.objects).find((o) => o.kind === 'hero' && o.side === 'O');
      // After the hero's own Attack step the hit has been shown: one hit, as in the game.
      if (amount > 0 && ours && theirs && !heroHitBefore) {
        const [hitter, hit] = won ? [ours.key, theirs.key] : [theirs.key, ours.key];
        // The winner's survivors' stars fly to its hero first (K3b, fx lane): the hero rises after them.
        const lead = stars ? endRoundLead(roundSurvivors(b.prev, won).length) : 0;
        let impact: number;
        if (strike) {
          // A finisher: the hero stays in its place and the effect flies from it.
          impact = lead + strike.damageAt;
          t.lead = impact - PART.heroImpact;
          t.strike = { ...strike, start: lead };
        } else {
          const from = b.tracks.length;
          impact = attack(b, hitter, hit, true) + lead;
          for (let k = from; k < b.tracks.length; k++) (b.tracks[k] as Track).start += lead;
          t.lead = lead;
        }
        heroGem(b, hitter, won ? b.prev.tier : tierOf(b, theirs.cardId), amount, stars ? lead - VIDEO.burstFade : 0, impact + CLIENT.heroMoveBack);
        splat(b, hit, impact + VIDEO.heroSplat, amount);
        t.impact = impact;
      } else {
        t.impact = null;
      }
      // A hero the hit knocks out (gone from the next snapshot): it stands until its crater opens, then the actor is
      // hidden with its splat (`Card_Play_Hero_EndGame_Lose_Impact` State 3; video 879.733 -> 880.183); the table stays
      // while the debris fly (`ownLength`).
      const knocked = amount > 0 ? (won ? theirs : ours) : undefined;
      if (knocked && !b.after(knocked.key)) {
        const crack = Math.max((t.impact ?? HIT_BEFORE) + VIDEO.heroCrater, 0);
        b.add(knocked.key, 'alpha', crack, 0, 1, 0, 'step', 'crater');
        b.add(knocked.key, 'splat', crack, 0, 1, 0, 'step', 'crater');
        // Its socket shows the back plate from then on, and only its (QA P4i Q1).
        b.global('crater', crack, 'crater');
        t.knocked = true;
      }
      break;
    }
    default:
      break;
  }
}

/**
 * A triple made in the step (copies of a card gone, its golden card new in our hand): each copy flies to
 * `CenterPoint` and is hidden there, the golden card comes from there to its slot (`TRIPLE`, P2g data; lane `triple`).
 * The normal card is the one cards.json makes golden (95 minions of 37.2 have a `TB_BaconUps_*`), else the id without
 * `_G` (review P4h m2).
 */
function triples(b: Builder, normalOf: ((golden: string) => string | null) | undefined): void {
  for (const z of Object.values(b.next.objects)) {
    if (z.kind !== 'hand' || !z.golden || z.key in b.prev.objects) continue;
    const base = normalOf?.(z.cardId) ?? (z.cardId.endsWith('_G') ? z.cardId.slice(0, -2) : null);
    const copies = goneKeys(b, (o) => !o.golden && o.cardId === base && (o.side === 'L' || o.side === 'B') && !b.has(o.key, 'alpha'));
    if (copies.length < 2) continue;
    // Discover records the pick and its merge in one step. The choices occupy CenterPoint for the entire
    // snapshot. Resolve in the hand after the pick so neither the copies nor the rays cover the offers.
    const choice = Object.values(b.next.objects).some(o => o.kind === 'choice' && o.used && o.cardId === base);
    const start = choice ? SCREEN_MS.discoverPick : 0;
    const center = choice ? [z.x, z.y, z.z] as const : TRIPLE.center;
    const gone = start + TRIPLE.gone;
    for (const key of copies) {
      const a = b.before(key) as Obj;
      b.add(key, 'x', start, TRIPLE.fly, a.x, center[0], 'linear', 'triple');
      b.add(key, 'y', start, TRIPLE.fly, a.y, center[1], 'linear', 'triple');
      b.add(key, 'z', start, TRIPLE.fly, a.z, center[2], 'linear', 'triple');
      if (a.rot !== 0) b.add(key, 'rot', start, TRIPLE.turn, a.rot, 0, 'linear', 'triple');
      b.add(key, 'alpha', gone, 0, 1, 0, 'step', 'triple');
    }
    b.add(z.key, 'alpha', 0, 0, 0, 0, 'step', 'triple');
    b.add(z.key, 'alpha', gone, 0, 0, 1, 'step', 'triple');
    b.add(z.key, 'x', gone, TRIPLE.spawn, center[0], z.x, 'linear', 'triple');
    b.add(z.key, 'y', gone, TRIPLE.spawn, center[1], z.y, 'linear', 'triple');
    b.add(z.key, 'z', gone, TRIPLE.spawn, center[2], z.z, 'linear', 'triple');
    b.bump(z.key, 'flash', gone, TRIPLE.spawn, 0.38, 'triple');
  }
}

/**
 * The step's own length: the hero's attack and a combat end right after it share `VIDEO.heroAfter`; the tie of
 * CombatEnd is shorter (design §П1).
 */
function ownLength(step: BgStep, heroAttack: boolean, heroHitBefore: boolean, lead: number, knocked: boolean): number {
  const { frame } = step;
  if (frame.kind === 'Attack' && heroAttack) return PART.heroImpact + PART.heroAttackAfter;
  if (frame.kind !== 'CombatEnd') return KIND_MS[frame.kind];
  const amount = frame.result === 'WIN' ? frame.dealt : frame.result === 'LOSS' ? frame.taken : 0;
  if (amount <= 0) return PART.tie;
  // A knocked-out hero's debris fly longer than the table stays after a hit (881.15 against 20.0 s).
  const more = knocked ? VIDEO.heroKnockedOut - VIDEO.heroAfter : 0;
  return (heroHitBefore ? PART.afterHeroAttack : KIND_MS.CombatEnd + lead) + more;
}

/** The step freezes a minion (the frost nova plays: `fx/track.ts`), not only thaws. */
function freezes(b: Builder): boolean {
  return Object.values(b.next.objects).some((o) => o.kind === 'minion' && o.frozen && b.prev.objects[o.key]?.frozen === false);
}

/** In a combat end after the hero's own Attack step: where its impact was, ms before the combat end. */
const HIT_BEFORE = -(PART.heroAttackAfter + PAUSE);

/** Steps of a combat after its start: they take over the splats and shields still running at the step before. */
export function receives(step: BgStep): boolean {
  const k = step.frame.kind;
  return k !== 'CombatStart' && (step.frame.phase === 'Combat' || k === 'CombatEnd');
}

/**
 * What a step takes over of the `carry` of the one played right before: all of it in the same combat; the changes of a
 * look in a tavern too (a taunt grows for 2 s, a tavern step is shorter); nothing where the table turns.
 */
export function taken(step: BgStep, carry: readonly Track[]): readonly Track[] {
  if (carry.length === 0 || receives(step)) return carry;
  return step.frame.kind === 'CombatStart' || step.frame.kind === 'TurnStart' ? [] : carry.filter(isLook);
}

/** The hero attacked in `before`, the step before `prev`'s scene was taken (one hit at the combat's end). */
function heroAttacked(before: BgStep | undefined, prev: SceneState): boolean {
  if (before?.frame.kind !== 'Attack') return false;
  const key = keyOf(before.frame.actor?.id);
  return key !== null && prev.objects[key]?.kind === 'hero';
}

/**
 * The step's length and its tracks: lingering lanes do not lengthen it; at its end they switch to the snapshot and
 * what is left of them goes to `carry`, timed from this step's end. A field the step moves itself (any lane) drops
 * what was carried into it from that moment, holds the carried value until then and hands nothing carried on.
 */
export function settle(b: Builder, own: number): { tracks: Track[]; duration: number; carry: Track[] } {
  const end = b.tracks.reduce((m, tr) => (LINGER.has(tr.lane) ? m : Math.max(m, tr.start + tr.dur)), own);
  const duration = end + PAUSE;
  const ownStart = new Map<string, number>();
  for (const tr of b.tracks) {
    if (b.carried.has(tr)) continue;
    const id = `${tr.key}|${tr.prop}`;
    ownStart.set(id, Math.min(ownStart.get(id) ?? Infinity, tr.start));
  }
  const tracks: Track[] = [];
  const groups = new Map<string, Track[]>();
  for (const tr of b.tracks) {
    if (!LINGER.has(tr.lane)) {
      tracks.push(tr);
      continue;
    }
    const id = `${tr.key}|${tr.prop}`;
    const group = groups.get(id);
    if (group) group.push(tr);
    else groups.set(id, [tr]);
  }
  const carry: Track[] = [];
  for (const [id, group] of groups) {
    const cut = ownStart.get(id) ?? Infinity;
    const carried = group.filter((tr) => b.carried.has(tr)).sort((x, y) => x.start - y.start);
    const list = group.filter((tr) => !(b.carried.has(tr) && tr.start >= cut)).sort((x, y) => x.start - y.start);
    const first = list[0] ?? carried[0];
    if (!first) continue;
    const { key, prop, lane } = first;
    // The carried value up to the step's own first track (a later carried track that set it is gone).
    if (carried.length > 0 && cut < Infinity && (list[0]?.start ?? Infinity) >= cut) {
      const held = evaluate(carried, cut);
      list.unshift({ key, prop, start: Math.min(0, carried[0]?.start ?? 0), dur: 0, from: held, to: held, ease: 'step', lane: 'carry' });
    }
    if (list.every((tr) => tr.start + tr.dur <= duration)) {
      tracks.push(...list);
      continue;
    }
    const at = evaluate(list, duration);
    const after = b.next.objects[key] as unknown as Record<string, Val> | undefined;
    tracks.push(...list.filter((tr) => tr.start < duration));
    tracks.push({ key, prop, start: duration, dur: 0, from: at, to: after?.[prop] ?? at, ease: 'step', lane });
    if (!after) continue;
    for (const tr of list) {
      if (tr.start + tr.dur > duration && !(cut < Infinity && b.carried.has(tr))) carry.push({ ...tr, start: tr.start - duration, lane: 'carry' });
    }
  }
  return { tracks, duration, carry };
}

export function choreograph(prev: SceneState, step: BgStep, next: SceneState, ctx: StepContext = {}): Timeline {
  const kind = step.frame.kind;
  const b = new Builder(prev, next);
  if (ctx.carry) {
    for (const tr of taken(step, ctx.carry)) {
      if (!(tr.key in prev.objects)) continue;
      b.tracks.push(tr);
      b.carried.add(tr);
    }
  }
  const times: Times = { impact: null, shift: 0, enter: 0, lead: 0, knocked: false, land: 0 };
  if (step.frame.cards.some(c => c.side === 'P') || ctx.before?.frame.cards.some(c => c.side === 'P')) {
    swapRows(b);
  }
  const heroHitBefore = kind === 'CombatEnd' && heroAttacked(ctx.before, prev);
  const actorKey = keyOf(step.frame.actor?.id);
  const heroAttack = kind === 'Attack' && actorKey !== null && b.start(actorKey)?.kind === 'hero';
  if (kind === 'Attack' || (kind === 'CombatEnd' && !heroHitBefore)) fadeCarried(b);
  if (step.frame.phase === 'Combat' || kind === 'CombatStart' || kind === 'CombatEnd') choreoCombat(b, step, kind, times, heroHitBefore, ctx.stars !== false, ctx.strike);
  else choreoTavern(b, step, kind, times, ctx.visible);
  // The hero choice, the offered cards, the end screen and the combat table's corners (screens/).
  choreoScreens(b, step);
  if (step.frame.phase !== 'Combat') triples(b, ctx.normalOf);

  // Damage numbers and popped shields from the impact (or the action's end). A freeze the table turns after holds its
  // wipe to its end (the turn would cut it at +549: QA P4l; the tail plays on in a later tavern step anyway).
  const wipe = kind === 'Freeze' && ctx.turnsNext === true && freezes(b) ? VIDEO.freezeWipe - PAUSE : 0;
  const own = Math.max(ownLength(step, heroAttack, heroHitBefore, times.lead, times.knocked), wipe, times.land);
  // A new turn and the start of combat carry the clean-up of the step before (healed copies, the hero's damage
  // already shown at the combat's end): their numbers switch when the table changes, without splats or pulses.
  const quiet = kind === 'TurnStart' || kind === 'CombatStart';
  const impact = times.impact ?? (kind === 'Deaths' ? 0 : quiet ? times.enter : own);
  if (kind !== 'CombatEnd' && !quiet) {
    splats(b, impact, step.changes);
    shields(b, impact);
  }

  // Deaths: cards of the previous scene that died in this step; in a Deaths step they stand until 1 s after the
  // impact of the attack before.
  const died = ids(step.changes, 'die');
  const dying = new Set(step.frame.cards.filter((c) => c.dying).map((c) => c.id));
  const dead = goneKeys(b, (o) => died.has(o.id) || dying.has(o.id)).filter((k) => !b.touched.has(`${k}|alpha`));
  const deathStart = kind === 'Deaths' ? PART.deathHold : impact;
  const afterDeath = deaths(b, deathStart, dead);

  // Summons: new minions of a row that no step animation took.
  const shown = ids(step.changes, 'show');
  const summoned = newKeys(b, new Set(['minion'])).filter((k) => {
    const o = b.after(k) as Obj;
    return shown.has(o.id) && (o.side === 'L' || o.side === 'O' || o.side === 'P') && !b.touched.has(`${k}|alpha`);
  });
  // A deathrattle's summon comes a moment after its minion vanished, and the next attack keeps its time (frames 945 ->
  // 958 -> 1022): the spell's hold is that much shorter.
  const afterDeaths = dead.length > 0;
  const summonStart = afterDeaths ? afterDeath + VIDEO.summonAfterDeath : Math.max(impact, times.enter);
  const hold = afterDeaths ? CLIENT.summonIn - VIDEO.summonAfterDeath : CLIENT.summonIn;
  const afterSummon = summons(b, summonStart, step.frame.phase === 'Combat' || kind === 'Play' ? summoned : [], hold);
  // A shop effect can replace a normal minion with a newly numbered golden one (Use, not a Play).
  // Let the old body disappear first. Do not light rows restored at a phase change.
  if (step.frame.phase === 'Shop' && (kind === 'Use' || kind === 'HeroPower' || kind === 'Trigger')) {
    for (const key of summoned) {
      const card = b.after(key);
      if (card?.side !== 'L' || !card.golden) continue;
      const at = Math.max(impact, afterDeath);
      b.enter(key, at, PART.appear, 0, 'appear');
      b.bump(key, 'summon', at, PART.pulse, 0.7, 'pulse');
      b.bump(key, 'pop', at, PART.pulse, 0.6, 'pulse');
    }
  }

  // Neighbours close up after deaths (and open a slot for a summon), or move with the step's action.
  const shiftAt = dead.length > 0 ? afterDeath : summoned.length > 0 ? summonStart : times.shift;
  // The rows and the hand take the client's time (`SLIDE`); the step waits for the first `PART.shift` of it (82 % of the
  // way), the rest goes on into the next step of a combat, or is done by the end of a tavern step (`fitSlides`).
  let held = 0;
  for (const [key, a] of Object.entries(prev.objects)) {
    const z = next.objects[key];
    if (!z) continue;
    const leader = a.kind === 'leader';
    const slide = slideOf(z);
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) {
      if (a[p] === z[p] || b.has(key, p)) continue;
      if (leader) {
        // Across the column it only pops out and in, whatever its place does.
        const pop = p === 'x';
        b.add(key, p, 0, pop ? TILE_POP : PART.leaders, a[p], z[p], pop ? 'linear' : 'outExpo', 'leaders');
      } else if (slide === null) b.add(key, p, shiftAt, PART.shift, a[p], z[p], 'outExpo', 'shift');
      else {
        const on = [...b.carried].filter((tr) => tr.key === key && tr.prop === p).sort((u, v) => u.start - v.start);
        b.add(key, p, shiftAt, slide, on.length > 0 ? evaluate(on, shiftAt) : a[p], z[p], 'outExpo', 'slide');
        held = shiftAt + PART.shift;
      }
    }
  }

  // Numbers: a hit card's health changes at the impact; buffs pulse after summons; anything else switches there.
  const hit = hits(b, step.changes);
  // A minion's health gem jumps with its new number; a hero's does not (recording 1154).
  for (const key of hit.keys()) if (!quiet && b.before(key)?.kind === 'minion') b.bump(key, 'hurt', impact, VIDEO.hurt, 1, 'impact');
  const pulseAt = Math.max(afterSummon, dead.length > 0 ? afterDeath : 0, impact);
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (!a) continue;
    let grew = false;
    for (const p of STEP_PROPS) {
      if (a[p] === z[p] || b.has(key, p)) continue;
      const damage = hit.has(key) && (p === 'health' || p === 'healthTone' || p === 'armor');
      const at = damage ? impact : pulseAt;
      const lane: Lane = damage ? 'damage' : 'stat';
      b.add(key, p, at, 0, a[p], z[p], 'step', lane);
      if ((p === 'attack' || p === 'health') && (z[p]) > (a[p])) grew = true;
    }
    for (const p of NUM_PROPS) {
      if (a[p] !== z[p] && !b.has(key, p)) b.add(key, p, pulseAt, PART.shift, a[p], z[p], 'outQuad', 'stat');
    }
    const gilded = a.kind === 'minion' && z.kind === 'minion' && !a.golden && z.golden;
    if (gilded && !quiet) b.bump(key, 'summon', pulseAt, PART.pulse, 0.7, 'pulse');
    if ((grew || gilded) && !quiet) {
      // After the object's own bumps (a trigger's source is often the buffed card itself).
      const own = b.tracks.filter((tr) => tr.key === key && (tr.prop === 'pop' || tr.prop === 'flash'));
      const at = own.reduce((m, tr) => Math.max(m, tr.start + tr.dur), pulseAt);
      // The card itself does not jump at a buff (`effect:buff` moves nothing), only as it turns golden.
      if (gilded) b.bump(key, 'pop', at, PART.pulse, 0.6, 'pulse');
      b.bump(key, 'flash', at, PART.pulse, 0.7, 'pulse');
    }
  }

  // A table that turns shows its cards as they are: nothing comes or goes on them.
  if (!quiet) lookTurns(b);
  ringBadge(b);
  const played = kind === 'Play' && actorKey !== null ? b.after(actorKey) : undefined;
  if (played?.kind === 'minion' && ctx.cries?.(played.cardId)) battlecry(b, played.key, times.land, times.impact ?? times.land);

  // Whatever is left: objects that leave or enter without an animation of their own.
  for (const key of goneKeys(b, () => true)) {
    if (!b.has(key, 'alpha')) {
      const o = prev.objects[key] as Obj;
      const lane: Lane = o.kind === 'choice' ? 'choice' : 'leave';
      b.leave(key, 0, o.kind === 'choice' ? PART.choiceLeave : PART.fade, 0, lane);
    }
  }
  for (const o of Object.values(next.objects)) {
    if (o.key in prev.objects || b.has(o.key, 'alpha')) continue;
    if (o.kind === 'leader') showTile(b, o.key, times.enter);
    else b.enter(o.key, times.enter, PART.appear, 0, 'appear');
  }
  for (const p of ['board', 'phase', 'gold', 'maxGold', 'tier', 'place', 'glow'] as const) {
    if (!b.has('', p)) b.global(p, p === 'board' || p === 'phase' ? 0 : pulseAt, 'stat');
  }
  // A knocked-out socket keeps its plate while its table stands.
  if (!b.has('', 'crater')) b.global('crater', b.tracks.find((tr) => tr.key === '' && tr.prop === 'board')?.start ?? 0, 'board');

  // A step that only does its own action lasts exactly its table time (AC10).
  const settled = settle(b, Math.max(own, held));
  const { duration } = settled;
  const takenOver = step.frame.phase === 'Combat' || kind === 'CombatEnd';
  const tracks = takenOver ? settled.tracks : fitSlides(settled.tracks, duration);
  const carry = settled.carry;
  return { kind, prev, next, tracks, impact: times.impact, duration, carry, ...(times.strike && { strike: times.strike }) };
}

/**
 * The table before a turn tavern <-> combat over the one after, its objects whole: its opacity `ms` (at x1) after the
 * board changed in the step (`VIDEO.boardSwap`), 1 at the change and 0 from `VIDEO.boardFade` on; the speed divides it
 * as it divides the step.
 */
export function crossfadeAlpha(ms: number): number {
  return ms < 0 ? 0 : Math.max(0, 1 - ms / VIDEO.boardFade);
}

/** When the step changes the board (ms at x1), null when it does not. */
export function boardTurnAt(tl: Timeline): number | null {
  return tl.tracks.find((tr) => tr.key === '' && tr.prop === 'board')?.start ?? null;
}

/** Value of a field from its tracks at time `t` (tracks in start order; the last one started wins). */
export function evaluate(tracks: readonly Track[], t: number): Val {
  const first = tracks[0] as Track;
  if (t < first.start) return first.from;
  let cur = first;
  for (const tr of tracks) {
    if (tr.start <= t) cur = tr;
    else break;
  }
  if (t >= cur.start + cur.dur) return cur.to;
  if (typeof cur.from === 'number' && typeof cur.to === 'number' && cur.ease !== 'step') {
    return cur.from + (cur.to - cur.from) * ease(cur.ease, (t - cur.start) / cur.dur);
  }
  return cur.from;
}

interface Index {
  byKey: Map<string, Map<string, Track[]>>;
  ends: Map<string, number>;
  keys: string[];
}

const indexes = new WeakMap<Timeline, Index>();

function indexOf(tl: Timeline): Index {
  let idx = indexes.get(tl);
  if (idx) return idx;
  const byKey = new Map<string, Map<string, Track[]>>();
  const ends = new Map<string, number>();
  const sorted = [...tl.tracks].sort((a, b) => a.start - b.start);
  for (const tr of sorted) {
    let props = byKey.get(tr.key);
    if (!props) byKey.set(tr.key, (props = new Map<string, Track[]>()));
    const list = props.get(tr.prop);
    if (list) list.push(tr);
    else props.set(tr.prop, [tr]);
    ends.set(tr.key, Math.max(ends.get(tr.key) ?? 0, tr.start + tr.dur));
  }
  // An object that leaves is gone at the step's end at the latest, whatever its carried splat still had to run.
  for (const [key, end] of ends) if (!(key in tl.next.objects)) ends.set(key, Math.min(end, tl.duration));
  const keys = [...new Set([...Object.keys(tl.prev.objects), ...Object.keys(tl.next.objects)])];
  idx = { byKey, ends, keys };
  indexes.set(tl, idx);
  return idx;
}

/**
 * The scene at `t` ms (x1) into the step. `sceneAt(tl, tl.duration)` equals the snapshot after the step. `into`, a
 * state an earlier call returned for the same timeline, is written over: the frames of a step make no new objects
 * (review m7).
 */
export function sceneAt(tl: Timeline, t: number, into?: SceneState): SceneState {
  const { byKey, ends, keys } = indexOf(tl);
  const out: SceneState = into ?? { ...tl.next, objects: {} };
  const objects = out.objects;
  for (const key of keys) {
    const after = tl.next.objects[key];
    const base = after ?? tl.prev.objects[key];
    // An object that leaves stays until its last track ends.
    if (!base || (!after && t >= (ends.get(key) ?? 0))) {
      if (key in objects) Reflect.deleteProperty(objects, key);
      continue;
    }
    const props = byKey.get(key);
    if (!props) {
      objects[key] = base;
      continue;
    }
    let o = objects[key] as Record<string, Val | null> | undefined;
    if (!o) objects[key] = (o = { ...base } as unknown as Record<string, Val | null>) as unknown as Obj;
    for (const [prop, list] of props) o[prop] = evaluate(list, t);
  }
  const g = out as unknown as Record<string, Val>;
  g.phase = tl.next.phase;
  g.board = tl.next.board;
  g.gold = tl.next.gold;
  g.maxGold = tl.next.maxGold;
  g.tier = tl.next.tier;
  g.place = tl.next.place;
  g.glow = tl.next.glow;
  g.crater = tl.next.crater;
  const globals = byKey.get('');
  if (globals) for (const [prop, list] of globals) g[prop] = evaluate(list, t);
  return out;
}
