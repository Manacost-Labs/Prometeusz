// A Constructed step's animation (P4r), on the tracks of the Battlegrounds choreography (`../choreo.ts`: the same
// `Builder`, the minion's and the hero's attack, summons, `settle`): every track ends on the value of the snapshot after
// the step, so the scene at its end is that snapshot. The order inside a step is fixed, as in Battlegrounds: the action
// (a card from the hand to its place or shown large, a hero power's flash, an attack's lunge) -> the impact (damage
// numbers, health, popped shields) -> deaths -> summons and neighbours closing up -> grown numbers pulsing. Timings
// are design values until a recording of the Constructed client (калибровать, handover-P4r); nothing is carried on to
// the next step (`Timeline.carry` is empty): a step's effects end within it.
import type { CnStep, CnSide } from '@hearthpulse/hpr';
import { attack, Builder, keyOf, popped, settle, summons, type Lane, type Timeline } from '../choreo.ts';
import { NUM_PROPS, STEP_PROPS, type Obj, type SceneState } from '../model.ts';
import { CLIENT, PART, VIDEO } from '../timings.ts';
import { aimOf, aimTarget } from './aim.ts';
import { fatigueChange, fatigueLoss, fatigueStrikes, type Fatigue } from './fatigue.ts';
import { DECK, DECK_SCALE, PLAYED, PLAYED_SCALE } from './layout.ts';
import { CN_KEYS } from './snapshot.ts';
import { STD_KEYS } from './standard.ts';
import { animateSpellEffect } from './play-effects.ts';

/** The Constructed steps' own times (ms at x1; калибровать by a recording of the client). */
export const CN_MS = {
  start: 600,
  /** A mulligan step: the cards to their row, the chosen marks; the replacements dealt. */
  mulligan: 700,
  turnStart: 650,
  /** A drawn card from the deck to the hand. */
  draw: 450,
  /** Our card from the hand to its place on the table. */
  flight: 420,
  /** The card shown large: in, held, out. */
  shownIn: 180,
  shownHold: 650,
  shownOut: 200,
  /** A hero power or a location: its flash, then its impact. */
  power: 350,
  /** A hero power, a location or a battlecry with a target: its arrow is on the table this long before the impact. */
  aim: 600,
  /** How long a damage number stays (in the game until the next action; here within the step). */
  splat: 900,
  /** From the impact to a dying card's dissolve, and the dissolve itself. */
  deathAfter: 450,
  dissolve: 400,
  /**
   * A hero knocked out (`Card_Play_Hero_EndGame_Lose_Impact`, `hero.death`, on ours; `Card_Play_Hero_EndGame_Win`,
   * `std.hero.win`, on the opponent's when we win; particles.json): its cracks fade in, at 0.5 s (State 3) RootObject
   * is hidden as its debris fly; the spell is done at 3.467 s (its None state), and the end screen comes after it.
   */
  heroExplode: 500,
  heroExploded: 3467,
  choice: 700,
  end: 1200,
  /** P2l's table (P4t): Your Turn in, held, out (калибровка: the client's TurnStartIndicator plays ≈ 1.5 s). */
  yourTurnIn: 220,
  yourTurnHold: 900,
  yourTurnOut: 260,
  /**
   * The Fatigue card: in, held (калибровка), then gone at once: its Death (`Card_Hand_Fatigue_Death`, `std.fatigue.death`)
   * hides the actor at 0 as its smoke bursts. The hero's `Card_Play_Hero_Fatigue_Death` (`std.hero.fatigue`) waits
   * 1.0 s, then strikes (smoke, the reaper's sounds): it starts 1 s before the card goes, so the strike, the card's
   * smoke and the damage land together (an assumption: the client's order of the two spells is code).
   */
  fatigueIn: 250,
  fatigueHold: 1000,
  fatigueStrike: 1000,
  /** Several failed draws in one step: from a card's coming to the next one's. */
  fatigueNext: 1450,
  /** A weapon's sheath doors closing and opening: the lengths of the client's `HeroWeapon_Sheathe` (0.7 s) and
   * `HeroWeapon_UnSheathe` (0.333 s) clips (clips.json), which the doors play in their own time. */
  sheathe: 700,
  unsheathe: 333,
  /**
   * A location's doors: closing by the client's `Location_OpenToClose` (0.833 s), opening by `Location_ClosedToAjar`
   * (0.35 s) and `Location_AjarToOpen` (1.417 s) one after the other.
   */
  locationClose: 833,
  locationOpen: 1767,
  /** A secret's birth: the length of the client's `Secret_SpawnIn` clip (0.55 s) on its node. */
  secretBirth: 550,
  /** Its rune after the birth (the FSM's Birth, State 2): the length of `Secret_Runes` / `Secret_Runes_Hunter`. */
  secretRune: 917,
  /** A secret's sheath going on and off: the client's `Secret_SheathOn` (0.5 s) and `Secret_SheathOff` (0.333 s). */
  secretSheathOn: 500,
  secretSheathOff: 333,
  /**
   * A quest's progress rising (`QuestController`, fsm.json `actor:std.quest`): the Action state `ScaleUp` switches
   * `Quest_Progress_Text` on with the new "x/y" and grows it to 1.2 in 0.25 s (iTween easeOutQuad); `ScaledUp` waits
   * `m_ProgressUpdateDelay` (1 s), then `ScaleDown` (State 2) shrinks it to 0 in 0.5 s (easeInCubic) and switches it off.
   */
  questProgress: { grow: 250, hold: 1000, shrink: 500 },
} as const;

/** Of a Constructed step, which card is which side's (for a drawn card's deck). */
const sideOf = (o: Obj | undefined): CnSide | null => (o?.side === 'L' || o?.side === 'O' ? o.side : null);

/** Cards whose health (and a hero's armor) went down in the step, with the number shown: the frame's dying ones too. */
function hits(b: Builder, step: CnStep): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of step.frame.cards) {
    const key = `c${String(c.id)}`;
    const a = b.before(key);
    if (!a || (a.kind !== 'minion' && a.kind !== 'hero')) continue;
    const lost = a.health - c.health + Math.max(a.armor - c.armor, 0);
    if (lost > 0) out.set(key, lost);
  }
  return out;
}

/** The cards whose health a healing raised, with what it gave: a number of its own (`fx.ts`). */
function heals(b: Builder, healed: ReadonlyMap<number, number> | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const [id, value] of healed ?? []) {
    const key = `c${String(id)}`;
    const a = b.before(key), z = b.after(key);
    if (!a || !z || (z.kind !== 'minion' && z.kind !== 'hero') || a.kind !== z.kind || z.health <= a.health) continue;
    out.set(key, Math.min(value, z.health - a.health));
  }
  return out;
}

/** A damage number: in at `at` as the game's splat grows, gone before the step ends. */
function splat(b: Builder, key: string, at: number, value: number): void {
  b.add(key, 'splatValue', at, 0, 0, value, 'step', 'impact');
  b.add(key, 'splat', at, VIDEO.splatGrow, 0, 1, 'splatPop', 'impact');
  b.add(key, 'splat', at + CN_MS.splat - VIDEO.splatFade, VIDEO.splatFade, 1, 0, 'linear', 'impact');
  b.add(key, 'splatValue', at + CN_MS.splat, 0, value, 0, 'step', 'impact');
}

/** An object that comes: from unseen to its own opacity (a dimmed mulligan card, the large card at rest: 0). */
function enter(b: Builder, key: string, at: number, dur: number, lift: number, lane: Lane): void {
  const z = b.after(key) as Obj;
  b.add(key, 'alpha', at, dur, 0, z.alpha, 'linear', lane);
  if (lift !== 0) b.add(key, 'lift', at, dur, lift, z.lift, 'outQuad', lane);
}

/** An object that goes: from its own opacity to none. */
function leave(b: Builder, key: string, at: number, dur: number, lift: number, lane: Lane): void {
  const a = b.before(key) as Obj;
  b.add(key, 'alpha', at, dur, a.alpha, 0, 'linear', lane);
  if (lift !== 0) b.add(key, 'lift', at, dur, a.lift, a.lift + lift, 'inQuad', lane);
}

/** From where `from` is to where the object ends, over `dur` (position, size, turn), with an arc of `arc` up. */
function fly(b: Builder, key: string, from: Obj, at: number, dur: number, arc: number, lane: Lane): void {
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

/** The large card of a play: in, held, out; its card set at once. Returns when it starts going out. */
function shown(b: Builder, at: number): number {
  const key = CN_KEYS.played;
  const z = b.after(key);
  if (!z) return at;
  const a = b.before(key);
  if (a && a.cardId !== z.cardId) b.add(key, 'cardId', 0, 0, a.cardId, z.cardId, 'step', 'main');
  b.add(key, 'alpha', at, CN_MS.shownIn, 0, 1, 'linear', 'main');
  b.add(key, 'scale', at, CN_MS.shownIn, z.scale * 0.75, z.scale, 'outQuad', 'main');
  const out = at + CN_MS.shownIn + CN_MS.shownHold;
  b.add(key, 'alpha', out, CN_MS.shownOut, 1, 0, 'linear', 'main');
  return out;
}

/**
 * A play: our card flies from the hand to its place, or (a spell, the opponent's card back) to where the large card
 * shows; the large card holds while the effect lands. Returns the impact and when the played card came to the table: with
 * a target the two part, the card lands and its arrow shows before the impact.
 */
function play(b: Builder, step: CnStep, aimed: boolean): { impact: number; landed: number | null } {
  const { frame } = step;
  const actor = keyOf(frame.actor?.id);
  const from = actor ? b.before(actor) : undefined;
  const to = actor ? b.after(actor) : undefined;
  const large = b.after(CN_KEYS.played) !== undefined;
  if (from && from.kind === 'hand' && to && to.kind !== 'hand') {
    // Ours to the table (a minion, weapon, location, secret, hero): its card in flight, the actor as it lands.
    fly(b, actor as string, from, 0, CN_MS.flight, 1.2, 'main');
    b.add(actor as string, 'kind', CN_MS.flight, 0, from.kind, to.kind, 'step', 'main');
    if (to.kind === 'minion') b.bump(actor as string, 'summon', CN_MS.flight, 500, 1, 'main');
    if (!large) return { impact: CN_MS.flight + (aimed ? CN_MS.aim : 0), landed: CN_MS.flight };
  }
  // The card that left a hand for it: ours (a spell) or the opponent's card back.
  const side = frame.by;
  const gone = from && !to && from.kind === 'hand' ? actor : side === 'O' ? goneBack(b) : null;
  if (gone) {
    const a = b.before(gone) as Obj;
    const target: Obj = { ...a, x: PLAYED[0], y: PLAYED[1], z: PLAYED[2], scale: large ? PLAYED_SCALE * 0.75 : a.scale, rot: 0 };
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) b.add(gone, p, 0, CN_MS.shownIn + 60, a[p], target[p], 'outQuad', 'main');
    b.add(gone, 'alpha', CN_MS.shownIn, 60, a.alpha, 0, 'linear', 'main');
  }
  if (!large) return { impact: CN_MS.shownIn + CN_MS.power, landed: null };
  const out = shown(b, gone ? CN_MS.shownIn : 0);
  // A card that stays on the table comes as the large card goes; a spell's effect lands while it is held.
  if (!to || to.kind === 'hand') return { impact: out - CN_MS.shownHold / 3, landed: null };
  if (!aimed) return { impact: out, landed: out };
  if (from) return { impact: out + CN_MS.aim, landed: out };
  if (to.kind === 'minion') return { impact: summons(b, out, [to.key], CLIENT.spawn) + CN_MS.aim, landed: out };
  enter(b, to.key, out, PART.appear, 0, 'appear');
  return { impact: out + PART.appear + CN_MS.aim, landed: out };
}

/** The opponent's card back that left their hand in the step (the card played from it). */
function goneBack(b: Builder): string | null {
  for (const [key, o] of Object.entries(b.prev.objects)) {
    if (o.kind === 'hand' && o.side === 'O' && o.cardId === '' && !(key in b.next.objects)) return key;
  }
  return null;
}

/** A side's deck count in a state: the counter of P4r, or P2l's deck itself (P4t). */
function deckCount(s: SceneState, side: CnSide): number {
  const deck = s.objects[CN_KEYS.deck(side)];
  return (s.objects[CN_KEYS.deckCount(side)] ?? (deck?.kind === 'deck' ? deck : undefined))?.attack ?? 0;
}

/** New hand cards: from their side's deck when the deck went down in the step, else they come in place. */
function draws(b: Builder, at: number): number {
  let end = at;
  const fell: Record<CnSide, boolean> = { L: false, O: false };
  for (const side of ['L', 'O'] as const) fell[side] = deckCount(b.next, side) < deckCount(b.prev, side);
  for (const o of Object.values(b.next.objects)) {
    if (o.kind !== 'hand' || o.key in b.prev.objects || b.has(o.key, 'alpha') || o.key.startsWith('cn:')) continue;
    const side = sideOf(o);
    if (side && fell[side]) {
      // From the deck as it stands (P2l's at its zone, P4r's stand-in at the table's edge).
      const deck = b.before(CN_KEYS.deck(side)) ?? b.after(CN_KEYS.deck(side));
      const [x, y, z] = deck ? [deck.x, deck.y, deck.z] : DECK[side];
      fly(b, o.key, { ...o, x, y, z, scale: deck?.kind === 'deck' ? o.scale * 0.8 : DECK_SCALE, rot: 90, lift: 0 }, at, CN_MS.draw, 0.8, 'appear');
      b.add(o.key, 'alpha', at, 80, 0, o.alpha, 'linear', 'appear');
    } else {
      enter(b, o.key, at, PART.appear, 0.6, 'appear');
    }
    end = Math.max(end, at + CN_MS.draw);
  }
  return end;
}

/** An object unseen at rest that the step shows: in, held, out (Your Turn, Fatigue on P2l's table). Returns its end. */
function flashIn(b: Builder, key: string, at: number, ms: { in: number; hold: number; out: number }): number {
  if (!b.after(key)) return at;
  b.add(key, 'alpha', at, ms.in, 0, 1, 'linear', 'main');
  b.add(key, 'scale', at, ms.in, (b.after(key) as Obj).scale * 0.8, (b.after(key) as Obj).scale, 'outQuad', 'main');
  b.add(key, 'alpha', at + ms.in + ms.hold, ms.out, 1, 0, ms.out > 0 ? 'linear' : 'step', 'main');
  return at + ms.in + ms.hold + ms.out;
}

/** When the Fatigue card goes and its damage lands (its in and hold). */
export const FATIGUE_HIT = CN_MS.fatigueIn + CN_MS.fatigueHold;

/** The strikes of the step's Fatigue card (P2l's table): none without the card. */
export function strikesOf(step: CnStep, next: SceneState): Fatigue[] {
  const card = next.objects[STD_KEYS.fatigue];
  return card && (card.side === 'L' || card.side === 'O') ? fatigueStrikes(step.changes, { side: card.side, n: card.tier }) : [];
}

/** When the i-th strike's card comes, `from` the first one's coming; its damage lands `FATIGUE_HIT` later. */
export const fatigueAt = (from: number, i: number): number => from + i * CN_MS.fatigueNext;

/**
 * The step's failed draws from `from`, one after another: the card with its own number, then its damage on the hero of
 * its side (armor first), who loses what the step's other hits took as the first card comes. Returns when each struck
 * hero takes its last blow.
 */
function fatigue(b: Builder, step: CnStep, from: number, hit: ReadonlyMap<string, number>): Map<string, number> {
  const strikes = strikesOf(step, b.next);
  const out = new Map<string, number>();
  strikes.forEach((s, i) => {
    flashIn(b, STD_KEYS.fatigue, fatigueAt(from, i), { in: CN_MS.fatigueIn, hold: CN_MS.fatigueHold, out: 0 });
    if (strikes.length > 1) b.add(STD_KEYS.fatigue, 'tier', i === 0 ? 0 : fatigueAt(from, i), 0, strikes[i - 1]?.n ?? s.n, s.n, 'step', 'main');
  });
  const tagged = step.changes.some(fatigueChange);
  for (const side of new Set(strikes.map(s => s.side))) {
    const a = Object.values(b.prev.objects).find((o) => o.kind === 'hero' && o.side === side);
    const now = a && step.frame.cards.find(c => `c${String(c.id)}` === a.key);
    if (!a || !now) continue;
    const { other, taken } = tagged ? fatigueLoss(step.changes, now, a) : { other: 0, taken: [hit.get(a.key) ?? 0] };
    const blows: { t: number; value: number; late: number }[] = [{ t: from, value: other, late: VIDEO.heroSplat }];
    strikes.forEach((s, i) => { if (s.side === side) blows.push({ t: fatigueAt(from, i) + FATIGUE_HIT, value: taken[i] ?? 0, late: 0 }); });
    out.set(a.key, blows.at(-1)?.t ?? from);
    const felt = blows.filter(x => x.value > 0);
    // What the hero ends the step with; one who dies of it shows 0 until it is knocked out.
    const z = b.after(a.key) ?? { health: 0, armor: 0, healthTone: 'damaged' as const };
    let { health, armor } = a;
    felt.forEach((x, i) => {
      splat(b, a.key, x.t + x.late, x.value);
      const soaked = Math.min(armor, x.value);
      const last = i === felt.length - 1;
      const to = last ? z : { health: health - x.value + soaked, armor: armor - soaked };
      if (to.health !== health) b.add(a.key, 'health', x.t, 0, health, to.health, 'step', 'impact');
      if (to.armor !== armor) b.add(a.key, 'armor', x.t, 0, armor, to.armor, 'step', 'impact');
      if (to.health !== health && !b.has(a.key, 'healthTone') && a.healthTone !== z.healthTone) b.add(a.key, 'healthTone', x.t, 0, a.healthTone, z.healthTone, 'step', 'impact');
      ({ health, armor } = to);
    });
  }
  return out;
}

/** A hero knocked out from `start`: hidden as its explosion's debris fly. Returns when its spell is done. */
function knockOut(b: Builder, key: string, a: Obj, start: number): number {
  b.add(key, 'alpha', start + CN_MS.heroExplode, 0, a.alpha, 0, 'step', 'crater');
  return start + CN_MS.heroExploded;
}

/** The step's own length by its kind (the rest comes from its tracks). */
function ownLength(step: CnStep): number {
  switch (step.frame.kind) {
    case 'Start': return CN_MS.start;
    case 'Mulligan': return CN_MS.mulligan;
    case 'TurnStart': return CN_MS.turnStart;
    case 'Play': return CN_MS.shownIn + CN_MS.power;
    case 'HeroPower':
    case 'Use': return CN_MS.power * 2;
    case 'Attack': return PART.attackImpact;
    case 'Choice': return CN_MS.choice;
    case 'End': return CN_MS.end;
  }
}

/** What the steps before say of a step (`steps.ts`). */
export interface CnStepContext {
  /** `CnContext.healed`. */
  healed?: ReadonlyMap<number, number> | undefined;
}

export function choreographConstructed(prev: SceneState, step: CnStep, next: SceneState, ctx: CnStepContext = {}): Timeline {
  const { frame } = step;
  const kind = frame.kind;
  const b = new Builder(prev, next);
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  let impact: number | null = null;
  let tail = 0;
  /** When the card played came to the table: its row makes room for it then, before its battlecry's impact. */
  let landed: number | null = null;
  const aimed = aimTarget(frame, prev, next) !== null;
  /** When the spells of the heroes knocked out in the step are done. */
  let knocked = 0;

  switch (kind) {
    case 'Play':
      ({ impact, landed } = play(b, step, aimed));
      animateSpellEffect(b, frame, impact);
      break;
    case 'HeroPower':
    case 'Use':
      if (actor && b.start(actor)) {
        b.bump(actor, 'pop', 0, CN_MS.power, 0.8, 'flash');
        b.bump(actor, 'flash', 0, CN_MS.power, 1, 'flash');
      }
      impact = aimed ? CN_MS.aim : CN_MS.power;
      tail = CN_MS.power;
      if (target && target !== actor && b.start(target)) b.bump(target, 'flash', impact, CN_MS.power, 0.8, 'impact');
      break;
    case 'Attack':
      if (actor && target && b.start(actor) && b.start(target)) {
        const hero = b.start(actor)?.kind === 'hero';
        impact = attack(b, actor, target, hero);
        tail = hero ? CLIENT.heroMoveBack : CLIENT.finishAttack;
      }
      break;
    case 'Choice':
      for (const o of Object.values(next.objects)) {
        if (o.key in prev.objects || !(o.key.startsWith('choice:') || o.key.startsWith('screen:c'))) continue;
        enter(b, o.key, 0, PART.choiceIn, 0.8, 'choice');
        if (o.used) b.bump(o.key, 'flash', PART.choiceIn + 150, 400, 1, 'choice');
      }
      break;
    case 'TurnStart':
      // The fatigue card occupies the centre on an empty draw.
      if (!b.after(STD_KEYS.fatigue)) tail = flashIn(b, STD_KEYS.yourTurn, 0, { in: CN_MS.yourTurnIn, hold: CN_MS.yourTurnHold, out: CN_MS.yourTurnOut });
      break;
    case 'End':
      // A hero still standing as the game ends (a concession, a timeout: P2l's snapshot drops the loser's) is knocked
      // out now, the end screen after its spell.
      for (const [key, a] of Object.entries(prev.objects)) {
        if (a.kind === 'hero' && !(key in next.objects)) knocked = Math.max(knocked, knockOut(b, key, a, 0));
      }
      if (knocked > 0 && b.after(STD_KEYS.end) && !(STD_KEYS.end in prev.objects)) enter(b, STD_KEYS.end, knocked, PART.appear, 0, 'appear');
      break;
    case 'Start':
    case 'Mulligan':
      break;
  }

  // A weapon's doors and a secret's sheath as its side's turn ends or starts, a location's doors as it is used (at the
  // impact) or ready again: closing (`used` from the start) or opening (`used` off at once, so the opening clip plays),
  // linear in the clip's time. The game sheds a secret's sheath as its side's turn ends, before the next turn's line:
  // by the file's tags that falls in the turn's last step, so there it waits for the rest of the step (`shedAt`).
  const late: string[] = [];
  const sheathe = (key: string, start: number): void => {
    const a = b.before(key) as Obj;
    const z = b.after(key) as Obj;
    const [close, open] = z.kind === 'weapon' ? [CN_MS.sheathe, CN_MS.unsheathe]
      : z.kind === 'location' ? [CN_MS.locationClose, CN_MS.locationOpen] : [CN_MS.secretSheathOn, CN_MS.secretSheathOff];
    b.add(key, 'used', start, 0, a.used, z.used, 'step', 'main');
    b.add(key, 'sheath', start, z.sheath > a.sheath ? close : open, a.sheath, z.sheath, 'linear', 'main');
  };
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (!a || (z.kind !== 'weapon' && z.kind !== 'secret' && z.kind !== 'location') || a.kind !== z.kind || a.sheath === z.sheath) continue;
    if (z.kind === 'secret' && kind !== 'TurnStart') late.push(key);
    else sheathe(key, z.kind === 'location' ? impact ?? 0 : 0);
  }

  // A secret's birth as it comes to the hero (ours as its card lands, the opponent's at the play): its clip from the
  // start (`summon` the share left), seen at once; then its rune (`hurt` the share left).
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (z.kind !== 'secret' || a?.kind === 'secret' || !z.look?.startsWith('std:secret:')) continue;
    const land = a?.kind === 'hand' ? CN_MS.flight : impact ?? 0;
    b.add(key, 'summon', 0, 0, 1, 1, 'step', 'main');
    b.add(key, 'summon', land, CN_MS.secretBirth, 1, 0, 'linear', 'main');
    b.add(key, 'hurt', land + CN_MS.secretBirth, 0, 0, 1, 'step', 'main');
    b.add(key, 'hurt', land + CN_MS.secretBirth, CN_MS.secretRune, 1, 0, 'linear', 'main');
    if (!a) b.add(key, 'alpha', land, 0, 0, z.alpha, 'step', 'appear');
  }

  // Damage numbers, health and popped shields at the impact; a turn's start shows its triggers' as its cards come.
  const own = Math.max(ownLength(step), impact !== null ? impact + tail : kind === 'TurnStart' ? tail : 0);
  const at = impact ?? (kind === 'TurnStart' ? CN_MS.turnStart / 2 : 0);
  const hit = hits(b, step);
  const quiet = kind === 'Start' || kind === 'Mulligan';
  // The hero the Fatigue card hits takes its damage as the card goes.
  const tired = fatigue(b, step, impact ?? 0, hit);
  const hitAt = (key: string): number => tired.get(key) ?? at;
  if (!quiet) {
    for (const [key, value] of hit) if (!tired.has(key)) splat(b, key, b.before(key)?.kind === 'hero' ? at + VIDEO.heroSplat : at, value);
    for (const key of popped(b)) {
      if (!hit.has(key)) splat(b, key, at, 0);
      b.add(key, 'shield', at, 150, 1, 0, 'inQuad', 'impact');
    }
    for (const key of hit.keys()) if (b.before(key)?.kind === 'minion') b.bump(key, 'hurt', at, VIDEO.hurt, 1, 'impact');
  }

  // A healing gives its health as its number comes; what a buff adds to it comes with the buff.
  const healed = quiet ? new Map<string, number>() : heals(b, ctx.healed);
  for (const [key, value] of healed) {
    const a = b.before(key) as Obj, z = b.after(key) as Obj;
    b.add(key, 'health', at, 0, a.health, a.health + value, 'step', 'impact');
    if (a.healthTone !== z.healthTone) b.add(key, 'healthTone', at, 0, a.healthTone, z.healthTone, 'step', 'impact');
  }

  // A quest's progress rising: its "x/y" pops up over it as the trigger lands (`splat` shown, `hurt` its size less 1).
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (quiet || z.kind !== 'secret' || a?.kind !== 'secret' || z.health <= 0 || z.attack <= a.attack) continue;
    const { grow, hold, shrink } = CN_MS.questProgress;
    b.add(key, 'attack', at, 0, a.attack, z.attack, 'step', 'main');
    if (a.health !== z.health) b.add(key, 'health', at, 0, a.health, z.health, 'step', 'main');
    b.add(key, 'splat', at, 0, 0, 1, 'step', 'main');
    b.add(key, 'hurt', at, grow, -1, 0, 'outQuad', 'main');
    b.add(key, 'hurt', at + grow + hold, shrink, 0, -1, 'inCubic', 'main');
    b.add(key, 'splat', at + grow + hold + shrink, 0, 1, 0, 'step', 'main');
    b.add(key, 'hurt', at + grow + hold + shrink, 0, -1, 0, 'step', 'main');
  }

  // Deaths: what died in the step dissolves after the impact; a hero is knocked out (its explosion, the step lasting
  // until its spell is done).
  const dying = new Set(frame.cards.filter(c => c.dying).map(c => `c${String(c.id)}`));
  let afterDeath = at;
  for (const key of dying) {
    const a = b.before(key);
    if (!a || key in next.objects || b.has(key, 'alpha')) continue;
    const start = quiet ? 0 : hitAt(key) + CN_MS.deathAfter;
    if (a.kind === 'hero') {
      if (hit.has(key) && !tired.has(key)) {
        b.add(key, 'health', hitAt(key), 0, a.health, 0, 'step', 'impact');
        b.add(key, 'healthTone', hitAt(key), 0, a.healthTone, 'damaged', 'step', 'impact');
        if (a.armor > 0) b.add(key, 'armor', hitAt(key), 0, a.armor, 0, 'step', 'impact');
      }
      knocked = Math.max(knocked, knockOut(b, key, a, start));
      afterDeath = Math.max(afterDeath, start + CN_MS.heroExplode);
      continue;
    }
    const dur = CN_MS.dissolve;
    b.add(key, 'dissolve', start, dur, 0, 1, 'linear', 'death');
    b.add(key, 'alpha', start + dur * 0.6, dur * 0.4, a.alpha, 0, 'linear', 'death');
    afterDeath = Math.max(afterDeath, start + dur);
  }

  // Summons: new minions of a row that no animation of the step took, after the deaths.
  const summoned = Object.values(next.objects)
    .filter(o => o.kind === 'minion' && !(o.key in prev.objects) && !b.has(o.key, 'alpha'))
    .map(o => o.key);
  const summonAt = kind === 'Play' ? Math.max(at, afterDeath > at ? afterDeath : at) : afterDeath;
  const afterSummon = summons(b, summonAt, summoned, CLIENT.spawn);

  // Drawn cards, then neighbours closing up and moving to their places.
  const drawAt = kind === 'TurnStart' ? 0 : at;
  const afterDraw = draws(b, drawAt);
  const shiftAt = afterDeath > at ? afterDeath : summoned.length > 0 ? summonAt : kind === 'Play' || kind === 'Attack' ? at : 0;
  // A battlecry with a target: its side made room as the card landed (unless one of that side's cards dies of it).
  const roomAt = (side: Obj['side']): number =>
    (landed !== null && aimed && side === frame.by && !frame.cards.some(c => c.dying && c.side === side) ? landed : shiftAt);
  // A step whose impact comes after its own length lasts until its numbers are back (a hit's splat, a death).
  for (const [key, a] of Object.entries(prev.objects)) {
    const z = next.objects[key];
    if (!z) continue;
    if (a.kind !== z.kind && !b.has(key, 'kind')) b.add(key, 'kind', 0, 0, a.kind, z.kind, 'step', 'main');
    const slow = a.kind === 'choice' && z.kind === 'hand';
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) {
      if (a[p] !== z[p] && !b.has(key, p)) b.add(key, p, slow ? 0 : roomAt(z.side), slow ? CN_MS.draw : PART.shift, a[p], z[p], slow ? 'inOutQuad' : 'outExpo', 'shift');
    }
  }

  const shedAt = late.length > 0 ? Math.max(own, afterDraw, afterSummon, ...b.tracks.map((t) => t.start + t.dur)) : 0;
  for (const key of late) sheathe(key, shedAt);

  // Numbers: a hit card's health at the impact; the rest after the summons, grown ones pulsing.
  const pulseAt = Math.max(afterSummon, afterDeath, at);
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (!a) continue;
    let grew = false;
    for (const p of STEP_PROPS) {
      const from = p === 'health' ? a.health + (healed.get(key) ?? 0) : a[p];
      if (from === z[p] || (b.has(key, p) && !(p === 'health' && healed.has(key)))) continue;
      const damage = hit.has(key) && (p === 'health' || p === 'healthTone' || p === 'armor');
      b.add(key, p, damage ? hitAt(key) : quiet ? 0 : pulseAt, 0, from, z[p], 'step', damage ? 'impact' : 'stat');
      if ((p === 'attack' || p === 'health') && z[p] > Number(from) && (z.kind === 'minion' || z.kind === 'hero')) grew = true;
    }
    for (const p of NUM_PROPS) {
      if (a[p] !== z[p] && !b.has(key, p)) b.add(key, p, quiet ? 0 : pulseAt, PART.shift, a[p], z[p], 'outQuad', 'stat');
    }
    if (grew && !quiet) {
      b.bump(key, 'pop', pulseAt, PART.pulse, 0.6, 'pulse');
      b.bump(key, 'flash', pulseAt, PART.pulse, 0.7, 'pulse');
    }
  }

  // Whatever is left comes in or goes without an animation of its own.
  for (const [key, a] of Object.entries(prev.objects)) {
    if (key in next.objects || b.has(key, 'alpha')) continue;
    leave(b, key, 0, a.kind === 'choice' ? PART.choiceLeave : PART.fade, a.kind === 'choice' ? 0.6 : 0, 'leave');
  }
  for (const o of Object.values(next.objects)) {
    if (!(o.key in prev.objects) && !b.has(o.key, 'alpha')) enter(b, o.key, quiet ? 0 : at, kind === 'Start' ? CN_MS.start : PART.appear, 0, 'appear');
  }
  for (const p of ['board', 'phase', 'crater'] as const) if (prev[p] !== next[p]) b.add('', p, 0, 0, prev[p], next[p], 'step', 'board');
  for (const p of ['gold', 'maxGold'] as const) if (prev[p] !== next[p]) b.add('', p, quiet ? 0 : at, 0, prev[p], next[p], 'step', 'stat');

  const settled = settle(b, Math.max(own, afterDraw, knocked));
  // The arrow, from the card on the table (as it lands) or the hero who played it.
  const aim = impact === null ? null : aimOf(frame, prev, next, landed ?? 0, impact);
  return { kind, prev, next, tracks: settled.tracks, impact, duration: settled.duration, carry: [], ...(aim && { aim }) };
}
