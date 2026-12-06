// The scene's particle effects (K3b): loads particles.json and the effects' meshes and textures the replay can play,
// keeps an instance per playing event and draws the frame of the playing step (track.ts) through the particle world.
// The scene connects it in one place each: loading (`loadFx`), the view's graph and warm-up, the frame (`draw`).
import * as THREE from 'three';
import type { BgReplay, BgStep } from '@hearthpulse/hpr';
import type { Timeline } from '../choreo.ts';
import { fetchBuffer, fetchJson } from '../fetch.ts';
import type { SceneState } from '../model.ts';
import { inPack } from '../pack.ts';
import { meshGeometry } from '../render/buffers.ts';
import { emitterMesh, type EmitterMesh } from './emit.ts';
import { fxEvents, impactOf, playingAt, type FxAt, type FxEvent, type FxSteps } from './track.ts';
import { withStars, type PoolMaterial } from './stars.ts';
import { readParticles, type ParticlesDoc, type PoolMesh, type PoolTexture } from './types.ts';
import { EffectDef, EffectInstance, ParticleWorld, type FxAssets, type Playing } from './world.ts';

export { fxEvents, playingAt, impactOf } from './track.ts';
export type { FxAt, FxEvent, FxSteps } from './track.ts';
export { EffectDef, EffectInstance, ParticleWorld, PARTICLE_BUDGET, LOD_INSTANCES } from './world.ts';

/** Where the effects play in a frame: the step, ms (x1) into it, the first step of the run played right on to it. */
export interface FxClock {
  readonly step: number;
  readonly t: number;
  readonly from: number;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** particles.json of the pack (manifest `scene.particles.file`), null for a pack built before it. */
export function particlesUrl(manifest: unknown, base: string): string | null {
  if (!isObject(manifest) || !isObject(manifest.scene) || !isObject(manifest.scene.particles)) return null;
  const file = manifest.scene.particles.file;
  return typeof file === 'string' && file !== '' ? inPack(file, base) : null;
}

/**
 * Effects a replay can play, from its steps alone (no snapshots): the table the downloads follow, as `templatesOf`
 * is for the actors. A step kind brings its own; cards bring what their keywords and attacks can show.
 */
export function neededEffects(replay: BgReplay): Set<string> {
  const want = new Set<string>();
  for (const step of replay.steps) {
    const f = step.frame;
    switch (f.kind) {
      case 'Attack':
        if (f.actor) want.add(impactOf(f.actor.attack, f.actor.type === 'HERO')).add(f.actor.side === 'O' ? 'attack.opponent' : 'attack');
        if (f.actor?.poisonous) want.add('poisonous');
        else if (f.actor?.venomous) want.add('poison.bottle');
        break;
      case 'CombatEnd': {
        const amount = f.result === 'WIN' ? f.dealt : f.taken;
        if (amount > 0) want.add(impactOf(amount, true)).add('hero.death').add('end.round.hero');
        break;
      }
      case 'Buy': want.add('coins.buy'); break;
      case 'Sell': want.add('sell'); break;
      case 'Freeze': want.add('freeze').add('frozen'); break;
      case 'Trigger': want.add('trigger'); break;
      default: break;
    }
    for (const c of f.cards) {
      if (c.type !== 'MINION') continue;
      want.add(c.golden ? 'summon.premium' : c.side === 'L' ? 'summon' : 'summon.opponent').add('buff');
      if (c.divineShield) want.add('divine.shield.pop');
      if (c.dying) want.add('death').add('deathrattle');
      if (c.reborn) want.add('reborn');
      if (c.taunt) want.add('taunt');
      if (c.windfury) want.add('windfury.burst');
      if (c.golden && c.zone === 'HAND') want.add('triple.merge');
    }
    for (const ch of step.changes) if (ch.kind === 'die') want.add('death').add('deathrattle');
  }
  return want;
}

/** The scene section's pools the effects use (the kit read the section; no second download). */
export interface FxPools {
  readonly textures: readonly PoolTexture[];
  readonly meshes: readonly PoolMesh[];
  readonly materials: readonly PoolMaterial[];
}

/** The steps as the effects need them: their events and lengths. */
export interface FxStepSource {
  readonly count: number;
  timeline(i: number): Timeline;
  duration(i: number): number;
  readonly replay: { readonly steps: readonly BgStep[] };
}

/** How long the instance of an event is kept once no frame draws it (frames). */
const KEEP_FRAMES = 120;

/** The effects of one scene. */
export class SceneFx {
  readonly world: ParticleWorld;
  readonly defs: ReadonlyMap<string, EffectDef>;
  private readonly instances = new Map<FxEvent, { inst: EffectInstance | null; used: number }>();
  private readonly at: FxAt[] = [];
  private readonly playing: Playing[] = [];
  private steps: FxSteps | null = null;
  private frameNo = 0;

  constructor(defs: ReadonlyMap<string, EffectDef>, assets: FxAssets) {
    this.defs = defs;
    this.world = new ParticleWorld(assets);
  }

  get group(): THREE.Group {
    return this.world.group;
  }

  /** The steps whose events play. */
  bind(src: FxStepSource): void {
    this.steps = {
      count: src.count,
      events: (i) => {
        const step = src.replay.steps[i];
        return step ? fxEvents(src.timeline(i), step, i) : [];
      },
      duration: (i) => src.duration(i),
    };
  }

  /** Every batch of the loaded effects made and shown for the renderer's compile (`showAll(false)` after it). */
  warm(): void {
    this.world.warm(this.defs.values());
    this.world.showAll(true);
  }

  showAll(on: boolean): void {
    this.world.showAll(on);
  }

  /** The instance of an event, built the first time a frame draws it (null for an effect the pack lacks). */
  instance(event: FxEvent): EffectInstance | null {
    let e = this.instances.get(event);
    if (!e) {
      const def = this.defs.get(event.effect);
      const inst = def ? new EffectInstance(def, { run: event.run, seed: event.seed, place: event.place, motion: event.motion, stopAt: event.stopAt }) : null;
      this.instances.set(event, (e = { inst, used: this.frameNo }));
    }
    e.used = this.frameNo;
    return e.inst;
  }

  /** Draws the effects of `clock` over `board`; none for a still step (null). `lod` at x4. */
  draw(clock: FxClock | null, board: SceneState['board'], lod: boolean): void {
    const t0 = performance.now();
    this.frameNo++;
    let n = 0;
    if (clock && this.steps) {
      const m = playingAt(this.steps, clock.step, clock.t, clock.from, board, this.at);
      for (let i = 0; i < m; i++) {
        const a = this.at[i] as FxAt;
        const inst = this.instance(a.event);
        if (!inst || a.t > inst.until) continue;
        const row = this.playing[n];
        if (row) {
          row.inst = inst;
          row.t = a.t;
        } else {
          this.playing.push({ inst, t: a.t });
        }
        n++;
      }
    }
    this.world.frame(this.playing, n, lod);
    if (clock) this.ahead(clock);
    if (this.instances.size > 64 && this.frameNo % 30 === 0) {
      for (const [ev, e] of this.instances) if (this.frameNo - e.used > KEEP_FRAMES) this.instances.delete(ev);
    }
    this.world.stats.cpu = performance.now() - t0;
  }

  /**
   * Builds one instance a frame of what plays next (the step's events still to start, then the next step's), so a
   * frame that shows several new effects does not build them all.
   */
  private ahead(clock: FxClock): void {
    if (!this.steps) return;
    for (const i of [clock.step, clock.step + 1]) {
      if (i >= this.steps.count) return;
      for (const ev of this.steps.events(i)) {
        if ((i === clock.step && ev.start <= clock.t) || this.instances.has(ev)) continue;
        this.instance(ev);
        return;
      }
    }
  }

  dispose(): void {
    this.instances.clear();
    this.world.dispose();
    this.release();
  }

  /** Frees what the loader made (mesh particles' geometry). */
  release: () => void = () => undefined;
}

/** Unity-space geometry of a pool mesh and its emitter (triangles, normals) for mesh-shaped emitters. */
function geometryOf(m: PoolMesh, bytes: ArrayBuffer): { geo: THREE.BufferGeometry; emitter: EmitterMesh } {
  const geo = meshGeometry(m, bytes);
  const pos = geo.getAttribute('position').array as Float32Array;
  const nrm = m.nrm ? (geo.getAttribute('normal').array as Float32Array) : null;
  const idx = geo.index ? (geo.index.array as Uint32Array) : new Uint32Array(0);
  return { geo, emitter: emitterMesh(pos, nrm, idx) };
}

/**
 * Loads the effects `want` names: particles.json, the meshes of their particles and emitters (before the first step:
 * an emitter's shape decides where particles are born) and their textures through `texture` (as they arrive; a system
 * draws once its picture is there). Null when the pack has no particles.json or it cannot be read: the scene plays
 * without particles.
 */
export async function loadFx(
  url: string | null, pools: FxPools | null, base: string, want: ReadonlySet<string>,
  texture: (url: string, clamp: readonly [boolean, boolean]) => THREE.Texture,
): Promise<SceneFx | null> {
  if (!url || !pools) return null;
  let doc: ParticlesDoc;
  try {
    doc = readParticles(await fetchJson<unknown>(url));
  } catch {
    return null;
  }
  const keys = [...want].filter((k) => k in doc.effects);
  const meshIds = new Set<string>();
  for (const k of keys) {
    for (const s of (doc.effects[k] as ParticlesDoc['effects'][string]).systems) {
      if (s.render.mode === 4 && s.render.mesh) meshIds.add(s.render.mesh);
      if (s.shape?.type === 6 && s.shape.mesh) meshIds.add(s.shape.mesh);
    }
  }
  const meshes = new Map(pools.meshes.map((m) => [m.id, m] as const));
  const loaded = new Map<string, { geo: THREE.BufferGeometry; emitter: EmitterMesh }>();
  await Promise.all([...meshIds].map(async (id) => {
    const m = meshes.get(id);
    if (!m) return;
    try {
      loaded.set(id, geometryOf(m, await fetchBuffer(inPack(m.file, base))));
    } catch {
      // A system whose mesh is missing is not drawn; an emitter without one emits from a box.
    }
  }));
  const files = new Map(pools.textures.map((t) => [t.id, t] as const));
  const textures = new Map<string, THREE.Texture | null>();
  const assets: FxAssets = {
    texture: (id) => {
      if (!textures.has(id)) {
        const t = files.get(id);
        textures.set(id, t?.file ? texture(inPack(t.file, base), [t.wrap?.[0] === 1, t.wrap?.[1] === 1]) : null);
      }
      return textures.get(id) ?? null;
    },
    geometry: (id) => loaded.get(id)?.geo ?? null,
  };
  const defs = new Map<string, EffectDef>();
  const materials = new Map(pools.materials.map((m) => [m.id, m] as const));
  for (const k of keys) {
    const data = withStars(doc.effects[k] as ParticlesDoc['effects'][string], materials);
    const def = new EffectDef(k, data, (id) => loaded.get(id)?.emitter ?? null);
    defs.set(k, def);
    def.data.materials.forEach((m) => { if (m?.tex) assets.texture(m.tex); });
  }
  const fx = new SceneFx(defs, assets);
  fx.release = () => { for (const m of loaded.values()) m.geo.dispose(); };
  return fx;
}
