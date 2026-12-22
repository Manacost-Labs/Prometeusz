// Windfury's curls (`FX_WindFuryCurlsIdle`, `…Idle2` of clips.json): the client's clips move the wind's texture along the
// curls and brighten it, each of the two meshes at its own pace.
import type * as THREE from 'three';

/** A clip's key: time (s), value, the tangents in and out. */
type Key = readonly [t: number, v: number, into: number, out: number];
interface Curl { readonly length: number; readonly scroll: readonly Key[]; readonly color: readonly Key[]; readonly height: readonly Key[] }

const line = (t0: number, a: number, t1: number, b: number): Key[] => {
  const k = (b - a) / (t1 - t0);
  return [[t0, a, k, k], [t1, b, k, k]];
};
/** By the mesh's node: `_UScroll`, the grey of `_Color`, `_MainTex.scale.y` (the material's own scale is 1). */
export const CURLS: Readonly<Record<'WindCurl3' | 'WindCurl3b', Curl>> = {
  WindCurl3: { length: 2.6, scroll: line(0, -1.7, 2.6, 1.33), color: line(0, 0.690196, 2.583333, 0.721569), height: line(0, 0.5, 2.6, 0.51) },
  WindCurl3b: {
    length: 3, scroll: [[0, 1.26, 0, 0], [3, -3.44, -1.566666, -1.566666]],
    color: line(0.333333, 0.509804, 2.5, 0.392157), height: line(0.333333, 0.5, 2.5, 0.51),
  },
};

/** Unity's curve: a cubic between its keys, flat outside them. */
function curve(keys: readonly Key[], t: number): number {
  const [a, b] = keys as readonly [Key, Key];
  if (t <= a[0]) return a[1];
  if (t >= b[0]) return b[1];
  const d = b[0] - a[0];
  const s = (t - a[0]) / d;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a[1] + (s3 - 2 * s2 + s) * d * a[3] + (3 * s2 - 2 * s3) * b[1] + (s3 - s2) * d * b[2];
}

/** The clip's values at `time` s, looped. */
export function curlAt(node: keyof typeof CURLS, time: number): { scroll: number; color: number; height: number } {
  const c = CURLS[node];
  const t = ((time % c.length) + c.length) % c.length;
  return { scroll: curve(c.scroll, t), color: curve(c.color, t), height: curve(c.height, t) };
}

/**
 * Plays the clip of the mesh the material is drawn on. The two curls share one Unity material, so the mesh tells which.
 * `_UScroll` is read as the texture's place, not its speed (допущение: the program is not read): the texture is clamped
 * with black edges, so each loop of a clip takes a gust in at one end of the curl and out at the other. As a speed it
 * left the curls black for good a few seconds after the start.
 */
export function windCurls(mat: THREE.ShaderMaterial): void {
  mat.onBeforeRender = (_renderer, _scene, _camera, _geometry, object): void => {
    const node = object.name.slice(object.name.lastIndexOf('/') + 1);
    if (node !== 'WindCurl3' && node !== 'WindCurl3b') return;
    const { time, place, scroll, tint2, st0 } = mat.uniforms;
    if (!time || !place || !scroll || !tint2 || !st0) return;
    const at = curlAt(node, time.value as number);
    // The clock stands at 0 under reduced motion: the gust is held in the middle of the curl, where it is seen.
    place.value = time.value === 0 ? 0 : at.scroll;
    (scroll.value as THREE.Vector2).set(0, 0);
    (tint2.value as THREE.Vector4).set(at.color, at.color, at.color, 1);
    (st0.value as THREE.Vector4).y = at.height;
  };
}
