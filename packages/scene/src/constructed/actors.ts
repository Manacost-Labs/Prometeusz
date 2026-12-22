// The standard game's actors on P2l's table (P4t): the client's prefabs `std.*` of the pack (docs/assets.md "The
// standard game (P2l)") built from the templates of `recipes.ts`, each drawing one `Obj` of `snapshotStandard`. What
// the client's code switches (the deck's thickness, the crystals' states, a frame's class, the rarity gem, the
// legendary dragon, the sheath doors, a used hero power turned over) is switched here from the object; what the data
// do not say is marked калибровка. A card the pack does not know is drawn as before (the CDN's render, P4r).
import type { CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import type { Obj, ObjKind } from '../model.ts';
import {
  Actor, ARMOR_EM, CARD_H, CARD_W, flatMaterial, flatQuad, GEM_FIT, GemJump, handOutline, healthGem, Num, partMeshes, placeArmor, Splat,
  STAT_EM, type ActorContext, type Outline,
} from '../render/actors.ts';
import { ArmorShield } from '../render/changes.ts';
import type { Part, StdTemplate, Template } from '../render/kit.ts';
import { actorFx, setMainTexture, type ActorFx, type MatDef, type SceneMaterial } from '../render/materials.ts';
import { formatStat, TONES } from '../render/numbers.ts';
import { anisotropy } from '../render/quality.ts';
import { armorShift, hierarchy, type SecScene } from '../render/section.ts';
import { projected, type Picture } from '../render/silhouette.ts';
import { meshes, ORDER, Veil, Words } from '../screens/actors.ts';
import { eulerQuat, sample, type Clip } from '../screens/clips.ts';
import type { WordsRect } from '../pack.ts';
import { CostGem, costTone, gemOf, isManaGem } from './cost-gem.ts';
import { crystalAt } from './mana.ts';
import { STD } from './layout.ts';
import { effectVisual, PlayEffect } from './play-effects.ts';
import { eliteNode, handTemplate, LOCATION_FRAME } from './recipes.ts';
import { readLook, STD_KEYS, type CardLook, type LiveText } from './standard.ts';

/**
 * One em of a number's `UberText` in the units of its node (`m_FontSize` x `m_CharacterSize` x `UBER_EM`), where it is not
 * `STAT_EM` (65 x 6.5): a hand card's cost 65 x 8, a golden weapon's stats and a golden hero power's cost 50 x 8, the
 * mana counters 40 x 7. The node's own scale comes with its anchor (`Num`'s `uber`).
 */
export const STD_EM = { cost: 0.52, premium: 0.4, mana: 0.28 } as const;

/** A card's legendary dragon (`Actor.m_eliteObject`) shows for the card data's `elite`; older data name the rarity only. */
const isElite = (look: CardLook): boolean => look.elite || look.rarity === 'LEGENDARY';

/** The hero in play (`Card_Play_Hero`): portrait, health, armor, the attack gem while it has attack, damage splat. */
class StdHeroActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly health: Num;
  private readonly armor: Num;
  private readonly armorIcon: THREE.Group | null;
  /** The shield's coming and going (`Obj.armorTurn`). */
  private readonly shield: ArmorShield | null;
  private readonly attack: { gem: THREE.Group; num: Num } | null;
  private readonly jump: GemJump;
  private splat: Splat | null = null;

  constructor(ctx: ActorContext) {
    super('hero', ctx);
    const card = this.build('std:hero', this.portraits);
    const anchors = this.template('std:hero')?.anchors ?? {};
    const at = anchors.HealthUberText ?? null;
    this.health = new Num(ctx.digits, this.fx.fade, STAT_EM, at, { fit: GEM_FIT, uber: true });
    this.jump = new GemJump([...healthGem(card), this.health.mesh], at);
    const shield = this.template('armor');
    this.armorIcon = shield ? this.build('armor') : null;
    const shift = armorShift(ctx.kit.section, 'std.hero', ctx.phone === true);
    const text = this.armorIcon && placeArmor(this.armorIcon, shield?.anchors.ArmorText, shift);
    this.shield = this.armorIcon && new ArmorShield(this.host(), this.armorIcon, shift);
    this.armor = new Num(ctx.digits, this.fx.fade, ARMOR_EM, text, { fit: GEM_FIT, uber: true });
    this.body.add(this.health.mesh, this.armor.mesh);
    this.owned.push(this.health, this.armor);
    if (this.template('std:heroAttack')) {
      const gem = this.build('std:heroAttack');
      const num = new Num(ctx.digits, this.fx.fade, STAT_EM, anchors.AttackUberText ?? null, { fit: GEM_FIT, uber: true });
      this.body.add(num.mesh);
      this.owned.push(num);
      this.attack = { gem, num };
    } else {
      this.attack = null;
    }
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.health.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    this.jump.set(o.hurt);
    this.armor.set(String(o.armor), TONES.plain, o.armor > 0);
    this.shield?.draw(o);
    if (this.attack) {
      this.attack.gem.visible = o.attack > 0;
      this.attack.num.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], o.attack > 0);
    }
    if (o.splat > 0 && !this.splat) {
      this.splat = new Splat(this, this.ctx, this.mats, 'heroSplat', 1.2);
      this.owned.push(this.splat);
    }
    this.splat?.set(o.splat, o.splatValue);
    // Frozen: the client's ice shell and frost over the portrait (`Card_Play_Hero_Frozen`), built when first needed.
    if (o.frozen && !this.ice && this.template('heroFrozen')) this.ice = this.build('heroFrozen');
    if (this.ice) this.ice.visible = o.frozen;
    // Immune: the hero's own bubble (`Card_Play_Hero_Immune`, the hero's spell table type 13), at its size.
    if (o.immune && !this.bubble && this.template('heroImmune')) this.bubble = this.build('heroImmune');
    if (this.bubble) this.bubble.visible = o.immune;
  }

  private ice: THREE.Group | null = null;
  private bubble: THREE.Group | null = null;
}

/**
 * The template of a kind with a golden prefab of its own (`std:<kind>:premium`, P2l/P4t): the golden one for a golden
 * object when the pack has it, else the plain one.
 */
export function premiumOr(plain: StdTemplate, premium: StdTemplate, golden: boolean, has: (t: StdTemplate) => boolean): StdTemplate {
  return golden && has(premium) ? premium : plain;
}

/** The hero power with its cost; a used one lies turned over (`Obj.roll`, the snapshot's); a golden one gold-framed. */
class StdPowerActor extends Actor {
  private portraits: SceneMaterial[] = [];
  private group: THREE.Group | null = null;
  private golden: boolean | null = null;
  private cost: Num | null = null;
  private gems: THREE.Object3D[] = [];

  constructor(ctx: ActorContext) {
    super('heroPower', ctx);
  }

  private make(golden: boolean): void {
    this.group?.removeFromParent();
    this.cost?.dispose();
    for (const m of this.mats.splice(0)) m.dispose();
    const name = premiumOr('std:heroPower', 'std:heroPower:premium', golden, (t) => this.template(t) !== undefined);
    this.portraits = [];
    this.group = this.build(name, this.portraits);
    this.gems = this.group.children.filter((m) => isManaGem(m.name));
    const em = name === 'std:heroPower:premium' ? STD_EM.premium : STAT_EM;
    this.cost = new Num(this.ctx.digits, this.fx.fade, em, this.template(name)?.anchors.CostUberText ?? null, { fit: GEM_FIT, uber: true });
    this.body.add(this.cost.mesh);
    this.golden = golden;
  }

  protected update(o: Obj): void {
    if (this.golden !== o.golden) this.make(o.golden);
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    // The gem and its cost belong to the face up. Taller than the token's rim, the gem would stick out behind the back.
    const faceUp = Math.abs(o.roll) < 90;
    for (const gem of this.gems) gem.visible = faceUp;
    this.cost?.set(String(readLook(o.look).cost), TONES.plain, faceUp);
  }

  override dispose(): void {
    this.cost?.dispose();
    super.dispose();
  }
}

/**
 * The prefab instances whose clips the standard actors play (`loadInstanceClips`): the weapon's sheath doors, a
 * secret's birth and sheath (`Secret_SpawnIn`, `Secret_SheathOn`/`Off` are one clip each for every class with them;
 * the mage's instance has all three, the wanderer has no sheath) with its flash and rune (the hunter's instance has the
 * rune's clip of the hunter, the paladin and the rogue).
 */
export const STD_CLIP_INSTANCES = ['actors.std.weapon', 'actors.std.secret.mage', 'actors.std.secret.hunter'] as const;

/** The instances whose clips a replay plays: a location's (1 MB) only when one is seen in play. */
export function stdClipInstances(replay: Pick<CnReplay, 'steps'>): readonly string[] {
  const location = replay.steps.some((s) => s.frame.cards.some((c) => c.type === 'LOCATION' && c.zone === 'PLAY'));
  return location ? [...STD_CLIP_INSTANCES, 'actors.std.location'] : STD_CLIP_INSTANCES;
}

/** A new secret's flash as it is born and its rune after (the FSM's Birth, States 1 and 2), each on its quad. */
export const SECRET_FLASH_CLIP = 'Armor_Spawn_flash';
export const secretRuneClip = (look: string): string => (/:(hunter|paladin|rogue)$/.test(look) ? 'Secret_Runes_Hunter' : 'Secret_Runes');

/** A secret's birth: the client's clip on its `Card_InPlay_Secret` node (the FSM's Birth plays it), 0.55 s. */
export const SECRET_BIRTH_CLIP = 'Secret_SpawnIn';

/**
 * A secret's sheath going on and off: the client's clips on its node (the FSM's Idle and Death states play them):
 * a hop of the node, and `Card_InPlay_Secret_Sheath` switched on (at 0.25 of 0.5 s) or off (at 0.167 of 0.333 s).
 */
export const SECRET_SHEATH_CLIPS = { on: 'Secret_SheathOn', off: 'Secret_SheathOff' } as const;

const BIRTH_P = [0, 0, 0];
const BIRTH_R = [0, 0, 0, 1];
const BIRTH_S = [1, 1, 1];
const birthV = new THREE.Vector3();
const birthQ = new THREE.Quaternion();
const birthS = new THREE.Vector3();
const birthEnd = new THREE.Matrix4();

/** The node's local transform by the clip's root curves at `t` s (Unity space), into `out`. */
function rootPoseAt(clip: Clip, t: number, out: THREE.Matrix4): THREE.Matrix4 {
  BIRTH_P.fill(0); BIRTH_R.fill(0); BIRTH_R[3] = 1; BIRTH_S.fill(1);
  for (const c of clip.curves) {
    if (c.path !== '') continue;
    if (c.prop === 'position') sample(c.keys, t, BIRTH_P);
    else if (c.prop === 'rotation') sample(c.keys, t, BIRTH_R);
    else if (c.prop === 'scale') sample(c.keys, t, BIRTH_S);
  }
  return out.compose(birthV.fromArray(BIRTH_P), birthQ.fromArray(BIRTH_R).normalize(), birthS.fromArray(BIRTH_S));
}

/**
 * A secret `left` of its birth to play (1 at its start, 0 born), written into `out`: the change the clip makes to its
 * node's local transform, the clip's pose at that time over its last (the node at rest). None born or without the clip.
 */
export function secretBirthInto(clip: Clip | undefined, left: number, out: THREE.Matrix4): THREE.Matrix4 {
  out.identity();
  const l = Math.min(Math.max(left, 0), 1);
  if (!clip || l <= 0) return out;
  rootPoseAt(clip, clip.length, birthEnd).invert();
  return rootPoseAt(clip, (1 - l) * clip.length, out).multiply(birthEnd);
}

const SHEATH_FLAG = [1];

/**
 * A secret's sheath at `sheath` (0 off, 1 on), going on while `used` else off, by `clip` (the one going that way):
 * the clip's change to its node into `out` (none at rest or without the clip), and whether the sheath is drawn (the
 * clip's `m_IsActive` on `Card_InPlay_Secret_Sheath`; without the clip, on from half way).
 */
export function secretSheathInto(clip: Clip | undefined, used: boolean, sheath: number, out: THREE.Matrix4): boolean {
  out.identity();
  const s = Math.min(Math.max(sheath, 0), 1);
  const done = used ? s : 1 - s;
  if (!clip || done >= 1) return s >= 0.5;
  const t = done * clip.length;
  rootPoseAt(clip, clip.length, birthEnd).invert();
  rootPoseAt(clip, t, out).multiply(birthEnd);
  const flag = clip.curves.find((c) => c.prop === 'float' && c.attr === 'm_IsActive' && c.path.endsWith('Card_InPlay_Secret_Sheath'));
  return flag ? (sample(flag.keys, t, SHEATH_FLAG)[0] ?? 0) >= 0.5 : s >= 0.5;
}

/** The weapon's doors closing (`used`) and opening: the client's clips on `Sheathe_meshes` (clips.json). */
export const SHEATH_CLIPS = { close: 'HeroWeapon_Sheathe', open: 'HeroWeapon_UnSheathe' } as const;

/** A sheath door's pose: its turn (quaternion, Unity space) and whether it is drawn. */
export interface DoorPose {
  r: number[];
  on: boolean;
}

const DOOR_ANGLES = [0, 0, 0];
const DOOR_FLAG = [0];

/**
 * A sheath door (`door`, its node's name) of a weapon at `sheath` (0 open, 1 closed), closing while `used` else
 * opening, written into `out`: the clip's curves in its own time (later curves over earlier, as the client's euler
 * angles over their baked quaternion; `m_Enabled` switches it), else the pose it ends in (closed and drawn, open and
 * hidden). The door's saved turn is none (scene.json `Sheathe_meshes/WeaponSheatheDoor*_mesh`).
 */
export function doorPoseInto(clip: Clip | undefined, door: string, used: boolean, sheath: number, out: DoorPose): DoorPose {
  out.r[0] = 0; out.r[1] = 0; out.r[2] = 0; out.r[3] = 1;
  const s = Math.min(Math.max(sheath, 0), 1);
  const share = used ? s : 1 - s;
  out.on = used || s > 0;
  if (!clip || share >= 1) return out;
  const t = share * clip.length;
  for (const c of clip.curves) {
    if (c.path !== door) continue;
    if (c.prop === 'rotation') sample(c.keys, t, out.r);
    else if (c.prop === 'euler') eulerQuat(sample(c.keys, t, DOOR_ANGLES), out.r);
    else if (c.prop === 'float' && c.attr === 'm_Enabled') out.on = (sample(c.keys, t, DOOR_FLAG)[0] ?? 1) >= 0.5;
  }
  return out;
}

/**
 * The planar map of a mesh's second UV set over its vertices' x and z (least squares): u, v = a·x + b·z + c, as a
 * matrix taking a vertex to (u, v). Null when the set is not planar there (an error over 1e-3) or the mesh too small.
 */
export function planarUv(geo: THREE.BufferGeometry): THREE.Matrix4 | null {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv1x');
  if (pos.count < 3 || uv.count !== pos.count) return null;
  // Normal equations of [x z 1] · k = u (and v).
  const m = new THREE.Matrix3();
  const e = m.elements;
  e.fill(0);
  const bu = new THREE.Vector3();
  const bv = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const r = [pos.getX(i), pos.getZ(i), 1];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) e[b * 3 + a] = (e[b * 3 + a] ?? 0) + (r[a] ?? 0) * (r[b] ?? 0);
    bu.addScaledVector(new THREE.Vector3(...r), uv.getX(i));
    bv.addScaledVector(new THREE.Vector3(...r), uv.getY(i));
  }
  if (Math.abs(m.determinant()) < 1e-12) return null;
  const inv = m.clone().invert();
  const ku = bu.applyMatrix3(inv);
  const kv = bv.applyMatrix3(inv);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (Math.abs(ku.x * x + ku.y * z + ku.z - uv.getX(i)) > 1e-3 || Math.abs(kv.x * x + kv.y * z + kv.z - uv.getY(i)) > 1e-3) return null;
  }
  return new THREE.Matrix4().set(ku.x, 0, ku.y, ku.z, kv.x, 0, kv.y, kv.z, 0, 0, 0, 0, 0, 0, 0, 1);
}

/** The client's screen categories in a `TransformOverride` (`m_screenCategory`). */
const SCREEN = { pc: 4, phone: 1 } as const;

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
  const k = Array.isArray(f?.m_screenCategory) ? f.m_screenCategory.indexOf(phone ? SCREEN.phone : SCREEN.pc) : -1;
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

/** A weapon or a location in play: its prefab with the legendary dragon only for a legendary. */
abstract class CardInPlay extends Actor {
  protected buildCard(name: StdTemplate, portraits: SceneMaterial[], elite: boolean): THREE.Group {
    const g = new THREE.Group();
    const parts = this.template(name)?.parts.filter((p) => elite || !eliteNode(p.name)) ?? [];
    this.add(partMeshes(parts, this.ctx, this.fx, this.mats, portraits), g);
    this.body.add(g);
    return g;
  }
}

/** A weapon in its socket (`Card_Play_Weapon`): attack and durability; the sheath doors outside its side's turn. */
class StdWeaponActor extends CardInPlay {
  private portraits: SceneMaterial[] = [];
  private group: THREE.Group | null = null;
  private built = '';
  private attack: Num | null = null;
  private health: Num | null = null;
  private doors: { mesh: THREE.Object3D; rest: THREE.Matrix4; name: string; mask: THREE.Matrix4 | null }[] = [];
  private readonly pose: DoorPose = { r: [0, 0, 0, 1], on: false };
  private readonly turn = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();

  constructor(ctx: ActorContext) {
    super('weapon', ctx);
  }

  private make(golden: boolean, elite: boolean): void {
    this.group?.removeFromParent();
    this.attack?.dispose();
    this.health?.dispose();
    for (const m of this.mats.splice(0)) m.dispose();
    const name = premiumOr('std:weapon', 'std:weapon:premium', golden, (t) => this.template(t) !== undefined);
    this.portraits = [];
    this.group = this.buildCard(name, this.portraits, elite);
    const anchors = this.template(name)?.anchors ?? {};
    const premium = name === 'std:weapon:premium';
    const em = premium ? STD_EM.premium : STAT_EM;
    // The plain prefab is laid out for a phone: the sword and the shield go where `TransformOverride` has them on a PC.
    const stat = (object: 'AttackObject' | 'HealthObject', at: THREE.Matrix4 | undefined): Num => {
      const shift = overrideShift(this.ctx.kit.section, premium ? 'std.weapon.premium' : 'std.weapon', `/${object}`, this.ctx.phone === true);
      if (shift) for (const m of this.group?.children ?? []) if (m.name.includes(`/${object}/`)) m.matrix.premultiply(shift);
      return new Num(this.ctx.digits, this.fx.fade, em, at ? (shift ? shift.multiply(at) : at) : null, { fit: GEM_FIT, uber: true });
    };
    this.attack = stat('AttackObject', anchors.AttackUberText);
    this.health = stat('HealthObject', anchors.HealthUberText);
    this.body.add(this.attack.mesh, this.health.mesh);
    this.doors = this.group.children
      .filter((m) => m.name.includes('/Sheathe_meshes/'))
      .map((mesh) => ({
        mesh, rest: mesh.matrix.clone(), name: mesh.name.slice(mesh.name.lastIndexOf('/') + 1),
        mask: mesh instanceof THREE.Mesh ? planarUv(mesh.geometry as THREE.BufferGeometry) : null,
      }));
  }

  protected update(o: Obj): void {
    const elite = isElite(readLook(o.look));
    const built = `${String(o.golden)}|${String(elite)}`;
    if (this.built !== built) {
      this.built = built;
      this.make(o.golden, elite);
    }
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.attack?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
    this.health?.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    const clip = this.ctx.clip?.(o.used ? SHEATH_CLIPS.close : SHEATH_CLIPS.open);
    for (const d of this.doors) {
      const pose = doorPoseInto(clip, d.name, o.used, o.sheath, this.pose);
      d.mesh.visible = pose.on;
      // The door turns about its own pivot: its saved matrix, then the clip's turn.
      this.turn.makeRotationFromQuaternion(this.q.fromArray(pose.r));
      d.mesh.matrix.copy(d.rest).multiply(this.turn);
      // The round mask stays where the closed door's is: its map at rest, through the door's turn.
      const mat = d.mesh instanceof THREE.Mesh ? (d.mesh.material as THREE.ShaderMaterial) : null;
      const u = mat?.uniforms;
      if (d.mask && u?.maskM && u.maskOwn) {
        (u.maskM.value as THREE.Matrix4).copy(d.mask).multiply(this.turn);
        u.maskOwn.value = 1;
      }
    }
  }

  override dispose(): void {
    this.attack?.dispose();
    this.health?.dispose();
    super.dispose();
  }
}

/** Which pair a location's door mesh is of (`SL/SR_DoorClosed…`, `SL/SR_DoorOpen…`); null for its other parts. */
export function locationDoor(name: string): 'closed' | 'open' | null {
  if (/DoorClosed/i.test(name)) return 'closed';
  if (/DoorOpen/i.test(name)) return 'open';
  return null;
}

/** The clips a location's doors play: shut as it is used, ajar then wide open as it is ready again. */
export const LOCATION_CLIPS = { close: 'Location_OpenToClose', ajar: 'Location_ClosedToAjar', open: 'Location_AjarToOpen' } as const;

/**
 * The clip and its time for a location's doors at `sheath` (0 open, 1 shut), closing while `used` else opening (ajar,
 * then open). Null without the clips.
 */
export function locationClipAt(clip: ((name: string) => Clip | undefined) | undefined, used: boolean, sheath: number): { clip: Clip; t: number } | null {
  const s = Math.min(Math.max(sheath, 0), 1);
  const close = clip?.(LOCATION_CLIPS.close);
  const ajar = clip?.(LOCATION_CLIPS.ajar);
  const open = clip?.(LOCATION_CLIPS.open);
  if (!close || !ajar || !open) return null;
  if (used) return { clip: close, t: s * close.length };
  const t = (1 - s) * (ajar.length + open.length);
  return t < ajar.length ? { clip: ajar, t } : { clip: open, t: t - ajar.length };
}

/** A clip's number on a node (`path` under the prefab's root) at `t` s, null when the clip does not set it. */
export function clipFloat(clip: Clip, path: string, attr: string, t: number): number | null {
  const c = clip.curves.find((x) => x.prop === 'float' && x.path === path && x.attr?.replace(/^material\./, '') === attr);
  return c ? sample(c.keys, t)[0] ?? null : null;
}

/** A colour of the clip's into `out`; a channel the clip does not set stays. */
function clipColor(clip: Clip, path: string, attr: string, t: number, out: THREE.Vector4): void {
  for (const [i, ch] of (['r', 'g', 'b', 'a'] as const).entries()) {
    const v = clipFloat(clip, path, `${attr}.${ch}`, t);
    if (v !== null) out.setComponent(i, v);
  }
}

/** A mesh a clip moves by a node over it (or by itself): where the node's parent is, its own place and the mesh in it. */
interface ClipNode {
  mesh: THREE.Object3D;
  /** The mesh's and the node's paths under the prefab's root, as clips name them. */
  path: string;
  node: string;
  parent: THREE.Matrix4;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
  /** The mesh relative to the node. */
  own: THREE.Matrix4;
}

function clipNode(mesh: THREE.Object3D, node: string, parent: THREE.Matrix4, at: THREE.Matrix4): ClipNode {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  parent.clone().invert().multiply(at).decompose(p, q, s);
  return { mesh, path: underRoot(mesh.name), node, parent, p, q, s, own: at.clone().invert().multiply(mesh.matrix) };
}

const underRoot = (path: string): string => path.slice(path.indexOf('/') + 1);

const nodeP = new THREE.Vector3(), nodeQ = new THREE.Quaternion(), nodeS = new THREE.Vector3();
const nodeM = new THREE.Matrix4();

/** Puts the mesh where the clip has its node at `t` s: what the clip does not set stays the prefab's. */
function placeNode(n: ClipNode, clip: Clip, path: string, t: number): void {
  nodeP.copy(n.p); nodeQ.copy(n.q); nodeS.copy(n.s);
  for (const c of clip.curves) {
    if (c.path !== path) continue;
    if (c.prop === 'position') nodeP.fromArray(sample(c.keys, t));
    else if (c.prop === 'rotation') nodeQ.fromArray(sample(c.keys, t)).normalize();
    else if (c.prop === 'scale') nodeS.fromArray(sample(c.keys, t));
  }
  n.mesh.matrix.copy(n.parent).multiply(nodeM.compose(nodeP, nodeQ, nodeS)).multiply(n.own);
}

/** A colour uniform of a mesh's material. */
function uniformColor(mesh: THREE.Object3D, name: string): THREE.Vector4 | null {
  const m = mesh instanceof THREE.Mesh ? (mesh.material as THREE.ShaderMaterial | THREE.Material[]) : null;
  const v: unknown = m && !Array.isArray(m) ? m.uniforms[name]?.value : null;
  return v instanceof THREE.Vector4 ? v : null;
}

/**
 * A location in a row (`Card_Play_Location`, golden `_Premium`): portrait, durability and its doors by cooldown. Shut
 * (`sheath` 1): the closed pair; ready (0): none, as the client's opening clip ends (the wide open doors hidden).
 */
class StdLocationActor extends CardInPlay {
  private portraits: SceneMaterial[] = [];
  private group: THREE.Group | null = null;
  private built = '';
  private health: Num | null = null;
  private doors: ClipNode[] = [];
  /** The doorway's glow and the ajar doors' shadow. */
  private glow: THREE.Object3D | null = null;
  private shadow: THREE.Object3D | null = null;

  constructor(ctx: ActorContext) {
    super('location', ctx);
  }

  private make(golden: boolean, elite: boolean): void {
    this.group?.removeFromParent();
    this.health?.dispose();
    for (const m of this.mats.splice(0)) m.dispose();
    const name = premiumOr('std:location', 'std:location:premium', golden, (t) => this.template(t) !== undefined);
    this.portraits = [];
    this.group = this.buildCard(name, this.portraits, elite);
    const anchors = this.template(name)?.anchors ?? {};
    this.health = new Num(this.ctx.digits, this.fx.fade, STAT_EM, anchors.HealthUberText ?? null, { fit: GEM_FIT, uber: true });
    this.body.add(this.health.mesh);
    const frame = anchors[LOCATION_FRAME];
    this.doors = this.group.children.flatMap((mesh) => {
      const pivot = mesh.name.slice(0, mesh.name.lastIndexOf('/'));
      const at = anchors[pivot.slice(pivot.lastIndexOf('/'))];
      return locationDoor(mesh.name) && frame && at ? [clipNode(mesh, underRoot(pivot), frame, at)] : [];
    });
    this.glow = this.group.children.find((m) => m.name.endsWith('/Door_Glow_Quad')) ?? null;
    this.shadow = this.group.children.find((m) => m.name.endsWith('/Ajar_DropShadow_Mesh')) ?? null;
  }

  protected update(o: Obj): void {
    const elite = isElite(readLook(o.look));
    const built = `${String(o.golden)}|${String(elite)}`;
    if (this.built !== built) {
      this.built = built;
      this.make(o.golden, elite);
    }
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.health?.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    const at = locationClipAt(this.ctx.clip, o.used, o.sheath);
    for (const d of this.doors) {
      d.mesh.visible = at ? (clipFloat(at.clip, d.path, 'm_Enabled', at.t) ?? 0) >= 0.5 : o.used && locationDoor(d.path) === 'closed';
      if (at && d.mesh.visible) placeNode(d, at.clip, d.node, at.t);
    }
    if (this.shadow) {
      const path = underRoot(this.shadow.name);
      const tint = uniformColor(this.shadow, 'tint');
      this.shadow.visible = at !== null && (clipFloat(at.clip, path, 'm_Enabled', at.t) ?? 0) >= 0.5;
      if (at && tint) clipColor(at.clip, path, '_Color', at.t, tint);
    }
    const tint = this.glow ? uniformColor(this.glow, 'tint2') : null;
    if (this.glow && tint) {
      // Dark in the prefab; the clip lights the doorway as the doors open and puts it out.
      tint.set(0, 0, 0, 1);
      if (at) clipColor(at.clip, underRoot(this.glow.name), '_TintColor', at.t, tint);
      this.glow.visible = tint.x + tint.y + tint.z > 0;
    }
  }

  override dispose(): void {
    this.health?.dispose();
    super.dispose();
  }
}

/** A secret token's mark: `SecretText`'s `m_Text`. */
const SECRET_MARK = '?';

/**
 * A secret by its class, a quest or a sigil (`Obj.look`: its template). A secret is born by its clip (`Obj.summon`: the
 * share of the birth left): its `Card_InPlay_Secret` node's meshes move by the clip's change about that node. Its
 * sheath (`Obj.sheath`) is on in its side's turn, when it cannot go off, and hops on and off by the client's clips.
 * A new one flashes (`FX_Flash_Quad`) and shows its rune (`FX_Rune_Quad`, `Obj.hurt`: the share left).
 */
class StdSecretActor extends Actor {
  private built = '';
  private group: THREE.Group | null = null;
  private born: { mesh: THREE.Object3D; rest: THREE.Matrix4 }[] = [];
  private node: THREE.Matrix4 | null = null;
  private readonly nodeInv = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly hop = new THREE.Matrix4();
  private sheaths: THREE.Object3D[] = [];
  private flash: PlayEffect | null = null;

  constructor(ctx: ActorContext) {
    super('secret', ctx);
  }

  protected update(o: Obj): void {
    const want = (o.look ?? 'std:secret:wanderer') as StdTemplate;
    if (want !== this.built) {
      this.group?.removeFromParent();
      for (const m of this.mats.splice(0)) m.dispose();
      const name = this.template(want) ? want : 'std:secret:wanderer';
      this.group = this.build(name);
      this.built = want;
      this.node = this.template(name)?.anchors.SecretNode ?? null;
      if (this.node) this.nodeInv.copy(this.node).invert();
      this.born = this.group.children
        .filter((m) => m.name.includes('/Card_InPlay_Secret/'))
        .map((mesh) => ({ mesh, rest: mesh.matrix.clone() }));
      this.sheaths = this.group.children.filter((m) => m.name.includes('/Card_InPlay_Secret_Sheath'));
      this.mark?.dispose();
      const label = this.template(name)?.label;
      this.mark = label && this.ctx.digits.font.glyphs.has(SECRET_MARK) ? new Num(this.ctx.digits, this.fx.fade, label.em, label.at, { pose: true }) : null;
      if (this.mark) {
        this.body.add(this.mark.mesh);
        this.born.push({ mesh: this.mark.mesh, rest: this.mark.mesh.matrix.clone() });
      }
      const quad = (end: string): ClipNode | null => {
        const mesh = this.group?.children.find((m) => m.name.endsWith(`/${end}`));
        const root = this.template(name)?.anchors.Root, at = this.template(name)?.anchors[end];
        if (mesh) mesh.visible = false;
        return mesh && root && at ? clipNode(mesh, end, root, at) : null;
      };
      this.flashQuad = quad('FX_Flash_Quad');
      this.runeQuad = quad('FX_Rune_Quad');
    }
    const shown = secretSheathInto(this.ctx.clip?.(o.used ? SECRET_SHEATH_CLIPS.on : SECRET_SHEATH_CLIPS.off), o.used, o.sheath, this.hop);
    for (const m of this.sheaths) m.visible = shown;
    // The FSM's Birth shows it as the birth clip ends (State 2); it stands just above the sheath's lid too.
    this.mark?.set(SECRET_MARK, TONES.plain, o.summon <= 0);
    this.showProgress(o, want);
    this.showBirth(want, want.startsWith('std:secret:') ? o : null);
    if (!this.node) return;
    // The node's change in the actor's space: N · Δ · N⁻¹, before each mesh's place at rest (the birth, then the hop).
    secretBirthInto(this.ctx.clip?.(SECRET_BIRTH_CLIP), o.summon, this.turn);
    this.turn.multiply(this.hop).premultiply(this.node).multiply(this.nodeInv);
    for (const b of this.born) b.mesh.matrix.multiplyMatrices(this.turn, b.rest);
  }

  /** The "?" on the token (`SecretText`), with the client's glyph; none while the pack's atlas has not got it. */
  private mark: Num | null = null;
  private flashQuad: ClipNode | null = null;
  private runeQuad: ClipNode | null = null;

  /** The birth's flash (`Obj.summon`) and the rune after it (`Obj.hurt`) by the client's clips on their quads. */
  private showBirth(look: string, o: Obj | null): void {
    const flash = this.ctx.clip?.(SECRET_FLASH_CLIP);
    const rune = this.ctx.clip?.(secretRuneClip(look));
    const birth = this.ctx.clip?.(SECRET_BIRTH_CLIP)?.length ?? 0;
    if (this.flashQuad && flash) this.playQuad(this.flashQuad, flash, o && o.summon > 0 ? (1 - o.summon) * birth : null);
    else this.showBirthFlash(o?.summon ?? 0);
    if (this.runeQuad && rune) this.playQuad(this.runeQuad, rune, o && o.hurt > 0 ? (1 - o.hurt) * rune.length : null);
  }

  /** A quad at `t` s of its clip (the clip's paths are the quad itself), hidden out of it. */
  private playQuad(n: ClipNode, clip: Clip, t: number | null): void {
    n.mesh.visible = t !== null && t < clip.length;
    if (t === null || !n.mesh.visible) return;
    placeNode(n, clip, '', t);
    for (const [name, attr] of [['tint2', '_TintColor'], ['tint', '_Color']] as const) {
      const tint = uniformColor(n.mesh, name);
      if (tint) clipColor(clip, '', attr, t, tint);
    }
  }

  /** The stand-in of the flash while the client's clip or quad is not there. */
  private showBirthFlash(left: number): void {
    const strength = Math.max(0, 1 - Math.abs(left - 0.3) / 0.3);
    if (strength > 0 && !this.flash) {
      this.flash = new PlayEffect('secret');
      this.flash.group.position.y = 0.6;
      this.body.add(this.flash.group);
      this.owned.push(this.flash);
    }
    this.flash?.set(strength * 0.72);
  }

  /** A quest's progress as it pops up (built with the first quest look; its place is the quest template's text). */
  private showProgress(o: Obj, want: StdTemplate): void {
    const quest = want === 'std:quest' && this.template('std:quest') !== undefined;
    if (quest && !this.progress) {
      this.progress = new QuestProgress(this.ctx, this.template('std:quest')?.anchors.QuestProgress ?? null);
      this.body.add(this.progress.mesh);
      this.owned.push(this.progress);
    }
    this.progress?.set(o, quest);
  }

  private progress: QuestProgress | null = null;

  override dispose(): void {
    this.mark?.dispose();
    super.dispose();
  }
}

/**
 * A quest's progress, "2/4" (`Card_Play_Quest`'s `Quest_Progress_Text`, an `UberText` in `Belwe_Outline`): shown by
 * `splat` and sized by `hurt` (the size less 1) as `choreo.ts` pops it (`CN_MS.questProgress`: the FSM's ScaleUp to
 * 1.2 then, a second later, ScaleDown to 0). It lies on the table at the text's place, facing the camera; one line is
 * the text's `m_FontSize` x `m_CharacterSize` x `UBER_EM` at its scaled-up size of 1.2 under its parent.
 */
class QuestProgress {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private readonly fade = { value: 0 };
  private readonly at = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  private readonly size = new THREE.Matrix4();
  private readonly em: number;
  private text = '';
  private readonly ctx: ActorContext;

  constructor(ctx: ActorContext, at: THREE.Matrix4 | null) {
    this.ctx = ctx;
    this.mesh = new THREE.Mesh(this.geo, ctx.digits.material(this.color, this.fade, true));
    this.mesh.matrixAutoUpdate = false;
    // The text's own scale in the prefab is `QUEST_TEXT_REST` of its parent's: what is left is the parent's.
    let parent = 1;
    if (at) {
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      at.decompose(p, q, s);
      this.at.setPosition(p.x, p.y, p.z);
      parent = s.x / QUEST_TEXT_REST;
    }
    this.em = QUEST_TEXT_EM * QUEST_TEXT_UP * parent;
    this.mesh.matrix.copy(this.at);
    this.mesh.renderOrder = ORDER.text;
  }

  set(o: Obj, quest: boolean): void {
    this.mesh.visible = quest && o.splat > 0.001 && o.health > 0;
    if (!this.mesh.visible) return;
    const text = `${String(o.attack)}/${String(o.health)}`;
    if (text !== this.text) {
      this.text = text;
      this.ctx.digits.layout(text, this.em, this.geo);
    }
    this.fade.value = o.alpha * o.splat;
    const k = Math.max(0, 1 + o.hurt);
    this.mesh.matrix.copy(this.at).multiply(this.size.makeScale(k, k, k));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** `Quest_Progress_Text`'s scale at rest in the prefab (it is hidden there). */
const QUEST_TEXT_REST = 0.01;
/** Its scale when shown (the FSM's ScaleUp: `iTweenScaleTo` 1.2). */
const QUEST_TEXT_UP = 1.2;
/** One em of it in its own units: `m_FontSize` 40 x `m_CharacterSize` 9.15 x `UBER_EM` (0.001). */
const QUEST_TEXT_EM = 40 * 9.15 * 0.001;

/** The thickness a deck of `n` cards shows (`ZoneDeck`'s states; the thresholds are the client's code: калибровка). */
export function deckState(n: number): string | null {
  if (n <= 0) return null;
  if (n === 1) return '_Deck_1/';
  if (n < 10) return '/Deck_25/';
  if (n < 19) return '/Deck_50/';
  if (n < 26) return '/Deck_75/';
  return '/Deck_Full/';
}

/** A deck (`DeckStates` of its zone) by its count, with the count over it. */
class StdDeckActor extends Actor {
  private group: THREE.Group | null = null;
  private readonly count: Num;
  private shown: string | null | undefined;

  constructor(ctx: ActorContext) {
    super('deck', ctx);
    this.count = new Num(ctx.digits, this.fx.fade, 0.5, new THREE.Matrix4(), { onTop: true });
    this.body.add(this.count.mesh);
    this.owned.push(this.count);
  }

  protected update(o: Obj): void {
    if (!this.group) {
      const side = o.side === 'O' ? 'O' : 'L';
      this.group = this.build(`std:deck:${side}`);
      const d = STD.deck[side], c = STD.deckCount[side];
      this.count.mesh.matrix.makeRotationX(Math.PI / 2).setPosition(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
    }
    const state = deckState(o.attack);
    if (state !== this.shown) {
      this.shown = state;
      for (const m of this.group.children) m.visible = state !== null && m.name.includes(state);
    }
    this.count.set(String(o.attack), TONES.plain, true);
  }
}

/** `ManaCrystalMgr`'s looks (P2l): the temporary crystal's material, the overloaded crystal's red texture. */
function crystalLooks(ctx: ActorContext): { temp: MatDef | null; red: string | null } {
  const mgr = ctx.kit.section?.boards.standard?.behaviours?.find((b) => b.class === 'ManaCrystalMgr')?.fields;
  const table = mgr?.m_ManaCrystalAssetTable;
  const first = Array.isArray(table) ? (table[0] as Record<string, unknown> | undefined) : undefined;
  const tempId = (first?.m_tempManaCrystalMaterial as { material?: string } | undefined)?.material;
  const redId = (mgr?.redCrystalTexture as { texture?: string } | undefined)?.texture;
  return {
    temp: tempId ? ctx.kit.poolMaterial?.(tempId) ?? null : null,
    red: redId ? ctx.kit.poolTexture?.(redId)?.url ?? null : null,
  };
}

type CrystalKind = 'blue' | 'temp' | 'red';

/** One crystal of our row: its meshes by kind, its own fade (spent: dark), its lock. */
interface Crystal { group: THREE.Group; fx: ActorFx; gems: Partial<Record<CrystalKind, THREE.Group>>; lock: THREE.Group | null; debt: THREE.Group | null }

/**
 * A side's counter, and our rack under it: spent gems dim, temporary ones purple, locked ones red. Show next turn's debt
 * separately towards the board, since it can coexist with a lock on the same crystal.
 */
class StdManaActor extends Actor {
  private readonly counter: Num;
  private readonly crystals: Crystal[] = [];
  private looks: ReturnType<typeof crystalLooks> | null = null;

  constructor(ctx: ActorContext) {
    super('mana', ctx);
    this.counter = new Num(ctx.digits, this.fx.fade, STD_EM.mana, new THREE.Matrix4(), { fit: 1.05, onTop: true, uber: true });
    this.body.add(this.counter.mesh);
    this.owned.push(this.counter);
  }

  private crystal(i: number, kind: CrystalKind): Crystal | null {
    const t = this.template('std:mana');
    if (!t) return null;
    let c = this.crystals[i];
    if (!c) {
      const group = new THREE.Group();
      group.position.x = (i * STD.mana.step) / STD.mana.scale;
      this.body.add(group);
      c = { group, fx: { ...actorFx(), fade: this.fx.fade }, gems: {}, lock: null, debt: null };
      this.crystals[i] = c;
    }
    let gem = c.gems[kind];
    if (!gem) {
      gem = c.gems[kind] = new THREE.Group();
      c.group.add(gem);
      this.looks ??= crystalLooks(this.ctx);
      const looks = this.looks;
      const parts: Part[] = t.parts.map((p) => (p.name.endsWith('/Gem_Mana') ? { ...p, mats: p.mats.map((d) => gemLook(d, kind, looks)) } : p));
      for (const m of partMeshes(parts, this.ctx, c.fx, this.mats, [])) gem.add(m);
    }
    for (const g of Object.values(c.gems)) g.visible = g === gem;
    return c;
  }

  protected update(o: Obj): void {
    const ours = o.side === 'L';
    const [x, y, z] = ours ? STD.manaCounter.L : STD.manaCounter.O;
    this.counter.mesh.matrix.setPosition((x - o.x) / o.scale, (y - o.y) / o.scale, (z - o.z) / o.scale);
    this.counter.mesh.matrixWorldNeedsUpdate = true;
    // available / this turn's crystals (RESOURCES + TEMP_RESOURCES).
    this.counter.set(`${String(o.attack)}/${String(o.health)}`, TONES.plain, true);
    // The client shows the opponent's mana as the number only: `ManaCrystalMgr` is one row, on our side of the table.
    if (!ours) return;
    const total = Math.min(10, Math.max(o.health, 0));
    const locked = Math.min(o.armor, total);
    const temp = Number(o.look ?? 0) || 0;
    for (let i = 0; i < 10; i++) {
      if (i >= Math.max(total, o.tier) && !this.crystals[i]) continue;
      const on = i < total;
      const { kind, spent, locked: now, owed } = crystalAt(i, total, o.attack, locked, temp, o.tier);
      const c = on || owed ? this.crystal(i, kind) : this.crystals[i] ?? null;
      if (!c) continue;
      c.group.visible = on || owed;
      if (!on) for (const gem of Object.values(c.gems)) gem.visible = false;
      c.fx.death.value = spent ? 0.8 : 0;
      const lockOn = on && now;
      if ((lockOn || owed) && !c.lock) {
        const lt = this.template('std:manaLock');
        if (lt) {
          c.lock = new THREE.Group();
          for (const m of partMeshes(lt.parts, this.ctx, this.fx, this.mats, [])) c.lock.add(m);
          c.lock.scale.setScalar(0.82 / STD.mana.scale);
          // Over the gem: the lock's halves centred on the crystal's gem (the code places the lock prefab there).
          const gem = manaCenter(this.template('std:mana')?.parts.filter((p) => p.name.endsWith('/Gem_Mana')) ?? []);
          const lock = manaCenter(lt.parts.filter((p) => /ManaLock_[LR]_mesh$/.test(p.name)));
          if (gem && lock) c.lock.position.set(gem.x - lock.x * c.lock.scale.x, 0.05, gem.z - lock.z * c.lock.scale.z);
          c.group.add(c.lock);
        }
      }
      if (owed && c.lock && !c.debt) {
        c.debt = c.lock.clone();
        c.debt.position.z += 0.52;
        c.group.add(c.debt);
      }
      if (c.lock) c.lock.visible = lockOn;
      if (c.debt) c.debt.visible = owed;
    }
  }
}

/** The two lock halves share a pivot off the gem. Align their visible bounds, not that pivot. */
export function manaCenter(parts: readonly Pick<Part, 'geometry' | 'matrix'>[]): THREE.Vector3 | null {
  const box = new THREE.Box3();
  for (const { geometry, matrix } of parts) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(matrix));
  }
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}

/** A crystal's gem material by its kind: the prefab's blue, `ManaCrystalMgr`'s purple, or the blue with the red picture. */
function gemLook(def: MatDef, kind: CrystalKind, looks: ReturnType<typeof crystalLooks>): MatDef {
  if (kind === 'temp' && looks.temp) return looks.temp;
  const main = def.tex._MainTex;
  if (kind === 'red' && looks.red && main) return { ...def, tex: { ...def.tex, _MainTex: { ...main, url: looks.red } } };
  return def;
}

// ---- Hand cards ------------------------------------------------------------------------------------------------

/** The width and height (actor units) of a hand card's name banner and text box (UberText boxes, 37.2). калибровка */
const NAME_BOX = { w: 1.9, h: 0.3 } as const;
const TEXT_BOX = { w: 1.62, h: 0.86 } as const;
/** The green glow behind a playable card without the client's outline (`handOutline`): a card drawn as a render. калибровка */
const GLOW_BOX = { w: 2.3, h: 3.15, z: 0 } as const;

/**
 * HearthstoneJSON's card text as the client shows it: the text before its progress variants (`@`), `$N`/`#N` as N, no
 * `[x]`, `{0}` or the layout marks `&` (37.2: 316 texts, "…хрип:</b>& призывает…").
 */
export function cardTextRuns(raw: string): { text: string; bold: boolean; italic: boolean }[][] {
  let t = raw;
  const at = t.indexOf('@');
  if (at >= 0) t = t.slice(0, at) || t.slice(at + 1);
  // `[x]` also starts the text after `@` and stands mid-text in some cards ("…заклинание [x]любого класса…").
  t = t.replace(/\[x\]/gi, '');
  t = t.replace(/[$#](\d+)/g, '$1').replace(/\{\d+\}/g, '').replace(/&/g, '').replace(/_/g, ' ');
  const lines: { text: string; bold: boolean; italic: boolean }[][] = [];
  let bold = false, italic = false;
  for (const line of t.split(/\n|<br\s*\/?>/)) {
    const runs: { text: string; bold: boolean; italic: boolean }[] = [];
    for (const part of line.split(/(<\/?[bi]>)/)) {
      if (part === '<b>') bold = true;
      else if (part === '</b>') bold = false;
      else if (part === '<i>') italic = true;
      else if (part === '</i>') italic = false;
      else if (part !== '') runs.push({ text: part.replace(/<[^>]+>/g, ''), bold, italic });
    }
    lines.push(runs);
  }
  return lines;
}

/**
 * A card's text with what the game changes on it (`LiveText`): `$N` plus the spell damage, doubled as often as
 * SPELLPOWER_DOUBLE says, `#N` doubled as often as the healing doubling; a changed number between asterisks, as the
 * client writes it (`*7*`). The progress part of "…@ <i>({0} left!)</i>@ <i>(Ready!)</i>" follows the text with its
 * number while it counts (TAG_SCRIPT_DATA_NUM_1 above 0), else the text stands alone. Other `@` texts are left to
 * `cardTextRuns`.
 */
export function liveCardText(raw: string, live: LiveText): string {
  let t = raw;
  const parts = t.split('@');
  const [base = '', progress = ''] = parts;
  if (parts.length >= 2 && base.trim() !== '' && progress.includes('{0}')) {
    t = live.script > 0 ? base + progress.replace(/\{0\}/g, String(live.script)) : base;
  }
  const double = 2 ** Math.min(Math.max(live.double, 0), 4);
  const heal = 2 ** Math.min(Math.max(live.heal, 0), 4);
  if (live.power !== 0 || double !== 1) {
    t = t.replace(/\$(\d+)/g, (m, n: string) => {
      const v = Math.max(0, (Number(n) + live.power) * double);
      return v === Number(n) ? m : `*${String(v)}*`;
    });
  }
  if (heal !== 1) t = t.replace(/#(\d+)/g, (_m, n: string) => `*${String(Number(n) * heal)}*`);
  return t;
}

const NAME_FONT = '"Belwe Bd BT", "Belwe", Georgia, "Times New Roman", serif';
const TEXT_FONT = '"Franklin Gothic Medium", "Franklin Gothic", "Arial Narrow", Arial, sans-serif';

type Context2d = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function context2d(c: HTMLCanvasElement | OffscreenCanvas): Context2d | null {
  return typeof HTMLCanvasElement !== 'undefined' && c instanceof HTMLCanvasElement ? c.getContext('2d') : (c as OffscreenCanvas).getContext('2d');
}

function canvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : null;
}

/** The card's name, white with a dark outline, shrunk into the banner. */
function nameTexture(name: string): THREE.Texture | null {
  const W = 512, H = 82;
  const c = canvas(W, H);
  const g = c ? context2d(c) : null;
  if (!c || !g) return null;
  let size = 56;
  g.font = `bold ${String(size)}px ${NAME_FONT}`;
  while (size > 18 && g.measureText(name).width > W - 40) {
    size -= 2;
    g.font = `bold ${String(size)}px ${NAME_FONT}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(4, size * 0.16);
  g.strokeStyle = 'rgba(0,0,0,0.95)';
  g.strokeText(name, W / 2, H / 2 + 2);
  g.fillStyle = '#ffffff';
  g.fillText(name, W / 2, H / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = anisotropy();
  return t;
}

/** The card's text, dark on its parchment, wrapped and shrunk into the box (the client's `PowersUberText`). */
function textTexture(raw: string): THREE.Texture | null {
  const W = 512, H = Math.round((512 * TEXT_BOX.h) / TEXT_BOX.w);
  const c = canvas(W, H);
  const g = c ? context2d(c) : null;
  if (!c || !g) return null;
  const lines = cardTextRuns(raw);
  const font = (size: number, r: { bold: boolean; italic: boolean }): string => `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}${String(size)}px ${TEXT_FONT}`;
  type Word = { text: string; bold: boolean; italic: boolean; w: number; space: boolean };
  const layout = (size: number): Word[][] | null => {
    const out: Word[][] = [];
    for (const line of lines) {
      let row: Word[] = [];
      let width = 0;
      const words: Word[] = [];
      for (const r of line) {
        for (const piece of r.text.split(/(\s+)/)) {
          if (piece === '') continue;
          g.font = font(size, r);
          words.push({ text: piece, bold: r.bold, italic: r.italic, w: g.measureText(piece).width, space: /^\s+$/.test(piece) });
        }
      }
      for (const w of words) {
        if (w.space && row.length === 0) continue;
        if (!w.space && width + w.w > W - 24 && row.length > 0) {
          while (row.at(-1)?.space) row.pop();
          out.push(row);
          row = [];
          width = 0;
        }
        row.push(w);
        width += w.w;
      }
      while (row.at(-1)?.space) row.pop();
      out.push(row);
    }
    return out.length * size * 1.08 <= H - 8 ? out : null;
  };
  let size = 40;
  let rows = layout(size);
  while (!rows && size > 14) {
    size -= 2;
    rows = layout(size);
  }
  rows ??= layout(14) ?? [];
  const lh = size * 1.08;
  let y = H / 2 - (rows.length * lh) / 2 + lh / 2;
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.strokeStyle = '#211609';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.13;
  for (const row of rows) {
    const width = row.reduce((s, w) => s + w.w, 0);
    let x = W / 2 - width / 2;
    for (const w of row) {
      g.font = font(size, w);
      g.strokeText(w.text, x, y);
      g.fillText(w.text, x, y);
      x += w.w;
    }
    y += lh;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = anisotropy();
  return t;
}

/** The pack's actor of a hand card's template (`std:hand:<type>`). */
const stdActorKey = (t: StdTemplate): string => `std.hand.${t.split(':')[2] ?? 'minion'}${t.endsWith(':premium') ? '.premium' : ''}`;

const NO_MARKS: CardMarks = { races: 0, runes: [] };
/** How far under its render a playable card's outline lies (the fan's cards are 0.01 of the table apart). */
const FLAT_OUTLINE_Y = -0.01;
/** The width a card's render is read at for its silhouette: the mask has 64 px across the card. */
const PICTURE_W = 128;

/** A card's render, `width` x `height` on the table, as a silhouette on the outline's plane; null when it cannot be read. */
function cardPicture(tex: THREE.Texture, width: number, height: number, plane: Part): Picture | null {
  const w = PICTURE_W;
  const h = Math.round((w * height) / width);
  const c = canvas(w, h);
  const g = c?.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  try {
    g.drawImage(tex.image as CanvasImageSource, 0, 0, w, h);
    const { data } = g.getImageData(0, 0, w, h);
    // An `ImageBitmap` comes turned over already, an `<img>` is turned on its upload (`flipY`).
    const up = tex.flipY;
    const at = new THREE.Vector3().setFromMatrixPosition(plane.matrix);
    // The render's shader drops what is less than half opaque.
    return { w, h, opaque: (i, j) => (data[((up ? j : h - 1 - j) * w + i) * 4 + 3] ?? 0) >= 128, x: -at.x, z: -at.z, width, height };
  } catch {
    return null;
  }
}

/** The green glow of a playable card (drawn once per scene). */
const glows = new WeakMap<object, THREE.Texture>();
function glowTexture(ctx: ActorContext): THREE.Texture | null {
  let t = glows.get(ctx.kit);
  if (t) return t;
  const W = 128, H = 176;
  const c = canvas(W, H);
  const g = c ? context2d(c) : null;
  if (!c || !g) return null;
  for (let k = 0; k < 10; k++) {
    g.strokeStyle = `rgba(60,255,90,${String(0.11 + k * 0.025)})`;
    g.lineWidth = 16 - k * 1.4;
    g.beginPath();
    g.roundRect(12, 12, W - 24, H - 24, 14);
    g.stroke();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  glows.set(ctx.kit, t);
  ctx.upload?.(t);
  return t;
}

function wordQuad(tex: THREE.Texture, w: number, h: number, at: THREE.Matrix4 | undefined, fade: { value: number }, owned: { dispose(): void }[]): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uFade: fade },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform float uFade; varying vec2 vUv; void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.02) discard; gl_FragColor = vec4(t.rgb, t.a * uFade); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const geo = flatQuad(w, h);
  const mesh = new THREE.Mesh(geo, mat);
  const p = at ? new THREE.Vector3().setFromMatrixPosition(at) : new THREE.Vector3();
  mesh.position.set(p.x, p.y + 0.004, p.z);
  mesh.renderOrder = 3_700_000;
  owned.push(mat, geo, tex);
  return mesh;
}

/**
 * A words picture's grey masks painted with the style's colours (P2w): `uShape` the glyphs with their outline, `uFill`
 * (width 0: none) the fill, whose share of the coverage mixes the outline's colour into the fill's. Rectangles are the
 * picture's share from its top left; the picture's rows are flipped on upload, so its top is v 1. A slight LOD bias
 * keeps the small glyphs sharp where the card is seen at a slant.
 */
const WORDS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const WORDS_FRAG = `uniform sampler2D map; uniform float uFade; uniform vec4 uShape; uniform vec4 uFill; uniform vec3 uColour; uniform vec3 uOutline;
varying vec2 vUv;
vec2 at(vec4 r){ vec2 p = clamp(vUv, 0.0, 1.0); return vec2(r.x + p.x * r.z, 1.0 - r.y - (1.0 - p.y) * r.w); }
void main(){
  float a = texture2D(map, at(uShape), -0.6).r;
  if (a < 0.01) discard;
  vec3 c = uColour;
  if (uFill.z > 0.0) c = mix(uOutline, uColour, clamp(texture2D(map, at(uFill), -0.6).r / a, 0.0, 1.0));
  gl_FragColor = vec4(c, a * uFade);
}`;

/** The text as printed: no spell damage, doubling or counter (what the words picture shows). */
const PRINTED: LiveText = { power: 0, double: 0, heal: 0, script: 0 };

type CardWords = NonNullable<ReturnType<NonNullable<ActorContext['words']>>>;

function wordsRect(r: WordsRect, size: readonly [number, number]): THREE.Vector4 {
  return new THREE.Vector4(r[0] / size[0], r[1] / size[1], r[2] / size[0], r[3] / size[1]);
}

function wordsColour(c: readonly number[]): THREE.Color {
  return new THREE.Color(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1);
}

/**
 * The share of the text's box a minion with a race writes in (`WordsKind.text.raced`, from its top: the race plate
 * takes the rest, the UberText's underwear); 1 without a race or for a pack without it.
 */
export function textShare(w: Pick<CardWords['layout'], 'text'>, races: number): number {
  const r = w.text.raced;
  return races > 0 && typeof r === 'number' && r > 0 && r < 1 ? r : 1;
}

/** A mesh showing one part of a words picture: on the name's strip, or on a plane of its `UberText`'s box. */
function wordsMesh(geo: THREE.BufferGeometry, at: THREE.Matrix4, w: CardWords, part: 'name' | 'text' | 'race' | 'multiRace', fade: { value: number }, share = 1): THREE.Mesh {
  const l = part === 'race' || part === 'multiRace' ? w.layout[part] ?? w.layout.name : w.layout[part];
  const outlined = 'fill' in l ? l : null;
  const fill = outlined ? wordsRect(outlined.fill, w.layout.size) : new THREE.Vector4(0, 0, 0, 0);
  const shape = wordsRect(l.shape, w.layout.size);
  shape.w *= share;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: w.texture }, uFade: fade, uShape: { value: shape }, uFill: { value: fill },
      uColour: { value: wordsColour(l.colour) }, uOutline: { value: wordsColour(outlined ? outlined.outline : l.colour) },
    },
    vertexShader: WORDS_VERT, fragmentShader: WORDS_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(at);
  mesh.renderOrder = 3_700_000;
  return mesh;
}

/** A card's race plates and runes (`ActorContext.cardMarks`). */
export interface CardMarks { races: number; runes: readonly number[] }

/**
 * Whether a hand card shows a part of its race plates or rune banner (the prefab hides them, the client's `Actor`
 * shows them by the card): `RacePlate_mesh` for one race, `Multi_RacePlate_mesh` for two; the rune banner for a card
 * with runes, with the one slot set (`CardRuneBanner.m_runeSlotVisuals`) that holds as many runes as the card has.
 * Other parts: true.
 */
export function handMark(path: string, marks: CardMarks, runes: Template['runes']): boolean {
  if (path.endsWith('/RacePlate_mesh')) return marks.races === 1;
  if (path.endsWith('/Multi_RacePlate_mesh')) return marks.races >= 2;
  if (!path.includes('/RuneBanner/')) return true;
  if (marks.runes.length === 0) return false;
  if (!path.includes('/RuneLayouts/')) return true;
  const slot = runes?.[path];
  return slot !== undefined && slot.count === marks.runes.length;
}

/** The material of a shown rune slot: its rune's type (`runeList` order: blood, frost, unholy); null for other parts. */
export function runeMat(path: string, list: readonly number[], runes: Template['runes']): MatDef | null {
  const slot = runes?.[path];
  if (!slot || slot.count !== list.length) return null;
  const type = list[slot.index];
  return type === undefined ? null : slot.mats[type] ?? null;
}

/** The frame textures of a hand card's class (`cardFrames`): what replaces the prefab's own in every material. */
function frameSwap(ctx: ActorContext, key: string, cardClass: string): ((def: MatDef) => MatDef) | null {
  const sec = ctx.kit.section;
  const inst = sec?.actors[key];
  const frame = inst?.cardFrame;
  const kinds = sec?.cardFrames?.kinds;
  if (!frame || !kinds) return null;
  const classes = kinds[frame.kind]?.classes ?? {};
  const want = classes[cardClass] ?? classes.NEUTRAL;
  if (!want || want === frame.replaces) return null;
  const from = ctx.kit.poolTexture?.(frame.replaces)?.url;
  const to = ctx.kit.poolTexture?.(want)?.url;
  if (!from || !to) return null;
  return (def) => {
    let changed = false;
    const tex: Record<string, MatDef['tex'][string]> = {};
    for (const [slot, ref] of Object.entries(def.tex)) {
      if (ref && ref.url === from) {
        tex[slot] = { ...ref, url: to };
        changed = true;
      } else {
        tex[slot] = ref;
      }
    }
    return changed ? { ...def, tex } : def;
  };
}

/** Which of a card actor's things it shows. */
type CardForm = { kind: 'std'; template: StdTemplate; look: string; cardId: string } | { kind: 'back' } | { kind: 'flat' };

/**
 * A card in a hand, the mulligan, a Discover or shown large: the hand card actor of its type (`std.hand.<type>`) with
 * the frame of its class, its rarity gem, the legendary dragon, its portrait, cost and stats, name and text; the card
 * back of `std.card.hidden` for the opponent's; the CDN's render (P4r) for a card `standard/cards.json` does not know.
 * `used`: the green outline (playable, picked, a new card of the mulligan).
 */
class StdCardActor extends Actor {
  private form = '';
  private group: THREE.Group | null = null;
  private portraits: SceneMaterial[] = [];
  private nums: { cost: Num | null; attack: Num | null; health: Num | null } = { cost: null, attack: null, health: null };
  private extra: { dispose(): void }[] = [];
  private flat: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } | null = null;
  /** The live cost over a render's printed one, made when a card's cost first differs. */
  private costGem: CostGem | null = null;
  /** The green glow of a card drawn as a render (`flat`), or in a pack without the outline's plane. */
  private glow: THREE.Mesh | null = null;
  /** The client's green outline of a built card, made when it is first playable. */
  private outline: (Outline & { key: string }) | null = null;
  private outlineOwned: { dispose(): void }[] = [];
  /** The parts of the built card. */
  private shape: Part[] | null = null;
  private look: CardLook = readLook('');
  /** The text quad and what it shows: redrawn alone when the text's numbers change (spell damage, a counter). */
  private text: { mesh: THREE.Mesh; shown: string; owned: { dispose(): void }[] } | null = null;
  /** The name on its banner, from the words picture or drawn on a canvas until (or unless) the picture comes. */
  private name: { mesh: THREE.Mesh; owned: { dispose(): void }[] } | null = null;
  /** The card's words picture in the client's fonts (P2w), null until it has arrived or without one. */
  private words: CardWords | null = null;
  /** The race plate's words, from the words picture. */
  private race: { mesh: THREE.Mesh; owned: { dispose(): void }[] } | null = null;
  /** The card's races and runes (`cardMarks`): its plates, and the text's share of its box. */
  private marks: CardMarks = { races: 0, runes: [] };

  private clear(): void {
    this.race?.mesh.removeFromParent();
    for (const d of this.race?.owned ?? []) d.dispose();
    this.race = null;
    this.marks = { races: 0, runes: [] };
    this.group?.removeFromParent();
    this.group = null;
    for (const m of this.mats.splice(0)) m.dispose();
    for (const n of Object.values(this.nums)) n?.dispose();
    this.nums = { cost: null, attack: null, health: null };
    for (const d of this.extra.splice(0)) d.dispose();
    this.dropText();
    this.dropName();
    this.words = null;
    this.portraits = [];
    this.dropOutline();
    this.shape = null;
    if (this.flat) this.flat.mesh.visible = false;
  }

  private dropText(): void {
    if (!this.text) return;
    this.text.mesh.removeFromParent();
    for (const d of this.text.owned) d.dispose();
    this.text = null;
  }

  private dropName(): void {
    if (!this.name) return;
    this.name.mesh.removeFromParent();
    for (const d of this.name.owned) d.dispose();
    this.name = null;
  }

  /**
   * The name as the game writes it: the words picture on the banner's curved strip (on its `UberText`'s plane for a
   * card without one, the weapon); the canvas's until the picture has arrived.
   */
  private setName(cardId: string): void {
    const g = this.group;
    if (!g) return;
    this.dropName();
    const t = this.template(this.formTemplate);
    const a = t?.anchors;
    const w = this.words;
    const flatAt = a?.NameUberText;
    if (w && (t?.strip || flatAt)) {
      const own = t?.strip ? null : new THREE.PlaneGeometry(w.layout.name.box[0], w.layout.name.box[1]);
      const mesh = wordsMesh(own ?? (t?.strip as NonNullable<Template['strip']>).geometry, own ? (flatAt as THREE.Matrix4) : (t?.strip as NonNullable<Template['strip']>).matrix, w, 'name', this.fx.fade);
      g.add(mesh);
      this.name = { mesh, owned: own ? [mesh.material as THREE.Material, own] : [mesh.material as THREE.Material] };
      return;
    }
    const name = this.ctx.cardName?.(cardId) ?? '';
    const tex = name ? nameTexture(name) : null;
    if (!tex) return;
    this.ctx.upload?.(tex);
    const owned: { dispose(): void }[] = [];
    const mesh = wordQuad(tex, NAME_BOX.w * 1.06, NAME_BOX.w * 1.06 * (82 / 512), a?.NameUberText ?? a?.NameBanner, this.fx.fade, owned);
    g.add(mesh);
    this.name = { mesh, owned };
  }

  /** Takes the words picture once it has arrived (or another copy of it after the cache let it go). */
  private pollWords(cardId: string): void {
    const w = this.ctx.words?.(cardId, this.look.type);
    if (!w || w.texture === this.words?.texture) return;
    this.words = w;
    this.setName(cardId);
    this.setRace();
    this.dropText();
  }

  /**
   * The race plate's words (P2w: the client's race names in the card's picture) on the plate's `UberText` plane:
   * `RaceUberText` for one race, `Multi_RaceUberText` for two (a line each). None until the picture has arrived.
   */
  private setRace(): void {
    this.race?.mesh.removeFromParent();
    for (const d of this.race?.owned ?? []) d.dispose();
    this.race = null;
    const g = this.group;
    const w = this.words;
    if (!g || !w || this.marks.races === 0) return;
    const part = this.marks.races > 1 ? 'multiRace' : 'race';
    const l = w.layout[part];
    const at = this.template(this.formTemplate)?.anchors[part === 'race' ? 'RaceUberText' : 'MultiRaceUberText'];
    if (!l || !at) return;
    const geo = new THREE.PlaneGeometry(l.box[0], l.box[1]);
    const mesh = wordsMesh(geo, at, w, part, this.fx.fade);
    g.add(mesh);
    this.race = { mesh, owned: [mesh.material as THREE.Material, geo] };
  }

  /**
   * The card's text as the game shows it now: the words picture while it reads as printed, else drawn on a canvas (a
   * number spell damage changed, a counter); a new texture only when it reads otherwise.
   */
  private setText(cardId: string, live: LiveText): void {
    const g = this.group;
    const raw = this.ctx.cardText?.(cardId) ?? null;
    const shown = raw ? liveCardText(raw, live) : '';
    const a = this.template(this.formTemplate)?.anchors;
    const at = a?.PowersUberText;
    const printed = !this.formTemplate.endsWith(':premium') && this.words !== null && at !== undefined && raw !== null && shown === liveCardText(raw, PRINTED);
    const key = printed ? `\u0000${shown}` : shown;
    if (!g || key === (this.text?.shown ?? '')) return;
    this.dropText();
    if (printed && this.words) {
      // A minion with a race writes in the top of the box (the plate's underwear): a plane of that share, at the top.
      const share = textShare(this.words.layout, this.marks.races);
      const [bw, bh] = this.words.layout.text.box;
      const geo = new THREE.PlaneGeometry(bw, bh * share).translate(0, (bh * (1 - share)) / 2, 0);
      const mesh = wordsMesh(geo, at, this.words, 'text', this.fx.fade, share);
      g.add(mesh);
      this.text = { mesh, shown: key, owned: [mesh.material as THREE.Material, geo] };
      return;
    }
    const tex = shown ? textTexture(shown) : null;
    if (!tex) return;
    this.ctx.upload?.(tex);
    const owned: { dispose(): void }[] = [];
    const mesh = wordQuad(tex, TEXT_BOX.w, TEXT_BOX.h, at ?? a?.Description, this.fx.fade, owned);
    g.add(mesh);
    this.text = { mesh, shown, owned };
  }

  private formTemplate: StdTemplate = 'std:hidden';

  private formOf(o: Obj): CardForm {
    // A warm-up probe (no card id) draws the hand card of its look.
    if (o.cardId === '' && !(this.ctx.probe === true && o.look)) return this.template('std:hidden') ? { kind: 'back' } : { kind: 'flat' };
    if (o.cardId && !this.ctx.renderFailed?.(o.cardId, o.premium)) return { kind: 'flat' };
    const look = readLook(o.look);
    const name = handTemplate(look.type, o.golden);
    const t = name && this.template(name) ? name : handTemplate(look.type, false);
    return t && this.template(t) && look.cardClass !== '' ? { kind: 'std', template: t, look: o.look ?? '', cardId: o.cardId } : { kind: 'flat' };
  }

  /** What builds the card: its template, card and look without the numbers that change in play (cost, text). */
  private static formId(f: CardForm): string {
    if (f.kind !== 'std') return f.kind;
    const [type = '', cardClass = '', rarity = '', , elite = ''] = f.look.split('|');
    return `std|${f.template}|${type}|${cardClass}|${rarity}|${elite}|${f.cardId}`;
  }

  private make(f: CardForm): void {
    this.clear();
    if (f.kind === 'flat') {
      if (!this.flat) {
        const mat = flatMaterial(this.fx);
        const geo = flatQuad(CARD_W, CARD_H);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = this.kind === 'choice' ? 4_200_000 : 3_600_000;
        this.body.add(mesh);
        this.owned.push(mat, geo);
        this.flat = { mesh, mat };
      }
      this.flat.mesh.visible = true;
      return;
    }
    if (f.kind === 'back') {
      this.group = this.build('std:hidden');
      return;
    }
    const t = this.template(f.template) as Template;
    const look = readLook(f.look);
    this.look = look;
    const key = stdActorKey(f.template);
    const swap = frameSwap(this.ctx, key, look.cardClass);
    const gemId = look.rarity && look.rarity !== 'FREE' ? this.ctx.kit.section?.rarityGems?.[look.rarity] : undefined;
    const gem = gemId ? this.ctx.kit.poolMaterial?.(gemId) ?? null : null;
    const dragon = isElite(look);
    const marks = this.ctx.cardMarks?.(f.cardId) ?? { races: 0, runes: [] };
    // Only a minion's prefab has the race plates: another type's races (none in 37.2) have no plate nor words.
    this.marks = look.type === 'MINION' ? marks : { races: 0, runes: marks.runes };
    const parts = t.parts.flatMap((p): Part[] => {
      if (!dragon && eliteNode(p.name)) return [];
      if ((p.name.endsWith('/RarityGem') || p.name.endsWith('/RarityGemFrame')) && !gem) return [];
      if (!handMark(p.name, this.marks, t.runes)) return [];
      const rune = runeMat(p.name, this.marks.runes, t.runes);
      const mats = rune ? p.mats.map(() => rune) : p.name.endsWith('/RarityGem') && gem ? p.mats.map(() => gem) : swap ? p.mats.map(swap) : p.mats;
      return [{ ...p, mats }];
    });
    const g = new THREE.Group();
    for (const m of partMeshes(parts, this.ctx, this.fx, this.mats, this.portraits)) g.add(m);
    this.body.add(g);
    this.group = g;
    const a = t.anchors;
    const num = (at: THREE.Matrix4 | undefined, em: number): Num => {
      const n = new Num(this.ctx.digits, this.fx.fade, em, at ?? null, { fit: GEM_FIT * 1.2, uber: true });
      g.add(n.mesh);
      return n;
    };
    this.nums.cost = num(a.CostUberText, STD_EM.cost);
    if (look.type === 'MINION' || look.type === 'WEAPON') this.nums.attack = num(a.AttackUberText, STAT_EM);
    if (look.type !== 'SPELL') this.nums.health = num(a.HealthUberText, STAT_EM);
    this.formTemplate = f.template;
    this.shape = parts;
    this.words = this.ctx.words?.(f.cardId, look.type) ?? null;
    this.setName(f.cardId);
    this.setRace();
    this.setText(f.cardId, look.live);
  }

  protected update(o: Obj): void {
    this.body.scale.y = this.kind === 'hand' ? STD.handScaleY / STD.handScale : 1;
    const f = this.formOf(o);
    const id = StdCardActor.formId(f);
    if (id !== this.form) {
      this.form = id;
      this.make(f);
    }
    if (this.costGem) this.costGem.group.visible = false;
    if (f.kind !== 'flat') this.renderStats(o, null);
    if (f.kind === 'flat' && this.flat) {
      const u = this.flat.mat.uniforms.map;
      const tex = o.cardId === '' && this.ctx.back ? this.ctx.back() : this.ctx.render(o.cardId, o.premium);
      if (u) u.value = tex;
      const size = tex.image as { width: number; height: number } | undefined;
      this.flat.mesh.scale.z = size?.width && size.height ? CARD_W * size.height / (CARD_H * size.width) : 1;
      const look = readLook(o.look);
      this.renderStats(o, o.kind === 'hand' && look.type === 'MINION' ? tex : null, true);
      const tone = costTone(look);
      if (o.cardId && o.kind === 'hand' && tone !== 'plain') {
        // Full renders carry the printed cost. Keep changes in the replay visible over that gem.
        const gem = this.costGem ??= this.makeCostGem(look.type);
        if (gem) {
          gem.group.visible = true;
          gem.set(look.cost, TONES[tone], size, { type: look.type, premium: o.premium });
        }
      }
    }
    if (f.kind === 'std') {
      const art = this.ctx.art(o.cardId);
      for (const m of this.portraits) setMainTexture(m, art);
      this.look = readLook(f.look);
      this.nums.cost?.set(String(this.look.cost), TONES[costTone(this.look)], true);
      this.pollWords(f.cardId);
      this.setText(f.cardId, this.look.live);
      this.nums.attack?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
      const health = this.look.type === 'HERO' ? o.armor : o.health;
      this.nums.health?.set(formatStat(health, this.ctx.lang), this.look.type === 'HERO' ? TONES.plain : TONES[o.healthTone], this.look.type !== 'HERO' || health > 0);
    }
    const glowOn = o.used && f.kind !== 'back';
    if (glowOn) this.setOutline(o);
    if (this.outline) this.outline.mesh.visible = glowOn;
    if (glowOn && !this.outline && !this.glow) {
      const tex = glowTexture(this.ctx);
      if (tex) {
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const geo = flatQuad(GLOW_BOX.w, GLOW_BOX.h);
        this.glow = new THREE.Mesh(geo, mat);
        this.glow.position.set(0, -0.02, GLOW_BOX.z);
        // Over the mulligan's veil, still behind the card by its depth.
        this.glow.renderOrder = this.kind === 'choice' ? ORDER.dim + 1 : 2_900_000;
        this.body.add(this.glow);
        this.owned.push(mat, geo);
      }
    }
    if (this.glow) this.glow.visible = glowOn && !this.outline;
  }

  /**
   * The client's green outline of the card shown now (`handOutline`): a render's by its own picture, a built card's by
   * its parts. None while the picture loads or in a pack without the plane: the glow stands in.
   */
  private setOutline(o: Obj): void {
    const look = readLook(o.look);
    const flat = this.flat?.mesh.visible ? this.flat : null;
    const name = flat ? handTemplate(look.type, false) : this.formTemplate;
    const t = name ? this.template(name) : undefined;
    const tex = flat ? (flat.mat.uniforms.map?.value as THREE.Texture | null) : null;
    const size = tex && !(tex instanceof THREE.CanvasTexture) ? (tex.image as { width: number; height: number } | null) : null;
    const elite = isElite(look);
    // The race plate, the runes and the gem lie inside the frame: one silhouette for a type's cards, two with the dragon.
    const key = `${elite ? 'dragon' : ''}|${flat ? `${String(o.golden)}|${size ? `${String(size.width)}x${String(size.height)}` : ''}` : ''}`;
    if (this.outline?.key === `${name ?? ''}|${key}`) return;
    this.dropOutline();
    const body = flat ? this.body : this.group;
    if (!t || !name || !body || (flat && !size)) return;
    const parts = this.shape;
    const made = handOutline(body, this.fx, this.outlineOwned, this.ctx, t, stdActorKey(name), key, (plane) => {
      if (flat && tex) return cardPicture(tex, CARD_W, CARD_H * flat.mesh.scale.z, plane);
      return parts && projected(parts.filter((p) => handMark(p.name, NO_MARKS, t.runes) && !/\/RarityGem(Frame)?$/.test(p.name)), plane.matrix);
    });
    if (!made) return;
    if (flat) {
      // Just under its own render and over the card below in the fan, whose render has written its depth.
      made.mesh.matrix.elements[13] = FLAT_OUTLINE_Y;
      made.mesh.renderOrder = flat.mesh.renderOrder + 3;
    }
    // A new card of the mulligan: over the veil, still behind the card by its depth.
    if (this.kind === 'choice') made.mesh.renderOrder += ORDER.dim;
    this.outline = { ...made, key: `${name}|${key}` };
  }

  private dropOutline(): void {
    this.outline?.mesh.removeFromParent();
    this.outline = null;
    for (const d of this.outlineOwned.splice(0)) d.dispose();
  }

  private makeCostGem(type: string): CostGem | null {
    const name = handTemplate(type, false);
    const part = gemOf(name ? this.template(name) : undefined);
    if (!part) return null;
    const gem = new CostGem(part, this.ctx, this.fx);
    this.body.add(gem.group);
    this.owned.push(gem);
    return gem;
  }

  override dispose(): void {
    this.clear();
    super.dispose();
  }
}

// ---- Screens ---------------------------------------------------------------------------------------------------

/** The end turn button's words: over every part of the table, under the veil. */
const BUTTON_WORD_ORDER = 4_400_000;

/**
 * The two faces of the end turn button from its root (`ButtonMesh`, the grey one turned over and sunk by 0.33): the
 * height of the top, where its middle is seen (the camera stands to the left: the coloured dome shows its left bevel and
 * hides its right one) and the word's `m_Width`. `HALF`: half the width of either face.
 */
const BUTTON_FACE = { Mine: { y: 0.119, x: -0.008, width: 1 }, Theirs: { y: -0.176, x: 0, width: 1.06 } } as const;
const BUTTON_HALF = 0.651;
/** The share of the face a word may fill. The client's box is 0.91 of it (0.97 for ENEMY TURN) and the words fill the
 *  box, so they ran into the bevel (калибровка). */
const BUTTON_FILL = 0.84;

/**
 * A word's node laid on its face of the button, in the middle of what is seen of it, no wider than `BUTTON_FILL` of it.
 * The prefab's node hangs over the face, which moves the word right in our view.
 */
export function buttonWord(at: THREE.Matrix4 | undefined, side: keyof typeof BUTTON_FACE): THREE.Matrix4 | undefined {
  if (!at) return undefined;
  const face = BUTTON_FACE[side];
  const k = Math.min(1, (2 * BUTTON_HALF * BUTTON_FILL) / (face.width * new THREE.Vector3().setFromMatrixScale(at).x));
  return at.clone().scale(new THREE.Vector3(k, k, k)).setPosition(face.x, face.y, at.elements[14]);
}

/**
 * The standard game's screens and buttons (`cnScreen`), by the object's key: the end turn button (END TURN in our
 * turn, ENEMY TURN on its other face), Your Turn, the mulligan's banner and X marks, the Fatigue card, the victory and
 * defeat screens with our hero. Their words are the pack's pictures (`text`).
 */
class StdScreenActor extends Actor {
  private role = '';
  private readonly words: { w: Words; key: (o: Obj) => string; on: (o: Obj) => boolean }[] = [];
  private faces: { mine: THREE.Group; theirs: THREE.Group } | null = null;
  private readonly portraits: SceneMaterial[] = [];
  private effect: PlayEffect | null = null;
  private veil: Veil | null = null;

  constructor(ctx: ActorContext) {
    super('cnScreen', ctx);
  }

  private word(at: THREE.Matrix4 | undefined, key: (o: Obj) => string, order = 0, on: (o: Obj) => boolean = () => true): void {
    if (!at) return;
    const w = new Words(at, this.fx);
    w.mesh.renderOrder += order;
    this.body.add(w.mesh);
    this.owned.push(w);
    this.words.push({ w, key, on });
  }

  /** The table goes dark behind this screen, as behind the Battlegrounds one; it comes and goes with the screen. */
  private darken(): void {
    const veil = new Veil();
    veil.mesh.matrixAutoUpdate = false;
    this.root.add(veil.mesh);
    this.owned.push(veil);
    this.veil = veil;
  }

  private screenParts(name: StdTemplate, filter: (p: Part) => boolean = () => true, base?: THREE.Matrix4): Template | null {
    const t = this.template(name);
    if (!t) return null;
    const list = t.parts.filter(filter).map((p) => (base ? { ...p, matrix: base.clone().multiply(p.matrix) } : p));
    for (const m of meshes(list, this.ctx, this.fx, this.mats, this.portraits, ORDER.parts)) this.body.add(m);
    return t;
  }

  private make(o: Obj): void {
    const k = o.key;
    const effect = effectVisual(o);
    if (effect) {
      this.effect = new PlayEffect(effect);
      this.body.add(this.effect.group);
      this.owned.push(this.effect);
    } else if (k === STD_KEYS.endTurn) {
      const t = this.template('std:endTurn');
      if (!t) return;
      const mine = new THREE.Group(), theirs = new THREE.Group();
      for (const m of partMeshes(t.parts.filter((p) => !p.name.startsWith('waiting|')), this.ctx, this.fx, this.mats, [])) mine.add(m);
      for (const m of partMeshes(t.parts.filter((p) => p.name.startsWith('waiting|')), this.ctx, this.fx, this.mats, [])) theirs.add(m);
      this.body.add(mine, theirs);
      this.faces = { mine, theirs };
      // The words are the table's: a screen's veil darkens them with the button.
      const order = BUTTON_WORD_ORDER - ORDER.text;
      this.word(buttonWord(t.anchors.Mine, 'Mine'), () => 'endTurn.end', order, (x) => !x.used);
      this.word(buttonWord(t.anchors.Theirs, 'Theirs'), () => 'endTurn.enemy', order, (x) => x.used);
    } else if (k === STD_KEYS.yourTurn) {
      const t = this.screenParts('std:turn');
      this.word(t?.anchors.Bottom, () => 'turn.yours.bottom', 1);
      this.word(t?.anchors.Middle, () => 'turn.yours.middle', 2);
      this.word(t?.anchors.Top, () => 'turn.yours.top', 3);
    } else if (k === STD_KEYS.banner) {
      this.darken();
      const t = this.screenParts('std:banner');
      this.word(t?.anchors.Title, () => 'mulligan.title');
      this.word(t?.anchors.Caption, () => 'mulligan.subtitle');
    } else if (k.startsWith('cn:mx:')) {
      this.screenParts('std:mulliganX');
    } else if (k === STD_KEYS.fatigue) {
      const t = this.screenParts('std:fatigue');
      this.word(t?.anchors.NameUberText, () => 'fatigue.title');
      this.word(t?.anchors.PowersUberText, (x) => `fatigue.text.${String(Math.min(Math.max(x.tier, 1), 30))}`);
    } else if (k === STD_KEYS.end || k.startsWith(`${STD_KEYS.end}:`)) {
      const won = o.look === 'victory';
      this.over = true;
      const t = this.screenParts(won ? 'std:victory' : 'std:defeat');
      const bone = t?.anchors.HeroBone;
      // Our hero in the frame: the hero card without its gems and shadow.
      if (bone) this.screenParts('std:hero', (p) => !p.name.includes('/HealthObject/') && !p.name.includes('/Shadow'), bone);
      this.word(t?.anchors.Text, () => (won ? 'victory' : 'defeat'));
    }
  }

  protected update(o: Obj): void {
    if (this.role !== o.key) {
      this.role = o.key;
      this.make(o);
    }
    if (this.faces) {
      this.faces.mine.visible = !o.used;
      this.faces.theirs.visible = o.used;
    }
    if (this.portraits.length > 0) {
      const art = this.ctx.art(o.cardId);
      for (const m of this.portraits) setMainTexture(m, art);
    }
    this.effect?.set(o.alpha);
    if (this.over) this.behind = o.alpha;
    if (this.veil) {
      // It lies at its own height over the table, wherever the screen stands and however it pops up.
      const [x, y, z] = STD.veil;
      this.veil.mesh.matrix.copy(this.root.matrix).invert().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
      this.veil.set(o.alpha, false, x, z);
    }
    for (const { w, key, on } of this.words) w.set(this.ctx, key(o), on(o));
  }
}

/**
 * The standard game's actor of a kind on P2l's table, null where the kind keeps its own (minions, the screens of a
 * Discover). Asked by `createActor` through `ActorContext.actor`.
 */
export function stdActor(kind: ObjKind, ctx: ActorContext): Actor | null {
  const t = ctx.kit.templates;
  switch (kind) {
    case 'hero': return t['std:hero'] ? new StdHeroActor(ctx) : null;
    case 'heroPower': return t['std:heroPower'] ? new StdPowerActor(ctx) : null;
    case 'weapon': return t['std:weapon'] ? new StdWeaponActor(ctx) : null;
    case 'location': return t['std:location'] ? new StdLocationActor(ctx) : null;
    case 'secret': return new StdSecretActor(ctx);
    case 'deck': return new StdDeckActor(ctx);
    case 'mana': return new StdManaActor(ctx);
    case 'hand':
    case 'choice': return new StdCardActor(kind, ctx);
    case 'cnScreen': return new StdScreenActor(ctx);
    default: return null;
  }
}
