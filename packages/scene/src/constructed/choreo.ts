// A Constructed step's animation (P4r), on the tracks of the Battlegrounds choreography (`../choreo.ts`: the same
// `Builder`, the minion's and the hero's attack, summons, `settle`): every track ends on the value of the snapshot after
// the step, so the scene at its end is that snapshot. The order inside a step is fixed, as in Battlegrounds: the action
// (a card from the hand to its place or shown large, a hero power's flash, an attack's lunge) -> the impact (damage
// numbers, health, popped shields) -> deaths -> summons and neighbours closing up -> grown numbers pulsing. Timings
// are design values until a recording of the Constructed client (калибровать, handover-P4r). What the game lets run while
// the player goes on (the lane `tail`) does not lengthen its step: the next step takes it over (`Timeline.carry`).
import type { CnSide, CnStep } from '@hearthpulse/hpr';
import { attack, Builder, keyOf, popped, settle, summons, type Timeline, type Track } from '../choreo.ts';
import { NUM_PROPS, STEP_PROPS, type Obj, type SceneState } from '../model.ts';
import { CLIENT, PART, VIDEO } from '../timings.ts';
import { aimOf, aimTarget } from './aim.ts';
import { newCrystals } from './crystals.ts';
import { fatigueChange, fatigueLoss, fatigueStrikes, type Fatigue } from './fatigue.ts';
import { MANA_BIRTH } from '../fx/constructed.ts';
import { battlecry, lookTurns } from '../looks.ts';
import { fitSlides, SLIDE, slideOf } from '../moves.ts';
import { dies, swapPower } from './deaths.ts';
import { draws, enter, equip, flip, leave, play, socketIn } from './moves.ts';
import { objectChanges } from './objects.ts';
import { crowdedRow } from './rows.ts';
import { STD_KEYS } from './standard.ts';
import { animateSpellEffect } from './play-effects.ts';
import { CHOICE_PICK, CN_MS } from './times.ts';
import { SIGIL_MS } from './sigil.ts';
import { triggerPlan } from './triggers.ts';

export { CN_MS } from './times.ts';

/** The steps in which a secret goes off once what sets it off is seen; at an attack it goes as that starts. */
const SETS_OFF: ReadonlySet<string> = new Set(['Play', 'HeroPower', 'Use']);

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

/**
 * What the frame says of a card beside its numbers (`Obj.look`: its type, class, cost, its text's numbers) changes with
 * the card: as it becomes another kind of object (out of the hand onto the table), else at `at` with its numbers. A
 * rack's is `objects.ts`'s.
 */
function lookChange(b: Builder, key: string, at: number): void {
  const a = b.before(key), z = b.after(key);
  if (a?.look === undefined || z?.look === undefined || a.look === z.look || z.kind === 'mana') return;
  const turned = a.kind === z.kind ? undefined : b.tracks.find((tr) => tr.key === key && tr.prop === 'kind' && !b.carried.has(tr));
  b.add(key, 'look', turned?.start ?? at, 0, a.look, z.look, 'step', 'stat');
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
  /** The `carry` of the step played right before. */
  carry?: readonly Track[] | undefined;
  /** Whether a card has a battlecry (the card data's `BATTLECRY`). */
  cries?: ((cardId: string) => boolean) | undefined;
  /** The side whose hero attacks in the step right after this one. */
  strikesNext?: CnSide | undefined;
}

export function choreographConstructed(prev: SceneState, step: CnStep, next: SceneState, ctx: CnStepContext = {}): Timeline {
  const { frame } = step;
  const kind = frame.kind;
  const b = new Builder(prev, next);
  for (const tr of ctx.carry ?? []) {
    if (!(tr.key in prev.objects)) continue;
    b.tracks.push(tr);
    b.carried.add(tr);
  }
  const actor = keyOf(frame.actor?.id);
  const target = keyOf(frame.target?.id);
  let impact: number | null = null;
  let tail = 0;
  /** When the card played came to the table: its row makes room for it then, before its battlecry's impact. */
  let landed: number | null = null;
  /** A card of ours on P2l's table: its row makes room as the hand brings it. */
  let room: number | undefined;
  /** When the card played is wholly seen, a power or a location lit as used: the secrets it sets off (`answers`) go then. */
  let seen: number;
  let aims: number | undefined;
  const answers = Object.values(prev.objects).filter((o) => SETS_OFF.has(kind) && o.kind === 'secret' && o.look?.startsWith('std:secret:') && !(o.key in next.objects)).map((o) => o.key);
  const aimed = aimTarget(frame, prev, next) !== null;
  /** When the spells of the heroes knocked out in the step are done. */
  let knocked = 0;
  const dying = new Set(frame.cards.filter(c => c.dying).map(c => `c${String(c.id)}`));
  /** The row the played card comes to while the ones it kills still stand there. */
  const crowded = kind === 'Play' && actor && next.board === 'standard' ? crowdedRow(prev, next, actor, dying) : new Map<string, number>();
  // The cards of a choice go before other large ones come.
  const cleared = Object.values(prev.objects).some((o) => o.kind === 'choice' && !(o.key in next.objects)) ? PART.choiceLeave : 0;

  switch (kind) {
    case 'Play':
      ({ impact, landed, room, seen, aims } = play(b, step, aimed, crowded, cleared, answers.length > 0));
      for (const key of answers) leave(b, key, seen, PART.fade, 0, 'leave');
      animateSpellEffect(b, frame, impact);
      break;
    case 'HeroPower':
    case 'Use':
      if (actor && b.start(actor)) {
        b.bump(actor, 'pop', 0, CN_MS.power, 0.8, 'flash');
        b.bump(actor, 'flash', 0, CN_MS.power, 1, 'flash');
      }
      impact = Math.max(aimed ? CN_MS.aim : CN_MS.power, answers.length > 0 ? CN_MS.power + CN_MS.secretShake : 0);
      tail = CN_MS.power;
      for (const key of answers) leave(b, key, CN_MS.power, PART.fade, 0, 'leave');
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
        enter(b, o.key, cleared, PART.choiceIn, 0.8, 'choice');
        if (o.used) b.bump(o.key, 'flash', cleared + CHOICE_PICK, 400, 1, 'choice');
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
      if (next.board === 'standard') for (const o of Object.values(next.objects)) if (o.kind === 'hero') socketIn(b, o.key);
      break;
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

  // A sigil's birth (`SigilBirth`), from the same moment; it does not hold its step.
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (z.kind !== 'secret' || a?.kind === 'secret' || z.look !== 'std:sigil') continue;
    const land = a?.kind === 'hand' ? CN_MS.flight : impact ?? 0;
    b.add(key, 'summon', 0, 0, 1, 1, 'step', 'tail');
    b.add(key, 'summon', land, SIGIL_MS.birth, 1, 0, 'linear', 'tail');
  }

  // Damage numbers, health and popped shields at the impact; a turn's start shows its triggers' as its cards come.
  const hit = hits(b, step);
  const shields = popped(b);
  const stars = triggerPlan(step, prev, next, impact ?? (kind === 'TurnStart' ? CN_MS.turnStart / 2 : kind === 'Choice' ? cleared + CHOICE_PICK : 0), landed, new Set([...hit.keys(), ...shields]));
  /** The step's blow; in a choice the pick, which all it gives comes after. */
  const { at } = stars;
  if (impact !== null) impact = at;
  const own = Math.max(ownLength(step), impact !== null ? impact + tail : kind === 'TurnStart' ? tail : 0);
  const quiet = kind === 'Start' || kind === 'Mulligan';
  // The hero the Fatigue card hits takes its damage as the card goes.
  const tired = fatigue(b, step, impact ?? (kind === 'Choice' ? at : 0), hit);
  const hitAt = (key: string): number => tired.get(key) ?? stars.when.get(key) ?? at;
  if (!quiet) {
    for (const [key, value] of hit) if (!tired.has(key)) splat(b, key, hitAt(key) + (b.before(key)?.kind === 'hero' ? VIDEO.heroSplat : 0), value);
    for (const key of shields) {
      if (!hit.has(key)) splat(b, key, hitAt(key), 0);
      b.add(key, 'shield', hitAt(key), 150, 1, 0, 'inQuad', 'impact');
    }
    for (const key of hit.keys()) if (b.before(key)?.kind === 'minion') b.bump(key, 'hurt', hitAt(key), VIDEO.hurt, 1, 'impact');
  }

  // A healing gives its health as its number comes; what a buff adds to it comes with the buff.
  const healed = quiet ? new Map<string, number>() : heals(b, ctx.healed);
  for (const [key, value] of healed) {
    const a = b.before(key) as Obj, z = b.after(key) as Obj;
    b.add(key, 'health', hitAt(key), 0, a.health, a.health + value, 'step', 'impact');
    if (a.healthTone !== z.healthTone) b.add(key, 'healthTone', hitAt(key), 0, a.healthTone, z.healthTone, 'step', 'impact');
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

  // Deaths: what died in the step goes by its own spell after the impact; a hero is knocked out (its explosion, the step lasting
  // until its spell is done).
  let afterDeath = at;
  for (const key of dying) {
    const a = b.before(key);
    if (!a || key in next.objects || b.has(key, 'alpha')) continue;
    const start = quiet ? 0 : hitAt(key) + (a.kind === 'weapon' ? 0 : CN_MS.deathAfter);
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
    const gone = dies(b, key, { ...a, x: crowded.get(key) ?? a.x }, start);
    // Nothing waits for a weapon's place.
    if (a.kind !== 'weapon') afterDeath = Math.max(afterDeath, gone);
  }
  // Another hero power in the place of one.
  for (const z of Object.values(next.objects)) {
    if (quiet || next.board !== 'standard' || z.kind !== 'heroPower' || z.key in prev.objects) continue;
    const old = Object.values(prev.objects).find((o) => o.kind === 'heroPower' && o.side === z.side && !(o.key in next.objects));
    if (old) swapPower(b, old.key, z.key, at);
  }

  // Summons: new minions of a row that no animation of the step took, after the deaths.
  const summoned = Object.values(next.objects)
    .filter(o => (o.kind === 'minion' || (o.kind === 'location' && !quiet)) && !(o.key in prev.objects) && !b.has(o.key, 'alpha'))
    .map(o => o.key);
  const summonAt = Math.max(kind === 'Play' ? Math.max(at, afterDeath > at ? afterDeath : at) : afterDeath, stars.summon);
  const afterSummon = summons(b, summonAt, summoned, CLIENT.spawn);

  // Drawn cards, then neighbours closing up and moving to their places.
  const drawAt = Math.max(kind === 'TurnStart' ? 0 : at, stars.draw);
  const afterDraw = draws(b, drawAt, quiet);
  const shiftAt = afterDeath > at ? afterDeath : summoned.length > 0 ? summonAt : kind === 'Play' || kind === 'Attack' || kind === 'Choice' ? at : 0;
  // A battlecry with a target: its side made room as the card landed (unless one of that side's cards dies of it). A hand
  // makes room for a new card as that one comes, not once the dead are gone.
  const comes = new Set(Object.values(next.objects).filter((o) => o.kind === 'hand' && !(o.key in prev.objects)).map((o) => o.side));
  const roomAt = (o: Obj): number => {
    const hand = o.kind === 'hand';
    if (landed !== null && (aimed || room !== undefined) && o.side === frame.by && (hand || !frame.cards.some(c => c.dying && c.side === o.side))) return room ?? landed;
    return hand && comes.has(o.side) ? Math.min(shiftAt, drawAt) : shiftAt;
  };
  // The rows and the hand take the client's time (`SLIDE`); the step waits for the first `PART.shift` of it, most of the
  // way, and has them in their places by its end (`fitSlides`).
  let held = 0;
  const slid = new Set<string>();
  for (const [key, x] of crowded) {
    const a = b.before(key), z = b.after(key);
    if (key !== actor && a && a.x !== x) b.add(key, 'x', room ?? landed ?? 0, SLIDE.row, a.x, x, 'outExpo', 'slide');
    if (z && z.x !== x) b.add(key, 'x', afterDeath, SLIDE.row, x, z.x, 'outExpo', 'slide');
    slid.add(`${key}|x`);
    held = Math.max(held, afterDeath + PART.shift);
  }
  // A step whose impact comes after its own length lasts until its numbers are back (a hit's splat, a death).
  for (const [key, a] of Object.entries(prev.objects)) {
    const z = next.objects[key];
    if (!z) continue;
    if (a.kind !== z.kind && !b.has(key, 'kind')) b.add(key, 'kind', 0, 0, a.kind, z.kind, 'step', 'main');
    const slow = a.kind === 'choice' && z.kind === 'hand';
    const slide = slow || quiet ? null : z.kind === 'location' ? SLIDE.row : slideOf(z);
    for (const p of ['x', 'y', 'z', 'scale', 'rot'] as const) {
      if (a[p] === z[p] || b.has(key, p)) continue;
      const start = slow ? 0 : roomAt(z);
      if (slide === null) {
        b.add(key, p, start, slow ? CN_MS.draw : PART.shift, a[p], z[p], slow ? 'inOutQuad' : 'outExpo', 'shift');
        continue;
      }
      b.add(key, p, start, slide, a[p], z[p], 'outExpo', 'slide');
      slid.add(`${key}|${p}`);
      held = Math.max(held, start + PART.shift);
    }
  }

  // A counter says what the side has as soon as it has it, what a card costs as it is played; a new crystal of ours shows
  // as its birth is over (`std.mana.spawn`, `fx.ts`), the others full again before it (`summon`: how many still come).
  for (const side of ['L', 'O'] as const) {
    const key = STD_KEYS.mana(side);
    const a = prev.objects[key], z = next.objects[key];
    if (!a || !z || a.health >= z.health) continue;
    const born = kind === 'TurnStart' ? 0 : at;
    if (a.attack !== z.attack) b.add(key, 'attack', z.attack < a.attack ? 0 : born, 0, a.attack, z.attack, 'step', 'stat');
    b.add(key, 'health', born, 0, a.health, z.health, 'step', 'stat');
  }
  const crystals = newCrystals(prev, next);
  if (crystals) {
    const rack = STD_KEYS.mana('L');
    const born = kind === 'TurnStart' ? 0 : at;
    const shown = born + (crystals.temp(crystals.from) ? MANA_BIRTH.gem : MANA_BIRTH.still) * 1000;
    b.add(rack, 'summon', born, 0, 0, crystals.to - crystals.from, 'step', 'stat');
    b.add(rack, 'summon', shown, 0, crystals.to - crystals.from, 0, 'step', 'tail');
  }

  const shedAt = late.length > 0 ? Math.max(own, afterDraw, afterSummon, ...b.tracks.filter((t) => t.lane !== 'tail' && t.lane !== 'carry').map((t) => t.start + t.dur)) : 0;
  for (const key of late) sheathe(key, shedAt);

  // Numbers: a hit card's health at the impact; the rest after the summons, grown ones pulsing.
  const pulseAt = Math.max(afterSummon, afterDeath, at, stars.rest);
  for (const [key, z] of Object.entries(next.objects)) {
    const a = prev.objects[key];
    if (!a) continue;
    let grew = false;
    // What rests unseen (the large card, the Fatigue card) shows only what this step shows: nothing of the last time.
    const unseen = quiet || (a.alpha === 0 && z.alpha === 0);
    lookChange(b, key, unseen ? 0 : pulseAt);
    if (next.board === 'standard' && !quiet && z.kind === 'heroPower' && a.kind === 'heroPower' && a.used !== z.used) flip(b, key, pulseAt);
    for (const p of STEP_PROPS) {
      const from = p === 'health' ? a.health + (healed.get(key) ?? 0) : a[p];
      if (from === z[p] || (b.has(key, p) && !(p === 'health' && healed.has(key)))) continue;
      const damage = hit.has(key) && (p === 'health' || p === 'healthTone' || p === 'armor');
      // The weapon wears out with the blow, not once the dead are gone.
      const worn = kind === 'Attack' && z.kind === 'weapon' && z.health < a.health && (p === 'health' || p === 'healthTone');
      b.add(key, p, damage ? hitAt(key) : unseen ? 0 : worn ? at : pulseAt, 0, from, z[p], 'step', damage || worn ? 'impact' : 'stat');
      if ((p === 'attack' || p === 'health') && z[p] > Number(from) && (z.kind === 'minion' || z.kind === 'hero')) grew = true;
    }
    for (const p of NUM_PROPS) {
      // What our hand can still pay for shows as the card leaves it.
      const start = unseen || (p === 'outline' && room !== undefined) ? 0 : pulseAt;
      if (a[p] !== z[p] && !b.has(key, p)) b.add(key, p, start, PART.shift, a[p], z[p], 'outQuad', 'stat');
    }
    // The card itself does not jump at a buff (`effect:buff` moves nothing).
    if (grew && !quiet) b.bump(key, 'flash', pulseAt, PART.pulse, 0.7, 'pulse');
  }

  // A taunt, a stealth, a freeze... come and go by their own spells (`looks.ts`); a battlecry glows from the landing to
  // the cry.
  if (!quiet) lookTurns(b);
  const played = kind === 'Play' && actor ? b.after(actor) : undefined;
  if (played?.kind === 'minion' && next.board === 'standard' && ctx.cries?.(played.cardId)) {
    const drop = b.tracks.find((tr) => tr.key === played.key && tr.lane === 'summon');
    const land = drop ? drop.start + CLIENT.spawn : at;
    battlecry(b, played.key, land, Math.max(at, land));
  }

  // Whatever is left comes in or goes without an animation of its own.
  for (const [key, a] of Object.entries(prev.objects)) {
    if (key in next.objects || b.has(key, 'alpha')) continue;
    leave(b, key, 0, a.kind === 'choice' ? PART.choiceLeave : PART.fade, a.kind === 'choice' ? 0.6 : 0, 'leave');
  }
  for (const o of Object.values(next.objects)) {
    if (o.key in prev.objects || b.has(o.key, 'alpha')) continue;
    if (o.kind === 'weapon' && !quiet) equip(b, o.key, at);
    // The marks of the cards sent back come once these lie in their places.
    else enter(b, o.key, o.key.startsWith(STD_KEYS.marks) ? PART.shift : quiet ? 0 : at, kind === 'Start' ? CN_MS.start : PART.appear, 0, 'appear');
  }
  for (const p of ['board', 'phase', 'crater'] as const) if (prev[p] !== next[p]) b.add('', p, 0, 0, prev[p], next[p], 'step', 'board');
  for (const p of ['gold', 'maxGold'] as const) if (prev[p] !== next[p]) b.add('', p, quiet ? 0 : at, 0, prev[p], next[p], 'step', 'stat');

  // A hero strikes with a weapon that is there: the step before waits for it, not for its glow alone (`equip`).
  const armed = b.tracks.filter((tr) => ctx.strikesNext && tr.prop === 'alpha' && !b.carried.has(tr) && b.after(tr.key)?.kind === 'weapon'
    && b.after(tr.key)?.side === ctx.strikesNext).map((tr) => tr.start + tr.dur);
  const least = Math.max(own, afterDraw, knocked, held, ...armed);
  objectChanges(b, step, strikesOf(step, next));
  const settled = settle(b, least);
  // The arrow, from the card on the table (as it lands) or the hero who played it.
  const aim = impact === null ? null : aimOf(frame, prev, next, landed ?? aims ?? 0, impact);
  const { duration } = settled;
  return {
    kind, prev, next, tracks: fitSlides(settled.tracks, duration), impact, duration,
    carry: settled.carry.filter((tr) => !slid.has(`${tr.key}|${tr.prop}`)), ...(aim && { aim }), ...(stars.stars.length > 0 && { stars: stars.stars }),
  };
}
