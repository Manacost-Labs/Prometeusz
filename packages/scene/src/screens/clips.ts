// The client's animation clips as the pack stores them (`scene/clips.json`, docs/assets.md "clips.json and fsm.json"):
// curves of Hermite keys, sampled at a time. Mecanim clips decoded by P2d use the same keys.

/** One key: time (s), value per component, incoming and outgoing tangents; `"Infinity"` marks a stepped tangent. */
export interface ClipKey {
  t: number;
  v: number[];
  in?: (number | string)[];
  out?: (number | string)[];
}

export interface ClipCurve {
  /** Node path relative to the animator ('' is the animator's own node). */
  path: string;
  /** `position`, `euler`, `rotation`, `scale` or `float` (with `attr`). */
  prop: string;
  attr?: string;
  keys: ClipKey[];
}

export interface Clip {
  name: string;
  /** Seconds. */
  length: number;
  curves: ClipCurve[];
}

export interface ClipsDoc {
  clips: Record<string, Clip | undefined>;
}

function tangent(list: (number | string)[] | undefined, i: number): number | null {
  const v = list?.[i];
  return typeof v === 'number' ? v : v === undefined ? 0 : null;
}

/** The curve's value at `t` seconds: held before the first key and after the last, Hermite between, stepped tangents held. */
export function sample(keys: readonly ClipKey[], t: number): number[] {
  const first = keys[0];
  if (!first) return [];
  if (t <= first.t) return first.v;
  const last = keys[keys.length - 1] as ClipKey;
  if (t >= last.t) return last.v;
  let k = 0;
  while (k + 1 < keys.length && (keys[k + 1] as ClipKey).t <= t) k++;
  const a = keys[k] as ClipKey;
  const b = keys[k + 1] as ClipKey;
  const dt = b.t - a.t;
  const s = dt > 0 ? (t - a.t) / dt : 1;
  const s2 = s * s;
  const s3 = s2 * s;
  return a.v.map((v0, i) => {
    const v1 = b.v[i] ?? v0;
    const m0 = tangent(a.out, i);
    const m1 = tangent(b.in, i);
    if (m0 === null || m1 === null) return v0;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * dt * m0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * dt * m1;
  });
}

/** Unity Euler angles (degrees; applied Z, then X, then Y) as a quaternion x, y, z, w. */
export function eulerQuat(e: readonly number[]): [number, number, number, number] {
  const d = Math.PI / 360;
  const cx = Math.cos((e[0] ?? 0) * d), sx = Math.sin((e[0] ?? 0) * d);
  const cy = Math.cos((e[1] ?? 0) * d), sy = Math.sin((e[1] ?? 0) * d);
  const cz = Math.cos((e[2] ?? 0) * d), sz = Math.sin((e[2] ?? 0) * d);
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}
