// The pose a client's clip gives the node it plays on (its curves of the empty path).
import * as THREE from 'three';
import { sample, type Clip } from '../screens/clips.ts';

const P = [0, 0, 0];
const R = [0, 0, 0, 1];
const S = [1, 1, 1];
const p = new THREE.Vector3();
const q = new THREE.Quaternion();
const s = new THREE.Vector3();

/** The node's local transform by the clip's root curves at `t` s (Unity space), into `out`. */
export function rootPoseAt(clip: Clip, t: number, out: THREE.Matrix4): THREE.Matrix4 {
  P.fill(0); R.fill(0); R[3] = 1; S.fill(1);
  for (const c of clip.curves) {
    if (c.path !== '') continue;
    if (c.prop === 'position') sample(c.keys, t, P);
    else if (c.prop === 'rotation') sample(c.keys, t, R);
    else if (c.prop === 'scale') sample(c.keys, t, S);
  }
  return out.compose(p.fromArray(P), q.fromArray(R).normalize(), s.fromArray(S));
}
