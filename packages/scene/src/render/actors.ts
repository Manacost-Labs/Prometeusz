// Scene actors: the client's prefabs (Card_Play_Ally, Card_Play_Bacon_Hero, Card_Play_Guide, Card_Play_HeroPower,
// Card_Play_GameModeButton and the keyword spells) built from the kit's templates, and flat card renders for the
// hand, the choice and tavern spells (AC9: renders from the site's CDN). Each actor draws one `Obj` of the scene
// state; it holds no timing of its own.
import * as THREE from 'three';
import { BOB_TIER, SPELL_TOKEN } from '../layout.ts';
import type { Obj, ObjKind } from '../model.ts';
import type { Kit, Part, Template, TemplateName } from './kit.ts';
import { actorFx, makeMaterial, setMainTexture, type ActorFx, type SceneMaterial, type TexGetter } from './materials.ts';
import { PALETTE } from '../palette.ts';
import { formatStat, TONES, type Digits } from './numbers.ts';

export interface ActorContext {
  kit: Kit;
  tex: TexGetter;
  digits: Digits;
  lang: 'ru' | 'en';
  /** The word of the Duos partner mark (player's i18n or the default by `lang`). */
  partnerWord: string;
  /** Card portrait (pack art) or the stand-in with the card's name. */
  art(cardId: string): THREE.Texture;
  /** Card render (hand, choice, tavern spell) or the stand-in. */
  render(cardId: string): THREE.Texture;
  /** Flat images of the pack (`images` keys), null when absent. */
  image(key: string): THREE.Texture | null;
  /** Golden card id of a normal card (for renders). */
  goldenOf(cardId: string): string;
  /** The screens' actors (screens/): offered cards and screen objects; null leaves the kind to this file. */
  actor?: (kind: ObjKind, ctx: ActorContext) => Actor | null;
  /** A picture of a string of the pack (P2f) by key, with its size at its `UberText` node; null when the pack has none. */
  text?: (key: string) => { texture: THREE.Texture; size: readonly [number, number] } | null;
}

const DIGIT_EM = 0.5;
/**
 * Widest a stat number may be on its gem (world units at scale 1), as UberText fits its box (`m_Width` 0.45, plus
 * our atlas's outline). Set by the recording (8:10.9): "201" is 41 px of 1920x1080 on the opponent's row.
 */
export const GEM_FIT = 0.58;
/** Card render size in world units at scale 1 (360x546 renders). Калибровать. */
const CARD_W = 2.0;
const CARD_H = (CARD_W * 546) / 360;

function partMeshes(parts: readonly Part[], ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], portraits: SceneMaterial[]): THREE.Object3D[] {
  return parts.map((p) => {
    const ms = p.mats.map((def, i) => {
      const m = makeMaterial(def, ctx.tex, fx);
      mats.push(m);
      if (p.portrait === i) portraits.push(m);
      return m;
    });
    const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(p.matrix);
    const q = ms[0]?.userData.queue ?? 2000;
    mesh.renderOrder = q * 1000 + p.order;
    mesh.name = p.name;
    return mesh;
  });
}

/** A number on a stat gem (or anywhere): atlas glyph quads lying on the table, tinted. */
class Num {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private text = '';
  private readonly digits: Digits;
  private readonly em: number;
  private readonly fit: number;

  /** `onTop`: over everything (damage numbers); `fit`: the widest the number may be. */
  constructor(digits: Digits, fade: { value: number }, em: number, at: THREE.Matrix4 | null, opts: { onTop?: boolean; fit?: number } = {}) {
    this.digits = digits;
    this.em = em;
    this.fit = opts.fit ?? Infinity;
    this.mesh = new THREE.Mesh(this.geo, digits.material(this.color, fade, opts.onTop === true));
    this.mesh.matrixAutoUpdate = false;
    // UberText anchors stand the text plane up; ours lies on the table facing the camera (text +y to Unity +z, the
    // top of the screen), slightly above the gem.
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    if (at) {
      const p = new THREE.Vector3().setFromMatrixPosition(at);
      m.setPosition(p.x, p.y + 0.2, p.z);
    }
    this.mesh.matrix.copy(m);
    this.mesh.renderOrder = 4_000_000;
  }

  set(text: string, tone: THREE.Color, visible: boolean): void {
    this.mesh.visible = visible && text !== '';
    if (text !== this.text) {
      this.text = text;
      this.digits.layout(text, this.em, this.geo, this.fit);
    }
    this.color.value.copy(tone);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** A flat textured quad lying on the table (Unity XZ plane), top of the image towards +z; its faces point down, so
 * its materials are double-sided. `cut`: the share of the image's height left out at its bottom. */
function flatQuad(w: number, h: number, cut = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateX(-Math.PI / 2);
  // PlaneGeometry's +y (image top) went to -z; Unity's screen-up is +z.
  g.scale(1, 1, -1);
  const n = g.getAttribute('position').count;
  if (cut > 0) {
    const uv = g.getAttribute('uv');
    for (let i = 0; i < n; i++) uv.setY(i, cut + uv.getY(i) * (1 - cut));
  }
  g.setAttribute('uv1x', g.getAttribute('uv'));
  g.setAttribute('color4', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4));
  return g;
}

const FLAT_VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLAT_FRAG = /* glsl */ `
uniform sampler2D map; uniform float uFade; uniform float uFlash; uniform float uDeath; uniform float round; varying vec2 vUv;
void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5 || (round > 0.5 && distance(vUv, vec2(0.5)) > 0.5)) discard;
  vec3 c = mix(t.rgb, vec3(dot(vec3(0.3, 0.59, 0.11), t.rgb) * 0.35), uDeath) + uFlash * vec3(0.55, 0.45, 0.22);
  gl_FragColor = vec4(c, t.a * uFade); }`;

function flatMaterial(fx: ActorFx, round = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, uFade: fx.fade, uFlash: fx.flash, uDeath: fx.death, round: { value: round ? 1 : 0 } },
    // Depth written (the image's transparent margin is discarded), so numbers under a flying card stay hidden.
    vertexShader: FLAT_VERT, fragmentShader: FLAT_FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide,
  });
}

const scaleOf = new THREE.Vector3();
const tiltOf = new THREE.Matrix4();

export abstract class Actor {
  readonly root = new THREE.Group();
  /** All of the actor but its damage splat, which stays after a dying card is gone (video 18.717 -> 19.03 s). */
  protected readonly body = new THREE.Group();
  readonly fx = actorFx();
  protected readonly mats: SceneMaterial[] = [];
  protected readonly owned: { dispose(): void }[] = [];
  private transparent = false;
  readonly kind: ObjKind;
  protected readonly ctx: ActorContext;

  constructor(kind: ObjKind, ctx: ActorContext) {
    this.kind = kind;
    this.ctx = ctx;
    this.root.matrixAutoUpdate = false;
    this.root.add(this.body);
  }

  /** Draws the object as it is at this moment. `time` (s) drives the shake. */
  apply(o: Obj, time: number): void {
    const s = o.scale * (1 + 0.14 * o.pop);
    const shake = o.shake > 0 ? Math.sin(time * 70) * 0.06 * o.shake : 0;
    const m = this.root.matrix;
    m.makeRotationY((o.rot * Math.PI) / 180);
    if (o.tilt !== 0) m.multiply(tiltOf.makeRotationX((o.tilt * Math.PI) / 180));
    m.scale(scaleOf.set(s, s, s));
    m.setPosition(o.x + shake, o.y + o.lift, o.z);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = o.alpha > 0.001 || o.splat > 0.001;
    this.body.visible = o.alpha > 0.001;
    this.fx.fade.value = o.alpha;
    this.fx.flash.value = o.flash;
    this.fx.death.value = o.dissolve;
    this.fx.frost.value = o.frozen ? 1 : 0;
    const fading = o.alpha < 0.999;
    if (fading !== this.transparent) {
      this.transparent = fading;
      for (const mat of this.mats) if (mat.userData.family === 'opaque') mat.transparent = fading;
    }
    this.update(o);
  }

  protected abstract update(o: Obj): void;

  protected add(objects: readonly THREE.Object3D[], parent: THREE.Object3D = this.body): void {
    for (const ob of objects) parent.add(ob);
  }

  protected template(name: TemplateName): Template | undefined {
    return this.ctx.kit.templates[name];
  }

  protected build(name: TemplateName, portraits: SceneMaterial[] = []): THREE.Group {
    const g = new THREE.Group();
    const t = this.template(name);
    if (t) this.add(partMeshes(t.parts, this.ctx, this.fx, this.mats, portraits), g);
    this.body.add(g);
    return g;
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    for (const o of this.owned) o.dispose();
    this.root.removeFromParent();
  }
}

/** Damage splat with its number (Card_Play_Ally_DamageSplat). Its materials go into the actor's `mats`; the rest
 * it frees itself. */
class Splat {
  readonly group = new THREE.Group();
  private readonly num: Num;
  private readonly scale = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];

  constructor(owner: Actor, ctx: ActorContext, mats: SceneMaterial[], size: number) {
    const owned = this.owned;
    const fade = { value: 1 };
    const fx = { ...actorFx(), fade };
    const t = ctx.kit.templates.splat;
    if (t) {
      for (const ob of partMeshes(t.parts, ctx, fx, mats, [])) {
        ob.renderOrder = 3_900_000;
        this.scale.add(ob);
      }
    } else {
      const tex = ctx.image('fx.damage');
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xd02020, side: THREE.DoubleSide });
      const quad = new THREE.Mesh(flatQuad(1.6, 1.6), mat);
      quad.renderOrder = 3_900_000;
      owned.push(mat);
      this.scale.add(quad);
    }
    this.num = new Num(ctx.digits, fade, DIGIT_EM * 1.4, null, { onTop: true });
    this.scale.traverse((ob) => {
      if (ob instanceof THREE.Mesh) {
        const list: THREE.Material[] = Array.isArray(ob.material) ? (ob.material as THREE.Material[]) : [ob.material as THREE.Material];
        for (const mat of list) mat.depthTest = false;
      }
    });
    owned.push(this.num);
    this.scale.add(this.num.mesh);
    this.group.add(this.scale);
    this.group.scale.setScalar(size);
    // Over the portrait and the gems.
    this.group.position.y = 0.5;
    this.fade = fade;
    owner.root.add(this.group);
  }

  private readonly fade: { value: number };

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }

  /** A splat of 0 is the "−0" of a divine shield that took the hit (video 14.733 s). */
  set(alpha: number, value: number): void {
    this.group.visible = alpha > 0.001;
    this.fade.value = alpha;
    this.scale.scale.setScalar(0.6 + 0.4 * Math.min(alpha * 1.2, 1));
    this.num.set(`-${value}`, TONES.plain, true);
  }
}

const DARK_VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The purple field of the tier shield turned to the dark metal of Bob's tier shield in the game; the grey rim stays.
const DARK_FRAG = /* glsl */ `
uniform sampler2D map; uniform float uFade; varying vec2 vUv;
void main(){ vec3 t = texture2D(map, vUv).rgb; float sat = max(t.r, max(t.g, t.b)) - min(t.r, min(t.g, t.b));
  vec3 c = mix(t, vec3(0.13, 0.12, 0.14) + t * 0.1, smoothstep(0.12, 0.35, sat));
  gl_FragColor = vec4(c, uFade); }`;

/**
 * The tavern tier flag (`TierShield` of Card_Play_Ally: the shield and the stars of the tier); `dark`: Bob's tier
 * shield, dark metal in the game (its own prefab is not exported yet, P2d). Null in a pack without the `scene` section.
 */
function tierFlag(
  ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], owned: { dispose(): void }[], at: THREE.Matrix4, scale: number, dark: boolean,
): { group: THREE.Group; set(tier: number): void } | null {
  const t = ctx.kit.templates.tierShield;
  if (!t) return null;
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(at).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
  const stars: [number, THREE.Object3D][] = [];
  partMeshes(t.parts, ctx, fx, mats, []).forEach((mesh, i) => {
    const part = t.parts[i];
    const lv = /\/Stars\/Lv(\d)\//.exec(part?.name ?? '')?.[1];
    if (lv) stars.push([Number(lv), mesh]);
    const tex = part?.mats[0]?.tex._MainTex;
    if (dark && tex && part.name.endsWith('/Bacon_TechLevel_Shield') && mesh instanceof THREE.Mesh) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: ctx.tex(tex) }, uFade: fx.fade },
        vertexShader: DARK_VERT, fragmentShader: DARK_FRAG, transparent: true, side: THREE.DoubleSide,
      });
      mesh.material = mat;
      owned.push(mat);
    }
    group.add(mesh);
  });
  let shown = -1;
  return {
    group,
    set(tier: number): void {
      group.visible = tier > 0;
      const lv = Math.min(tier, 7);
      if (lv === shown) return;
      shown = lv;
      for (const [n, mesh] of stars) mesh.visible = n === lv;
    },
  };
}

/** Card_Play_Ally: portrait, frame (normal or golden), gems with numbers, keyword spells, damage splat. */
class MinionActor extends Actor {
  private golden: boolean | null = null;
  private frameGroup: THREE.Group | null = null;
  private portraits: SceneMaterial[] = [];
  private attack: Num | null = null;
  private health: Num | null = null;
  private readonly spells = new Map<string, THREE.Group>();
  private splat: Splat | null = null;
  /** The tier flag over an offer of Bob's (built when first needed). */
  private flag: { group: THREE.Group; set(tier: number): void } | null | undefined;

  constructor(ctx: ActorContext) {
    super('minion', ctx);
  }

  private rebuild(golden: boolean): void {
    if (this.frameGroup) {
      this.frameGroup.removeFromParent();
      for (const m of this.mats.splice(0)) m.dispose();
      for (const g of this.spells.values()) g.removeFromParent();
      this.spells.clear();
      if (this.splat) {
        this.splat.dispose();
        this.owned.splice(this.owned.indexOf(this.splat), 1);
        this.splat = null;
      }
    }
    this.portraits = [];
    if (this.flag) {
      this.flag.group.removeFromParent();
      this.flag = undefined;
    }
    const name: TemplateName = golden ? 'minionGolden' : 'minion';
    this.frameGroup = this.build(this.template(name) ? name : 'minion', this.portraits);
    const anchors = (this.template(name) ?? this.template('minion'))?.anchors ?? {};
    // The old frame's numbers leave the scene with it (review M4).
    this.attack?.dispose();
    this.health?.dispose();
    this.attack = new Num(this.ctx.digits, this.fx.fade, DIGIT_EM, anchors.AttackUberText ?? null, { fit: GEM_FIT });
    this.health = new Num(this.ctx.digits, this.fx.fade, DIGIT_EM, anchors.HealthUberText ?? null, { fit: GEM_FIT });
    this.body.add(this.attack.mesh, this.health.mesh);
    this.golden = golden;
  }

  /** Bob's offers carry their tier flag over the portrait (`TierShield`, shown by `TECH_LEVEL`). */
  private tierFlag(tier: number): void {
    if (tier <= 0 && !this.flag) return;
    if (this.flag === undefined) {
      const at = this.ctx.kit.templates.tierShield?.anchors.TierShield ?? new THREE.Matrix4();
      this.flag = tierFlag(this.ctx, this.fx, this.mats, this.owned, at, 1, false);
      if (this.flag) this.body.add(this.flag.group);
    }
    this.flag?.set(tier);
  }

  private spell(name: TemplateName, on: boolean): THREE.Group | null {
    let g = this.spells.get(name);
    if (!on) {
      if (g) g.visible = false;
      return null;
    }
    if (!g) {
      g = this.build(name);
      this.spells.set(name, g);
    }
    g.visible = true;
    return g;
  }

  protected update(o: Obj): void {
    if (this.golden !== o.golden) this.rebuild(o.golden);
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.attack?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
    this.health?.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    this.spell(o.golden && this.template('tauntGolden') ? 'tauntGolden' : 'taunt', o.taunt);
    this.spell(o.golden && this.template('tauntGolden') ? 'taunt' : 'tauntGolden', false);
    const shield = this.spell('shield', o.shield > 0);
    if (shield) shield.scale.setScalar(1 + 0.35 * (1 - o.shield));
    this.spell('poison', o.poisonous);
    this.spell('venom', o.venomous && !o.poisonous);
    this.spell('windfury', o.windfury);
    this.spell('stealth', o.stealth);
    this.spell('reborn', o.reborn);
    this.spell('deathrattle', o.deathrattle);
    // Frost: the client's frozen spell when the kit has it, else our tint of the portrait.
    if (this.spell('frozen', o.frozen)) this.fx.frost.value = 0;
    this.tierFlag(o.side === 'B' ? o.tier : 0);
    if (o.splat > 0 && !this.splat) {
      this.splat = new Splat(this, this.ctx, this.mats, 1);
      this.owned.push(this.splat);
    }
    this.splat?.set(o.splat, o.splatValue);
  }

  override dispose(): void {
    this.attack?.dispose();
    this.health?.dispose();
    super.dispose();
  }
}

/** A dark disc with a number lying on the table: Bob's tier when the pack has no tier shield (no `scene` section). */
function tierBadge(ctx: ActorContext, fx: ActorFx, x: number, z: number): { disc: THREE.Mesh; num: Num; owned: { dispose(): void }[] } {
  const mat = new THREE.MeshBasicMaterial({ color: 0x1a120b, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  const geo = new THREE.CircleGeometry(0.32, 32).rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, 0.25, z);
  disc.renderOrder = 3_800_000;
  const num = new Num(ctx.digits, fx.fade, DIGIT_EM, new THREE.Matrix4().makeTranslation(x, 0.1, z));
  return { disc, num, owned: [mat, geo, num] };
}

/** Card_Play_Bacon_Hero with Bacon_HeroFrame_Default: portrait, health, armor, damage splat. */
class HeroActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly health: Num;
  private readonly armor: Num;
  private readonly armorIcon: THREE.Mesh | null;
  private splat: Splat | null = null;

  constructor(ctx: ActorContext) {
    super('hero', ctx);
    this.build('hero', this.portraits);
    const anchors = this.template('hero')?.anchors ?? {};
    const at = anchors.HealthUberText ?? null;
    this.health = new Num(ctx.digits, this.fx.fade, DIGIT_EM, at, { fit: GEM_FIT });
    // The armor gem is not exported yet: the pack's armor image above the health gem (калибровать).
    const p = at ? new THREE.Vector3().setFromMatrixPosition(at) : null;
    this.armor = new Num(ctx.digits, this.fx.fade, DIGIT_EM * 0.9, p ? new THREE.Matrix4().makeTranslation(p.x, p.y, p.z + 0.62) : null, { fit: GEM_FIT });
    const icon = ctx.image('hero.armor');
    if (icon && p) {
      const mat = new THREE.MeshBasicMaterial({ map: icon, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      this.armorIcon = new THREE.Mesh(flatQuad(0.62, 0.62), mat);
      this.armorIcon.position.set(p.x, p.y + 0.15, p.z + 0.62);
      this.armorIcon.renderOrder = 3_800_000;
      this.owned.push(mat);
      this.body.add(this.armorIcon);
    } else {
      this.armorIcon = null;
    }
    this.body.add(this.health.mesh, this.armor.mesh);
    this.owned.push(this.health, this.armor);
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.health.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    this.armor.set(String(o.armor), TONES.plain, o.armor > 0);
    if (this.armorIcon) this.armorIcon.visible = o.armor > 0;
    if (o.splat > 0 && !this.splat) {
      this.splat = new Splat(this, this.ctx, this.mats, 1.2);
      this.owned.push(this.splat);
    }
    this.splat?.set(o.splat, o.splatValue);
  }
}

/** Card_Play_Guide with Bacon_BartenderFrame_Default, and our tavern tier: the tier shield left of the portrait. */
class BobActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly tier: (tier: number) => void;

  constructor(ctx: ActorContext) {
    super('bob', ctx);
    this.build('bob', this.portraits);
    const at = new THREE.Matrix4().makeTranslation(...BOB_TIER.at);
    const flag = tierFlag(ctx, this.fx, this.mats, this.owned, at, BOB_TIER.scale, true);
    if (flag) {
      this.body.add(flag.group);
      this.tier = (tier) => { flag.set(tier); };
    } else {
      const badge = tierBadge(ctx, this.fx, BOB_TIER.at[0], BOB_TIER.at[2]);
      this.body.add(badge.disc, badge.num.mesh);
      this.owned.push(...badge.owned);
      this.tier = (tier) => {
        badge.disc.visible = tier > 0;
        badge.num.set(String(tier), TONES.plain, tier > 0);
      };
    }
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.tier(o.tier);
  }
}

/** Card_Play_HeroPower: portrait; a used power goes dark until the next turn (the flip is code; калибровать). */
class HeroPowerActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];

  constructor(ctx: ActorContext) {
    super('heroPower', ctx);
    this.build('heroPower', this.portraits);
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.fx.death.value = Math.max(this.fx.death.value, o.used ? 0.6 : 0);
  }
}

/** Card_Play_GameModeButton: upgrade, refresh or freeze; a held freeze glows. */
class ButtonActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private built = '';

  constructor(ctx: ActorContext) {
    super('button', ctx);
  }

  protected update(o: Obj): void {
    const name: TemplateName = o.key === 'btn:freeze' ? 'button:freeze' : o.key === 'btn:refresh' ? 'button:refresh' : 'button:upgrade';
    if (this.built !== name) {
      this.build(name, this.portraits);
      this.built = name;
    }
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    if (o.used) this.fx.flash.value = Math.max(this.fx.flash.value, 0.35);
  }
}

/** A flat card: hand, choice, tavern spell (card render), trinket (round portrait), leaderboard tile. */
class FlatActor extends Actor {
  private readonly mat: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly num: Num | null;
  /** The leaderboard tile of the current opponent: a ring in the target colour (design.md §П3). */
  private readonly rim: THREE.Mesh | null;

  constructor(kind: ObjKind, ctx: ActorContext) {
    super(kind, ctx);
    const round = kind === 'trinket';
    this.mat = flatMaterial(this.fx, round);
    const square = kind === 'trinket' || kind === 'leader';
    // A tavern spell: the top of its render in the size of the game's token until the token itself (P2d).
    const geo = square ? flatQuad(0.95, 0.95) : kind === 'spell' ? flatQuad(SPELL_TOKEN.w, SPELL_TOKEN.h, SPELL_TOKEN.cut) : flatQuad(CARD_W, CARD_H);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = kind === 'choice' ? 4_200_000 : kind === 'hand' ? 3_600_000 : 3_100_000;
    // A tavern spell stands in a minion's slot: above the table surface the slot height sits in.
    if (kind === 'spell') this.mesh.position.y = 0.15;
    this.body.add(this.mesh);
    this.owned.push(this.mat, geo);
    if (kind === 'leader') {
      // The leaderboard lies over the table and the decorations of its corners, as in the game.
      this.mat.depthTest = false;
      this.num = new Num(ctx.digits, this.fx.fade, DIGIT_EM * 0.8, new THREE.Matrix4().makeTranslation(0.36, 0.05, -0.36), { onTop: true });
      this.body.add(this.num.mesh);
      const rimGeo = flatQuad(1.13, 1.13);
      const rimMat = new THREE.MeshBasicMaterial({ color: PALETTE.target, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      this.rim = new THREE.Mesh(rimGeo, rimMat);
      this.rim.position.y = -0.02;
      this.rim.renderOrder = 3_090_000;
      this.body.add(this.rim);
      this.owned.push(this.num, rimGeo, rimMat);
    } else {
      this.num = null;
      this.rim = null;
    }
  }

  protected update(o: Obj): void {
    let tex: THREE.Texture;
    if (this.kind === 'trinket' || this.kind === 'leader') tex = this.ctx.art(o.cardId);
    else tex = this.ctx.render(o.golden ? this.ctx.goldenOf(o.cardId) : o.cardId);
    const u = this.mat.uniforms.map;
    if (u) u.value = tex;
    if (this.kind === 'leader') {
      this.fx.death.value = o.used ? 0.8 : 0;
      this.num?.set(String(o.health), TONES.plain, !o.used);
      if (this.rim) this.rim.visible = o.opponent;
    }
    // The picked option glows (the game's glow is a particle effect; калибровать).
    if (this.kind === 'choice' && o.used) this.fx.flash.value = Math.max(this.fx.flash.value, 0.3);
  }
}

export function createActor(kind: ObjKind, ctx: ActorContext): Actor {
  const own = ctx.actor?.(kind, ctx);
  if (own) return own;
  switch (kind) {
    case 'minion':
      return new MinionActor(ctx);
    case 'hero':
      return new HeroActor(ctx);
    case 'bob':
      return new BobActor(ctx);
    case 'heroPower':
      return new HeroPowerActor(ctx);
    case 'button':
      return new ButtonActor(ctx);
    case 'spell':
    case 'hand':
    case 'choice':
    case 'trinket':
    case 'leader':
    case 'screen':
      return new FlatActor(kind, ctx);
  }
}
