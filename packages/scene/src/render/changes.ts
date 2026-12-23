// The keyword spells of a minion and the armor of a hero as they come, stand and go (the client's FSMs, `render/details.ts`).
// Each look is an `Obj` field and how far its change has played (`tauntTurn`): the picture is a function of the two and
// of the scene's clock, so a seek shows what playing shows.
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import type { Clip } from '../screens/clips.ts';
import type { Template, TemplateName } from './kit.ts';
import {
  ARMOR_END, DETAIL_CLIPS, DETAIL_MS, glintAt, played, shakeAt, shieldBirth, shieldDeath, TAUNT_SHARDS, tauntGleam, tauntGrowth, tauntShards,
  type Shards,
} from './details.ts';
import { hasFormula } from './formulas.ts';
import { seeThrough, shared, type ActorFx } from './materials.ts';
import { clipFloats, Rig, setFloat } from './rig.ts';
import type { TauntName } from '../constructed/signature.ts';

/** What an actor lends its changing parts. */
export interface Host {
  /** The template's meshes in a group of the actor (none without the template). */
  build(name: TemplateName, fx: ActorFx): THREE.Group;
  template(name: TemplateName): Template | undefined;
  clip(name: string): Clip | undefined;
  readonly fx: ActorFx;
  /** A warm-up's actor: everything the kit has is built and shown, for its programs and textures. */
  readonly probe: boolean;
}

/** One template of the actor, fading on its own, its parts moved by a clip or a tween. */
export class Piece {
  readonly name: TemplateName;
  readonly group: THREE.Group;
  readonly rig: Rig | null;
  private readonly fade = { value: 1 };
  private moved = false;

  constructor(host: Host, name: TemplateName) {
    this.name = name;
    this.group = host.build(name, { ...host.fx, fade: this.fade });
    const data = host.template(name)?.rig;
    this.rig = data ? new Rig(data, this.group.children) : null;
  }

  opacity(v: number): void {
    this.fade.value = v;
  }

  /** The mesh whose node's path ends with `end`. */
  mesh(end: string): THREE.Object3D | undefined {
    return this.group.children.find((m) => m.name.endsWith(end));
  }

  /** A number of the mesh's own material, as the pack has it. */
  own(mesh: THREE.Object3D, name: string): number {
    const mat = (mesh as Partial<THREE.Mesh>).material;
    return (mat instanceof THREE.ShaderMaterial ? (mat.userData as { def?: { floats?: Record<string, number> } }).def?.floats?.[name] : undefined) ?? 1;
  }

  /** Poses the parts, from their rest; null puts them back there. */
  pose(move: ((rig: Rig) => void) | null): void {
    if (!this.rig || (!move && !this.moved)) return;
    this.rig.rest();
    move?.(this.rig);
    this.rig.place();
    this.moved = move !== null;
  }

  /** A clip's material floats and switches at `t` s, its paths under the node `root` (a part of the path). */
  floats(clip: Clip, root: string, t: number): void {
    clipFloats(clip, t, (path, attr, value) => {
      const mesh = this.mesh(path === '' ? root : `${root}/${path}`);
      if (mesh) setFloat(mesh, attr, value);
    });
  }
}

/** The parts of an actor that come and go with its looks, each made when first shown. */
export class Pieces {
  protected readonly pieces = new Map<TemplateName, Piece>();
  protected readonly host: Host;
  protected alpha = 1;

  constructor(host: Host) {
    this.host = host;
  }

  /** The old frame's parts leave with it (its materials are the actor's to free). */
  clear(): void {
    for (const p of this.pieces.values()) p.group.removeFromParent();
    this.pieces.clear();
  }

  /** The piece shown, or hidden (null) when not `on`; made when first shown. */
  protected show(name: TemplateName, on: boolean): Piece | null {
    let p = this.pieces.get(name);
    if (!on && !(this.host.probe && !p && this.host.template(name))) {
      if (p && !this.host.probe) p.group.visible = false;
      return null;
    }
    if (!p) {
      this.pieces.set(name, (p = new Piece(this.host, name)));
      this.made(p);
    }
    p.group.visible = true;
    p.opacity(this.alpha);
    return on ? p : null;
  }

  /** What an actor changes in a part just made. */
  protected made(piece: Piece): void {
    piece.group.visible = true;
  }
}

export class MinionDetails extends Pieces {
  /** The taunt of a signature minion's own frame, null for the other minions. */
  signature: TauntName | null = null;

  draw(o: Obj): void {
    this.alpha = o.alpha;
    const low = shared.simple.value > 0.5;
    // A signature frame has neither the dragon nor the golden one's glints.
    const elite = o.elite && !this.signature;
    this.show(this.version(o, elite, 'dragon', 'dragonGolden'), elite);
    this.taunt(o, low);
    this.shield(o);
    const veiled = o.stealth || o.stealthTurn < 1;
    this.show('stealth', veiled)?.opacity(o.alpha * (o.stealth ? 1 : 1 - o.stealthTurn));
    this.reborn(o, low);
    this.show('silence', o.silenced || o.silenceTurn < 1)?.opacity(o.alpha * (o.silenced ? o.silenceTurn : 1 - o.silenceTurn));
    this.dormant(o, low);
    this.show('frenzy', o.frenzy && !o.spellburst);
    this.show('spellburst', o.spellburst || (!o.frenzy && o.burstTurn < 1));
    const cry = this.show('battlecry', o.battlecry > 0.001)?.mesh('/FX_BattlecryGlowQuad');
    if (cry) for (const [axis, v] of [['r', 0], ['g', 0.908078], ['b', 1]] as const) setFloat(cry, `_Color.${axis}`, v * o.battlecry);
    this.glints(o, low);
  }

  /** A golden minion's own version of a look, when the pack has it; asked for only while the look is, or was, shown. */
  private version(o: Obj, on: boolean, plain: TemplateName, golden: TemplateName): TemplateName {
    return o.golden && (on || this.pieces.has(golden)) && this.host.template(golden) ? golden : plain;
  }

  private taunt(o: Obj, low: boolean): void {
    const turning = o.tauntTurn < 1;
    const t = played(o.tauntTurn, o.taunt ? DETAIL_MS.taunt.on : DETAIL_MS.taunt.off);
    const size = o.taunt ? (turning ? tauntGrowth(t) : 1) : 0;
    const gleam = o.taunt && turning && !low ? tauntGleam(t) : null;
    const broken = !o.taunt && turning;
    const own = this.signature;
    if (!own) {
      const plain = this.version(o, o.taunt, 'taunt', 'tauntGolden');
      const hidden = this.version(o, o.taunt && o.stealth, 'tauntStealth', 'tauntStealthGolden');
      const shield = o.taunt && o.stealth && this.host.template(hidden) ? hidden : plain;
      if (shield !== hidden) this.show(hidden, false);
      if (shield !== plain) this.show(plain, false);
      this.show(shield, size > 0)?.pose(size === 1 ? null : (rig) => { rig.scale('/Taunt_Shield_mesh', size); });
      this.tauntFx(o, this.show(this.version(o, gleam !== null || broken, 'tauntFx', 'tauntFxGolden'), gleam !== null || broken), gleam, broken, t, TAUNT_SHARDS.plain);
      return;
    }
    // A signature frame's own shield; a stealthed minion's is another, clear one.
    for (const name of [`sig:${own}`, `sig:${own}.stealth`] as const) {
      const on = name.endsWith('.stealth') === o.stealth;
      this.show(name, on && size > 0)?.pose(size === 1 ? null : (rig) => { rig.scale('_Shield_Mesh', size); });
      this.tauntFx(o, this.show(`${name}:fx` as TemplateName, on && (gleam !== null || broken)), gleam, broken, t, TAUNT_SHARDS[own]);
    }
  }

  /** The gleam over a new shield (`gleam`, its place) or the pieces of a broken one, `t` s into its end. */
  private tauntFx(o: Obj, fx: Piece | null, gleam: number | null, broken: boolean, t: number, shards: Shards): void {
    if (!fx) return;
    for (const m of fx.group.children) {
      if (!/_Gleam_mesh$/i.test(m.name)) {
        m.visible = broken;
        continue;
      }
      m.visible = gleam !== null;
      if (gleam !== null) setFloat(m, this.signature ? '_ScrollY' : '_ScrollX', gleam);
    }
    if (!broken) return;
    const at = tauntShards(t);
    const clip = shards && this.host.clip(shards.clip);
    fx.pose((rig) => { if (clip) rig.play(clip, shards.node, at.clip); });
    // The golden shards' program has no opacity: they go with the same fade (допущение).
    for (const m of fx.group.children) see(m);
    fx.opacity(o.alpha * at.fade);
  }

  /** The bubble; `shield` between 0 and 1 is a combat's pop (`VIDEO.shieldGone`), the turn a change on the table. */
  private shield(o: Obj): void {
    const turning = o.shieldTurn < 1;
    const whole = o.shield > 0;
    const born = whole && turning ? shieldBirth(played(o.shieldTurn, DETAIL_MS.shield.on)) : null;
    const dying = !whole && turning ? shieldDeath(played(o.shieldTurn, DETAIL_MS.shield.off)) : null;
    const p = this.show('shield', (whole && (born === null || born.size > 0)) || dying !== null);
    if (!p) return;
    p.group.scale.setScalar(whole ? 1 + 0.35 * (1 - o.shield) : 1);
    p.pose(born ? (rig) => { rig.scale('/RegularDivineShield_Root', born.size); }
      : dying ? (rig) => { rig.scale('DivineShield/GameObjectContainer', dying.size); } : null);
    const veil = p.mesh('/DivineShield_card1_mesh');
    if (veil) {
      const rest = colorOf(veil, '_Color');
      setFloat(veil, '_Color.a', born ? born.veil : rest?.[3] ?? 0.54902);
    }
    const glow = p.mesh('/DivineShield_card3Glow_mesh');
    // Its birth ends with the glow left on in the client; the shield at rest stays the thin one the owner chose.
    if (glow) for (const c of ['r', 'g', 'b']) setFloat(glow, `_TintColor.${c}`, dying?.glow ?? 0);
  }

  /** When its last birth ended, by the scene's clock: `FX_Reborn_Idle` starts there, as the client's animator goes on to it. */
  private rebornAt = 0;

  private reborn(o: Obj, low: boolean): void {
    const t = played(o.rebornTurn, DETAIL_MS.reborn.on);
    const wait = 0.4;
    const born = o.rebornTurn < 1;
    const on = o.reborn && (!born || t >= wait);
    const rim = this.show('reborn', on);
    const shards = this.show('rebornShards', on && !low);
    // The light covers (`Particles_Transparent_ColorAsAlpha`) and lies lower than the rim: it is drawn first, as Unity's
    // sorting from afar has it.
    const [light, edge] = [rim?.mesh('/mesh_EdgeGlow_Underlay'), rim?.mesh('/mesh_EdgeGlow')];
    if (light && edge && byRead(light)) light.renderOrder = edge.renderOrder - 0.5;
    const clip = this.host.clip(born ? DETAIL_CLIPS.rebornBirth : DETAIL_CLIPS.rebornIdle);
    if (!on || !clip) return;
    if (born) this.rebornAt = shared.time.value + Math.max(0, wait + clip.length - t);
    const at = born ? t - wait : low ? 0 : THREE.MathUtils.euclideanModulo(shared.time.value - this.rebornAt, clip.length);
    clipFloats(clip, at, (path, attr, value) => {
      // A shard's `_Intensity` is 0 at rest: in a pack without its formula it is unseen.
      const shard = shards?.mesh(path);
      if (shard && byRead(shard)) setFloat(shard, attr, value);
      const mesh = rim?.mesh(path);
      if (!mesh) return;
      if (byRead(mesh)) {
        setFloat(mesh, attr, value);
        return;
      }
      // Without its formula the rim's look at rest is fitted, not the client's: the clip moves its strength by the share of its rest (0.4), and
      // the light under it, in a pack without its formula, comes with its `_AlphaIntensity` (0 to 1) and stays.
      setFloat(mesh, '_Intensity', attr === '_AlphaIntensity' ? Math.min(value, 1) : value / 0.4);
    });
    shards?.pose((rig) => { rig.play(clip, '/GameObjectContainer', at); });
  }

  private dormant(o: Obj, low: boolean): void {
    const turning = o.dormantTurn < 1;
    const clip = this.host.clip(o.dormant ? DETAIL_CLIPS.dormantBirth : DETAIL_CLIPS.dormantDeath);
    const glass = this.show('dormant', o.dormant || (turning && clip !== undefined));
    const fx = this.show('dormantFx', turning && clip !== undefined);
    if (!glass || !clip) return;
    const t = o.dormant && !turning ? clip.length : played(o.dormantTurn, o.dormant ? DETAIL_MS.dormant.on : DETAIL_MS.dormant.off);
    for (const p of [glass, fx]) {
      if (!p) continue;
      // Off in the prefab: a clip that knows nothing of a part leaves it hidden.
      if (p === fx) for (const m of p.group.children) m.visible = false;
      if (!o.dormant || turning) p.pose((rig) => { rig.play(clip, 'Dormant/GameObjectContainer', t); });
      else p.pose(null);
      p.floats(clip, 'GameObjectContainer', t);
      // Without its second texture (the simple tier does not read it) a gleam is a white dome.
      if (low && p === fx) for (const m of p.group.children) if (m.name.includes('_Gleam')) m.visible = false;
    }
  }

  private glints(o: Obj, low: boolean): void {
    const t = o.golden && !low && !this.signature ? glintAt(shared.time.value, o.id) : null;
    const clip = this.host.clip(DETAIL_CLIPS.glint);
    const p = this.show('glints', t !== null && clip !== undefined);
    if (!p || !clip || t === null) return;
    p.pose((rig) => { rig.play(clip, '/Glints', t); });
    p.floats(clip, 'Glints', t);
  }
}

/** The mesh is drawn by its shader's formula: a clip's numbers are its own. */
const byRead = (mesh: THREE.Object3D): boolean => {
  const mat = (mesh as Partial<THREE.Mesh>).material;
  return mat instanceof THREE.ShaderMaterial && hasFormula((mat.userData as { def?: { shader: string } }).def?.shader ?? '');
};

/** A mesh of an opaque program drawn see-through, for a fade of its own. */
function see(mesh: THREE.Object3D): void {
  const mat = (mesh as Partial<THREE.Mesh>).material;
  if (mat instanceof THREE.ShaderMaterial && !mat.transparent) {
    seeThrough(mat, true);
    // Its depth would hide the numbers behind a piece that is already gone.
    mat.depthWrite = false;
    // Out of the actor's own switch (`Actor.apply`), which is for its opaque look.
    mat.userData = { ...mat.userData, family: 'alpha' };
  }
}

const colorOf = (mesh: THREE.Object3D, name: string): readonly number[] | undefined => {
  const mat = (mesh as Partial<THREE.Mesh>).material;
  const def = mat instanceof THREE.ShaderMaterial ? (mat.userData as { def?: { colors?: Record<string, readonly number[]> } }).def : undefined;
  return def?.colors?.[name];
};

/**
 * The armor of a hero (`spell:hero.armor`): two halves fold up from nothing and meet, a star flares over them and a
 * bright seam where they met; the last of it gone, the shield shakes, splits and fades. Sparks are the effects' to draw.
 */
export class ArmorShield {
  private readonly host: Host;
  private readonly icon: THREE.Object3D;
  private readonly shift: THREE.Matrix4;
  private readonly rig: Rig | null;
  private fx: Piece | null = null;
  private moved = false;
  private readonly off: [number, number, number] = [0, 0, 0];

  /** `icon`: the `armor` template's group, already moved by `shift` (`placeArmor`). */
  constructor(host: Host, icon: THREE.Object3D, shift: THREE.Matrix4 | null) {
    this.host = host;
    this.icon = icon;
    this.shift = shift ?? new THREE.Matrix4();
    const data = host.template('armor')?.rig;
    this.rig = data ? new Rig(data, icon.children) : null;
    if (host.probe) this.parts();
  }

  private parts(): Piece | null {
    if (!this.fx && this.host.template('armorFx')) this.fx = new Piece(this.host, 'armorFx');
    return this.fx;
  }

  draw(o: Obj): void {
    const turning = o.armorTurn < 1;
    const on = o.armor > 0;
    const t = played(o.armorTurn, on ? DETAIL_MS.armor.on : DETAIL_MS.armor.off);
    const { shaken } = ARMOR_END;
    this.icon.visible = on || (turning && t < shaken);
    if (!turning) {
      if (this.fx && !this.host.probe) this.fx.group.visible = false;
      if (this.moved) this.rig?.rest().place();
      this.moved = false;
      return;
    }
    const low = shared.simple.value > 0.5;
    const base = MOVE.copy(this.shift);
    if (!on) {
      shakeAt(t, this.off);
      base.premultiply(SHAKE.makeTranslation(...this.off));
    }
    if (this.rig) {
      this.rig.base.copy(base);
      const clip = on ? this.host.clip(DETAIL_CLIPS.armor) : undefined;
      this.rig.rest();
      if (clip) this.rig.play(clip, '/Armor', t);
      this.rig.place();
      this.rig.base.copy(this.shift);
      this.moved = true;
    }
    const fx = this.parts();
    if (!fx) return;
    fx.group.visible = true;
    fx.opacity(o.alpha);
    fx.rig?.base.copy(base);
    const split = !on && t >= shaken;
    const flash = this.host.clip(DETAIL_CLIPS.armorFlash);
    const weld = this.host.clip(DETAIL_CLIPS.armorWeld);
    const seam = 0.5;
    /** Each flare: its node, whether it shows, its clip and the time in it. */
    const flares: [string, boolean, Clip | undefined, number][] = [
      ['/FX_FlareStar_Quad', on && t < seam, flash, t],
      ['/FX_FlareVertical_Quad', on && t >= seam, weld, t - seam],
      // The same flash at twice its speed.
      ['/FX_FlareStar2_Quad', !on, flash, Math.max(t - shaken, 0) * 2],
    ];
    const cut = this.host.clip(DETAIL_CLIPS.armorSplit);
    fx.pose((rig) => {
      for (const [node, shown, clip, at] of flares) if (shown && clip && (on || split)) rig.play(clip, node, at);
      if (split && cut) rig.play(cut, '/Armor_broken', t - shaken);
    });
    for (const [node, shown, clip, at] of flares) {
      const mesh = fx.mesh(node);
      if (!mesh) continue;
      const rest = colorOf(mesh, '_TintColor') ?? [0.5, 0.5, 0.5, 0.5];
      (['r', 'g', 'b', 'a'] as const).forEach((c, i) => { setFloat(mesh, `_TintColor.${c}`, rest[i] ?? 0); });
      if (clip && (on || split)) fx.floats({ ...clip, curves: colours(clip) }, node, at);
      mesh.visible = shown && !low && (clip === undefined || at <= clip.length);
    }
    for (const end of ['_L_mesh', '_R_mesh']) {
      const half = fx.mesh(`/Armor_Broken${end}`);
      if (!half) continue;
      half.visible = split;
      setFloat(half, '_Color.a', 1 - Math.min(Math.max((t - ARMOR_END.fadeAt) / ARMOR_END.fade, 0), 1));
    }
  }
}

/** The light over a Duos team's tile that comes (`SpawnFX/Glow_plane Full`), as its clip switches and dims it; built when first lit. */
export class TileGlow {
  private readonly host: Host;
  private readonly at: THREE.Matrix4;
  private group: THREE.Group | null = null;

  /** `at`: where the prefab's root is from the actor's. */
  constructor(host: Host, at: THREE.Matrix4) {
    this.host = host;
    this.at = at;
    if (host.probe) this.parts();
  }

  private parts(): THREE.Group {
    if (!this.group) {
      this.group = this.host.build('teamGlow', this.host.fx);
      for (const m of this.group.children) m.matrix.premultiply(this.at);
    }
    return this.group;
  }

  draw(o: Obj): void {
    const clip = this.host.clip(DETAIL_CLIPS.tileGlow);
    const on = o.revealTurn < 1 && clip !== undefined && shared.simple.value <= 0.5;
    if (this.group && !this.host.probe) this.group.visible = on;
    if (!on) return;
    const group = this.parts();
    clipFloats(clip, played(o.revealTurn, DETAIL_MS.reveal.on), (_path, attr, value) => {
      for (const m of group.children) setFloat(m, attr, value);
    });
  }
}

const MOVE = new THREE.Matrix4();
const SHAKE = new THREE.Matrix4();
const COLOURS = new WeakMap<Clip, Clip['curves']>();
/** The colour curves of a flare's clip. */
function colours(clip: Clip): Clip['curves'] {
  let list = COLOURS.get(clip);
  if (!list) COLOURS.set(clip, (list = clip.curves.filter((c) => c.attr?.startsWith('_TintColor') === true)));
  return list;
}

/** A row of a flip: ms, turns about X, Y and Z (degrees), height over the rest. */
type FlipRow = readonly [number, number, number, number, number];
const ROW = [0, 0, 0, 0];
const AT = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const EULER = new THREE.Euler();
const ONE = new THREE.Vector3(1, 1, 1);

/** The pose of a flip at `ms`, between its rows, written into `out`. */
export function flipInto(rows: readonly FlipRow[], ms: number, out: THREE.Matrix4): THREE.Matrix4 {
  let i = 0;
  while (i < rows.length - 2 && ms > (rows[i + 1] as FlipRow)[0]) i++;
  const a = rows[i] as FlipRow;
  const b = rows[i + 1] as FlipRow;
  const u = Math.min(Math.max((ms - a[0]) / (b[0] - a[0]), 0), 1);
  for (let k = 0; k < 4; k++) ROW[k] = (a[k + 1] ?? 0) + ((b[k + 1] ?? 0) - (a[k + 1] ?? 0)) * u;
  const [x = 0, y = 0, z = 0, h = 0] = ROW;
  const d = Math.PI / 180;
  // Unity's order: Z, then X, then Y.
  TURN.setFromEuler(EULER.set(x * d, y * d, z * d, 'YXZ'));
  return out.compose(AT.set(0, h, 0), TURN, ONE);
}
