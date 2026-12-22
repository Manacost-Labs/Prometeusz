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
 * The step's draws from an empty deck, in the file's order: each `V L|O FATIGUE v` is one strike of `v`. `last`: the
 * step's Fatigue of its context, the only strike where the file has no tag for it (`legacyFatigue`).
 */
export function fatigueStrikes(changes: CnStep['changes'], last: Fatigue): Fatigue[] {
  const seen: Record<CnSide, number> = { L: 0, O: 0 };
  const out: Fatigue[] = [];
  for (const c of changes) {
    if (!fatigueChange(c) || c.value <= seen[c.side]) continue;
    seen[c.side] = c.value;
    out.push({ side: c.side, n: c.value });
  }
  return out.length > 0 ? out : [last];
}

/** What a hero lost in a step: `other` to anything but Fatigue, `taken[i]` to the i-th strike of the step (0: none of its). */
export interface FatigueLoss {
  other: number;
  taken: number[];
}

/**
 * A hero's losses of the step told apart by the order of its lines: what goes after a strike's tag is that strike's, up to
 * its number. `before`: the hero's health and armor before the step, `now`: its card after it.
 */
export function fatigueLoss(
  changes: CnStep['changes'], now: { id: number; side: string; health: number }, before: { health: number; armor: number },
): FatigueLoss {
  const mine = (tag: string) => (c: CnStep['changes'][number]): boolean => c.kind === 'tag' && c.id === now.id && c.tag === tag;
  const last = changes.findLast(mine('DAMAGE'));
  // `health` is HEALTH less DAMAGE: the DAMAGE before the step is what makes the difference.
  let damage = last?.kind === 'tag' ? last.value + now.health - before.health : 0;
  let armor = before.armor;
  const seen: Record<CnSide, number> = { L: 0, O: 0 };
  const out: FatigueLoss = { other: 0, taken: [] };
  let room = 0;
  for (const c of changes) {
    if (fatigueChange(c)) {
      if (c.value <= seen[c.side]) continue;
      seen[c.side] = c.value;
      room = c.side === now.side ? c.value : 0;
      out.taken.push(0);
      continue;
    }
    let lost = 0;
    if (mine('DAMAGE')(c) && c.kind === 'tag') {
      lost = c.value - damage;
      damage = c.value;
    } else if (mine('ARMOR')(c) && c.kind === 'tag') {
      lost = armor - c.value;
      armor = c.value;
    }
    if (lost <= 0) continue;
    const own = Math.min(lost, room);
    if (own > 0) out.taken[out.taken.length - 1] = (out.taken.at(-1) ?? 0) + own;
    room -= own;
    out.other += lost - own;
  }
  return out;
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
