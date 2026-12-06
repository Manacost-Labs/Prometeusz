// The pack's `scene` section (P2b, docs/assets.md "scene"): boards in world space, actors and keyword spells as
// templates with their transform hierarchy, materials and meshes in the R3D layout, the spells' FSMs. Placement
// follows the section's smoke viewer (`pipeline/tests/scene/smoke/view.js`): actor roots are not applied, spells keep
// their prefab root, frames attach under the actor's node with an offset, a spell takes the idle pose its FSM's birth
// state tweens to.
import * as THREE from 'three';
import type { Kit, Part, Template, TemplateName } from './kit.ts';
import { inPack } from '../pack.ts';
import { meshGeometry } from './buffers.ts';
import type { MatDef, TexRef } from './materials.ts';
import type { ClipsDoc } from '../screens/clips.ts';
import { cornerPaths, screenKit } from '../screens/kit.ts';

interface SecTransform { path: string; parent: number; p: number[]; r: number[]; s: number[] }
interface SecNode {
  path: string; t: number; mesh: string; mats: (string | null)[]; m: number[]; visible: boolean;
  premium?: (string | null)[] | null;
}
interface SecBehaviour { path: string; class: string; fields?: Record<string, unknown> }
/** Mecanim state machines of an instance with the pose each state ends in (P2d, docs/assets.md "Animators"). */
interface SecAnimator {
  path: string;
  layers?: { states?: { name: string; pose?: Record<string, Pose> | null }[] }[];
}
export interface SecInstance {
  transforms: SecTransform[];
  nodes: SecNode[];
  behaviours?: SecBehaviour[];
  attach?: { actor: string; node: string; offset: number[] };
  fsm?: string[];
  animators?: SecAnimator[];
}
interface SecMesh {
  id: string; vcount: number; sub: [number, number][]; file: string;
  pos: [number, number]; nrm?: [number, number]; uv0?: [number, number]; uv1?: [number, number]; col?: [number, number];
}
interface SecMat {
  id: string; name: string; shader: string; queue: number;
  tex: Record<string, { tex: string; scale: [number, number]; offset: [number, number] } | undefined>;
  floats: Record<string, number>; colors: Record<string, number[]>;
}
interface SecTex { id: string; wrap?: [number, number]; file?: string }
export interface SecScene {
  boards: { tavern: SecInstance; combat: SecInstance };
  actors: Record<string, SecInstance | undefined>;
  spells: Record<string, SecInstance | undefined>;
  meshes: SecMesh[];
  materials: SecMat[];
  textures: SecTex[];
}
interface FsmAction { action: string; enabled: boolean; params: Record<string, unknown> }
export interface FsmDoc { fsms: Record<string, { states: { name: string; actions: FsmAction[] }[] } | undefined> }

/**
 * A node's pose in place of its prefab one, in its parent's space; a field left out keeps the prefab's. The form of an
 * Animator state's pose (P2d): `active` false hides the node and what is under it.
 */
export interface Pose { p?: number[]; r?: number[]; s?: number[]; active?: boolean }

function trs(t: { p: number[]; r: number[]; s: number[] }, pose?: Pose): THREE.Matrix4 {
  const v = (a: readonly number[], i: number): number => a[i] ?? 0;
  const p = pose?.p ?? t.p;
  const r = pose?.r ?? t.r;
  const s = pose?.s ?? t.s;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(v(p, 0), v(p, 1), v(p, 2)), new THREE.Quaternion(v(r, 0), v(r, 1), v(r, 2), r[3] ?? 1),
    new THREE.Vector3(v(s, 0), v(s, 1), v(s, 2)),
  );
}

/** Every transform relative to the instance root (the root's own transform applied or not), with poses. */
export function hierarchy(inst: SecInstance, keepRoot: boolean, poses: Readonly<Record<string, Pose>> = {}): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  inst.transforms.forEach((t) => {
    const local = trs(t, poses[t.path]);
    const parent = out[t.parent];
    out.push(t.parent < 0 || !parent ? (keepRoot ? local : new THREE.Matrix4()) : parent.clone().multiply(local));
  });
  return out;
}

/** A spell's idle pose from its FSM: the scale its birth state tweens each node to and the nodes it shows. */
export function spellPose(spell: SecInstance, fsm: FsmDoc | null): { poses: Record<string, Pose>; show: Set<string> } {
  const poses: Record<string, Pose> = {};
  const show = new Set<string>();
  const doc = spell.fsm?.[0] !== undefined ? fsm?.fsms[spell.fsm[0]] : undefined;
  const birth = doc?.states.find((s) => s.actions.some((a) => a.action === 'iTweenScaleTo' && a.enabled));
  for (const a of birth?.actions ?? []) {
    if (!a.enabled) continue;
    const ref = a.params.gameObject as { node?: string } | undefined;
    const node = ref?.node;
    if (!node) continue;
    const scale = a.params.vectorScale;
    if (a.action === 'iTweenScaleTo' && Array.isArray(scale)) poses[node] = { s: scale as number[] };
    if ((a.action === 'SetVisibility' || a.action === 'ActivateGameObject')
      && (a.params.visible === true || a.params.activate === true)) show.add(node.slice(node.lastIndexOf('/') + 1));
  }
  return { poses, show };
}

function name(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The combat table's pose: where its corners' Animators (`*_Corner`) end their `*_FlipToCombat` state (P2d, K1).
 * A pack without them: each corner turned 180° about X, the rest as the prefab has it (docs/scene.md).
 */
export function combatPose(board: SecInstance): Record<string, Pose> {
  const poses: Record<string, Pose> = {};
  for (const a of board.animators ?? []) {
    for (const layer of a.layers ?? []) {
      for (const state of layer.states ?? []) if (/FlipToCombat$/.test(state.name) && state.pose) Object.assign(poses, state.pose);
    }
  }
  if (Object.keys(poses).length > 0) return poses;
  for (const t of board.transforms) {
    if (/_C_Board\/Corners\/(BL|BR|TL|TR)_Corner$/.test(t.path)) {
      const q = new THREE.Quaternion(t.r[0] ?? 0, t.r[1] ?? 0, t.r[2] ?? 0, t.r[3] ?? 1).multiply(new THREE.Quaternion(1, 0, 0, 0));
      poses[t.path] = { r: q.toArray() };
    }
  }
  return poses;
}

/** The node and material slot of the card's portrait (`Actor.m_portraitMesh` / `m_portraitMatIdx`). */
function portraitOf(inst: SecInstance): { node: string; index: number } | null {
  const f = inst.behaviours?.find((b) => b.class === 'Actor')?.fields;
  const mesh = f?.m_portraitMesh as { node?: string } | undefined;
  const index = f?.m_portraitMatIdx;
  return mesh?.node && typeof index === 'number' ? { node: mesh.node, index } : null;
}

interface Loaded {
  geometry(id: string): THREE.BufferGeometry | undefined;
  material(id: string): MatDef | undefined;
}

interface PlaceOptions {
  keepRoot?: boolean;
  poses?: Readonly<Record<string, Pose>>;
  /** Only nodes under this path, hidden ones too (a part of the prefab the code shows). */
  under?: string;
  show?: ReadonlySet<string>;
  skip?: readonly string[];
  only?: readonly string[];
  golden?: boolean;
  /** Placed under this matrix (a frame under its actor's node). */
  base?: THREE.Matrix4;
}

function parts(inst: SecInstance, loaded: Loaded, o: PlaceOptions = {}): Part[] {
  const mats = hierarchy(inst, o.keepRoot ?? false, o.poses);
  const portrait = portraitOf(inst);
  const off = Object.entries(o.poses ?? {}).filter(([, pose]) => pose.active === false).map(([path]) => path);
  const out: Part[] = [];
  inst.nodes.forEach((n, i) => {
    const short = name(n.path);
    if (off.some((path) => n.path === path || n.path.startsWith(`${path}/`))) return;
    if (o.under !== undefined && !n.path.includes(o.under)) return;
    if (!(n.visible || o.show?.has(short) || o.under !== undefined)) return;
    if (o.skip?.some((s) => n.path.includes(s))) return;
    if (o.only && !o.only.includes(short)) return;
    const geometry = loaded.geometry(n.mesh);
    const at = mats[n.t];
    if (!geometry || !at) return;
    const ids = o.golden && n.premium ? n.mats.map((m, k) => n.premium?.[k] ?? m) : n.mats;
    const defs = ids.map((id) => (id ? loaded.material(id) : undefined));
    if (defs.some((d) => d === undefined)) return;
    const matrix = o.base ? o.base.clone().multiply(at) : at;
    out.push({
      name: n.path, geometry, matrix, mats: defs as MatDef[],
      portrait: portrait && portrait.node === n.path ? portrait.index : null, order: i,
    });
  });
  return out;
}

function anchors(inst: SecInstance): Record<string, THREE.Matrix4> {
  const mats = hierarchy(inst, false);
  const out: Record<string, THREE.Matrix4> = {};
  inst.transforms.forEach((t, i) => {
    const n = name(t.path);
    const m = mats[i];
    if (m && (n === 'AttackUberText' || n === 'HealthUberText' || n === 'CostUberText')) out[n] = m;
  });
  return out;
}

/** An actor with its frame attached (hero, Bob): the frame under the actor's matching node, with the offset. */
function framed(actor: SecInstance, frame: SecInstance | undefined, loaded: Loaded, skip: readonly string[]): Template {
  const list = parts(actor, loaded, { skip });
  if (frame?.attach) {
    const att = frame.attach;
    const pattern = new RegExp(`^${att.node.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    const index = actor.transforms.findIndex((t) => pattern.test(t.path.split('/').slice(1).join('/')));
    const at = hierarchy(actor, false)[index];
    if (at) {
      const off = att.offset;
      const base = at.clone().multiply(new THREE.Matrix4().makeTranslation(off[0] ?? 0, off[1] ?? 0, off[2] ?? 0));
      list.push(...parts(frame, loaded, { base }));
    }
  }
  return { parts: list, anchors: anchors(actor) };
}

const SPELLS: { name: TemplateName; key: string; skip?: string[]; only?: string[] }[] = [
  // Toreth's shield, the death shards and the scrolling gleam are effects this scene does not draw (as P2b's smoke).
  { name: 'taunt', key: 'taunt', skip: ['Death', 'Gleam'] },
  { name: 'tauntGolden', key: 'taunt.premium', skip: ['Death', 'Gleam'] },
  { name: 'shield', key: 'divine.shield', skip: ['Toreth', 'Cracks'] },
  { name: 'reborn', key: 'reborn', skip: ['Fragment'] },
  { name: 'poison', key: 'poisonous' },
  { name: 'venom', key: 'venomous' },
  { name: 'windfury', key: 'windfury' },
  { name: 'stealth', key: 'stealth' },
  { name: 'frozen', key: 'frozen' },
  { name: 'deathrattle', key: 'deathrattle' },
  { name: 'splat', key: 'damage', only: ['BloodSplat_mesh'] },
];

/** Builds the boards and templates from the section's documents; mesh bytes come through `bin`. */
export async function sectionKit(
  scene: SecScene, fsm: FsmDoc | null, packBase: string, bin: (url: string) => Promise<ArrayBuffer>,
  clips: (() => Promise<ClipsDoc>) | null = null,
): Promise<Pick<Kit, 'boards' | 'templates' | 'screens'>> {
  const tex = new Map(scene.textures.map((t) => [t.id, t] as const));
  const defs = new Map<string, MatDef>();
  for (const m of scene.materials) {
    const slots: Record<string, TexRef | undefined> = {};
    for (const [slot, ref] of Object.entries(m.tex)) {
      const t = ref ? tex.get(ref.tex) : undefined;
      if (!ref || !t?.file) continue;
      const wrap = t.wrap ?? [0, 0];
      slots[slot] = { url: inPack(t.file, packBase), scale: ref.scale, offset: ref.offset, clamp: [wrap[0] === 1, wrap[1] === 1] };
    }
    defs.set(m.id, { name: m.name, shader: m.shader, queue: m.queue, tex: slots, floats: m.floats, colors: m.colors });
  }
  const used = new Set<string>();
  const collect = (inst: SecInstance | undefined): void => {
    for (const n of inst?.nodes ?? []) used.add(n.mesh);
  };
  collect(scene.boards.tavern);
  collect(scene.boards.combat);
  for (const a of Object.values(scene.actors)) collect(a);
  for (const s of Object.values(scene.spells)) collect(s);
  const geos = new Map<string, THREE.BufferGeometry>();
  await Promise.all(scene.meshes.filter((g) => used.has(g.id)).map(async (g) => {
    geos.set(g.id, meshGeometry(g, await bin(inPack(g.file, packBase))));
  }));
  const loaded: Loaded = { geometry: (id) => geos.get(id), material: (id) => defs.get(id) };

  const A = scene.actors;
  const templates: Partial<Record<TemplateName, Template>> = {};
  if (A.minion) templates.minion = { parts: parts(A.minion, loaded), anchors: anchors(A.minion) };
  if (A.minion) {
    const shield = tierShield(parts(A.minion, loaded, { under: '/TierShield/' }));
    if (shield) templates.tierShield = shield;
  }
  const premium = A['minion.premium'];
  if (premium) templates.minionGolden = { parts: parts(premium, loaded, { golden: true }), anchors: anchors(premium) };
  // The hero's attack gem shows only while the hero has attack (code); our scene draws no hero attack.
  if (A.hero) templates.hero = framed(A.hero, A['hero.frame'], loaded, ['AttackObject']);
  if (A.bob) templates.bob = framed(A.bob, A['bob.frame'], loaded, ['AttackObject', 'HealthObject']);
  const power = A['hero.power'];
  // No prices in the file (AC15): the cost gems are not drawn.
  if (power) templates.heroPower = { parts: parts(power, loaded, { skip: ['Gem_Mana'] }), anchors: {} };
  if (A.button) {
    const button = { parts: parts(A.button, loaded, { skip: ['Gem_Mana'] }), anchors: {} };
    templates['button:upgrade'] = button;
    templates['button:refresh'] = button;
    templates['button:freeze'] = button;
  }
  for (const spec of SPELLS) {
    const spell = scene.spells[spec.key];
    if (!spell) continue;
    const pose = spellPose(spell, fsm);
    const opts: PlaceOptions = { keepRoot: true, poses: pose.poses, show: pose.show };
    if (spec.skip) opts.skip = spec.skip;
    if (spec.only) {
      opts.only = spec.only;
      opts.show = new Set([...pose.show, ...spec.only]);
    }
    let list = parts(spell, loaded, opts);
    // Spells whose FSM shows their model without a birth tween (poison, venom, windfury, frozen, deathrattle):
    // every renderer of the spell is its idle look.
    if (list.length === 0) list = parts(spell, loaded, { ...opts, show: new Set(spell.nodes.map((n) => name(n.path))) });
    templates[spec.name] = { parts: list, anchors: {} };
  }
  const combat = scene.boards.combat;
  // The combat table's corners turn over by their clips (screens/): they are drawn there, not with the still table.
  const screens = screenKit(scene, loaded, clips);
  return {
    boards: {
      tavern: parts(scene.boards.tavern, loaded, { keepRoot: true }),
      combat: parts(combat, loaded, { keepRoot: true, poses: combatPose(combat), skip: cornerPaths(screens) }),
    },
    templates,
    screens,
  };
}

/**
 * The tier flag of `Card_Play_Ally` (`TierShield`, hidden in the prefab), moved so that the shield's center is its
 * origin; the anchor `TierShield` is where the minion has it.
 */
function tierShield(list: Part[]): Template | null {
  const shield = list.find((p) => p.name.endsWith('/Bacon_TechLevel_Shield'));
  if (!shield) return null;
  const at = new THREE.Vector3().setFromMatrixPosition(shield.matrix);
  const back = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z);
  return {
    parts: list.map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) })),
    anchors: { TierShield: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z) },
  };
}
