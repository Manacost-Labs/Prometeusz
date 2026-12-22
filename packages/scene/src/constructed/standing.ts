// What stands on the standard table in particles for as long as the game lasts, or a hero has spell damage
// (`fx/standing.ts` plays it).
import type { CnFrame, CnReplay, CnSide } from '@hearthpulse/hpr';
import type { Standing } from '../fx/standing.ts';
import type { StdLook } from './snapshot.ts';

const FIREFLIES = 'std.board.lightbugs';
const HERO_MOTES = 'std.hero.spellpower';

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

/** The effects that stand on the table of a replay, each from the step it comes in to the step it goes in. */
export function standingFx(replay: Pick<CnReplay, 'steps'>, std: StdLook): Standing[] {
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
  return out;
}

/** The effects of particles.json they need. */
export const standingEffects = (replay: CnReplay): Set<string> => {
  const want = new Set([FIREFLIES]);
  if (replay.steps.some(({ frame }) => (['L', 'O'] as const).some((side) => (frame.players[side].spell?.power ?? 0) > 0))) want.add(HERO_MOTES);
  return want;
};
