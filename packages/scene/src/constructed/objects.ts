// The standard table's objects over a step's timeline: the end turn button turning over, the crystals and their locks, a
// location's doors, the glow of an empty deck. Each plays the client's clip in its own time (`fsm.json`, `clips.json`):
// the choreography says when a thing changes, these tracks how it goes from the old look to the new one. Pure: the same
// step gives the same tracks, and every one ends on the snapshot after the step.
import type { CnStep } from '@hearthpulse/hpr';
import type { Lane, Timeline, Track } from '../choreo.ts';
import type { Ease } from '../easing.ts';
import type { Obj } from '../model.ts';
import { strikesOf } from './choreo.ts';
import { DOORS_MS } from './locks.ts';
import { crystalAt } from './mana.ts';
import { STD_KEYS } from './standard.ts';

/** How long each change plays, ms: the lengths of the client's clips. */
export const OBJECT_MS = {
  /** `ENDTURN_PRESSED`, then `ENDTURN_WAITING` (`ENDTURN_NMP_2_WAITING` from the green face): our turn over. */
  press: 117,
  away: 583,
  /** `ENDTURN_YOUR_TURN`. */
  back: 500,
  /** `ENDTURN_NO_MORE_PLAYS`: the green glow rising to its brightest and settling. */
  green: 1000,
  /** The longest of the crystals' changes: `ManaGemUsed`, `ManaGem_Restore` 0.5 s, `ManaLock_Close` and `ManaEcho_Out`
   * 0.667 s, `ManaLock_Open` 0.333 s and the 0.4 s of its fade. */
  rack: 733,
  /** `Fatigue_DeckSlotGlow` (its going, `Fatigue_DeckSlotOff`, is as long), `Fatigue_DeckSlotFlareUp`. */
  glow: 1083,
  flare: 500,
} as const;

/** What a rack's crystals look like, of its object: `temp` in `look`. */
export interface Rack { total: number; available: number; locked: number; owed: number }

export const rackOf = (o: Pick<Obj, 'health' | 'attack' | 'armor' | 'tier'>): Rack => ({ total: o.health, available: o.attack, locked: o.armor, owed: o.tier });

/** A rack in one number (`Obj.rank` of a rack on its way from it), and back; each count is 0 to 10. */
export const packRack = (r: Rack): number => [r.owed, r.locked, r.available, r.total].reduce((n, v) => n * 11 + Math.min(10, Math.max(v, 0)), 0);
export const unpackRack = (n: number): Rack => ({ total: n % 11, available: Math.floor(n / 11) % 11, locked: Math.floor(n / 121) % 11, owed: Math.floor(n / 1331) % 11 });

/** One crystal of a rack: absent (`on` false), spent, locked, its lock of the next turn. */
export function crystalOf(r: Rack, temp: number, i: number): { on: boolean; kind: 'blue' | 'temp' | 'red'; spent: boolean; locked: boolean; owed: boolean } {
  const total = Math.min(10, Math.max(r.total, 0));
  const locked = Math.min(r.locked, total);
  const c = crystalAt(i, total, r.available, locked, temp, r.owed);
  const on = i < total;
  return { on, kind: c.kind, spent: on && c.spent, locked: on && c.locked, owed: c.owed };
}

/** Whether a crystal both racks have is spent, filled, locked, unlocked, or gets or loses a lock of the next turn. */
function rackTurns(a: Rack, z: Rack, temp: number): boolean {
  for (let i = 0; i < 10; i++) {
    const x = crystalOf(a, temp, i), y = crystalOf(z, temp, i);
    if (x.owed !== y.owed || x.locked !== y.locked || (x.on && y.on && x.spent !== y.spent)) return true;
  }
  return false;
}

type Prop = Track['prop'];

class Tracks {
  list: Track[];

  constructor(tl: Timeline) {
    this.list = [...tl.tracks];
  }

  of(key: string, ...props: Prop[]): Track[] {
    return this.list.filter((t) => t.key === key && props.includes(t.prop)).sort((a, b) => a.start - b.start);
  }

  drop(key: string, ...props: Prop[]): void {
    this.list = this.list.filter((t) => t.key !== key || !props.includes(t.prop));
  }

  add(key: string, prop: Prop, start: number, dur: number, from: Track['from'], to: Track['to'], ease: Ease, lane: Lane = 'main'): void {
    this.list.push({ key, prop, start, dur, from, to, ease, lane });
  }

  step(key: string, prop: Prop, at: number, from: Track['from'], to: Track['to']): void {
    if (from !== to) this.add(key, prop, at, 0, from, to, 'step');
  }

  /** `usedTurn` through a change from `at` on: at rest (1) before it, 0 to 1 over `ms`. */
  turn(key: string, at: number, ms: number): void {
    this.add(key, 'usedTurn', at, 0, 1, 0, 'step');
    this.add(key, 'usedTurn', at, ms, 0, 1, 'linear');
  }

  /** `hurt`, a flare's share left from `at` on: none before it. */
  flare(key: string, at: number, ms: number): void {
    this.add(key, 'hurt', at, 0, 0, 1, 'step');
    this.add(key, 'hurt', at, ms, 1, 0, 'linear');
  }
}

/**
 * The end turn button: it turns over as the turn passes (`used` at once, `usedTurn` the clip), pressed first when it was
 * ours; `rank` 1 its green look while there is nothing left to do, until the grey face is up. The glow's rise (`hurt`,
 * the share left) starts early enough to end within the step.
 */
function button(t: Tracks, tl: Timeline): void {
  const key = STD_KEYS.endTurn;
  const a = tl.prev.objects[key], z = tl.next.objects[key];
  if (!a || !z || (a.used === z.used && a.rank === z.rank)) return;
  const known = t.of(key, 'rank')[0]?.start ?? 0;
  t.drop(key, 'used', 'rank', 'usedTurn', 'hurt');
  let over = 0;
  if (a.used !== z.used) {
    over = z.used ? OBJECT_MS.press + OBJECT_MS.away : OBJECT_MS.back;
    t.step(key, 'used', 0, a.used, z.used);
    t.turn(key, 0, over);
  }
  if (a.rank === z.rank) return;
  if (z.rank === 0) {
    t.step(key, 'rank', z.used ? over : known, a.rank, 0);
    return;
  }
  const at = Math.max(over, Math.min(known, tl.duration - OBJECT_MS.green));
  t.step(key, 'rank', at, a.rank, z.rank);
  t.flare(key, at, OBJECT_MS.green);
}

const RACK = ['attack', 'health', 'armor', 'tier'] as const;

/**
 * A side's mana. The mana of a card or a power is gone as it is played: the file has RESOURCES_USED before anything the
 * card does. Our rack goes from its old look (`rank`, `packRack`) to the new one with `usedTurn`, each crystal by its own
 * clip.
 */
function mana(t: Tracks, tl: Timeline, step: CnStep, side: 'L' | 'O'): void {
  const key = STD_KEYS.mana(side);
  const a = tl.prev.objects[key], z = tl.next.objects[key];
  if (!a || !z) return;
  const paid = step.frame.kind === 'Play' || step.frame.kind === 'HeroPower' || step.frame.kind === 'Use' || step.frame.kind === 'TurnStart';
  if (paid && t.of(key, 'health').length === 0) t.list = t.list.map((x) => (x.key === key && (RACK as readonly Prop[]).includes(x.prop) ? { ...x, start: 0 } : x));
  if (side !== 'L') return;
  const temp = Number(z.look ?? 0) || 0;
  const changes = t.of(key, ...RACK);
  let now = rackOf(a);
  const starts = [...new Set(changes.map((x) => x.start))];
  const turns: { at: number; was: Rack }[] = [];
  for (const at of starts) {
    const o = { attack: now.available, health: now.total, armor: now.locked, tier: now.owed };
    for (const x of changes) if (x.start === at) o[x.prop as (typeof RACK)[number]] = Number(x.to);
    const next = rackOf(o);
    if (rackTurns(now, next, temp)) turns.push({ at, was: now });
    now = next;
  }
  turns.forEach(({ at, was }, i) => {
    const end = Math.min(at + OBJECT_MS.rack, turns[i + 1]?.at ?? Infinity);
    const share = end < at + OBJECT_MS.rack ? (end - at) / OBJECT_MS.rack : 1;
    t.step(key, 'rank', at, 0, packRack(was));
    t.step(key, 'rank', end, packRack(was), 0);
    t.add(key, 'usedTurn', at, 0, 1, 0, 'step');
    t.add(key, 'usedTurn', at, end - at, 0, share, 'linear');
    if (share < 1) t.add(key, 'usedTurn', end, 0, share, 1, 'step');
  });
}

/** A location's doors: shut to ajar and ajar to open, each its own clip (`sheathe` of `choreo.ts` plays the two as one). */
function doors(t: Tracks, tl: Timeline): void {
  for (const [key, z] of Object.entries(tl.next.objects)) {
    const a = tl.prev.objects[key];
    if (z.kind !== 'location' || a?.kind !== 'location' || z.sheath >= a.sheath) continue;
    const at = t.of(key, 'sheath')[0]?.start ?? 0;
    t.drop(key, 'sheath');
    t.add(key, 'sheath', at, (a.sheath - z.sheath) * (DOORS_MS.ajar + DOORS_MS.open), a.sheath, z.sheath, 'linear');
  }
}

/** The glow of an empty deck: it comes with the last card's going, flares at each failed draw, goes with a new card. */
function deck(t: Tracks, tl: Timeline, step: CnStep): void {
  for (const side of ['L', 'O'] as const) {
    const key = `cn:deck:${side}`;
    const a = tl.prev.objects[key], z = tl.next.objects[key];
    if (!a || !z || (a.attack > 0) === (z.attack > 0)) continue;
    t.turn(key, t.of(key, 'attack').find((x) => (Number(x.to) > 0) !== (a.attack > 0))?.start ?? 0, OBJECT_MS.glow);
  }
  const cards = t.of(STD_KEYS.fatigue, 'alpha').filter((x) => Number(x.to) > Number(x.from));
  strikesOf(step, tl.next).forEach((s, i) => {
    const at = cards[i]?.start;
    if (at !== undefined && tl.next.objects[`cn:deck:${s.side}`]) t.flare(`cn:deck:${s.side}`, at, OBJECT_MS.flare);
  });
}

/** The step's timeline with its objects' own changes; the Battlegrounds stand-ins of a pack without the table have none. */
export function objectTracks(tl: Timeline, step: CnStep): Timeline {
  if (tl.next.board !== 'standard') return tl;
  const t = new Tracks(tl);
  button(t, tl);
  mana(t, tl, step, 'L');
  mana(t, tl, step, 'O');
  doors(t, tl);
  deck(t, tl, step);
  const duration = t.list.reduce((m, x) => (x.lane === 'main' ? Math.max(m, x.start + x.dur) : m), tl.duration);
  return { ...tl, tracks: t.list, duration };
}
