// The scene's particle effects (K3b): loads particles.json and the effects' meshes and textures the replay can play,
// keeps an instance per playing event and draws the frame of the playing step (track.ts) through the particle world.
// The scene connects it in one place each: loading (`loadFx`), the view's graph and warm-up, the frame (`draw`).
import * as THREE from 'three';
import { isDuos, sigilsOf, type BgReplay, type BgStep } from '@hearthpulse/hpr';
import type { Strike, Timeline } from '../choreo.ts';
import { fetchBuffer, fetchJson } from '../fetch.ts';
import type { SceneState } from '../model.ts';
import { goldenCard } from '../snapshot.ts';
import { inPack } from '../pack.ts';
import { meshGeometry } from '../render/buffers.ts';
import { emitterMesh, type EmitterMesh } from './emit.ts';
import { fxEvents, fxTimes, impactOf, playingAt, type FxAt, type FxEvent, type FxSteps, type FxTimes } from './track.ts';
import { withStars, type PoolMaterial } from './stars.ts';
import { readParticles, type ParticlesDoc, type PoolMesh, type PoolTexture } from './types.ts';
import { EffectDef, EffectInstance, ParticleWorld, type FxAssets, type MotionOf, type Playing } from './world.ts';
import { NodeRig, withClipIds, type NodeEffectData, type NodeOp } from './nodes.ts';
import { EffectMeshes, type MeshAssets, type PoolMatDef } from './meshes.ts';
import type { StandingFx, TableMoment } from './standing.ts';
import type { RopeSparks } from './rope.ts';
import type { RopeMoment } from '../constructed/rope.ts';
import { renderToTexture, surfaceColor } from './offscreen.ts';
import { cnClip, cnEffect, CN_MESH_EFFECTS, cnRuns } from './constructed.ts';
import { HEAL_EFFECTS, healEffect, healOf, healSize, labelHeal } from './heal.ts';
import { isSecretBanner, labelSecret, type WordPicture } from './secret-words.ts';
import type { Digits } from '../render/numbers.ts';
import { drawOrder, FINISHER, prepareFinisher, type Finishers } from './finishers.ts';
import { COMMON_FX, commonTextures } from '../render/commonfx.ts';
import type { Clip } from '../screens/clips.ts';

export { fxEvents, fxTimes, playingAt, impactOf, NO_FX_TIMES } from './track.ts';
export type { FxAt, FxEvent, FxSteps, FxTimes } from './track.ts';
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

/** The Duos portal's effects: at rest, green, drawing a card in, giving one out. */
const PORTAL_FX = ['duo.portal', 'duo.portal.green', 'duo.portal.vacuum', 'duo.hand.arrive'] as const;

/**
 * Effects a replay can play, from its steps alone (no snapshots): the table the downloads follow, as `templatesOf`
 * is for the actors. A step kind brings its own; cards bring what their keywords and attacks can show.
 */
export function neededEffects(replay: BgReplay): Set<string> {
  const want = new Set<string>();
  replay.steps.forEach((step, i) => {
    const f = step.frame;
    // The attacker as it stood before the step (the lane's source) and after it: a buff or a venom used up in the
    // step changes which effect plays (QA K3b Q1, review m8).
    const before = f.actor ? replay.steps[i - 1]?.frame.cards.find((c) => c.id === f.actor?.id) : undefined;
    switch (f.kind) {
      case 'Attack':
        for (const a of [before, f.actor]) {
          if (!a) continue;
          want.add(impactOf(a.attack, a.type === 'HERO'));
          if (a.poisonous) want.add('poisonous');
          else if (a.venomous) want.add('poison.bottle');
        }
        break;
      case 'CombatEnd': {
        const amount = f.result === 'WIN' ? f.dealt : f.taken;
        if (amount > 0) want.add(impactOf(amount, true)).add('hero.death').add('end.round.hero');
        break;
      }
      case 'Buy': want.add('coins.buy'); break;
      case 'Sell': want.add('sell').add('coins.sell'); break;
      case 'Freeze': want.add('freeze').add('frozen'); break;
      case 'Trigger': want.add('trigger'); break;
      case 'Play': want.add('hand.summon.out.tier'); break;
      default: break;
    }
    // The hero choice: the heroes not picked break up after Confirm.
    if (f.choice?.kind === 'HERO' && f.choice.options.length > 1) want.add('hero.choice.out');
    for (const c of f.cards) {
      if (c.side === 'L' && c.zone === 'HAND') want.add('hand.summon.tier');
      if (c.type !== 'MINION') continue;
      if (c.side === 'B') want.add('triple.last');
      if (c.frozen) want.add('frozen');
      const golden = goldenCard(c);
      want.add(golden ? 'summon.premium' : c.side === 'L' ? 'summon' : 'summon.opponent').add('buff');
      if (c.divineShield) want.add('divine.shield.pop');
      if (c.dying) want.add('death').add('deathrattle');
      if (c.reborn) want.add('reborn');
      if (c.taunt) want.add('taunt');
      if (c.windfury) want.add('windfury.burst');
      if (golden && c.zone === 'HAND') want.add('triple.merge').add('triple.spawn');
    }
    for (const ch of step.changes) if (ch.kind === 'die') want.add('death').add('deathrattle');
    // The hero choice's banner and its haze.
    if (f.choice?.kind === 'HERO') want.add('hero.choice.banner.motes');
  });
  // The Duos portal (`duos.ts`): the motes over it, a card going in and one coming out.
  if (isDuos(replay)) for (const k of PORTAL_FX) want.add(k);
  // The Deity's sigil: a flash at each of its triggers (P1c, P2k).
  if (sigilsOf(replay.steps).some((list) => list.length > 0)) want.add('hero.deity.action');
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

/** How long the finishers' files are waited for past the particles' (ms): within the scene's own wait for them all. */
const FINISHERS_WAIT_MS = 600;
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
  /** How far back (ms) the frame looks for tails: the longest life of the loaded effects. */
  private readonly carry: number;
  /** What the steps' events take from the effects' FSMs (`hero.death`'s State 3). */
  readonly times: FxTimes;
  /** The effects that show meshes of their own, posed by their ops and clips (the hero's debris, the coin). */
  readonly rigs: ReadonlyMap<string, NodeRig>;
  private readonly meshes = new Map<FxEvent, { m: EffectMeshes; label?: { dispose(): void } | undefined; used: number }>();
  private readonly meshAssets: MeshAssets | null;
  /** The art of a card (the portrait slot of a knocked-out hero's debris); the scene sets it. */
  art: ((cardId: string) => THREE.Texture | null) | null = null;

  /** The figures of a healing's number; the scene sets them. */
  digits: Digits | null = null;

  /** The pack's picture of a string (the words on a secret's banner); the scene sets it. */
  words: ((key: string) => WordPicture | null) | null = null;

  constructor(defs: ReadonlyMap<string, EffectDef>, assets: FxAssets, nodes?: { rigs: ReadonlyMap<string, NodeRig>; assets: MeshAssets }) {
    this.defs = defs;
    this.world = new ParticleWorld(assets);
    this.carry = Math.max(0, ...[...defs.values()].map((d) => d.horizon)) * 1000;
    this.times = fxTimes(defs);
    this.rigs = nodes?.rigs ?? new Map();
    this.meshAssets = nodes?.assets ?? null;
    this.world.group.add(this.nodeGroup);
  }

  /** The finishers loaded: the strike of each step that ends a combat with one (`fx/finishers.ts`). */
  strikes: ReadonlyMap<number, Strike> = new Map();
  /** The paths of a finisher's emitters, moved by its clips. */
  motions: ReadonlyMap<string, MotionOf> = new Map();

  /** The effects' meshes, under the particles' group. */
  private readonly nodeGroup = new THREE.Group();

  /** The meshes of an event, made the first time a frame draws it. */
  private meshesOf(event: FxEvent): EffectMeshes | null {
    const rig = (event.run && this.rigs.get(`${event.effect}#${event.run}`)) || this.rigs.get(event.effect);
    if (!rig || !this.meshAssets) return null;
    let e = this.meshes.get(event);
    if (!e) {
      e = { m: new EffectMeshes(rig, this.meshAssets, event.tokenOnly), used: this.frameNo };
      if (healOf(event) > 0 && this.digits) e.label = labelHeal(e.m, event, this.digits);
      else if (this.words && isSecretBanner(event.effect)) e.label = labelSecret(e.m, this.words) ?? undefined;
      this.nodeGroup.add(e.m.group);
      this.meshes.set(event, e);
    }
    e.used = this.frameNo;
    return e.m;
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
        return step ? fxEvents(src.timeline(i), step, i, this.times) : [];
      },
      duration: (i) => src.duration(i),
      board: (i) => src.timeline(i).next.board,
      object: (i, key) => src.timeline(i).next.objects[key],
    };
  }

  /**
   * Steps whose events come from `events` (a Constructed game on P2l's table, P4t: `constructed/fx.ts`), with their
   * timelines and lengths.
   */
  bindEvents(src: Pick<FxStepSource, 'count' | 'timeline' | 'duration'>, events: (i: number) => readonly FxEvent[]): void {
    this.steps = {
      count: src.count,
      events,
      duration: (i) => src.duration(i),
      board: (i) => src.timeline(i).next.board,
      object: (i, key) => src.timeline(i).next.objects[key],
    };
  }

  /** Every batch of the loaded effects made and shown for the renderer's compile (`showAll(false)` after it). */
  warm(): void {
    this.world.warm(this.defs.values());
    this.world.showAll(true);
    if (!this.meshAssets) return;
    for (const rig of this.rigs.values()) {
      const m = new EffectMeshes(rig, this.meshAssets);
      m.showAll();
      this.warming.push(m);
      this.nodeGroup.add(m.group);
    }
  }

  /**
   * The meshes made for the warm-up compile: out of the graph once it is done, their materials kept until the scene's
   * end, so a program no other material uses (the cracks' `AdditivePower`) never links again while a step plays (P4i).
   */
  private warming: EffectMeshes[] = [];

  showAll(on: boolean): void {
    this.world.showAll(on);
    if (!on) for (const m of this.warming) m.group.removeFromParent();
  }

  /** The instance of an event, built the first time a frame draws it (null for an effect the pack lacks). */
  instance(event: FxEvent): EffectInstance | null {
    // Both triple.merge emitters belong to NewCardRoot. Other copies carry only their token meshes.
    if (event.tokenOnly) return null;
    let e = this.instances.get(event);
    if (!e) {
      const def = this.defs.get(event.effect);
      const inst = def ? new EffectInstance(def, { run: event.run, seed: event.seed, place: def.placeOn(event.place), motion: event.motion ?? this.motions.get(event.effect), stopAt: event.stopAt }) : null;
      this.instances.set(event, (e = { inst, used: this.frameNo }));
    }
    e.used = this.frameNo;
    return e.inst;
  }

  /** What loops for as long as it stands on the table; the scene sets it. */
  standing: StandingFx | null = null;

  /** The sparks of the turn's rope; the scene sets it. */
  rope: RopeSparks | null = null;

  /**
   * Draws the effects of `clock` over the board of `state`; none for a still step (null). `lod` at x4. `table`: the moment
   * of the game for what stands on it (`standing`), `rope`: the turn's rope (`rope`), null without them.
   */
  draw(
    clock: FxClock | null, state: Pick<SceneState, 'board' | 'objects'>, lod: boolean, table: TableMoment | null = null, rope: RopeMoment | null = null,
  ): void {
    const { board } = state;
    const t0 = performance.now();
    this.frameNo++;
    let n = 0;
    this.atCount = 0;
    if (clock && this.steps) {
      const m = playingAt(this.steps, clock.step, clock.t, clock.from, board, this.at, this.carry);
      this.atCount = m;
      for (let i = 0; i < m; i++) {
        const a = this.at[i] as FxAt;
        const inst = this.instance(a.event);
        if (!inst || a.t > inst.until) continue;
        const row = this.playing[n];
        if (row) {
          row.inst = inst;
          row.t = a.t;
          row.from = -Infinity;
          row.to = Infinity;
        } else {
          this.playing.push({ inst, t: a.t });
        }
        n++;
      }
    }
    if (table && this.standing) n = this.standing.fill(this.playing, n, state, table);
    if (this.rope) n = this.rope.fill(this.playing, n, rope);
    this.world.frame(this.playing, n, lod);
    this.drawMeshes(clock && this.steps ? this.at : null, clock ? this.atCount : 0);
    if (this.instances.size > 64 && this.frameNo % 30 === 0) {
      for (const [ev, e] of this.instances) if (this.frameNo - e.used > KEEP_FRAMES) this.instances.delete(ev);
    }
    if (this.meshes.size > 0 && this.frameNo % 30 === 0) {
      for (const [ev, e] of this.meshes) {
        if (this.frameNo - e.used <= KEEP_FRAMES) continue;
        e.label?.dispose();
        e.m.dispose();
        this.meshes.delete(ev);
      }
    }
    this.world.stats.cpu = performance.now() - t0;
  }

  /** How many rows of `at` the last frame filled. */
  private atCount = 0;

  /** The effects playing in the frame drawn last: the first `count` of `effects`. */
  get now(): { effects: readonly FxAt[]; count: number } {
    return { effects: this.at, count: this.atCount };
  }

  /** The meshes of the effects playing in the frame (`rows`, `n` of them); the others hidden. */
  private drawMeshes(rows: readonly FxAt[] | null, n: number): void {
    for (const e of this.meshes.values()) e.m.group.visible = false;
    if (!rows || this.rigs.size === 0) return;
    for (let i = 0; i < n; i++) {
      const a = rows[i] as FxAt;
      const m = this.meshesOf(a.event);
      if (!m) continue;
      const card = a.event.cardId;
      const place = this.defs.get(a.event.effect)?.placeOn(a.event.place) ?? a.event.place;
      m.frame(a.t, healOf(a.event) > 0 ? { ...place, scale: place.scale * healSize(a.event, a.t) } : place, card && this.art ? this.art(card) : null, a.event.seed, a.event.meshMotion);
    }
  }

  /**
   * Before the scene is drawn: the render textures of the effects playing in this frame (the frost nova's wipe), each
   * drawn by its own camera into its own target.
   */
  prerender(renderer: THREE.WebGLRenderer): void {
    for (const e of this.meshes.values()) if (e.m.group.visible && e.m.off?.active === true) e.m.off.render(renderer);
  }

  /**
   * Outside the frames (the scene calls it when a step starts, in idle time): the events and instances of step `i` and
   * the next one, so no frame builds them (review m5).
   */
  prepare(i: number): void {
    if (!this.steps) return;
    for (let k = i; k <= i + 1 && k < this.steps.count; k++) {
      for (const ev of this.steps.events(k)) {
        const e = this.instance(ev);
        if (e) this.world.reserve(e);
        // The event's meshes too (their materials): no frame makes them.
        const m = this.meshesOf(ev);
        if (m) m.group.visible = false;
      }
      const sparks = this.rope?.ready(k);
      if (sparks) this.world.reserve(sparks);
    }
  }

  dispose(): void {
    this.instances.clear();
    for (const e of this.meshes.values()) {
      e.label?.dispose();
      e.m.dispose();
    }
    this.meshes.clear();
    for (const m of this.warming) m.dispose();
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

/** particles.json read (started with the kit, not after it: review m4); null for a pack without it. */
export async function fetchParticles(url: string | null): Promise<ParticlesDoc | null> {
  return url ? readParticles(await fetchJson<unknown>(url)) : null;
}

/**
 * Loads the effects `want` names from the read document: their meshes before the first step (an emitter's shape
 * decides where particles are born), their textures as they arrive. Null for a pack without particles.json.
 */
export async function loadFx(
  docLoad: Promise<ParticlesDoc | null>, pools: FxPools | null, base: string, want: ReadonlySet<string>,
  texture: (url: string, clamp: readonly [boolean, boolean]) => THREE.Texture,
  clipIndex: string | null = null,
  battlegrounds = false,
  finisherLoad: Promise<Finishers | null> | null = null,
): Promise<SceneFx | null> {
  const read = await docLoad;
  if (!read || !pools) return null;
  // The finishers' files come beside the particles; late or broken, the heroes lunge as ever.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finishers = finisherLoad && await Promise.race([
    finisherLoad.catch(() => null), new Promise<null>((r) => { timer = setTimeout(() => { r(null); }, FINISHERS_WAIT_MS); }),
  ]);
  clearTimeout(timer);
  const motions = new Map<string, MotionOf>();
  const inline = new Map<string, Clip>();
  const added: Record<string, ParticlesDoc['effects'][string]> = {};
  for (const d of finishers?.docs ?? []) {
    const { effect, motion } = prepareFinisher(d);
    added[FINISHER + d.name] = effect;
    if (motion) motions.set(FINISHER + d.name, motion);
    for (const [id, c] of d.clips) inline.set(id, c);
    pools = { textures: [...pools.textures, ...d.textures], meshes: [...pools.meshes, ...d.meshes], materials: [...pools.materials, ...d.materials] };
  }
  const heals = HEAL_EFFECTS.filter((k) => want.has(k));
  const own = Object.fromEntries(heals.map((k) => [k, healEffect(k) as unknown as ParticlesDoc['effects'][string]]));
  if (!battlegrounds) for (const k of want) if (read.effects[k]) own[k] = cnEffect(k, read.effects[k]);
  const doc: ParticlesDoc = { ...read, effects: { ...read.effects, ...added, ...own } };
  const keys = [...[...want].filter((k) => k in read.effects), ...Object.keys(added)];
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
    const def = new EffectDef(k, data, (id) => loaded.get(id)?.emitter ?? null, battlegrounds);
    defs.set(k, def);
    if (k in added) def.order = drawOrder(data, materials).systems;
    def.data.materials.forEach((m) => { for (const id of m?.common ? commonTextures(m.common) : m?.tex ? [m.tex] : []) assets.texture(id); });
  }
  const nodes = await loadNodes(doc, [...keys, ...heals], pools, base, meshes, loaded, texture, clipIndex, battlegrounds, inline);
  const fx = new SceneFx(defs, assets, nodes);
  if (finishers) fx.strikes = finishers.strikes;
  fx.motions = motions;
  fx.release = () => {
    for (const m of loaded.values()) m.geo.dispose();
    for (const g of nodes.geometries) g.dispose();
  };
  return fx;
}

/**
 * Effects whose meshes the scene draws (the others' meshes are not drawn: their particles stand for them); the coin of
 * a purchase flies as the recording shows (34.85 -> 35.2), the same mesh as a sale's; a freeze's frost nova sweeps the
 * table in a great blue ring (60.97-61.4, P4i). The opponent's hero knocked out on P2l's table (`std.hero.win`) breaks
 * into the same debris as `hero.death`, on its own crater; its cracks and debris take `hero.death`'s calibrations.
 */
const MESH_EFFECTS: ReadonlySet<string> = new Set(['hero.death', 'std.hero.win', 'coins.sell', 'coins.buy', 'freeze', 'triple.merge', 'triple.spawn',
  'hand.summon.tier', 'hand.summon.out.tier', 'windfury.burst', 'duo.hand.arrive']);
/**
 * Nodes the recording shows past their data's hiding (s): a knocked-out hero's cracks still lie over its portrait's
 * first two frames in pieces (880.233-880.25: the white lines over the breaking portrait, gone in 880.267; QA P4l
 * "4-cracks-fine": one frame of the whole portrait between the cracks and the debris without them; калибровка по видео,
 * P4m).
 */
const HELD: Readonly<Record<string, Readonly<Record<string, number>>>> = { 'hero.death': { FX_CrackQuad: 0.034 }, 'std.hero.win': { FX_CrackQuad: 0.034 } };
/**
 * Clips the recording shows ahead of their op (s): the debris of a knocked-out hero have broken apart along the cracks
 * in their first frame (880.233: gaps of the plate between them; 880.283 as our 0.083 s of `HeroExplode`; калибровка
 * по видео, P4m).
 */
const LEAD: Readonly<Record<string, Readonly<Record<string, number>>>> = { 'hero.death': { HeroBombDebris: 0.033 }, 'std.hero.win': { HeroBombDebris: 0.033 } };

/** `ops` with the anim ops of `LEAD[key]`'s nodes started that much earlier (their show ops stay). */
function leadOps(ops: readonly NodeOp[], lead: Readonly<Record<string, number>> | undefined): readonly NodeOp[] {
  if (!lead) return ops;
  return ops.map((o) => {
    const name = o.node?.split('/').pop() ?? '';
    const s = o.op === 'anim' ? lead[name] : undefined;
    return s ? { ...o, t: o.t - s } : o;
  });
}
const RENDERED: readonly RegExp[] = [/\/Root\/Offscreen\//, /\/PlaySurface_FullUV_Alpha_\w+$/];

/**
 * The meshes of the effects of `MESH_EFFECTS` among `keys`: their rigs, the clips their ops play (the effect's file of
 * `scene/clips/`, through the clip index) and the pool meshes they draw.
 */
async function loadNodes(
  doc: ParticlesDoc, keys: readonly string[], pools: FxPools, base: string, meshes: ReadonlyMap<string, PoolMesh>,
  particleMeshes: ReadonlyMap<string, { geo: THREE.BufferGeometry }>, texture: (url: string, clamp: readonly [boolean, boolean]) => THREE.Texture,
  clipIndex: string | null,
  battlegrounds: boolean,
  inline: ReadonlyMap<string, Clip>,
): Promise<{ rigs: Map<string, NodeRig>; assets: MeshAssets; geometries: THREE.BufferGeometry[] }> {
  const datas = keys.filter((k) => MESH_EFFECTS.has(k) || HEAL_EFFECTS.includes(k) || (!battlegrounds && CN_MESH_EFFECTS.has(k)) || k.startsWith(FINISHER)).map((k) => [k, doc.effects[k] as NodeEffectData] as const)
    .filter(([, d]) => (d.nodes?.length ?? 0) > 0);
  // A finisher's file carries its own clips.
  const clips = new Map<string, Clip>(inline);
  // The runs of a Constructed effect have rigs of their own.
  const runsOf = battlegrounds ? () => [] : cnRuns;
  const wanted = new Set(datas.flatMap(([k, d]) => [...withClipIds((d.ops ?? []) as readonly NodeOp[], d), ...runsOf(k, d).flatMap(([, ops]) => ops)].map((o) => o.clip).filter((c): c is string => typeof c === 'string' && !inline.has(c))));
  if (wanted.size > 0 && clipIndex) {
    try {
      const index = await fetchJson<unknown>(clipIndex);
      const instances = isObject(index) && isObject(index.instances) ? index.instances : {};
      const files = new Set<string>();
      for (const [k] of datas) {
        const entry = instances[`effects.${k}`];
        if (isObject(entry) && typeof entry.file === 'string') files.add(inPack(entry.file, base));
      }
      for (const file of await Promise.all([...files].map((f) => fetchJson<unknown>(f)))) {
        const list = isObject(file) && isObject(file.clips) ? file.clips : {};
        for (const id of wanted) {
          const c = list[id];
          if (isObject(c) && Array.isArray(c.curves)) clips.set(id, battlegrounds ? c as unknown as Clip : cnClip(c as unknown as Clip));
        }
      }
    } catch {
      // The meshes of a clip that did not load are left out below.
    }
  }
  const rigs = new Map<string, NodeRig>();
  for (const [k, d] of datas) {
    // A clip that did not load leaves its node in its rest pose: the debris of a knocked-out hero would stand there as
    // the whole hero (review P4h M2). Its meshes are not drawn then.
    const still = withClipIds((d.ops ?? []) as readonly NodeOp[], d)
      .filter((o) => o.op === 'anim' && o.node && !(o.clip && clips.has(o.clip))).map((o) => o.node as string);
    const ops = withClipIds((d.ops ?? []), d);
    // The end of the clips on what it renders into a texture: its surface shows until then.
    const ends = (object: string): number => Math.max(0, ...ops.filter((o) => o.op === 'anim' && o.node?.startsWith(object) && o.clip && clips.has(o.clip))
      .map((o) => o.t + (clips.get(o.clip as string)?.length ?? 0)));
    const behaviours = (d as { behaviours?: unknown }).behaviours;
    const probe = renderToTexture(behaviours, 0);
    const rtt = probe ? renderToTexture(behaviours, ends(probe.object), surfaceColor(ops)) : null;
    // Keep the Constructed socket. Only BG draws the crater over its back plate.
    const nodes = (d.nodes ?? []).filter((n) => (battlegrounds || !n.path.endsWith('/EndGame_CraterPlayer'))
      && (rtt !== null || !RENDERED.some((r) => r.test(n.path)))
      && !still.some((s) => n.path === s || n.path.startsWith(`${s}/`)));
    if (k.startsWith(FINISHER)) {
      // The copy of a hero some prefabs carry (`TokenRoot`) is the artist's stand-in: never shown.
      const rig = new NodeRig({ ...d, nodes: nodes.filter((n) => !n.path.includes('/TokenRoot/')) }, clips, ops, true);
      rig.order = drawOrder({ ...d, nodes: rig.nodes }, new Map((pools.materials as unknown as readonly PoolMatDef[]).map((m) => [m.id, m] as const))).nodes;
      rigs.set(k, rig);
      continue;
    }
    if (nodes.length > 0) {
      if (k === 'triple.merge') {
        // The root's authored CenterPoint is in world space. The timeline already moves the effect with the card.
        const merge = (run: readonly NodeOp[]): NodeRig => new NodeRig({ ...d, nodes }, clips,
          run.filter((o) => o.op !== 'position' || o.node !== d.root));
        rigs.set(k, merge(ops));
        if (d.variants?.hand?.ops) rigs.set(k + '#hand', merge(d.variants.hand.ops));
        continue;
      }
      const rig = new NodeRig({ ...d, nodes }, clips, leadOps(ops, LEAD[k]), true);
      rig.rtt = rtt;
      for (const [name, s] of Object.entries(HELD[k] ?? {})) rig.hold(name, s);
      rigs.set(k, rig);
      for (const [name, list] of runsOf(k, d)) rigs.set(`${k}#${name}`, new NodeRig({ ...d, nodes }, clips, list, true));
    }
  }
  const ids = new Set<string>();
  for (const rig of rigs.values()) for (const n of rig.nodes) if (!particleMeshes.has(n.mesh)) ids.add(n.mesh);
  const geos = new Map<string, THREE.BufferGeometry>();
  await Promise.all([...ids].map(async (id) => {
    const m = meshes.get(id);
    if (!m) return;
    try {
      geos.set(id, meshGeometry(m, await fetchBuffer(inPack(m.file, base))));
    } catch {
      // A mesh that does not load is not drawn.
    }
  }));
  const files = new Map(pools.textures.map((t) => [t.id, t] as const));
  const mats = new Map((pools.materials as unknown as readonly PoolMatDef[]).map((m) => [m.id, m] as const));
  const assets: MeshAssets = {
    geometry: (id) => geos.get(id) ?? particleMeshes.get(id)?.geo ?? null,
    material: (id) => mats.get(id),
    slot: (id) => {
      const t = files.get(id);
      return t?.file ? { url: inPack(t.file, base), clamp: [t.wrap?.[0] === 1, t.wrap?.[1] === 1] } : null;
    },
    texture: (ref) => texture(ref.url, ref.clamp),
  };
  // Their textures named now, as the particles' are: a played step waits for them with the effects' group (P4g,
  // `waiting`), not only once a mesh is made.
  for (const rig of rigs.values()) {
    for (const n of rig.nodes) {
      for (const id of n.mats) {
        const mat = id ? mats.get(id) : undefined;
        for (const tex of mat?.shader === COMMON_FX ? commonTextures(mat) : Object.values(mat?.tex ?? {}).map((ref) => ref?.tex)) {
          const s = tex ? assets.slot(tex) : null;
          if (s) texture(s.url, s.clamp);
        }
      }
    }
  }
  return { rigs, assets, geometries: [...geos.values()] };
}
