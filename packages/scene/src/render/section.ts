// The pack's `scene` section (P2b, docs/assets.md "scene"): boards in world space, actors and keyword spells as
// templates with their transform hierarchy, materials and meshes in the R3D layout, the spells' FSMs. Placement
// follows the section's smoke viewer (`pipeline/tests/scene/smoke/view.js`): actor roots are not applied, spells keep
// their prefab root, frames attach under the actor's node with an offset, a spell takes the idle pose its FSM's birth
// state tweens to.
import * as THREE from 'three';
import { lookOf } from './num-look.ts';
import type { Kit, Part, Template, TemplateName, UberLabel } from './kit.ts';
import { inPack } from '../pack.ts';
import { meshGeometry } from './buffers.ts';
import type { MatDef, TexRef } from './materials.ts';
import { ARMOR_CLOSED, cornerPaths, screenKit } from '../screens/kit.ts';
import { COMMON_FX } from './commonfx.ts';
import { detailRecipes } from './details.ts';
import { priceRecipes } from './price.ts';
import type { Skin } from '../constructed/live-board.ts';
import { stdRecipes } from '../constructed/recipes.ts';
import { signatureRecipes } from '../constructed/signature-recipes.ts';

interface SecTransform { path: string; parent: number; p: number[]; r: number[]; s: number[] }
interface SecNode {
  path: string; t: number; mesh: string; mats: (string | null)[]; m: number[]; visible: boolean;
  premium?: (string | null)[] | null;
  /** A skinned mesh's bones, indices of `transforms` (the fidelity list's pack). */
  bones?: (number | null)[];
}
export interface SecBehaviour { path: string; class: string; fields?: Record<string, unknown> }
/** Mecanim state machines of an instance with the pose each state ends in (P2d, docs/assets.md "Animators"). */
interface SecAnimator {
  path: string;
  layers?: { states?: { name: string; pose?: Record<string, Pose> | null }[] }[];
}
export interface SecInstance {
  transforms: SecTransform[];
  nodes: SecNode[];
  behaviours?: SecBehaviour[];
  lights?: { path: string; color: number[]; intensity: number; range: number; spotAngle: number; m: number[] }[];
  attach?: { actor: string; node: string; offset: number[] };
  fsm?: string[];
  animators?: SecAnimator[];
  /** Box colliders (`t` a transform's index): the history column's place and its tiles'. */
  colliders?: { path: string; t: number; center: number[]; size: number[] }[];
  /** A standard hand card's frame (P2l): the frame kind and the class texture its prefab carries. */
  cardFrame?: { kind: string; replaces: string };
}
interface SecMesh {
  id: string; vcount: number; sub: [number, number][]; file: string;
  pos: [number, number]; nrm?: [number, number]; uv0?: [number, number]; uv1?: [number, number]; col?: [number, number];
  skin?: Skin;
}
interface SecMat {
  id: string; name: string; shader: string; queue: number; keywords?: string[];
  tex: Record<string, { tex: string; scale: [number, number]; offset: [number, number] } | undefined>;
  floats: Record<string, number>; colors: Record<string, number[]>;
}
interface SecTex { id: string; wrap?: [number, number]; file?: string }
export interface SecScene {
  /** `standard`: the standard game's table (P2l). */
  boards: { tavern: SecInstance; combat: SecInstance; standard?: SecInstance };
  actors: Record<string, SecInstance | undefined>;
  spells: Record<string, SecInstance | undefined>;
  meshes: SecMesh[];
  materials: SecMat[];
  textures: SecTex[];
  /** The standard hand cards' frame textures by kind and class (P2l, docs/assets.md "The standard table"). */
  cardFrames?: { kinds?: Record<string, { classes?: Record<string, string>; dualClass?: Record<string, string> } | undefined> };
  /** The rarity gems' materials (P2l). */
  rarityGems?: Record<string, string | undefined>;
  /** The default card back (P2l): `fields.m_CardBackMaterial.material`, `fields.m_CardBackTexture.texture`. */
  cardBack?: { fields?: Record<string, unknown> };
}
interface FsmAction { action: string; enabled: boolean; params: Record<string, unknown> }
export interface FsmDoc {
  fsms: Record<string, { states: { name: string; actions: FsmAction[] }[]; global?: { event: string; to: string }[] } | undefined>;
}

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
export function hierarchy(inst: Pick<SecInstance, 'transforms'>, keepRoot: boolean, poses: Readonly<Record<string, Pose>> = {}): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  inst.transforms.forEach((t) => {
    const local = trs(t, poses[t.path]);
    const parent = out[t.parent];
    out.push(t.parent < 0 || !parent ? (keepRoot ? local : new THREE.Matrix4()) : parent.clone().multiply(local));
  });
  return out;
}

/**
 * A spell's idle pose from its FSM: the scale its birth state tweens each node to and the nodes it shows; `alpha`, the
 * opacity the state its `Birth` event leads to fades a node to (`iTweenFadeTo`: the material's `_Color` alpha, 0 in the
 * silence's own material).
 */
export function spellPose(spell: SecInstance, fsm: FsmDoc | null): { poses: Record<string, Pose>; show: Set<string>; alpha: Record<string, number> } {
  const poses: Record<string, Pose> = {};
  const show = new Set<string>();
  const alpha: Record<string, number> = {};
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
  const born = doc?.global?.find((g) => g.event === 'Birth')?.to;
  for (const a of doc?.states.find((s) => s.name === born)?.actions ?? []) {
    const node = (a.params.gameObject as { node?: string } | undefined)?.node;
    if (a.enabled && a.action === 'iTweenFadeToAction' && node && typeof a.params.m_Alpha === 'number') alpha[node] = a.params.m_Alpha;
  }
  return { poses, show, alpha };
}

/** The sizes the state `state` of a spell's FSM sets its nodes to (`SetScale`). */
export function sizesOf(spell: SecInstance, fsm: FsmDoc | null, state: string): Record<string, Pose> {
  const out: Record<string, Pose> = {};
  for (const a of fsm?.fsms[spell.fsm?.[0] ?? '']?.states.find((s) => s.name === state)?.actions ?? []) {
    const node = (a.params.gameObject as { node?: string } | undefined)?.node;
    const s = [a.params.x, a.params.y, a.params.z];
    if (a.enabled && a.action === 'SetScale' && node && s.every((v) => typeof v === 'number')) out[node] = { s };
  }
  return out;
}

function name(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The still combat table's pose: where its corners' Animators (`*_Corner`) end their `*_FlipToCombat` state (P2d, K1):
 * position, rotation and the active flags; each node keeps its own scale (docs/assets.md "Animators"). A pack without
 * them: each corner turned 180° about X. Once the corner rig of the screens (P4e) draws the corners by their clips,
 * the still table leaves them out and this pose stays the fallback of a pack without that rig.
 */
export function combatPose(board: SecInstance): Record<string, Pose> {
  const poses: Record<string, Pose> = {};
  for (const a of board.animators ?? []) {
    for (const layer of a.layers ?? []) {
      for (const state of layer.states ?? []) {
        if (!/FlipToCombat$/.test(state.name) || !state.pose) continue;
        for (const [path, { p, r, active }] of Object.entries(state.pose)) {
          poses[path] = { ...(p ? { p } : {}), ...(r ? { r } : {}), ...(active !== undefined ? { active } : {}) };
        }
      }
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

export interface Loaded {
  geometry(id: string): THREE.BufferGeometry | undefined;
  material(id: string): MatDef | undefined;
}

export interface PlaceOptions {
  keepRoot?: boolean;
  poses?: Readonly<Record<string, Pose>>;
  /** Only nodes under this path, hidden ones too (a part of the prefab the code shows). */
  under?: string;
  /** Hidden nodes too: the actor switches them itself (the leaderboard tile's icons, the badge's stars). */
  all?: boolean;
  show?: ReadonlySet<string>;
  /** The `_Color` alpha of the materials of a node (its path), in place of the prefab's (`spellPose`). */
  alpha?: Readonly<Record<string, number>>;
  skip?: readonly string[];
  only?: readonly string[];
  golden?: boolean;
  /** Placed under this matrix (a frame under its actor's node). */
  base?: THREE.Matrix4;
  /** The portrait slot when no `Actor` names it (the leaderboard tile: `PlayerLeaderboardCard.m_portraitMesh`). */
  portrait?: { node: string; index: number };
}

/**
 * BaconBoard's back plates under the sockets (`HeroBackplateB`, orange): off in the combat prefab, yet in a knocked-out
 * opponent's socket in the recording (880.2-881.15, P4i). The combat draws the tavern's as decals after the table: their
 * top (y 0.13) is above the hero zone's point (0.04) where the cracks and debris start. Each shows only in its knocked-out
 * hero's socket (`Part.socket`, `SceneState.crater`; QA P4i Q1): a living hero's socket stays dark as it flies out to hit.
 */
const BACK_PLATES: Readonly<Record<string, 'L' | 'O'>> = { HeroBackPlate_opponent: 'O', HeroBackPlate_player: 'L' };

export function parts(inst: SecInstance, loaded: Loaded, o: PlaceOptions = {}): Part[] {
  const placed = hierarchy(inst, o.keepRoot ?? false, o.poses);
  const portrait = o.portrait ?? portraitOf(inst);
  const off = Object.entries(o.poses ?? {}).filter(([, pose]) => pose.active === false).map(([path]) => path);
  const out: Part[] = [];
  inst.nodes.forEach((n, i) => {
    const short = name(n.path);
    if (o.all !== true && off.some((p) => n.path === p || n.path.startsWith(`${p}/`))) return;
    if (o.under !== undefined && !n.path.includes(o.under)) return;
    if (!(n.visible || o.show?.has(short) || o.under !== undefined || o.all === true)) return;
    if (o.skip?.some((s) => n.path.includes(s))) return;
    if (o.only && !o.only.includes(short)) return;
    const geometry = loaded.geometry(n.mesh);
    const at = placed[n.t];
    if (!geometry || !at) return;
    const ids = o.golden && n.premium ? n.mats.map((m, k) => n.premium?.[k] ?? m) : n.mats;
    const defs = ids.map((id) => (id ? loaded.material(id) : undefined));
    if (defs.some((d) => d === undefined)) return;
    const alpha = o.alpha?.[n.path];
    const mats = alpha === undefined ? defs as MatDef[] : (defs as MatDef[]).map((d) => {
      const [r = 1, g = 1, b = 1] = d.colors._Color ?? [];
      return { ...d, colors: { ...d.colors, _Color: [r, g, b, alpha] } };
    });
    const matrix = o.base ? o.base.clone().multiply(at) : at;
    out.push({
      name: n.path, geometry, matrix, mats,
      portrait: portrait && portrait.node === n.path ? portrait.index : null, order: i,
    });
  });
  return out;
}


/** The outline's plane alone (`Highlight_Card_Plane`), null without it. */
function planeOf(list: Part[]): Template | null {
  const plane = list.filter((p) => p.name.endsWith('/Highlight_Card_Plane'));
  return plane.length > 0 ? { parts: plane, anchors: {} } : null;
}

/** Matrices of transforms by the name their path ends with, relative to the instance root, under `names` keys. */
export function anchors(inst: SecInstance, names: Readonly<Record<string, string>> = STAT_TEXTS): Record<string, THREE.Matrix4> {
  const mats = hierarchy(inst, false);
  const out: Record<string, THREE.Matrix4> = {};
  inst.transforms.forEach((t, i) => {
    const m = mats[i];
    if (!m) return;
    for (const [key, suffix] of Object.entries(names)) if (t.path.endsWith(suffix)) out[key] = m;
  });
  return out;
}

/** The client's screen categories in a `TransformOverride` (`m_screenCategory`). */
const SCREEN_PC = 4;
const SCREEN_PHONE = 1;

/**
 * What moves the `armor` template from its own root to a hero's `ArmorSpellBone` (relative to the hero): the bone's
 * place for the client's screen, a PC's or a phone's, by its `TransformOverride`. A phone's shield stands
 * clear of the health drop; `Hero_Armor`'s root is a PC's bone of the Battlegrounds hero times the hero root's 1.11. Null without the data: the shield stays at its root.
 */
export function armorShift(section: SecScene | null | undefined, actor: string, phone: boolean): THREE.Matrix4 | null {
  const hero = section?.actors[actor];
  const armor = section?.spells['hero.armor'];
  const root = armor ? hierarchy(armor, true)[0] : undefined;
  const bone = hero?.transforms.findIndex((t) => t.path.endsWith('/ArmorSpellBone')) ?? -1;
  if (!hero || !root || bone < 0) return null;
  const f = hero.behaviours?.find((b) => b.class === 'TransformOverride' && b.path === hero.transforms[bone]?.path)?.fields;
  const i = Array.isArray(f?.m_screenCategory) ? f.m_screenCategory.indexOf(phone ? SCREEN_PHONE : SCREEN_PC) : -1;
  type Xyz = { x: number; y: number; z: number };
  const p = (f?.m_localPosition as Xyz[] | undefined)?.[i];
  const s = (f?.m_localScale as Xyz[] | undefined)?.[i];
  if (!p || !s) return null;
  // Without the hero root's 1.11, as the hero's own parts: the zone's scale takes its place.
  const parent = hierarchy(hero, false)[hero.transforms[bone]?.parent ?? 0]?.clone();
  if (!parent) return null;
  const at = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(), new THREE.Vector3(s.x, s.y, s.z));
  return parent.multiply(at).multiply(root.clone().invert());
}

/**
 * What moves a node of a prefab (`end`: its path's end) from where the prefab has it to where its `TransformOverride` puts
 * it on this screen (a PC's or a phone's), before everything under it. Null without an override.
 */
export function overrideShift(section: SecScene | null | undefined, actor: string, end: string, phone: boolean): THREE.Matrix4 | null {
  const inst = section?.actors[actor];
  const i = inst?.transforms.findIndex((t) => t.path.endsWith(end)) ?? -1;
  const node = inst?.transforms[i];
  if (!inst || !node) return null;
  const f = inst.behaviours?.find((b) => b.class === 'TransformOverride' && b.path === node.path)?.fields;
  const k = Array.isArray(f?.m_screenCategory) ? f.m_screenCategory.indexOf(phone ? SCREEN_PHONE : SCREEN_PC) : -1;
  type Xyz = { x: number; y: number; z: number };
  const p = (f?.m_localPosition as Xyz[] | undefined)?.[k];
  const s = (f?.m_localScale as Xyz[] | undefined)?.[k];
  const r = (f?.m_localRotation as (Xyz & { w: number })[] | undefined)?.[k];
  const placed = hierarchy(inst, false);
  const at = placed[i];
  if (!p || !s || !r || !at) return null;
  const parent = placed[node.parent]?.clone() ?? new THREE.Matrix4();
  const own = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(r.x, r.y, r.z, r.w), new THREE.Vector3(s.x, s.y, s.z));
  return parent.multiply(own).multiply(at.clone().invert());
}

const STAT_TEXTS = { AttackUberText: '/AttackUberText', HealthUberText: '/HealthUberText', CostUberText: '/CostUberText' };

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

const SPELLS: { name: TemplateName; key: string; skip?: string[]; only?: string[]; state?: string }[] = [
  // Toreth's shield is not drawn; the death shards and the scrolling gleam are parts of the change (`tauntFx`).
  { name: 'taunt', key: 'taunt', skip: ['Death', 'Gleam'] },
  { name: 'tauntGolden', key: 'taunt.premium', skip: ['Death', 'Gleam'] },
  // The shield of a hidden minion, seen through (80, 81).
  { name: 'tauntStealth', key: 'taunt.stealth', skip: ['Death', 'Gleam'] },
  { name: 'tauntStealthGolden', key: 'taunt.premium.stealth', skip: ['Death', 'Gleam'] },
  { name: 'shield', key: 'divine.shield', skip: ['Toreth', 'Cracks'] },
  // Both shatter containers include the same idle rim. Drawing both blows out the portrait.
  { name: 'reborn', key: 'reborn', skip: ['Fragment', 'GameObjectContainer (1)'] },
  { name: 'poison', key: 'poisonous' },
  { name: 'venom', key: 'venomous' },
  { name: 'windfury', key: 'windfury' },
  { name: 'stealth', key: 'stealth' },
  { name: 'frozen', key: 'frozen' },
  { name: 'deathrattle', key: 'deathrattle' },
  // The bolt of a card that triggers: at the drip's place, which wins over it.
  { name: 'trigger', key: 'trigger' },
  // Avenge's is the same bolt; its glow is on when one more death is left, which the file does not say. Rally's prefab holds
  // Inspire's model too, on a node that is off.
  { name: 'avenge', key: 'avenge', only: ['TriggerModel'] },
  { name: 'rally', key: 'rally', only: ['RallyModel'] },
  { name: 'inspire', key: 'std.inspire', only: ['InspireModel'] },
  // The same bolt under a weapon, a location and a hero power: their FSMs show the model at the birth and leave it on.
  { name: 'weaponTrigger', key: 'std.weapon.trigger' },
  { name: 'locationTrigger', key: 'std.location.trigger' },
  { name: 'powerTrigger', key: 'std.hero.power.trigger' },
  // P2l's statuses: the immune bubble and its comets, the silence's rings, the dormant glass (its gleams, cracks and
  // glow are its birth and death: `dormantFx`), the frozen hero's shell and frost.
  { name: 'immune', key: 'std.immune' },
  { name: 'silence', key: 'std.silence' },
  { name: 'dormant', key: 'std.dormant', skip: ['Gleam', 'Cracks', 'MinionGlow', 'fx_shatter'] },
  // Its birth sizes the ice by the hero's frame; every hero here has the regular one.
  { name: 'heroFrozen', key: 'std.hero.frozen', skip: ['FX_', 'SFX_'], state: 'Regular Frame' },
  // The bubble over an immune hero, at the hero's size (its own spell; a pack before it has none).
  { name: 'heroImmune', key: 'std.hero.immune' },
  // The hero's own spells of its keywords, a weapon's badges and bubble, the doors over a locked secret (P2l's table; the
  // renderers their FSMs show, else all: `spellTemplate`).
  { name: 'heroTaunt', key: 'std.hero.taunt' },
  { name: 'heroStealth', key: 'std.hero.stealth' },
  { name: 'heroWindfury', key: 'std.hero.windfury' },
  { name: 'weaponDeathrattle', key: 'std.weapon.deathrattle' },
  { name: 'weaponPoison', key: 'std.weapon.poisonous' },
  { name: 'weaponLifesteal', key: 'std.weapon.lifesteal' },
  { name: 'weaponImmune', key: 'std.weapon.immune' },
  { name: 'secretLocked', key: 'std.secret.locked' },
  // Lifesteal's heart under the minion (the poison drip's place: the drip wins, as venom gives way to it).
  { name: 'lifesteal', key: 'std.lifesteal' },
  // Elusive's shimmer and a damaged enrage minion's rage (no data in the replay: the card's mechanic, see standard.ts).
  { name: 'elusive', key: 'std.elusive' },
  { name: 'enrage', key: 'std.enrage' },
  // The ice of a frozen tavern spell (`Card_Play_Bacon_Ability_Frozen`: its FSM shows the three renderers).
  { name: 'spellFrozen', key: 'bob.spell.frozen' },
  // The glow quad a summoned minion shows (its FSM fades it in and out: the actor drives it).
  { name: 'summonGlow', key: 'spawn', only: ['SummonMinion_quad'] },
];

const UNLIT_CARD = 'Custom/Card/UnlitTransparent';
/** The program a hidden minion's shield is drawn by: the same passes, blend and properties under another name. */
const drawnAs = (list: Part[]): Part[] => list.map((p) => (p.mats.some((m) => m.shader === UNLIT_CARD)
  ? { ...p, mats: p.mats.map((m) => (m.shader === UNLIT_CARD ? { ...m, shader: 'Hero/Unlit/Unlit_TransparentColor' } : m)) } : p));

function spellTemplate(spec: (typeof SPELLS)[number], spell: SecInstance, fsm: FsmDoc | null, loaded: Loaded): Template {
  const pose = spellPose(spell, fsm);
  if (spec.state) Object.assign(pose.poses, sizesOf(spell, fsm, spec.state));
  const opts: PlaceOptions = { keepRoot: true, poses: pose.poses, show: pose.show, alpha: pose.alpha };
  if (spec.skip) opts.skip = spec.skip;
  if (spec.only) {
    opts.only = spec.only;
    opts.show = new Set([...pose.show, ...spec.only]);
  }
  let list = parts(spell, loaded, opts);
  // Spells whose FSM shows their model without a birth tween (poison, venom, windfury, frozen, deathrattle):
  // every renderer of the spell is its idle look.
  if (list.length === 0) list = parts(spell, loaded, { ...opts, show: new Set(spell.nodes.map((n) => name(n.path))) });
  return { parts: drawnAs(list), anchors: {}, rig: { transforms: spell.transforms, poses: pose.poses } };
}

/**
 * One em of an `UberText` per unit of `m_FontSize` x `m_CharacterSize`: the pipeline's `text.emScale` (docs/assets.md
 * "Text pictures"; measured there on the recording's hero names, 24 px an em at 1080p).
 */
export const UBER_EM = 0.001;

/** The `UberText` under a prefab (its first one, or the one whose path ends with `end`) relative to its root; null without one. */
export function uberLabel(inst: SecInstance, end = ''): UberLabel | null {
  const b = inst.behaviours?.find((x) => x.class === 'UberText' && x.fields && x.path.endsWith(end));
  const f = b?.fields;
  const i = b ? inst.transforms.findIndex((t) => t.path === b.path) : -1;
  const at = hierarchy(inst, false)[i];
  const num = (k: string, d: number): number => {
    const v = f?.[k];
    return typeof v === 'number' ? v : d;
  };
  if (!f || !at) return null;
  return {
    at, em: num('m_FontSize', 0) * num('m_CharacterSize', 0) * UBER_EM,
    box: [num('m_Width', Infinity), num('m_Height', Infinity)], fit: num('m_ResizeToFit', 0) === 1, look: lookOf(f),
  };
}

/**
 * A damage splat (`Card_Play_Ally_DamageSplat` of a minion, `Card_Play_BG_Hero_DamageSplat` of a hero): its star
 * (`BloodSplat_mesh`, the one `DamageSplatSpell` shows for damage) and its number's `UberText`, relative to the prefab
 * root, and that root's transform as saved: the actor holds the spell there, the star at its centre (recording 19.9 s,
 * 880.1 s), and the splat grows about it (19.5 s: the small star up and left of the whole one).
 */
function splatTemplate(spell: SecInstance | undefined, loaded: Loaded): Template | null {
  const root = spell?.transforms[0];
  if (!spell || !root) return null;
  const only = ['BloodSplat_mesh'];
  const list = parts(spell, loaded, { keepRoot: false, only, show: new Set(only) });
  const label = uberLabel(spell);
  return list.length > 0 ? { parts: list, anchors: {}, root: trs(root), ...(label ? { label } : {}) } : null;
}

/** Parts moved so that the center of the part named `center` is their origin; `at` is where that center was. */
function centered(list: Part[], center: string): Template | null {
  const c = list.find((p) => p.name.endsWith(center));
  if (!c) return null;
  const at = new THREE.Vector3().setFromMatrixPosition(c.matrix);
  const back = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z);
  return {
    parts: list.map((p) => ({ ...p, matrix: back.clone().multiply(p.matrix) })),
    anchors: { center: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z) },
  };
}

/** The in-play trinket: the medallion of `Mulligan_Banner_Choose` (frame `Battlegrounds_InPlay_Trinket`, portrait). */
const MEDALLION = 'BaconTrinketMedalion/RootObject/Trinket_UI_Models/Trinket_Medallion';

/** How each template is made from the section; `null` when the section lacks what it needs. */
const RECIPES: Record<Exclude<TemplateName, 'screens'>, (s: SecScene, loaded: Loaded, fsm: FsmDoc | null) => Template | null> = {
  ...Object.fromEntries(SPELLS.map((spec) => [spec.name, (s: SecScene, l: Loaded, fsm: FsmDoc | null): Template | null => {
    const spell = s.spells[spec.key];
    return spell ? spellTemplate(spec, spell, fsm, l) : null;
  }])) as Record<(typeof SPELLS)[number]['name'], (s: SecScene, l: Loaded, fsm: FsmDoc | null) => Template | null>,
  splat: (s, l) => splatTemplate(s.spells.damage, l),
  heroSplat: (s, l) => splatTemplate(s.spells['hero.damage'], l),
  minion: (s, l) => (s.actors.minion ? { parts: parts(s.actors.minion, l), anchors: anchors(s.actors.minion) } : null),
  // The plane the client draws a minion's outline on (its HighlightRender's renderer, hidden until a state shows it).
  highlight: (s, l) => (s.actors.minion ? planeOf(parts(s.actors.minion, l, { under: '/CardStateMgr/Highlight/' })) : null),
  highlightGolden: (s, l) => (s.actors['minion.premium'] ? planeOf(parts(s.actors['minion.premium'], l, { under: '/CardStateMgr/Highlight/' })) : null),
  minionGolden: (s, l) => {
    const premium = s.actors['minion.premium'];
    return premium ? { parts: parts(premium, l, { golden: true }), anchors: anchors(premium) } : null;
  },
  // The hero's attack gem shows only while the hero has attack (code): the template `heroAttack`, which the actor shows.
  hero: (s, l) => (s.actors.hero ? framed(s.actors.hero, s.actors['hero.frame'], l, ['AttackObject']) : null),
  // The Epic and Legendary frames attach the same way (P2g); a pack without them has no such template.
  'hero:epic': (s, l) => (s.actors.hero && s.actors['hero.frame.epic'] ? framed(s.actors.hero, s.actors['hero.frame.epic'], l, ['AttackObject']) : null),
  'hero:legendary': (s, l) => (s.actors.hero && s.actors['hero.frame.legendary'] ? framed(s.actors.hero, s.actors['hero.frame.legendary'], l, ['AttackObject']) : null),
  heroAttack: (s, l) => (s.actors.hero ? { parts: parts(s.actors.hero, l, { under: '/AttackObject/' }), anchors: anchors(s.actors.hero) } : null),
  bob: (s, l) => (s.actors.bob ? framed(s.actors.bob, s.actors['bob.frame'], l, ['AttackObject', 'HealthObject']) : null),
  // The cost gems are templates of their own (`price:*`): an older file has no prices.
  heroPower: (s, l) => (s.actors['hero.power'] ? { parts: parts(s.actors['hero.power'], l, { skip: ['Gem_Mana'] }), anchors: {} } : null),
  // A premium one is a prefab of its own (`Card_Play_HeroPower_Premium`), the same in every mode.
  heroPowerGolden: (s, l) => {
    const premium = s.actors['std.hero.power.premium'];
    return premium ? { parts: parts(premium, l, { skip: ['Gem_Mana'], golden: true }), anchors: {} } : null;
  },
  'button:upgrade': (s, l) => button(s, l),
  'button:refresh': (s, l) => button(s, l),
  'button:freeze': (s, l) => button(s, l),
  tierShield: (s, l) => (s.actors.minion ? tierShield(parts(s.actors.minion, l, { under: '/TierShield/' })) : null),
  // Bob's tavern spell (`Card_Play_Bacon_Spell`): the token without its price (`price:spell`) and its tier
  // flag; the flag's stars are the template `bobSpellTier`, switched by the spell's tier.
  bobSpell: (s, l) => {
    const a = s.actors['bob.spell'];
    return a ? { parts: parts(a, l, { skip: ['CostObject', '/TierShield', 'Highlight'] }), anchors: {} } : null;
  },
  bobSpellTier: (s, l) => {
    const a = s.actors['bob.spell'];
    return a ? { parts: parts(a, l, { under: '/TierShield/' }), anchors: {} } : null;
  },
  // `PlayerLeaderboardTeamSolo`: frame and portrait, the health bar with the armor's over it, place icons, skull and
  // swords (the actor switches them); not its damage splat or spawn glow.
  leaderTile: (s, l) => {
    const a = s.actors['leaderboard.tile'];
    if (!a) return null;
    const card = a.behaviours?.find((b) => b.class === 'PlayerLeaderboardCard')?.fields?.m_portraitMesh as { node?: string } | undefined;
    const opts: PlaceOptions = { all: true, skip: ['DamageSplat', 'SpawnFX', 'NextOpponenetFX'] };
    if (card?.node) opts.portrait = { node: card.node, index: 1 };
    return {
      parts: parts(a, l, opts),
      anchors: anchors(a, { Rank2Text: 'Bacon_Rank2/UberText', Rank3Text: 'Bacon_Rank3/UberText', Rank4Text: 'Bacon_Rank4/UberText' }),
    };
  },
  // `PlayerLeaderboardTeamDuo`: the frame, the bars, the icons and both portraits; the two heroes' actors share them out. Not
  // the frames round one hero of the two (`m_innerFrameMesh`) and the grey over a portrait: when they show is the client's code.
  leaderTeam: (s, l) => {
    const a = s.actors['leaderboard.team'];
    if (!a) return null;
    const list = parts(a, l, { all: true, skip: ['SpawnFX', 'NextOpponenetFX', 'Portrait_Overlay_mesh', 'PortraitFrame_mesh', 'PlayerOverlay'] });
    return {
      parts: list.map((p) => (/\/PlayerCard \d\/RootObject\/Mesh$/.test(p.name) ? { ...p, portrait: 0 } : p)),
      anchors: anchors(a, { Rank2Text: 'Bacon_Rank2/UberText' }),
    };
  },
  // The Duos portal, without what the client's code turns on (the partner's health, the price of a pass, the hourglasses). The
  // cone is off until a card is over it. `(Multiple UVs)` is the same program with a channel of UVs for each texture, drawn here
  // by the one: the ripple over the picture lies a little otherwise (допущение).
  duoPortal: (s, l) => {
    const a = s.spells['duo.portal'];
    if (!a) return null;
    const list = parts(a, l, { show: new Set(['Mesh_IntakeCone']) }).filter((p) => p.name.includes('_DeckPortal/Root/'));
    const root = hierarchy(a, false)[a.transforms.findIndex((x) => x.path.endsWith('_DeckPortal/Root'))];
    if (list.length === 0 || !root) return null;
    const [p, q] = [new THREE.Vector3(), new THREE.Quaternion()];
    root.decompose(p, q, new THREE.Vector3());
    return {
      parts: list.map((x) => ({ ...x, mats: x.mats.map((m) => (m.shader.startsWith(COMMON_FX) ? { ...m, shader: COMMON_FX } : m)) })),
      anchors: { root: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)) },
    };
  },
  // `BaconTechLevelRibbon` around the center of its shield, without the "Tavern Tier" banner (off in the prefab).
  tierBadge: (s, l) => {
    const a = s.actors['tier.badge'];
    const t = a ? centered(parts(a, l, { keepRoot: true, all: true, skip: ['/Banner'] }), '/Bacon_TechLevel_Shield') : null;
    // The node its shield swings about, from the shield's center.
    const node = a ? hierarchy(a, true)[a.transforms.findIndex((x) => x.path.endsWith('/Shield/root'))] : undefined;
    const center = t?.anchors.center;
    if (!t || !node || !center) return t;
    const [at, c] = [new THREE.Vector3().setFromMatrixPosition(node), new THREE.Vector3().setFromMatrixPosition(center)];
    return { ...t, anchors: { ...t.anchors, pivot: new THREE.Matrix4().setPosition(at.sub(c)) } };
  },
  // Every renderer of the turn's rope where the prefab has it: its bone stands at the table's root. Its clips switch them.
  rope: (s, l) => {
    const a = s.spells['turn.timer'];
    const list = a ? parts(a, l, { keepRoot: true, all: true }) : [];
    return a && list.length > 0 ? { parts: list, anchors: {}, rig: { transforms: a.transforms } } : null;
  },
  coin: (s, l) => (s.actors['gold.coin'] ? { parts: parts(s.actors['gold.coin'], l), anchors: {} } : null),
  // The hero's armor (`Hero_Armor` at its own root: `ArmorSpellBone` of `Card_Play_Bacon_Hero` scaled by the hero root's
  // 1.11), the shield closed as `ArmorShield` ends, and where its number goes (`ArmorText`).
  armor: (s, l) => {
    const a = s.spells['hero.armor'];
    if (!a) return null;
    const list = parts(a, l, { keepRoot: true, poses: ARMOR_CLOSED, all: true, only: ['Armor_L_mesh', 'Armor_R_mesh'] });
    const text = hierarchy(a, true, ARMOR_CLOSED)[a.transforms.findIndex((t) => t.path.endsWith('/Armor/ArmorText'))];
    return list.length > 0 ? { parts: list, anchors: text ? { ArmorText: text } : {}, rig: { transforms: a.transforms, poses: ARMOR_CLOSED } } : null;
  },
  trinket: (s, l) => {
    const banner = s.actors['hero.choice.banner'];
    if (!banner) return null;
    const i = banner.transforms.findIndex((t) => t.path.endsWith(MEDALLION));
    const at = hierarchy(banner, false)[i];
    if (!at) return null;
    // Relative to the medallion's node without its scale and the banner's tilt: the ring of the hero power's size.
    const inv = new THREE.Matrix4().makeTranslation(...new THREE.Vector3().setFromMatrixPosition(at).toArray()).invert();
    const s0 = new THREE.Vector3().setFromMatrixScale(at).x;
    // Other banner variants reuse these mesh names. The Deity shadow has its own offset on the banner.
    const list = parts(banner, l, { under: `${MEDALLION}/`, only: ['Trinket_Medallion_Mesh', 'Trinket_Medallion_Shadow_Mesh'] })
      .map((p) => {
        const local = inv.clone().multiply(p.matrix);
        const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
        local.decompose(pos, q, sc);
        return { ...p, matrix: new THREE.Matrix4().compose(pos.divideScalar(s0), new THREE.Quaternion(0, 1, 0, 0), sc.divideScalar(s0)),
          portrait: p.name.endsWith('/Trinket_Medallion_Mesh') ? 1 : null };
      });
    // Without a portrait slot, let the actor use its flat card fallback instead of a lone shadow.
    return list.some(p => p.portrait !== null && p.mats[p.portrait]) ? { parts: list, anchors: {} } : null;
  },
  // What a look shows only as it changes, and the badges the code switches on.
  ...detailRecipes(parts),
  ...priceRecipes(parts, uberLabel),
  // The standard game (P4t): only a Constructed replay of a pack with P2l's table asks for these.
  ...stdRecipes({ parts, anchors, hierarchy, spellPose, uberLabel }),
  ...signatureRecipes({ parts, anchors, hierarchy, spellPose, uberLabel }),
};

function button(s: SecScene, l: Loaded): Template | null {
  return s.actors.button ? { parts: parts(s.actors.button, l, { skip: ['Gem_Mana'] }), anchors: {} } : null;
}

/** Every template the section can make. */
export const ALL_TEMPLATES = [...Object.keys(RECIPES), 'screens'] as TemplateName[];

/** The leaderboard frame's glow of the tavern board (`Bacon_Leaderboard_Frame_glow`), off in the prefab. */
const GLOW = 'Bacon_Leaderboard_Frame_glow';

/**
 * Builds the boards and the templates `want` names (all of them when not given) from the section's documents; mesh
 * bytes come through `bin`, only for what is built (review P2d m6). `kit.ensure` builds more later the same way.
 */
export async function sectionKit(
  scene: SecScene, fsm: FsmDoc | null, packBase: string, bin: (url: string) => Promise<ArrayBuffer>,
  want: Iterable<TemplateName> = ALL_TEMPLATES, onBoard?: (ref: TexRef) => void,
): Promise<Kit> {
  const defs = sectionMaterials(scene, packBase);
  const meshes = new Map(scene.meshes.map((g) => [g.id, g] as const));
  const geos = new Map<string, THREE.BufferGeometry>();
  const loaded: Loaded = { geometry: (id) => geos.get(id), material: (id) => defs.get(id) };
  // A first pass of a build with a stand-in geometry names the meshes it uses; only those are downloaded.
  const stand = new THREE.BufferGeometry();
  const meshesOf = (build: (l: Loaded) => unknown): Set<string> => {
    const ids = new Set<string>();
    build({ geometry: (id) => { ids.add(id); return stand; }, material: (id) => defs.get(id) });
    return ids;
  };
  const fetchMeshes = async (ids: Iterable<string>): Promise<void> => {
    await Promise.all([...ids].filter((id) => !geos.has(id)).map(async (id) => {
      const g = meshes.get(id);
      if (!g) return;
      const bytes = await bin(inPack(g.file, packBase));
      if (!geos.has(id)) geos.set(id, meshGeometry(g, bytes));
    }));
  };

  const combat = scene.boards.combat;
  // The tables' corners turn over by their clips: the rigs of the screens draw them, not the still tables (screens/).
  const corners = cornerPaths(scene);
  // A Constructed replay on P2l's table draws neither Battlegrounds table (P4t): their meshes are not fetched.
  const wanted = [...want];
  const standard = wanted.includes('std:board') && scene.boards.standard !== undefined;
  const boards = (l: Loaded): Kit['boards'] => (standard ? { tavern: [], combat: [] } : {
    tavern: parts(scene.boards.tavern, l, { keepRoot: true, skip: [GLOW, ...corners.tavern] }),
    combat: [
      ...parts(combat, l, { keepRoot: true, poses: combatPose(combat), skip: corners.combat }),
      ...parts(scene.boards.tavern, l, { keepRoot: true, only: Object.keys(BACK_PLATES) })
        .map((p) => ({ ...p, decal: true, order: 999, socket: BACK_PLATES[name(p.name)] })),
    ],
  });
  const glow = (l: Loaded): Part[] => (standard ? [] : parts(scene.boards.tavern, l, { keepRoot: true, all: true, only: [GLOW] }));

  const templates: Partial<Record<TemplateName, Template>> = {};
  const tried = new Set<TemplateName>();
  // `screens` (the screens' actors and the corner rigs) is built into `kit.screens`, the rest into `templates`.
  // The mesh discovery pass knows the opening board's materials. Start their main
  // pictures while the geometry is in flight, reusing the normal texture cache.
  const boardPictures = (parts: Part[]): void => {
    if (!onBoard) return;
    for (const part of parts) for (const mat of part.mats) {
      const ref = mat.tex._MainTex;
      if (ref) onBoard(ref);
    }
  };
  /** `also`: more meshes to fetch in the same round of requests. */
  const ensure = async (names: Iterable<TemplateName>, also: Iterable<string> = []): Promise<void> => {
    const todo = [...new Set(names)].filter((n) => !tried.has(n) && (n === 'screens' || n in RECIPES));
    const ids = new Set<string>(also);
    for (const n of todo) {
      const needed = meshesOf((l) => {
        if (n === 'screens') return screenKit(scene, l);
        const t = RECIPES[n](scene, l, fsm);
        if (n === 'std:board') boardPictures(t?.parts ?? []);
        return t;
      });
      for (const id of needed) ids.add(id);
    }
    if (todo.length === 0 && ids.size === 0) return;
    await fetchMeshes(ids);
    for (const n of todo) {
      tried.add(n);
      if (n === 'screens') kit.screens = screenKit(scene, loaded);
      else {
        const t = RECIPES[n](scene, loaded, fsm);
        if (t) templates[n] = t;
      }
    }
  };
  const kit: Kit = { boards: { tavern: [], combat: [] }, templates, ensure, poolMaterial: (id) => defs.get(id) ?? null };
  // The tables' meshes with the templates' in one round of requests: on a slow link each round is a wait (P4g).
  await ensure(wanted, meshesOf((l) => {
    boardPictures(boards(l).tavern);
    glow(l);
  }));
  kit.boards = boards(loaded);
  kit.glow = glow(loaded);
  return kit;
}

/** Separate board skins use the same material format and path checks as the main scene. */
export function sectionMaterials(scene: Pick<SecScene, 'textures' | 'materials'>, packBase: string): Map<string, MatDef> {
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
    defs.set(m.id, { name: m.name, shader: m.shader, queue: m.queue, ...(m.keywords && { keywords: m.keywords }), tex: slots, floats: m.floats, colors: m.colors });
  }
  return defs;
}

/**
 * The tier flag of `Card_Play_Ally` (`TierShield`, hidden in the prefab), moved so that the shield's center is its
 * origin; the anchor `TierShield` is where the minion has it.
 */
function tierShield(list: Part[]): Template | null {
  const t = centered(list, '/Bacon_TechLevel_Shield');
  return t ? { parts: t.parts, anchors: { TierShield: t.anchors.center } } : null;
}
