// The pack's `scene` section (P2b, docs/assets.md "scene"): boards in world space, actors and keyword spells as
// templates with their transform hierarchy, materials and meshes in the R3D layout, the spells' FSMs. Placement
// follows the section's smoke viewer (`pipeline/tests/scene/smoke/view.js`): actor roots are not applied, spells keep
// their prefab root, frames attach under the actor's node with an offset, a spell takes the idle pose its FSM's birth
// state tweens to.
import * as THREE from 'three';
import type { Kit, Part, Template, TemplateName } from './kit.ts';
import type { MatDef, TexRef } from './materials.ts';

interface SecTransform { path: string; parent: number; p: number[]; r: number[]; s: number[] }
interface SecNode {
  path: string; t: number; mesh: string; mats: (string | null)[]; m: number[]; visible: boolean;
  premium?: (string | null)[] | null;
}
interface SecBehaviour { path: string; class: string; fields?: Record<string, unknown> }
export interface SecInstance {
  transforms: SecTransform[];
  nodes: SecNode[];
  behaviours?: SecBehaviour[];
  attach?: { actor: string; node: string; offset: number[] };
  fsm?: string[];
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

function trs(t: { p: number[]; r: number[]; s: number[] }, s?: number[]): THREE.Matrix4 {
  const v = (a: number[], i: number): number => a[i] ?? 0;
  const scale = s ?? t.s;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(v(t.p, 0), v(t.p, 1), v(t.p, 2)),
    new THREE.Quaternion(v(t.r, 0), v(t.r, 1), v(t.r, 2), t.r[3] ?? 1),
    new THREE.Vector3(v(scale, 0), v(scale, 1), v(scale, 2)),
  );
}

/** Every transform relative to the instance root (the root's own transform applied or not), with pose scales. */
export function hierarchy(inst: SecInstance, keepRoot: boolean, poses: Readonly<Record<string, number[]>> = {}): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  inst.transforms.forEach((t) => {
    const local = trs(t, poses[t.path]);
    const parent = out[t.parent];
    out.push(t.parent < 0 || !parent ? (keepRoot ? local : new THREE.Matrix4()) : parent.clone().multiply(local));
  });
  return out;
}

/** A spell's idle pose from its FSM: the scale its birth state tweens each node to and the nodes it shows. */
export function spellPose(spell: SecInstance, fsm: FsmDoc | null): { poses: Record<string, number[]>; show: Set<string> } {
  const poses: Record<string, number[]> = {};
  const show = new Set<string>();
  const doc = spell.fsm?.[0] !== undefined ? fsm?.fsms[spell.fsm[0]] : undefined;
  const birth = doc?.states.find((s) => s.actions.some((a) => a.action === 'iTweenScaleTo' && a.enabled));
  for (const a of birth?.actions ?? []) {
    if (!a.enabled) continue;
    const ref = a.params.gameObject as { node?: string } | undefined;
    const node = ref?.node;
    if (!node) continue;
    const scale = a.params.vectorScale;
    if (a.action === 'iTweenScaleTo' && Array.isArray(scale)) poses[node] = scale as number[];
    if ((a.action === 'SetVisibility' || a.action === 'ActivateGameObject')
      && (a.params.visible === true || a.params.activate === true)) show.add(node.slice(node.lastIndexOf('/') + 1));
  }
  return { poses, show };
}

function name(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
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
  poses?: Readonly<Record<string, number[]>>;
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
  const out: Part[] = [];
  inst.nodes.forEach((n, i) => {
    const short = name(n.path);
    if (!(n.visible || o.show?.has(short))) return;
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

function sectionGeometry(g: SecMesh, buf: ArrayBuffer): THREE.BufferGeometry {
  const f32 = (o: [number, number]): Float32Array => new Float32Array(buf, o[0], g.vcount * o[1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(f32(g.pos), 3));
  const up = new Float32Array(g.vcount * 3);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(g.nrm ? f32(g.nrm) : up, 3));
  const uv = new THREE.BufferAttribute(g.uv0 ? f32(g.uv0) : new Float32Array(g.vcount * 2), 2);
  geo.setAttribute('uv', uv);
  geo.setAttribute('uv1x', g.uv1 ? new THREE.BufferAttribute(f32(g.uv1), 2) : uv);
  geo.setAttribute('color4', new THREE.BufferAttribute(g.col ? f32(g.col) : new Float32Array(g.vcount * 4).fill(1), 4));
  const total = g.sub.reduce((n, [, c]) => n + c, 0);
  const idx = new Uint32Array(total);
  let at = 0;
  g.sub.forEach(([off, n], i) => {
    idx.set(new Uint32Array(buf, off, n), at);
    geo.addGroup(at, n, i);
    at += n;
  });
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

/** Builds the boards and templates from the section's documents; mesh bytes come through `bin`. */
export async function sectionKit(
  scene: SecScene, fsm: FsmDoc | null, packBase: string, bin: (url: string) => Promise<ArrayBuffer>,
): Promise<Pick<Kit, 'boards' | 'templates'>> {
  const tex = new Map(scene.textures.map((t) => [t.id, t] as const));
  const defs = new Map<string, MatDef>();
  for (const m of scene.materials) {
    const slots: Record<string, TexRef | undefined> = {};
    for (const [slot, ref] of Object.entries(m.tex)) {
      const t = ref ? tex.get(ref.tex) : undefined;
      if (!ref || !t?.file) continue;
      const wrap = t.wrap ?? [0, 0];
      slots[slot] = { url: new URL(t.file, packBase).href, scale: ref.scale, offset: ref.offset, clamp: [wrap[0] === 1, wrap[1] === 1] };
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
    geos.set(g.id, sectionGeometry(g, await bin(new URL(g.file, packBase).href)));
  }));
  const loaded: Loaded = { geometry: (id) => geos.get(id), material: (id) => defs.get(id) };

  const A = scene.actors;
  const templates: Partial<Record<TemplateName, Template>> = {};
  if (A.minion) templates.minion = { parts: parts(A.minion, loaded), anchors: anchors(A.minion) };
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
  return {
    boards: { tavern: parts(scene.boards.tavern, loaded, { keepRoot: true }), combat: parts(scene.boards.combat, loaded, { keepRoot: true }) },
    templates,
  };
}
