// The particle effects of a Constructed step on P2l's table (P4t): the standard game's own (`std.*` of particles.json,
// docs/assets.md "The standard game (P2l)": a card into and out of the hand, a weapon's and a location's coming and
// going, a secret revealed, a new crystal) and the shared ones (an attack's impact, a divine shield, a death, a summon),
// read off the step's timeline as the Battlegrounds lane does (`fx/track.ts`): an event starts where the choreography
// shows what it is about. The client's spells of each card (a fireball's own) are not in the pack.
import type { CnReplay, CnStep } from '@hearthpulse/hpr';
import { sceneAt, type Timeline } from '../choreo.ts';
import { hashOf } from '../fx/emit.ts';
import { type FxEvent } from '../fx/track.ts';
import { healPlace, type HealEvent } from '../fx/heal.ts';
import type { Place } from '../fx/world.ts';
import type { Vec3 } from '../layout.ts';
import type { Obj, SceneState } from '../model.ts';
import { CAST, CLIENT, VIDEO } from '../timings.ts';
import { CN_MS, FATIGUE_HIT, fatigueAt, strikesOf } from './choreo.ts';
import { newCrystals } from './crystals.ts';
import { goneAfter } from './deaths.ts';
import { fatigueChange } from './fatigue.ts';
import { LOCK_LIFT, lockClass } from './badges.ts';
import { STD } from './layout.ts';
import { echoes, HAND_HOLD } from './moves.ts';
import { readLook, STD_KEYS } from './standard.ts';
import { hasRope, ropeRanOut } from './rope.ts';
import { triggerEffects } from './triggers.ts';

/** The divine shield's shards 0.6 s into its death, drawn at 0.73 of their size (`fx/track.ts`, the recording). */
const SHIELD_SHARDS = 600;
const SHIELD_FIT = 0.73;
/** `Card_Play_Ally_SummonIn` lands its dust at 0.983 s (`fx/track.ts`). */
const SUMMON_DUST = 0.983;
/** A location's (`Card_Play_Location_SummonIn`, `_Opponent`): when the dust plays, and when after its start it lands (docs/fidelity.md, row 41). */
const LOCATION_DUST = { L: [0.983, 0.5], O: [0.913, 0.43] } as const;
/** `Card_Play_Ally_Enchantment_Positive`: its Death stops the motes (particles.json `length`, `fx/track.ts`). */
const BUFF_LENGTH = 1.2;

function landing(land: number, dust: number): (t: number) => number {
  return (t) => (t < land ? (t * dust) / land : t + dust - land);
}

/** The way of a card that takes its effect along (its spell hangs on the actor): offsets from where it is at `start`. */
function wayOf(tl: Timeline, key: string, start: number, end: number): Pick<FxEvent, 'motion' | 'meshMotion'> {
  const n = Math.ceil((end - start) / WAY_STEP) + 1;
  const xs: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const o = sceneAt(tl, Math.min(start + i * WAY_STEP, end)).objects[key];
    if (o) xs.push([o.x, o.y + o.lift, o.z]);
  }
  const path = (t: number, out: Float64Array): boolean => {
    const f = Math.min(Math.max((t * 1000) / WAY_STEP, 0), xs.length - 1);
    const a = xs[Math.floor(f)], z = xs[Math.ceil(f)], from = xs[0];
    if (!a || !z || !from) return false;
    for (let k = 0; k < 3; k++) out[k] = (a[k] as number) + ((z[k] as number) - (a[k] as number)) * (f % 1) - (from[k] as number);
    return true;
  };
  return { motion: () => path, meshMotion: path };
}
/** An effect held over its place, `up` by its time (ms). */
function upBy(up: (ms: number) => number): Pick<FxEvent, 'motion' | 'meshMotion'> {
  const path = (t: number, out: Float64Array): boolean => { out[0] = 0; out[1] = up(t * 1000); out[2] = 0; return true; };
  return { motion: () => path, meshMotion: path };
}
/** The samples of `wayOf` (ms). */
const WAY_STEP = 1000 / 60;

function placeOf(o: Pick<Obj, 'x' | 'y' | 'z' | 'lift' | 'scale'>, yaw = 0): Place {
  return { at: [o.x, o.y + o.lift, o.z], yaw, scale: o.scale };
}

function facing(to: Obj, from: Obj): number {
  const dx = from.x - to.x, dz = from.z - to.z;
  return dx === 0 && dz === 0 ? 0 : (Math.atan2(-dx, -dz) * 180) / Math.PI;
}

/** The hand card's own variant of an effect by the card's type (`std.hand.summon.spell`, …; a minion's is the plain one). */
function byType(base: string, type: string, own: readonly string[]): string {
  const t = type.toLowerCase();
  return own.includes(t) ? `${base}.${t}` : base;
}

/** The effects a Constructed replay on P2l's table can play, from its steps (the downloads follow it). */
export function cnNeededEffects(replay: CnReplay): Set<string> {
  const want = new Set<string>([
    'std.hand.summon', 'std.hand.summon.spell', 'std.hand.summon.weapon', 'std.hand.summon.location', 'std.hand.summon.hero',
    'std.hidden.summon', 'std.hand.out', 'std.hand.out.weapon', 'std.hand.out.location', 'std.hand.out.hero',
    'std.hand.out.spell', 'std.hidden.out', 'std.hidden.out.weapon', 'std.hidden.out.hero', 'std.mana.spawn', 'summon', 'summon.opponent',
    'summon.premium', 'death', 'deathrattle', 'hero.death', 'std.hero.win', 'std.heal', 'std.heal.hero', 'buff',
  ]);
  for (const effect of triggerEffects(replay)) want.add(effect);
  if (hasRope(replay)) want.add('turn.timer').add('turn.timer.end');
  if (replay.steps.some(({ changes }) => changes.some((c) => (c.kind === 'tag' && c.tag === 'SECRET_LOCKED') || (c.kind === 'show' && (c.tags.SECRET_LOCKED ?? 0) > 0)))) want.add('std.secret.locked');
  for (const [i, { frame, changes }] of replay.steps.entries()) {
    // A turn started with an empty deck: the Fatigue card and its strike (`constructedContexts`).
    const before = replay.steps[i - 1]?.frame;
    if (changes.some(fatigueChange) || (frame.kind === 'TurnStart' && frame.active && before && before.players[frame.active].deck === 0 && frame.playerTurn > 1)) {
      want.add('std.fatigue.death').add('std.hero.fatigue');
    }
    if (frame.kind === 'Attack' && frame.actor) want.add(cnImpactOf(frame.actor.attack));
    for (const c of frame.cards) {
      if (c.divineShield) want.add('divine.shield.pop');
      if (c.taunt) want.add(c.type === 'HERO' ? 'std.hero.taunt' : 'taunt');
      if (c.windfury) want.add('windfury.burst');
      if (c.frozen) want.add(c.type === 'HERO' ? 'std.hero.frozen' : 'frozen');
      if (c.reborn) want.add('reborn');
      if (c.type === 'WEAPON') want.add('std.weapon.death').add('std.weapon.summon').add('std.weapon.summon.opponent');
      if (c.type === 'LOCATION') want.add('std.location.summon').add('std.location.summon.opponent').add('std.location.death');
      if (c.asleep) want.add('std.zzz');
      if (c.zone === 'SECRET') for (const k of ['mage', 'hunter', 'paladin', 'rogue', 'wanderer']) want.add(`std.secret.banner.${k}`);
      if (c.zone === 'SECRET' && c.questTotal > 0) want.add('std.quest.trigger').add('std.quest.complete');
    }
  }
  return want;
}

/** The impact by the damage dealt (layout.json `attack.AttackSpellController`, 37.2.2): one table for minions and heroes. */
const IMPACTS: readonly (readonly [from: number, effect: string])[] = [[8, 'hero.impact.mega'], [6, 'hero.impact.large'], [3, 'hero.impact']];
export const cnImpactOf = (damage: number): string => IMPACTS.find(([from]) => damage >= from)?.[1] ?? 'hero.impact.small';

/** The Fatigue card's smoke is hidden this long after it bursts (ms): its FSM waits 3 s, then `NoneState` hides `SmokeRenderPlane`. */
const FATIGUE_SMOKE = 3000;

/** The step's effects, worked out once per timeline. */
const memo = new WeakMap<Timeline, readonly FxEvent[]>();

/** `before`: the step before, whether its turn ran out under the rope. */
export function cnFxEvents(tl: Timeline, step: CnStep, index: number, before?: CnStep): readonly FxEvent[] {
  let list = memo.get(tl);
  if (!list) memo.set(tl, (list = build(tl, step, index, before)));
  return list;
}

function build(tl: Timeline, step: CnStep, index: number, before: CnStep | undefined): FxEvent[] {
  const out: FxEvent[] = [];
  const { prev, next } = tl;
  const board = next.board;
  const add = (effect: string, key: string, start: number, place: Place, extra: Partial<Pick<FxEvent, 'run' | 'warp' | 'stopAt' | 'cardId' | 'until' | 'motion' | 'meshMotion' | 'attacker'>> = {}): void => {
    out.push({ effect, key, start, seed: hashOf(index, key, effect, Math.round(start)), place, board, ...extra });
  };
  const at = (key: string, ms: number): Obj | undefined => {
    const s: SceneState = ms >= tl.duration ? next : sceneAt(tl, ms);
    return s.objects[key] ?? prev.objects[key] ?? next.objects[key];
  };
  const firstTrack = (key: string, lane: string, prop?: string): number | null => {
    let t: number | null = null;
    for (const tr of tl.tracks) if (tr.key === key && tr.lane === lane && (prop === undefined || tr.prop === prop)) t = Math.min(t ?? Infinity, tr.start);
    return t;
  };
  const frame = step.frame;
  const actor = frame.actor ? `c${String(frame.actor.id)}` : null;
  const target = frame.target ? `c${String(frame.target.id)}` : null;
  const impact = tl.impact;
  /** When a minion that fell asleep in this step is down: ours landing from the hand, a summon's drop, else its last move. */
  const zzzStart = (key: string): number => {
    const summon = firstTrack(key, 'summon');
    if (summon !== null) return summon + CLIENT.spawn;
    return tl.tracks.filter((tr) => tr.key === key).reduce((m, tr) => Math.max(m, tr.start + tr.dur), 0);
  };

  // The turn's time ran out: the button smokes as the rope goes, the camera shakes (`render/shake.ts`). The prefab stands
  // at the table's root.
  if (ropeRanOut(step, before)) add('turn.timer.end', STD_KEYS.endTurn, 0, { at: [0, 0, 0], yaw: 0, scale: 1 });
  // The star of a card that triggers, before what it does; the attacker's where it stands.
  for (const s of tl.stars ?? []) {
    const o = frame.kind === 'Attack' && s.key === actor ? next.objects[s.key] ?? prev.objects[s.key] : at(s.key, s.at);
    // A used hero power lies on its face, its badge and the star under it.
    if (o && o.alpha > 0 && Math.abs(o.roll) < 90) add(s.effect, s.key, s.at, placeOf(o));
  }

  // An attack's impact at the defender, by the damage, facing the attacker.
  if (frame.kind === 'Attack' && actor && target && impact !== null) {
    const a = prev.objects[actor], d = prev.objects[target];
    if (a && d) add(cnImpactOf(a.attack), target, impact, placeOf(d, facing(d, a)), { attacker: actor });
  }
  // Divine shields lost on the table (the large card and one of the hand only become another card).
  if (impact !== null) {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.kind === 'minion' && a.shield === 1 && next.objects[key]?.shield === 0) add('divine.shield.pop', key, (firstTrack(key, 'impact', 'shield') ?? impact) + VIDEO.shieldHold - SHIELD_SHARDS, { ...placeOf(a), fit: SHIELD_FIT });
    }
  }
  // A healing: its green number as the health rises, as long as a hit's.
  for (const tr of tl.tracks) {
    const o = tr.lane === 'impact' && tr.prop === 'health' && Number(tr.to) > Number(tr.from) ? at(tr.key, tr.start) : undefined;
    if (!o) continue;
    const effect = o.kind === 'hero' ? 'std.heal.hero' : 'std.heal';
    const event: HealEvent = {
      effect, key: tr.key, start: tr.start, seed: 0, place: healPlace(effect, o), board, until: tr.start + CN_MS.splat, heal: Number(tr.to) - Number(tr.from),
    };
    out.push(event);
  }
  // A minion's numbers grown by a buff: the sparks drawn in, the star, then the motes.
  for (const [key, o] of Object.entries(next.objects)) {
    const start = o.kind === 'minion' ? firstTrack(key, 'pulse', 'flash') : null;
    if (start !== null) add('buff', key, start, placeOf(o), { stopAt: BUFF_LENGTH });
  }
  // What a minion is or stops being where it stands: a taunt's sparks, the windfury's curls, the mist of a freeze and
  // its shards, the reborn's motes as they fly off (the pictures themselves: `looks.ts`).
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (z.kind !== 'minion' || a?.kind !== 'minion') continue;
    const when = (prop: string): number => tl.tracks.find((tr) => tr.key === key && tr.prop === prop)?.start ?? 0;
    if (z.taunt && !a.taunt) add('taunt', key, when('taunt'), placeOf(z));
    if (z.windfury && !a.windfury) add('windfury.burst', key, when('windfury'), placeOf(z));
    if (z.frozen && !a.frozen) add('frozen', key, when('frozen'), placeOf(z));
    if (a.frozen && !z.frozen) add('frozen', key, when('frozen'), placeOf(z), { run: 'Death' });
    if (a.reborn && !z.reborn) add('reborn', key, when('reborn'), placeOf(z), { run: 'Death' });
  }
  // A hero's freeze comes with its mist and breaks into shards; its taunt breaks into sparks; a secret's lock shuts with its own (`badges.ts` draws both).
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    const when = (prop: string): number => tl.tracks.find((tr) => tr.key === key && tr.prop === prop)?.start ?? 0;
    if (z.kind === 'hero' && a?.kind === 'hero' && z.frozen !== a.frozen) add('std.hero.frozen', key, when('frozen'), placeOf(z), z.frozen ? {} : { run: 'Death' });
    if (z.kind === 'hero' && a?.kind === 'hero' && a.taunt && !z.taunt) add('std.hero.taunt', key, when('taunt'), placeOf(z), { run: 'Death' });
    if (z.kind === 'secret' && z.locked && a?.kind === 'secret' && !a.locked && lockClass(z.look)) {
      const place = placeOf(z);
      add('std.secret.locked', key, when('locked'), { ...place, at: [place.at[0], place.at[1] + LOCK_LIFT, place.at[2]] });
    }
  }
  // A hero knocked out: its explosion starts its State 3 (the hiding) before; ours is the client's Lose_Impact
  // (`hero.death`), the opponent's when we win the Win spell (`std.hero.win`: its crater, fireworks); in a tie both are
  // the Lose_Impact (the draw's own spell is not in the pack). The debris carry the hero's portrait.
  const knocked = tl.tracks.filter((tr) => tr.lane === 'crater' && tr.prop === 'alpha' && prev.objects[tr.key]?.kind === 'hero');
  const ours = knocked.some((tr) => prev.objects[tr.key]?.side === 'L');
  for (const tr of knocked) {
    const o = prev.objects[tr.key] as Obj;
    const effect = o.side === 'O' && !ours ? 'std.hero.win' : 'hero.death';
    add(effect, tr.key, tr.start - CN_MS.heroExplode, placeOf(o), { cardId: o.cardId });
  }
  // The Fatigue card going in smoke as its damage lands, and the hero's strike (it waits 1 s; CN_MS).
  const tired = next.objects[STD_KEYS.fatigue];
  // Of several cards in one step only the last goes in smoke: it hangs for 3 s and would hide the next one's number.
  const strikes = tired ? strikesOf(step, next) : [];
  for (const [i, strike] of strikes.entries()) {
    const when = fatigueAt(impact ?? 0, i) + FATIGUE_HIT;
    if (tired && i === strikes.length - 1) add('std.fatigue.death', STD_KEYS.fatigue, when, placeOf(tired), { until: when + FATIGUE_SMOKE });
    const hero = Object.values(prev.objects).find((o) => o.kind === 'hero' && o.side === strike.side);
    if (hero) add('std.hero.fatigue', hero.key, when - CN_MS.fatigueStrike, placeOf(hero));
  }
  // A quest's progress rising (QuestController: FX_Quest_Trigger as the x/y grows) and a quest completed (its Death:
  // FX_Quest_Complete) as its trigger lands, or as it leaves its zone done.
  for (const [key, a] of Object.entries(prev.objects)) {
    if (a.kind !== 'secret' || a.look !== 'std:quest' || a.health <= 0) continue;
    const z = next.objects[key];
    const when = impact ?? (frame.kind === 'TurnStart' ? CN_MS.turnStart / 2 : 0);
    if (z?.kind === 'secret' && z.attack > a.attack) add('std.quest.trigger', key, when, placeOf(z));
    if (z ? z.attack >= z.health && a.attack < a.health : a.attack < a.health) add('std.quest.complete', key, when, placeOf(z ?? a));
  }
  // Deaths: a minion's debris, a weapon's and a location's own.
  const dead = new Set<string>();
  for (const tr of tl.tracks) {
    if (tr.lane !== 'death' || tr.prop !== 'alpha' || dead.has(tr.key)) continue;
    dead.add(tr.key);
    const o = prev.objects[tr.key];
    if (!o) continue;
    // Its spell hides it as the debris fly.
    const start = tr.start - goneAfter(o);
    // Where it stands by then: its row may have made room for the card that kills it.
    const place = placeOf({ ...o, x: at(tr.key, Math.max(start - 1, 0))?.x ?? o.x });
    if (o.kind === 'minion') {
      add('death', tr.key, start, place);
      if (o.deathrattle) add('deathrattle', tr.key, start, place);
    } else if (o.kind === 'weapon') add('std.weapon.death', tr.key, start, place);
    else if (o.kind === 'location') add('std.location.death', tr.key, start, place);
  }
  // Summons dropping in, minions and locations, our card's from the hand among them.
  for (const tr of tl.tracks) {
    if (tr.lane !== 'summon' || tr.prop !== 'alpha') continue;
    const o = next.objects[tr.key];
    if (!o || out.some((e) => e.key === tr.key && /^(std\.location\.)?summon/.test(e.effect))) continue;
    if (o.kind === 'location') {
      const [dust, land] = LOCATION_DUST[o.side === 'O' ? 'O' : 'L'];
      add(o.side === 'O' ? 'std.location.summon.opponent' : 'std.location.summon', tr.key, tr.start, placeOf({ ...o, x: at(tr.key, tr.start)?.x ?? o.x }), { warp: landing(land, dust) });
    } else add(o.golden ? 'summon.premium' : o.side === 'O' ? 'summon.opponent' : 'summon', tr.key, tr.start, placeOf(at(tr.key, tr.start) ?? o), {
      warp: landing(CLIENT.spawn / 1000, SUMMON_DUST), ...wayOf(tl, tr.key, tr.start, tr.start + CLIENT.spawn),
    });
  }
  // A weapon equipped: the client's own weapon summon by its side (`moves.ts` `equip`).
  for (const o of Object.values(next.objects)) {
    const start = o.kind === 'weapon' && frame.kind !== 'Start' && frame.kind !== 'Mulligan' ? firstTrack(o.key, 'appear', 'alpha') : null;
    if (start !== null) add(o.side === 'O' ? 'std.weapon.summon.opponent' : 'std.weapon.summon', o.key, start, placeOf(o));
  }

  // Cards out of a hand as they are played: ours by their type, the opponent's card back.
  if (frame.kind === 'Play') {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.kind !== 'hand') continue;
      const z = next.objects[key];
      if (z?.kind === 'hand') continue;
      const type = a.cardId === '' ? (frame.actor?.type ?? '') : readLook(a.look).type;
      const effect = a.cardId === '' ? byType('std.hidden.out', type, ['weapon', 'hero']) : byType('std.hand.out', type, ['weapon', 'location', 'hero']);
      // A spell goes out of where it was shown large.
      if (a.cardId !== '' && type === 'SPELL') continue;
      // The effect goes up with the card, flat over the table by then (ours) or as it was held.
      add(effect, key, 0, placeOf(a, a.cardId === '' ? a.rot : 0), wayOf(tl, key, 0, a.cardId === '' ? CN_MS.hiddenRise : CN_MS.handRise));
    }
  }
  // Our spell out of the place it was shown large in: its glow rises with it, its rays burst as it is hidden.
  const cast = tl.tracks.find((tr) => tr.lane === 'cast' && tr.prop === 'lift');
  const spell = cast && next.objects[cast.key];
  if (spell) add('std.hand.out.spell', cast.key, cast.start, placeOf(spell), wayOf(tl, cast.key, cast.start, cast.start + CAST.rise));
  // Cards into a hand: drawn, created, given back, as they arrive.
  for (const o of Object.values(next.objects)) {
    if (o.kind !== 'hand' || o.key in prev.objects || o.key.startsWith('cn:')) continue;
    const from = firstTrack(o.key, 'appear', 'alpha');
    if (from === null || frame.kind === 'Start' || frame.kind === 'Mulligan') continue;
    // A drawn card is there from the deck as its spell shows it; the glow of the opponent's follows its wait.
    const flight = tl.tracks.find((tr) => tr.key === o.key && tr.lane === 'appear' && tr.prop === 'x');
    const there = flight ? flight.start + flight.dur : null;
    if (o.cardId === '') {
      const { wait, rise, back, down } = CN_MS.hiddenIn;
      const held = (t: number): number => (t < wait ? 0 : t < back ? 1 - Math.max(1 - (t - wait) / rise, 0) ** 2 : Math.max(1 - (t - back) / down, 0) ** 2);
      add('std.hidden.summon', o.key, there === null ? from : there - wait, placeOf(o, o.rot), upBy((t) => HAND_HOLD.hidden * held(t)));
    } else {
      const { shown, echo, down } = CN_MS.handIn;
      const effect = byType('std.hand.summon', readLook(o.look).type, ['spell', 'weapon', 'location', 'hero']);
      const lines = !echoes(o);
      add(effect, o.key, there === null ? from : there - (lines ? shown : echo), placeOf(o, o.rot),
        lines ? upBy((t) => HAND_HOLD.ours * Math.min(Math.max(1 - (t - shown) / down, 0), 1)) : {});
    }
  }
  // A secret revealed (gone from its zone outside a play of it): the banner of its class as it goes, after the card that set it off.
  if (frame.kind !== 'Play' || frame.by !== null) {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.kind !== 'secret' || key in next.objects) continue;
      const cls = (a.look ?? '').startsWith('std:secret:') ? (a.look ?? '').slice('std:secret:'.length) : null;
      if (cls) add(`std.secret.banner.${cls}`, key, firstTrack(key, 'leave', 'alpha') ?? 0, placeOf(a));
    }
  }
  // A minion asleep (`Obj.asleep`, the client's `EntityBase.IsAsleep`): its Zzz (`Card_Play_Ally_Zzz`, FX_Zzz looping)
  // from when it lands to the step's end, then again in the next step while it still sleeps; the step it wakes in
  // (the turn's change, where `Player.OnTurnChanged` wipes the Zzz) has none, and what was emitted lives out.
  for (const [key, z] of Object.entries(next.objects)) {
    if (z.kind !== 'minion' || !z.asleep) continue;
    const a = prev.objects[key];
    const start = a?.kind === 'minion' && a.asleep ? 0 : zzzStart(key);
    if (start >= tl.duration) continue;
    add('std.zzz', key, start, placeOf(z), { stopAt: (tl.duration - start) / 1000 });
  }
  // New crystals of ours, at the start of the turn or as what gave them lands.
  const crystals = newCrystals(prev, next);
  for (let i = crystals?.from ?? 0; i < (crystals?.to ?? 0); i++) {
    const [x, y, z] = STD.mana.first;
    // The prefab has the rack's scale itself.
    add('std.mana.spawn', STD_KEYS.mana('L'), frame.kind === 'TurnStart' ? 0 : impact ?? 0, { at: [x + i * STD.mana.step, y, z], yaw: 0, scale: 1 }, crystals?.temp(i) ? { run: 'temp' } : {});
  }
  return out;
}
