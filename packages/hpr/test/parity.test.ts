// AC2: the frames equal the ones Hearthpulse's BattlegroundsMatchReplay gives for the same file.
import { expect, it } from 'vitest';
import { parseHpr } from '../src/index.ts';
import { fixture, games, replayOf } from './fixtures.ts';

it.each(games)('%s folds into the frames of Hearthpulse', game => {
  const replay = replayOf(parseHpr(fixture(`${game}.web.hpr`)));
  const expected: unknown = JSON.parse(fixture(`${game}.frames.json`));

  // toStrictEqual: an absent actor, target, choice, result or sourceCardId has no key at all, not undefined.
  expect(replay.steps.map(s => s.frame)).toStrictEqual(expected);
});

it('a step takes the time of the T or F line it follows, 0 before the first', () => {
  const frames = replayOf(parseHpr(fixture('battlegrounds-steps.web.hpr'))).steps.map(s => s.frame);
  let opened = 0;
  const expected = frames.map(f => (opened = f.kind === 'TurnStart' || f.kind === 'CombatStart' ? f.seconds : opened));

  expect(frames.map(f => f.seconds)).toEqual(expected);
  expect(new Set(expected).size).toBeGreaterThan(3);
});
