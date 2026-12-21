// What the end screen shows of the game's result (Hearthpulse, written since 2026-12-21, docs/match-replay.md "Data for
// the 3D player"): the Arena run's score, the Duos partner's hero and the Duos end's `R place`.
import { describe, expect, it } from 'vitest';
import { parseReplay } from '../src/index.ts';
import type { AnyReplay } from '../src/index.ts';

function read(kind: string, summary: Record<string, unknown>, events: readonly string[], magic = 'HPR4'): AnyReplay {
  const result = parseReplay([magic, JSON.stringify({ kind, summary, events: events.length }), ...events, ''].join('\n'));
  if (!result.ok) throw new Error(result.error);
  return result.replay;
}

const GAME = ['E 1 L PLAY 0 HERO_09 HERO HEALTH=30', 'E 2 O PLAY 0 HERO_08 HERO HEALTH=30', 'T 5 L 0', 'V L PLAYSTATE WON', 'R WON'];
const arena = (score: unknown): AnyReplay => read('constructed', { mode: 'Arena', gameType: 'GT_ARENA', arena: score }, GAME);
const score = (winsBefore: unknown, lossesBefore: unknown, winsAfter: unknown, lossesAfter: unknown): Record<string, unknown> =>
  ({ winsBefore, lossesBefore, winsAfter, lossesAfter });

describe("the Arena run's score in the summary", () => {
  it.each([[5, 1, 6, 1], [5, 1, 5, 2], [11, 2, 12, 2], [7, 2, 7, 3], [0, 4, 0, 5], [3, 1, 3, 1]])('%i-%i -> %i-%i reads as written', (...n) => {
    expect(arena(score(...n)).header.summary?.arena).toEqual(score(...n));
  });

  it.each([
    ['a word', 'six'], ['null', null], ['a missing count', { winsBefore: 1, lossesBefore: 0, winsAfter: 2 }],
    ['a fraction', score(1.5, 0, 2.5, 0)], ['more than 12 wins', score(12, 0, 13, 0)], ['more than 5 losses', score(0, 5, 0, 6)],
    ['a win taken back', score(3, 0, 2, 0)], ['two games at once', score(3, 0, 4, 1)], ['a text count', score('3', 0, 4, 0)],
  ])('%s: the score is left out, not the file', (_, value) => {
    const replay = arena(value);
    expect(replay.header.summary).not.toHaveProperty('arena');
    expect(replay.header.summary?.mode).toBe('Arena');
  });

  it('absent in an older file', () => {
    expect(read('constructed', { mode: 'Arena' }, GAME).header.summary).toEqual({ mode: 'Arena' });
  });
});

describe('the end of a Duos game', () => {
  // The golden game `duos-partner.hpr` of Hearthpulse, shortened: the partner fights, the game ends in the tavern.
  const DUOS = ['E 1 L PLAY 0 TB_BaconShop_HERO_50 HERO HEALTH=30', 'L 1 L TB_BaconShop_HERO_50 1 30 0 0', 'L 2 - BG20_HERO_102 1 30 0 2',
    'T 1 0', 'F 1 0', 'E 8 O PLAY 1 BGS_119 MINION ATK=1 HEALTH=2', 'E 10 P PLAY 1 BG25_011 MINION ATK=4 HEALTH=4',
    'M ATTACK 10 8', 'V 8 DAMAGE 4', 'M DEATHS -', 'Y 8', 'f WIN 0 5', 'R 1'];
  const duos = (partnerHeroCardId?: unknown): AnyReplay => read('battlegrounds', { mode: 'Duos', partnerHeroCardId }, DUOS, 'HPR5');

  it("`R` gives the team's place after the combat it closes", () => {
    const steps = duos().steps.map((s) => s.frame);
    expect(steps.at(-1)).toMatchObject({ kind: 'End', phase: 'End', place: 1 });
    expect(steps.at(-2)).toMatchObject({ kind: 'CombatEnd', result: 'WIN' });
  });

  it("the partner's hero reads as a card id; another form is left out", () => {
    expect(duos('BG20_HERO_102').header.summary?.partnerHeroCardId).toBe('BG20_HERO_102');
    for (const bad of ['Имя#1234', 'a b', '', 7, null, 'x'.repeat(65)]) expect(duos(bad).header.summary).not.toHaveProperty('partnerHeroCardId');
    expect(duos().header.summary).not.toHaveProperty('partnerHeroCardId');
  });
});
