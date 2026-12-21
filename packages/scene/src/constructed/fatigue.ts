import type { CnFrame, CnSide, CnStep } from '@hearthpulse/hpr';

export interface Fatigue {
  side: CnSide;
  n: number;
}

/** FATIGUE is the cumulative number of failed draws for a player. */
export function fatigueChange(change: CnStep['changes'][number]): change is Extract<CnStep['changes'][number], { kind: 'player' }> {
  return change.kind === 'player' && change.tag === 'FATIGUE';
}

/**
 * Legacy recordings lack FATIGUE. Use the loss recorded on the same hero on an empty-deck turn start.
 * The old count of empty-deck turns missed failed draws during card effects and after a deck refill.
 */
export function legacyFatigue(step: CnStep, before: CnFrame | undefined, recordedDeck: ReadonlySet<CnSide>): Fatigue | undefined {
  const { frame, changes } = step;
  const { active: side } = frame;
  if (frame.kind !== 'TurnStart' || !side || !before || frame.playerTurn <= 1 || !recordedDeck.has(side)
      || before.players[side].deck !== 0 || frame.players[side].deck !== 0) return undefined;
  const hero = before.cards.findLast(c => c.side === side && c.type === 'HERO' && !c.dying);
  const now = hero && frame.cards.find(c => c.id === hero.id);
  if (!hero || !now || hero.immune || now.immune) return undefined;
  const damage = changes.filter(c => c.kind === 'tag' && c.id === hero.id && c.tag === 'DAMAGE');
  if (damage.length > 1 || now.health > hero.health || now.armor > hero.armor) return undefined;
  const n = hero.health - now.health + hero.armor - now.armor;
  return n > 0 ? { side, n } : undefined;
}
