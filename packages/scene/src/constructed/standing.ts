// What stands on the standard table in particles for as long as the game lasts, or a hero or a minion has spell damage, an aura
// or is frozen (`fx/standing.ts` plays it).
import type { CnCard, CnFrame, CnReplay, CnSide } from '@hearthpulse/hpr';
import type { Standing } from '../fx/standing.ts';
import { AURA, auraStanding, onMinion, stints } from '../minion-marks.ts';
import type { StdLook } from './snapshot.ts';

const FIREFLIES = 'std.board.lightbugs';
const HERO_MOTES = 'std.hero.spellpower';
const MINION_MOTES = 'std.spellpower';

/**
 * The side has spell damage of its own, not a card's in play: the client puts the motes round the character whose tag it
 * is, and of a hero's the file has only the side's sum (CURRENT_SPELLPOWER, a file with `liveText`). An enchantment that
 * gives a minion some counts as the hero's (допущение).
 */
export function heroSpellDamage(frame: CnFrame, side: CnSide, std: StdLook): boolean {
  const spell = frame.players[side].spell;
  if (!spell) return false;
  let cards = 0;
  for (const c of frame.cards) {
    if (c.side === side && c.zone === 'PLAY' && c.type !== 'HERO' && !c.dying && !c.silenced) cards += std.card(c.cardId)?.spellDamage ?? 0;
  }
  return spell.power > cards;
}

/**
 * A minion has spell damage by its card (SPELLPOWER, 94; the file has no line of the tag, so one an enchantment gives is not seen).
 * A silence takes it, and one asleep in its glass has none (допущение: the client's code asks the tag of a card in play).
 */
export function minionSpellDamage(c: CnCard, std: StdLook): boolean {
  return c.type === 'MINION' && c.zone === 'PLAY' && !c.dying && !c.silenced && !c.dormant && (std.card(c.cardId)?.spellDamage ?? 0) > 0;
}

/** An aura by the card (AURA, 362), gone with a silence and in the glass, as the spell damage is. */
const hasAura = (c: CnCard, std: StdLook): boolean => !c.silenced && !c.dormant && (std.card(c.cardId)?.mechanics?.includes('AURA') ?? false);

/** When the change of `prop` of the object `key` comes in step `i`, ms into it. */
export type ChangeAt = (i: number, key: string, prop: 'frozen') => number;

/** The mist round a frozen character by its type: `FX_Mist_new` loops from the freeze (`Birth`) until the ice breaks (`Death`). */
const MISTS = [['MINION', 'frozen'], ['HERO', 'std.hero.frozen']] as const;

function frozenMist(replay: Pick<CnReplay, 'steps'>, at: ChangeAt): Standing[] {
  return MISTS.flatMap(([type, effect]) => stints(replay.steps, (c: CnCard) => c.frozen, type).map((s): Standing => {
    const when = new Map<number, number>();
    const late = (i: number): number => {
      let ms = when.get(i);
      if (ms === undefined) when.set(i, (ms = at(i, `c${String(s.id)}`, 'frozen')));
      return ms;
    };
    const minion = onMinion(effect, 49, s);
    // A hero's own size; a minion's as its other marks.
    return type === 'MINION' ? { ...minion, late } : { effect, seed: minion.seed, hero: null, key: `c${String(s.id)}`, kind: 'hero', from: s.from, to: s.to, late };
  }));
}

/** The effects that stand on the table of a replay, each from the step it comes in to the step it goes in. */
export function standingFx(replay: Pick<CnReplay, 'steps'>, std: StdLook, at: ChangeAt = () => 0): Standing[] {
  const out: Standing[] = [{ effect: FIREFLIES, seed: 114, hero: null, from: 0, to: null }];
  for (const side of ['L', 'O'] as const) {
    let from: number | null = null;
    const end = (to: number | null): void => {
      if (from !== null) out.push({ effect: HERO_MOTES, seed: 15 + from * 2 + (side === 'O' ? 1 : 0), hero: side, from, to });
      from = null;
    };
    replay.steps.forEach(({ frame }, i) => {
      const on = heroSpellDamage(frame, side, std);
      if (on) from ??= i;
      else end(i);
    });
    end(null);
  }
  for (const s of stints(replay.steps, (c) => minionSpellDamage(c, std))) out.push(onMinion(MINION_MOTES, 57, s));
  out.push(...auraStanding(replay.steps, (c) => hasAura(c, std)));
  out.push(...frozenMist(replay, at));
  return out;
}

/** The effects of particles.json they need. */
export const standingEffects = (replay: CnReplay, std: StdLook): Set<string> => {
  const want = new Set([FIREFLIES]);
  if (replay.steps.some(({ frame }) => (['L', 'O'] as const).some((side) => (frame.players[side].spell?.power ?? 0) > 0))) want.add(HERO_MOTES);
  if (replay.steps.some(({ frame }) => frame.cards.some((c) => minionSpellDamage(c, std)))) want.add(MINION_MOTES);
  if (replay.steps.some(({ frame }) => frame.cards.some((c) => c.type === 'MINION' && c.zone === 'PLAY' && hasAura(c, std)))) want.add(AURA);
  return want;
};
