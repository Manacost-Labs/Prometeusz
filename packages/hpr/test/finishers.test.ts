import { describe, expect, it } from 'vitest';
import { finishersOf, parseHpr } from '../src/index.ts';
import { fixture, games, replayOf } from './fixtures.ts';

/** A golden game of Hearthpulse with `extra` in its header's summary. */
function withSummary(name: string, extra: Record<string, unknown>): ReturnType<typeof replayOf> {
  const lines = fixture(`${name}.web.hpr`).split('\n');
  const header = JSON.parse(lines[1] ?? '') as { summary?: Record<string, unknown> };
  header.summary = { ...header.summary, ...extra };
  lines[1] = JSON.stringify(header);
  return replayOf(parseHpr(lines.join('\n')));
}

describe('finishersOf', () => {
  it.each(games)('%s, written before the fields, names no finisher', (name) => {
    expect(finishersOf(replayOf(parseHpr(fixture(`${name}.web.hpr`)))).size).toBe(0);
  });

  it('reads the finisher of each combat by its turn', () => {
    const replay = withSummary('battlegrounds-5th', { finisherId: 100, finishers: [{ turn: 1, id: 86 }, { turn: 3, id: 100 }] });
    expect([...finishersOf(replay)]).toEqual([[1, 86], [3, 100]]);
    expect(replay.header.summary?.finisherId).toBe(100);
  });

  it('leaves broken entries out and keeps the last one of a turn', () => {
    const finishers = [null, 5, { turn: 0, id: 1 }, { turn: 2, id: 0 }, { turn: 1000, id: 5 }, { turn: 2, id: '7' }, { turn: 4, id: 1.5 },
      { turn: 5, id: 10_000_000 }, { turn: 6, id: 1 }, { turn: 6, id: 106 }];
    expect([...finishersOf(withSummary('battlegrounds-5th', { finishers }))]).toEqual([[6, 106]]);
  });

  it.each([null, 'x', { turn: 1, id: 2 }, 7])('finishers %j are none, the file still reads', (finishers) => {
    expect(finishersOf(withSummary('battlegrounds-5th', { finishers })).size).toBe(0);
  });

  it('our own favorite never stands in for a combat without an entry', () => {
    expect(finishersOf(withSummary('battlegrounds-5th', { finisherId: 100 })).size).toBe(0);
  });

  it('changes no step', () => {
    const plain = replayOf(parseHpr(fixture('battlegrounds-5th.web.hpr')));
    expect(withSummary('battlegrounds-5th', { finishers: [{ turn: 1, id: 86 }] }).steps).toEqual(plain.steps);
  });
});
