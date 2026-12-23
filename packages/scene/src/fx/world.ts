// The drawing of the effects of particles.json: one instanced batch per (effect, system) shared by every instance of the
// effect (`instance.ts`). The frame writes the attributes of every live particle into preallocated arrays (no allocation
// per particle or per frame), within the particle budget.
import * as THREE from 'three';
import { mmc, mmg } from './curves.ts';
import type { EffectDef } from './def.ts';
import type { EffectInstance } from './instance.ts';
import { commonParticles, frameOf, particleMaterial, type ParticleLook } from './materials.ts';
import { advance, sample } from './simulate.ts';
import { COVERS, LAYER } from '../render/order.ts';

export { EffectDef, HOLD_HORIZON, type Run } from './def.ts';
export { EffectInstance, type InstanceOptions, type MotionOf, type Part, type Place } from './instance.ts';

/** At most this many particles are drawn in a frame (K3b budget). */
export const PARTICLE_BUDGET = 3000;
/**
 * More active instances than this at x4: the dust of sub-emitters and the impacts' pebbles are left out (LOD; 6, not 8:
 * the particles' CPU p95 at x4 with the CPU slowed x4 was 2.1-2.2 ms at 8).
 */
export const LOD_INSTANCES = 6;

/** Textures and meshes of the effects: from the pack's pools, loaded when the scene starts. */
export interface FxAssets {
  /** A particle system's texture by the pool id (null: drawn untextured). */
  texture(id: string): THREE.Texture | null;
  /** A mesh particle's geometry by the pool id (null: the system is not drawn). */
  geometry(id: string): THREE.BufferGeometry | null;
}

interface Batch {
  readonly mesh: THREE.Mesh;
  /** The texture it draws with, null for none: drawn only once its picture arrived. */
  readonly tex: THREE.Texture | null;
  readonly shape: THREE.BufferGeometry;
  geo: THREE.InstancedBufferGeometry;
  capacity: number;
  n: number;
  pos: Float32Array;
  size: Float32Array;
  color: Float32Array;
  uv: Float32Array;
  vel: Float32Array;
}

/** An effect playing in a frame: its instance and the time into it (s). Rows are reused from frame to frame. */
export interface Playing {
  inst: EffectInstance;
  t: number;
  /** Only the particles born between these moments of the effect (s) are drawn (a standing effect that came or went). */
  from?: number;
  to?: number;
}

const QUAD = new THREE.PlaneGeometry(1, 1);

/** A mesh particle's pivot is a share of the mesh's own size. */
function inBounds(pivot: readonly number[], mesh: THREE.BufferGeometry): number[] {
  if (!mesh.boundingBox) mesh.computeBoundingBox();
  const size = (mesh.boundingBox as THREE.Box3).getSize(new THREE.Vector3());
  return [(pivot[0] ?? 0) * size.x, (pivot[1] ?? 0) * size.y, (pivot[2] ?? 0) * size.z];
}
const ATTRS = ['iPos', 'iSize', 'iColor', 'iUv', 'iVel'] as const;
/** Effects drawn over the hand: a triple coming together on a hand card, the burst at the hero's gem. */
const OVER_HAND: ReadonlySet<string> = new Set(['triple.merge', 'end.round.hero']);
/**
 * Effects drawn over the dark of the hero choice and under its cards: the heroes not picked breaking up
 * (`hero.choice.out`; recording 7.85-8.2: bright over the dark table), the banner's purple haze (0:02-7.6).
 */
const OVER_DIM: ReadonlySet<string> = new Set(['hero.choice.out', 'hero.choice.banner.motes']);

/** The layer of an effect's particles; one that covers the numbers is over them. */
function layerOf(def: EffectDef): number {
  if (COVERS(def.key)) return LAYER.cover;
  return OVER_DIM.has(def.key) ? LAYER.effectsOverDim : OVER_HAND.has(def.key) ? LAYER.effectsOverHand : LAYER.effects;
}

export interface FrameStats {
  particles: number;
  instances: number;
  batches: number;
  dropped: number;
  /** Milliseconds the frame's particles took on the CPU (events, instances, motion, attributes). */
  cpu: number;
}

/** The batches of every effect and the frame's writing of their attributes. */
export class ParticleWorld {
  readonly group = new THREE.Group();
  readonly stats: FrameStats = { particles: 0, instances: 0, batches: 0, dropped: 0, cpu: 0 };
  /** Batches by effect, one slot per system (looked up by object, not by a key built in the frame). */
  private readonly byDef = new Map<EffectDef, (Batch | undefined)[]>();
  private readonly batches: Batch[] = [];
  private readonly windows = new Map<EffectDef, THREE.Group>();
  private readonly assets: FxAssets;
  private readonly s = sample();
  private readonly col = new Float32Array(4);
  private readonly w = new Float64Array(3);
  private readonly m = new Float64Array(3);

  constructor(assets: FxAssets) {
    this.assets = assets;
    this.group.name = 'particles';
  }

  /** The particles of an effect that shows them through its window: hidden here, drawn by its offscreen pass. */
  windowOf(def: EffectDef): THREE.Group {
    let g = this.windows.get(def);
    if (!g) {
      this.windows.set(def, (g = new THREE.Group()));
      g.visible = false;
      this.group.add(g);
    }
    return g;
  }

  private slots(def: EffectDef): (Batch | undefined)[] {
    let list = this.byDef.get(def);
    if (!list) this.byDef.set(def, (list = []));
    return list;
  }

  /** The batch of a system, made or grown to at least `capacity` rows. */
  batch(def: EffectDef, si: number, capacity: number): Batch | null {
    if (!def.drawn[si]) return null;
    const slots = this.slots(def);
    let b = slots[si];
    if (b && b.capacity >= capacity) return b;
    if (!b) {
      const sys = def.data.systems[si];
      if (!sys) return null;
      const r = sys.render;
      const mat = def.material(si);
      let shape: THREE.BufferGeometry = QUAD;
      if (r.mode === 4) {
        const g = r.mesh ? this.assets.geometry(r.mesh) : null;
        if (!g) return null;
        shape = g;
      }
      const tex = mat?.tex ? this.assets.texture(mat.tex) : null;
      const look: ParticleLook = { mode: r.mode, align: r.align, maxSize: r.maxSize, stretch: def.systems[si]?.stretch };
      if (def.order) {
        look.frame = frameOf(r.mode, r.align);
        if (r.pivot && r.mode !== 1) look.pivot = r.mode === 4 ? inBounds(r.pivot, shape) : r.pivot;
      }
      const material = mat?.common ? commonParticles(mat, mat.common, (id) => this.assets.texture(id), look) : particleMaterial(mat, tex, look);
      const geo = new THREE.InstancedBufferGeometry();
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = layerOf(def) + (def.order ? def.order[si] ?? 0 : r.order * 100 + si - r.fudge * 0.01);
      mesh.name = `${def.key}#${String(si)}`;
      mesh.visible = false;
      (def.window ? this.windowOf(def) : this.group).add(mesh);
      b = { mesh, tex, shape, geo, capacity: 0, n: 0, pos: new Float32Array(0), size: new Float32Array(0), color: new Float32Array(0), uv: new Float32Array(0), vel: new Float32Array(0) };
      slots[si] = b;
      this.batches.push(b);
    }
    this.grow(b, Math.max(64, capacity, b.capacity * 2));
    return b;
  }

  /** New attribute arrays of `cap` rows on a new geometry (the old one is disposed, freeing its GPU buffers). */
  private grow(b: Batch, cap: number): void {
    const old = b.capacity > 0 ? b.geo : null;
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = b.shape.index;
    geo.setAttribute('position', b.shape.getAttribute('position'));
    geo.setAttribute('uv', b.shape.getAttribute('uv'));
    b.capacity = cap;
    b.pos = new Float32Array(cap * 4);
    b.size = new Float32Array(cap * 4);
    b.color = new Float32Array(cap * 4);
    b.uv = new Float32Array(cap * 4);
    b.vel = new Float32Array(cap * 4);
    const arrays = [b.pos, b.size, b.color, b.uv, b.vel];
    ATTRS.forEach((name, k) => { geo.setAttribute(name, new THREE.InstancedBufferAttribute(arrays[k] as Float32Array, 4).setUsage(THREE.DynamicDrawUsage)); });
    geo.instanceCount = 0;
    b.geo = geo;
    b.mesh.geometry = geo;
    old?.dispose();
  }

  /** The batches of an instance's systems, made or grown now (not in a frame). */
  reserve(inst: EffectInstance): void {
    for (let si = 0; si < inst.parts.length; si++) {
      const p = inst.parts[si];
      if (p) this.batch(inst.def, si, p.b.n);
    }
  }

  /** Every batch of the effects for the warm-up: made, shown with no rows, so their program links now. */
  warm(defs: Iterable<EffectDef>): void {
    for (const def of defs) def.systems.forEach((_, si) => { this.batch(def, si, 64); });
  }

  /**
   * Writes the frame: every playing effect at its time; `lod` leaves out the LOD systems when more than
   * `LOD_INSTANCES` play. At most `PARTICLE_BUDGET` particles.
   */
  frame(list: readonly Playing[], count: number, lod: boolean): void {
    // Rows each batch can need this frame: grown here only when a new largest set of effects plays together.
    for (const b of this.batches) b.n = 0;
    for (let li = 0; li < count; li++) {
      const { inst, t } = list[li] as Playing;
      if (t < 0 || t > inst.until) continue;
      for (let si = 0; si < inst.parts.length; si++) {
        const p = inst.parts[si];
        if (!p) continue;
        const b = this.slots(inst.def)[si] ?? this.batch(inst.def, si, p.b.n);
        if (b) b.n += p.b.n;
      }
    }
    for (const b of this.batches) {
      if (b.n > b.capacity) this.grow(b, Math.max(b.n, b.capacity * 2));
      b.n = 0;
    }
    let total = 0;
    let dropped = 0;
    let active = 0;
    for (let li = 0; li < count; li++) {
      const { inst, t } = list[li] as Playing;
      if (t >= 0 && t <= inst.until) active++;
    }
    const lean = lod && active > LOD_INSTANCES;
    const s = this.s, col = this.col, w = this.w, mo = this.m;
    for (let li = 0; li < count; li++) {
      const { inst, t, from = -Infinity, to = Infinity } = list[li] as Playing;
      if (t < 0 || t > inst.until) continue;
      const def = inst.def;
      const S = inst.scale;
      for (let si = 0; si < inst.parts.length; si++) {
        const part = inst.parts[si];
        if (!part || !def.drawn[si] || (lean && def.lod[si])) continue;
        if (part.tm.hideAt !== null && t >= part.tm.hideAt) continue;
        const b = this.slots(def)[si];
        if (!b || (b.tex !== null && b.tex.version === 0)) continue;
        const sys = part.sys;
        const data = sys.data;
        const r = data.render;
        const uniforms = (b.mesh.material as THREE.ShaderMaterial).uniforms;
        if (uniforms.cTime) uniforms.cTime.value = t;
        const turned = ((uniforms.uFrame?.value ?? 0) as number) !== 0;
        if (turned) inst.basis(r.align === 2 ? part.tm.xf.q : null, uniforms.uBasis?.value as THREE.Matrix3);
        const seed = inst.seedFor(sys);
        // A local-space emitter that moves carries its live particles with it.
        const carried = part.motion && !sys.world ? part.motion(t, mo) : false;
        const pb = part.b;
        for (let i = 0; i < pb.n; i++) {
          const born = pb.born[i] as number;
          const age = (t - born) * sys.speed;
          if (age < 0 || age >= (pb.life[i] as number) || born < from || born >= to) continue;
          // Past the budget a particle is not moved either: it is counted as left out.
          if (total >= PARTICLE_BUDGET || b.n >= b.capacity) {
            dropped++;
            continue;
          }
          if (!advance(sys, part.tm, pb, part.c, i, age, S, seed, s)) continue;
          const k = b.n++;
          total++;
          let x = s.x, y = s.y, z = s.z;
          if (carried) { x += mo[0] as number; y += mo[1] as number; z += mo[2] as number; }
          inst.toWorld(x, y, z, w);
          const n = s.n;
          const pr = pb.r[i] as number;
          const fit = inst.fit;
          let sx = (pb.size[i * 3] as number) * fit, sy = (pb.size[i * 3 + 1] as number) * fit, sz = (pb.size[i * 3 + 2] as number) * fit;
          if (sys.sizeol) {
            const f = mmc(sys.sizeol.x, n, pr);
            sx *= f;
            sy *= sys.sizeol.y ? mmc(sys.sizeol.y, n, pr) : f;
            sz *= f;
          }
          col[0] = pb.col[i * 4] as number; col[1] = pb.col[i * 4 + 1] as number; col[2] = pb.col[i * 4 + 2] as number; col[3] = pb.col[i * 4 + 3] as number;
          if (sys.colol) {
            mmg(sys.colol, n, pr, tmpCol, 0);
            col[0] *= tmpCol[0] as number; col[1] *= tmpCol[1] as number; col[2] *= tmpCol[2] as number; col[3] *= tmpCol[3] as number;
          }
          inst.dirToWorld(s.vx, s.vy, s.vz, tmp3);
          let len = 0;
          if (r.mode === 1) len = sx * r.lengthScale + Math.hypot(s.vx, s.vy, s.vz) * fit * r.velocityScale;
          else if (r.mode === 4) len = sz;
          const o = k * 4;
          b.pos[o] = w[0] as number; b.pos[o + 1] = w[1] as number; b.pos[o + 2] = w[2] as number; b.pos[o + 3] = s.rot;
          b.size[o] = sx; b.size[o + 1] = sy; b.size[o + 2] = len; b.size[o + 3] = (pb.rot[i * 3 + 1] as number) + s.ry + (turned ? 0 : (inst.place.yaw * Math.PI) / 180);
          b.color[o] = col[0]; b.color[o + 1] = col[1]; b.color[o + 2] = col[2]; b.color[o + 3] = col[3];
          b.vel[o] = tmp3[0] as number; b.vel[o + 1] = tmp3[1] as number; b.vel[o + 2] = tmp3[2] as number; b.vel[o + 3] = (pb.rot[i * 3] as number) + s.rx;
          const uv = data.uv;
          if (uv) {
            const frames = uv.tx * uv.ty;
            const f0 = uv.anim === 1 ? (uv.row >= 0 ? uv.row : Math.floor(pr * uv.ty)) * uv.tx : 0;
            const cnt = uv.anim === 1 ? uv.tx : frames;
            const fr = (Math.floor(mmc(sys.sheet?.frame ?? null, n, pr) * cnt * (uv.cycles || 1) + mmc(sys.sheet?.start ?? null, 0, pr)) % cnt + cnt) % cnt + f0;
            const cx = fr % uv.tx, cy = uv.ty - 1 - Math.floor(fr / uv.tx);
            b.uv[o] = cx / uv.tx; b.uv[o + 1] = cy / uv.ty; b.uv[o + 2] = 1 / uv.tx; b.uv[o + 3] = 1 / uv.ty;
          } else {
            b.uv[o] = 0; b.uv[o + 1] = 0; b.uv[o + 2] = 1; b.uv[o + 3] = 1;
          }
        }
      }
    }
    for (const b of this.batches) {
      b.geo.instanceCount = b.n;
      b.mesh.visible = b.n > 0;
      if (b.n === 0) continue;
      for (const name of ATTRS) {
        const a = b.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, b.n * 4);
        a.needsUpdate = true;
      }
    }
    this.stats.particles = total;
    this.stats.instances = active;
    this.stats.batches = this.batches.length;
    this.stats.dropped = dropped;
  }

  /** Shows every batch (no rows) for a program compile, or hides them again. */
  showAll(on: boolean): void {
    for (const b of this.batches) b.mesh.visible = on;
    for (const g of this.windows.values()) g.visible = on;
  }

  dispose(): void {
    for (const b of this.batches) {
      b.geo.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.batches.length = 0;
    this.byDef.clear();
    this.group.clear();
  }
}

const tmp3 = new Float64Array(3);
const tmpCol = new Float32Array(4);
