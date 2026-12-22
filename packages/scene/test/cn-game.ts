// A short Constructed game written in lines of the file, with its scenes and effects (tests of `constructed/`).
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import type { Timeline } from '../src/choreo.ts';
import { cnFxEvents } from '../src/constructed/fx.ts';
import { standardBook, type StandardCards } from '../src/constructed/looks.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import type { HistoryLayout } from '../src/constructed/history.ts';
import type { FxEvent } from '../src/fx/track.ts';

export const CARDS: StandardCards = {
  HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_05: { type: 'HERO', cardClass: 'HUNTER' }, HERO_08bp: { type: 'HERO_POWER' }, HERO_05bp: { type: 'HERO_POWER' },
  SPELL_1: { type: 'SPELL', cardClass: 'MAGE' }, SECRET_1: { type: 'SPELL', cardClass: 'MAGE', mechanics: ['SECRET'] },
  MINION_1: { type: 'MINION' }, WEAPON_1: { type: 'WEAPON' }, LOCATION_1: { type: 'LOCATION' },
};

const HEAD = [
  'T 1 L 0', 'E 1 L PLAY 0 HERO_08 HERO HEALTH=30', 'E 2 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_05 HERO HEALTH=30', 'E 4 O PLAY 0 HERO_05bp HERO_POWER COST=2', 'D L 10', 'D O 10',
];

/** A game of `lines` after its heroes; the game proper starts with them. `history`: the pack's column of played cards. */
export function game(lines: readonly string[], cards = CARDS, o: { history?: HistoryLayout; summary?: Record<string, unknown> } = {}): { s: ConstructedScenes; replay: CnReplay; at(kind: string, n?: number): { i: number; tl: Timeline; fx: readonly FxEvent[] } } {
  const events = [...HEAD, ...lines, 'R WON'];
  const header = { kind: 'constructed', summary: { mode: 'Ranked', format: 'FT_STANDARD', playDetails: true, ...o.summary }, truncated: false, events: events.length };
  const r = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error(JSON.stringify(r));
  const replay = r.replay;
  const s = new ConstructedScenes(replay, standardBook(cards), stdLook(cards), o.history);
  return {
    s, replay,
    at(kind, n = 0) {
      const i = replay.steps.map((x, k) => (x.frame.kind === kind ? k : -1)).filter((k) => k >= 0)[n];
      const step = i === undefined ? undefined : replay.steps[i];
      if (i === undefined || !step) throw new Error(`no ${kind} ${String(n)}`);
      const tl = s.timeline(i);
      return { i, tl, fx: cnFxEvents(tl, step, i) };
    },
  };
}
