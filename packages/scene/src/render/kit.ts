// The client objects the scene is built from, in Unity space (left-handed; the view mirrors Z once at its root):
// - the tavern and combat boards and the actor templates from the R3D scene export (`scene.json` + `mesh/*.bin` +
//   `tex/*.png`, the format of TASK-2026-12-05-web-replay-player `research-3d/scripts/scene_export.py`, which P2b
//   moves into the pack; read here until the pack has its `scene` section);
// - keyword effects (poison, venom, windfury, stealth, reborn, deathrattle), the golden taunt and the damage splat
//   from the pack's `models` (glTF binaries converted back to Unity space, docs/assets.md "Model conventions").
import * as THREE from 'three';
import type { MatDef, TexRef } from './materials.ts';
import { fetchBuffer, fetchJson, fetchText, useMeshPack } from '../fetch.ts';
import { readFormulas } from './formulas.ts';
import { indicesWithin, meshGeometry, type RawMesh } from './buffers.ts';
import { hierarchy, sectionKit, type FsmDoc, type SecScene } from './section.ts';
import { inPack, PackError, type SceneSource } from '../pack.ts';
import type { Badge } from '../minion-marks.ts';
import type { NumLook } from './num-look.ts';
import { screenParts, type ScreenKit } from '../screens/kit.ts';
import { readPortraits, type PortraitBook } from './portraits.ts';
import type { PriceTemplate } from './price.ts';
import { readHistory, type HistoryBook } from '../constructed/history-data.ts';
import { HISTORY_TEMPLATES } from '../constructed/history-look.ts';
import type { SignatureTemplate } from '../constructed/signature.ts';
import type { TextStates } from '../constructed/signature-text.ts';

/** One mesh of a template: geometry, matrix relative to the actor root, Unity materials per submesh. */
export interface Part {
  name: string;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  mats: MatDef[];
  /** Index of the material whose `_MainTex` is the card's portrait. */
  portrait: number | null;
  order: number;
  /** Drawn without writing depth, as a decal on what is under it (the back plates the combat table borrows). */
  decal?: boolean;
  /** A socket's back plate: drawn only while that side's hero is knocked out (`plateShown`). */
  socket?: 'L' | 'O' | undefined;
}

export interface Template {
  parts: Part[];
  /** Stat text anchors (`AttackUberText`, `HealthUberText`, `CostUberText`) relative to the root. */
  anchors: Record<string, THREE.Matrix4 | undefined>;
  /** Its transform tree, when a clip or a tween moves its parts. */
  rig?: RigData;
  /** The outline's silhouette mask of a `highlight` template (render/silhouette.ts, `outlineMask`). */
  mask?: THREE.Texture;
  /** Makes `mask`'s silhouette when the warm-up left it empty (`fillMasks`); undefined once made. */
  fill?: (() => void) | undefined;
  /** A hand card's outline: its `Highlight_Card_Plane` and the silhouette masks made for it (`handOutline`). */
  outline?: { plane: Part; masks: Map<string, THREE.Texture> };
  /**
   * A spell's root transform where the actor holds it (its prefab root as saved), when `parts` are relative to that root
   * rather than to the actor: the damage splats, which grow about it.
   */
  root?: THREE.Matrix4;
  /** The `UberText` a spell writes its number with (the damage splat's), relative to the spell's root; a secret's "?". */
  label?: UberLabel;
  /**
   * A hand card's curved strip the name is rendered onto (`NameUberText`'s `RenderToTexture` mesh, off in the prefab):
   * its UVs span the name's box. None for a card whose name lies flat (the weapon).
   */
  strip?: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 };
  /**
   * A hand card's rune slots (`CardRuneBanner`), by the rune's node path: how many runes its slot set holds, its place
   * in the set, its material by rune type (`Rune.m_runeAssetTable`: 1 blood, 2 frost, 3 unholy).
   */
  runes?: Readonly<Record<string, RuneSlot>>;
  /** One em of the texts at `anchors`, by the anchor (`UBER_EM`): a signature card's numbers are of several sizes. */
  ems?: Readonly<Record<string, number>>;
  /** Where a signature hand card's text stands shown and away (`constructed/signature-text.ts`); none: always shown. */
  texts?: TextStates;
}

/** The transform tree of a template whose meshes a clip moves (`render/rig.ts`), with the poses the template stands in. */
export interface RigData {
  readonly transforms: readonly { readonly path: string; readonly parent: number; readonly p: readonly number[]; readonly r: readonly number[]; readonly s: readonly number[] }[];
  readonly poses?: Readonly<Record<string, { readonly p?: readonly number[]; readonly r?: readonly number[]; readonly s?: readonly number[] }>>;
}

export interface RuneSlot { count: number; index: number; mats: Readonly<Record<number, MatDef>> }

/**
 * An `UberText` node by the pack's data (docs/assets.md "Text pictures"): its matrix (the text's XY plane, its rotation
 * and scale), one em in its local units (`m_FontSize` x `m_CharacterSize` x `UBER_EM`), its box (`m_Width` x
 * `m_Height`) and whether the text shrinks into it (`m_ResizeToFit`).
 */
export interface UberLabel {
  at: THREE.Matrix4;
  em: number;
  box: readonly [number, number];
  fit: boolean;
  /** Its outline. */
  look: NumLook;
}

export type TemplateName =
  | 'minion' | 'minionGolden' | 'taunt' | 'tauntGolden' | 'tauntStealth' | 'tauntStealthGolden' | 'shield' | 'hero' | 'bob' | 'heroPower' | 'heroPowerGolden'
  | 'button:upgrade' | 'button:refresh' | 'button:freeze'
  | 'poison' | 'venom' | 'windfury' | 'stealth' | 'reborn' | 'deathrattle' | 'trigger' | Badge | 'frozen' | 'splat' | 'tierShield'
  // P2l's statuses: a minion immune, silenced, dormant, with lifesteal, elusive or enraged, a hero frozen (the standard
  // game's spells), a hero immune (`Card_Play_Hero_Immune`).
  | 'immune' | 'silence' | 'dormant' | 'heroFrozen' | 'lifesteal' | 'elusive' | 'enrage' | 'heroImmune'
  // What a hero and a weapon of the standard game have at any moment (`constructed/badges.ts`), and a locked secret's doors.
  | 'heroTaunt' | 'heroStealth' | 'heroWindfury'
  | 'weaponDeathrattle' | 'weaponPoison' | 'weaponLifesteal' | 'weaponImmune' | 'secretLocked'
  // The bolt of a weapon, a location and a hero power that trigger.
  | 'weaponTrigger' | 'locationTrigger' | 'powerTrigger'
  // The rope of a turn's end (`TurnTimer`): its wick, its shadow and the coil it rolls out of (`constructed/rope-view.ts`).
  | 'rope'
  // A Battlegrounds hero's damage splat (`Card_Play_BG_Hero_DamageSplat`); a pack without it draws `splat`.
  | 'heroSplat'
  // P2d actors: Bob's tavern spell with its tier stars and ice, the leaderboard tile, the tier badge, a gold coin, the
  // in-play trinket's medallion.
  | 'bobSpell' | 'bobSpellTier' | 'spellFrozen' | 'leaderTile' | 'leaderTeam' | 'duoPortal' | 'tierBadge' | 'coin' | 'trinket'
  // The glow of a summoned minion (`Card_Play_Ally_Spawn_Minion`).
  | 'summonGlow'
  // The hero's armor shield (`Hero_Armor`, both halves closed) and its attack gem while it attacks.
  | 'armor' | 'heroAttack'
  // The hero with the Epic or the Legendary frame (P2g: `portraits.json` `frame` by the card's rarity).
  | 'hero:epic' | 'hero:legendary'
  // The plane of a minion's outline (`CardStateMgr/Highlight/Highlight_Card_Plane`, hidden in the prefab), normal and golden.
  | 'highlight' | 'highlightGolden'
  // What a look shows only as it changes, and the badges off in the prefab (render/details.ts).
  | DetailTemplate
  // The coins with the tavern's prices (render/price.ts).
  | PriceTemplate
  // The screens and the tables' corner rigs (screens/: `SCREEN_ACTORS`, `SCREEN_SPELLS`, the corners of both tables):
  // built into `Kit.screens`, not `templates`.
  | 'screens'
  // The standard game (P2l, P4t: `constructed/recipes.ts`): its table and actors `std.*`.
  | StdTemplate
  // The signature cards' actors and taunts (`constructed/signature-recipes.ts`).
  | SignatureTemplate;

/**
 * A legendary's dragon (a minion's, a golden one's, a tavern spell's); a taunt's gleam and shards; a reborn minion's shards; the dormant glass's gleams, cracks and glow;
 * the crack of a Spellburst or a Frenzy; a battlecry's glow; a golden minion's glints; an armor's flares and split shield;
 * the light over a Duos team's tile that comes.
 */
export type DetailTemplate =
  | 'dragon' | 'dragonGolden' | 'dragonSpell' | 'tauntFx' | 'tauntFxGolden' | 'rebornShards' | 'dormantFx' | 'spellburst' | 'frenzy' | 'battlecry'
  | 'glints' | 'armorFx' | 'teamGlow';

/** The standard game's templates (P4t): built only for a Constructed replay of a pack with P2l's table. */
export type StdTemplate =
  | 'std:board' | 'std:deck:L' | 'std:deck:O' | 'std:hero' | 'std:heroAttack' | 'std:heroPower' | 'std:heroPower:premium'
  | 'std:weapon' | 'std:weapon:premium' | 'std:location' | 'std:location:premium'
  | 'std:secret:mage' | 'std:secret:hunter' | 'std:secret:paladin' | 'std:secret:rogue' | 'std:secret:wanderer'
  | 'std:quest' | 'std:sigil' | 'std:sigilSpawn' | 'std:mana' | 'std:manaLock' | 'std:hidden'
  | 'std:hand:minion' | 'std:hand:spell' | 'std:hand:weapon' | 'std:hand:location' | 'std:hand:hero'
  | 'std:hand:minion:premium' | 'std:hand:spell:premium' | 'std:hand:weapon:premium' | 'std:hand:location:premium'
  | 'std:hand:hero:premium'
  | 'std:corpses:L' | 'std:corpses:O'
  | 'std:history:card' | 'std:history:attack' | 'std:history:trigger'
  | 'std:fatigue' | 'std:turn' | 'std:mulliganX' | 'std:victory' | 'std:defeat' | 'std:endTurn' | 'std:banner';

export interface Kit {
  boards: { tavern: Part[]; combat: Part[] };
  templates: Partial<Record<TemplateName, Template>>;
  /** The screens' parts and the tables' corner rigs (screens/; the pack's `scene` section only). */
  screens?: ScreenKit;
  /** The leaderboard frame's glow (a part of the tavern board, off in the prefab); drawn over either board. */
  glow?: Part[];
  /** Selection glow textures shared by this scene's hero and card actors. */
  glows?: Map<number, THREE.CanvasTexture>;
  /**
   * Builds the named templates not built yet, downloading only their meshes (review P2d m6). A template the pack
   * lacks stays absent. The scene builds what the replay's frames need before its first step.
   */
  ensure(names: Iterable<TemplateName>): Promise<void>;
  /** The scene section as read (its texture and mesh pools serve the particle effects, K3b); absent for R3D. */
  section?: SecScene;
  /** The tiles' framing and the heroes' frames (`portraits.json`, P2g); absent in a pack built before it. */
  portraits?: PortraitBook;
  /** The column of played cards (`constructed/history-data.ts`); absent in a pack without it. */
  history?: HistoryBook;
  /** A texture of the section's pool by id (a tile's own picture, P2g); null when the pool has none. */
  poolTexture?: (id: string) => TexRef | null;
  /** A material of the section's pool by id (P4t: the card back, a rarity gem, the temporary crystal); null without it. */
  poolMaterial?: (id: string) => MatDef | null;
}

interface R3DTex { id: string; wrap: [number, number] }
interface R3DMat {
  id: string; name: string; shader: string; queue: number;
  tex: Record<string, { tex: string; scale: [number, number]; offset: [number, number] } | undefined>;
  floats: Record<string, number>; colors: Record<string, number[]>;
}
type R3DMesh = RawMesh;
interface R3DNode { path: string; prefab: string; mesh: string; mats: string[]; m: number[]; order?: number }
interface R3DLabel { prefab: string; path: string; m: number[] }
interface R3DScene { nodes: R3DNode[]; meshes: R3DMesh[]; materials: R3DMat[]; textures: R3DTex[]; labels?: R3DLabel[] }
interface R3DPrefab {
  name: string; matrix?: number[]; parent?: [string, string];
  tex_override?: Record<string, Record<string, Record<string, unknown>>>;
}
interface R3DSpec { prefabs: R3DPrefab[] }

/** Where the R3D export of the tavern and combat tables lies (dirs end with `/`). */
export interface R3DSource {
  tavern: string;
  tavernSpec: string;
  combat: string;
  combatSpec: string;
}

/** Actor templates cut out of the staged tables: the instance whose root is the template's root, and its members. */
const GROUPS: Record<string, { scene: 'tavern' | 'combat'; root: string; members: string[] }> = {
  minion: { scene: 'tavern', root: 'ally_0', members: ['ally_0'] },
  minionGolden: { scene: 'tavern', root: 'ally_1_golden', members: ['ally_1_golden'] },
  taunt: { scene: 'tavern', root: 'shop_0', members: ['taunt_on_shop_0'] },
  shield: { scene: 'tavern', root: 'shop_2', members: ['divine_on_shop_2'] },
  hero: { scene: 'tavern', root: 'hero', members: ['hero', 'hero_frame'] },
  bob: { scene: 'tavern', root: 'bob', members: ['bob', 'bob_frame'] },
  heroPower: { scene: 'tavern', root: 'hero_power', members: ['hero_power'] },
  'button:upgrade': { scene: 'tavern', root: 'btn_upgrade', members: ['btn_upgrade'] },
  'button:refresh': { scene: 'tavern', root: 'btn_refresh', members: ['btn_refresh'] },
  'button:freeze': { scene: 'tavern', root: 'btn_freeze', members: ['btn_freeze'] },
};
const BOARDS = { tavern: ['Default_1T_Board'], combat: ['Default_C_Board', 'Bacon_Wrapper_TableTop'] };
/** The price gem: the file has no prices (AC15), so the gem is not drawn. */
const HIDDEN = new Set(['Gem_Mana']);

const json = fetchJson;

function r3dMat(m: R3DMat, dir: string, wraps: Map<string, [number, number]>): MatDef {
  const tex: Record<string, TexRef | undefined> = {};
  for (const [slot, t] of Object.entries(m.tex)) {
    if (!t) continue;
    const w = wraps.get(t.tex) ?? [0, 0];
    tex[slot] = { url: inPack(`tex/${t.tex}.png`, dir), scale: t.scale, offset: t.offset, clamp: [w[0] === 1, w[1] === 1] };
  }
  return { name: m.name, shader: m.shader, queue: m.queue, tex, floats: m.floats, colors: m.colors };
}

function base(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

async function loadR3D(dir: string, specUrl: string): Promise<{ scene: R3DScene; spec: R3DSpec; geos: Map<string, THREE.BufferGeometry>; mats: Map<string, MatDef> }> {
  const [scene, spec] = await Promise.all([json<R3DScene>(`${dir}scene.json`), json<R3DSpec>(specUrl)]);
  const wraps = new Map(scene.textures.map((t) => [t.id, t.wrap] as const));
  const mats = new Map(scene.materials.map((m) => [m.id, r3dMat(m, dir, wraps)] as const));
  const geos = new Map<string, THREE.BufferGeometry>();
  await Promise.all(scene.meshes.map(async (g) => {
    const url = inPack(`mesh/${g.id}.bin`, dir);
    geos.set(g.id, meshGeometry(g, await fetchBuffer(url)));
  }));
  return { scene, spec, geos, mats };
}

function partsOf(
  loaded: Awaited<ReturnType<typeof loadR3D>>, members: readonly string[], root: THREE.Matrix4 | null,
  portraits: Map<string, Map<string, number>>,
): Part[] {
  const inv = root ? root.clone().invert() : null;
  const out: Part[] = [];
  loaded.scene.nodes.forEach((n, i) => {
    if (!members.includes(n.prefab) || HIDDEN.has(base(n.path))) return;
    const geometry = loaded.geos.get(n.mesh);
    if (!geometry) return;
    const world = new THREE.Matrix4().fromArray(n.m);
    const matrix = inv ? inv.clone().multiply(world) : world;
    const mats = n.mats.map((id) => loaded.mats.get(id)).filter((m): m is MatDef => m !== undefined);
    out.push({ name: n.path, geometry, matrix, mats, portrait: portraits.get(n.prefab)?.get(base(n.path)) ?? null, order: n.order ?? i });
  });
  return out;
}

async function loadR3DKit(src: R3DSource): Promise<Pick<Kit, 'boards' | 'templates'>> {
  const [tavern, combat] = await Promise.all([loadR3D(src.tavern, src.tavernSpec), loadR3D(src.combat, src.combatSpec)]);
  const roots = new Map<string, THREE.Matrix4>();
  const portraits = new Map<string, Map<string, number>>();
  for (const p of [...tavern.spec.prefabs, ...combat.spec.prefabs]) {
    if (p.matrix) roots.set(p.name, new THREE.Matrix4().fromArray(p.matrix));
    for (const [node, byIndex] of Object.entries(p.tex_override ?? {})) {
      for (const [index, slots] of Object.entries(byIndex)) {
        if ('_MainTex' in slots) {
          let m = portraits.get(p.name);
          if (!m) portraits.set(p.name, (m = new Map<string, number>()));
          m.set(node, Number(index));
        }
      }
    }
  }
  const templates: Partial<Record<TemplateName, Template>> = {};
  for (const [name, g] of Object.entries(GROUPS)) {
    const loaded = g.scene === 'tavern' ? tavern : combat;
    const root = roots.get(g.root);
    if (!root) continue;
    const inv = root.clone().invert();
    const anchors: Record<string, THREE.Matrix4> = {};
    for (const l of loaded.scene.labels ?? []) {
      if (g.members.includes(l.prefab)) anchors[base(l.path)] = inv.clone().multiply(new THREE.Matrix4().fromArray(l.m));
    }
    templates[name as TemplateName] = { parts: partsOf(loaded, g.members, root, portraits), anchors };
  }
  return {
    boards: { tavern: partsOf(tavern, BOARDS.tavern, null, portraits), combat: partsOf(combat, BOARDS.combat, null, portraits) },
    templates,
  };
}

interface PackTexSlot { file?: string; scale?: [number, number]; offset?: [number, number]; empty?: boolean; missing?: string }
interface PackMat {
  name: string; shader: string; renderQueue: number; textures: Record<string, PackTexSlot>;
  floats: Record<string, number>; colors: Record<string, number[]>;
}
interface PackNode {
  path: string; matrix: number[]; active: boolean; enabled: boolean;
  mesh: { file: string; submeshes: number }; materials: { file: string }[];
}
export interface PackModel { prefab: string; nodes: PackNode[] }

/** glTF stores the client mesh mirrored on X with `v` flipped (docs/assets.md); back to Unity's convention. */
export function unmirrorMatrix(m: readonly number[]): THREE.Matrix4 {
  const a = [...m];
  for (const i of [1, 2, 3, 4, 8, 12]) a[i] = -(a[i] ?? 0);
  return new THREE.Matrix4().fromArray(a);
}

interface GltfAccessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }
interface GltfJson {
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material?: number }[] }[];
  accessors: GltfAccessor[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/**
 * Reads a glTF binary written by the pipeline (float attributes, uint32 indices) into Unity-space geometry. Every
 * chunk, view and accessor is checked against the file first (review m3): a broken file is a `PackError`.
 */
export function readGlb(bytes: ArrayBuffer): THREE.BufferGeometry {
  const fail = (why: string): never => {
    throw new PackError(`glb: ${why}`);
  };
  if (bytes.byteLength < 28) fail('shorter than a header and two chunk headers');
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== 0x46546c67) fail('not a glTF binary');
  const jsonLen = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a) fail('the first chunk is not JSON');
  if (28 + jsonLen > bytes.byteLength) fail('the JSON chunk runs past the file');
  let gltf: GltfJson | null = null;
  try {
    gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLen))) as GltfJson;
  } catch {
    fail('the JSON chunk does not parse');
  }
  const doc = gltf as GltfJson;
  const binLen = view.getUint32(20 + jsonLen, true);
  if (view.getUint32(24 + jsonLen, true) !== 0x004e4942) fail('the second chunk is not BIN');
  const binStart = 28 + jsonLen;
  if (binStart + binLen > bytes.byteLength) fail('the BIN chunk runs past the file');
  const read = (i: number | undefined, componentType: 5125 | 5126, type: string): Float32Array | Uint32Array => {
    const a = i === undefined ? undefined : doc.accessors[i];
    if (!a) return fail(`accessor ${String(i)} is missing`);
    if (a.componentType !== componentType || a.type !== type) fail(`accessor ${String(i)} is ${String(a.componentType)} ${a.type}, ${String(componentType)} ${type} expected`);
    const bv = doc.bufferViews[a.bufferView];
    if (!bv) return fail(`buffer view ${String(a.bufferView)} is missing`);
    const n = a.count * (COMPONENTS[type] ?? 1);
    const viewAt = bv.byteOffset ?? 0;
    const at = a.byteOffset ?? 0;
    const start = viewAt + at;
    const whole = (v: number): boolean => Number.isInteger(v) && v >= 0;
    if (!whole(n) || !whole(viewAt) || !whole(at) || !whole(bv.byteLength) || at + n * 4 > bv.byteLength || start + n * 4 > binLen) {
      fail(`accessor ${String(i)} runs past its view or the BIN chunk`);
    }
    const off = binStart + start;
    return componentType === 5125 ? new Uint32Array(bytes.slice(off, off + n * 4)) : new Float32Array(bytes.slice(off, off + n * 4));
  };
  const prims = doc.meshes[0]?.primitives ?? [];
  const first = prims[0];
  if (!first) return fail('no primitives');
  const attr = first.attributes;
  const pos = read(attr.POSITION, 5126, 'VEC3') as Float32Array;
  const count = pos.length / 3;
  for (let i = 0; i < pos.length; i += 3) pos[i] = -(pos[i] as number);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  let nrm: Float32Array;
  if (attr.NORMAL !== undefined) {
    nrm = read(attr.NORMAL, 5126, 'VEC3') as Float32Array;
    if (nrm.length !== count * 3) fail('NORMAL count differs from POSITION');
    for (let i = 0; i < nrm.length; i += 3) nrm[i] = -(nrm[i] as number);
  } else {
    nrm = new Float32Array(count * 3);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const uvOf = (i: number | undefined): Float32Array => {
    if (i === undefined) return new Float32Array(count * 2);
    const uv = read(i, 5126, 'VEC2') as Float32Array;
    if (uv.length !== count * 2) fail('TEXCOORD count differs from POSITION');
    for (let k = 1; k < uv.length; k += 2) uv[k] = 1 - (uv[k] as number);
    return uv;
  };
  const uv0 = new THREE.BufferAttribute(uvOf(attr.TEXCOORD_0), 2);
  geo.setAttribute('uv', uv0);
  geo.setAttribute('uv1x', attr.TEXCOORD_1 !== undefined ? new THREE.BufferAttribute(uvOf(attr.TEXCOORD_1), 2) : uv0);
  geo.setAttribute('color4', new THREE.BufferAttribute(new Float32Array(count * 4).fill(1), 4));
  const lists = prims.map((p, gi) => {
    const l = read(p.indices, 5125, 'SCALAR') as Uint32Array;
    indicesWithin(l, count, `glb primitive ${String(gi)}`);
    return l;
  });
  const idx = new Uint32Array(lists.reduce((n, l) => n + l.length, 0));
  let at = 0;
  lists.forEach((l, gi) => {
    // Back to Unity's winding.
    for (let k = 0; k + 2 < l.length; k += 3) {
      idx[at + k] = l[k] as number;
      idx[at + k + 1] = l[k + 2] as number;
      idx[at + k + 2] = l[k + 1] as number;
    }
    geo.addGroup(at, l.length, gi);
    at += l.length;
  });
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

function packMat(m: PackMat, baseUrl: string): MatDef {
  const tex: Record<string, TexRef | undefined> = {};
  for (const [slot, t] of Object.entries(m.textures)) {
    if (!t.file) continue;
    tex[slot] = { url: inPack(t.file, baseUrl), scale: t.scale ?? [1, 1], offset: t.offset ?? [0, 0], clamp: [false, false] };
  }
  return { name: m.name, shader: m.shader, queue: m.renderQueue, tex, floats: m.floats, colors: m.colors };
}

/** Keyword spells from the pack's `models` until the `scene` section is in the pack: key, nodes, a scale where the
 * prefab rests in its zero pose. */
const PACK_PARTS: { name: TemplateName; key: string; nodes: string[]; scale?: number }[] = [
  { name: 'poison', key: 'minion.poison', nodes: ['PoisonousModel'] },
  { name: 'venom', key: 'minion.venom', nodes: ['VenomousModel'] },
  { name: 'windfury', key: 'minion.windfury', nodes: ['WindCurl3', 'WindCurl3b'] },
  { name: 'stealth', key: 'minion.stealth', nodes: ['Stealth', 'Stealth_InnerShadow'] },
  { name: 'reborn', key: 'minion.reborn', nodes: ['mesh_EdgeGlow', 'mesh_EdgeGlow_Underlay'] },
  { name: 'deathrattle', key: 'minion.deathrattle', nodes: ['DeathRattleSkull'] },
  // The taunt FSM grows the shield from 0.1 to 0.9776 (research-3d.md section 4).
  { name: 'tauntGolden', key: 'minion.taunt.golden', nodes: ['Taunt_Shield_mesh'], scale: 0.9776 },
  { name: 'splat', key: 'fx.damage', nodes: ['BloodSplat_mesh'] },
];

async function loadPackKit(models: Readonly<Record<string, PackModel | undefined>>, baseUrl: string): Promise<Partial<Record<TemplateName, Template>>> {
  const matCache = new Map<string, Promise<MatDef>>();
  const mat = (file: string): Promise<MatDef> => {
    let p = matCache.get(file);
    if (!p) matCache.set(file, (p = Promise.resolve(inPack(file, baseUrl)).then((u) => json<PackMat>(u)).then((m) => packMat(m, baseUrl))));
    return p;
  };
  const out: Partial<Record<TemplateName, Template>> = {};
  await Promise.all(PACK_PARTS.map(async (spec) => {
    const model = models[spec.key];
    if (!model) return;
    const nodes = model.nodes.filter((n) => spec.nodes.includes(base(n.path)));
    const parts = await Promise.all(nodes.map(async (n, i): Promise<Part> => {
      const geometry = readGlb(await fetchBuffer(inPack(n.mesh.file, baseUrl)));
      const matrix = unmirrorMatrix(n.matrix);
      if (spec.scale !== undefined) {
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        matrix.decompose(p, q, s);
        matrix.compose(p, q, new THREE.Vector3(Math.sign(s.x) * spec.scale, Math.sign(s.y) * spec.scale, Math.sign(s.z) * spec.scale));
      }
      const mats = await Promise.all(n.materials.map((m) => mat(m.file)));
      return { name: n.path, geometry, matrix, mats, portrait: null, order: i };
    }));
    out[spec.name] = { parts, anchors: {} };
  }));
  return out;
}

/** The section's pool textures as material slots (whole texture, its own wrap). */
function poolTextures(scene: SecScene, packBase: string): (id: string) => TexRef | null {
  const files = new Map(scene.textures.map((t) => [t.id, t] as const));
  return (id) => {
    const t = files.get(id);
    if (!t?.file) return null;
    const wrap = t.wrap ?? [0, 0];
    return { url: inPack(t.file, packBase), scale: [1, 1], offset: [0, 0], clamp: [wrap[0] === 1, wrap[1] === 1] };
  };
}

/** Frees the GPU buffers of every mesh of the boards and templates. */
export function disposeKit(kit: Kit): void {
  kit.glows?.forEach(texture => { texture.dispose(); });
  kit.glows?.clear();
  const geos = new Set<THREE.BufferGeometry>();
  for (const p of [...kit.boards.tavern, ...kit.boards.combat, ...(kit.glow ?? [])]) geos.add(p.geometry);
  for (const t of Object.values(kit.templates)) {
    for (const p of t.parts) geos.add(p.geometry);
    t.mask?.dispose();
    if (t.outline) geos.add(t.outline.plane.geometry);
    for (const m of t.outline?.masks.values() ?? []) m.dispose();
  }
  for (const p of screenParts(kit.screens)) geos.add(p.geometry);
  for (const g of geos) g.dispose();
}

/** The host can start the section requests in parallel with the card database. */
export type SectionReads = ReadonlyMap<string, Promise<Uint8Array | null>>;

async function sectionJson<T>(url: string, reads?: SectionReads): Promise<T> {
  const bytes = await reads?.get(url);
  const text = bytes ? new TextDecoder().decode(bytes) : await fetchText(url, 32 * 1024 * 1024);
  return JSON.parse(text) as T;
}

/**
 * Loads the boards and the templates `want` names (every one when not given); rejects with `PackError` when the boards
 * or the minion cannot be built. `read`: the pack's scene section as soon as it is read, before its meshes.
 * `onBoard` gets the opening board's texture references as its mesh dependencies are discovered.
 */
export async function loadKit(
  src: SceneSource, models: Readonly<Record<string, PackModel | undefined>>, packBase: string, want?: Iterable<TemplateName>,
  read?: (section: SecScene) => void, sectionReads?: SectionReads, onBoard?: (ref: TexRef) => void,
): Promise<Kit> {
  try {
    return await buildKit(src, models, packBase, want, read, sectionReads, onBoard);
  } catch (e) {
    throw e instanceof PackError ? e : new PackError(`scene: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

async function buildKit(
  src: SceneSource, models: Readonly<Record<string, PackModel | undefined>>, packBase: string, want?: Iterable<TemplateName>,
  read?: (section: SecScene) => void, sectionReads?: SectionReads, onBoard?: (ref: TexRef) => void,
): Promise<Kit> {
  let kit: Kit;
  if (src.kind === 'section') {
    if (src.meshPack) useMeshPack(src.meshPack.url, src.meshPack.places, sectionReads?.get(src.meshPack.url));
    // The section is the only source of actors and boards when the pack has it (P2b).
    // The standard table's column of played cards: optional, as what it is made of.
    const column = want && src.layout && src.history && [...want].some((n) => HISTORY_TEMPLATES.some((t) => t === n))
      ? Promise.all([src.layout, src.history].map((f) => sectionJson<unknown>(f, sectionReads))).catch(() => null) : null;
    const [scene, fsm, portraits, shaders] = await Promise.all([
      sectionJson<SecScene>(src.file, sectionReads),
      src.fsm ? sectionJson<FsmDoc>(src.fsm, sectionReads).catch(() => null) : Promise.resolve(null),
      // Without it (or broken) the tiles draw the hero's art at the mesh's UVs and every hero the Default frame.
      src.portraits ? sectionJson<unknown>(src.portraits, sectionReads).then(readPortraits, () => null) : Promise.resolve(null),
      // Without it the materials keep the look of a pack without formulas.
      src.shaders ? sectionJson<unknown>(src.shaders, sectionReads).catch(() => null) : Promise.resolve(null),
    ]);
    readFormulas(shaders);
    read?.(scene);
    kit = await sectionKit(scene, fsm, packBase, fetchBuffer, want, onBoard);
    kit.section = scene;
    if (portraits) kit.portraits = portraits;
    const [layout, cards] = (await column) ?? [];
    const history = layout && cards ? readHistory(scene, layout, cards, { hierarchy }) : null;
    if (history) kit.history = history;
    kit.poolTexture = poolTextures(scene, packBase);
  } else {
    readFormulas(null);
    const [r3d, pack] = await Promise.all([loadR3DKit(src.src), loadPackKit(models, packBase).catch(() => ({}))]);
    // The R3D export is read whole: there is nothing to build later.
    kit = { boards: r3d.boards, templates: { ...r3d.templates, ...pack }, ensure: () => Promise.resolve() };
  }
  // A Constructed replay on P2l's table needs neither Battlegrounds table (P4t).
  if (!kit.templates.minion || (kit.boards.tavern.length === 0 && !kit.templates['std:board'])) throw new PackError('scene: no minion template or tavern board');
  return kit;
}
