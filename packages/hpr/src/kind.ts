import type { AnyReplay, CnReplay } from './types.ts';

/** A Constructed replay (`parseReplay`); a Battlegrounds one otherwise. */
export function isConstructed(replay: AnyReplay): replay is CnReplay {
  return replay.kind === 'constructed';
}
