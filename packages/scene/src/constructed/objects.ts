// The standard table's objects over a step's timeline: the end turn button turning over, the crystals and their locks, a
// location's doors, the glow of an empty deck. Each plays the client's clip in its own time (`fsm.json`, `clips.json`):
// the choreography says when a thing changes, these tracks how it goes from the old look to the new one. They go into the
// step's builder before it is settled, so the step lasts as long as they do.
import type { CnStep } from '@hearthpulse/hpr';
import type { Builder, Lane, Track } from '../choreo.ts';
import type { Ease } from '../easing.ts';
import type { Obj } from '../model.ts';
import { corpseTracks } from './corpses.ts';
import type { Fatigue } from './fatigue.ts';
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

/** Whether a crystal both racks have is spent or filled, or the rack gets or loses a lock. */
function rackTurns(a: Rack, z: Rack, temp: number): boolean {
  if (a.owed !== z.owed || a.locked !== z.locked) return true;
  for (let i = 0; i < 10; i++) {
    const x = crystalOf(a, temp, i), y = crystalOf(z, temp, i);
    if (x.on && y.on && x.spent !== y.spent) return true;
  }
  return false;
}

/** Where a lock is: coming (its echo, then its halves by the crystal), waiting there, shutting on it, shut, opening. */
export type LockAt = 'coming' | 'waiting' | 'shutting' | 'shut' | 'opening';
type Crystal = ReturnType<typeof crystalOf>;

/**
 * The crystal `i` of our rack as its object has it: how it looks now and looked before the change that runs (`usedTurn`),
 * the lock on it and the lock of the next turn by it. The counter already has the crystals still being born (`summon`):
 * the row is that of the ones that lie there. A lock moves only as their number changes: one that the row's growing
 * takes over to another crystal neither opens nor shuts again.
 */
export function rackAt(o: Obj, i: number): { now: Crystal; was: Crystal; lock: LockAt | null; owed: LockAt | null } {
  const whole = rackOf(o);
  const lying = { ...whole, total: whole.total - o.summon };
  const all = Number(o.look ?? 0) || 0;
  let temp = all;
  if (o.summon > 0) {
    temp = 0;
    for (let k = 0; k < lying.total; k++) if (crystalOf(whole, all, k).kind === 'temp') temp++;
  }
  const old = o.usedTurn < 1 ? unpackRack(o.rank) : lying;
  const now = crystalOf(lying, temp, i), was = crystalOf(old, temp, i);
  return {
    now, was,
    lock: now.locked ? (lying.locked > old.locked && !was.locked ? 'shutting' : 'shut') : was.locked && lying.locked < old.locked ? 'opening' : null,
    owed: !now.owed ? null : lying.owed > old.owed && !was.owed ? 'coming' : 'waiting',
  };
}

type Prop = Track['prop'];

/** The builder's tracks, those of the step before (`carried`) among them. */
export class Tracks {
  readonly b: Builder;

  constructor(b: Builder) {
    this.b = b;
  }

  of(key: string, ...props: Prop[]): Track[] {
    return this.b.tracks.filter((t) => t.key === key && props.includes(t.prop)).sort((a, b) => a.start - b.start);
  }

  private replace(list: Track[]): void {
    this.b.tracks.splice(0, Infinity, ...list);
  }

  drop(key: string, ...props: Prop[]): void {
    this.replace(this.b.tracks.filter((t) => t.key !== key || !props.includes(t.prop)));
  }

  /** The step's own tracks of the props from its start on (or from `start`, in `lane`); what was carried into them is over. */
  atOnce(key: string, props: readonly Prop[], start = 0, lane?: Lane): void {
    const own = new Set(this.of(key, ...props).filter((t) => !this.b.carried.has(t)).map((t) => t.prop));
    this.replace(this.b.tracks.flatMap((t) => (t.key !== key || !own.has(t.prop) ? [t] : this.b.carried.has(t) ? [] : [{ ...t, start, ...(lane && { lane }) }])));
  }

  add(key: string, prop: Prop, start: number, dur: number, from: Track['from'], to: Track['to'], ease: Ease, lane: Lane = 'main'): void {
    this.b.add(key, prop, start, dur, from, to, ease, lane);
  }

  step(key: string, prop: Prop, at: number, from: Track['from'], to: Track['to'], lane: Lane = 'main'): void {
    if (from !== to) this.add(key, prop, at, 0, from, to, 'step', lane);
  }

  /** `usedTurn` through a change from `at` on: at rest (1) before it, 0 to 1 over `ms`. */
  turn(key: string, at: number, ms: number): void {
    this.add(key, 'usedTurn', at, 0, 1, 0, 'step');
    this.add(key, 'usedTurn', at, ms, 0, 1, 'linear');
  }

  /** `hurt`, a flare's share left from `at` on: none before it. */
  flare(key: string, at: number, ms: number, lane: Lane = 'main'): void {
    this.add(key, 'hurt', at, 0, 0, 1, 'step', lane);
    this.add(key, 'hurt', at, ms, 1, 0, 'linear', lane);
  }
}

/**
 * The end turn button: it turns over as the turn passes (`used` at once, `usedTurn` the clip), pressed first when it was
 * ours; `rank` 1 its green look while there is nothing left to do, until the grey face is up. It turns green as the hand
 * loses its outlines (`known`: both are the options the client gets anew); the glow's rise (`hurt`, the share left) goes
 * on into the next step.
 */
function button(t: Tracks): void {
  const key = STD_KEYS.endTurn;
  const a = t.b.before(key), z = t.b.after(key);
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
  const at = Math.max(over, known);
  t.step(key, 'rank', at, a.rank, z.rank);
  t.flare(key, at, OBJECT_MS.green, 'tail');
}

const RACK = ['attack', 'health', 'armor', 'tier'] as const;
const LOCKS = ['armor', 'tier'] as const;

/**
 * A side's mana. The mana of a card or a power is gone as it is played: the file has RESOURCES_USED before anything the
 * card does. Our rack goes from its old look (`rank`, `packRack`) to the new one with `usedTurn`, each crystal by its own
 * clip. Its counts change together, but for a lock that shuts as a new crystal comes: it waits until that one lies there
 * and shuts once, on the crystal that stays locked, over the next step.
 */
function mana(t: Tracks, step: CnStep, side: 'L' | 'O'): void {
  const key = STD_KEYS.mana(side);
  const a = t.b.before(key), z = t.b.after(key);
  if (!a || !z) return;
  const paid = step.frame.kind === 'Play' || step.frame.kind === 'HeroPower' || step.frame.kind === 'Use' || step.frame.kind === 'TurnStart';
  if (paid && a.health === z.health) t.atOnce(key, RACK);
  if (side !== 'L') return;
  const temp = Number(z.look ?? 0) || 0;
  // How many crystals are still being born, those of the step before too, and when they lie in the row.
  const born = t.of(key, 'summon');
  const coming = (at: number): number => Number(born.filter((x) => x.start <= at).at(-1)?.to ?? born[0]?.from ?? 0);
  const lies = born.filter((x) => Number(x.to) < Number(x.from)).map((x) => x.start);
  const last = born.filter((x) => !t.b.carried.has(x)).at(-1);
  if (step.frame.kind === 'TurnStart' && last) {
    t.atOnce(key, LOCKS);
    if (z.armor > a.armor) t.atOnce(key, LOCKS, last.start, 'tail');
  }
  const changes = t.of(key, ...RACK);
  // What the rack shows as the step begins: crystals of the step before may still be on their way.
  const first = (p: (typeof RACK)[number]): number => Number(changes.find((x) => x.prop === p)?.from ?? a[p]);
  const o = { attack: first('attack'), health: first('health'), armor: first('armor'), tier: first('tier') };
  let now = rackOf({ ...o, health: o.health - Number(born[0]?.from ?? 0) });
  const starts = [...new Set([...changes.map((x) => x.start), ...lies])].sort((x, y) => x - y);
  const turns: { at: number; was: Rack }[] = [];
  for (const at of starts) {
    for (const x of changes) if (x.start === at) o[x.prop as (typeof RACK)[number]] = Number(x.to);
    const next = rackOf({ ...o, health: o.health - coming(at) });
    if (rackTurns(now, next, temp)) turns.push({ at, was: now });
    now = next;
  }
  turns.forEach(({ at, was }, i) => {
    const end = Math.min(at + OBJECT_MS.rack, turns[i + 1]?.at ?? Infinity);
    const share = end < at + OBJECT_MS.rack ? (end - at) / OBJECT_MS.rack : 1;
    // The lock that waited for its crystal goes on into the next step.
    const lane: Lane = lies.includes(at) ? 'tail' : 'main';
    t.step(key, 'rank', at, 0, packRack(was), lane);
    t.step(key, 'rank', end, packRack(was), 0, lane);
    t.add(key, 'usedTurn', at, 0, 1, 0, 'step', lane);
    t.add(key, 'usedTurn', at, end - at, 0, share, 'linear', lane);
    if (share < 1) t.add(key, 'usedTurn', end, 0, share, 1, 'step', lane);
  });
}

/** A location's doors: shut to ajar and ajar to open, each its own clip (`sheathe` of `choreo.ts` plays the two as one). */
function doors(t: Tracks): void {
  for (const [key, z] of Object.entries(t.b.next.objects)) {
    const a = t.b.before(key);
    if (z.kind !== 'location' || a?.kind !== 'location' || z.sheath >= a.sheath) continue;
    const at = t.of(key, 'sheath')[0]?.start ?? 0;
    t.drop(key, 'sheath');
    t.add(key, 'sheath', at, (a.sheath - z.sheath) * (DOORS_MS.ajar + DOORS_MS.open), a.sheath, z.sheath, 'linear');
  }
}

/** The glow of an empty deck: it comes with the last card's going, flares at each failed draw, goes with a new card. */
function deck(t: Tracks, strikes: readonly Fatigue[]): void {
  for (const side of ['L', 'O'] as const) {
    const key = `cn:deck:${side}`;
    const a = t.b.before(key), z = t.b.after(key);
    if (!a || !z || (a.attack > 0) === (z.attack > 0)) continue;
    t.turn(key, t.of(key, 'attack').find((x) => (Number(x.to) > 0) !== (a.attack > 0))?.start ?? 0, OBJECT_MS.glow);
  }
  const cards = t.of(STD_KEYS.fatigue, 'alpha').filter((x) => Number(x.to) > Number(x.from));
  strikes.forEach((s, i) => {
    const at = cards[i]?.start;
    if (at !== undefined && t.b.after(`cn:deck:${s.side}`)) t.flare(`cn:deck:${s.side}`, at, OBJECT_MS.flare);
  });
}

/**
 * The objects' own changes of a step, in place of their plain ones in its builder: `strikes` its failed draws. The
 * Battlegrounds stand-ins of a pack without the table have none.
 */
export function objectChanges(b: Builder, step: CnStep, strikes: readonly Fatigue[]): void {
  if (b.next.board !== 'standard') return;
  const t = new Tracks(b);
  mana(t, step, 'L');
  mana(t, step, 'O');
  doors(t);
  deck(t, strikes);
  corpseTracks(t, step);
  button(t);
}
