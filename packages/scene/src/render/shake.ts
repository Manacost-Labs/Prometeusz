// The shakes of the client's effects (docs/fidelity.md 1, 2, 100): the camera's (`MainCameraShakerAction` and the impact
// clips' `StartShake`, a finisher's `CameraShaker2Track`) and the minions' (`ShakeMinionsAction`, `ShakeAllMinionsRandom…`). A pure function of the effects
// playing in the frame and their own time, as their particles are: the same moment shakes the same way however it was
// reached. A still step, reduced motion and the economy have no effects playing, so nothing shakes there.
import type * as THREE from 'three';
import { hashOf, type Vec3 } from '../fx/emit.ts';

/**
 * How far and how long a blow shakes the camera: the `CameraShaker` of each impact's prefab (particles.json
 * `behaviours`: `m_Amount` the same on every axis, `m_IntensityCurve` a line from 1 down to 0), which `StartShake` of
 * `AllyAttack_WorldImpact_AnimEvents*` starts at 0.017 s.
 */
const BLOWS: Readonly<Record<string, readonly [amount: number, time: number]>> = {
  'impact.small': [0.01, 0.15], 'impact': [0.03, 0.25], 'impact.large': [0.11, 0.3], 'impact.mega': [0.3, 0.45],
  'hero.impact.small': [0.01, 0.15], 'hero.impact': [0.05, 0.25], 'hero.impact.large': [0.22, 0.3], 'hero.impact.mega': [0.6, 0.45],
};

export interface Jolt {
  /** When it starts, s of the effect; how long until it dies away, s. */
  readonly at: number;
  readonly time: number;
  /** The camera's largest offset (world units) on each axis or on all of them, and a minion's along its own direction. */
  readonly camera: number | Readonly<Vec3>;
  readonly minions: number;
  /** The minions this near the effect's place; without it all of them. */
  readonly radius?: number;
  /** How long an offset stands, s; without it a frame of 60 a second. */
  readonly interval?: number;
}

/** A blow's jolt; the minions' is for a pack without `spells."minion.shake"` alone (`hops.ts`): the size of `ShakeMinionsAction`. */
const blow = (effect: string, [camera, time]: readonly [number, number]): Jolt => ({
  at: 0.016667, time, camera, minions: effect.endsWith('.large') || effect.endsWith('.mega') ? 0.1 : 0,
});
/** `State 3` of both knock-outs (fsm.json), 0.5 s into them; the minions as the camera without their clips (`hops.ts`). */
const KNOCK_OUT: Jolt = { at: 0.5, time: 1, camera: 0.3, minions: 0.1, radius: 5 };

/** By the effect's key in particles.json. */
export const SHAKES: Readonly<Partial<Record<string, Jolt>>> = {
  ...Object.fromEntries(Object.entries(BLOWS).map(([effect, of]) => [effect, blow(effect, of)])),
  'hero.death': KNOCK_OUT, 'std.hero.win': KNOCK_OUT,
  // Bob's row freezing: `MainCameraShakerAction` of its Action 3.
  'freeze': { at: 0.683333, time: 1, camera: 0.02, minions: 0 },
  // The rope burnt to the button: `MainCameraShakerAction` of its Death.
  'turn.timer.end': { at: 0, time: 0.7, camera: 0.6, minions: 0 },
};

/** An effect playing in the frame and its own time, s (`FxAt`). */
export interface Shaking {
  readonly event: { readonly effect: string; readonly seed: number; readonly shakes?: readonly Jolt[]; readonly attacker?: string; readonly place: { readonly at: Readonly<Vec3> } };
  readonly t: number;
}

/** The client's frame: a new random offset 60 times a second. */
const RATE = 60;
/** -1..1 of its arguments alone. */
export const random = (...of: readonly (string | number)[]): number => (hashOf(...of) / 0xffffffff) * 2 - 1;

/** What is left of a jolt at `t` of its effect: 1 as it starts, evenly down to 0 (as iTween's `ShakePosition`); 0 outside. */
export function left(jolt: Jolt, t: number): number {
  const p = (t - jolt.at) / jolt.time;
  return p >= 0 && p < 1 ? 1 - p : 0;
}

/** The camera's offset (Unity space) under the first `count` of `effects`; false when nothing shakes it. */
export function cameraShake(effects: readonly Shaking[], count: number, out: THREE.Vector3): boolean {
  out.set(0, 0, 0);
  let any = false;
  for (let i = 0; i < count; i++) {
    const { event, t } = effects[i] as Shaking;
    const own = SHAKES[event.effect];
    for (const jolt of event.shakes ?? (own ? [own] : [])) {
      const k = left(jolt, t);
      if (k <= 0) continue;
      const [x, y, z] = typeof jolt.camera === 'number' ? [jolt.camera, jolt.camera, jolt.camera] : jolt.camera;
      const frame = Math.floor(jolt.interval ? t / jolt.interval : t * RATE);
      out.x += k * x * random(event.seed, frame, 'x');
      out.y += k * y * random(event.seed, frame, 'y');
      out.z += k * z * random(event.seed, frame, 'z');
      any = true;
    }
  }
  return any;
}

/** The offset over the table of the minion `key` standing at (`x`, `z`): each in a direction of its own. */
export function minionShake(effects: readonly Shaking[], count: number, key: string, x: number, z: number, out: THREE.Vector2): boolean {
  out.set(0, 0);
  let any = false;
  for (let i = 0; i < count; i++) {
    const { event, t } = effects[i] as Shaking;
    const jolt = SHAKES[event.effect];
    const k = jolt ? left(jolt, t) * jolt.minions : 0;
    if (!jolt || k <= 0) continue;
    const [ex, , ez] = event.place.at;
    if (jolt.radius !== undefined && Math.hypot(x - ex, z - ez) > jolt.radius) continue;
    const angle = Math.PI * random(event.seed, key);
    const swing = k * random(event.seed, key, Math.floor(t * RATE));
    out.x += Math.cos(angle) * swing;
    out.y += Math.sin(angle) * swing;
    any = true;
  }
  return any;
}
