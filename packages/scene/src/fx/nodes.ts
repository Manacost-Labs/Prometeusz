// The mesh renderers of an effect's prefab, posed by its FSM's ops and clips (P2g ops, docs/assets.md "Particles":
// show, active, move, moveBy, position, scale, rotate, anim, float): the flying debris of a knocked-out hero, the sold
// coin. A pose is a pure function of the effect's time and allocates nothing.
import type { Clip } from '../screens/clips.ts';
import { sample } from '../screens/clips.ts';
import {
  CLIP_FLOATS, materialCurve, type ClipFloat, type MaterialCurve, type NodeData, type NodeEffectData, type NodeOp, type NodeTransform,
} from './node-data.ts';
import { compose, multiply, quatAxis, quatEuler, quatMul, spinsOf, startDegrees, type Spin } from './node-math.ts';
import { easeOf, floatAt, withClipIds } from './node-ops.ts';
import type { RenderToTextureDef } from './offscreen.ts';

export * from './node-data.ts';
export { easeOf, floatAt, withClipIds } from './node-ops.ts';

/** A frame of the client (s): a tween no longer than it is done in its first frame. */
const ONE_FRAME = 1 / 60;

/** One node's local pose under construction: position, quaternion, scale. */
interface Local { p: Float64Array; q: Float64Array; s: Float64Array }

const vec3 = (v: unknown): (number | null)[] | null =>
  Array.isArray(v) && v.length === 3 ? v.map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)) : null;

/** A clip playing on a node from a time; `targets` the transform of each of its curves (-1: none). */
interface Playing { node: number; clip: Clip; from: number; targets: Int32Array; op: NodeOp }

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
