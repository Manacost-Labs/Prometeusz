// How the cards of a Constructed step move (`choreo.ts`): in and out, a play from the hand to the table, draws.
import type { CnSide, CnStep } from '@hearthpulse/hpr';
import { DEITY_FLIP } from '../screens/timings.ts';
import { keyed } from '../moves.ts';
import { keyOf, summons, type Builder, type Lane } from '../choreo.ts';
import { STEP_PROPS, type Obj, type SceneState } from '../model.ts';
import { CAST, CLIENT, PART } from '../timings.ts';
import { DECK, DECK_SCALE, PLAYED, PLAYED_SCALE, STD } from './layout.ts';
import { CN_KEYS } from './snapshot.ts';
import { readLook } from './standard.ts';
import { CN_MS, SOCKET_IN_OPPONENT, SOCKET_TURN_OPPONENT } from './times.ts';

/** Of a Constructed step, which card is which side's (for a drawn card's deck). */
const sideOf = (o: Obj | undefined): CnSide | null => (o?.side === 'L' || o?.side === 'O' ? o.side : null);

/** An object that comes: from unseen to its own opacity (a dimmed mulligan card, the large card at rest: 0). */
export function enter(b: Builder, key: string, at: number, dur: number, lift: number, lane: Lane): void {
  const z = b.after(key) as Obj;
  b.add(key, 'alpha', at, dur, 0, z.alpha, 'linear', lane);
  if (lift !== 0) b.add(key, 'lift', at, dur, lift, z.lift, 'outQuad', lane);
}

/** An object that goes: from its own opacity to none. */
export function leave(b: Builder, key: string, at: number, dur: number, lift: number, lane: Lane): void {
  const a = b.before(key) as Obj;
  b.add(key, 'alpha', at, dur, a.alpha, 0, 'linear', lane);
  if (lift !== 0) b.add(key, 'lift', at, dur, a.lift, a.lift + lift, 'inQuad', lane);
}

/** A weapon equipped from `at`: unseen in its glow, then there (`fx.ts` puts the glow by the lane `appear`). */
export function equip(b: Builder, key: string, at: number): void {
  // Without P2l's table there is no glow.
  if (b.next.board !== 'standard') {
    if (!b.before(key)) enter(b, key, at, PART.appear, 0, 'appear');
    return;
  }
  if (b.before(key)) b.add(key, 'alpha', 0, 0, 1, 1, 'step', 'main');
  b.add(key, 'alpha', at, CN_MS.weaponGlow, 0, 0, 'step', 'appear');
  b.add(key, 'alpha', at + CN_MS.weaponShown, 0, 0, (b.after(key) as Obj).alpha, 'step', 'tail');
}

/** From where `from` is to where the object ends, over `dur` (position, size, turn), with an arc of `arc` up. */
export function fly(b: Builder, key: string, from: Obj, at: number, dur: number, arc: number, lane: Lane): void {
  const z = b.after(key);
  const to = z ?? from;
  for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) {
    if (from[p] !== to[p] || p === 'x' || p === 'z') b.add(key, p, at, dur, from[p], to[p], 'inOutQuad', lane);
  }
  if (arc !== 0) {
    b.add(key, 'lift', at, dur / 2, from.lift, from.lift + arc, 'outQuad', lane);
    b.add(key, 'lift', at + dur / 2, dur / 2, from.lift + arc, to.lift, 'inQuad', lane);
  }
}

/**
 * A hero power used or ready again: it jumps and turns over by the client's `HeroPower_Used` and `HeroPower_Restore`
 * (`DEITY_FLIP`, the same clips), from its rest to its rest: a used one lies `DEITY_FLIP.lift` over its place.
 */
export function flip(b: Builder, key: string, at: number): void {
  const rows = (b.after(key) as Obj).used ? DEITY_FLIP.used : DEITY_FLIP.restore;
  (['tilt', 'rot', 'roll', 'lift'] as const).forEach((p, i) => { keyed(b, key, p, at, rows, i + 1, 'tail'); });
}

/**
 * A game's start on P2l's table: a hero falls into its socket from 9.95 over it, down by 0.467 s
 * (`GameStart_HeroSocketIn_player`, `_opponent`); the last 0.06-0.09 it settles over the next step.
 */
export function socketIn(b: Builder, key: string): void {
  const z = b.after(key) as Obj;
  const theirs = z.side === 'O';
  const way: readonly (readonly number[])[] = theirs ? SOCKET_IN_OPPONENT : CLIENT.socketIn;
  const turn: readonly (readonly number[])[] = theirs ? SOCKET_TURN_OPPONENT : CLIENT.socketInTurn.map(([ms, x, r]) => [ms, x, 0, r]);
  b.add(key, 'alpha', 0, 0, 0, z.alpha, 'step', 'appear');
  (['x', 'lift', 'z'] as const).forEach((p, i) => { keyed(b, key, p, 0, way.map((row) => [row[0] ?? 0, z[p] + (row[i + 1] ?? 0)]), 1, 'tail'); });
  (['tilt', 'rot', 'roll'] as const).forEach((p, i) => { keyed(b, key, p, 0, turn, i + 1, 'tail'); });
}

/**
 * The large card of a play: in, held, out; `whole`: it is there at once, in the place of our own that came for it. `cast`:
 * it is our spell, which goes as the client's does (`Card_Hand_Coin_SummonOut`: up in its glow, hidden in its rays; `fx.ts`
 * plays the effect along the lane `cast`). Returns when it starts going out.
 */
export function shown(b: Builder, at: number, whole = false, cast = false): number {
  const key = CN_KEYS.played;
  const z = b.after(key);
  if (!z) return at;
  b.add(key, 'alpha', at, whole ? 0 : CN_MS.shownIn, 0, 1, whole ? 'step' : 'linear', 'main');
  b.add(key, 'scale', at, CN_MS.shownIn, z.scale * 0.75, z.scale, 'outQuad', 'main');
  const out = at + CN_MS.shownIn + CN_MS.shownHold;
  if (cast) {
    b.add(key, 'lift', out, CAST.rise, z.lift, z.lift + CAST.lift, 'outQuad', 'cast');
    b.add(key, 'alpha', out + CAST.out, 0, 1, 0, 'step', 'cast');
    b.add(key, 'lift', out + CAST.out, 0, z.lift + CAST.lift, z.lift, 'step', 'cast');
  } else b.add(key, 'alpha', out, CN_MS.shownOut, 1, 0, 'linear', 'main');
  return out;
}

/** How far our card rises out of the hand, in its own space: `AllyInHandDeath` (clips.json). */
const HAND_LIFT = 2.86;
/** The opponent's back and a weapon's by their FSMs: in the hand's space, squashed in height (`code.hand.scaleY`). */
const HIDDEN_LIFT = { card: 6 * STD.handScaleY, weapon: 2 * STD.handScaleY } as const;

/** A card that drops onto the table by the client's `AllyInPlaySpawn`: a minion, a location. */
const drops = (o: Obj): boolean => o.kind === 'minion' || o.kind === 'location';

/** Our card out of the hand on P2l's table: up over its place, hidden; what it becomes comes there. Returns the landing. */
function handOut(b: Builder, key: string, from: Obj, to: Obj): number {
  const out = to.kind === 'hero' ? CN_MS.handOutHero : CN_MS.handOut;
  b.add(key, 'alpha', 0, 0, from.alpha, from.alpha, 'step', 'main');
  // A weapon's spell does not move it (`Card_Hand_Weapon_SummonOut`: no clip of the actor): it stays as high as it was in
  // the hand until it is hidden. Brought down to its place, it lay inside the weapon still there.
  const weapon = to.kind === 'weapon';
  for (const p of ['x', 'z', 'rot'] as const) b.add(key, p, 0, CN_MS.handRise, from[p], to[p], 'outQuad', 'main');
  if (weapon) b.add(key, 'y', out, 0, from.y, to.y, 'step', 'main');
  else b.add(key, 'y', 0, CN_MS.handRise, from.y, to.y, 'outQuad', 'main');
  const lift = from.lift + (weapon ? 0 : HAND_LIFT * from.scale);
  b.add(key, 'lift', 0, CN_MS.handRise, from.lift, lift, 'linear', 'main');
  b.add(key, 'lift', out, 0, lift, to.lift, 'step', 'main');
  b.add(key, 'scale', out, 0, from.scale, to.scale, 'step', 'main');
  // What it is on the table shows with it; its numbers are the battlecry's (the pulse).
  for (const p of STEP_PROPS) if (from[p] !== to[p] && p !== 'attack' && p !== 'health') b.add(key, p, out, 0, from[p], to[p], 'step', 'main');
  if (drops(to)) return summons(b, out, [key], CLIENT.spawn);
  if (to.kind === 'weapon') equip(b, key, out);
  return out;
}

/** The times of a play: its effect, when the card came to the table (null: it did not), its row's room, when it is wholly seen. */
export interface Played { impact: number; landed: number | null; room?: number; seen: number; /** When its arrow shows, else as it landed. */ aims?: number }

/**
 * A play: our card flies from the hand to its place, or (a spell, the opponent's card back) to where the large card
 * shows; the large card holds while the effect lands. Returns the impact and when the played card came to the table: with
 * a target the two part, the card lands and its arrow shows before the impact. `room`: when its row makes room for it.
 * `crowded`: its place among the ones it kills (`rows.ts`); `cleared`: when the middle is free for the large card;
 * `answered`: a secret goes off at it, once it is seen (a card of the table once it stands there), its effect after that.
 */
export function play(
  b: Builder, step: CnStep, aimed: boolean, crowded: ReadonlyMap<string, number> = new Map(), cleared = 0,
  answered = false,
): Played {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const from = actor ? b.before(actor) : undefined;
  const to = actor ? b.after(actor) : undefined;
  const large = b.after(CN_KEYS.played) !== undefined;
  const std = b.next.board === 'standard';
  const lead = aimed ? CN_MS.aim : answered ? CN_MS.secretShake : 0;
  if (std && from && from.kind === 'hand' && to && to.kind !== 'hand' && to.kind !== 'secret') {
    const landed = handOut(b, actor as string, from, { ...to, x: crowded.get(to.key) ?? to.x });
    return { impact: landed + lead, landed, room: 0, seen: landed };
  }
  if (from && from.kind === 'hand' && to && to.kind !== 'hand') {
    // Ours to the table (a minion, weapon, location, secret, hero): its card in flight, the actor as it lands.
    fly(b, actor as string, from, 0, CN_MS.flight, 1.2, 'main');
    b.add(actor as string, 'kind', CN_MS.flight, 0, from.kind, to.kind, 'step', 'main');
    if (to.kind === 'minion') b.bump(actor as string, 'summon', CN_MS.flight, 500, 1, 'main');
    if (to.kind === 'weapon') equip(b, actor as string, CN_MS.flight);
    if (!large) return { impact: CN_MS.flight + lead, landed: CN_MS.flight, seen: CN_MS.flight };
  }
  // The card that left a hand for it: ours (a spell) or the opponent's card back.
  const side = frame.by;
  const gone = from && !to && from.kind === 'hand' ? actor : side === 'O' ? goneBack(b) : null;
  const hidden = std && gone !== null && b.before(gone)?.cardId === '';
  // When the large card shows: the opponent's as its back is gone, our own as it comes there, both once the middle is free.
  const shows = Math.max(cleared, hidden ? CN_MS.bigCard : gone ? CN_MS.shownIn : 0);
  const comes = std && large && gone !== null && !hidden;
  if (gone && hidden) {
    const a = b.before(gone) as Obj;
    b.add(gone, 'lift', 0, CN_MS.hiddenRise, a.lift, a.lift + HIDDEN_LIFT[frame.actor?.type === 'WEAPON' ? 'weapon' : 'card'], 'outQuad', 'main');
    b.add(gone, 'alpha', CN_MS.hiddenOut, 0, a.alpha, 0, 'step', 'main');
  } else if (gone && comes) {
    // Our spell comes to where it shows large and is that card from there on: one card, not two half seen.
    const a = b.before(gone) as Obj;
    const z = b.after(CN_KEYS.played) as Obj;
    for (const p of ['x', 'y', 'z', 'lift', 'rot'] as const) b.add(gone, p, shows - CN_MS.shownIn, CN_MS.shownIn, a[p], z[p], 'outQuad', 'main');
    b.add(gone, 'scale', shows - CN_MS.shownIn, CN_MS.shownIn, a.scale, z.scale * 0.75, 'outQuad', 'main');
    b.add(gone, 'alpha', shows, 0, a.alpha, 0, 'step', 'main');
  } else if (gone) {
    const a = b.before(gone) as Obj;
    const target: Obj = { ...a, x: PLAYED[0], y: PLAYED[1], z: PLAYED[2], scale: large ? PLAYED_SCALE * 0.75 : a.scale, rot: 0 };
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) b.add(gone, p, 0, CN_MS.shownIn + 60, a[p], target[p], 'outQuad', 'main');
    b.add(gone, 'alpha', CN_MS.shownIn, 60, a.alpha, 0, 'linear', 'main');
  }
  if (!large) return { impact: CN_MS.shownIn + Math.max(CN_MS.power, answered ? lead : 0), landed: null, seen: CN_MS.shownIn };
  const out = shown(b, shows, comes, comes && !to);
  const seen = comes ? shows : shows + CN_MS.shownIn;
  // Our secret's place among the others is free by the time it lands there.
  const room = std && from?.kind === 'hand' && to?.kind === 'secret' ? { room: 0 } : {};
  // A card that stays on the table comes as the large card goes; a spell's effect lands while it is held.
  if (!to || to.kind === 'hand') {
    const held = out - CN_MS.shownHold / 3;
    // The opponent's arrow and a secret come after the card, the effect after them; our own card was aimed as it left the hand.
    return { impact: hidden || answered ? Math.max(held, seen + lead) : held, landed: null, seen, ...(hidden && { aims: seen }) };
  }
  if (!aimed && !answered) return { impact: out, landed: out, seen: out, ...room };
  if (from) return { impact: out + lead, landed: out, seen: out, ...room };
  const x = crowded.get(to.key);
  if (x !== undefined) b.add(to.key, 'x', 0, 0, x, x, 'step', 'main');
  // Its row makes room as it drops, not at the impact.
  const comesAt = aimed ? {} : { room: out };
  if (to.kind === 'minion' || (std && drops(to))) {
    const down = summons(b, out, [to.key], CLIENT.spawn);
    return { impact: down + lead, landed: out, seen: down, ...comesAt };
  }
  if (to.kind === 'weapon') equip(b, to.key, out);
  else enter(b, to.key, out, PART.appear, 0, 'appear');
  return { impact: out + PART.appear + lead, landed: out, seen: out + PART.appear, ...comesAt };
}

/** The opponent's card back that left their hand in the step (the card played from it). */
export function goneBack(b: Builder): string | null {
  for (const [key, o] of Object.entries(b.prev.objects)) {
    if (o.kind === 'hand' && o.side === 'O' && o.cardId === '' && !(key in b.next.objects)) return key;
  }
  return null;
}

/** A side's deck count in a state: the counter of P4r, or P2l's deck itself (P4t). */
export function deckCount(s: SceneState, side: CnSide): number {
  const deck = s.objects[CN_KEYS.deck(side)];
  return (s.objects[CN_KEYS.deckCount(side)] ?? (deck?.kind === 'deck' ? deck : undefined))?.attack ?? 0;
}

/** Whether a card comes into our hand out of its echo (a spell, a weapon), not out of the lines. */
export const echoes = (o: Obj): boolean => ['SPELL', 'WEAPON'].includes(readLook(o.look).type);
/** How high the client holds a card by the hand (`HAND_LIFT` and `HIDDEN_LIFT` in the hand's squashed space). */
export const HAND_HOLD = { ours: HAND_LIFT * STD.handScaleY, hidden: HIDDEN_LIFT.card } as const;

/** Into the hand on P2l's table: from `from` (the deck) or out of nothing. Returns how long the step waits. */
function handIn(b: Builder, o: Obj, from: Obj | null, at: number): number {
  const theirs = o.cardId === '';
  const flight = theirs ? CN_MS.draw : CN_MS.handIn.shown;
  if (from) {
    fly(b, o.key, from, at, flight, 0, 'appear');
    b.add(o.key, 'alpha', at, 80, 0, o.alpha, 'linear', 'appear');
  }
  if (theirs) {
    const { wait, rise, back, down } = CN_MS.hiddenIn;
    if (!from) enter(b, o.key, at, PART.appear, 0, 'appear');
    const t = from ? at + flight - wait : at;
    b.add(o.key, 'lift', t + wait, rise, o.lift, o.lift + HAND_HOLD.hidden, 'outQuad', 'tail');
    b.add(o.key, 'lift', t + back, down, o.lift + HAND_HOLD.hidden, o.lift, 'outQuad', 'tail');
    return at + CN_MS.draw;
  }
  const echo = echoes(o);
  const shown = at + (from || !echo ? CN_MS.handIn.shown : CN_MS.handIn.echo);
  if (!from) {
    b.add(o.key, 'alpha', at, CN_MS.handIn.wait, 0, 0, 'step', 'appear');
    b.add(o.key, 'alpha', shown, 0, 0, o.alpha, 'step', 'tail');
  }
  if (!echo) b.add(o.key, 'lift', shown, CN_MS.handIn.down, o.lift + HAND_HOLD.ours, o.lift, 'linear', 'tail');
  return from ? shown : at + CN_MS.handIn.wait;
}

/** New hand cards: from their side's deck when the deck went down in the step, else they come in place. */
export function draws(b: Builder, at: number, quiet: boolean): number {
  let end = at;
  const fell: Record<CnSide, boolean> = { L: false, O: false };
  const drawn: Record<CnSide, number> = { L: 0, O: 0 };
  for (const side of ['L', 'O'] as const) fell[side] = deckCount(b.next, side) < deckCount(b.prev, side);
  for (const o of Object.values(b.next.objects)) {
    if (o.kind !== 'hand' || o.key in b.prev.objects || b.has(o.key, 'alpha') || o.key.startsWith('cn:')) continue;
    const side = sideOf(o);
    let from: Obj | null = null;
    if (side && fell[side]) {
      // From the deck as it stands (P2l's at its zone, P4r's stand-in at the table's edge).
      const deck = b.before(CN_KEYS.deck(side)) ?? b.after(CN_KEYS.deck(side));
      const [x, y, z] = deck ? [deck.x, deck.y, deck.z] : DECK[side];
      from = { ...o, x, y, z, scale: deck?.kind === 'deck' ? o.scale * 0.8 : DECK_SCALE, rot: 90, lift: 0 };
    }
    if (!quiet && b.next.board === 'standard') {
      // Several from one deck come one after another, not as one card that falls apart at the hand.
      const nth = from && side ? drawn[side]++ : 0;
      end = Math.max(end, handIn(b, o, from, at + Math.min(nth * CN_MS.drawNext, CN_MS.drawLast)));
      continue;
    }
    if (from) {
      fly(b, o.key, from, at, CN_MS.draw, 0.8, 'appear');
      b.add(o.key, 'alpha', at, 80, 0, o.alpha, 'linear', 'appear');
    } else {
      enter(b, o.key, at, PART.appear, 0.6, 'appear');
    }
    end = Math.max(end, at + CN_MS.draw);
  }
  return end;
}
