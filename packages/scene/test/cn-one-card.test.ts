// A card shown is one card: its id, its numbers and its look (frame, cost, text) change together, whatever step it is
// shown again in and whatever it becomes (the large card of two plays in a row took the first one's numbers).
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { CN_MS } from '../src/constructed/times.ts';
import { readLook } from '../src/constructed/standard.ts';
import { STEP_PROPS, type Obj } from '../src/model.ts';
import { CAST, PART } from '../src/timings.ts';
import { CARDS, game } from './cn-game.ts';

const BOOK = {
  ...CARDS,
  MINION_1: { type: 'MINION', cost: 4 }, MINION_2: { type: 'MINION', rarity: 'EPIC', cost: 9 }, HERO_CARD: { type: 'HERO', cardClass: 'MAGE', cost: 8 },
};
const face = (o: Obj): unknown => [o.look, ...STEP_PROPS.filter((p) => p !== 'kind' && p !== 'splatValue').map((p) => o[p])];

/** The object at every hundredth of the step. */
const through = (tl: Timeline, key: string): Obj[] =>
  Array.from({ length: 101 }, (_, i) => sceneAt(tl, (tl.duration * i) / 100).objects[key]).flatMap((o) => (o ? [{ ...o }] : []));

describe('the card shown large', () => {
  const theirs = ['S MAIN_READY', 'E 30 O HAND 1 - - ORIGIN=start', 'E 31 O HAND 2 - - ORIGIN=start', 'T 2 O 10', 'S MAIN_READY', 'B', 'X 30',
    'E 40 O PLAY 1 MINION_1 MINION ATK=2 HEALTH=5 COST=2', 'P 40 -', 'B', 'X 31', 'E 41 O PLAY 2 MINION_2 MINION ATK=7 HEALTH=8 COST=9 PREMIUM=1 TAUNT=1', 'P 41 -'];

  it("has the second card's own numbers from the start when the opponent plays two in a row", () => {
    const { tl } = game(theirs, BOOK).at('Play', 1);
    expect(tl.prev.objects['cn:played']).toMatchObject({ cardId: 'MINION_1', attack: 2, health: 5 });
    const card = tl.next.objects['cn:played'] as Obj;
    expect(card).toMatchObject({ cardId: 'MINION_2', attack: 7, health: 8 });
    const shown = through(tl, 'cn:played');
    expect(shown.some((o) => o.alpha === 1)).toBe(true);
    for (const o of shown) expect(face(o)).toEqual(face(card));
  });

  it('loses no divine shield when the next card has none', () => {
    const { tl, fx } = game(['S MAIN_READY', 'E 30 O HAND 1 - - ORIGIN=start', 'E 31 O HAND 2 - - ORIGIN=start', 'T 2 O 10', 'S MAIN_READY', 'B', 'X 30',
      'E 40 O PLAY 1 MINION_1 MINION ATK=2 HEALTH=5 COST=2 DIVINE_SHIELD=1', 'P 40 -', 'B', 'X 31', 'E 41 O PLAY 2 MINION_2 MINION ATK=7 HEALTH=8 COST=9', 'P 41 -'], BOOK).at('Play', 1);
    expect([tl.prev.objects['cn:played']?.shield, tl.next.objects['cn:played']?.shield]).toEqual([1, 0]);
    expect(fx.filter((e) => e.key === 'cn:played')).toEqual([]);
  });

  it('is the second spell of ours alone', () => {
    const { tl } = game(['S MAIN_READY', 'E 10 L HAND 1 SPELL_1 SPELL COST=1', 'E 11 L HAND 2 SECRET_1 SPELL COST=3', 'B', 'E 10 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 10 -',
      'B', 'E 11 L GRAVEYARD 0 SECRET_1 SPELL COST=3', 'P 11 -'], BOOK).at('Play', 1);
    for (const o of through(tl, 'cn:played')) expect(face(o)).toEqual(face(tl.next.objects['cn:played'] as Obj));
  });
});

describe('our spell', () => {
  const held = ['S MAIN_READY', 'E 10 L HAND 1 SPELL_1 SPELL COST=1'], play = ['B', 'E 10 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 10 -'];
  const choice = ['C GENERAL SECRET_1 SECRET_1,MINION_1', 'c SECRET_1'];
  it.each([['from the hand', [], CN_MS.shownIn], ['after a choice, its cards gone by then', choice, Math.max(CN_MS.shownIn, PART.choiceLeave)]] as const)(
    'comes to where it shows large and is that card from there on, never two and none half seen: %s', (_name, before, shows) => {
      const { tl } = game([...held, ...before, ...play], BOOK).at('Play');
      const at = (t: number): (Obj | undefined)[] => ['c10', 'cn:played'].map((k) => sceneAt(tl, t).objects[k]);
      for (let t = 0; t < shows + 100; t += 10) expect(at(t).map((o) => o?.alpha ?? 0), String(t)).toEqual(t < shows ? [1, 0] : [0, 1]);
      const [ours] = at(shows - 0.001), [, large] = at(shows);
      for (const p of ['x', 'y', 'z', 'lift', 'rot', 'scale'] as const) expect(ours?.[p], p).toBeCloseTo(large?.[p] as number, 2);
      for (const o of Object.values(sceneAt(tl, shows).objects)) if (o.kind === 'choice' && o.key !== 'cn:played') expect(o.alpha).toBe(0);
    });

  it('goes up in its glow from where it was shown and is hidden whole as the rays burst (rows 42, 90)', () => {
    const { tl, fx, i } = game([...held, ...play], BOOK).at('Play');
    const out = CN_MS.shownIn * 2 + CN_MS.shownHold;
    const at = (t: number): Obj => sceneAt(tl, t).objects['cn:played'] as Obj;
    const rest = tl.next.objects['cn:played'] as Obj;
    expect(at(out)).toMatchObject({ alpha: 1, lift: rest.lift });
    expect(at(out + CAST.rise).lift).toBeCloseTo(rest.lift + CAST.lift, 6);
    expect([at(out + CAST.out - 1).alpha, at(out + CAST.out).alpha]).toEqual([1, 0]);
    expect(fx.filter((e) => e.effect === 'std.hand.out.spell').map((e) => [e.key, e.start])).toEqual([['cn:played', out]]);
    expect(sceneAt(tl, tl.duration), String(i)).toEqual(tl.next);
  });

  it('is the only one with that glow: a secret of ours lands, a spell of the opponent fades', () => {
    const secret = game(['S MAIN_READY', 'E 10 L HAND 1 SECRET_1 SPELL COST=3', 'B', 'E 10 L SECRET 1 SECRET_1 SPELL COST=3', 'P 10 -'], BOOK).at('Play');
    const theirs = game(['S MAIN_READY', 'E 30 O HAND 1 - - ORIGIN=start', 'T 2 O 10', 'S MAIN_READY', 'B', 'X 30', 'E 40 O GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 40 -'], BOOK).at('Play');
    for (const { tl, fx } of [secret, theirs]) {
      expect(fx.filter((e) => e.effect === 'std.hand.out.spell')).toEqual([]);
      expect(tl.tracks.filter((t) => t.lane === 'cast')).toEqual([]);
    }
  });
});

describe('a card of our hand', () => {
  const on = (card: string, played: string): string[] => ['S MAIN_READY', `E 10 L HAND 1 ${card}`, 'B', `E 10 L ${played}`, 'P 10 -'];
  it.each([
    ['a minion', 'MINION_1 MINION ATK=2 HEALTH=5 COST=2', 'PLAY 1 MINION_1 MINION ATK=2 HEALTH=5 COST=2'],
    ['a secret', 'SECRET_1 SPELL COST=3', 'SECRET 1 SECRET_1 SPELL COST=3'],
    ['a hero', 'HERO_CARD HERO COST=8 ARMOR=5', 'PLAY 0 HERO_CARD HERO HEALTH=30 ARMOR=5 COST=8'],
    ['a weapon', 'WEAPON_1 WEAPON ATK=3 DURABILITY=2', 'PLAY 0 WEAPON_1 WEAPON ATK=3 DURABILITY=2'],
  ])('looks as it did in the hand until it is on the table: %s', (_name, card, played) => {
    const { tl } = game(on(card, played), BOOK).at('Play');
    const before = tl.prev.objects.c10 as Obj;
    const seen = through(tl, 'c10');
    expect(seen.some((o) => o.kind === 'hand')).toBe(true);
    for (const o of seen) expect(o.look, o.kind).toBe(o.kind === 'hand' ? before.look : tl.next.objects.c10?.look);
  });

  it('becomes another card whole', () => {
    const { tl } = game(['S MAIN_READY', 'E 10 L HAND 1 MINION_1 MINION ATK=2 HEALTH=5 COST=2', 'E 13 L HAND 2 SPELL_1 SPELL COST=1', 'B', 'E 13 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 13 -',
      'E 10 L HAND 1 MINION_2 MINION ATK=7 HEALTH=8 COST=9'], BOOK).at('Play');
    const seen = through(tl, 'c10');
    expect(new Set(seen.map((o) => o.cardId))).toEqual(new Set(['MINION_1', 'MINION_2']));
    for (const o of seen) expect([o.cardId, o.attack, readLook(o.look).cost]).toEqual(o.cardId === 'MINION_1' ? ['MINION_1', 2, 2] : ['MINION_2', 7, 9]);
  });
});

describe('the Fatigue card', () => {
  it('has its own number at once when it comes in two steps in a row', () => {
    const { tl } = game(['S MAIN_READY', 'D L 0', 'B', 'U 2 -', 'V L FATIGUE 1', 'V 1 DAMAGE 1', 'B', 'E 13 L GRAVEYARD 0 SPELL_1 SPELL COST=1', 'P 13 -', 'V L FATIGUE 2', 'V 1 DAMAGE 3'], BOOK).at('Play');
    expect([tl.prev.objects['cn:fatigue']?.tier, tl.next.objects['cn:fatigue']?.tier]).toEqual([1, 2]);
    expect(new Set(through(tl, 'cn:fatigue').map((o) => o.tier))).toEqual(new Set([2]));
  });
});

describe('a choice after a choice', () => {
  it('has the cards of its own', () => {
    const { tl } = game(['S MAIN_READY', 'C GENERAL SPELL_1 SPELL_1,SECRET_1,MINION_1', 'c SPELL_1', 'C GENERAL SPELL_1 MINION_2,SPELL_1,SECRET_1', 'c MINION_2'], BOOK).at('Choice', 1);
    for (const [key, z] of Object.entries(tl.next.objects)) if (z.kind === 'choice') for (const o of through(tl, key)) expect(face(o)).toEqual(face(z));
  });
});
