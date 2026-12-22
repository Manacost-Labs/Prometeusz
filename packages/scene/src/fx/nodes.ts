// The mesh renderers of an effect's prefab, posed by its FSM's ops and clips (P2g ops, docs/assets.md "Particles":
// show, active, move, moveBy, position, scale, rotate, anim, float): the flying debris of a knocked-out hero, the sold
// coin. A pose is a pure function of the effect's time and allocates nothing.
import type { Clip, ClipKey } from '../screens/clips.ts';
import { sample } from '../screens/clips.ts';
import type { EffectData, OpData } from './types.ts';

/** A node of the prefab with a renderer (particles.json `nodes`). */
export interface NodeData {
  readonly path: string;
  /** Index of its transform. */
  readonly t: number;
  readonly mesh: string;
  readonly mats: readonly (string | null)[];
  /** Its renderer as the prefab has it. */
  readonly visible: boolean;
  /** Its sorting layer and order. */
  readonly sort?: readonly number[];
}

/** A transform of the prefab as particles.json writes it (relative to its parent; `r` a quaternion x, y, z, w). */
export interface NodeTransform {
  readonly path: string;
  readonly parent: number;
  readonly p: readonly number[];
  readonly r?: readonly number[];
  readonly s: readonly number[];
  readonly active?: boolean;
}

/** The FSM actions the nodes follow (the other fields of `OpData` as the file writes them). */
export interface NodeOp extends OpData {
  readonly prop?: string;
  readonly index?: number;
  readonly var?: string;
  readonly visible?: boolean;
  readonly children?: boolean;
  readonly actor?: boolean;
  readonly value?: unknown;
  readonly to?: unknown;
  readonly from?: number;
  readonly everyFrame?: boolean;
  readonly space?: number;
  readonly ease?: number;
  readonly name?: string;
  readonly clip?: string;
  readonly keys?: readonly (readonly (number | string)[])[];
  /** A float's curve speed; an `anim`'s, its clip then starting `from` s into it (a Timeline's clip, docs/finishers.md). */
  readonly speed?: number;
}

/** A curve of a clip on a material property of a node: `prop` with its component (x, r: 0). */
export interface MaterialCurve { readonly t: number; readonly prop: string; readonly comp: number }

/**
 * `material._Color.r` -> `_Color`, 0; null for a float that is not a material's. The pack names a curve both ways: without
 * the prefix only a component of a colour or vector and the scroll are read here (the other floats are `CLIP_FLOATS`).
 */
export function materialCurve(attr: string | undefined): { prop: string; comp: number } | null {
  const m = attr ? /^(?:material\.(\w+)(?:\.([xyzwrgba]))?|(_\w+)\.([xyzwrgba])|(_[UV]Scroll))$/.exec(attr) : null;
  const comp = m?.[2] ?? m?.[4];
  return m ? { prop: (m[1] ?? m[3] ?? m[5]) as string, comp: comp ? 'xyzwrgba'.indexOf(comp) % 4 : 0 } : null;
}

export interface NodeEffectData extends EffectData {
  readonly root?: string;
  readonly nodes?: readonly NodeData[] | null;
  readonly animations?: readonly { readonly path: string; readonly clips?: readonly string[] }[] | null;
}

/** iTween's ease types by the index fsm.json `easeTypes` gives them (37.2); the others are drawn linear. */
export function easeOf(index: number | undefined, x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  switch (index) {
    case 0: return t * t;
    case 1: return t * (2 - t);
    case 2: return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    case 3: return t * t * t;
    case 4: return (t - 1) ** 3 + 1;
    case 12: return 1 - Math.cos((t * Math.PI) / 2);
    case 13: return Math.sin((t * Math.PI) / 2);
    case 14: return -(Math.cos(Math.PI * t) - 1) / 2;
    case 15: return t === 0 ? 0 : 2 ** (10 * (t - 1));
    case 16: return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
    case 26: return t * t * (2.70158 * t - 1.70158);
    case 27: { const u = t - 1; return u * u * (2.70158 * u + 1.70158) + 1; }
    case 30: return t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin(((t - 0.075) * 2 * Math.PI) / 0.3) + 1;
    default: return t;
  }
}

/** A `float` op's curve as clip keys (an AnimateFloat), null for an EaseFloat. */
function floatKeys(o: NodeOp): ClipKey[] | null {
  if (!o.keys || o.keys.length === 0) return null;
  return o.keys.map((k) => ({ t: Number(k[0]), v: [Number(k[1])], in: [k[2] ?? 0], out: [k[3] ?? 0] }));
}

const KEYS = new WeakMap<NodeOp, ClipKey[] | null>();
/** A frame of the client (s): a tween no longer than it is done in its first frame. */
const ONE_FRAME = 1 / 60;
const ONE: number[] = [0];

/** The value of a variable at `t` from its `float` ops (an AnimateFloat curve, an EaseFloat), else its default. */
export function floatAt(ops: readonly NodeOp[], name: string, fallback: number, t: number): number {
  let v = fallback;
  for (const o of ops) {
    if (o.op !== 'float' || o.var !== name || o.t > t) continue;
    const u = t - o.t;
    let keys = KEYS.get(o);
    if (keys === undefined) KEYS.set(o, (keys = floatKeys(o)));
    if (keys) {
      const end = keys[keys.length - 1]?.t ?? 0;
      // AnimateFloatV2 stretches its curve over `time` and divides it by `speed`.
      const stretch = o.time !== undefined && o.time > 0 && end > 0 ? end / o.time : 1;
      v = sample(keys, u * stretch * (o.speed ?? 1), ONE)[0] ?? v;
    } else if (typeof o.from === 'number' && typeof o.to === 'number') {
      v = o.from + (o.to - o.from) * easeOf(o.ease, (o.time ?? 0) > 0 ? u / (o.time ?? 1) : 1);
    }
  }
  return v;
}

/**
 * The clip id of each `anim` op: its own (P2g), else the clip of that name among its node's `animations` (a pack before
 * P2g names the clip only).
 */
export function withClipIds(ops: readonly NodeOp[], data: NodeEffectData): NodeOp[] {
  return ops.map((o) => {
    if (o.op !== 'anim' || o.clip || !o.name) return o;
    const own = data.animations?.find((a) => a.path === o.node)?.clips?.find((id) => id.slice(0, id.lastIndexOf('.')) === o.name);
    return own ? { ...o, clip: own } : o;
  });
}

/** One node's local pose under construction: position, quaternion, scale. */
interface Local { p: Float64Array; q: Float64Array; s: Float64Array }

const vec3 = (v: unknown): (number | null)[] | null =>
  Array.isArray(v) && v.length === 3 ? v.map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)) : null;

function quatEuler(e: readonly number[], out: Float64Array): void {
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
function quatMul(a: Float64Array, b: Float64Array, out: Float64Array): void {
  const ax = a[0] ?? 0, ay = a[1] ?? 0, az = a[2] ?? 0, aw = a[3] ?? 1;
  const bx = b[0] ?? 0, by = b[1] ?? 0, bz = b[2] ?? 0, bw = b[3] ?? 1;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** A turn of `deg` degrees about the unit axis `(x, y, z)` into `out`. */
function quatAxis(x: number, y: number, z: number, deg: number, out: Float64Array): void {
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
interface Spin { t: number; axis: readonly [number, number, number]; perSecond: number; random: readonly [boolean, boolean, boolean] }

/** The spins of an effect's `behaviours` by their node's transform index (`index`). */
function spinsOf(behaviours: unknown, index: (path: string) => number): Spin[] {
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
function startDegrees(seed: number, axis: number): number {
  let h = Math.imul(seed ^ Math.imul(axis + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % 360;
}

/** Column-major 4x4 of position, quaternion and scale into `m` at `o`. */function compose(p: Float64Array, q: Float64Array, s: Float64Array, m: Float64Array, o: number): void {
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
function multiply(a: Float64Array, ao: number, b: Float64Array, bo: number, out: Float64Array, oo: number, tmp: Float64Array): void {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += (a[ao + k * 4 + r] ?? 0) * (b[bo + c * 4 + k] ?? 0);
      tmp[c * 4 + r] = v;
    }
  }
  for (let i = 0; i < 16; i++) out[oo + i] = tmp[i] ?? 0;
}

/** A clip playing on a node from a time; `targets` the transform of each of its curves (-1: none). */
interface Playing { node: number; clip: Clip; from: number; targets: Int32Array; op: NodeOp }

/**
 * Material floats a clip sets that some programs take as they are (P2j, docs/assets.md "Shader programs"): the frost
 * ring's `_Intensity` (`Hero/AddMultiply/AddMultiply`), the cracks' `_Strength` (`Hero/Additive/AdditivePower`).
 */
export const CLIP_FLOATS = ['_Intensity', '_Strength'] as const;
export type ClipFloat = (typeof CLIP_FLOATS)[number];

import type { RenderToTextureDef } from './offscreen.ts';

/** An op's `to` read once: a vector with null = keep, or a variable all three axes follow. */
interface Goal { vec: (number | null)[] | null; euler: Float64Array | null; variable: { name: string; value: number } | null }

/**
 * The nodes of one effect with renderers, posed at a time. Made once per effect; `pose` writes into `out` and allocates
 * nothing.
 */
export class NodeRig {
  /** What the effect renders into a texture first (`fx/offscreen.ts`), null for most. */
  rtt: RenderToTextureDef | null = null;
  readonly nodes: readonly NodeData[];
  readonly transforms: readonly NodeTransform[];
  private readonly ops: readonly NodeOp[];
  private readonly clips: ReadonlyMap<string, Clip>;
  private readonly byPath = new Map<string, number>();
  private readonly local: Local[];
  private readonly active: Uint8Array;
  private readonly shown: Uint8Array;
  private readonly enabled: Uint8Array;
  private readonly level: Float32Array;
  /** Per transform, `CLIP_FLOATS` as its clips set them now (NaN: no clip sets it). */
  private readonly floats: Float32Array;
  private readonly tmp = new Float64Array(16);
  private readonly v: number[] = [];
  /** Clips playing in the pose being made (rows reused). */
  private readonly playing: Playing[] = [];
  private playingCount = 0;
  /** Each op's `to` and each anim op's curve targets, read once (review P4h m4: a pose allocates nothing). */
  private readonly goals = new Map<NodeOp, Goal>();
  private readonly targets = new Map<NodeOp, Int32Array>();
  /** A finisher's clips move its materials (`materialCurves`): each anim op's curves -> rows of `materialValues`, -1 none. */
  private readonly rows = new Map<NodeOp, Int32Array>();
  readonly materialCurves: MaterialCurve[] = [];
  /** `materialCurves` after the last `pose`; NaN where no clip plays. */
  readonly materialValues: Float32Array;
  /** Where each node is drawn among the effect's particles (`fx/index.ts` `drawOrder`), null by the nodes' order. */
  order: readonly number[] | null = null;

  constructor(data: NodeEffectData, clips: ReadonlyMap<string, Clip>, ops: readonly NodeOp[] = data.ops ?? [], materials = false) {
    this.transforms = data.transforms as unknown as readonly NodeTransform[];
    this.nodes = (data.nodes ?? []).filter((n) => n.mesh && this.transforms[n.t]);
    this.ops = withClipIds(ops, data).sort((a, b) => a.t - b.t);
    this.clips = clips;
    this.transforms.forEach((t, i) => this.byPath.set(t.path, i));
    const n = this.transforms.length;
    this.local = this.transforms.map(() => ({ p: new Float64Array(3), q: new Float64Array(4), s: new Float64Array(3) }));
    this.active = new Uint8Array(n);
    this.shown = new Uint8Array(n);
    this.enabled = new Uint8Array(n);
    this.level = new Float32Array(n).fill(1);
    this.floats = new Float32Array(n * CLIP_FLOATS.length).fill(Number.NaN);
    this.lightI = new Float32Array(n);
    const lights = (data as { lights?: unknown }).lights;
    for (const l of Array.isArray(lights) ? (lights as unknown[]) : []) {
      const d = l as { path?: unknown; color?: unknown; intensity?: unknown; enabled?: unknown };
      const t = typeof d.path === 'string' ? this.index(d.path) : -1;
      const c = Array.isArray(d.color) ? (d.color as unknown[]).map((v) => (typeof v === 'number' ? v : 0)) : [];
      if (t >= 0 && d.enabled !== false) this.lights.push({ t, color: [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0], base: typeof d.intensity === 'number' ? d.intensity : 0 });
    }
    this.spins = spinsOf((data as { behaviours?: unknown }).behaviours, (p) => this.index(p));
    for (const o of this.ops) {
      const vec = vec3(o.to);
      const v = typeof o.to === 'object' && o.to !== null && !Array.isArray(o.to) && 'var' in o.to ? o.to as { var?: unknown; value?: unknown } : null;
      const euler = vec && o.op === 'rotate' ? new Float64Array(4) : null;
      if (euler && vec) quatEuler([vec[0] ?? 0, vec[1] ?? 0, vec[2] ?? 0], euler);
      this.goals.set(o, { vec, euler, variable: v ? { name: String(v.var), value: typeof v.value === 'number' ? v.value : 1 } : null });
      const clip = o.op === 'anim' && o.clip ? clips.get(o.clip) : undefined;
      const node = this.index(o.node);
      if (clip && node >= 0) {
        const base = this.transforms[node]?.path ?? '';
        const targets = Int32Array.from(clip.curves, (c) => (c.path === '' ? node : this.index(`${base}/${c.path}`)));
        this.targets.set(o, targets);
        if (materials) this.rows.set(o, Int32Array.from(clip.curves, (c, ci) => this.row(targets[ci] ?? -1, c.attr)));
      }
    }
    this.materialValues = new Float32Array(this.materialCurves.length).fill(Number.NaN);
  }

  /** The row of `materialValues` for `attr` of transform `t`, made the first time; -1 when it is not a material's. */
  private row(t: number, attr: string | undefined): number {
    const m = t < 0 ? null : materialCurve(attr);
    if (!m) return -1;
    const at = this.materialCurves.findIndex((c) => c.t === t && c.prop === m.prop && c.comp === m.comp);
    return at >= 0 ? at : this.materialCurves.push({ t, ...m }) - 1;
  }

  /** Transforms the clips move themselves (not their children). */
  moved(): Set<number> {
    const out = new Set<number>();
    for (const [o, targets] of this.targets) {
      (this.clips.get(o.clip as string) as Clip).curves.forEach((c, ci) => { if (c.prop !== 'float' && (targets[ci] ?? -1) >= 0) out.add(targets[ci] as number); });
    }
    return out;
  }

  /** The transform of `path` relative to the prefab root's name, or -1. */
  private index(path: string | undefined): number {
    return path === undefined ? -1 : (this.byPath.get(path) ?? -1);
  }

  private under(i: number, root: number): boolean {
    for (let k = i; k >= 0; k = this.transforms[k]?.parent ?? -1) if (k === root) return true;
    return false;
  }

  /**
   * The pose at `t` s of the effect: `world` gets 16 numbers per transform (from the effect's place, the root's scale
   * included), `drawn` 1 per node whose renderer shows, `level` each node's clip `_Intensity` against its first key,
   * `floats` each node's `CLIP_FLOATS` as its clips set them (NaN where none does). `seed`: the event's, for the
   * random start of a `RotateOverTime`.
   */
  pose(t: number, world: Float64Array, drawn: Uint8Array, level: Float32Array | null = null, floats: Float32Array | null = null, seed = 0): void {
    const n = this.transforms.length;
    for (let i = 0; i < n; i++) {
      const tr = this.transforms[i] as NodeTransform;
      const l = this.local[i] as Local;
      // The root stands at the effect's place with its own scale, as the particles' (the frost nova's root keeps the
      // world position it was authored at; its spell is put on the opponent's play zone).
      const root = tr.parent < 0;
      for (let k = 0; k < 3; k++) {
        l.p[k] = root ? 0 : tr.p[k] ?? 0;
        l.s[k] = tr.s[k] ?? 1;
      }
      for (let k = 0; k < 4; k++) l.q[k] = root ? (k === 3 ? 1 : 0) : tr.r?.[k] ?? (k === 3 ? 1 : 0);
      this.active[i] = tr.active === false ? 0 : 1;
      this.shown[i] = 1;
      this.enabled[i] = 1;
      this.level[i] = 1;
    }
    this.floats.fill(Number.NaN);
    this.materialValues.fill(Number.NaN);
    for (const l of this.lights) this.lightI[l.t] = l.base;
    // Renderers start as the prefab has them.
    for (const nd of this.nodes) this.shown[nd.t] = nd.visible ? 1 : 0;
    this.playingCount = 0;
    for (const o of this.ops) {
      if (o.t > t) break;
      const i = this.index(o.node);
      switch (o.op) {
        case 'material': {
          // A triple's glows are driven by AnimateFloat, even when the material starts at zero.
          if (i < 0 || o.prop !== '_Intensity' || (o.index ?? 0) !== 0) break;
          const v = o.value;
          const value = typeof v === 'number' ? v
            : v && typeof v === 'object' && 'var' in v && typeof v.var === 'string'
              ? floatAt(this.ops, v.var, 'value' in v && typeof v.value === 'number' ? v.value : 0, o.everyFrame ? t : o.t)
              : NaN;
          if (Number.isFinite(value)) {
            this.floats[i * CLIP_FLOATS.length + CLIP_FLOATS.indexOf('_Intensity')] = Math.max(0, value);
            this.level[i] = Math.max(0, value);
          }
          break;
        }
        case 'show':
          if (i < 0) break;
          for (let k = 0; k < n; k++) if (k === i || (o.children === true && this.under(k, i))) this.shown[k] = o.visible === false ? 0 : 1;
          break;
        case 'active':
          if (i >= 0) this.active[i] = o.value === false ? 0 : 1;
          break;
        case 'anim': {
          const clip = o.clip ? this.clips.get(o.clip) : undefined;
          const targets = this.targets.get(o);
          if (i >= 0 && clip && targets) this.play(i, clip, o, targets);
          break;
        }
        case 'position':
        case 'move':
        case 'moveBy':
          if (i >= 0) this.moveNode(o, i, t);
          break;
        case 'scale':
          if (i >= 0) this.scaleNode(o, i, t);
          break;
        case 'rotate':
          if (i >= 0) this.rotateNode(o, i, t);
          break;
        default:
          break;
      }
    }
    for (let k = 0; k < this.playingCount; k++) this.applyClip(this.playing[k] as Playing, t);
    for (const s of this.spins) this.spin(s, t, seed);
    this.light.fill(0);
    for (const l of this.lights) {
      const v = this.lightI[l.t] ?? 0;
      for (let c = 0; c < 3; c++) this.light[c] = (this.light[c] ?? 0) + (l.color[c] ?? 0) * v;
    }
    for (let i = 0; i < n; i++) {
      const parent = this.transforms[i]?.parent ?? -1;
      const l = this.local[i] as Local;
      compose(l.p, l.q, l.s, world, i * 16);
      if (parent >= 0 && parent < i) {
        multiply(world, parent * 16, world, i * 16, world, i * 16, this.tmp);
        if (this.active[parent] === 0) this.active[i] = 0;
      }
    }
    for (let k = 0; k < this.nodes.length; k++) {
      const nd = this.nodes[k] as NodeData;
      drawn[k] = this.active[nd.t] === 1 && this.shown[nd.t] === 1 && this.enabled[nd.t] === 1 ? 1 : 0;
      const held = this.held.get(k);
      if (held && t >= held[0] && t < held[1]) drawn[k] = 1;
      if (level) level[k] = this.level[nd.t] ?? 1;
      if (floats) for (let f = 0; f < CLIP_FLOATS.length; f++) floats[k * CLIP_FLOATS.length + f] = this.floats[nd.t * CLIP_FLOATS.length + f] ?? Number.NaN;
    }
  }

  /** The effect's lights (particles.json `lights`): transform, colour, intensity as the prefab has it. */
  private readonly lights: { t: number; color: readonly [number, number, number]; base: number }[] = [];

  /** A fixed tint assigned at spawn. Runtime colour variables have no recorded value and keep the material's tint. */
  initialTint(path: string, index: number): readonly number[] | null {
    const op = this.ops.find((o) => o.t === 0 && o.node === path && o.op === 'material'
      && o.prop === '_Color' && (o.index ?? 0) === index);
    const v = op?.value;
    return Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v as number[] : null;
  }
  /** Per transform, a light's intensity as its clip sets it now. */
  private lightI: Float32Array = new Float32Array(0);
  /**
   * The colour times the intensity of the effect's lights summed after the last `pose` (0 without lights): what the
   * effect's lit meshes add (`EffectMeshes`).
   */
  readonly light = new Float32Array(3);

  /** The effect's `RotateOverTime` nodes (`spinsOf`). */
  private readonly spins: readonly Spin[];
  private readonly turn = new Float64Array(4);

  /** Node `s.t` turned by its spin at `t` s: its random start (`seed`), then `t` s of its turn, in its own axes. */
  private spin(s: Spin, t: number, seed: number): void {
    const q = (this.local[s.t] as Local).q;
    const axes = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;
    for (let k = 0; k < 3; k++) {
      if (!s.random[k]) continue;
      const a = axes[k] as readonly [number, number, number];
      quatAxis(a[0], a[1], a[2], startDegrees(seed, k), this.turn);
      quatMul(q, this.turn, q);
    }
    quatAxis(s.axis[0], s.axis[1], s.axis[2], s.perSecond * Math.max(t, 0), this.turn);
    quatMul(q, this.turn, q);
  }

  /** Nodes shown on past their hiding (`hold`): node index -> [from, until) s. */
  private readonly held = new Map<number, readonly [number, number]>();

  /**
   * The node whose path ends with `/name` stays drawn `seconds` past the first op that hides it (a calibration by the
   * recording, `fx/index.ts` `HELD`); nothing when no op hides it.
   */
  hold(name: string, seconds: number): void {
    const k = this.nodes.findIndex((n) => n.path.endsWith(`/${name}`));
    const node = this.nodes[k];
    if (!node) return;
    const path = this.transforms[node.t]?.path;
    const hide = this.ops.find((o) => o.op === 'show' && o.visible === false && o.node === path);
    if (hide) this.held.set(k, [hide.t, hide.t + seconds]);
  }

  /** A clip starts on node `i` (one started again on the same node replaces it). */
  private play(i: number, clip: Clip, op: NodeOp, targets: Int32Array): void {
    let k = 0;
    while (k < this.playingCount && this.playing[k]?.node !== i) k++;
    const row = this.playing[k];
    if (row) {
      row.node = i;
      row.clip = clip;
      row.from = op.t;
      row.targets = targets;
      row.op = op;
    } else {
      this.playing.push({ node: i, clip, from: op.t, targets, op });
    }
    if (k === this.playingCount) this.playingCount++;
  }

  /**
   * A tween's share at `t` of an op over its `time` with its ease. One shorter than a frame is done in its first frame,
   * as iTween does (the coins' container goes to its place in 0.01 s before their coin starts from it).
   */
  private share(o: NodeOp, t: number): number {
    const time = o.time ?? 0;
    return time > ONE_FRAME ? easeOf(o.ease, (t - o.t) / time) : 1;
  }

  private moveNode(o: NodeOp, i: number, t: number): void {
    const to = this.goals.get(o)?.vec;
    if (!to) return;
    const l = this.local[i] as Local;
    const u = o.op === 'position' ? 1 : this.share(o, t);
    for (let k = 0; k < 3; k++) {
      const target = to[k];
      if (target === null || target === undefined) continue;
      const from = l.p[k] ?? 0;
      // World space (0): the effect's place stands in for the world: the prefab root's parent.
      const goal = o.op === 'moveBy' ? from + target : o.space === 0 ? this.toLocal(i, k, target) : target;
      l.p[k] = from + (goal - from) * u;
    }
  }

  /**
   * A world coordinate (the place's space) as the node's local one along axis `k`, through its parents' place and
   * scale as the ops have set them by now (the sold coin's container moved to Bob: the coin flies from there).
   */
  private toLocal(i: number, k: number, v: number): number {
    let off = 0, scale = 1;
    for (let p = this.transforms[i]?.parent ?? -1; p >= 0; p = this.transforms[p]?.parent ?? -1) {
      const l = this.local[p] as Local;
      off = off * (l.s[k] ?? 1) + (l.p[k] ?? 0);
      scale *= l.s[k] ?? 1;
    }
    return scale !== 0 ? (v - off) / scale : v;
  }

  private scaleNode(o: NodeOp, i: number, t: number): void {
    const l = this.local[i] as Local;
    const goal = this.goals.get(o);
    if (!goal) return;
    const u = this.share(o, t);
    if (goal.variable) {
      // A scale whose x, y and z read one FSM variable (the sold coin's `CoinScale`), followed every frame.
      const value = floatAt(this.ops, goal.variable.name, goal.variable.value, t);
      for (let k = 0; k < 3; k++) l.s[k] = o.everyFrame === true ? value : (l.s[k] ?? 1) + (value - (l.s[k] ?? 1)) * u;
      return;
    }
    if (!goal.vec) return;
    for (let k = 0; k < 3; k++) {
      const g = goal.vec[k];
      if (g === null || g === undefined) continue;
      const from = l.s[k] ?? 1;
      l.s[k] = from + (g - from) * u;
    }
  }

  private rotateNode(o: NodeOp, i: number, t: number): void {
    const q = this.goals.get(o)?.euler;
    if (!q) return;
    const l = this.local[i] as Local;
    const u = this.share(o, t);
    // A slerp of the shorter way.
    let dot = 0;
    for (let k = 0; k < 4; k++) dot += (l.q[k] ?? 0) * (q[k] ?? 0);
    const sign = dot < 0 ? -1 : 1;
    let len = 0;
    for (let k = 0; k < 4; k++) {
      l.q[k] = (l.q[k] ?? 0) * (1 - u) + (q[k] ?? 0) * sign * u;
      len += (l.q[k] ?? 0) ** 2;
    }
    len = Math.sqrt(len) || 1;
    for (let k = 0; k < 4; k++) l.q[k] = (l.q[k] ?? 0) / len;
  }

  /** A clip's curves on its node and the nodes under it (held at its end: the effects' clips play once). */
  private applyClip(pl: Playing, t: number): void {
    const at = Math.min(Math.max((t - pl.from) * (pl.op.speed ?? 1) + (pl.op.from ?? 0), 0), pl.clip.length);
    const curves = pl.clip.curves;
    const rows = this.rows.get(pl.op);
    for (let ci = 0; ci < curves.length; ci++) {
      const c = curves[ci] as Clip['curves'][number];
      const i = pl.targets[ci] ?? -1;
      if (i < 0) continue;
      const l = this.local[i] as Local;
      const v = sample(c.keys, at, this.v);
      switch (c.prop) {
        case 'position': for (let k = 0; k < 3; k++) l.p[k] = v[k] ?? 0; break;
        case 'scale': for (let k = 0; k < 3; k++) l.s[k] = v[k] ?? 1; break;
        case 'rotation': {
          const len = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1) || 1;
          for (let k = 0; k < 4; k++) l.q[k] = (v[k] ?? (k === 3 ? 1 : 0)) / len;
          break;
        }
        case 'euler': quatEuler(v, l.q); break;
        case 'float':
          if (rows && (rows[ci] ?? -1) >= 0) {
            this.materialValues[rows[ci] as number] = v[0] ?? Number.NaN;
            break;
          }
          // A renderer switched by the clip (`m_Enabled`); its material's `_Intensity` as a share of the clip's first
          // key; other floats drive material values not drawn here.
          if (c.attr === 'm_Enabled') this.enabled[i] = (v[0] ?? 1) >= 0.5 ? 1 : 0;
          else {
            if (c.attr === '_Intensity') {
              const first = c.keys[0]?.v[0] ?? 1;
              this.level[i] = first !== 0 ? Math.max((v[0] ?? first) / first, 0) : 1;
            }
            // A light's intensity (`LightBurst` of a knocked-out hero's explosion).
            if (c.attr === 'm_Intensity') this.lightI[i] = v[0] ?? 0;
            const f = CLIP_FLOATS.indexOf(c.attr as ClipFloat);
            if (f >= 0) this.floats[i * CLIP_FLOATS.length + f] = v[0] ?? Number.NaN;
          }
          break;
        default:
          break;
      }
    }
  }
}
