// Quaternions (x, y, z, w) and column-major 4x4 matrices written in place (`nodes.ts`: a pose allocates nothing), and the
// turning of a `RotateOverTime`.

export function quatEuler(e: readonly number[], out: Float64Array): void {
  const d = Math.PI / 360;
  const cx = Math.cos((e[0] ?? 0) * d), sx = Math.sin((e[0] ?? 0) * d);
  const cy = Math.cos((e[1] ?? 0) * d), sy = Math.sin((e[1] ?? 0) * d);
  const cz = Math.cos((e[2] ?? 0) * d), sz = Math.sin((e[2] ?? 0) * d);
  // Unity applies Z, then X, then Y.
  out[0] = sx * cy * cz + cx * sy * sz;
  out[1] = cx * sy * cz - sx * cy * sz;
  out[2] = cx * cy * sz - sx * sy * cz;
  out[3] = cx * cy * cz + sx * sy * sz;
}

/** `out` = `a` x `b` (quaternions x, y, z, w; `out` may be `a`). */
export function quatMul(a: Float64Array, b: Float64Array, out: Float64Array): void {
  const ax = a[0] ?? 0, ay = a[1] ?? 0, az = a[2] ?? 0, aw = a[3] ?? 1;
  const bx = b[0] ?? 0, by = b[1] ?? 0, bz = b[2] ?? 0, bw = b[3] ?? 1;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** A turn of `deg` degrees about the unit axis `(x, y, z)` into `out`. */
export function quatAxis(x: number, y: number, z: number, deg: number, out: Float64Array): void {
  const h = (deg * Math.PI) / 360;
  const s = Math.sin(h);
  out[0] = x * s; out[1] = y * s; out[2] = z * s; out[3] = Math.cos(h);
}

/**
 * `RotateOverTime` (P2k, the purchase's and the sale's coin): on start a turn of a whole random number of degrees
 * 0-359 about the node's own -X, then +Y, then +Z (each axis with its `RandomStart*`), then every frame about its own -X
 * by `RotateSpeedX` x dt, +Y by `RotateSpeedY` x dt and +Z by `RotateSpeedZ` x dt, in that order. At 60 frames a
 * second the three make one turn per frame: `axis` by `perSecond` degrees a second.
 */
export interface Spin { t: number; axis: readonly [number, number, number]; perSecond: number; random: readonly [boolean, boolean, boolean] }

/** The spins of an effect's `behaviours` by their node's transform index (`index`). */
export function spinsOf(behaviours: unknown, index: (path: string) => number): Spin[] {
  const out: Spin[] = [];
  for (const b of Array.isArray(behaviours) ? (behaviours as unknown[]) : []) {
    const d = b as { class?: unknown; path?: unknown; enabled?: unknown; fields?: Record<string, unknown> };
    if (d.class !== 'RotateOverTime' || d.enabled === false || typeof d.path !== 'string') continue;
    const t = index(d.path);
    if (t < 0) continue;
    const f = d.fields ?? {};
    const n = (k: string): number => {
      const v = f[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };
    const frame = new Float64Array([0, 0, 0, 1]);
    const q = new Float64Array(4);
    quatAxis(-1, 0, 0, n('RotateSpeedX') / 60, q);
    quatMul(frame, q, frame);
    quatAxis(0, 1, 0, n('RotateSpeedY') / 60, q);
    quatMul(frame, q, frame);
    quatAxis(0, 0, 1, n('RotateSpeedZ') / 60, q);
    quatMul(frame, q, frame);
    const half = Math.acos(Math.min(1, Math.abs(frame[3] ?? 1)));
    const s = Math.sin(half);
    const sign = (frame[3] ?? 1) < 0 ? -1 : 1;
    const axis: [number, number, number] = s > 1e-9 ? [sign * (frame[0] ?? 0) / s, sign * (frame[1] ?? 0) / s, sign * (frame[2] ?? 0) / s] : [1, 0, 0];
    out.push({ t, axis, perSecond: ((2 * half * 180) / Math.PI) * 60, random: [n('RandomStartX') === 1, n('RandomStartY') === 1, n('RandomStartZ') === 1] });
  }
  return out;
}

/** A whole number of degrees 0-359 for a spin's random start: the event's seed and the axis, always the same. */
export function startDegrees(seed: number, axis: number): number {
  let h = Math.imul(seed ^ Math.imul(axis + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % 360;
}

/** Column-major 4x4 of position, quaternion and scale into `m` at `o`. */
export function compose(p: Float64Array, q: Float64Array, s: Float64Array, m: Float64Array, o: number): void {
  const [x, y, z, w] = [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 1];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0] ?? 1, sy = s[1] ?? 1, sz = s[2] ?? 1;
  m[o] = (1 - (yy + zz)) * sx; m[o + 1] = (xy + wz) * sx; m[o + 2] = (xz - wy) * sx; m[o + 3] = 0;
  m[o + 4] = (xy - wz) * sy; m[o + 5] = (1 - (xx + zz)) * sy; m[o + 6] = (yz + wx) * sy; m[o + 7] = 0;
  m[o + 8] = (xz + wy) * sz; m[o + 9] = (yz - wx) * sz; m[o + 10] = (1 - (xx + yy)) * sz; m[o + 11] = 0;
  m[o + 12] = p[0] ?? 0; m[o + 13] = p[1] ?? 0; m[o + 14] = p[2] ?? 0; m[o + 15] = 1;
}

/** `out` at `oo` = `a` at `ao` x `b` at `bo` (column-major 4x4). */
export function multiply(a: Float64Array, ao: number, b: Float64Array, bo: number, out: Float64Array, oo: number, tmp: Float64Array): void {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += (a[ao + k * 4 + r] ?? 0) * (b[bo + c * 4 + k] ?? 0);
      tmp[c * 4 + r] = v;
    }
  }
  for (let i = 0; i < 16; i++) out[oo + i] = tmp[i] ?? 0;
}
