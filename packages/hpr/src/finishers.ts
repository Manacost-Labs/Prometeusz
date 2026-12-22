import type { BgReplay } from './types.ts';

const isInt = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max;

/**
 * The finisher (`BATTLEGROUNDS_FAVORITE_FINISHER`) that ended the combat of each turn (`turn` as on the `F` line): the
 * summary's `finishers`, the hero that struck being ours or the opponent's. Hearthpulse writes at most 200, turns 1-999,
 * ids 1-9 999 999; the last entry of a turn counts. A broken entry is left out, not the file; a turn without an entry
 * (an older file, a tie) has no finisher here, and `finisherId`, our own choice, never stands in for it.
 */
export function finishersOf(replay: BgReplay): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  const list: unknown = replay.header.summary?.finishers;
  if (!Array.isArray(list)) return out;
  for (const item of (list as unknown[]).slice(0, 200)) {
    if (typeof item !== 'object' || item === null) continue;
    const { turn, id } = item as Record<string, unknown>;
    if (isInt(turn, 999) && isInt(id, 9_999_999)) out.set(turn, id);
  }
  return out;
}
