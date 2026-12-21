import type { CnPlayer } from '@hearthpulse/hpr';

const clamp = (n: number, max = 10): number => Math.min(max, Math.max(0, n));

/** The fold includes TEMP_RESOURCES in mana. Subtract costs before limiting the visible rack. */
export function manaOf(p: CnPlayer, temporary = 0) {
  const total = clamp(p.mana);
  const locked = clamp(p.locked, total);
  // RESOURCES_USED already includes the locked crystals at turn start.
  const available = clamp(p.mana - Math.max(0, p.used), total - locked);
  return { total, available, locked, temp: clamp(temporary, total - locked), owed: clamp(p.owed) };
}

/** Temporary crystals are spent first. Debt next turn is independent of locks this turn. */
export function crystalAt(i: number, total: number, available: number, locked: number, temp: number, owed: number) {
  const end = total - locked;
  return {
    kind: i >= end ? 'red' : i >= end - temp ? 'temp' : 'blue',
    spent: i >= available && i < end,
    locked: i >= end,
    owed: i >= Math.max(0, total - owed) && i < Math.max(total, owed),
  } as const;
}
