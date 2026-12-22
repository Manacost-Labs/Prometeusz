// The minions' hops under a heavy blow (docs/fidelity.md 1, 2): the client's `MinionShake` plays one of twelve clips on
// every minion (`spells."minion.shake"`: small, medium and large in four directions), up off the table, over to a side
// and back with a rock. Medium for `ShakeAllMinionsRandomMedium` (a large impact), large for `…Large` (a mega one), small
// for a knock-out's `ShakeMinionsAction` (0.1, `radius`). A pure function of the effects playing and their time, as
// `shake.ts` is; without the clips (an older pack) the minions shake as there.
import * as THREE from 'three';
import { sample, type Clip } from '../screens/clips.ts';
import { random, type Shaking } from './shake.ts';

/** The clips' file in `scene/clips/index.json`. */
export const HOP_CLIPS = 'spells.minion.shake|MinionShakeAnimator';

type Size = 'small' | 'medium' | 'large';
interface Hop { readonly at: number; readonly size: Size; readonly radius?: number }

/** By the effect's key: when, how high, how near the effect. */
export const HOPS: Readonly<Partial<Record<string, Hop>>> = {
  'impact.large': { at: 0.016667, size: 'medium' }, 'hero.impact.large': { at: 0.016667, size: 'medium' },
  'impact.mega': { at: 0.016667, size: 'large' }, 'hero.impact.mega': { at: 0.016667, size: 'large' },
  'hero.death': { at: 0.5, size: 'small', radius: 5 }, 'std.hero.win': { at: 0.5, size: 'small', radius: 5 },
};

/** The way back to `Idle`: from this share of the clip on, over this share of it (`transitions` of the blend tree). */
const BACK = { from: 0.5, over: 0.491143 } as const;

const P = [0, 0, 0];
const R = [0, 0, 0, 1];
const turn = new THREE.Quaternion();
const other = new THREE.Quaternion();
const STILL = new THREE.Quaternion();

/** A minion off its place: how far (Unity space, world units) and how it is turned over its own middle. */
export interface HopPose { readonly p: THREE.Vector3; readonly q: THREE.Quaternion }
export const hopPose = (): HopPose => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() });

/** Adds the clip's pose at the share `u` of it into `P` by `k`, its turn into `out`. */
function pose(clip: Clip, u: number, k: number, p: THREE.Vector3, out: THREE.Quaternion): void {
  out.identity();
  for (const c of clip.curves) {
    if (c.prop === 'position') {
      sample(c.keys, u * clip.length, P);
      p.x += (P[0] as number) * k;
      p.y += (P[1] as number) * k;
      p.z += (P[2] as number) * k;
    } else if (c.prop === 'rotation') {
      sample(c.keys, u * clip.length, R);
      out.fromArray(R).normalize();
    }
  }
}

/**
 * The hop of the minion `key` standing at (`x`, `z`), into `out`; false when it stands still. Each goes its own way: the
 * direction is random (`RandomDirection`), between two clips' it is their mix (допущение: the client's 2D blend). The
 * attacker of the blow is in the air already and is left alone.
 */
export function minionHop(
  effects: readonly Shaking[], count: number, clips: ReadonlyMap<string, Clip>, key: string, x: number, z: number, out: HopPose,
): boolean {
  out.p.set(0, 0, 0);
  out.q.identity();
  let any = false;
  for (let i = 0; i < count; i++) {
    const { event, t } = effects[i] as Shaking;
    const hop = HOPS[event.effect];
    if (!hop || t < hop.at || event.attacker === key) continue;
    const [ex, , ez] = event.place.at;
    if (hop.radius !== undefined && Math.hypot(x - ex, z - ez) > hop.radius) continue;
    const way = (random(event.seed, key, 'way') + 1) * 2;
    const from = Math.floor(way) % 4;
    const mix = way - Math.floor(way);
    const a = clips.get(`${hop.size}${from * 90}`);
    const b = clips.get(`${hop.size}${((from + 1) % 4) * 90}`);
    if (!a || !b) continue;
    const u = (t - hop.at) / (a.length + (b.length - a.length) * mix);
    const k = Math.min(1, 1 - (u - BACK.from) / BACK.over);
    if (k <= 0) continue;
    pose(a, u, k * (1 - mix), out.p, turn);
    pose(b, u, k * mix, out.p, other);
    out.q.multiply(turn.slerp(other, mix).slerp(STILL, 1 - k));
    any = true;
  }
  return any;
}
