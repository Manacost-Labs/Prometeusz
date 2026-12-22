// The particle effects of a Constructed step on P2l's table (P4t): the standard game's own (`std.*` of particles.json,
// docs/assets.md "The standard game (P2l)": a card into and out of the hand, a weapon's and a location's coming and
// going, a secret revealed, a new crystal) and the shared ones (an attack's impact, a divine shield, a death, a summon),
// read off the step's timeline as the Battlegrounds lane does (`fx/track.ts`): an event starts where the choreography
// shows what it is about. The client's spells of each card (a fireball's own) are not in the pack.
import type { CnReplay, CnStep } from '@hearthpulse/hpr';
import { sceneAt, type Timeline } from '../choreo.ts';
import { hashOf } from '../fx/emit.ts';
import { impactOf, type FxEvent } from '../fx/track.ts';
import { healPlace, type HealEvent } from '../fx/heal.ts';
import type { Place } from '../fx/world.ts';
import type { Obj, SceneState } from '../model.ts';
import { CLIENT, VIDEO } from '../timings.ts';
import { CN_MS, FATIGUE_HIT, fatigueAt, strikesOf } from './choreo.ts';
import { newCrystals } from './crystals.ts';
import { fatigueChange } from './fatigue.ts';
import { STD } from './layout.ts';
import { readLook, STD_KEYS } from './standard.ts';

/** `Card_Play_Ally_Death`: the debris 0.5 s after its birth, as the portrait goes (as `fx/track.ts`). */
const DEATH_DEBRIS = 500;
/** The divine shield's shards 0.6 s into its death, drawn at 0.73 of their size (`fx/track.ts`, the recording). */
const SHIELD_SHARDS = 600;
const SHIELD_FIT = 0.73;
/** `Card_Play_Ally_SummonIn` lands its dust at 0.983 s (`fx/track.ts`). */
const SUMMON_DUST = 0.983;
/** `Card_Play_Ally_Enchantment_Positive`: its Death stops the motes (particles.json `length`, `fx/track.ts`). */
const BUFF_LENGTH = 1.2;

function landing(ms: number): (t: number) => number {
  const land = ms / 1000;
  return (t) => (t < land ? (t * SUMMON_DUST) / land : t + SUMMON_DUST - land);
}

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
    'std.hidden.out', 'std.hidden.out.weapon', 'std.hidden.out.hero', 'std.mana.spawn', 'summon', 'summon.opponent',
    'summon.premium', 'death', 'deathrattle', 'hero.death', 'std.hero.win', 'std.heal', 'std.heal.hero', 'buff',
  ]);
  for (const [i, { frame, changes }] of replay.steps.entries()) {
    // A turn started with an empty deck: the Fatigue card and its strike (`constructedContexts`).
    const before = replay.steps[i - 1]?.frame;
    if (changes.some(fatigueChange) || (frame.kind === 'TurnStart' && frame.active && before && before.players[frame.active].deck === 0 && frame.playerTurn > 1)) {
      want.add('std.fatigue.death').add('std.hero.fatigue');
    }
    if (frame.kind === 'Attack' && frame.actor) want.add(impactOf(frame.actor.attack, frame.actor.type === 'HERO'));
    for (const c of frame.cards) {
      if (c.divineShield) want.add('divine.shield.pop');
      if (c.type === 'WEAPON') want.add('std.weapon.death').add('std.weapon.summon').add('std.weapon.summon.opponent');
      if (c.type === 'LOCATION') want.add('std.location.summon').add('std.location.summon.opponent').add('std.location.death');
      if (c.asleep) want.add('std.zzz');
      if (c.zone === 'SECRET') for (const k of ['mage', 'hunter', 'paladin', 'rogue', 'wanderer']) want.add(`std.secret.banner.${k}`);
      if (c.zone === 'SECRET' && c.questTotal > 0) want.add('std.quest.trigger').add('std.quest.complete');
    }
  }
  return want;
}

/** The Fatigue card's smoke is hidden this long after it bursts (ms): its FSM waits 3 s, then `NoneState` hides `SmokeRenderPlane`. */
const FATIGUE_SMOKE = 3000;

/** The step's effects, worked out once per timeline. */
const memo = new WeakMap<Timeline, readonly FxEvent[]>();

export function cnFxEvents(tl: Timeline, step: CnStep, index: number): readonly FxEvent[] {
  let list = memo.get(tl);
  if (!list) memo.set(tl, (list = build(tl, step, index)));
  return list;
}

function build(tl: Timeline, step: CnStep, index: number): FxEvent[] {
  const out: FxEvent[] = [];
  const { prev, next } = tl;
  const board = next.board;
  const add = (effect: string, key: string, start: number, place: Place, extra: Partial<Pick<FxEvent, 'run' | 'warp' | 'stopAt' | 'cardId' | 'until'>> = {}): void => {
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
    if (frame.kind === 'Play' && key === actor && prev.objects[key]?.kind === 'hand') return CN_MS.flight;
    const summon = firstTrack(key, 'summon');
    if (summon !== null) return summon;
    return tl.tracks.filter((tr) => tr.key === key).reduce((m, tr) => Math.max(m, tr.start + tr.dur), 0);
  };

  // An attack's impact at the defender, by the damage, facing the attacker.
  if (frame.kind === 'Attack' && actor && target && impact !== null) {
    const a = prev.objects[actor], d = prev.objects[target];
    if (a && d) add(impactOf(a.attack, a.kind === 'hero'), target, impact, placeOf(d, facing(d, a)));
  }
  // Divine shields lost.
  if (impact !== null) {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.shield === 1 && next.objects[key]?.shield === 0) add('divine.shield.pop', key, impact + VIDEO.shieldHold - SHIELD_SHARDS, { ...placeOf(a), fit: SHIELD_FIT });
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
    const start = o.kind === 'minion' ? firstTrack(key, 'pulse', 'pop') : null;
    if (start !== null) add('buff', key, start, placeOf(o), { stopAt: BUFF_LENGTH });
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
    if (tr.lane !== 'death' || tr.prop !== 'dissolve' || dead.has(tr.key)) continue;
    dead.add(tr.key);
    const o = prev.objects[tr.key];
    if (!o) continue;
    const place = placeOf(at(tr.key, tr.start) ?? o);
    if (o.kind === 'minion') {
      add('death', tr.key, tr.start + CN_MS.dissolve * 0.6 - DEATH_DEBRIS, place);
      if (o.deathrattle) add('deathrattle', tr.key, tr.start, place);
    } else if (o.kind === 'weapon') add('std.weapon.death', tr.key, tr.start, place);
    else if (o.kind === 'location') add('std.location.death', tr.key, tr.start, place);
  }
  // Summons dropping in, and our minion landing from the hand.
  for (const tr of tl.tracks) {
    if (tr.lane !== 'summon' || tr.prop !== 'alpha') continue;
    const o = next.objects[tr.key];
    if (!o || out.some((e) => e.key === tr.key && e.effect.startsWith('summon'))) continue;
    add(o.golden ? 'summon.premium' : o.side === 'O' ? 'summon.opponent' : 'summon', tr.key, tr.start, placeOf(o), { warp: landing(CLIENT.spawn) });
  }
  if (frame.kind === 'Play' && actor) {
    const z = next.objects[actor], a = prev.objects[actor];
    if (z && a?.kind === 'hand') {
      if (z.kind === 'minion') add(z.golden ? 'summon.premium' : 'summon', actor, CN_MS.flight, placeOf(z), { warp: landing(500) });
      if (z.kind === 'location') add(z.side === 'O' ? 'std.location.summon.opponent' : 'std.location.summon', actor, CN_MS.flight, placeOf(z));
    }
  }
  // A weapon or location of the opponent's, shown large first, comes as the large card goes.
  for (const o of Object.values(next.objects)) {
    if (o.key in prev.objects || o.side !== 'O' || (o.kind !== 'location')) continue;
    add('std.location.summon.opponent', o.key, firstTrack(o.key, 'appear') ?? 0, placeOf(o));
  }
  // A weapon equipped (CN-3): the client's own weapon summon by its side, as it shows (the step's first track of it).
  for (const o of Object.values(next.objects)) {
    if (o.key in prev.objects || o.kind !== 'weapon') continue;
    const first = tl.tracks.filter((tr) => tr.key === o.key).reduce((m, tr) => Math.min(m, tr.start), Infinity);
    add(o.side === 'O' ? 'std.weapon.summon.opponent' : 'std.weapon.summon', o.key, Number.isFinite(first) ? first : 0, placeOf(o));
  }

  // Cards out of a hand as they are played: ours by their type, the opponent's card back.
  if (frame.kind === 'Play') {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.kind !== 'hand') continue;
      const z = next.objects[key];
      if (z?.kind === 'hand') continue;
      const type = a.cardId === '' ? (frame.actor?.type ?? '') : readLook(a.look).type;
      const effect = a.cardId === '' ? byType('std.hidden.out', type, ['weapon', 'hero']) : byType('std.hand.out', type, ['weapon', 'location', 'hero']);
      // A spell's own out is the Coin's (P2l): our spell goes large without it.
      if (a.cardId !== '' && type === 'SPELL') continue;
      add(effect, key, 0, placeOf(a));
    }
  }
  // Cards into a hand: drawn, created, given back, as they arrive.
  for (const o of Object.values(next.objects)) {
    if (o.kind !== 'hand' || o.key in prev.objects || o.key.startsWith('cn:')) continue;
    const end = tl.tracks.filter((tr) => tr.key === o.key && tr.lane === 'appear').reduce((m, tr) => Math.max(m, tr.start + tr.dur), 0);
    const effect = o.cardId === '' ? 'std.hidden.summon' : byType('std.hand.summon', readLook(o.look).type, ['spell', 'weapon', 'location', 'hero']);
    add(effect, o.key, Math.max(0, end - 120), placeOf(o));
  }
  // A secret revealed (gone from its zone outside a play of it): the banner of its class.
  if (frame.kind !== 'Play' || frame.by !== null) {
    for (const [key, a] of Object.entries(prev.objects)) {
      if (a.kind !== 'secret' || key in next.objects) continue;
      const cls = (a.look ?? '').startsWith('std:secret:') ? (a.look ?? '').slice('std:secret:'.length) : null;
      if (cls) add(`std.secret.banner.${cls}`, key, 0, placeOf(a));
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
