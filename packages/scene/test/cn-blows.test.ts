// The blows of an ordinary game: the impact by the thresholds of its own `AttackSpellController` (layout.json `attack`,
// 37.2.2), which has one table for minions and heroes.
import { describe, expect, it } from 'vitest';
import { cnImpactOf } from '../src/constructed/fx.ts';
import { game } from './cn-game.ts';

describe('the impact of a blow in an ordinary game (row 71)', () => {
  it('goes by its own thresholds: 0-2, 3-5, 6-7, 8 and more', () => {
    expect([0, 2, 3, 5, 6, 7, 8, 30].map(cnImpactOf)).toEqual([
      'hero.impact.small', 'hero.impact.small', 'hero.impact', 'hero.impact', 'hero.impact.large', 'hero.impact.large', 'hero.impact.mega', 'hero.impact.mega',
    ]);
  });

  it('is played by a minion and by a hero alike, and knows who strikes', () => {
    const fx = (attack: number, hero: boolean): (string | undefined)[] => {
      const lines = hero
        ? [`V 1 ATK ${attack}`, 'S MAIN_READY', 'A 1 40', `V 40 DAMAGE ${attack}`]
        : [`E 10 L PLAY 1 MINION_1 MINION ATK=${attack} COST=1 HEALTH=30`, 'S MAIN_READY', 'A 10 40', `V 40 DAMAGE ${attack}`];
      const { fx: list } = game(['E 40 O PLAY 1 MINION_2 MINION ATK=0 COST=1 HEALTH=90', ...lines]).at('Attack');
      const e = list.find((x) => x.effect.includes('impact'));
      return [e?.effect, e?.attacker, e?.key];
    };
    expect(fx(2, false)).toEqual(['hero.impact.small', 'c10', 'c40']);
    expect(fx(6, false)).toEqual(['hero.impact.large', 'c10', 'c40']);
    expect(fx(4, true)).toEqual(['hero.impact', 'c1', 'c40']);
    expect(fx(9, true)).toEqual(['hero.impact.mega', 'c1', 'c40']);
  });
});
