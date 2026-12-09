// The hero choice's reroll tokens (`H` lines) and the lobby's Deity (`summary.deityDbfId` / `deityCardId`), Hearthpulse
// P1b (docs/match-replay.md "Hero choice: the Deity and the reroll tokens").
import { describe, expect, it } from 'vitest';
import { parseHpr } from '../src/index.ts';
import type { BgHeroSlot, BgReplay } from '../src/index.ts';
import { fixture, games, replayOf } from './fixtures.ts';

/** The example file of docs/match-replay.md (2026-12-08 game 1): slot 2 rerolled, slot 3 picked. */
const OFFERED = [
  'H 1 BG36_HERO_105 1 0 1',
  'H 2 TB_BaconShop_HERO_39_SKIN_F 1 0 0',
  'H 3 BG20_HERO_201_SKIN_B 1 0 0',
  'H 4 BG31_HERO_802 1 0 1',
  'H 1 BG36_HERO_105 1 1 1',
  'H 2 TB_BaconShop_HERO_55_SKIN_E 0 1 0',
  'H 3 BG20_HERO_201_SKIN_B 1 1 0',
  'H 4 BG31_HERO_802 1 1 1',
];
const CHOICE = [
  'C HERO - BG36_HERO_105,TB_BaconShop_HERO_55_SKIN_E,BG20_HERO_201_SKIN_B,BG31_HERO_802',
  'c BG20_HERO_201_SKIN_B',
  'E 1 L PLAY 0 BG20_HERO_201_SKIN_B HERO HEALTH=30',
  'T 1 0',
  'V L RESOURCES 3',
];

function file(events: readonly string[], summary: Record<string, unknown> = { mode: 'Battlegrounds' }): string {
  return ['HPR4', JSON.stringify({ kind: 'battlegrounds', summary, events: events.length }), ...events, ''].join('\n');
}

const slots = (replay: BgReplay, step = 0): BgHeroSlot[] =>
  (replay.steps[step]?.changes ?? []).filter((c): c is BgHeroSlot => c.kind === 'heroSlot');

describe('H lines: the slots of our hero choice', () => {
  it('at most 16 x 18 of a step (review P4k m1): the rest skipped as damaged, the next step counts anew', () => {
    const stream = Array.from({ length: 1000 }, (_, k) => `H 1 ${k % 2 === 0 ? 'BG36_HERO_105' : 'BG31_HERO_802'} 1 0 0`);
    const replay = replayOf(parseHpr(file([...stream, ...CHOICE, ...stream.slice(0, 10), 'M REFRESH -'])));
    expect(slots(replay)).toHaveLength(16 * 18);
    expect(slots(replay, 1)).toHaveLength(10);
    expect(replay.truncated).toBe(false);
  });

  it('are changes of the hero choice’s step, in file order', () => {
    const replay = replayOf(parseHpr(file([...OFFERED, ...CHOICE])));

    expect(replay.steps[0]?.frame.choice?.kind).toBe('HERO');
    expect(slots(replay)).toStrictEqual([
      { kind: 'heroSlot', slot: 1, cardId: 'BG36_HERO_105', left: 1, price: 0, locked: true },
      { kind: 'heroSlot', slot: 2, cardId: 'TB_BaconShop_HERO_39_SKIN_F', left: 1, price: 0, locked: false },
      { kind: 'heroSlot', slot: 3, cardId: 'BG20_HERO_201_SKIN_B', left: 1, price: 0, locked: false },
      { kind: 'heroSlot', slot: 4, cardId: 'BG31_HERO_802', left: 1, price: 0, locked: true },
      { kind: 'heroSlot', slot: 1, cardId: 'BG36_HERO_105', left: 1, price: 1, locked: true },
      { kind: 'heroSlot', slot: 2, cardId: 'TB_BaconShop_HERO_55_SKIN_E', left: 0, price: 1, locked: false },
      { kind: 'heroSlot', slot: 3, cardId: 'BG20_HERO_201_SKIN_B', left: 1, price: 1, locked: false },
      { kind: 'heroSlot', slot: 4, cardId: 'BG31_HERO_802', left: 1, price: 1, locked: true },
    ]);
    expect(slots(replay, 1)).toEqual([]);
  });

  it('are no step and change no frame: the frames stay those of the file without them (the C# folder skips H)', () => {
    const withH = replayOf(parseHpr(file([...OFFERED, ...CHOICE])));
    const without = replayOf(parseHpr(file(CHOICE)));

    expect(withH.steps.map((s) => s.frame)).toStrictEqual(without.steps.map((s) => s.frame));
    expect(withH.steps[0]?.changes.filter((c) => c.kind !== 'heroSlot')).toStrictEqual(without.steps[0]?.changes);
    expect(slots(without)).toEqual([]);
  });

  it.each(games)('a file without them (%s) has no slot change', (game) => {
    const replay = replayOf(parseHpr(fixture(`${game}.web.hpr`)));

    expect(replay.steps.flatMap((s) => s.changes).some((c) => c.kind === 'heroSlot')).toBe(false);
  });

  it.each([
    'H', 'H 1', 'H 1 BG36_HERO_105', 'H 1 BG36_HERO_105 1 0', 'H x BG36_HERO_105 1 0 0', 'H 0 BG36_HERO_105 1 0 0',
    'H 17 BG36_HERO_105 1 0 0', 'H -1 BG36_HERO_105 1 0 0', 'H 1 BG36-HERO 1 0 0', `H 1 ${'A'.repeat(65)} 1 0 0`,
    'H 1 BG36_HERO_105 -1 0 0', 'H 1 BG36_HERO_105 100 0 0', 'H 1 BG36_HERO_105 1 x 0', 'H 1 BG36_HERO_105 1 100 0',
    'H 1 BG36_HERO_105 1 0 2', 'H 1 BG36_HERO_105 1 0 yes', 'H 2147483648 BG36_HERO_105 1 0 0',
  ])('"%s" is a damaged line: skipped, the rest reads', (line) => {
    const replay = replayOf(parseHpr(file([OFFERED[0] ?? '', line, ...CHOICE])));

    expect(slots(replay)).toHaveLength(1);
    expect(replay.steps.map((s) => s.frame)).toStrictEqual(replayOf(parseHpr(file(CHOICE))).steps.map((s) => s.frame));
  });

  it('16 slots read, numbers up to 99', () => {
    const replay = replayOf(parseHpr(file(['H 16 BG36_HERO_105 99 99 0', ...CHOICE])));

    expect(slots(replay)).toStrictEqual([{ kind: 'heroSlot', slot: 16, cardId: 'BG36_HERO_105', left: 99, price: 99, locked: false }]);
  });
});

describe('the lobby’s Deity in the summary', () => {
  it('reads as written', () => {
    const summary = replayOf(parseHpr(file(CHOICE, { mode: 'Battlegrounds', deityDbfId: 130610, deityCardId: 'BGFYM_000' }))).header.summary;

    expect(summary).toMatchObject({ deityDbfId: 130610, deityCardId: 'BGFYM_000' });
  });

  it('a dbf id alone (the app’s card data did not know it: 132510)', () => {
    const summary = replayOf(parseHpr(file(CHOICE, { mode: 'Battlegrounds', deityDbfId: 132510 }))).header.summary;

    expect(summary?.deityDbfId).toBe(132510);
    expect(summary && 'deityCardId' in summary).toBe(false);
  });

  it('absent: as before, no field', () => {
    const summary = replayOf(parseHpr(file(CHOICE))).header.summary;

    expect(summary && ('deityDbfId' in summary || 'deityCardId' in summary)).toBe(false);
    expect(replayOf(parseHpr(fixture('battlegrounds-5th.web.hpr'))).header.summary?.deityDbfId).toBeUndefined();
  });

  it.each([
    [{ deityDbfId: '130610' }], [{ deityDbfId: 0 }], [{ deityDbfId: -5 }], [{ deityDbfId: 1.5 }], [{ deityDbfId: 2 ** 31 }],
    [{ deityDbfId: null }], [{ deityDbfId: [130610] }], [{ deityCardId: 7 }], [{ deityCardId: 'BG FYM' }], [{ deityCardId: '' }],
    [{ deityCardId: null }], [{ deityCardId: { id: 'BGFYM_000' } }], [{ deitySigils: 1 }], [{ deitySigils: 'true' }], [{ deitySigils: null }],
  ])('a field of another form (%j) is left out; the file reads and keeps the rest of the summary', (garbage) => {
    const result = parseHpr(file(CHOICE, { mode: 'Battlegrounds', placement: 3, ...garbage }));
    const summary = replayOf(result).header.summary;

    expect(summary).toMatchObject({ mode: 'Battlegrounds', placement: 3 });
    for (const key of Object.keys(garbage)) expect(summary && key in summary).toBe(false);
  });

  it('a good field stays when the other is garbage', () => {
    const summary = replayOf(parseHpr(file(CHOICE, { deityDbfId: 130610, deityCardId: 'no such id!' }))).header.summary;

    expect(summary?.deityDbfId).toBe(130610);
    expect(summary && 'deityCardId' in summary).toBe(false);
  });

  it('deitySigils (the app writes the sigil, 2026-12-09): true or false as written, absent in an older file', () => {
    const of = (extra: object) => replayOf(parseHpr(file(CHOICE, { mode: 'Battlegrounds', deityDbfId: 130610, ...extra }))).header.summary;

    expect(of({ deitySigils: true })?.deitySigils).toBe(true);
    expect(of({ deitySigils: false })?.deitySigils).toBe(false);
    expect(of({})?.deitySigils).toBeUndefined();
    // Garbage beside it leaves it be.
    expect(of({ deitySigils: true, deityCardId: 7 })).toMatchObject({ deityDbfId: 130610, deitySigils: true });
  });
});
