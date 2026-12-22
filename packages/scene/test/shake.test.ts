// The shakes, the coins' and the light's changes past a step's tracks: numbers of the pack (fsm.json, clips.json of
// 37.2.2) -> numbers of the scene.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Timeline, Track } from '../src/choreo.ts';
import type { FxAt } from '../src/fx/index.ts';
import type { GlobalProp } from '../src/model.ts';
import { coinsAt } from '../src/render/coins.ts';
import { turnedAmbient } from '../src/render/lighting.ts';
import { changesOf } from '../src/render/moment.ts';
import { cameraShake, minionShake, SHAKES } from '../src/render/shake.ts';

const playing = (effect: string, t: number, at: [number, number, number] = [0, 0, 0], seed = 7): FxAt =>
  ({ event: { effect, key: 'k', start: 0, seed, place: { at }, board: 'combat' }, t }) as unknown as FxAt;
const camera = (effect: string, t: number, seed = 7): THREE.Vector3 => {
  const out = new THREE.Vector3();
  cameraShake([playing(effect, t, [0, 0, 0], seed)], 1, out);
  return out;
};
/** The largest offset of an axis over many seeds: the amount the effect shakes with at `t`. */
const reach = (effect: string, t: number): number =>
  Math.max(...Array.from({ length: 400 }, (_, i) => camera(effect, t, i)).flatMap((v) => v.toArray().map(Math.abs)));

describe('the shake of a blow and of a hero knocked out', () => {
  it('takes the knock-out\'s numbers of the FSM: 0.3 for a second from 0.5 s, dying away evenly', () => {
    for (const effect of ['hero.death', 'std.hero.win']) {
      expect(SHAKES[effect]).toEqual({ at: 0.5, time: 1, camera: 0.3, minions: 0.1, radius: 5 });
      expect(camera(effect, 0.49).length()).toBe(0);
      expect(reach(effect, 0.5)).toBeGreaterThan(0.29);
      expect(reach(effect, 0.5)).toBeLessThanOrEqual(0.3);
      expect(reach(effect, 1)).toBeGreaterThan(0.145);
      expect(reach(effect, 1)).toBeLessThanOrEqual(0.15);
      expect(camera(effect, 1.5).length()).toBe(0);
    }
  });

  it('shakes a little as Bob\'s row freezes: 0.02 for a second from 0.683 s', () => {
    expect(camera('freeze', 0.68).length()).toBe(0);
    expect(reach('freeze', 0.684)).toBeGreaterThan(0.019);
    expect(reach('freeze', 0.684)).toBeLessThanOrEqual(0.02);
    expect(camera('freeze', 1.69).length()).toBe(0);
  });

  it('shakes as the rope burns to the button: 0.6 for 0.7 s at once', () => {
    expect(SHAKES['turn.timer.end']).toEqual({ at: 0, time: 0.7, camera: 0.6, minions: 0 });
    expect(reach('turn.timer.end', 0)).toBeGreaterThan(0.58);
    expect(reach('turn.timer.end', 0.35)).toBeLessThanOrEqual(0.3);
    expect(camera('turn.timer.end', 0.7).length()).toBe(0);
  });

  it('shakes the camera at every blow by the `CameraShaker` of its prefab, and the minions at the large and mega ones only', () => {
    const out = new THREE.Vector2();
    const blows = {
      'impact.small': [0.01, 0.15], 'impact': [0.03, 0.25], 'impact.large': [0.11, 0.3], 'impact.mega': [0.3, 0.45],
      'hero.impact.small': [0.01, 0.15], 'hero.impact': [0.05, 0.25], 'hero.impact.large': [0.22, 0.3], 'hero.impact.mega': [0.6, 0.45],
    } as const;
    for (const [effect, [amount, time]] of Object.entries(blows)) {
      expect(camera(effect, 0.016).length()).toBe(0);
      expect(reach(effect, 0.016667)).toBeGreaterThan(amount * 0.95);
      expect(reach(effect, 0.016667)).toBeLessThanOrEqual(amount);
      expect(reach(effect, 0.016667 + time / 2)).toBeLessThanOrEqual(amount / 2 + 1e-9);
      expect(reach(effect, 0.016667 + time / 2)).toBeGreaterThan(amount * 0.45);
      expect(camera(effect, 0.0167 + time).length()).toBe(0);
      expect(minionShake([playing(effect, 0.03)], 1, 'm', 9, 9, out)).toBe(/large|mega/.test(effect));
    }
    expect(camera('buff', 0.03).length()).toBe(0);
  });

  it('shakes the minions within 5 of the hero, each its own way and no further than 0.1', () => {
    const rows = [playing('hero.death', 0.52, [1, 0, 2])];
    const a = new THREE.Vector2();
    const b = new THREE.Vector2();
    expect(minionShake(rows, 1, 'a', 1, 6.9, a)).toBe(true);
    expect(minionShake(rows, 1, 'b', 1, 6.9, b)).toBe(true);
    expect(a.equals(b)).toBe(false);
    expect(Math.max(a.length(), b.length())).toBeLessThanOrEqual(0.1);
    expect(minionShake(rows, 1, 'a', 1, 7.1, a)).toBe(false);
    expect(a.length()).toBe(0);
  });

  it('shakes as a finisher\'s own cues say: across the table only, a new offset each interval, one cue after another', () => {
    const shakes = [
      { at: 1, time: 0.1, camera: [0.4, 0.4, 0], minions: 0, interval: 0.05 }, { at: 1.2, time: 1, camera: [0.7, 0.7, 0], minions: 0, interval: 0.05 },
    ] as const;
    const at = (t: number, seed = 7): THREE.Vector3 => {
      const row = playing('finisher.A', t, [0, 0, 0], seed);
      const out = new THREE.Vector3();
      cameraShake([{ ...row, event: { ...row.event, shakes } }], 1, out);
      return out;
    };
    expect([0.99, 1.15, 2.21].map((t) => at(t).length())).toEqual([0, 0, 0]);
    expect(at(1.01).z).toBe(0);
    const most = (t: number): number => Math.max(...Array.from({ length: 400 }, (_, i) => at(t, i)).flatMap((v) => v.toArray().map(Math.abs)));
    expect(most(1.0001)).toBeGreaterThan(0.38);
    expect(most(1.0001)).toBeLessThanOrEqual(0.4);
    expect(most(1.7)).toBeGreaterThan(0.33);
    expect(most(1.7)).toBeLessThanOrEqual(0.35);
    // Within one interval the offset only dies away.
    expect(at(1.31).x / at(1.34).x).toBeCloseTo(0.89 / 0.86);
  });

  it('is the same at the same moment, and nothing without effects playing', () => {
    expect(camera('hero.death', 0.6).toArray()).toEqual(camera('hero.death', 0.6).toArray());
    expect(camera('hero.death', 0.6).equals(camera('hero.death', 0.62))).toBe(false);
    const out = new THREE.Vector3(1, 1, 1);
    // A still step, reduced motion and the economy: rows of an earlier frame are not counted.
    expect(cameraShake([playing('hero.death', 0.6)], 0, out)).toBe(false);
    expect(out.length()).toBe(0);
  });
});

const steps = (...list: { duration: number; tracks: [GlobalProp, number, unknown, unknown][] }[]): { timeline(i: number): Timeline; duration(i: number): number } => ({
  timeline: (i) => ({ tracks: (list[i]?.tracks ?? []).map(([prop, start, from, to]) => ({ key: '', prop, start, dur: 0, from, to }) as unknown as Track) }) as unknown as Timeline,
  duration: (i) => list[i]?.duration ?? 0,
});

describe('what goes on past a step\'s tracks', () => {
  const two = steps({ duration: 500, tracks: [['gold', 350, 5, 2]] }, { duration: 400, tracks: [] });

  it('finds the changes of the steps played right on, never of a step before them', () => {
    expect(changesOf({ clock: { step: 0, t: 349, from: 0 }, steps: two }, 'gold', 500)).toEqual([]);
    expect(changesOf({ clock: { step: 1, t: 100, from: 0 }, steps: two }, 'gold', 500)).toEqual([{ from: 5, to: 2, since: 250 }]);
    expect(changesOf({ clock: { step: 1, t: 100, from: 1 }, steps: two }, 'gold', 500)).toEqual([]);
    expect(changesOf({ clock: { step: 1, t: 360, from: 0 }, steps: two }, 'gold', 500)).toEqual([]);
    expect(changesOf(null, 'gold', 500)).toEqual([]);
  });

  it('dulls the coins paid over 0.5 s, on into the next step, and leaves the others (`ManaGemUsed`)', () => {
    const levels = (step: number, t: number): number[] => coinsAt(2, 6, { clock: { step, t, from: 0 }, steps: two }).map((c) => c.level);
    expect(levels(0, 350)).toEqual([1, 1, 1, 1, 1, 0.44]);
    expect(levels(1, 100).map((v) => Math.round(v * 100) / 100)).toEqual([1, 1, 0.72, 0.72, 0.72, 0.44]);
    expect(coinsAt(2, 6, null).map((c) => c.level)).toEqual([1, 1, 0.44, 0.44, 0.44, 0.44]);
  });

  it('lights them again with the turn (`ManaGem_Restore`), its new coin dropping in after a second (`ManaGemBirth`)', () => {
    const turn = steps({ duration: 3000, tracks: [['gold', 100, 1, 4], ['maxGold', 100, 3, 4]] });
    const at = (t: number): ReturnType<typeof coinsAt> => coinsAt(4, 4, { clock: { step: 0, t, from: 0 }, steps: turn });
    expect(at(350).map((c) => c.born)).toEqual([null, null, null, 250]);
    expect(at(350)[0]?.level).toBe(1);
    expect(at(350)[1]?.level).toBeCloseTo(0.72);
    expect(at(1700)[3]).toEqual({ level: 1, born: null });
  });

  it('keeps the light of the table before the turn for 0.5 s and goes over in 0.25 s (`BaconBoardSkinBehaviour`)', () => {
    const turned = steps({ duration: 2000, tracks: [['board', 200, 'tavern', 'combat']] });
    const skin = new THREE.Vector3(0.4, 0.4, 0.4);
    const now = new THREE.Vector3(0.8, 0.6, 0.6);
    const at = (t: number): number | undefined => turnedAmbient(now, { clock: { step: 0, t, from: 0 }, steps: turned }, (b) => (b === 'tavern' ? skin : null))?.x;
    expect(at(100)).toBe(0.8);
    expect(at(690)).toBeCloseTo(0.4);
    expect(at(825)).toBeCloseTo(0.6);
    expect(at(950)).toBeCloseTo(0.8);
    expect(turnedAmbient(now, null, () => skin)).toBe(now);
  });
});
