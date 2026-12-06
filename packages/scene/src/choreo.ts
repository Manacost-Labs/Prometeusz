import type { BgChange, BgStep, StepKind } from '@hearthpulse/hpr';
import { ease, type Ease } from './easing.ts';
import { FRIENDLY_PLAY, OPPOSING_HERO, type Vec3 } from './layout.ts';
import { NUM_PROPS, STEP_PROPS, type GlobalProp, type NumProp, type Obj, type SceneState, type StepProp } from './model.ts';
import { CLIENT, KIND_MS, PART, PAUSE } from './timings.ts';

// A step's animation is a set of tracks over the still scenes before and after it (design.md §П1, AC10, AC11):
// every track names one field of one object, so the scene at any time is a pure function of the timeline and the
// time, and the last track of every field ends on the value of the snapshot after the step.

export type Lane =
  | 'flash' | 'windup' | 'lunge' | 'impact' | 'damage' | 'shield' | 'death' | 'summon' | 'shift' | 'pulse' | 'stat'
  | 'main' | 'appear' | 'leave' | 'choice' | 'leaders' | 'board';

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

export interface Timeline {
  kind: StepKind;
  prev: SceneState;
  next: SceneState;
  tracks: readonly Track[];
  /** Time of the impact (attack, targeted play, power, trigger, hero hit), null when the step has none. */
  impact: number | null;
  /** End of the last track plus the pause; never shorter than the kind's own action plus the pause. */
  duration: number;
}

type Num = Extract<keyof Obj, NumProp>;

/** Tracks of one step under construction. */
class Builder {
  readonly tracks: Track[] = [];
  readonly touched = new Set<string>();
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
function keyOf(id: number | undefined): string | null {
  return id === undefined ? null : `c${id}`;
}

interface Times {
  /** When numbers of hit cards change and splats appear. */
  impact: number | null;
  /** Neighbours close up or open a slot. */
  shift: number;
  /** New objects without their own animation enter. */
  enter: number;
}

function center(o: Obj): Vec3 {
  return [o.x, o.y, o.z];
}

/** The attack: ready, move to the target, impact, the defender's recoil, the attacker's return. */
function attack(b: Builder, attacker: string, defender: string, hero: boolean): number {
  const a = b.before(attacker) ?? b.after(attacker);
  const d = b.before(defender) ?? b.after(defender);
  if (!a || !d) return CLIENT.readyAttack + CLIENT.moveToTarget;
  const ready = hero ? 230 : CLIENT.readyAttack;
  const impact = ready + CLIENT.moveToTarget;
  const back = hero ? PART.heroHit - impact : CLIENT.finishAttack;
  // `AllyInPlay_ReadyAttack`: rise 0.3007 and grow x1.14 (pop 1 = the clip's full grow).
  b.add(attacker, 'lift', 0, ready, 0, 0.3007, 'outQuad', 'windup');
  b.add(attacker, 'pop', 0, ready, 0, 1, 'outQuad', 'windup');
  // To the target: the attacker stops short of the defender's center (калибровать against a recording). It returns to
  // its slot after the step, which moves when a minion is summoned into its row during the attack.
  const from = center(a);
  const home = center(b.after(attacker) ?? a);
  const to = center(d);
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dz) || 1;
  const stop = Math.min(hero ? 1.6 : 1.0, len);
  const hitX = to[0] - (dx / len) * stop;
  const hitZ = to[2] - (dz / len) * stop;
  b.add(attacker, 'x', ready, CLIENT.moveToTarget, from[0], hitX, 'linear', 'lunge');
  b.add(attacker, 'z', ready, CLIENT.moveToTarget, from[2], hitZ, 'linear', 'lunge');
  b.add(attacker, 'x', impact, back, hitX, home[0], 'outExpo', 'main');
  b.add(attacker, 'z', impact, back, hitZ, home[2], 'outExpo', 'main');
  b.add(attacker, 'lift', impact, back, 0.3007, 0, 'inOutQuad', 'main');
  b.add(attacker, 'pop', impact, back, 1, 0, 'inOutQuad', 'main');
  // `AllyAttack_IMPACT_Hit` on the defender: up to y 0.36 and x1.15, back down.
  b.bump(defender, 'lift', impact, CLIENT.impactHit, 0.36, 'impact');
  b.bump(defender, 'shake', impact, CLIENT.impactHit, 1, 'impact');
  return impact;
}

function splats(b: Builder, at: number, changes: readonly BgChange[]): void {
  for (const [key, value] of hits(b, changes)) {
    b.add(key, 'splatValue', at, 0, 0, value, 'step', 'damage');
    b.add(key, 'splat', at, 100, 0, 1, 'outBack', 'damage');
    b.add(key, 'splat', at + PART.damageNumber - 200, 200, 1, 0, 'linear', 'damage');
    b.add(key, 'splatValue', at + PART.damageNumber, 0, value, 0, 'step', 'damage');
  }
}

function shields(b: Builder, at: number): void {
  for (const [key, a] of Object.entries(b.prev.objects)) {
    const z = b.after(key);
    if (z && a.shield === 1 && z.shield === 0) b.add(key, 'shield', at, CLIENT.shieldPop, 1, 0, 'inQuad', 'shield');
  }
}

/** Deaths: shake, the death clip (desaturate and vanish); returns when the dead are gone. */
function deaths(b: Builder, start: number, dead: readonly string[]): number {
  if (dead.length === 0) return start;
  for (const key of dead) {
    b.add(key, 'shake', start, PART.deathShake, 0, 1, 'linear', 'death');
    b.add(key, 'shake', start + PART.deathShake, CLIENT.death, 1, 0, 'linear', 'death');
    b.add(key, 'dissolve', start + PART.deathShake, CLIENT.death, 0, 1, 'linear', 'death');
    b.add(key, 'alpha', start + PART.deathShake, CLIENT.death, 1, 0, 'inQuad', 'death');
  }
  return start + PART.deathShake + CLIENT.death;
}

/** New minions in a row land in their slot (`AllyInPlaySpawn`: from y 3.2 onto the table). */
function summons(b: Builder, start: number, keys: readonly string[]): number {
  if (keys.length === 0) return start;
  for (const key of keys) b.enter(key, start, CLIENT.spawn, 3.2, 'summon');
  return start + CLIENT.spawn;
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
 * The card of the step changed its id on the way (a tavern spell bought into the hand, a card played from the hand
 * as a new entity): the old object (same card, matching `from`) flies to the new one's place and hands over.
 */
function handOver(b: Builder, actor: string, from: (o: Obj) => boolean, flight: number, total: number): void {
  const z = b.after(actor) as Obj;
  const src = goneKeys(b, (o) => o.cardId === z.cardId && from(o))[0];
  if (!src) return;
  const a = b.before(src) as Obj;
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

function choreoTavern(b: Builder, step: BgStep, kind: StepKind, t: Times): void {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  switch (kind) {
    case 'Buy': {
      if (actor && b.before(actor) && b.after(actor)) {
        b.travel(actor, 0, PART.buyFlight, 'inOutQuad', 'main', ['x', 'y', 'z', 'scale', 'rot']);
        b.add(actor, 'kind', PART.buyFlight, 0, (b.before(actor) as Obj).kind, (b.after(actor) as Obj).kind, 'step', 'main');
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
      if (actor && b.before(actor) && !b.after(actor)) {
        const a = b.before(actor) as Obj;
        b.add(actor, 'x', 0, PART.sellFlight, a.x, OPPOSING_HERO.center[0], 'inOutQuad', 'main');
        b.add(actor, 'z', 0, PART.sellFlight, a.z, OPPOSING_HERO.center[2], 'inOutQuad', 'main');
        b.add(actor, 'lift', 0, PART.sellFlight, 0, 0.8, 'outQuad', 'main');
        b.add(actor, 'scale', 0, PART.sellFlight, a.scale, a.scale * 0.5, 'inQuad', 'main');
        b.add(actor, 'alpha', PART.sellFlight - 150, 150, 1, 0, 'linear', 'main');
      }
      t.shift = 200;
      b.global('gold', PART.sellFlight, 'main');
      break;
    }
    case 'Play': {
      const a = actor ? b.before(actor) : undefined;
      const z = actor ? b.after(actor) : undefined;
      if (actor && a && z) {
        // Hand -> slot: fly above the slot, turn into the minion, land on the table.
        b.add(actor, 'x', 0, PART.playFlight, a.x, z.x, 'outQuad', 'main');
        b.add(actor, 'z', 0, PART.playFlight, a.z, z.z, 'outQuad', 'main');
        b.add(actor, 'y', 0, PART.playFlight, a.y, z.y, 'outQuad', 'main');
        b.add(actor, 'lift', 0, PART.playFlight, 0, 1, 'outQuad', 'main');
        b.add(actor, 'lift', PART.playFlight, PART.playLand, 1, 0, 'inQuad', 'main');
        b.add(actor, 'rot', 0, PART.playFlight, a.rot, z.rot, 'outQuad', 'main');
        b.add(actor, 'scale', 0, PART.playFlight, a.scale, z.scale, 'outQuad', 'main');
        b.add(actor, 'kind', PART.playFlight, 0, a.kind, z.kind, 'step', 'main');
      } else if (actor && !a && z) {
        handOver(b, actor, (o) => o.kind === 'hand', PART.playFlight, KIND_MS.Play);
      } else if (actor && a && !z) {
        // A spell: to the middle of the table, then it dissolves.
        b.add(actor, 'x', 0, PART.playFlight, a.x, FRIENDLY_PLAY.center[0], 'outQuad', 'main');
        b.add(actor, 'z', 0, PART.playFlight, a.z, FRIENDLY_PLAY.center[2] + 0.6, 'outQuad', 'main');
        b.add(actor, 'rot', 0, PART.playFlight, a.rot, 0, 'outQuad', 'main');
        b.add(actor, 'alpha', PART.playFlight, PART.playLand, 1, 0, 'linear', 'main');
      }
      if (target && target !== actor) {
        b.bump(target, 'flash', PART.playImpact, PART.flash, 1, 'impact');
        t.impact = PART.playImpact;
      }
      break;
    }
    case 'Refresh': {
      const gone = goneKeys(b, (o) => o.side === 'B');
      for (const key of gone) b.leave(key, 0, PART.refreshOut, 1, 'leave');
      newKeys(b, ROW_KINDS, 'B').forEach((key, i) => {
        const s = PART.refreshIn + i * PART.refreshStagger;
        b.enter(key, s, KIND_MS.Refresh - s, 1.5, 'main');
      });
      b.bump('btn:refresh', 'pop', 0, PART.flash, 0.6, 'flash');
      b.global('gold', 0, 'main');
      break;
    }
    case 'Upgrade': {
      b.bump('btn:upgrade', 'pop', 0, PART.flash, 0.6, 'flash');
      const half = KIND_MS.Upgrade / 2;
      if (b.before('bob') && b.after('bob')) {
        b.add('bob', 'tier', half, 0, (b.before('bob') as Obj).tier, (b.after('bob') as Obj).tier, 'step', 'main');
        b.bump('bob', 'flash', half, KIND_MS.Upgrade - half, 1, 'main');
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
        b.bump(actor, 'pop', 0, PART.flash, 0.5, 'flash');
      }
      t.impact = PART.flash;
      break;
    }
    case 'Choice': {
      newKeys(b, new Set(['choice']), undefined).forEach((key, i) => {
        b.enter(key, i * 40, PART.choiceIn - i * 40, 1.2, 'choice');
        b.add(key, 'scale', i * 40, PART.choiceIn - i * 40, 0.7, 1, 'outBack', 'choice');
        const z = b.after(key) as Obj;
        if (z.used) {
          b.add(key, 'used', PART.choiceIn, 0, false, true, 'step', 'choice');
          b.bump(key, 'pop', PART.choiceIn, KIND_MS.Choice - PART.choiceIn, 0.4, 'choice');
        }
      });
      break;
    }
    case 'TurnStart': {
      for (const key of goneKeys(b, (o) => o.side === 'O')) b.leave(key, 0, PART.refreshOut, 1, 'leave');
      b.global('board', PART.refreshOut, 'board');
      b.global('phase', PART.refreshOut, 'board');
      for (const key of ['bob', 'btn:upgrade', 'btn:refresh', 'btn:freeze']) {
        if (b.after(key) && !b.before(key)) b.enter(key, PART.refreshOut, KIND_MS.TurnStart - PART.refreshOut, key === 'bob' ? 1.5 : 0.6, 'main');
      }
      newKeys(b, ROW_KINDS, 'B').forEach((key, i) => {
        const s = PART.refreshOut + i * PART.refreshStagger;
        b.enter(key, s, KIND_MS.TurnStart - s, 1.5, 'main');
      });
      b.global('gold', PART.refreshOut, 'main');
      b.global('tier', PART.refreshOut, 'main');
      t.enter = PART.refreshOut;
      break;
    }
    default:
      break;
  }
}

function choreoCombat(b: Builder, step: BgStep, kind: StepKind, t: Times): void {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  switch (kind) {
    case 'CombatStart': {
      const out = KIND_MS.CombatStart * 0.4;
      for (const key of goneKeys(b, (o) => o.side === 'B' || o.kind === 'bob' || o.kind === 'button')) {
        b.leave(key, 0, out, 1, 'leave');
      }
      b.global('board', out, 'board');
      b.global('phase', out, 'board');
      for (const o of Object.values(b.next.objects)) {
        if (o.key in b.prev.objects || o.side !== 'O') continue;
        if (o.kind === 'hero' || o.kind === 'heroPower') b.enter(o.key, out, KIND_MS.CombatStart - out, 2, 'main');
      }
      newKeys(b, ROW_KINDS, 'O').forEach((key, i) => {
        const s = out + 50 + i * 30;
        b.enter(key, s, KIND_MS.CombatStart - s, 2, 'main');
      });
      t.enter = out;
      break;
    }
    case 'Attack': {
      if (actor && target) {
        const hero = b.start(actor)?.kind === 'hero';
        t.impact = attack(b, actor, target, hero);
      } else {
        t.impact = CLIENT.readyAttack + CLIENT.moveToTarget;
      }
      break;
    }
    case 'Trigger': {
      if (actor) {
        b.bump(actor, 'flash', 0, PART.flash, 1, 'flash');
        b.bump(actor, 'pop', 0, PART.flash, 0.5, 'flash');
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
      if (amount > 0 && ours && theirs) {
        const [hitter, hit] = won ? [ours.key, theirs.key] : [theirs.key, ours.key];
        const impact = attack(b, hitter, hit, true);
        b.add(hit, 'splatValue', impact, 0, 0, amount, 'step', 'damage');
        b.add(hit, 'splat', impact, 100, 0, 1, 'outBack', 'damage');
        b.add(hit, 'splat', impact + PART.heroNumber - 200, 200, 1, 0, 'linear', 'damage');
        b.add(hit, 'splatValue', impact + PART.heroNumber, 0, amount, 0, 'step', 'damage');
        t.impact = impact;
      } else {
        t.impact = null;
      }
      break;
    }
    default:
      break;
  }
}

/** The step's own length: the tie of CombatEnd is shorter (design §П1). */
function ownLength(step: BgStep): number {
  const { frame } = step;
  if (frame.kind !== 'CombatEnd') return KIND_MS[frame.kind];
  const amount = frame.result === 'WIN' ? frame.dealt : frame.result === 'LOSS' ? frame.taken : 0;
  return amount > 0 ? KIND_MS.CombatEnd : PART.tie;
}

/**
 * The tracks of a step from the scene before it to the scene after it, in the wave-1 order of AC11: the source's
 * flash, the step's action (lunge), the impact with damage numbers and popped shields, deaths, summons with the
 * neighbours closing up, and buffed numbers pulsing.
 */
export function choreograph(prev: SceneState, step: BgStep, next: SceneState): Timeline {
  const kind = step.frame.kind;
  const b = new Builder(prev, next);
  const times: Times = { impact: null, shift: 0, enter: 0 };
  if (step.frame.phase === 'Combat' || kind === 'CombatStart' || kind === 'CombatEnd') choreoCombat(b, step, kind, times);
  else choreoTavern(b, step, kind, times);

  // Damage numbers and popped shields from the impact (or the action's end).
  const own = ownLength(step);
  // A new turn and the start of combat carry the clean-up of the step before (healed copies, the hero's damage
  // already shown at the combat's end): their numbers switch when the table changes, without splats or pulses.
  const quiet = kind === 'TurnStart' || kind === 'CombatStart';
  const impact = times.impact ?? (kind === 'Deaths' ? 0 : quiet ? times.enter : own);
  if (kind !== 'CombatEnd' && !quiet) splats(b, impact, step.changes);
  shields(b, impact);

  // Deaths: cards of the previous scene that died in this step.
  const died = ids(step.changes, 'die');
  const dying = new Set(step.frame.cards.filter((c) => c.dying).map((c) => c.id));
  const dead = goneKeys(b, (o) => died.has(o.id) || dying.has(o.id)).filter((k) => !b.touched.has(`${k}|alpha`));
  const deathStart = kind === 'Deaths' ? 0 : impact;
  const afterDeath = deaths(b, deathStart, dead);

  // Summons: new minions of a row that no step animation took.
  const shown = ids(step.changes, 'show');
  const summoned = newKeys(b, new Set(['minion'])).filter((k) => {
    const o = b.after(k) as Obj;
    return shown.has(o.id) && (o.side === 'L' || o.side === 'O' || o.side === 'P') && !b.touched.has(`${k}|alpha`);
  });
  const summonStart = dead.length > 0 ? afterDeath : Math.max(impact, times.enter);
  const afterSummon = summons(b, summonStart, step.frame.phase === 'Combat' || kind === 'Play' ? summoned : []);

  // Neighbours close up after deaths (and open a slot for a summon), or move with the step's action.
  const shiftAt = dead.length > 0 ? afterDeath : summoned.length > 0 ? summonStart : times.shift;
  for (const [key, a] of Object.entries(prev.objects)) {
    const z = next.objects[key];
    if (!z) continue;
    const lane: Lane = a.kind === 'leader' ? 'leaders' : 'shift';
    const at = a.kind === 'leader' ? 0 : shiftAt;
    const dur = a.kind === 'leader' ? PART.leaders : PART.shift;
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) {
      if (a[p] !== z[p] && !b.has(key, p)) b.add(key, p, at, dur, a[p], z[p], 'outExpo', lane);
    }
  }

  // Numbers: a hit card's health changes at the impact; buffs pulse after summons; anything else switches there.
  const hit = hits(b, step.changes);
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
    if (grew && !quiet) {
      // After the object's own bumps (a trigger's source is often the buffed card itself).
      const own = b.tracks.filter((tr) => tr.key === key && (tr.prop === 'pop' || tr.prop === 'flash'));
      const at = own.reduce((m, tr) => Math.max(m, tr.start + tr.dur), pulseAt);
      b.bump(key, 'pop', at, PART.pulse, 0.6, 'pulse');
      b.bump(key, 'flash', at, PART.pulse, 0.7, 'pulse');
    }
  }

  // Whatever is left: objects that leave or enter without an animation of their own.
  for (const key of goneKeys(b, () => true)) {
    if (!b.has(key, 'alpha')) {
      const o = prev.objects[key] as Obj;
      const lane: Lane = o.kind === 'choice' ? 'choice' : 'leave';
      b.leave(key, 0, o.kind === 'choice' ? PART.choiceLeave : PART.fade, 0, lane);
    }
  }
  for (const o of Object.values(next.objects)) {
    if (!(o.key in prev.objects) && !b.has(o.key, 'alpha')) b.enter(o.key, times.enter, PART.appear, 0, 'appear');
  }
  for (const p of ['board', 'phase', 'gold', 'maxGold', 'tier', 'place'] as const) {
    if (!b.has('', p)) b.global(p, p === 'board' || p === 'phase' ? 0 : pulseAt, 'stat');
  }

  // A step that only does its own action lasts exactly its table time (AC10).
  const end = b.tracks.reduce((m, tr) => Math.max(m, tr.start + tr.dur), own);
  return { kind, prev, next, tracks: b.tracks, impact: times.impact, duration: end + PAUSE };
}

/** Value of a field from its tracks at time `t` (tracks in start order; the last one started wins). */
function evaluate(tracks: readonly Track[], t: number): Val {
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
  const globals = byKey.get('');
  if (globals) for (const [prop, list] of globals) g[prop] = evaluate(list, t);
  return out;
}
