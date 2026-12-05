import { readFileSync } from 'node:fs';
import type { BgReplay, ParseResult } from '../src/index.ts';

/** The games whose `.web.hpr` and `.frames.json` come from Hearthpulse (fixtures/README.md). */
export const games = ['battlegrounds-5th', 'duos-partner', 'battlegrounds-steps'] as const;

export function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

export function replayOf(result: ParseResult): BgReplay {
  if (!result.ok) throw new Error(`not read: ${result.error}`);
  return result.replay;
}
