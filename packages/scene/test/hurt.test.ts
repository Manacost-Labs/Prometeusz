// The hero hit at a combat's end loses its health at the blow. The file writes `V DAMAGE` and `V ARMOR` after the result
// (`f`), so the step's own frame still has the old numbers; the still scene of the step shows them as the hit leaves them.
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import type { Obj } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { synthetic } from './fixtures.ts';

function end(result: string, after: string[], ours = 'HEALTH=30', theirs = 'HEALTH=30'): { steps: StepScenes; i: number; at: (key: string, t: number) => (number | undefined)[] } {
  const replay = synthetic([
    `E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO ${ours}`, 'T 1 10', 'F 1 20', `E 6 O PLAY 0 BG20_HERO_102 HERO ${theirs}`,
    'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', `f ${result}`, ...after, 'X 7', 'X 6', 'T 2 60',
  ]);
  const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
  const steps = new StepScenes(replay, undefined, true);
  return { steps, i, at: (key, t) => { const o = sceneAt(steps.timeline(i), t).objects[key] as Obj; return [o.armor, o.health]; } };
}

describe('the health of the hero hit at a combat\'s end', () => {
  it('falls at the blow, theirs when we win and ours when we lose, and is no other when sought to', () => {
    const won = end('WIN 0 5', ['V 6 DAMAGE 5']), lost = end('LOSS 5 0', ['V 1 DAMAGE 9'], 'HEALTH=30 DAMAGE=4');
    for (const [game, key, was, is] of [[won, 'c6', 30, 25], [lost, 'c1', 26, 21]] as const) {
      const hit = game.steps.timeline(game.i).impact as number;
      expect(game.at(key, hit - 1)[1]).toBe(was);
      expect(game.at(key, hit + 1)[1]).toBe(is);
      expect(game.steps.snapshot(game.i).objects[key]?.health).toBe(is);
    }
    expect(lost.steps.snapshot(lost.i + 1).objects.c1?.health).toBe(21);
  });

  it('takes the armor first, and the rest of the health', () => {
    const { steps, i, at } = end('LOSS 5 0', ['V 1 ARMOR 0', 'V 1 DAMAGE 3'], 'HEALTH=30 ARMOR=2');
    const hit = steps.timeline(i).impact as number;
    expect(at('c1', hit - 1)).toEqual([2, 30]);
    expect(at('c1', hit + 1)).toEqual([0, 27]);
  });

  it('stays where the file has no such lines, has a larger loss than the combat\'s, or has no loser', () => {
    for (const [result, after] of [['WIN 0 5', []], ['WIN 0 5', ['V 6 DAMAGE 9']], ['WIN 0 5', ['V 1 DAMAGE 5']], ['TIE 0 0', ['V 6 DAMAGE 5']]] as const) {
      const { steps, i } = end(result, [...after]);
      expect([steps.snapshot(i).objects.c1?.health, steps.snapshot(i).objects.c6?.health]).toEqual([30, 30]);
      expect(steps.contexts[i]?.held).toBeUndefined();
    }
  });

  it('a hero it kills is knocked out as before', () => {
    const { steps, i } = end('WIN 0 5', ['V 6 DAMAGE 30', 'Y 6'], 'HEALTH=30', 'HEALTH=30 DAMAGE=25');
    expect(steps.contexts[i]?.knockedOut).toBe(6);
    expect(steps.contexts[i]?.held).toBeUndefined();
  });
});
