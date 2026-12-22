// Everything has a place of its own while a step plays (found in a long game played through, docs/fidelity.md): a card
// beside the ones it kills, a secret among ours, cards drawn together, a choice after another large card.
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CN_MS } from '../src/constructed/choreo.ts';
import type { Obj } from '../src/model.ts';
import { PART } from '../src/timings.ts';
import { game } from './cn-game.ts';

const MINION = 'MINION_1 MINION ATK=2 HEALTH=5 COST=2';
/** The step's frames, each a copy. */
const frames = (tl: Timeline): Record<string, Obj>[] =>
  Array.from({ length: Math.ceil(tl.duration / 20) }, (_, i) => structuredClone(sceneAt(tl, i * 20).objects));
/** The nearest two cards of the row ever are, seen and down on the table. */
const nearest = (tl: Timeline, side: string): number => Math.min(...frames(tl).map((s) => {
  const row = Object.values(s).filter((o) => o.kind === 'minion' && o.side === side && o.alpha > 0.5 && o.lift < 0.2).map((o) => o.x).sort((a, b) => a - b);
  return Math.min(...row.slice(1).map((x, i) => x - (row[i] ?? 0)));
}));

describe('a card that kills one of its own row', () => {
  const ours = ['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 11 L PLAY 2 ${MINION}`, `E 12 L HAND 1 ${MINION}`, 'B', `E 12 L PLAY 2 ${MINION}`, 'P 12 11', 'E 11 L GRAVEYARD 0 MINION_1 MINION'];
  it('stands beside it until it is gone, then the row closes up', () => {
    const { tl, fx } = game(ours).at('Play');
    const slot = (tl.prev.objects.c11?.x ?? 0) - (tl.prev.objects.c10?.x ?? 0);
    expect(nearest(tl, 'L')).toBeGreaterThan(slot * 0.95);
    const gone = tl.tracks.find((t) => t.key === 'c11' && t.lane === 'death' && t.prop === 'alpha')?.start ?? NaN;
    expect(sceneAt(tl, gone - 1).objects.c12?.x).not.toBeCloseTo(tl.next.objects.c12?.x ?? NaN, 1);
    expect(fx.find((e) => e.effect === 'death')?.place.at[0]).toBeCloseTo(sceneAt(tl, gone - CN_MS.death.gone - 1).objects.c11?.x ?? NaN, 6);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it("the opponent's too", () => {
    const { tl } = game(['S MAIN_READY', `E 20 O PLAY 1 ${MINION}`, 'E 30 O HAND 1 - - ORIGIN=start', 'T 2 O 10', 'S MAIN_READY', 'B', 'X 30', `E 31 O PLAY 1 ${MINION}`, 'P 31 20', 'E 20 O GRAVEYARD 0 MINION_1 MINION']).at('Play');
    expect(nearest(tl, 'O')).toBeGreaterThan(1);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

describe('a secret of ours', () => {
  it('lands in a place the others have left', () => {
    const { tl } = game(['S MAIN_READY', 'E 10 L SECRET 1 SECRET_1 SPELL COST=3', 'E 11 L HAND 1 SECRET_1 SPELL COST=3', 'B', 'E 11 L SECRET 2 SECRET_1 SPELL COST=3', 'P 11 -']).at('Play');
    const s = sceneAt(tl, CN_MS.flight).objects;
    expect(s.c10).toMatchObject({ x: tl.next.objects.c10?.x, z: tl.next.objects.c10?.z });
    expect(s.c11).toMatchObject({ kind: 'secret', x: tl.next.objects.c11?.x });
  });
});

describe('several cards of one draw', () => {
  it('leave the deck one after another', () => {
    const { tl, fx } = game(['S MAIN_READY', 'B', 'U 2 -', 'D L 7', `E 12 L HAND 1 ${MINION}`, `E 13 L HAND 2 ${MINION}`, `E 14 L HAND 3 ${MINION}`]).at('HeroPower');
    const from = tl.impact as number;
    const starts = ['c12', 'c13', 'c14'].map((k) => tl.tracks.find((t) => t.key === k && t.prop === 'x')?.start);
    expect(starts).toEqual([from, from + CN_MS.drawNext, from + 2 * CN_MS.drawNext]);
    expect(fx.filter((e) => e.effect === 'std.hand.summon').map((e) => e.start)).toEqual(starts);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

describe('a hand that gets a card as a minion dies', () => {
  it('makes room for it as it comes, not once the dead are gone', () => {
    const { tl } = game(['S MAIN_READY', `E 10 L PLAY 1 ${MINION}`, `E 12 L HAND 1 ${MINION}`, 'E 20 O PLAY 1 MINION_1 MINION ATK=5 HEALTH=5 COST=2', 'A 10 20', 'V 10 DAMAGE 5', `E 13 L HAND 2 ${MINION}`, 'E 10 L GRAVEYARD 0 MINION_1 MINION']).at('Attack');
    const shows = tl.tracks.find((t) => t.key === 'c13' && t.prop === 'alpha' && t.to === 1)?.start ?? NaN;
    const s = sceneAt(tl, shows).objects;
    expect(Math.abs((s.c13?.x ?? 0) - (s.c12?.x ?? 0))).toBeGreaterThan(0.9 * Math.abs((tl.next.objects.c13?.x ?? 0) - (tl.next.objects.c12?.x ?? 0)));
  });
});

describe('the mulligan', () => {
  it('crosses the cards out once they lie in the row', () => {
    const { tl } = game(['T 1 O 0', 'E 10 L HAND 1 SPELL_1 SPELL COST=1', 'E 11 L HAND 2 MINION_1 MINION COST=2', 'S BEGIN_MULLIGAN', 'C MULLIGAN - SPELL_1,MINION_1', 'c MINION_1', 'V L MULLIGAN_STATE DEALING', 'E 12 L HAND 0 MINION_1 MINION COST=2', 'X 10', 'V L MULLIGAN_STATE DONE', 'S MAIN_READY']).at('Mulligan');
    const marks = Object.keys(tl.next.objects).filter((k) => k.startsWith('cn:mx:'));
    expect(marks.length).toBeGreaterThan(0);
    for (const k of marks) expect([sceneAt(tl, PART.shift).objects[k]?.alpha, sceneAt(tl, tl.duration - 1).objects[k]?.alpha]).toEqual([0, 1]);
  });
});

describe('what comes after a choice', () => {
  const choice = ['S MAIN_READY', 'C GENERAL SPELL_1 SPELL_1,SECRET_1,MINION_1', 'c SPELL_1'];
  const large = (s: Record<string, Obj>): Set<string> => new Set(Object.values(s).filter((o) => o.kind === 'choice' && o.alpha > 0).map((o) => (o.key.startsWith('choice:') ? o.key.slice(0, o.key.lastIndexOf(':')) : o.key)));

  it.each([
    ['another choice', 'Choice', 1, ['C GENERAL SPELL_1 MINION_1,SPELL_1,SECRET_1', 'c MINION_1']],
    ['a spell cast', 'Play', 0, ['B', 'E 50 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 50 -']],
  ] as const)('waits until its cards are gone: %s', (_name, kind, n, lines) => {
    const { tl } = game([...choice, ...lines]).at(kind, n);
    expect(Object.values(tl.prev.objects).some((o) => o.kind === 'choice')).toBe(true);
    for (const s of frames(tl)) expect(large(s).size).toBeLessThanOrEqual(1);
    expect(large(sceneAt(tl, PART.choiceLeave + 100).objects).size).toBe(1);
  });
});
