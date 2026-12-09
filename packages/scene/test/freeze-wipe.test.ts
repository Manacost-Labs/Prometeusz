// The frost nova's wipe plays out before the table turns (P4m; QA P4l "3-wipe-tail": the recording holds the band over
// Bob's row to +933, ours was cut by the turn at +549).
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { StepScenes } from '../src/scene.ts';
import { KIND_MS, PAUSE, VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

const TAVERN = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'E 3 B PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 4 B PLAY 2 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1'];
const COMBAT = ['F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'f TIE 0 0', 'X 6', 'T 2 60'];
const freezeOf = (steps: StepScenes): number => steps.replay.steps.findIndex((s) => s.frame.kind === 'Freeze');

describe("a freeze's wipe before the table turns (P4m)", () => {
  it('the last step of the tavern holds to the wipe\'s end (1 s), its end still its snapshot', () => {
    const steps = new StepScenes(synthetic([...TAVERN, 'M FREEZE - -', 'V 3 FROZEN 1', 'V 4 FROZEN 1', ...COMBAT]));
    const i = freezeOf(steps);
    expect(steps.replay.steps[i + 1]?.frame.kind).toBe('CombatStart');
    const tl = steps.timeline(i);
    expect(tl.duration).toBe(VIDEO.freezeWipe);
    expect(sceneAt(tl, tl.duration)).toEqual(steps.snapshot(i));
  });

  it('a freeze followed by more of the tavern, and an unfreeze, keep their own length (the tail plays on there)', () => {
    const more = new StepScenes(synthetic([...TAVERN, 'M FREEZE - -', 'V 3 FROZEN 1', 'M REFRESH -', ...COMBAT]));
    expect(more.timeline(freezeOf(more)).duration).toBe(KIND_MS.Freeze + PAUSE);
    const thaw = new StepScenes(synthetic([
      ...TAVERN.slice(0, 2), 'E 3 B PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 FROZEN=1 TECH_LEVEL=1', 'M FREEZE - -', 'V 3 FROZEN 0', ...COMBAT,
    ]));
    expect(thaw.timeline(freezeOf(thaw)).duration).toBe(KIND_MS.Freeze + PAUSE);
  });
});
