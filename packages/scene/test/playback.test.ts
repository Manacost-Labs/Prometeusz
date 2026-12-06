import { describe, expect, it } from 'vitest';
import type { SceneState } from '../src/model.ts';
import { Playback } from '../src/playback.ts';
import { StepScenes } from '../src/scene.ts';
import { synthetic } from './fixtures.ts';

// What a step starts from (review M2, QA Q1): the table on screen. Played right on from the step before, it takes over
// that step's splats and breaking shields; from a still table (a step key, after a pause, after a jump) it does not.

const replay = synthetic([
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
  'T 1 10',
  'F 1 30',
  'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
  'E 4 L PLAY 1 BG36_345 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'E 5 L PLAY 2 BG26_146 MINION ATK=3 HEALTH=5 TECH_LEVEL=1',
  'E 7 O PLAY 1 BGS_119 MINION ATK=1 HEALTH=2 DIVINE_SHIELD=1 TECH_LEVEL=1',
  'E 8 O PLAY 2 BGS_061 MINION ATK=2 HEALTH=3 TECH_LEVEL=1',
  'M ATTACK 4 7',
  'V 7 DIVINE_SHIELD 0',
  'V 4 DAMAGE 1',
  'M ATTACK 5 8',
  'V 8 DAMAGE 3',
  'V 5 DAMAGE 2',
]);
const steps = new StepScenes(replay);
const attacks = replay.steps.map((s, i) => [s.frame.kind, i] as const).filter(([k]) => k === 'Attack').map(([, i]) => i);
const first = attacks[0] as number;
const second = attacks[1] as number;

function clock(): { now: () => number; at: number } {
  const c = { at: 0, now: () => c.at };
  return c;
}

/** The splat and shield of every card: what a carry would change. */
function effects(s: SceneState): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const [key, o] of Object.entries(s.objects)) out[key] = [o.splat, o.splatValue, o.shield];
  return out;
}

describe('a step starts from the table on screen (review M2, QA Q1)', () => {
  it('shown from its snapshot (a step key, a jump): the first frame equals the snapshot before it', () => {
    const c = clock();
    const p = new Playback(steps, false, c.now);
    void p.show(first, false, 1);
    void p.show(second, true, 1);
    p.tick(c.at);
    expect(effects(p.state)).toEqual(effects(steps.snapshot(first)));
  });

  it('played right on from the step before: it takes over the splats and the breaking shield', () => {
    const c = clock();
    const p = new Playback(steps, false, c.now);
    void p.show(first, true, 1);
    c.at = steps.duration(first);
    p.tick(c.at);
    // The snapshot waits a frame for the next step (QA Q3).
    expect(p.holdFrame()).toBe(true);
    void p.show(second, true, 1);
    p.tick(c.at);
    expect(p.state.objects.c7?.shield).toBe(1);
    expect(p.state.objects.c7?.splat).toBe(1);
    expect(steps.snapshot(first).objects.c7?.shield).toBe(0);
  });

  it('after a pause at the end of the step before: the frame after the held one shows the snapshot, the next step starts from it', () => {
    const c = clock();
    const p = new Playback(steps, false, c.now);
    void p.show(first, true, 1);
    c.at = steps.duration(first);
    p.tick(c.at);
    expect(p.holdFrame()).toBe(true);
    c.at += 16;
    p.tick(c.at);
    expect(p.holdFrame()).toBe(false);
    expect(effects(p.state)).toEqual(effects(steps.snapshot(first)));
    c.at += 2000;
    void p.show(second, true, 1);
    p.tick(c.at);
    expect(effects(p.state)).toEqual(effects(steps.snapshot(first)));
  });

  it('a step cut short by another command is not played on', () => {
    const c = clock();
    const p = new Playback(steps, false, c.now);
    void p.show(first, true, 1);
    c.at = 100;
    p.tick(c.at);
    void p.show(second, true, 1);
    expect(p.holdFrame()).toBe(false);
    p.tick(c.at);
    expect(effects(p.state)).toEqual(effects(steps.snapshot(first)));
  });
});
