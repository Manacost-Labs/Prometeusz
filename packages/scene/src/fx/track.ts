// The lane `fx` of a step: which effect of particles.json plays where and when, read off the step's timeline so it
// keeps time with the choreography (research-particles.md §4.1). An event is `{effect, key, start, seed}` with its
// place; `start` is the effect's t = 0 in ms (x1) into its step, the seed a hash of (step, object, effect). The frame
// of a step is a pure function of (step, t): its own events at `t − start`, and, while steps play right on, the tails
// of the steps before at `t + their durations − start` (`playingAt`). A still step (pause, a step by button, seeking,
// reduced motion) has no particles: the end of a step stays its snapshot.
import type { BgStep } from '@hearthpulse/hpr';
import { DETAIL_MS } from '../render/details.ts';
import { boardTurnAt, sceneAt, type Timeline } from '../choreo.ts';
import { MAX_COINS, OPPOSING_PLAY } from '../layout.ts';
import { roundSurvivors } from '../duos.ts';
import type { Obj, SceneState } from '../model.ts';
import { PLAY_OUT } from '../moves.ts';
import type { Jolt } from '../render/shake.ts';
import { CAST, CLIENT, KIND_MS, PART, STARS_FSM, VIDEO } from '../timings.ts';
import { KEYS, roleOf } from '../screens/objects.ts';
import { DEITY_FLIP, SCREEN_MS } from '../screens/timings.ts';
import { hashOf, STEP, type Motion, type Vec3 } from './emit.ts';
import { COIN_BIRTH_FX, coinPlace } from './coin-birth.ts';
import { stateEvents } from './states.ts';
import type { MotionOf, Place } from './world.ts';

export interface FxEvent {
  /** Key of the effect in particles.json. */
  readonly effect: string;
  /** A variant of its FSM, else the default run. */
  readonly run?: string;
  /** The camera's shakes of a finisher (`Strike.shakes`), in place of those by its key (`render/shake.ts`). */
  readonly shakes?: readonly Jolt[];
  /** The object it plays on ('' for the table). */
  readonly key: string;
  /** Who strikes (an impact): the blow does not throw it up as it does the other minions (`render/hops.ts`). */
  readonly attacker?: string;
  /** The effect's t = 0, ms (x1) into its step; may be before the step (the part before is never seen). */
  readonly start: number;
  readonly seed: number;
  readonly place: Place;
  /** The board it plays over: a carried effect ends when the table turns. */
  readonly board: SceneState['board'];
  /** Looping systems stop emitting at this effect time (s): the game's stop event (a buff's end). */
  readonly stopAt?: number;
  /** A system's emitter path: the attacker it rides on, a star flying to the hero. */
  readonly motion?: MotionOf;
  /** A shared world-space path of the particles and the rendered glow of a triple. */
  readonly meshMotion?: Motion;
  /** The other copies have a token glow, but the one new card at the meeting point has only one outline. */
  readonly tokenOnly?: boolean;
  /** The effect's clock from the time since its start (s): the stars' hover cut short, a summon's landing. */
  readonly warp?: (t: number) => number;
  /**
   * From this time into its step on (ms, x1) the effect is not drawn: what it hangs on leaves (the hero rises from the
   * burst at its gem, QA K3b m15).
   */
  readonly until?: number;
  /** The card it plays on, whose art a portrait slot of its meshes shows (a knocked-out hero's debris). */
  readonly cardId?: string;
}

/** Impact prefabs by the damage dealt (layout.json `m_ImpactDefHandles`, 37.2): a minion's attack and a hero's. */
const MINION_IMPACTS: readonly (readonly [number, string])[] = [[30, 'impact.mega'], [20, 'impact.large'], [5, 'impact'], [0, 'impact.small']];
const HERO_IMPACTS: readonly (readonly [number, string])[] = [[25, 'hero.impact.mega'], [15, 'hero.impact.large'], [5, 'hero.impact'], [0, 'hero.impact.small']];

/**
 * A hero's hit of 5-14 shows its flash in the frame of the impact, as the video does (13916, 32734, 52784): the flash
 * grows from size 0 over its life, so the effect starts a frame before it (calibrated by the video, P4j; QA P4i Q2).
 */
const FLASH_LEAD: Readonly<Record<string, number>> = { 'hero.impact': 1000 / 60 };

export function impactOf(damage: number, hero: boolean): string {
  const table = hero ? HERO_IMPACTS : MINION_IMPACTS;
  for (const [from, key] of table) if (damage >= from) return key;
  return (table[table.length - 1] as readonly [number, string])[1];
}

/** `Card_Play_Ally_Death`: the debris fly 0.5 s after `Birth` (its FSM), when the portrait is gone (video 15.78 s). */
const DEATH_DEBRIS = 500;
/** `Card_Play_Ally_DeathRattle_Death`: the spell 0.58 s after the impact, the minion gone 1.05 s after it (R5). */
const DEATHRATTLE_LEAD = VIDEO.impactToDeath - 580;
/** `Card_Play_Ally_DivineShield` `Death`: the shards fly 0.6 s into it, as the shield breaks. */
const SHIELD_SHARDS = 600;
/**
 * The divine shield's break drawn at this share of its size: the recording's broken ring is 87 -> 100 -> 102 px from
 * the minion's centre over its first three frames (15.833-15.900 s), the client's data at the actor's scale give
 * 1.37x that (QA K3a: 1.4x in R5's prototype too, the same data). Calibrated by the recording; the cause is not found.
 */
const SHIELD_FIT = 0.73;
/**
 * The Deity's `FX_StarBurst` drawn at this share of its size (калибровка по видео, P4q): the recording's glow past the
 * medallion's rim ends ≈20 px out (r 26 -> 46 px, +75..+79 brightness at the rim), the client's data give ≈40 px and
 * +125 (QA P4n §3.1, `3-progress-flash.png`). The cause is not found (as `SHIELD_FIT`).
 */
const STARBURST_FIT = 0.7;
/** `FX_StarBurst` under its `RootObject`: 0.22 under the medallion (particles.json `hero.deity.action`). */
const STARBURST_Y = -0.22;

/**
 * As the Deity wakes, the clip `HeroPower_Used` turns the sigil's root over about Z and lifts it (`DEITY_FLIP`, the
 * clip's rows): `FX_StarBurst`, a child of the root 0.22 under the medallion, goes round with it to the side and comes
 * up over the dark face (P4q, by the data; the recording 156.9-157.7: a spark at the medallion's right at +167, the
 * star over the whole dark face +433..+933, QA P4n §3.2). The emitter's offset from its place in the effect root's
 * space (`fit` scales that space, not the lift); the clip starts `lead` ms before the effect.
 */
function flipMotion(fit: number): MotionOf {
  const rows = DEITY_FLIP.used as readonly (readonly [number, number, number, number, number])[];
  const lead = DEITY_FLIP.lead - SCREEN_MS.deityProgress.lead;
  const d = -STARBURST_Y;
  const rad = Math.PI / 180;
  return () => (t, out) => {
    const ms = t * 1000 + lead;
    let i = 0;
    while (i < rows.length - 2 && ms > (rows[i + 1] as (typeof rows)[number])[0]) i++;
    const r0 = rows[i] as (typeof rows)[number], r1 = rows[i + 1] as (typeof rows)[number];
    const u = Math.min(1, Math.max(0, (ms - r0[0]) / (r1[0] - r0[0])));
    const at = (k: 1 | 2 | 3 | 4): number => r0[k] + (r1[k] - r0[k]) * u;
    // Unity's Euler order: Z, then X, then Y, on the emitter (0, -d, 0).
    const x0 = d * Math.sin(at(3) * rad), y0 = -d * Math.cos(at(3) * rad);
    const y1 = y0 * Math.cos(at(1) * rad), z1 = y0 * Math.sin(at(1) * rad);
    const ry = at(2) * rad;
    out[0] = x0 * Math.cos(ry) + z1 * Math.sin(ry);
    out[1] = y1 + d + at(4) / fit;
    out[2] = -x0 * Math.sin(ry) + z1 * Math.cos(ry);
    return true;
  };
}
/**
 * What the steps' effects take from particles.json beyond the systems: when `hero.death` hides the hero (its State 3,
 * ms after the effect's start; the explosion's systems play there too).
 */
export interface FxTimes {
  readonly heroCrater: number;
}

/** No particles.json: the hero's crater opens as the effect starts. */
export const NO_FX_TIMES: FxTimes = { heroCrater: 0 };

/**
 * The times of the effects as loaded: `hero.death` hides the actor (`show` of `Actor`, visible false) when its State 3
 * starts: 0.5 s in the data of P2g, 0 before (review P2g M1).
 */
export function fxTimes(effects: { get(key: string): { data: { ops?: readonly { t: number; op: string; var?: string; visible?: boolean; actor?: boolean }[] } } | undefined }): FxTimes {
  const ops = effects.get('hero.death')?.data.ops ?? [];
  const hide = ops.find((o) => o.op === 'show' && o.visible === false && (o.actor === true || o.var === 'Actor' || o.var === 'RootObject'));
  return { heroCrater: hide ? hide.t * 1000 : 0 };
}
/** The buff's looping motes stop when its birth ends (the enchantment's `Death` is the game's). */
const BUFF_LENGTH = 1.2;
/** `Bacon_Purchase_AE_CoinThrow`: the coins fly 0.35 s into `Coin Toss`. */
const COINS_AT = 350;
/** The scale of `Mulligan_Banner_Choose`'s root in the prefab, which the banner's effect applies itself. */
const BANNER_ROOT = 1.75;

/**
 * `Bacon_BuffHeroAttack_Star0N` (clips.json, 37.2): where each of N stars stands at the end of its clip, in the space of
 * `Missile_Root` (x, z; scale 0.2 under `StarsRoot`, 0.25 over the effect's root).
 */
const STAR_LAYOUTS: readonly (readonly (readonly [number, number])[])[] = [
  [[0, 0]],
  [[-1.43, 0.09], [1.38, 0.09]],
  [[-1.5, 1], [1.5, 1], [0, -1.35]],
  [[-1.43, 1.92], [1.38, 1.92], [-1.43, -1.1], [1.38, -1.1]],
  [[-1.2, 1.9], [-1.2, -1.9], [1.2, 1.9], [1.2, -1.9], [0, 0]],
  [[-1.2, 2.2], [1.2, 2.2], [-1.2, 0], [1.2, 0], [-1.2, -2.2], [1.2, -2.2]],
  [[0, 0], [-1.2, 2.3], [1.2, 2.3], [2.2, 0], [1.2, -2.3], [-1.2, -2.25], [-2.2, 0]],
];
const MISSILE = { y: 0.25, scale: 0.2 } as const;
/**
 * `HeroPosition` the game sets: the hero's attack gem, where the stars land and burst (video 878.5). The FSM's default
 * (-8.55, 0.35, -8.9) less our hero's zone centre (-7.7726, 0.0056, -8.054).
 */
const HERO_GEM: Vec3 = [-0.777, 0.344, -0.846];

/**
 * The end-of-round effect's moving parts: star K's trail motes ride the star from its place in the layout to the hero
 * (the run's `move` of `mesh_Star0K`, linear: iTween ease 21), the burst at the hero (`position` to `HeroPosition`)
 * stands there. Offsets from each system's own node.
 */
function starMotion(hero: Vec3): MotionOf {
  return (_si, sys, ops) => {
    const name = sys.path;
    const n = ops.filter((o) => o.op === 'move' && /mesh_Star0\d$/.test(o.node ?? '')).length;
    const p = sys.xf.p;
    if (/HeroRoot\/FX_Hero_Flare/.test(name)) {
      const off: Vec3 = [hero[0] - (p[0] ?? 0), hero[1] - (p[1] ?? 0), hero[2] - (p[2] ?? 0)];
      return (_t, out) => { out[0] = off[0]; out[1] = off[1]; out[2] = off[2]; return true; };
    }
    const k = /Star0(\d)\//.exec(name)?.[1];
    if (!k) return null;
    const layout = STAR_LAYOUTS[Math.max(n, 1) - 1] ?? [];
    const at = layout[Number(k) - 1];
    const move = ops.find((o) => o.op === 'move' && (o.node ?? '').endsWith(`mesh_Star0${k}`));
    if (!at || !move) return null;
    const x0 = at[0] * MISSILE.scale - (p[0] ?? 0), y0 = MISSILE.y - (p[1] ?? 0), z0 = at[1] * MISSILE.scale - (p[2] ?? 0);
    const x1 = hero[0] - (p[0] ?? 0), y1 = hero[1] - (p[1] ?? 0), z1 = hero[2] - (p[2] ?? 0);
    const leave = move.t, flight = move.time ?? 0.4;
    return (t, out) => {
      const u = Math.min(1, Math.max(0, (t - leave) / flight));
      out[0] = x0 + (x1 - x0) * u; out[1] = y0 + (y1 - y0) * u; out[2] = z0 + (z1 - z0) * u;
      return true;
    };
  };
}

/** `Card_Play_Ally_SummonIn` lands its dust at 0.983 s: its clock runs that far while the card takes `ms` to land. */
const SUMMON_DUST = 0.983;

function landing(ms: number): (t: number) => number {
  const land = ms / 1000;
  return (t) => (t < land ? (t * SUMMON_DUST) / land : t + SUMMON_DUST - land);
}

/** The stars' clock: they grow as the clip does, then their FSM's hover until 1.9 s passes in `VIDEO.starsHover`. */
function hoverCut(t: number): number {
  const grown = VIDEO.starsGrown / 1000, hover = VIDEO.starsHover / 1000, leave = STARS_FSM.leave / 1000;
  if (t < grown) return t;
  if (t < grown + hover) return grown + ((t - grown) * (leave - grown)) / hover;
  return t + leave - grown - hover;
}

/** The events of a timeline by the effects' times they were made with (review P4h m1). */
const memo = new WeakMap<Timeline, Map<FxTimes, readonly FxEvent[]>>();

/** The object as it stands `ms` into the step (a fresh state per distinct time). */
class Sampler {
  private readonly states = new Map<number, SceneState>();
  private readonly tl: Timeline;

  constructor(tl: Timeline) {
    this.tl = tl;
  }

  at(key: string, ms: number): Obj | undefined {
    const t = Math.min(Math.max(ms, 0), this.tl.duration);
    let s = this.states.get(t);
    if (!s) this.states.set(t, (s = t >= this.tl.duration ? this.tl.next : sceneAt(this.tl, t)));
    return s.objects[key] ?? this.tl.prev.objects[key] ?? this.tl.next.objects[key];
  }
}

function placeOf(o: Obj, yaw = 0): Place {
  return { at: [o.x, o.y + o.lift, o.z], yaw, scale: o.scale };
}

/** Yaw (degrees) that turns an effect root's −Z towards `from` (the impact faces its attacker). */
function facing(to: Obj, from: Obj): number {
  const dx = from.x - to.x, dz = from.z - to.z;
  return dx === 0 && dz === 0 ? 0 : (Math.atan2(-dx, -dz) * 180) / Math.PI;
}

/** The path of `key` from `start` (ms) in the step, sampled on the grid: offsets from where it was then. */
function pathOf(tl: Timeline, key: string, start: number, end = tl.duration): Motion {
  const n = Math.max(2, Math.ceil((end - start) / (STEP * 1000)) + 2);
  const xs = new Float64Array(n * 3);
  let into: SceneState | undefined;
  let x0 = 0, y0 = 0, z0 = 0;
  for (let i = 0; i < n; i++) {
    const ms = Math.min(end, start + i * STEP * 1000);
    into = ms >= tl.duration ? tl.next : sceneAt(tl, ms, into === tl.next ? undefined : into);
    const o = into.objects[key] ?? tl.next.objects[key] ?? tl.prev.objects[key];
    if (!o) continue;
    if (i === 0) { x0 = o.x; y0 = o.y + o.lift; z0 = o.z; }
    xs[i * 3] = o.x - x0; xs[i * 3 + 1] = o.y + o.lift - y0; xs[i * 3 + 2] = o.z - z0;
  }
  return (t, out) => {
    const f = Math.min(Math.max(t / STEP, 0), n - 1);
    const i = Math.min(Math.floor(f), n - 2);
    const u = f - i;
    for (let k = 0; k < 3; k++) out[k] = (xs[i * 3 + k] as number) + ((xs[(i + 1) * 3 + k] as number) - (xs[i * 3 + k] as number)) * u;
    return true;
  };
}

/** Divine shields lost in the step. */
function popped(tl: Timeline): string[] {
  return Object.entries(tl.prev.objects).filter(([key, a]) => a.shield === 1 && tl.next.objects[key]?.shield === 0).map(([key]) => key);
}

/** The step's effects, worked out once per timeline. */
export function fxEvents(tl: Timeline, step: BgStep, index: number, times: FxTimes = NO_FX_TIMES): readonly FxEvent[] {
  let byTimes = memo.get(tl);
  if (!byTimes) memo.set(tl, (byTimes = new Map<FxTimes, readonly FxEvent[]>()));
  let list = byTimes.get(times);
  if (!list) byTimes.set(times, (list = build(tl, step, index, times)));
  return list;
}

/**
 * From the portal to the wave of a card that comes out of it: the client's code places the wave; ours lies on the portal's face,
 * `Root` on `Root` (both lean alike; допущение).
 */
const ARRIVE = [-0.094, -0.816, -0.075] as const;

function build(tl: Timeline, step: BgStep, index: number, times: FxTimes): FxEvent[] {
  const out: FxEvent[] = [];
  const { prev, next } = tl;
  const kind = step.frame.kind;
  const turn = boardTurnAt(tl);
  const sampler = new Sampler(tl);
  const add = (effect: string, key: string, start: number, place: Place, extra: Partial<Pick<FxEvent,
    'run' | 'shakes' | 'stopAt' | 'motion' | 'meshMotion' | 'tokenOnly' | 'warp' | 'until' | 'cardId' | 'attacker'>> = {}): void => {
    const board = turn !== null && start >= turn ? next.board : prev.board;
    out.push({ effect, key, start, seed: hashOf(index, key, effect, Math.round(start)), place, board, ...extra });
  };
  const actor = step.frame.actor ? `c${String(step.frame.actor.id)}` : null;
  const target = step.frame.target ? `c${String(step.frame.target.id)}` : null;
  const impact = tl.impact;

  // The turn's new coins, all at once (`render/coins.ts` drops them out of their flash).
  const grown = tl.tracks.find((tr) => tr.key === '' && tr.prop === 'maxGold');
  if (grown) for (let i = prev.maxGold; i < Math.min(next.maxGold, MAX_COINS); i++) add(COIN_BIRTH_FX, `coin${String(i)}`, grown.start, coinPlace(i));

  // The Duos portal: green, it draws the card in until it is gone; a card of the partner's comes out in a wave of light.
  // A move whose card the file does not know has neither.
  const portal = actor && tl.tracks.some((tr) => tr.key === actor && tr.lane === 'main') ? prev.objects.portal ?? next.objects.portal : undefined;
  if (portal && kind === 'Pass') for (const k of ['duo.portal.green', 'duo.portal.vacuum']) add(k, 'portal', 0, placeOf(portal), { stopAt: DETAIL_MS.pass.card / 1000 });
  if (portal && kind === 'Receive') {
    const at = placeOf(portal);
    add('duo.hand.arrive', 'portal', 0, { ...at, at: [at.at[0] + ARRIVE[0], at.at[1] + ARRIVE[1], at.at[2] + ARRIVE[2]] });
  }

  // Attacks: the impact by damage at the defender, facing the attacker; poison on the hit. The attack spell's dust,
  // rocks and trail (`Card_Play_Ally_Friendly_Attack`) are not played: the recording shows none of them as the minion
  // rises and lunges (838-888, 1022-1062).
  if (kind === 'Attack' && actor && target && impact !== null) {
    const a = prev.objects[actor] ?? next.objects[actor];
    const d = prev.objects[target] ?? next.objects[target];
    if (a && d) {
      const hit = impactOf(a.attack, a.kind === 'hero');
      add(hit, target, impact - (FLASH_LEAD[hit] ?? 0), placeOf(d, facing(d, a)), { attacker: actor });
      const at = sampler.at(actor, impact) ?? a;
      if (a.poisonous && d.kind === 'minion') add('poisonous', actor, impact, placeOf(at));
      else if (a.venomous && next.objects[actor]?.venomous === false) add('poison.bottle', actor, impact, placeOf(at));
    }
  }

  // A divine shield breaks as the choreography breaks it.
  if (impact !== null && kind !== 'CombatEnd') {
    for (const key of popped(tl)) {
      const o = prev.objects[key] as Obj;
      add('divine.shield.pop', key, impact + VIDEO.shieldHold - SHIELD_SHARDS, { ...placeOf(o), fit: SHIELD_FIT });
    }
  }

  // Deaths: the debris as the portrait goes, the red smoke of a deathrattle just before.
  const dying = new Set<string>();
  for (const tr of tl.tracks) {
    if (tr.lane !== 'death' || tr.prop !== 'alpha') continue;
    const o = prev.objects[tr.key];
    if (!o || o.kind !== 'minion' || dying.has(tr.key)) continue;
    dying.add(tr.key);
    const at = sampler.at(tr.key, tr.start) ?? o;
    add('death', tr.key, tr.start - DEATH_DEBRIS, placeOf(at));
    if (o.deathrattle) add('deathrattle', tr.key, tr.start - DEATHRATTLE_LEAD, placeOf(at));
  }

  // Summons: the motes around the card's edge, the dust as it lands; a reborn minion its own glow.
  const rebornFrom = new Map<string, Obj>();
  for (const key of dying) {
    const o = prev.objects[key] as Obj;
    if (o.reborn) rebornFrom.set(`${o.side ?? ''}|${o.cardId}`, o);
  }
  const summoned = new Set<string>();
  for (const tr of tl.tracks) {
    // The summon's first track is its start (the minion, unseen while it hangs, shows as it drops).
    if (tr.lane !== 'summon' || tr.prop !== 'alpha' || summoned.has(tr.key)) continue;
    summoned.add(tr.key);
    const o = next.objects[tr.key];
    if (!o) continue;
    const effect = o.golden ? 'summon.premium' : o.side === 'O' || o.side === 'B' ? 'summon.opponent' : 'summon';
    // From the card's appearance, riding it down (its motes are never before the card; QA K3b Q8), so after a turn of
    // the table too: an offer of a new turn plays over the tavern (review M2).
    const path = pathOf(tl, tr.key, tr.start);
    add(effect, tr.key, tr.start, placeOf(sampler.at(tr.key, tr.start) ?? o), { motion: () => path, warp: landing(CLIENT.spawn) });
    if (rebornFrom.has(`${o.side ?? ''}|${o.cardId}`)) add('reborn', tr.key, tr.start, placeOf(o));
  }
  // A minion played from the hand lands on the table.
  if (kind === 'Play' && actor) {
    const z = next.objects[actor];
    const a = prev.objects[actor];
    if (z?.kind === 'minion' && (!a || a.kind === 'hand')) {
      const [at, land] = a ? [PLAY_OUT.drop, PLAY_OUT.land - PLAY_OUT.drop] : [PART.playFlight, PART.playLand];
      add(z.golden ? 'summon.premium' : 'summon', actor, at, placeOf(z), { warp: landing(land) });
    }
  }
  // A spell played: its glow goes up with it, its rays burst as it is hidden.
  const cast = tl.tracks.find((tr) => tr.lane === 'cast' && tr.prop === 'lift');
  const spell = cast && prev.objects[cast.key];
  if (spell) {
    const path = pathOf(tl, spell.key, 0, CAST.rise);
    add('std.hand.out.spell', spell.key, 0, placeOf(spell), { motion: () => path, meshMotion: path });
  }
  // Bob's new row has no particles: the recording shows the offers land on the bare table, with neither motes nor dust
  // (refresh 659.3-660.5 s, turn start 20.0-21.6 s; QA K3b m16).

  // Buffs, a taunt or windfury gained.
  const pulsed = new Set<string>();
  for (const tr of tl.tracks) {
    if (tr.lane !== 'pulse' || (tr.prop !== 'pop' && tr.prop !== 'flash') || pulsed.has(tr.key)) continue;
    const o = next.objects[tr.key];
    if (o?.kind !== 'minion') continue;
    pulsed.add(tr.key);
    const gilded = o.golden && !prev.objects[tr.key]?.golden;
    if (gilded) add('summon.premium', tr.key, tr.start, placeOf(o), { warp: landing(PART.pulse) });
    else add('buff', tr.key, tr.start, placeOf(o), { stopAt: BUFF_LENGTH });
  }
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (!a || z.kind !== 'minion' || a.kind !== 'minion') continue;
    const when = (prop: 'taunt' | 'windfury'): number => tl.tracks.find((tr) => tr.key === key && tr.prop === prop)?.start ?? 0;
    if (z.taunt && !a.taunt) add('taunt', key, when('taunt'), placeOf(z));
    if (z.windfury && !a.windfury) add('windfury.burst', key, when('windfury'), placeOf(z));
  }

  stateEvents(tl, step, { add, place: placeOf, path: (key, start) => pathOf(tl, key, start) });

  // Triggers flash their source.
  if (kind === 'Trigger' && actor) {
    const o = prev.objects[actor] ?? next.objects[actor];
    if (o) add('trigger', actor, 0, placeOf(o));
  }

  // The tavern: a purchase's coin flies from our hero to Bob and bursts there once the card is in the hand
  // (`coins.buy`, its moves in the world's space; recording 34.93 -> 35.23); a sale's coins burst on our hero as Bob's
  // coin flies down to it (`sell` and `coins.sell`: recording 189.6 -> 189.87, the burst from 189.617, not where the
  // minion stood); a freeze sweeps Bob's row.
  if (kind === 'Buy') add('coins.buy', '', PART.buyFlight + PART.buyCoin - COINS_AT, { at: [0, 0, 0], yaw: 0, scale: 1 });
  if (kind === 'Sell' && actor) {
    const hero = Object.values(prev.objects).find((o) => o.kind === 'hero' && o.side === 'L');
    if (hero) add('sell', actor, 0, placeOf(hero));
    add('coins.sell', '', 0, { at: [0, 0, 0], yaw: 0, scale: 1 });
  }
  if (kind === 'Freeze') {
    const frozen = Object.values(next.objects).filter((o) => o.frozen && prev.objects[o.key]?.frozen === false && o.kind === 'minion');
    if (frozen.length > 0) {
      add('freeze', '', 0, { at: [OPPOSING_PLAY.center[0], OPPOSING_PLAY.center[1], OPPOSING_PLAY.center[2]], yaw: 0, scale: 1 });
      frozen.sort((x, y) => x.x - y.x).forEach((o, i) => { add('frozen', o.key, KIND_MS.Freeze / 2 + i * 60, placeOf(o)); });
    }
  }
  // A triple: each copy flies to CenterPoint with its glow (`triple.merge`, its run `hand` for a card in the hand), the
  // golden card comes out of it (`triple.spawn`), as the choreography moves them (lane `triple`, P2g).
  const merged = new Set<string>();
  let revealAt = -1;
  for (const tr of tl.tracks) {
    if (tr.lane !== 'triple' || tr.prop !== 'x' || merged.has(tr.key)) continue;
    merged.add(tr.key);
    const o = prev.objects[tr.key] ?? next.objects[tr.key];
    if (!o) continue;
    // Copies disappear shortly after landing. Their glows stay at the end of the flight.
    const path = pathOf(tl, tr.key, tr.start, tr.start + tr.dur);
    const flight = { motion: () => path, meshMotion: path };
    if (tr.key in next.objects) add('triple.spawn', tr.key, tr.start, placeOf(sampler.at(tr.key, tr.start) ?? o), flight);
    else {
      add('triple.merge', tr.key, tr.start, placeOf(o), {
        ...flight, tokenOnly: revealAt === tr.start, ...(o.kind === 'hand' ? { run: 'hand' } : {}),
      });
      revealAt = tr.start;
    }
  }
  // A golden card the choreography did not bring out of its copies comes together in the hand.
  for (const o of Object.values(next.objects)) {
    // After a turn of the table (a triple at the start of a turn): over the tavern (QA K3b Q11).
    if (o.kind === 'hand' && o.golden && kind !== 'Receive' && !(o.key in prev.objects) && !merged.has(o.key)) {
      add('triple.merge', o.key, turn ?? 0, placeOf(o), { run: 'hand' });
    }
  }

  // Confirmed: the heroes not picked break up where they stood (`hero.choice.out`, the DEATH spell of the hero choice's
  // actors, P2i): white flakes and cyan sparks from 7.85 s, as the cards are gone (7.6-7.7).
  for (const [key, a] of Object.entries(prev.objects)) {
    if (roleOf(key) !== 'hero' || a.used || key in next.objects) continue;
    add('hero.choice.out', key, SCREEN_MS.choiceOut, placeOf(a));
  }

  // The Deity's sigil triggers (its progress rises; the last trigger wakes the Deity): its FSM's `Starburst` flashes
  // `FX_StarBurst` under the number (P2k `hero.deity.action`; recording 156.9-157.7 waking, 199.3-199.9 under "2/3"),
  // from the FSM's start, ahead of the step as the number's pop (`SCREEN_MS.deityProgress.lead`). Waking, it goes
  // over with the medallion and flashes over its dark face (`flipMotion`).
  for (const side of ['L', 'O'] as const) {
    const key = KEYS.deity(side);
    const a = prev.objects[key];
    const z = next.objects[key];
    if (!a || !z) continue;
    const wakes = z.used && !a.used;
    if (z.attack > a.attack || wakes) {
      add('hero.deity.action', key, -SCREEN_MS.deityProgress.lead, { ...placeOf(a), fit: STARBURST_FIT },
        wakes ? { motion: flipMotion(STARBURST_FIT) } : {});
    }
  }

  // The hero choice's banner: its purple motes and smoke (`BannerBacon`'s `FX_Anomaly_*`, P2k
  // `hero.choice.banner.motes`; recording 0:02-7.6) loop from its coming in until it is gone after Confirm (7.6-7.7:
  // the haze goes with it), at the banner's place and size (the effect's root has the prefab's 1.75 of its own).
  const banner = next.objects[KEYS.banner];
  if (banner && !(KEYS.banner in prev.objects)) {
    add('hero.choice.banner.motes', KEYS.banner, 0, { at: [banner.x, banner.y, banner.z], yaw: 0, scale: banner.scale / BANNER_ROOT },
      { until: tl.duration + SCREEN_MS.heroOut, stopAt: (tl.duration + SCREEN_MS.heroOut) / 1000 });
  }

  // The combat's end: the hero's hit by the damage, and a hero knocked out by it.
  if (kind === 'CombatEnd') {
    const won = step.frame.result === 'WIN';
    const amount = won ? step.frame.dealt : step.frame.taken;
    const heroes = Object.values(prev.objects).filter((o) => o.kind === 'hero');
    const ours = heroes.find((o) => o.side === 'L');
    const theirs = heroes.find((o) => o.side === 'O');
    if (ours && theirs && amount > 0) {
      const [hitter, hit] = won ? [ours, theirs] : [theirs, ours];
      if (impact !== null) {
        const flash = impactOf(amount, true);
        if (tl.strike?.impact !== false) add(flash, hit.key, impact - (FLASH_LEAD[flash] ?? 0), placeOf(hit, facing(hit, hitter)));
        // The hero's finisher flies from its place (`Spell`, m_Location 2: the source), turned as its prefab stands.
        if (tl.strike) add(tl.strike.effect, hitter.key, tl.strike.start, { at: [hitter.x, hitter.y, hitter.z], yaw: tl.strike.yaw, scale: 1 },
          tl.strike.shakes ? { shakes: tl.strike.shakes } : {});
        // On each survivor of the winner its stars, as many as its tier (the opponent's run has one), one survivor
        // after another; they fly to the winner's attack gem and burst there, and the hero rises once the last burst
        // has faded (choreo `endRoundLead`, QA K3b Q9).
        const survivors = roundSurvivors(prev, won).sort((x, y) => x.x - y.x);
        // The burst's last sparks do not fall on in the empty niche once the hero has left it (QA K3b m15).
        const rise = tl.strike?.start ?? Math.min(...tl.tracks.filter((tr) => tr.key === hitter.key && tr.lane === 'windup').map((tr) => tr.start));
        const until = Number.isFinite(rise) ? { until: rise } : {};
        survivors.forEach((m, k) => {
          const run = hitter.side === 'O' ? 'opponent' : String(Math.min(Math.max(m.tier, 1), 7));
          const hero: Vec3 = [hitter.x + HERO_GEM[0] - m.x, hitter.y + HERO_GEM[1] - m.y, hitter.z + HERO_GEM[2] - m.z];
          add('end.round.hero', m.key, k * VIDEO.starsStagger, { at: [m.x, m.y, m.z], yaw: 0, scale: 1 },
            { ...(run === '1' ? {} : { run }), motion: starMotion(hero), warp: hoverCut, ...until });
        });
      }
      // A hero knocked out (gone from the next snapshot): its explosion's State 3, the debris, lands three frames after
      // the choreography hides it (video 880.183 -> 880.233; P4i), whenever the data put State 3 (review P2g M1).
      const crater = tl.tracks.find((tr) => tr.key === hit.key && tr.prop === 'alpha' && tr.lane === 'crater');
      const debris = VIDEO.heroDebris - VIDEO.heroCrater;
      if (!(hit.key in next.objects) && crater) add('hero.death', hit.key, crater.start + debris - times.heroCrater, placeOf(hit), { cardId: hit.cardId });
    }
  }
  return out;
}

/** An effect playing in a frame: its event and the time into it (s). Rows are reused from frame to frame. */
export interface FxAt {
  event: FxEvent;
  t: number;
}

/** What the frame needs of the steps: their timelines, events and lengths. */
export interface FxSteps {
  readonly count: number;
  events(i: number): readonly FxEvent[];
  duration(i: number): number;
  /** The board the step ends on. */
  board(i: number): SceneState['board'];
  /** An object as the step leaves it (its snapshot); undefined when it is not there. */
  object(i: number, key: string): Obj | undefined;
}

/**
 * Effects that stay where their card landed (a summon's dust, a reborn's glow): their tail in a later step ends once
 * the card has moved or gone by then, as the game's hangs on its actor (QA K3b m15). So does the arrow of a triple.
 */
function staysWithCard(event: FxEvent): boolean {
  return event.key !== '' && (event.effect.startsWith('summon') || event.effect === 'reborn' || event.effect === 'triple.last');
}

/** The mist of a frozen card, gone with its ice in a later step. */
function thawed(steps: FxSteps, step: number, event: FxEvent): boolean {
  return event.effect === 'frozen' && event.run === undefined && steps.object(step, event.key)?.frozen === false;
}

/** The card of `key` stands at the end of step `step` where step `i` left it. */
function stillThere(steps: FxSteps, i: number, step: number, key: string): boolean {
  const a = steps.object(i, key);
  const b = steps.object(step, key);
  return a !== undefined && b !== undefined && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.z - b.z) < 0.01;
}

/**
 * The effects of step `step` at `t` ms (x1) into it, steps `from`..`step` having played right on one after another:
 * its own events and what is left of the earlier ones, over the board `board` only. Written into the first rows of
 * `out` (made once, then reused); returns how many.
 */
export function playingAt(
  steps: FxSteps, step: number, t: number, from: number, board: SceneState['board'], out: FxAt[], limit: number,
): number {
  let n = 0;
  let offset = t;
  for (let i = step; i >= Math.max(from, 0); i--) {
    if (i < step) {
      // A tail never crosses a turn of the table: what the last tavern left does not show in the next one.
      if (steps.board(i) !== board) break;
      offset += steps.duration(i);
    }
    if (offset > limit + steps.duration(i)) break;
    for (const event of steps.events(i)) {
      if (event.board !== board) continue;
      if (event.until !== undefined && offset >= event.until) continue;
      if (i < step && staysWithCard(event) && !stillThere(steps, i, step, event.key)) continue;
      if (i < step && thawed(steps, step, event)) continue;
      const since = (offset - event.start) / 1000;
      if (since < 0) continue;
      const te = event.warp ? event.warp(since) : since;
      const row = out[n];
      if (row) {
        row.event = event;
        row.t = te;
      } else {
        out.push({ event, t: te });
      }
      n++;
    }
  }
  return n;
}
