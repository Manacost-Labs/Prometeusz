import { describe, expect, it } from 'vitest';
import { duosBoards, isDuos, parseHpr, parseReplay } from '../src/index.ts';
import { fixture, replayOf } from './fixtures.ts';

function game(lines: string[], version = 5, mode = 'Duos') {
  const header = JSON.stringify({ kind: 'battlegrounds', events: lines.length, summary: { mode } });
  return replayOf(parseHpr(['HPR' + String(version), header, ...lines].join('\n')));
}

const hand = 'E 3 L HAND 1 BGS_004 MINION ATK=1 HEALTH=4';
const own = 'E 6 L PLAY 1 BG26_146 MINION ATK=2 HEALTH=5';
const partner = 'E 9 P PLAY 1 BGS_039 MINION ATK=2 HEALTH=3';

describe('recorded transfers in HPR5', () => {
  it('distinguishes a buy, outgoing and incoming cards, their hand changes and the actual play', () => {
    const text = fixture('synthetic-duos.hpr');
    const parsed = parseReplay(text);
    if (!parsed.ok || parsed.replay.kind === 'constructed') throw new Error('Duos parse failed');
    const { steps } = parsed.replay;
    expect(steps.map(s => s.frame)).toEqual(replayOf(parseHpr(text)).steps.map(s => s.frame));
    expect(steps.slice(2, 6).map(s => s.frame.kind)).toEqual(['Buy', 'Pass', 'Receive', 'Play']);
    expect(steps[3]?.frame.actor).toEqual(steps[2]?.frame.actor);
    expect(steps[3]?.frame.actor).toMatchObject({ side: 'L', zone: 'HAND', cardId: 'BGS_004' });
    expect(steps[3]?.frame.cards.some(c => c.id === 3)).toBe(false);
    expect(steps[3]?.changes).toContainEqual({ kind: 'leave', id: 3 });
    expect(steps[3]?.frame.gold).toBe(1);
    expect(steps[4]?.frame.actor).toMatchObject({ id: 7, side: 'L', zone: 'HAND', cardId: 'BGS_061' });
    expect(steps[4]?.frame.cards.find(c => c.id === 7)).toEqual(steps[4]?.frame.actor);
    expect(steps[4]?.frame.gold).toBe(1);
    expect(steps.slice(15, 17).map(s => [s.frame.kind, s.frame.actor])).toEqual([['Pass', undefined], ['Receive', undefined]]);
  });

  it('never guesses from X/E, a stale hand id, an offer, a hidden hand, or a later step', () => {
    const { steps } = game(['T 1 1', hand, 'X 3', 'E 4 B PLAY 1 BGS_039 MINION', 'M PASS 3', 'M PASS 4',
      'M RECEIVE 3', 'M RECEIVE 8', 'E 8 P HAND 1 SECRET_CARD SPELL', 'M REFRESH -', hand]);
    expect(steps.map(s => s.frame.kind)).toEqual(['TurnStart', 'Pass', 'Pass', 'Receive', 'Receive', 'Refresh']);
    expect(steps.every(s => !s.frame.actor)).toBe(true);
    expect(JSON.stringify(steps)).not.toContain('SECRET_CARD');
  });

  it('only names the card when a move is immediately paired with the right local hand change', () => {
    const { steps } = game(['T 1 1', hand, 'M PASS 3', 'X 7', 'M RECEIVE 3', hand, 'X 3',
      'M RECEIVE 3', 'V L RESOURCES_USED 2', hand, 'M PASS 3', 'X 3', 'M RECEIVE 3', hand]);
    const transfers = steps.filter(s => s.frame.kind === 'Pass' || s.frame.kind === 'Receive');
    expect(transfers.map(s => s.frame.actor?.cardId)).toEqual([undefined, undefined, undefined, 'BGS_004', 'BGS_004']);
  });

  it('ignores malformed moves, moves outside the shop, and another format’s events', () => {
    const lines = ['T 1 0', hand, 'M PASS 0', 'M PASS -2', 'M PASS 3 4', 'M RECEIVE', 'M RECEIVE 12345678',
      'F 1 5', 'M PASS 3', 'M RECEIVE 1', 'f TIE 0 0', 'R 2'];
    expect(game(lines).steps.map(s => s.frame.kind)).toEqual(['TurnStart', 'CombatStart', 'CombatEnd', 'End']);
    const old = game(['T 1 0', hand, 'M PASS 3', 'X 3', 'M RECEIVE 3', hand, 'F 1 1', partner], 4);
    expect(isDuos(old)).toBe(true);
    expect(old.steps.map(s => s.frame.kind)).toEqual(['TurnStart', 'CombatStart']);
    expect(duosBoards(old.steps)).toEqual([null, null]);
    expect(isDuos(game(['T 1 0'], 4, 'Battlegrounds'))).toBe(false);
  });

  it('does not use a zero entity in place of a hidden card, or a malformed card name', () => {
    const { steps } = game(['T 1 0', 'E 0 L HAND 1 BGS_004 MINION', 'M PASS -', 'M RECEIVE -',
      'E 0 L HAND 1 BGS_004 MINION', 'M RECEIVE 5', 'E 5 L HAND 2 ../OTHER SPELL', 'M PASS 5']);
    expect(steps.slice(1).map(s => s.frame.actor)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('two independent rows', () => {
  it('only offers the actual last shop of this turn until the first local combat row arrives', () => {
    const replay = game(['T 1 1', own, 'M REFRESH -', 'V 6 ATK 5', 'F 1 2', 'X 6', partner, 'M TRIGGER 9',
      'M ATTACK 6 8', own, 'M DEATHS -', 'Y 6', 'M TRIGGER 9', 'f WIN 0 3', 'T 2 3', 'F 2 4', partner]);
    const boards = duosBoards(replay.steps);
    for (const i of [2, 3]) {
      expect(boards[i]).toMatchObject({ focus: 'P', L: [], localKnown: false, beforeCombat: { step: 1, cards: [{ id: 6, attack: 5 }] } });
    }
    expect(boards[4]?.focus).toBe('L');
    expect(boards[4]?.beforeCombat).toBeUndefined();
    expect(boards[6]).toMatchObject({ focus: 'P', localKnown: true, L: [] });
    expect(boards[6]?.beforeCombat).toBeUndefined();
    expect(boards.at(-1)).toMatchObject({ focus: 'P', localKnown: false, L: [] });
    expect(boards.at(-1)?.beforeCombat).toBeUndefined();
  });

  it('focuses the surviving row when a batched combat start includes deaths on the other board', () => {
    const player = game(['T 1 1', own, 'F 1 2', partner, 'Y 9']);
    const teammate = game(['T 1 1', own, 'F 1 2', partner, 'Y 6']);
    expect(duosBoards(player.steps)[1]).toMatchObject({ focus: 'L', P: [] });
    expect(duosBoards(teammate.steps)[1]).toMatchObject({ focus: 'P', L: [], localKnown: true });
    expect(duosBoards(teammate.steps)[1]?.beforeCombat).toBeUndefined();
  });

  it('indexes the HPR5 golden by recorded actors and targets, without inferring any transfers', () => {
    const replay = replayOf(parseHpr(fixture('duos-partner.web.hpr')));
    const boards = duosBoards(replay.steps);
    expect(boards.map(b => b?.focus ?? '-').join('')).toBe('--PPLLLLLLL--');
    expect(boards[2]?.L.map(c => c.id)).toEqual([6]);
    expect(boards[2]?.P.map(c => c.id)).toEqual([10]);
    expect(boards[3]?.P[0]?.health).toBe(3);
    expect(replay.steps.some(s => s.frame.kind === 'Pass' || s.frame.kind === 'Receive')).toBe(false);
  });

  it('separates unavailable from a known death, resets on cleanup and never borrows a later fight', () => {
    const replay = game(['T 1 0', own, partner, 'F 1 1', 'M TRIGGER 6', partner, 'M DEATHS -', 'Y 9', 'f TIE 0 0',
      'T 2 3', 'F 2 4', partner, 'T 3 5', 'F 3 6', 'E 10 P PLAY 0 SECRET_HERO HERO', 'E 11 P HAND 0 SECRET_HAND MINION', 'R 1']);
    const boards = duosBoards(replay.steps);
    expect(boards.map(b => b?.focus ?? '-').join('')).toBe('--LP--P---');
    expect(boards[3]?.P).toEqual([]);
    expect(boards[4]).toBeNull();
    expect(replay.steps[7]?.changes).toContainEqual({ kind: 'leave', id: 9 });
    expect(replay.steps[7]?.frame.cards.some(c => c.side === 'P')).toBe(false);
    expect(JSON.stringify(replay.steps)).not.toContain('SECRET_');
  });
});
