// The finishers of a Battlegrounds combat (docs/finishers.md): which of the pack's effects a hero ends a combat with.
// `scene/finishers/index.json` names, for each finisher the pack has, its small and large effect of either side; the
// replay names the finisher of each turn (`finishersOf`). A replay without the field, a finisher the pack lacks and an
// older pack give no strike: the hero lunges as ever.
import * as THREE from 'three';
import { finishersOf, type BgReplay } from '@hearthpulse/hpr';
import type { Strike } from '../choreo.ts';
import { fetchJson } from '../fetch.ts';
import { inPack } from '../pack.ts';
import type { Clip } from '../screens/clips.ts';
import type { PoolMatDef } from './meshes.ts';
import { COMMON_FX } from '../render/commonfx.ts';
import type { Jolt } from '../render/shake.ts';
import type { MotionOf } from './world.ts';
import { STEP, type Motion } from './emit.ts';
import { NodeRig, type NodeEffectData, type NodeTransform } from './nodes.ts';
import type { PoolMaterial } from './stars.ts';
import { readParticles, type EffectData, type PoolMesh, type PoolTexture, type Pose } from './types.ts';

/** The effects of one finisher by the names of their files; a rare one has no large ones. */
export interface Finisher {
  /** The usual sparks of a hero's hit show on its target too (`ShowImpactEffects`). */
  readonly impact: boolean;
  readonly small?: string;
  readonly smallOpponent?: string;
  readonly large?: string;
  readonly largeOpponent?: string;
}

export interface FinisherIndex {
  /** From this damage on the large effect plays. */
  readonly largeFrom: number;
  readonly finishers: ReadonlyMap<number, Finisher>;
  /** The file of each effect in the pack. */
  readonly files: ReadonlyMap<string, string>;
}

/** An effect's file: the effect as particles.json has one, with the pools and clips it uses. */
export interface FinisherDoc {
  readonly name: string;
  /** From its start to the damage, s. */
  readonly damageAt: number;
  /** The camera's shakes of its Timeline (`CameraShaker2Track`). */
  readonly shakes: readonly Jolt[];
  readonly effect: EffectData & NodeEffectData;
  readonly meshes: readonly PoolMesh[];
  readonly textures: readonly PoolTexture[];
  readonly materials: readonly (PoolMaterial & PoolMatDef)[];
  readonly clips: ReadonlyMap<string, Clip>;
}

/** The effects a replay's combats end with: their files read, and the strike of each step that has one. */
export interface Finishers {
  readonly docs: readonly FinisherDoc[];
  readonly strikes: ReadonlyMap<number, Strike>;
}

const VERSION = 1;
/** The key of a finisher's effect among the loaded ones. */
export const FINISHER = 'finisher.';
/** The track of a Timeline that shakes the camera. */
const SHAKER = 'CameraShaker2Track';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const isName = (v: unknown): v is string => typeof v === 'string' && /^\w+$/.test(v);

/** The index of the pack's finishers (manifest `scene.finishers.file`), null for a pack built before it. */
export function finishersUrl(manifest: unknown, base: string): string | null {
  if (!isObject(manifest) || !isObject(manifest.scene) || !isObject(manifest.scene.finishers)) return null;
  const file = manifest.scene.finishers.file;
  return typeof file === 'string' && file !== '' ? inPack(file, base) : null;
}

/** `index.json` as read; null for another version. An entry of another form is left out. */
export function readIndex(raw: unknown): FinisherIndex | null {
  if (!isObject(raw) || raw.version !== VERSION || typeof raw.largeFrom !== 'number' || !isObject(raw.finishers) || !isObject(raw.effects)) return null;
  const files = new Map<string, string>();
  for (const [name, e] of Object.entries(raw.effects)) if (isName(name) && isObject(e) && typeof e.file === 'string') files.set(name, e.file);
  const finishers = new Map<number, Finisher>();
  for (const [id, f] of Object.entries(raw.finishers)) {
    if (!isObject(f)) continue;
    const named = (k: string): string | undefined => { const v = f[k]; return isName(v) && files.has(v) ? v : undefined; };
    const small = named('small'), smallOpponent = named('smallOpponent'), large = named('large'), largeOpponent = named('largeOpponent');
    finishers.set(Number(id), {
      impact: f.impact === true,
      ...(small && { small }), ...(smallOpponent && { smallOpponent }), ...(large && { large }), ...(largeOpponent && { largeOpponent }),
    });
  }
  return { largeFrom: raw.largeFrom, finishers, files };
}

/** The effect a finisher plays for `damage` dealt by our side or the opponent's; undefined when the pack lacks it. */
export function effectOf(index: FinisherIndex, id: number, ours: boolean, damage: number): string | undefined {
  const f = index.finishers.get(id);
  if (!f) return undefined;
  const small = ours ? f.small : f.smallOpponent;
  return damage >= index.largeFrom ? (ours ? f.large : f.largeOpponent) ?? small : small;
}

/** The steps whose combat a finisher of the pack ends: the step, its effect, the usual sparks. */
export function endings(replay: BgReplay, index: FinisherIndex): { step: number; effect: string; impact: boolean }[] {
  const ids = finishersOf(replay);
  const out: { step: number; effect: string; impact: boolean }[] = [];
  if (ids.size === 0) return out;
  replay.steps.forEach(({ frame }, step) => {
    if (frame.kind !== 'CombatEnd') return;
    const ours = frame.result === 'WIN';
    const damage = ours ? frame.dealt : frame.result === 'LOSS' ? frame.taken : 0;
    const id = ids.get(frame.turn);
    if (damage <= 0 || id === undefined) return;
    const effect = effectOf(index, id, ours, damage);
    if (effect) out.push({ step, effect, impact: index.finishers.get(id)?.impact === true });
  });
  return out;
}

/**
 * The camera's shakes among a file's `cues`. The pack leaves their `m_IntensityCurve` out (`…`): evenly down to 0, as
 * the FSMs' shakes die away.
 */
function shakesOf(cues: unknown): Jolt[] {
  const out: Jolt[] = [];
  for (const c of Array.isArray(cues) ? cues : []) {
    if (!isObject(c) || c.track !== SHAKER || typeof c.t !== 'number' || typeof c.duration !== 'number' || !(c.duration > 0)) continue;
    const template = isObject(c.fields) ? c.fields.template : null;
    if (!isObject(template) || !isObject(template.m_Amount)) continue;
    const { x, y, z } = template.m_Amount;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') continue;
    const interval = template.m_interval;
    out.push({ at: c.t, time: c.duration, camera: [x, y, z], minions: 0, ...(typeof interval === 'number' && interval > 0 && { interval }) });
  }
  return out;
}

/** An effect's file checked for what the runtime relies on. */
export function readFinisher(name: string, raw: unknown): FinisherDoc {
  if (!isObject(raw) || raw.version !== VERSION || typeof raw.damageAt !== 'number' || !(raw.damageAt >= 0 && raw.damageAt < 30)) {
    throw new Error(`finisher ${name}: not version ${String(VERSION)}`);
  }
  const doc = readParticles({ version: 1, effects: { [name]: raw.effect } });
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.filter(isObject) : []);
  const clips = new Map<string, Clip>();
  for (const [id, c] of Object.entries(isObject(raw.clips) ? raw.clips : {})) if (isObject(c) && Array.isArray(c.curves)) clips.set(id, c as unknown as Clip);
  return {
    name, damageAt: raw.damageAt, shakes: shakesOf(raw.cues), effect: doc.effects[name] as EffectData & NodeEffectData,
    meshes: list(raw.meshes) as PoolMesh[], textures: list(raw.textures) as PoolTexture[], materials: list(raw.materials) as FinisherDoc['materials'], clips,
  };
}

/** The turn of a prefab's root about Y (degrees): the spell is made at the hero's place with the prefab's own turn. */
function yawOf(e: NodeEffectData): number {
  const r = (e.transforms[0] as { r?: readonly number[] } | undefined)?.r;
  return r ? (2 * Math.atan2(r[1] ?? 0, r[3] ?? 1) * 180) / Math.PI : 0;
}

/**
 * The finishers `replay` needs from the pack at `base`. An effect that does not load has no strike; null for a pack
 * without finishers and a replay without any of them.
 */
export async function loadFinishers(url: string | null, base: string, replay: BgReplay): Promise<Finishers | null> {
  if (!url || finishersOf(replay).size === 0) return null;
  const index = readIndex(await fetchJson<unknown>(url));
  if (!index) return null;
  const steps = endings(replay, index);
  const docs = new Map<string, FinisherDoc>();
  await Promise.all([...new Set(steps.map((s) => s.effect))].map(async (name) => {
    try {
      docs.set(name, readFinisher(name, await fetchJson<unknown>(inPack(index.files.get(name) as string, base))));
    } catch {
      // Without its file the combats it ends keep the usual strike.
    }
  }));
  const strikes = new Map<number, Strike>();
  for (const s of steps) {
    const doc = docs.get(s.effect);
    if (doc) strikes.set(s.step, { effect: FINISHER + s.effect, yaw: yawOf(doc.effect), damageAt: doc.damageAt * 1000, impact: s.impact, shakes: doc.shakes });
  }
  return strikes.size > 0 ? { docs: [...docs.values()], strikes } : null;
}

/** The pose of a system at column-major `m` in the effect root's space (its scale `root` taken off); null when flat. */
function poseOf(m: Float64Array, o: number, root: readonly number[]): Pose | null {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  new THREE.Matrix4().fromArray(m, o).decompose(p, q, s);
  if ([...s.toArray(), ...root].some((v) => !(Math.abs(v) > 1e-4))) return null;
  return { p: p.toArray().map((v, k) => v / (root[k] as number)), q: q.toArray(), s: s.toArray().map((v, k) => v / (root[k] as number)) };
}

/**
 * A finisher's effect as the particles play it: each system its clips move stands where they have it when it starts,
 * and follows them from there (`motion`; the place only: a turn or a growth on the way is not followed); the systems of
 * `FX/CommonFX` get their pool material.
 */
export function prepareFinisher(doc: FinisherDoc): { effect: FinisherDoc['effect']; motion: MotionOf | null } {
  const e = doc.effect;
  const pool = new Map(doc.materials.map((m) => [m.id, m] as const));
  const materials = e.materials.map((m) => {
    const common = m?.shader === COMMON_FX ? pool.get(m.id) : undefined;
    return m && common ? { ...m, common } : m;
  });
  const rig = new NodeRig({ ...e, nodes: [] }, doc.clips);
  const moved = rig.moved();
  const tr = e.transforms as unknown as readonly NodeTransform[];
  const follows = (t: number): boolean => { for (let k = t; k >= 0; k = tr[k]?.parent ?? -1) if (moved.has(k)) return true; return false; };
  const carried = e.systems.map((s) => typeof s.t === 'number' && s.playAt !== null && follows(s.t));
  if (!carried.some(Boolean)) return { effect: { ...e, materials }, motion: null };
  const root = tr[0]?.s ?? [1, 1, 1];
  const world = new Float64Array(tr.length * 16);
  const none = new Uint8Array(0);
  const systems = e.systems.map((s, si) => {
    if (!carried[si]) return s;
    rig.pose(s.playAt as number, world, none);
    const xf = poseOf(world, (s.t as number) * 16, root);
    return xf ? { ...s, xf } : s;
  });
  // Where each stands on the grid until the last of them is gone.
  const n = Math.ceil(Math.max(...systems.map((s, si) => (carried[si] ? s.hideAt ?? s.stopAt ?? doc.effect.length : 0))) / STEP) + 2;
  const paths = new Map<number, Float64Array>();
  carried.forEach((on, si) => { if (on) paths.set(si, new Float64Array(n * 3)); });
  for (let i = 0; i < n; i++) {
    rig.pose(i * STEP, world, none);
    for (const [si, path] of paths) {
      const s = systems[si] as (typeof systems)[number];
      for (let k = 0; k < 3; k++) path[i * 3 + k] = (world[(s.t as number) * 16 + 12 + k] ?? 0) - (s.xf.p[k] ?? 0) * (root[k] ?? 1);
    }
  }
  const motions = new Map([...paths].map(([si, path]) => [si, ((t, out) => {
    const f = Math.min(Math.max(t / STEP, 0), n - 1);
    const i = Math.min(Math.floor(f), n - 2);
    for (let k = 0; k < 3; k++) out[k] = (path[i * 3 + k] as number) + ((path[(i + 1) * 3 + k] as number) - (path[i * 3 + k] as number)) * (f - i);
    return true;
  }) satisfies Motion] as const));
  return { effect: { ...e, materials, systems }, motion: (si) => motions.get(si) ?? null };
}

/**
 * The draw order of an effect's systems and meshes among each other, as Unity sorts transparent renderers: the sorting
 * layer and order, then the material's queue; what is left (the distance in the client) by the prefab's own order.
 */
export function drawOrder(e: NodeEffectData, materials: ReadonlyMap<string, PoolMatDef>): { systems: number[]; nodes: number[] } {
  const queue = (id: string | null | undefined): number => { const q = id ? materials.get(id)?.queue ?? -1 : -1; return q > 0 ? q : 3000; };
  const rows = [
    ...e.systems.map((s, i) => ({ i, node: false, key: [s.render.layer ?? 0, s.render.order, queue(e.materials[s.render.mat]?.id), -s.render.fudge, s.t ?? 0] })),
    ...(e.nodes ?? []).map((n, i) => ({ i, node: true, key: [(n).sort?.[0] ?? 0, n.sort?.[1] ?? 0, queue(n.mats[0]), 0, n.t] })),
  ];
  rows.sort((a, b) => { for (let k = 0; k < a.key.length; k++) { const d = (a.key[k] as number) - (b.key[k] as number); if (d !== 0) return d; } return 0; });
  const out = { systems: e.systems.map(() => 0), nodes: (e.nodes ?? []).map(() => 0) };
  rows.forEach((r, rank) => { (r.node ? out.nodes : out.systems)[r.i] = rank; });
  return out;
}
