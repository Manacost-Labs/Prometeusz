// The Deity's sigil (Hearthpulse P1c, docs/match-replay.md "The Deity's sigil"): its state per step from the E, V and X
// lines of its card.
import { describe, expect, it } from 'vitest';
import { parseHpr, sigilsOf } from '../src/index.ts';
import type { BgSigil } from '../src/index.ts';
import { fixture, games, replayOf } from './fixtures.ts';

function file(events: readonly string[]): string {
  return ['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 132532 }, events: events.length }), ...events, ''].join('\n');
}

const OURS = 'E 3 L SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1';
const THEIRS = 'E 12 O SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 QUEST_PROGRESS_TOTAL=4 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1';

/** The 2026-12-06 game of docs/match-replay.md, around the example's lines: a hero choice, turn 1, its combat, turn 2. */
const GAME = [
  'C HERO - BG20_HERO_201_SKIN_B,BG31_HERO_802',
  'c BG20_HERO_201_SKIN_B',
  'E 1 L PLAY 0 BG20_HERO_201_SKIN_B HERO HEALTH=30',
  'T 1 34',
  OURS,
  'V 3 QUEST_PROGRESS_TOTAL 4',
  'E 4 B PLAY 1 BG33_886 MINION ATK=2 HEALTH=3 TECH_LEVEL=1',
  'M BUY 4',
  'Z 4 1',
  'F 1 75',
  'E 8 O PLAY 0 BG32_HERO_002 HERO ARMOR=16 HEALTH=30',
  THEIRS,
  'V 12 QUEST_PROGRESS 0',
  'E 11 O PLAY 1 BG33_886 MINION ATK=2 HEALTH=3 TECH_LEVEL=1',
  'M ATTACK 11 4',
  'V 4 DAMAGE 2',
  'f LOSS 2 0',
  'X 12',
  'X 8',
  'X 11',
  'T 2 80',
  'V 3 EXHAUSTED 0',
  'M REFRESH -',
];

const sigil = (o: Partial<BgSigil>): BgSigil => ({
  id: 3, side: 'L', deityDbfId: 132532, progress: 0, total: 4, exhausted: false, attack: 1, health: 1, ...o,
});

describe('the Deity’s sigil', () => {
  it('ours from its E line on, the opponent’s from the combat’s reveal to its X', () => {
    const replay = replayOf(parseHpr(file(GAME)));
    const kinds = replay.steps.map((s) => s.frame.kind);
    const all = sigilsOf(replay.steps);

    expect(kinds).toStrictEqual(['Choice', 'TurnStart', 'Buy', 'CombatStart', 'Attack', 'CombatEnd', 'TurnStart', 'Refresh']);
    expect(all[0]).toStrictEqual([]);
    expect(all[1]).toStrictEqual([sigil({})]);
    expect(all[2]).toStrictEqual([sigil({})]);
    const theirs = sigil({ id: 12, side: 'O' });
    expect(all[3]).toStrictEqual([sigil({}), theirs]);
    expect(all[4]).toStrictEqual([sigil({}), theirs]);
    expect(all[5]).toStrictEqual([sigil({}), theirs]);
    // The clean-up after `f` opens the next step: the opponent's sigil is gone with it.
    expect(all[6]).toStrictEqual([sigil({})]);
    expect(all[7]).toStrictEqual([sigil({})]);
  });

  it('is a card of the frames as before (side, SECRET, card, type): the frames hold no tag of it', () => {
    const replay = replayOf(parseHpr(file(GAME)));
    const shown = replay.steps[3]?.frame.cards.filter((c) => c.zone === 'SECRET').map((c) => [c.id, c.side, c.cardId, c.type]);

    expect(shown).toStrictEqual([[3, 'L', 'BG_OldGod', 'SPELL'], [12, 'O', 'BG_OldGod', 'SPELL']]);
  });

  it('progress and total as the V lines leave them; a step without a sigil change shares the list before it', () => {
    const lines = [...GAME];
    lines.splice(lines.indexOf('V 4 DAMAGE 2') + 1, 0, 'V 12 QUEST_PROGRESS 1', 'M DEATHS -', 'V 12 QUEST_PROGRESS 2');
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);
    const progress = all.map((list) => list.find((s) => s.side === 'O')?.progress ?? null);

    expect(replay.steps.map((s) => s.frame.kind)).toStrictEqual(['Choice', 'TurnStart', 'Buy', 'CombatStart', 'Attack', 'Deaths', 'CombatEnd', 'TurnStart', 'Refresh']);
    expect(progress).toStrictEqual([null, null, null, 0, 1, 2, 2, null, null]);
    expect(all[2]).toBe(all[1]);
    expect(all[6]).toBe(all[5]);
  });

  it('dark once EXHAUSTED becomes 1 in a combat (the Deity awoke), light again at the next tavern’s reset', () => {
    const lines = [...GAME];
    lines.splice(lines.indexOf('V 4 DAMAGE 2') + 1, 0, 'V 3 QUEST_PROGRESS 4', 'V 3 EXHAUSTED 1', 'M DEATHS -');
    const replay = replayOf(parseHpr(file(lines)));
    const dark = sigilsOf(replay.steps).map((list) => list.find((s) => s.side === 'L')?.exhausted ?? null);

    // Choice, TurnStart, Buy, CombatStart, Attack (awoke), Deaths, CombatEnd, TurnStart (EXHAUSTED 0), Refresh.
    expect(dark).toStrictEqual([null, false, false, false, true, true, true, false, false]);
  });

  it('leaves out the tavern’s EXHAUSTED 1 -> 0 (MAIN_READY to MAIN_START_TRIGGERS), also with a Discover between', () => {
    // The 2026-12-08 game (owner's copy, 4dd2ae820403): turn 6 opens with a Discover between the two lines.
    const lines = [
      ...GAME.slice(0, GAME.indexOf('T 2 80')),
      'T 2 80', 'V 3 EXHAUSTED 1', 'C DISCOVER BG34_BlackMarket BG34_Giant_038,BG34_Giant_306', 'c BG34_Giant_306',
      'E 80 L HAND 0 BG34_Giant_306 MINION ATK=5 HEALTH=3 TECH_LEVEL=3', 'V 3 EXHAUSTED 0', 'M REFRESH -',
    ];
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);
    const dark = all.map((list) => list.find((s) => s.side === 'L')?.exhausted ?? null);

    expect(replay.steps.map((s) => s.frame.kind).slice(6)).toStrictEqual(['TurnStart', 'Choice', 'Refresh']);
    expect(dark).toStrictEqual([null, false, false, false, false, false, false, false, false]);
  });

  it('an opponent revealed dark in a combat is dark; a sigil shown in the tavern with EXHAUSTED=1 is not', () => {
    const lines = GAME.map((l) => (l === THEIRS ? `${l} EXHAUSTED=1` : l === OURS ? `${l} EXHAUSTED=1` : l));
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);

    expect(all[1]?.[0]?.exhausted).toBe(false);
    expect(all[3]?.find((s) => s.side === 'O')?.exhausted).toBe(true);
  });

  it('only a SECRET card of L or O with BACON_DEITY_SIGIL=1; the same id shown as another card is no sigil', () => {
    const lines = [
      ...GAME.slice(0, 4),
      'E 3 L SECRET 0 BG_OldGod SPELL BACON_EVOLUTION_CARD_ID=132532',
      'E 5 L SECRET 0 BG24_Quest_120 SPELL',
      'E 6 B PLAY 1 BG_OldGod SPELL BACON_DEITY_SIGIL=1',
      'E 7 L HAND 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1',
      'E 9 L SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=2',
      OURS.replace('E 3 ', 'E 10 '),
      'M REFRESH -',
      'E 10 L SECRET 0 BG_OldGod SPELL',
      'M REFRESH -',
    ];
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);

    expect(all[1]).toStrictEqual([sigil({ id: 10, total: 0 })]);
    expect(all[2]).toStrictEqual([]);
  });

  it('its tags of another form read as 0 (as any tag), its Y takes it away as its X', () => {
    const lines = [...GAME.slice(0, 5), 'V 3 QUEST_PROGRESS x', 'V 3 QUEST_PROGRESS_TOTAL 2147483648', 'M REFRESH -', 'Y 3', 'M REFRESH -'];
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);

    expect(all[1]).toStrictEqual([sigil({ total: 0 })]);
    expect(all[2]).toStrictEqual([]);
  });

  it('the opponent’s sigil the file never removes (no X) is gone at the next turn, not the next opponent’s (review P4l m2)', () => {
    // Combat 1: sigil 12 goes dark with 3/4 and has no X; combat 2: a new opponent with sigil 22, light, 0/4.
    const lines = [...GAME.filter((l) => l !== 'X 12')];
    lines.splice(lines.indexOf('V 4 DAMAGE 2') + 1, 0, 'V 12 QUEST_PROGRESS 3', 'V 12 EXHAUSTED 1');
    lines.push('F 2 120', 'E 20 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', THEIRS.replace('E 12 ', 'E 22 '), 'f TIE 0 0', 'X 22', 'X 20', 'T 3 150');
    const replay = replayOf(parseHpr(file(lines)));
    const all = sigilsOf(replay.steps);
    const kinds = replay.steps.map((s) => s.frame.kind);

    expect(kinds).toStrictEqual(['Choice', 'TurnStart', 'Buy', 'CombatStart', 'Attack', 'CombatEnd', 'TurnStart', 'Refresh', 'CombatStart', 'CombatEnd', 'TurnStart']);
    expect(all[5]?.find((s) => s.side === 'O')).toMatchObject({ id: 12, progress: 3, exhausted: true });
    expect(all[6]).toStrictEqual([sigil({})]);
    expect(all[8]).toStrictEqual([sigil({}), sigil({ id: 22, side: 'O' })]);
    expect(all[10]).toStrictEqual([sigil({})]);
  });

  it('files without sigil lines (every fixture of Hearthpulse, an older app) give no sigil', () => {
    for (const name of games) {
      const replay = replayOf(parseHpr(fixture(`${name}.web.hpr`)));
      expect(sigilsOf(replay.steps).every((list) => list.length === 0)).toBe(true);
    }
    expect(sigilsOf([])).toStrictEqual([]);
  });
});
