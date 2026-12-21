// The replays of the goldens: the synthetic ones of replays/, and those the tests of the other packages already have.
import { readFileSync } from 'node:fs';
import { locksFile } from '../../scene/test/locks-game.ts';
import * as arena from './replays/arena.ts';
import * as battlegrounds from './replays/battlegrounds.ts';
import * as duos from './replays/duos.ts';
import * as standard from './replays/standard.ts';

interface Game { summary: object; events: readonly string[] }

/** HPR5 is Duos alone (docs/duos.md); every other game is HPR4. */
const file = (kind: 'battlegrounds' | 'constructed', { summary, events }: Game, version: 'HPR4' | 'HPR5' = 'HPR4'): string =>
  [version, JSON.stringify({ kind, summary, truncated: false, events: events.length }), ...events, ''].join('\n');
const fixture = (name: string): string => readFileSync(new URL(`../../hpr/test/fixtures/${name}.hpr`, import.meta.url), 'utf8');

export const REPLAYS = {
  battlegrounds: () => file('battlegrounds', battlegrounds),
  /** Battlegrounds: another shop, its spells and buffs (packages/hpr's fixture). */
  'battlegrounds-steps': () => fixture('battlegrounds-steps.web'),
  duos: () => file('battlegrounds', duos, 'HPR5'),
  standard: () => file('constructed', standard),
  /** Standard, ours to win: the mulligan with the Coin, overkill of a hero (packages/hpr's fixture). */
  'standard-win': () => fixture('synthetic-constructed'),
  /** Wild: secrets with their sheaths and locks, locations with their doors (packages/scene's game). */
  wild: () => locksFile(true),
  arena: () => file('constructed', arena),
  'arena-lost': () => file('constructed', arena.lost),
} satisfies Record<string, () => string>;

export type ReplayName = keyof typeof REPLAYS;

/** The replay of a scene; `place` ends a Battlegrounds game on that place. */
export function replayText({ replay, place }: { replay: ReplayName; place?: number }): string {
  const text = REPLAYS[replay]();
  if (place === undefined) return text;
  const row = new RegExp(`^(L \\d+ L \\S+) \\d+`, 'gm');
  return text.replace(/^R \d+$/m, `R ${place}`).replace(/"placement":\d+/, `"placement":${place}`).replace(row, `$1 ${place}`);
}
