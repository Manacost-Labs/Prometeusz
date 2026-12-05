import { readFileSync } from 'node:fs';
import { parseHpr, type BgReplay } from '@hearthpulse/hpr';

/** The Hearthpulse fixtures of `@hearthpulse/hpr` (packages/hpr/test/fixtures/README.md). */
export const games = ['battlegrounds-5th', 'duos-partner', 'battlegrounds-steps'] as const;

export function fixtureReplay(name: string): BgReplay {
  const text = readFileSync(new URL(`../../hpr/test/fixtures/${name}.web.hpr`, import.meta.url), 'utf8');
  return replayOf(text);
}

export function replayOf(text: string): BgReplay {
  const r = parseHpr(text);
  if (!r.ok) throw new Error(`not read: ${r.error}`);
  return r.replay;
}

/** A synthetic HPR4 Battlegrounds file of `lines` (no file of the client, no game of a player). */
export function synthetic(lines: readonly string[]): BgReplay {
  const header = { kind: 'battlegrounds', summary: { mode: 'Battlegrounds' }, truncated: false, events: lines.length };
  return replayOf(['HPR4', JSON.stringify(header), ...lines].join('\n') + '\n');
}
