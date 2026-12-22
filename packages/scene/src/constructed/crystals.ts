// New crystals of our rack between two snapshots of P2l's table: what the step shows them with (`choreo.ts`, `fx.ts`).
import type { SceneState } from '../model.ts';
import { crystalAt } from './mana.ts';
import { STD_KEYS } from './standard.ts';

/**
 * The rack's places from `from` up to `to` that got a crystal; `temp`, those that are this turn's alone (the Coin's).
 * Null when it got none, or without P2l's rack.
 */
export function newCrystals(prev: SceneState, next: SceneState): { from: number; to: number; temp(i: number): boolean } | null {
  const key = STD_KEYS.mana('L');
  const z = next.objects[key];
  const from = Math.min(prev.objects[key]?.health ?? 0, 10), to = Math.min(z?.health ?? 0, 10);
  if (!z || to <= from) return null;
  return { from, to, temp: (i) => crystalAt(i, to, z.attack, Math.min(z.armor, to), Number(z.look ?? 0) || 0, z.tier).kind === 'temp' };
}
