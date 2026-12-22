// The minions' hops under a heavy blow (`spells."minion.shake"` of 37.2.2).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { hopPose, minionHop } from '../src/render/hops.ts';
import type { Shaking } from '../src/render/shake.ts';
import type { Clip } from '../src/screens/clips.ts';

/** A clip up to `height` at its half and `turn` radians over x there; 2 s long. */
const clip = (name: string, height: number, turn = 0): Clip => {
  const key = (t: number, v: number[]) => ({ t, v, in: v.map(() => 0), out: v.map(() => 0), wm: 0 });
  return {
    source: '', name, length: 2, rate: 30, loop: false, events: [],
    curves: [
      { path: 'Card_Play_Ally', prop: 'position', keys: [key(0, [0, 0, 0]), key(1, [0, height, 0]), key(2, [0, 0, 0])] },
      { path: 'Card_Play_Ally', prop: 'rotation', keys: [key(0, [0, 0, 0, 1]), key(1, [Math.sin(turn / 2), 0, 0, Math.cos(turn / 2)]), key(2, [0, 0, 0, 1])] },
    ],
  } as unknown as Clip;
};
const CLIPS = new Map(['small', 'medium', 'large'].flatMap((size, i) => [0, 90, 180, 270].map((way) => [`${size}${way}`, clip(`${size}${way}`, [0.2, 0.4, 0.8][i] as number, 0.6)] as const)));
const blow = (effect: string, t: number, more: object = {}): Shaking => ({ event: { effect, seed: 7, place: { at: [0, 0, 0] }, ...more }, t });
const hop = (row: Shaking, key = 'm', x = 1, z = 1, clips: ReadonlyMap<string, Clip> = CLIPS): { up: number; turn: number; moved: boolean } => {
  const out = hopPose();
  const moved = minionHop([row], 1, clips, key, x, z, out);
  return { up: out.p.y, turn: out.q.angleTo(new THREE.Quaternion()), moved };
};

describe('the minions hop under a heavy blow', () => {
  it('higher under a mega one than under a large one, not at all under the others', () => {
    for (const who of ['impact', 'hero.impact']) {
      expect(hop(blow(`${who}.large`, 1.016667)).up).toBeCloseTo(0.4);
      expect(hop(blow(`${who}.mega`, 1.016667)).up).toBeCloseTo(0.8);
      expect(hop(blow(`${who}.mega`, 1.016667)).turn).toBeCloseTo(0.6);
      expect(hop(blow(who, 1.016667)).moved).toBe(false);
      expect(hop(blow(`${who}.small`, 1.016667)).moved).toBe(false);
    }
  });

  it('from 0.017 s on, and is back on the table at 0.991 of the clip', () => {
    expect(hop(blow('impact.mega', 0.016)).moved).toBe(false);
    expect(hop(blow('impact.mega', 0.2)).up).toBeGreaterThan(0);
    const late = hop(blow('impact.mega', 1.5));
    const full = 0.8 * 0.5;
    expect(late.up).toBeLessThan(full * 0.6);
    expect(late.up).toBeGreaterThan(0);
    expect(hop(blow('impact.mega', 0.016667 + 2 * 0.9912)).moved).toBe(false);
  });

  it('a knock-out rocks those within 5 of the hero alone, a little', () => {
    expect(hop(blow('hero.death', 1.5), 'm', 0, 4.9).up).toBeCloseTo(0.2);
    expect(hop(blow('hero.death', 1.5), 'm', 0, 5.1).moved).toBe(false);
    expect(hop(blow('hero.death', 0.49), 'm', 0, 1).moved).toBe(false);
  });

  it('leaves the attacker alone: it is in the air already', () => {
    expect(hop(blow('impact.mega', 1, { attacker: 'm' }), 'm').moved).toBe(false);
    expect(hop(blow('impact.mega', 1, { attacker: 'm' }), 'n').moved).toBe(true);
  });

  it('goes each its own way, the same at the same moment; nothing without the clips', () => {
    const ways = new Map<string, Clip>(CLIPS);
    [0, 90, 180, 270].forEach((way, i) => ways.set(`large${way}`, clip(`large${way}`, 1 + i)));
    const ups = ['a', 'b', 'c', 'd', 'e'].map((key) => hop(blow('impact.mega', 1.016667), key, 1, 1, ways).up);
    expect(new Set(ups.map((v) => v.toFixed(3))).size).toBeGreaterThan(3);
    expect(['a', 'b', 'c', 'd', 'e'].map((key) => hop(blow('impact.mega', 1.016667), key, 1, 1, ways).up)).toEqual(ups);
    expect(hop(blow('impact.mega', 1), 'm', 1, 1, new Map()).moved).toBe(false);
  });
});
