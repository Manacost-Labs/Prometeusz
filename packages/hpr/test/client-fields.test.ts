// What the client draws beside the cards (Hearthpulse docs/match-replay.md "What the client draws", summary
// `clientFields`): corpse counters, triggers and the rope of a Constructed game, the tavern's prices.
import { describe, expect, it } from 'vitest';
import { parseHpr, parseReplay, pricesOf, ropeBurns } from '../src/index.ts';
import type { CnChange, CnStep } from '../src/index.ts';
import { file, game, post } from './constructed-game.ts';
import { fixture, games, replayOf } from './fixtures.ts';

const flag = ',"clientFields":true';

function stepsOf(text: string): CnStep[] {
  const result = parseReplay(text);
  if (!result.ok || result.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return result.replay.steps;
}

const table = [
  'T 1 L 0',
  'E 1 L PLAY 0 HERO_11 HERO HEALTH=30',
  'E 2 O PLAY 0 HERO_08 HERO HEALTH=30',
  'E 3 L PLAY 1 RLK_511 MINION ATK=2 HEALTH=2',
  'E 4 O SECRET 0 - -',
  'S MAIN_READY',
];

const played = (...lines: string[]): CnStep[] => stepsOf(file([...table, ...lines], [], 'HPR4', flag));
const changesOf = <K extends CnChange['kind']>(steps: readonly CnStep[], kind: K): Extract<CnChange, { kind: K }>[] =>
  steps.flatMap(s => s.changes).filter((c): c is Extract<CnChange, { kind: K }> => c.kind === kind);

describe('corpse counters', () => {
  it('a player has one only while the client shows it', () => {
    const steps = played('V L CORPSES 0', 'B', 'V L CORPSES 3', 'V O CORPSES 1', 'U 3 -', 'B', 'V O CORPSES -1', 'U 3 -');
    expect(steps.map(s => [s.frame.players.L.corpses, s.frame.players.O.corpses]))
      .toEqual([[undefined, undefined], [0, undefined], [3, 1], [3, undefined]]);
    expect(Object.keys(steps[0]?.frame.players.O ?? {})).not.toContain('corpses');
  });
});

describe('triggers', () => {
  it('stand in the step where they started, ahead of what they did', () => {
    const steps = played('B', 'U 1 -', 't 3 TRIGGER_VISUAL', 'V 2 DAMAGE 1', 't 3 DEATHRATTLE', 'V 2 DAMAGE 2');
    expect(steps.at(-1)?.changes).toEqual([
      { kind: 'trigger', id: 3, side: 'L', cardId: 'RLK_511', keyword: 'TRIGGER_VISUAL' },
      { kind: 'tag', id: 2, tag: 'DAMAGE', value: 1 },
      { kind: 'trigger', id: 3, side: 'L', cardId: 'RLK_511', keyword: 'DEATHRATTLE' },
      { kind: 'tag', id: 2, tag: 'DAMAGE', value: 2 },
    ]);
  });

  it('an opponent\'s secret brings its card, though no frame shows it face up', () => {
    const steps = played('B', 'U 1 -', 'X 4', 'E 5 O GRAVEYARD 0 EX1_287 SPELL COST=3', 't 5 SECRET');
    expect(steps.at(-1)?.changes).toEqual([
      { kind: 'leave', id: 4 },
      { kind: 'trigger', id: 5, side: 'O', cardId: 'EX1_287', keyword: 'SECRET' },
    ]);
    expect(steps.some(s => s.frame.cards.some(c => c.cardId === 'EX1_287'))).toBe(false);
  });

  it.each(['t 4 SECRET', 't 99 TRIGGER_VISUAL', 't 3', 't 3 lower', 't - DEATHRATTLE'])('%s: a card back, an unknown card or a broken line gives none', line => {
    expect(changesOf(played(line), 'trigger')).toEqual([]);
  });
});

describe('the rope', () => {
  const steps = played(
    'B', 'U 1 -', 'r 55 75', 'V 2 DAMAGE 1', 'r 62 75', 'B', 'U 1 -', 'r 75 75',
    'T 2 O 80', 'S MAIN_READY', 'r 0 10', 'V 2 DAMAGE 2', 'r 4 75', 'B', 'U 2 -');

  it('lights inside a step and burns in the ones after it, until the turn ends or the limit grows', () => {
    expect(steps.map(s => [s.frame.kind, s.frame.rope])).toEqual([
      ['Start', undefined], ['TurnStart', undefined], ['Use', undefined], ['Use', { elapsed: 62, limit: 75 }],
      ['TurnStart', undefined], ['Use', undefined],
    ]);
  });

  it('every line is a change in its place', () => {
    expect(changesOf(steps, 'rope').map(c => [c.elapsed, c.limit, ropeBurns(c)]))
      .toEqual([[55, 75, true], [62, 75, true], [75, 75, true], [0, 10, true], [4, 75, false]]);
    expect(steps[2]?.changes.map(c => c.kind)).toEqual(['rope', 'tag', 'rope']);
  });

  it.each(['r 5', 'r -1 75', 'r 5 0', 'r x 75'])('%s: a broken line is skipped', line => {
    expect(changesOf(played(line), 'rope')).toEqual([]);
  });
});

describe('the tavern\'s prices', () => {
  const text = [
    'HPR4',
    '{"kind":"battlegrounds","summary":{"mode":"Battlegrounds","clientFields":true},"truncated":false,"events":20}',
    'T 1 0',
    'V L REFRESH_COST 1',
    'V L FREEZE_COST 0',
    'V L UPGRADE_COST 5',
    'E 1 L PLAY 0 BG28_HERO_400 HERO HEALTH=30',
    'E 2 L PLAY 0 BG28_HERO_400p HERO_POWER COST=1',
    'E 3 B PLAY 1 BG28_512 BATTLEGROUND_SPELL TECH_LEVEL=1 COST=2',
    'E 4 B PLAY 2 BGS_004 MINION ATK=1 HEALTH=1',
    'M REFRESH -',
    'V L REFRESH_COST 0',
    'X 3',
    'M POWER 2 -',
    'V 2 COST -1',
    'M UPGRADE -',
    'V L UPGRADE_COST -1',
    'E 5 B PLAY 1 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1 COST=0',
    'M BUY 5',
    'E 5 L HAND 1 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1',
    'V L RESOURCES_USED 1',
    'R 1',
    'G {"rounds":[],"lobby":[]}',
    '',
  ].join('\n');

  it('per step: the buttons, a spell\'s and our hero power\'s coin', () => {
    const prices = pricesOf(replayOf(parseHpr(text)).steps);
    expect(prices.map(p => [p.refresh, p.upgrade, p.freeze, [...p.cards]])).toEqual([
      [1, 5, 0, [[2, 1], [3, 2]]],
      [0, 5, 0, [[2, 1]]],
      [0, 5, 0, []],
      [0, null, 0, [[5, 0]]],
      [0, null, 0, []],
      [0, null, 0, []],
    ]);
    // A step that changes no price shares the object.
    expect(prices[5]).toBe(prices[4]);
  });

  it('change no field of the frames', () => {
    const frames = (t: string): unknown => replayOf(parseHpr(t)).steps.map(s => s.frame);
    const old = text.split('\n').filter(l => !/^V (?:\d+ COST|L \w+_COST) /.test(l)).map(l => l.replace(/ COST=\d+$/, ''))
      .join('\n').replace('"events":20', '"events":15');
    expect(frames(old)).toEqual(frames(text));
    expect(pricesOf(replayOf(parseHpr(old)).steps).every(p => p.refresh === null && p.cards.size === 0)).toBe(true);
  });

  it.each(games)('%s: read from the app\'s own file', name => {
    const replay = replayOf(parseHpr(fixture(`${name}.web.hpr`)));
    expect(replay.header.summary?.clientFields).toBe(true);
    expect(pricesOf(replay.steps).at(-1)?.refresh).not.toBeNull();
  });
});

describe('the summary\'s clientFields', () => {
  it('is kept as a boolean and left out in another form', () => {
    const summaryOf = (more: string): unknown => {
      const result = parseReplay(file(game, post, 'HPR4', more));
      return result.ok ? result.replay.header.summary?.clientFields : 'not read';
    };
    expect(summaryOf(flag)).toBe(true);
    expect(summaryOf(',"clientFields":"yes"')).toBeUndefined();
  });

  it('a file recorded before it has no counter, trigger or rope', () => {
    const steps = stepsOf(file(game, post));
    expect(steps.some(s => s.frame.rope !== undefined || s.frame.players.L.corpses !== undefined || s.frame.players.O.corpses !== undefined)).toBe(false);
    expect([...changesOf(steps, 'trigger'), ...changesOf(steps, 'rope')]).toEqual([]);
  });
});
