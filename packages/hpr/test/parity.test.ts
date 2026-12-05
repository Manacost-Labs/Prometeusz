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
