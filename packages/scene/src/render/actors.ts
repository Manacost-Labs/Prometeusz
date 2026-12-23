// Scene actors: the client's prefabs (Card_Play_Ally, Card_Play_Bacon_Hero, Card_Play_Guide, Card_Play_HeroPower,
// Card_Play_GameModeButton and the keyword spells) built from the kit's templates, and flat card renders for the
// hand, the choice and tavern spells (AC9: renders from the site's CDN). Each actor draws one `Obj` of the scene
// state; it holds no timing of its own.
import * as THREE from 'three';
import { BOB_TIER, SPELL_TOKEN, TEAM_TILE } from '../layout.ts';
import { spotlight } from './lighting.ts';
import type { Obj, ObjKind, Tone } from '../model.ts';
import type { Kit, Part, Template, TemplateName } from './kit.ts';
import { actorFx, makeMaterial, seeThrough, setMainTexture, shared, type ActorFx, type SceneMaterial, type TexGetter } from './materials.ts';
import { PALETTE } from '../palette.ts';
import { LAYER } from './order.ts';
import { numLook, type NumLook } from './num-look.ts';
import { formatStat, plateMaterial, TONES, type Digits } from './numbers.ts';
import { tileST, type HeroFrame, type TilePortrait } from './portraits.ts';
import { VIDEO } from '../timings.ts';
import type { Clip } from '../screens/clips.ts';
import { armorShift, overrideShift, type SecScene } from './section.ts';
import { faceUp, lightCoins, PRICE_NODE, PRICE_TEMPLATES } from './price.ts';
import { ArmorShield, flipInto, MinionDetails, TileGlow, type Host } from './changes.ts';
import { DuoPortal } from './duo-portal.ts';
import { BadgeSwing } from './tier-badge.ts';
import { played, DETAIL_MS } from './details.ts';
import { DEITY_FLIP } from '../screens/timings.ts';
import type { WordsKind } from '../pack.ts';
import { signatureOf, tauntOf, type SignatureCard } from '../constructed/signature.ts';
import { withPicture } from '../constructed/signature-recipes.ts';
import { maskBytes, maskTexture, projected, silhouetteMask, SILHOUETTE_SIZE, type Picture, type Tri } from './silhouette.ts';

export interface ActorContext {
  kit: Kit;
  lighting?: { readonly full: boolean };
  /** Minions go grey as they die (`render/dying.ts`): a Constructed table. */
  dying?: boolean;
  lightSource?: unknown;
  tex: TexGetter;
  digits: Digits;
  lang: 'ru' | 'en';
  /** The word of the Duos partner mark (player's i18n or the default by `lang`). */
  partnerWord: string;
  /** A leaderboard portrait supplied by the card API, or null for the pack's own framing. */
  tileArt?(cardId: string): THREE.Texture | null;
  /** Card portrait or the stand-in with the card's name. */
  art(cardId: string): THREE.Texture;
  /** Card render (hand, choice, tavern spell) or the stand-in. */
  render(cardId: string, premium?: number): THREE.Texture;
  renderFailed?(cardId: string, premium: number): boolean;
  /**
   * A card back (the opponent's hand, the decks of a Constructed table, P4r): the pack's `card.back` image once P2l has
   * one, else the scene's own; absent: the dark stand-in of a card without a picture.
   */
  back?: () => THREE.Texture;
  /** Flat images of the pack (`images` keys), null when absent. */
  image(key: string): THREE.Texture | null;
  /** Golden card id of a normal card (for renders). */
  goldenOf(cardId: string): string;
  /** The hero a hero skin belongs to (the pack's cards.json `parent`); '' when the pack does not say. */
  heroOf?: (cardId: string) => string;
  /** The screens' actors (screens/): offered cards and screen objects; null leaves the kind to this file. */
  actor?: (kind: ObjKind, ctx: ActorContext) => Actor | null;
  /**
   * A picture of a string of the pack (P2f) by key, with its size at its `UberText` node and its style's box; null when
   * the pack has none.
   */
  text?: (key: string) => { texture: THREE.Texture; size: readonly [number, number]; box: readonly [number, number] | null } | null;
  /**
   * The same context whose `tex` only names the textures of `group` (`textureGroup`), without loading them: the scene
   * loads a group before a step shows it (P4g). Absent: `tex` loads at once.
   */
  lazy?: (group: string) => ActorContext;
  /**
   * A warm-up probe's actor (`View.probe`): only its programs matter, so what costs main-thread time to make and no
   * program (the outline's silhouette, review P4l m3) is left for idle time (`fillMasks`).
   */
  probe?: boolean;
  /**
   * The standard game (P4t): a prefab's clip by name without its hash (`HeroWeapon_Sheathe`, `loadInstanceClips`),
   * undefined until it has arrived (the actor then stands in the clip's end pose).
   */
  clip?: (name: string) => Clip | undefined;
  /** The page is on a phone (`phoneScreen`): the client's places for its screen category, where they are used. */
  phone?: boolean;
  /** The standard game (P4t): a card's name in the scene's language (`standard/cards.json`), '' when unknown. */
  cardName?: (cardId: string) => string;
  /** The standard game (P4t): a card's text as HearthstoneJSON has it (`standard/text.<lang>.json`), null without. */
  cardText?: (cardId: string) => string | null;
  /** The standard game (P4t): a card's races and Death Knight runes (`standard/cards.json`), what its plates show. */
  cardMarks?: (cardId: string) => { races: number; runes: number[] };
  /**
   * A texture an actor made itself (P4t: a card's name and text drawn on a canvas) goes to the GPU with the scene's
   * pictures, one a frame after its draw, not in the frame that first shows it (a 50 ms frame at the mulligan).
   */
  upload?: (t: THREE.Texture) => void;
  /**
   * The standard game (P2w): a hand card's name and text drawn in the client's fonts (`standard.words`) with where they
   * lie in the picture by the card's type; null while it loads, undefined when the pack has none for it.
   */
  words?: (cardId: string, type: string) => { texture: THREE.Texture; layout: WordsKind } | null | undefined;
  /**
   * The signature cards (`constructed/signature.ts`): a card's frame, undefined for one the pack does not list, and its
   * picture, the dark slot while it loads; `renders`: the other cards are ready renders. Absent: a pack without them,
   * or a replay.
   */
  signature?: { of(cardId: string): SignatureCard | undefined; picture(cardId: string): THREE.Texture; renders?: boolean };
}

export const DIGIT_EM = 0.5;
/**
 * One em of a stat number on the table, as its `UberText` has it: `m_FontSize` 65 x `m_CharacterSize` 6.5 x `UBER_EM` (a
 * minion's, a hero's, a weapon's and a location's attack and health), 65 x 7 for a hero's `ArmorText`. With `Num`'s `uber`.
 */
export const STAT_EM = 0.4225;
export const ARMOR_EM = 0.455;
/**
 * Widest a stat number may be on its gem (world units at scale 1). The client's UberText box is narrower (0.58 with our
 * atlas's outline: "201" is 41 px of 1920x1080 in the recording, 8:10.9), which leaves "145" and "1,2k" too small to
 * read in a smaller player. This lets three digits keep their size; two minions side by side still have a gap between
 * their numbers (0.86 between the gems).
 */
export const GEM_FIT = 0.72;
/** How narrow a number too wide for its gem is set before it gets lower as well: "145" stands as tall as "55"; "1,2k" fills the room. */
export const GEM_CONDENSE = 0.85;
/** Card render size in world units at scale 1 (360x546 renders). Калибровать. */
export const CARD_W = 2.0;
export const CARD_H = (CARD_W * 546) / 360;

export function partMeshes(parts: readonly Part[], ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], portraits: SceneMaterial[]): THREE.Object3D[] {
  return parts.map((p) => {
    const ms = p.mats.map((def, i) => {
      const m = makeMaterial(def, ctx.tex, fx, p.portrait === i);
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

/** The armor shield moved to its bone (`armorShift`; null leaves it) and where its number goes. */
export function placeArmor(icon: THREE.Object3D, text: THREE.Matrix4 | undefined, shift: THREE.Matrix4 | null): THREE.Matrix4 | null {
  if (shift) for (const m of icon.children) m.matrix.premultiply(shift);
  return text ? (shift ? shift.clone().multiply(text) : text) : null;
}

/** How far above its gem a number's depth is taken: over the gem's own relief, under the next card. */
const NUM_LIFT = 0.2;

/** A number on a stat gem (or anywhere): atlas glyph quads lying on the table, tinted. */
export class Num {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private text = '';
  private readonly digits: Digits;
  private readonly em: number;
  private readonly fit: number;
  private readonly pose: boolean;
  /** Lies on a gem among the table's things: not a splat's number nor a counter on its own plaque. */
  private readonly onGem: boolean;
  private readonly fade: { value: number };
  /** The pill under a number longer than its gem, made when one first comes. */
  private plate: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null;

  /**
   * `onTop`: over everything (damage numbers); `fit`: the widest the number may be. `pose`: drawn in the `UberText`'s
   * own plane, turn and scale (`at` whole), `em` one em of the font in its units (`Digits.layoutEm`); otherwise lying
   * on the table at `at`'s place, `em` a line of the atlas; `uber`: one em of the font in the units of `at` (its scale
   * counts), still lying on the table. `look`: its outline, a gem's without it.
   */
  constructor(
    digits: Digits, fade: { value: number }, em: number, at: THREE.Matrix4 | null,
    opts: { onTop?: boolean; fit?: number; pose?: boolean; uber?: boolean; look?: NumLook } = {},
  ) {
    this.digits = digits;
    this.em = opts.uber ? digits.line(em) * (at ? scaleOf.setFromMatrixScale(at).x : 1) : em;
    this.fit = opts.fit ?? Infinity;
    this.pose = opts.pose === true && at !== null;
    this.onGem = !this.pose && opts.onTop !== true && Number.isFinite(this.fit);
    this.fade = fade;
    this.mesh = new THREE.Mesh(this.geo, digits.material(this.color, fade, opts.onTop === true, this.pose ? 0 : NUM_LIFT, opts.look));
    this.mesh.matrixAutoUpdate = false;
    // UberText anchors stand the text plane up; ours lies on the table facing the camera (text +y to Unity +z, the
    // top of the screen); its depth is taken above the gem (`NUM_LIFT`).
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    if (at && this.pose) m.copy(at);
    else if (at) {
      const p = new THREE.Vector3().setFromMatrixPosition(at);
      m.setPosition(p.x, p.y, p.z);
    }
    this.mesh.matrix.copy(m);
    this.mesh.renderOrder = LAYER.number;
  }

  set(text: string, tone: THREE.Color, visible: boolean): void {
    this.mesh.visible = visible && text !== '';
    if (text !== this.text) {
      this.text = text;
      if (this.pose) this.digits.layoutEm(text, this.em, this.geo, this.fit);
      else this.digits.layout(text, this.em, this.geo, this.fit, GEM_CONDENSE);
      this.back(this.onGem && text.length > 2);
    }
    this.color.value.copy(tone);
  }

  /** Lays the pill under the number as it is set now, or takes it away: two digits stay on their gem. */
  private back(on: boolean): void {
    if (on && !this.plate) {
      this.plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), plateMaterial(this.fade, NUM_LIFT));
      this.mesh.add(this.plate);
    }
    if (!this.plate) return;
    this.plate.visible = on;
    this.geo.computeBoundingBox();
    const box = this.geo.boundingBox;
    if (!on || !box || box.isEmpty()) return;
    const w = (box.max.x - box.min.x) * 1.14;
    const h = (box.max.y - box.min.y) * 1.3;
    this.plate.scale.set(w, h, 1);
    const aspect = this.plate.material.uniforms.aspect;
    if (aspect) aspect.value = Math.max(1, w / h);
    // Under its digits, whatever order its actor gave them.
    this.plate.renderOrder = this.mesh.renderOrder - 0.5;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.plate?.geometry.dispose();
    this.plate?.material.dispose();
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * The health gem and its number jumping as damage changes the number (`Obj.hurt`): their meshes scaled about the
 * number's place.
 */
export class GemJump {
  private readonly parts: { mesh: THREE.Object3D; base: THREE.Matrix4 }[] = [];
  private readonly at = new THREE.Vector3();
  private shown = 0;

  constructor(meshes: readonly THREE.Object3D[], at: THREE.Matrix4 | null) {
    for (const mesh of meshes) this.parts.push({ mesh, base: mesh.matrix.clone() });
    if (at) this.at.setFromMatrixPosition(at);
  }

  set(hurt: number): void {
    if (hurt === this.shown) return;
    this.shown = hurt;
    const s = 1 + VIDEO.hurtGrow * hurt;
    JUMP.makeTranslation(this.at.x, this.at.y, this.at.z).multiply(SCALE.makeScale(s, s, s)).multiply(BACK.makeTranslation(-this.at.x, -this.at.y, -this.at.z));
    for (const p of this.parts) {
      p.mesh.matrix.multiplyMatrices(JUMP, p.base);
      p.mesh.matrixWorldNeedsUpdate = true;
    }
  }
}
const JUMP = new THREE.Matrix4();
const SCALE = new THREE.Matrix4();
const BACK = new THREE.Matrix4();

/** The meshes of a group whose part lies under `HealthObject`. */
export function healthGem(group: THREE.Object3D): THREE.Object3D[] {
  return group.children.filter((m) => m.name.includes('/HealthObject/'));
}

/** A flat textured quad lying on the table (Unity XZ plane), top of the image towards +z; its faces point down, so
 * its materials are double-sided. `cut`: the share of the image's height left out at its bottom. */
export function flatQuad(w: number, h: number, cut = 0): THREE.BufferGeometry {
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

export function flatMaterial(fx: ActorFx, round = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, uFade: fx.fade, uFlash: fx.flash, uDeath: fx.death, round: { value: round ? 1 : 0 } },
    // Depth written (the image's transparent margin is discarded), so numbers under a flying card stay hidden.
    vertexShader: FLAT_VERT, fragmentShader: FLAT_FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide,
  });
}

const scaleOf = new THREE.Vector3();
const tiltOf = new THREE.Matrix4();
const rollOf = new THREE.Matrix4();

export abstract class Actor {
  readonly root = new THREE.Group();
  /** All of the actor but its damage splat, which stays after a dying card is gone (video 18.717 -> 19.03 s). */
  protected readonly body = new THREE.Group();
  readonly fx = actorFx();
  private readonly spot: THREE.Vector4 | null;
  protected readonly mats: SceneMaterial[] = [];
  protected readonly owned: { dispose(): void }[] = [];
  private transparent = false;
  readonly kind: ObjKind;
  protected readonly ctx: ActorContext;
  /** Part of an end screen: drawn sharp over the table behind it (`render/behind.ts`). */
  over = false;
  /** How far this end screen takes the table out of focus and colour, 0..1. */
  behind = 0;

  constructor(kind: ObjKind, ctx: ActorContext) {
    this.kind = kind;
    this.ctx = ctx;
    this.spot = ctx.lighting && (kind === 'hero' || kind === 'bob') ? spotlight(ctx.kit.section?.actors[kind]) : null;
    if (this.spot) this.fx.spot = { value: new THREE.Vector4(0, 0, 0, 0) };
    if (ctx.dying && kind === 'minion') this.fx.dying = { value: 0 };
    this.root.matrixAutoUpdate = false;
    this.root.add(this.body);
  }

  /** Draws the object as it is at this moment. */
  apply(o: Obj): void {
    const s = o.scale * (1 + 0.14 * o.pop);
    const m = this.root.matrix;
    m.makeRotationY((o.rot * Math.PI) / 180);
    // Unity's order: Y, then X, then Z (`Quaternion.Euler`).
    if (o.tilt !== 0) m.multiply(tiltOf.makeRotationX((o.tilt * Math.PI) / 180));
    if (o.roll !== 0) m.multiply(rollOf.makeRotationZ((o.roll * Math.PI) / 180));
    m.scale(scaleOf.set(s, s, s));
    m.setPosition(o.x, o.y + o.lift, o.z);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = o.alpha > 0.001 || o.splat > 0.001;
    this.body.visible = o.alpha > 0.001;
    this.fx.fade.value = o.alpha;
    this.fx.flash.value = o.flash;
    if (this.fx.dying) this.fx.dying.value = o.dissolve;
    this.fx.frost.value = o.frozen ? 1 : 0;
    if (this.spot && this.fx.spot) {
      const { x, y, z, w } = this.spot;
      // Heroes use splats rather than a minion's hurt track. Follow the lamp through tilt and yaw.
      const gain = this.ctx.lighting?.full ? Math.min(1, Math.max(o.flash, o.lift, o.splat)) : 0;
      const center = this.fx.spot.value.set(x, 0, y, 1).applyMatrix4(m);
      center.set(center.x, -center.z, 1 / Math.max(0.01, z * s), gain * w * 0.42);
    }
    this.update(o);
    // After the update: an actor that fades in may have built its parts just now (a large card, Your Turn).
    const fading = o.alpha < 0.999;
    if (fading || this.transparent) for (const mat of this.mats) if (mat.userData.family === 'opaque') seeThrough(mat, fading);
    this.transparent = fading;
  }

  private liveStats?: Map<GemLayout, { mesh: THREE.Mesh | null; num: Num }[]>;

  /** Hand actors are reused when seeking. A different finish or a fallback can move both printed numbers. */
  protected renderStats(o: Obj, tex: THREE.Texture | null, constructed = false): void {
    const size = tex?.image as { width: number; height: number } | undefined;
    const layout = size && o.cardId && (o.attackTone !== 'plain' || o.healthTone !== 'plain')
      ? renderGems(size.width, size.height, o.golden, constructed) : null;
    if (layout && !this.liveStats?.has(layout)) {
      const em = HAND_DIGIT_EM * layout.digit / RENDER_GEMS.plain.digit;
      (this.liveStats ??= new Map()).set(layout, [
        this.gem('minion.attack', handGem(layout.attack, layout.height), em, 'AttackUberText'),
        this.gem('minion.health', handGem(layout.health, layout.height), em, 'HealthUberText'),
      ]);
    }
    this.liveStats?.forEach((gems, current) => {
      gems.forEach((g, i) => {
        const tone = i === 0 ? o.attackTone : o.healthTone;
        const show = current === layout && handGemShown(o, tone);
        if (g.mesh) g.mesh.visible = show;
        g.num.set(formatStat(i === 0 ? o.attack : o.health, this.ctx.lang), TONES[tone], show);
      });
    });
  }

  /**
   * A hand card's live stat: the pack's gem with the number over the render's printed one. Hidden until the card's
   * stat is buffed or damaged (the render prints the base stats). Depth-tested, so a card above in the fan hides it.
   */
  private gem(image: string, at: ReturnType<typeof handGem>, em: number, text: string): { mesh: THREE.Mesh | null; num: Num } {
    const tex = this.ctx.image(image);
    let mesh: THREE.Mesh | null = null;
    if (tex) {
      const mat = flatMaterial(this.fx);
      const u = mat.uniforms.map;
      if (u) u.value = tex;
      const geo = flatQuad(at.w, at.h);
      mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(at.x, 0.03, at.z);
      mesh.renderOrder = LAYER.handGem;
      mesh.visible = false;
      this.body.add(mesh);
      this.owned.push(mat, geo);
    }
    const num = new Num(this.ctx.digits, this.fx.fade, em, new THREE.Matrix4().makeTranslation(at.nx, 0.05, at.nz),
      { fit: HAND_GEM_FIT, look: numLook(this.ctx.kit.section, 'hand.minion', `/${text}`) });
    num.mesh.renderOrder = LAYER.handNumber;
    this.body.add(num.mesh);
    this.owned.push(num);
    return { mesh, num };
  }

  private coin: { group: THREE.Group; num: Num } | null = null;

  /** The coin with the object's price (render/price.ts), made when the first price comes; `up`: its side is up. */
  protected price(o: Obj, up = true): void {
    const name = PRICE_TEMPLATES[this.kind];
    const label = name && this.template(name)?.label;
    if (o.price >= 0 && !this.coin && label) {
      const [actor, end] = PRICE_NODE[this.kind] ?? [];
      const shift = this.ctx.phone && actor && end ? overrideShift(this.ctx.kit.section, actor, end, true) : null;
      const group = this.build(name);
      lightCoins(group.children);
      if (shift) for (const m of group.children) m.matrix.premultiply(shift);
      const at = shift ? shift.multiply(label.at) : label.at;
      const num = new Num(this.ctx.digits, this.fx.fade, label.em, at, { fit: GEM_FIT, uber: true, look: label.look });
      this.body.add(num.mesh);
      this.owned.push(num);
      this.coin = { group, num };
    }
    if (!this.coin) return;
    const shown = o.price >= 0 && up;
    this.coin.group.visible = shown;
    this.coin.num.set(String(Math.max(0, o.price)), TONES.plain, shown);
  }

  protected abstract update(o: Obj): void;

  protected add(objects: readonly THREE.Object3D[], parent: THREE.Object3D = this.body): void {
    for (const ob of objects) parent.add(ob);
  }

  protected template(name: TemplateName): Template | undefined {
    return this.ctx.kit.templates[name];
  }

  /** The template's meshes in a group of the body; `fx`: effect uniforms of their own (a glow that fades alone). */
  protected build(name: TemplateName, portraits: SceneMaterial[] = [], fx: ActorFx = this.fx): THREE.Group {
    const g = new THREE.Group();
    const t = this.template(name);
    if (t) this.add(partMeshes(t.parts, this.ctx, fx, this.mats, portraits), g);
    this.body.add(g);
    return g;
  }

  /** What the actor's changing parts are built with. */
  protected host(): Host {
    return {
      build: (name, fx) => this.build(name, [], fx), template: (name) => this.template(name), clip: (name) => this.ctx.clip?.(name),
      fx: this.fx, probe: this.ctx.probe === true,
    };
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    for (const o of this.owned) o.dispose();
    this.root.removeFromParent();
  }
}

/**
 * Damage splat with its number (`Card_Play_Ally_DamageSplat` of a minion, `Card_Play_BG_Hero_DamageSplat` of a hero).
 * Its materials go into the actor's `mats`; the rest it frees itself. From the pack's scene section the splat stands
 * where its prefab root does and its number is its `UberText` (size, turn, place: the recording's "-12" at 880.1 s and
 * "-3" at 19.9 s, tilted 14.7° and centred on the star; QA owner P4m); a pack without them (its `models` only) keeps
 * the older placing, `size` times the minion's.
 */
export class Splat {
  readonly group = new THREE.Group();
  private readonly num: Num;
  private readonly scale = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];

  constructor(owner: Actor, ctx: ActorContext, mats: SceneMaterial[], name: 'splat' | 'heroSplat', size: number) {
    const owned = this.owned;
    const fade = { value: 1 };
    const fx = { ...actorFx(), fade };
    const t = ctx.kit.templates[name] ?? ctx.kit.templates.splat;
    const label = t?.root && t.label ? t.label : null;
    const hero = name === 'heroSplat';
    const order = hero ? LAYER.heroSplat : LAYER.splat;
    if (t) {
      for (const ob of partMeshes(t.parts, ctx, fx, mats, [])) {
        ob.renderOrder = order;
        this.scale.add(ob);
      }
    } else {
      const tex = ctx.image('fx.damage');
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xd02020, side: THREE.DoubleSide, forceSinglePass: true });
      const quad = new THREE.Mesh(flatQuad(1.6, 1.6), mat);
      quad.renderOrder = order;
      owned.push(mat);
      this.scale.add(quad);
    }
    this.num = label
      ? new Num(ctx.digits, fade, label.em, label.at, { onTop: true, pose: true, look: label.look, ...(label.fit ? { fit: label.box[0] } : {}) })
      : new Num(ctx.digits, fade, DIGIT_EM * 1.4, null, { onTop: true });
    this.scale.traverse((ob) => {
      if (ob instanceof THREE.Mesh) {
        const list: THREE.Material[] = Array.isArray(ob.material) ? (ob.material as THREE.Material[]) : [ob.material as THREE.Material];
        for (const mat of list) mat.depthTest = false;
      }
    });
    if (hero) this.num.mesh.renderOrder = LAYER.heroSplatNumber;
    owned.push(this.num);
    this.scale.add(this.num.mesh);
    this.group.add(this.scale);
    if (label && t?.root) {
      // Drawn over everything without depth (its materials), so it needs no lift over the portrait and the gems.
      this.group.matrixAutoUpdate = false;
      this.group.matrix.copy(t.root);
    } else {
      this.group.scale.setScalar(size);
      // Over the portrait and the gems.
      this.group.position.y = 0.5;
    }
    this.fade = fade;
    owner.root.add(this.group);
  }

  private readonly fade: { value: number };

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }

  /**
   * `splat` is its size (past 1 as it grows, `VIDEO.splatGrow`): whole from its first frame, it shows small and grows
   * past its size and dips under it (`VIDEO.splatPop`, recording 882 -> 888 -> 897 -> 906), and shrinks as it goes. A splat of 0 is the "−0" of a divine shield that took the hit.
   */
  set(splat: number, value: number): void {
    this.group.visible = splat > 0.001;
    this.fade.value = Math.min(splat * 4, 1);
    this.scale.scale.setScalar(Math.max(splat, 0));
    this.num.set(`-${value}`, TONES.plain, true);
  }
}

/** The tier of a group of stars `Stars/Lv<n>/` in a part's path, 0 for a part that is not a star. */
function starLevel(path: string): number {
  return Number(/\/Stars\/Lv(\d)\//.exec(path)?.[1] ?? 0);
}

/**
 * A tier shield with its stars under `at` (scaled): the tier flag of Card_Play_Ally or of a tavern spell, Bob's
 * `BaconTechLevelRibbon`; `set(tier)` shows the stars of that tier and hides the shield for 0. Null when the template
 * is not in the pack.
 */
function tierStars(
  t: Template | undefined, ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], at: THREE.Matrix4, scale: number,
): { group: THREE.Group; set(tier: number): void } | null {
  if (!t) return null;
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(at).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
  const stars: [number, THREE.Object3D][] = [];
  partMeshes(t.parts, ctx, fx, mats, []).forEach((mesh, i) => {
    const lv = starLevel(t.parts[i]?.name ?? '');
    if (lv > 0) stars.push([lv, mesh]);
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
  /** The signature card it is drawn as, null else. */
  private signature: SignatureCard | null = null;
  private frameGroup: THREE.Group | null = null;
  private portraits: SceneMaterial[] = [];
  private attack: Num | null = null;
  private health: Num | null = null;
  private jump: GemJump | null = null;
  private readonly spells = new Map<string, THREE.Group>();
  private splat: Splat | null = null;
  /** The tier flag over an offer of Bob's (built when first needed). */
  private flag: { group: THREE.Group; set(tier: number): void } | null | undefined;
  /** The glow of a summon (`Card_Play_Ally_Spawn_Minion`), fading on its own. */
  private glow: THREE.Group | null = null;
  private readonly glowFx = actorFx();
  /** The keywords whose coming and going the client animates (`render/changes.ts`). */
  private readonly details: MinionDetails;
  /** The red outline while it attacks (built when first needed, again for the other frame). */
  private outline: (Outline & { golden: boolean; signature: SignatureCard | null }) | null = null;

  constructor(ctx: ActorContext) {
    super('minion', ctx);
    this.details = new MinionDetails(this.host());
  }

  private rebuild(golden: boolean, signature: SignatureCard | null): void {
    if (this.frameGroup) {
      this.frameGroup.removeFromParent();
      for (const m of this.mats.splice(0)) m.dispose();
      for (const g of this.spells.values()) g.removeFromParent();
      this.spells.clear();
      this.details.clear();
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
    this.glow?.removeFromParent();
    this.glow = null;
    this.signature = signature;
    this.details.signature = signature?.play ? tauntOf(signature.play) : null;
    const name: TemplateName = signature?.play ? `sig:${signature.play}` : golden ? 'minionGolden' : 'minion';
    const t = this.template(name) ?? this.template('minion');
    this.frameGroup = new THREE.Group();
    const parts = t && signature ? withPicture(t.parts, signature, this.ctx.kit.poolTexture) : t?.parts ?? [];
    this.add(partMeshes(parts, this.ctx, this.fx, this.mats, this.portraits), this.frameGroup);
    this.body.add(this.frameGroup);
    const anchors = t?.anchors ?? {};
    // The old frame's numbers leave the scene with it (review M4).
    this.attack?.dispose();
    this.health?.dispose();
    this.attack = new Num(this.ctx.digits, this.fx.fade, STAT_EM, anchors.AttackUberText ?? null, { fit: GEM_FIT, uber: true });
    this.health = new Num(this.ctx.digits, this.fx.fade, STAT_EM, anchors.HealthUberText ?? null, { fit: GEM_FIT, uber: true });
    this.body.add(this.attack.mesh, this.health.mesh);
    this.jump = new GemJump([...healthGem(this.frameGroup), this.health.mesh], anchors.HealthUberText ?? null);
    this.golden = golden;
  }

  private picture(cardId: string): void {
    // A signature's warm-up has a card's id for its frame: its pictures are not asked for.
    if (this.signature && this.ctx.probe) return;
    const art = (this.signature && this.ctx.signature?.picture(cardId)) ?? this.ctx.art(cardId);
    for (const m of this.portraits) setMainTexture(m, art);
  }

  /** The attacker's outline round a signature frame, of its own prefab. */
  private signatureOutline(card: SignatureCard | null): Outline | null {
    const t = card?.play ? this.template(`sig:${card.play}`) : undefined;
    return t && card?.play ? handOutline(this.body, this.fx, this.owned, this.ctx, t, card.play, 'attack', (plane) => projected(t.parts, plane.matrix), ATTACK_STATE) : null;
  }

  /** Bob's offers carry their tier flag over the portrait (`TierShield`, shown by `TECH_LEVEL`). */
  private tierFlag(tier: number): void {
    if (tier <= 0 && !this.flag) return;
    if (this.flag === undefined) {
      const t = this.ctx.kit.templates.tierShield;
      this.flag = tierStars(t, this.ctx, this.fx, this.mats, t?.anchors.TierShield ?? new THREE.Matrix4(), 1);
      if (this.flag) this.body.add(this.flag.group);
    }
    this.flag?.set(tier);
  }

  /** The badge of the card's own keyword now shown. */
  private badge: Obj['badge'] = '';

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
    const signature = signatureOf(this.ctx, o, 'play');
    if (this.golden !== o.golden || this.signature !== signature) this.rebuild(o.golden, signature);
    this.picture(o.cardId);
    this.attack?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
    this.health?.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    this.jump?.set(o.hurt);
    this.details.draw(o);
    this.spell('poison', o.poisonous);
    this.spell('venom', o.venomous && !o.poisonous);
    // One badge at the place (допущение: which wins is the client's code).
    const free = !o.poisonous && !o.venomous;
    const badge = free && o.badge && this.template(o.badge) ? o.badge : '';
    if (badge !== this.badge) {
      if (this.badge) this.spell(this.badge, false);
      this.badge = badge;
    }
    if (badge) this.spell(badge, true);
    this.spell('trigger', o.trigger && free && !badge);
    this.spell('lifesteal', o.lifesteal && free && !badge && !o.trigger);
    const dome = this.spell('elusive', o.elusive);
    // Without its second texture, a few sparks (the simple tier does not read it), the motes are a white dome.
    if (dome) for (const m of dome.children) if (m.name.endsWith('_Motes')) m.visible = shared.simple.value < 0.5;
    this.spell('enrage', o.enraged);
    this.spell('windfury', o.windfury);
    this.spell('deathrattle', o.deathrattle);
    this.spell('immune', o.immune);
    // Frost: the client's frozen spell when the kit has it, else our tint of the portrait.
    if (this.spell('frozen', o.frozen)) this.fx.frost.value = 0;
    this.tierFlag(o.side === 'B' ? o.tier : 0);
    const low = shared.simple.value > 0.5;
    if (!low && o.summon > 0.001 && !this.glow) this.glow = this.build('summonGlow', [], this.glowFx);
    if (this.glow) {
      this.glow.visible = !low && o.summon > 0.001;
      this.glowFx.fade.value = o.summon * o.alpha;
    }
    if (o.splat > 0 && !this.splat) {
      this.splat = new Splat(this, this.ctx, this.mats, 'splat', 1);
      this.owned.push(this.splat);
    }
    this.splat?.set(o.splat, o.splatValue);
    if (o.outline > 0 && (!this.outline || this.outline.golden !== o.golden || this.outline.signature !== signature)) {
      this.outline?.mesh.removeFromParent();
      const made = this.signatureOutline(signature) ?? highlightPlane(this.body, this.fx, this.owned, this.ctx, o.golden)
        ?? outlineRing(this.body, this.fx, this.owned, attackHighlight(this.ctx));
      this.outline = { ...made, golden: o.golden, signature };
    }
    if (this.outline) {
      this.outline.mesh.visible = o.outline > 0.001;
      this.outline.strength.value = o.outline;
    }
  }

  override dispose(): void {
    this.attack?.dispose();
    this.health?.dispose();
    super.dispose();
  }
}

/** The client's shader time: seconds / 20 (`ShaderTime`, scene/shaders.json `clock`). */
const CLOCK_PER_SECOND = 0.05;

/** A minion's outline: its mesh and the strength its track sets (0..1). */
export interface Outline { mesh: THREE.Mesh; strength: { value: number } }

/**
 * `Custom/Selection/Highlight` as P2j read it (scene/shaders.json `formula`): m = 1.2 x `_Intensity` x the silhouette
 * mask; the flare `_FlareTex` at (u x `_UflareScale` + 0.05 T, m x `_VflareScale` + `_VflareSpeed` x T), u the mix of
 * uv0 and uv1 by `_TexCoordTwoWeight`, T the client's shader time (seconds / 20) + `_Seed`; x = `_FlareIntensity` x 2m(m
 * + f x w), w the plane's vertex colour (1 by the card, 0 at the plane's edge); rgb = `_ColorIntensity` x (`_HiColor` x
 * x^2 + `_Color` x (1 - x)), a = x (1 + `_ColorAlphaWeight` (w - 1)), all x `_Colorize`; the 8-bit frame clamps it;
 * Blend SrcAlpha, OneMinusSrcAlpha. Then our fade and the track's strength.
 */
export const HIGHLIGHT_VERT = /* glsl */ `
attribute vec2 uv1x; attribute vec4 color4; uniform float uvTwo;
varying vec2 vUv; varying float vU; varying float vW;
void main(){ vUv = uv; vU = mix(uv.x, uv1x.x, uvTwo); vW = color4.r;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const HIGHLIGHT_FRAG = /* glsl */ `
uniform sampler2D mask; uniform sampler2D flare; uniform float hasFlare; uniform float time; uniform float seed;
uniform float inten; uniform float flareI; uniform float uScale; uniform float vScale; uniform float vSpeed;
uniform float colorI; uniform float caw; uniform vec3 hi; uniform vec3 col; uniform vec4 colorize;
uniform float strength; uniform float uFade;
varying vec2 vUv; varying float vU; varying float vW;
void main(){
  float T = time * ${CLOCK_PER_SECOND.toFixed(2)} + seed;
  float m = 1.2 * inten * texture2D(mask, vUv).r;
  float f = hasFlare > 0.5 ? texture2D(flare, vec2(vU * uScale + 0.05 * T, m * vScale + vSpeed * T)).r : 0.0;
  float x = flareI * 2.0 * m * (m + f * vW);
  vec4 o = clamp(vec4(colorI * (hi * x * x + col * (1.0 - x)), x * (1.0 + caw * (vW - 1.0))) * colorize, 0.0, 1.0);
  gl_FragColor = vec4(o.rgb, o.a * strength * uFade);
}`;


/**
 * The attacker's outline as the client draws it (P2j): the state 47 material (`HighlightAutoAttackingInPlay`) on the
 * actor's `Highlight_Card_Plane` (the `highlight` template), its `_MainTex` the silhouette of the card made by the
 * client's ten steps (`render/silhouette.ts`). Null without the plane, the state or the card (a pack before P2i/P2j).
 */
export function highlightPlane(body: THREE.Group, fx: ActorFx, owned: { dispose(): void }[], ctx: ActorContext, golden: boolean): Outline | null {
  const mat = attackMaterial(ctx.kit.section);
  const k = outlineMask(ctx, golden);
  return mat && k ? highlightMesh(body, fx, owned, ctx, mat, k) : null;
}

/** The plane of an outline with the client's highlight shader: `mat` the state's material, `k` its plane and mask. */
export function highlightMesh(
  body: THREE.Group, fx: ActorFx, owned: { dispose(): void }[], ctx: ActorContext, mat: SecScene['materials'][number], k: { plane: Part; mask: THREE.Texture },
): Outline {
  const f = (name: string, d: number): number => mat.floats[name] ?? d;
  const c = (name: string, d: readonly number[]): number[] => mat.colors[name] ?? [...d];
  const vec3 = (v: readonly number[]): THREE.Vector3 => new THREE.Vector3(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
  const flareId = mat.tex._FlareTex?.tex;
  const ref = flareId ? ctx.kit.poolTexture?.(flareId) ?? null : null;
  const flare = ref ? ctx.tex({ ...ref, clamp: [false, false] }) : null;
  const strength = { value: 0 };
  const z = c('_Colorize', [1, 1, 1, 1]);
  // Defaults: the program's properties (shaders.json).
  const material = new THREE.ShaderMaterial({
    uniforms: {
      mask: { value: k.mask }, flare: { value: flare }, hasFlare: { value: flare ? 1 : 0 }, time: shared.time,
      seed: { value: f('_Seed', 0) }, inten: { value: f('_Intensity', 1) }, flareI: { value: f('_FlareIntensity', 1) },
      uScale: { value: f('_UflareScale', 1) }, vScale: { value: f('_VflareScale', 1) }, vSpeed: { value: f('_VflareSpeed', 1) },
      colorI: { value: f('_ColorIntensity', 1) }, caw: { value: f('_ColorAlphaWeight', 1) }, uvTwo: { value: f('_TexCoordTwoWeight', 1) },
      hi: { value: vec3(c('_HiColor', [0.5, 0.5, 0.5, 1])) }, col: { value: vec3(c('_Color', [0.5, 0.5, 0.5, 1])) },
      colorize: { value: new THREE.Vector4(z[0] ?? 1, z[1] ?? 1, z[2] ?? 1, z[3] ?? 1) }, strength, uFade: fx.fade,
    },
    vertexShader: HIGHLIGHT_VERT, fragmentShader: HIGHLIGHT_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(k.plane.geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(k.plane.matrix);
  // The shader's queue (Transparent), as the actor's own parts.
  mesh.renderOrder = 3000 * 1000 + k.plane.order;
  mesh.name = k.plane.name;
  body.add(mesh);
  owned.push(material);
  return { mesh, strength };
}

/** The mask of `shape` on an outline's plane, at the sizes of `actor`'s `HighlightRender`. */
function silhouetteOf(ctx: ActorContext, actor: string, plane: Part, shape: readonly Tri[] | Picture, px = SILHOUETTE_SIZE): Float32Array {
  const render = ctx.kit.section?.actors[actor]?.behaviours?.find((b) => b.class === 'HighlightRender')?.fields;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 1);
  const half = new THREE.Vector3().setFromMatrixScale(plane.matrix).x / 2;
  return silhouetteMask(shape, half, num(render?.m_SilouetteRenderSize), num(render?.m_SilouetteClipSize), px);
}

/**
 * The plane of a minion's outline and its silhouette mask: the card (`minion` / `minionGolden`) seen from the plane,
 * made once per template and kept on it. The warm-up's probe (`ctx.probe`) gets the texture empty, its silhouette left
 * for idle time after the first frame (`fillMasks`; 20-60 ms of main thread per template, review P4l m3); the first
 * minion that attacks before then makes it at once.
 */
export function outlineMask(ctx: ActorContext, golden: boolean): { plane: Part; mask: THREE.Texture } | null {
  const t = ctx.kit.templates;
  const card = (golden ? t.minionGolden : undefined) ?? t.minion;
  const hl = (golden ? t.highlightGolden : undefined) ?? t.highlight;
  const plane = hl?.parts[0];
  if (!card || !hl || !plane) return null;
  if (!hl.mask) {
    const tex = maskTexture(new Float32Array(SILHOUETTE_SIZE * SILHOUETTE_SIZE));
    hl.mask = tex;
    hl.fill = () => {
      hl.fill = undefined;
      (tex.image.data as Uint8Array).set(maskBytes(silhouetteOf(ctx, golden ? 'minion.premium' : 'minion', plane, projected(card.parts, plane.matrix))));
      tex.needsUpdate = true;
    };
  }
  if (!ctx.probe) hl.fill?.();
  return { plane, mask: hl.mask };
}

/** The highlight state of a card that can be played (`GenFX_HighlightGreen` in a hand). */
const PLAYABLE_STATE = 4;
/** A hand card's mask: a card is small in the hand, and 256 px takes 30-45 ms of main thread where this takes 10-15. */
const HAND_MASK = 128;

/**
 * The green outline of a hand card as the client draws it: the playable state's material of the card's own prefab
 * (`actor`, `std.hand.*`) on its `Highlight_Card_Plane`, the mask the silhouette of `shape`, made once per template and
 * `key`; `state`: another state's. A warm-up's probe gets an empty mask. Null without the plane or the state (a pack before P2l) or the shape.
 */
export function handOutline(
  body: THREE.Group, fx: ActorFx, owned: { dispose(): void }[], ctx: ActorContext, t: Template, actor: string, key: string,
  shape: (plane: Part) => readonly Tri[] | Picture | null, state = PLAYABLE_STATE,
): Outline | null {
  const mat = stateMaterial(ctx.kit.section, actor, state);
  if (!mat || !t.outline) return null;
  const { plane, masks } = t.outline;
  const id = ctx.probe ? 'probe' : key;
  let mask = masks.get(id);
  if (!mask) {
    const of = ctx.probe ? null : shape(plane);
    if (!of && !ctx.probe) return null;
    mask = of ? maskTexture(silhouetteOf(ctx, actor, plane, of, HAND_MASK), HAND_MASK) : maskTexture(new Float32Array(1), 1);
    masks.set(id, mask);
  }
  const made = highlightMesh(body, fx, owned, ctx, mat, { plane, mask });
  made.strength.value = 1;
  return made;
}

/** The silhouettes the warm-up left (`outlineMask`), made now: the scene calls it in idle time after its first frame. */
export function fillMasks(kit: Kit): void {
  for (const t of [kit.templates.highlight, kit.templates.highlightGolden]) t?.fill?.();
}

/**
 * Packs before P2j's plane (no `highlight` template): the oval of `Card_InPlay_Ally/Mesh` (37.2) and the attacker's red
 * band, about 13 px of a 150 px minion (842-878), its
 * edge frayed up to `tip` by the flare of the client's highlight. The band's colours and the flare are those of the
 * minion's highlight state 47, `HighlightAutoAttackingInPlay` (`HighlightState`, P2i; `attackHighlight`); the silhouette
 * is code until the program `Custom/Selection/Highlight` is read (допущение; P2j).
 */
const OVAL = { x: 0.018, z: 0.022, a: 0.735, b: 0.975, band: 0.18, tip: 0.13 } as const;
/**
 * The flare's texture widths around the oval (its streaks become a dozen broad tongues, 842-880) and across the band
 * (калибровка по видео, P4i; the state's `_UflareScale` 0.35 and `_VflareScale` 0.2 are widths in the client's
 * silhouette, not in this oval: with them the band's red was 17 % less than the video's at 858, with these 3.5 % more,
 * P4k), and, without the pack's highlight table, how fast they stream out (its UV per second).
 */
const FLARE = { around: 0.3, across: 0.35, speed: 0.6 } as const;

/**
 * How the state's material is drawn (its program is not read; допущение): the band `_HiColor` x `_ColorIntensity` x
 * `_Intensity` + `_Colorize` x `BAND_COLORIZE`, the tongues adding `_Colorize` x `_FlareIntensity` by the flare
 * (`_FlareTex`, at `FLARE`'s widths), its speed `_VflareSpeed` x `FLARE_SPEED`.
 * `BAND_COLORIZE` 0.3: калибровка по видео (858 and 870: the band's core, its upper quartile, R 221-230 with G and B
 * near 0-28 of 1080p; the state's numbers give (222, 21, 25)). `FLARE_SPEED` 0.05: the client's shader time is seconds / 20 (P2j
 * `clock`; QA P4k Q3: P4i's 0.15 ran the tongues three times too fast), 0.2 UV/s at `_VflareSpeed` 4.
 */
const BAND_COLORIZE = 0.3;
const FLARE_SPEED = 0.05;

/** The attacker's highlight: the flare texture and the shader's numbers. */
export interface AttackHighlight {
  flare: THREE.Texture | null;
  body: THREE.Color;
  tongue: THREE.Color;
  around: number;
  across: number;
  speed: number;
}

/** The highlight state of an attacking minion: `HighlightAutoAttackingInPlay` (P2i). */
export const ATTACK_STATE = 47;

/**
 * The material of `Card_Play_Ally`'s highlight state 47 (the pack's `HighlightState` table, P2i), else null (a pack
 * before it).
 */
export function attackMaterial(section: SecScene | null | undefined): SecScene['materials'][number] | null {
  return stateMaterial(section, 'minion', ATTACK_STATE);
}

/** The material of `actor`'s highlight in the state `type` (`HighlightState`), null without it. */
function stateMaterial(section: SecScene | null | undefined, actor: string, type: number): SecScene['materials'][number] | null {
  const table = section?.actors[actor]?.behaviours?.find((b) => b.class === 'HighlightState')?.fields?.m_HighlightStates;
  if (!Array.isArray(table)) return null;
  const state = (table as { m_StateType?: unknown; m_Material?: { material?: unknown } | null }[]).find((s) => s.m_StateType === type);
  const id = state?.m_Material?.material;
  return typeof id === 'string' ? section?.materials.find((m) => m.id === id) ?? null : null;
}

/** The attacker's highlight by the pack's state 47; without the table P4i's reds with `HighlightYellow`'s flare. */
function attackHighlight(ctx: ActorContext): AttackHighlight {
  const mat = attackMaterial(ctx.kit.section);
  const tex = (id: string | undefined): THREE.Texture | null => {
    const ref = id ? ctx.kit.poolTexture?.(id) ?? null : null;
    return ref ? ctx.tex({ ...ref, clamp: [false, false] }) : null;
  };
  if (!mat) {
    return {
      flare: tex(ctx.kit.section?.materials.find((m) => m.name === 'HighlightYellow')?.tex._FlareTex?.tex),
      body: new THREE.Color(0.93, 0.03, 0.02), tongue: new THREE.Color(0.049, 0.189, 0.14), ...FLARE,
    };
  }
  const c = (k: string): number[] => mat.colors[k] ?? [0, 0, 0, 1];
  const f = (k: string, d: number): number => mat.floats[k] ?? d;
  const [hr = 0, hg = 0, hb = 0] = c('_HiColor');
  const [cr = 0, cg = 0, cb = 0] = c('_Colorize');
  const ci = f('_ColorIntensity', 1) * f('_Intensity', 1);
  const fi = f('_FlareIntensity', 1);
  return {
    flare: tex(mat.tex._FlareTex?.tex),
    body: new THREE.Color(hr * ci + cr * BAND_COLORIZE, hg * ci + cg * BAND_COLORIZE, hb * ci + cb * BAND_COLORIZE),
    tongue: new THREE.Color(cr * fi, cg * fi, cb * fi),
    around: FLARE.around,
    across: FLARE.across,
    speed: f('_VflareSpeed', FLARE.speed / FLARE_SPEED) * FLARE_SPEED,
  };
}

export const OUTLINE_FRAG = /* glsl */ `
uniform float uFade; uniform float strength; uniform sampler2D flare; uniform float hasFlare; uniform float time; varying vec2 vUv;
uniform vec3 band; uniform vec3 tongue; uniform vec3 flareUv;
void main(){
  vec2 p = (vUv - 0.5) * vec2(${(2 * (OVAL.a + OVAL.band + OVAL.tip)).toFixed(4)}, ${(2 * (OVAL.b + OVAL.band + OVAL.tip)).toFixed(4)});
  vec2 q = p / vec2(${OVAL.a.toFixed(4)}, ${OVAL.b.toFixed(4)});
  if (length(q) < 1.0) discard;
  // 1 at the band's solid edge; the flames reach up to the quad's.
  float outer = length(p / vec2(${(OVAL.a + OVAL.band).toFixed(4)}, ${(OVAL.b + OVAL.band).toFixed(4)}));
  float reach = ${(OVAL.tip / (OVAL.a + OVAL.band)).toFixed(4)};
  float around = atan(q.y, q.x) / 6.2832 + 0.5;
  vec2 f = vec2(around * flareUv.x, outer * flareUv.y - time * flareUv.z);
  // Three samples side by side: the streaks blur into soft tongues.
  float l = hasFlare > 0.5 ? (texture2D(flare, f - vec2(0.004, 0.0)).r + texture2D(flare, f).r + texture2D(flare, f + vec2(0.004, 0.0)).r) / 3.0 : 0.0;
  float edge = 0.92 + l * (reach + 0.08);
  float body = 1.0 - smoothstep(edge - 0.1, edge + 0.04, outer);
  // A soft glow past the flames.
  float glow = 0.4 * (1.0 - smoothstep(edge - 0.02, edge + 0.14, outer));
  vec3 c = min(band + tongue * l * smoothstep(0.85, 1.05, outer), vec3(1.0));
  gl_FragColor = vec4(c, max(body, glow) * strength * uFade);
}`;

function outlineRing(body: THREE.Group, fx: ActorFx, owned: { dispose(): void }[], h: AttackHighlight): Outline {
  const strength = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uFade: fx.fade, strength, flare: { value: h.flare }, hasFlare: { value: h.flare ? 1 : 0 }, time: shared.time,
      band: { value: h.body }, tongue: { value: h.tongue }, flareUv: { value: new THREE.Vector3(h.around, h.across, h.speed) },
    },
    vertexShader: FLAT_VERT, fragmentShader: OUTLINE_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const geo = flatQuad(2 * (OVAL.a + OVAL.band + OVAL.tip), 2 * (OVAL.b + OVAL.band + OVAL.tip));
  const mesh = new THREE.Mesh(geo, mat);
  // Under the card (its lowest point is at y 0.011): the card covers the band's inner part.
  mesh.position.set(OVAL.x, 0.004, OVAL.z);
  mesh.renderOrder = 2_999_000;
  body.add(mesh);
  owned.push(mat, geo);
  return { mesh, strength };
}

/** A dark disc with a number lying on the table: Bob's tier when the pack has no tier shield (no `scene` section). */
function tierBadge(ctx: ActorContext, fx: ActorFx, x: number, z: number): { disc: THREE.Mesh; num: Num; owned: { dispose(): void }[] } {
  const mat = new THREE.MeshBasicMaterial({ color: 0x1a120b, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const geo = new THREE.CircleGeometry(0.32, 32).rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(geo, mat);
  disc.position.set(x, 0.25, z);
  disc.renderOrder = LAYER.badge;
  const num = new Num(ctx.digits, fx.fade, DIGIT_EM, new THREE.Matrix4().makeTranslation(x, 0.1, z));
  return { disc, num, owned: [mat, geo, num] };
}

/** The template of a hero with its frame (P2g): `hero` is the Default frame; a pack without the others draws that one. */
const HERO_TEMPLATES: Readonly<Record<HeroFrame, TemplateName>> = { default: 'hero', epic: 'hero:epic', legendary: 'hero:legendary' };

/**
 * Card_Play_Bacon_Hero with its frame by the card's rarity (`portraits.json` `frame`: Bacon_HeroFrame_Default, _Epic,
 * _Legendary; recording 0:02, 20.5 s): portrait, health, armor, the attack gem while it has attack, splat.
 */
class HeroActor extends Actor {
  private portraits: SceneMaterial[] = [];
  private card: THREE.Group | null = null;
  private built: TemplateName | null = null;
  private readonly health: Num;
  private readonly armor: Num;
  /** `AttackObject`: the gem and its number, shown while the hero has attack (recording 19.0-19.5 s: "3" as it hits). */
  private readonly attack: { gem: THREE.Group; num: Num } | null;
  /** The armor shield (`Hero_Armor`), or the pack's flat armor image in a pack without it; null without either. */
  private readonly armorIcon: THREE.Object3D | null;
  /** The shield's coming and going, with the client's shield. */
  private readonly shield: ArmorShield | null;
  private splat: Splat | null = null;
  private jump: GemJump;

  constructor(ctx: ActorContext) {
    super('hero', ctx);
    const anchors = this.template('hero')?.anchors ?? {};
    const at = anchors.HealthUberText ?? null;
    this.health = new Num(ctx.digits, this.fx.fade, STAT_EM, at, { fit: GEM_FIT, uber: true });
    this.jump = new GemJump([this.health.mesh], at);
    const p = at ? new THREE.Vector3().setFromMatrixPosition(at) : null;
    const shield = this.template('armor');
    if (shield) {
      // The shield over the portrait's right edge above the health gem, its number in the middle (recording 14.5 s: "15"
      // over "30" on the opponent's hero, 9:08 "5" over "27" on ours).
      this.armorIcon = this.build('armor');
      // On a PC the shield keeps the place the recording has.
      const shift = ctx.phone ? armorShift(ctx.kit.section, 'hero', true) : null;
      const text = placeArmor(this.armorIcon, shield.anchors.ArmorText, shift);
      this.shield = new ArmorShield(this.host(), this.armorIcon, shift);
      this.armor = new Num(ctx.digits, this.fx.fade, ARMOR_EM, text, { fit: GEM_FIT, uber: true, look: numLook(ctx.kit.section, 'hero.armor', '/ArmorText') });
    } else {
      // A pack without the shield: its armor image above the health gem (калибровать).
      this.shield = null;
      this.armor = new Num(ctx.digits, this.fx.fade, DIGIT_EM * 0.9, p ? new THREE.Matrix4().makeTranslation(p.x, p.y, p.z + 0.62) : null, { fit: GEM_FIT });
      const icon = ctx.image('hero.armor');
      if (icon && p) {
        const mat = new THREE.MeshBasicMaterial({ map: icon, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
        const mesh = new THREE.Mesh(flatQuad(0.62, 0.62), mat);
        mesh.position.set(p.x, p.y + 0.15, p.z + 0.62);
        mesh.renderOrder = LAYER.badge;
        this.owned.push(mat);
        this.body.add(mesh);
        this.armorIcon = mesh;
      } else {
        this.armorIcon = null;
      }
    }
    this.body.add(this.health.mesh, this.armor.mesh);
    this.owned.push(this.health, this.armor);
    if (this.template('heroAttack')) {
      const gem = this.build('heroAttack');
      const num = new Num(ctx.digits, this.fx.fade, STAT_EM, anchors.AttackUberText ?? null, { fit: GEM_FIT, uber: true });
      this.body.add(num.mesh);
      this.owned.push(num);
      this.attack = { gem, num };
    } else {
      this.attack = null;
    }
    // The Default frame until the card is known.
    this.framed('');
  }

  /** The card and its frame for the hero `cardId` (built again only when its frame changes). */
  private framed(cardId: string): void {
    const want = HERO_TEMPLATES[this.ctx.kit.portraits?.frame(cardId) ?? 'default'];
    const name: TemplateName = this.template(want) ? want : 'hero';
    if (name === this.built) return;
    if (this.card) {
      this.card.removeFromParent();
      for (const g of this.card.children) disposeMaterials(g, this.mats);
    }
    this.portraits = [];
    this.card = this.build(name, this.portraits);
    this.built = name;
    const at = this.template(name)?.anchors.HealthUberText ?? null;
    this.jump = new GemJump([...healthGem(this.card), this.health.mesh], at);
  }

  protected update(o: Obj): void {
    this.framed(o.cardId);
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.health.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    this.jump.set(o.hurt);
    this.armor.set(String(o.armor), TONES.plain, o.armor > 0);
    if (this.shield) this.shield.draw(o);
    else if (this.armorIcon) this.armorIcon.visible = o.armor > 0;
    if (this.attack) {
      this.attack.gem.visible = o.attack > 0;
      this.attack.num.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], o.attack > 0);
    }
    if (o.splat > 0 && !this.splat) {
      this.splat = new Splat(this, this.ctx, this.mats, 'heroSplat', 1.2);
      this.owned.push(this.splat);
    }
    this.splat?.set(o.splat, o.splatValue);
  }
}

/** Disposes the materials of an actor's mesh that leaves it and takes them out of `mats`. */
export function disposeMaterials(ob: THREE.Object3D, mats: SceneMaterial[]): void {
  for (let k = mats.length - 1; k >= 0; k--) {
    const m = mats[k] as SceneMaterial;
    const mine = (ob as Partial<THREE.Mesh>).material;
    if (mine !== m && !(Array.isArray(mine) && mine.includes(m))) continue;
    mats.splice(k, 1);
    m.dispose();
  }
}

/**
 * Card_Play_Guide with Bacon_BartenderFrame_Default, and our tavern tier left of the portrait: `BaconTechLevelRibbon`
 * (purple with the tier's stars, recording 0:21 and 9:23); without it in the pack the tier flag of Card_Play_Ally, then
 * a disc with the number.
 */
class BobActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly tier: (o: Obj) => void;

  constructor(ctx: ActorContext) {
    super('bob', ctx);
    this.build('bob', this.portraits);
    const at = new THREE.Matrix4().makeTranslation(...BOB_TIER.at);
    const badge = ctx.kit.templates.tierBadge;
    const flag = badge
      ? tierStars(badge, ctx, this.fx, this.mats, at, BOB_TIER.scale)
      : tierStars(ctx.kit.templates.tierShield, ctx, this.fx, this.mats, at, BOB_TIER.flagScale);
    if (flag) {
      this.body.add(flag.group);
      const swing = new BadgeSwing(flag.group, badge?.anchors.pivot);
      this.tier = (o) => {
        flag.set(o.tier);
        swing.set(o.tierTurn, o.scale);
      };
    } else {
      const badge = tierBadge(ctx, this.fx, BOB_TIER.at[0], BOB_TIER.at[2]);
      this.body.add(badge.disc, badge.num.mesh);
      this.owned.push(...badge.owned);
      this.tier = ({ tier }) => {
        badge.disc.visible = tier > 0;
        badge.num.set(String(tier), TONES.plain, tier > 0);
      };
    }
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.tier(o);
  }
}

/** Card_Play_HeroPower: portrait; a used power lies turned over until the next turn (`HeroPower_Used`, `HeroPower_Restore`). */
class HeroPowerActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  /** The plain token and the golden one, each built once asked for. */
  private readonly tokens = new Map<TemplateName, THREE.Group>();

  constructor(ctx: ActorContext) {
    super('heroPower', ctx);
    this.body.matrixAutoUpdate = false;
  }

  protected update(o: Obj): void {
    const name: TemplateName = o.golden && this.template('heroPowerGolden') ? 'heroPowerGolden' : 'heroPower';
    if (!this.tokens.has(name)) this.tokens.set(name, this.build(name, this.portraits));
    for (const [n, token] of this.tokens) token.visible = n === name;
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    const ms = played(o.usedTurn, o.used ? DETAIL_MS.used.on : DETAIL_MS.used.off) * 1000;
    flipInto(o.used ? DEITY_FLIP.used : DEITY_FLIP.restore, ms, this.body.matrix);
    this.body.matrixWorldNeedsUpdate = true;
    this.price(o, faceUp(this.body.matrix));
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
    this.price(o);
  }
}

/**
 * Bob's tavern spell (`Card_Play_Bacon_Spell`, P2d): the token with its round portrait and the tier flag of its tier;
 * a legendary's dragon; the ice of `Card_Play_Bacon_Ability_Frozen` while the tavern is frozen; its price when the file has it.
 */
class SpellTokenActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly tier: { group: THREE.Group; set(tier: number): void } | null;
  private ice: THREE.Group | null = null;
  /** A legendary spell's dragon round the token (`Unique_Ability_Dragon`, the prefab's `m_eliteObject`). */
  private dragon: THREE.Group | null = null;

  constructor(ctx: ActorContext) {
    super('spell', ctx);
    this.build('bobSpell', this.portraits);
    this.tier = tierStars(ctx.kit.templates.bobSpellTier, ctx, this.fx, this.mats, new THREE.Matrix4(), 1);
    if (this.tier) this.body.add(this.tier.group);
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
    this.tier?.set(o.tier);
    this.price(o);
    if (o.elite && !this.dragon && this.template('dragonSpell')) this.dragon = this.build('dragonSpell');
    if (this.dragon) this.dragon.visible = o.elite;
    if (o.frozen && !this.ice && this.template('spellFrozen')) this.ice = this.build('spellFrozen');
    if (this.ice) this.ice.visible = o.frozen;
    // The ice is the client's model: no tint of ours on top.
    if (this.ice) this.fx.frost.value = 0;
  }
}

/** `PlayerLeaderboardSoloTeam`: the border colours of our tile and of the others' (client 37.2). */
const BORDER = { self: [0, 0.596078, 1], enemy: [0.8, 0.254902, 0.254902] } as const;
/** The health bar's fill: the red of the recording (0:32.5, 9:23); the bar's material leaves it to the code. */
const HEALTH_RED = [0.86, 0.12, 0.1] as const;
/**
 * `ArmorBar`'s `_Percent`: armor / 21 of its plane, fitted to the recording (the code is not read): the grey ends 11 px
 * from the bar's left end at 5 armor (9:08), 36 of 63 px at 12 (0:20.5), 47 of 62 px at 15 (0:14.5).
 */
const ARMOR_FULL = 21;

/**
 * A leaderboard tile (`PlayerLeaderboardTeamSolo`, P2d): the portrait in the frame of `History_Tile_Full`, blue for
 * our own and red for the others, the health bar, the place icon (the crown of the first, the numbered circles of
 * 2-4), the skull of a dead hero, the swords of the two heroes of a combat, the red glow of the opponent's tile.
 * Of a Duos team's tile (`PlayerLeaderboardTeamDuo`) each hero draws their own portrait and swords, the upper one all that
 * the team shares: the one frame, the bars, the place (the two crowns of the first), the skull, the light as it comes.
 */
class LeaderActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];
  private readonly frames: SceneMaterial[] = [];
  private readonly bars: SceneMaterial[] = [];
  /** The armor over the health bar (P2g data, recording 0:20.5: grey from the left, the red health after it). */
  private readonly armorBars: SceneMaterial[] = [];
  private readonly icons = new Map<string, THREE.Object3D[]>();
  private readonly ranks: [number, Num][] = [];
  private readonly glow: THREE.Mesh;
  /** The prefab's own pictures, the lock of a hero not known yet. */
  private readonly locked: (THREE.Texture | null)[] = [];
  /** 0 a hero's own tile, 1 and 2 the upper and the lower hero of a team's. */
  private readonly team: Obj['team'];
  /** The light over a team's tile as it comes. */
  private readonly reveal: TileGlow | null = null;
  /**
   * Each portrait slot with the prefab's material and the hero's framing (`Custom/HistoryTilePortrait`, P2g): the slot
   * shows one of the two.
   */
  private readonly slots: { mesh: THREE.Mesh; index: number; prefab: SceneMaterial; tile: SceneMaterial }[] = [];

  constructor(ctx: ActorContext, team: Obj['team']) {
    super('leader', ctx);
    this.team = team;
    const t = this.template(team > 0 ? 'leaderTeam' : 'leaderTile');
    const own = `/PlayerCard ${String(team)}/`;
    const parts = team === 0 ? t?.parts ?? [] : teamParts((t?.parts ?? []).filter((p) => p.name.includes(own) || (team === 1 && !p.name.includes('/PlayerCard '))), team);
    partMeshes(parts, ctx, this.fx, this.mats, this.portraits).forEach((mesh, i) => {
      const part = parts[i];
      if (!part) return;
      const icon = /\/(?:RootObject|Scaler)\/(XPBar|ArmorBar|Bacon_Rank\d|Bacon_Skull|Bacon_Swords)(\/|$)/.exec(part.name)?.[1];
      if (icon) {
        const list = this.icons.get(icon) ?? [];
        list.push(mesh);
        this.icons.set(icon, list);
      }
      if (part.name.endsWith(team > 0 ? '/History_Tile_Team_mesh' : '/RootObject/Mesh') && mesh instanceof THREE.Mesh) {
        const frame = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as SceneMaterial | undefined;
        if (frame) this.frames.push(frame);
      }
      if (part.name.endsWith('/XPBar') && mesh instanceof THREE.Mesh) this.bars.push(mesh.material as SceneMaterial);
      if (part.name.endsWith('/ArmorBar') && mesh instanceof THREE.Mesh) {
        const m = mesh.material as SceneMaterial;
        // Over the health bar, whatever their depths (it is drawn after it: a transparent queue).
        m.depthTest = false;
        this.armorBars.push(m);
      }
      this.body.add(mesh);
    });
    for (const m of this.portraits) this.locked.push(m.uniforms.map?.value as THREE.Texture | null ?? null);
    this.body.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const list = ob.material as SceneMaterial | SceneMaterial[];
      if (!Array.isArray(list) && this.portraits.includes(list)) ob.material = [list];
      if (!Array.isArray(ob.material)) return;
      (ob.material as SceneMaterial[]).forEach((m, index) => {
        if (!this.portraits.includes(m)) return;
        const tile = makeMaterial({ ...m.userData.def, shader: 'Custom/HistoryTilePortrait' }, ctx.tex, this.fx);
        this.mats.push(tile);
        this.slots.push({ mesh: ob as THREE.Mesh, index, prefab: m, tile });
      });
    });
    if (team === 1) this.reveal = new TileGlow(this.host(), SHARED);
    // A team's tile has one circle for all three places.
    const circle = t?.anchors.Rank2Text?.clone().premultiply(SHARED);
    for (const n of team === 2 ? [] : [2, 3, 4]) {
      // The place number fills about 70 % of its circle (recording 9:23).
      const num = new Num(ctx.digits, this.fx.fade, DIGIT_EM, (team === 1 ? circle : t?.anchors[`Rank${String(n)}Text`]) ?? null,
        { onTop: true, look: numLook(ctx.kit.section, 'leaderboard.tile', '/UberText') });
      this.body.add(num.mesh);
      this.owned.push(num);
      this.ranks.push([n, num]);
    }
    const glowMat = new THREE.ShaderMaterial({
      uniforms: { uFade: this.fx.fade, color: { value: new THREE.Color(0.95, 0.12, 0.1) }, ...(team > 0 && { size: { value: new THREE.Vector2(...TEAM_GLOW) } }) },
      vertexShader: FLAT_VERT, fragmentShader: team > 0 ? TEAM_GLOW_FRAG : GLOW_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const glowGeo = team > 0 ? flatQuad(...TEAM_GLOW) : flatQuad(1.25, 1.25);
    this.glow = new THREE.Mesh(glowGeo, glowMat);
    this.glow.position.set(0.02, -0.05, team > 0 ? -0.448 - TEAM_TILE.portrait[0] : 0);
    this.glow.renderOrder = 3_089_000;
    this.body.add(this.glow);
    this.owned.push(glowMat, glowGeo);
  }

  private show(icon: string, on: boolean): void {
    for (const m of this.icons.get(icon) ?? NONE) m.visible = on;
  }

  /** What the tile shows last drawn: its look changes once a step, not every frame (review P4d m4). */
  private drawn: Pick<Obj, 'ours' | 'health' | 'maxHealth' | 'armor' | 'used' | 'fighting' | 'rank' | 'opponent' | 'cardId'> | null = null;
  /** The hero's framing in the tile (`portraits.json`), null without it; read when the hero changes. */
  private tile: TilePortrait | null = null;

  protected update(o: Obj): void {
    const first = this.drawn === null;
    const d = (this.drawn ??= { ours: o.ours, health: o.health, maxHealth: o.maxHealth, armor: o.armor, used: o.used, fighting: o.fighting, rank: o.rank, opponent: o.opponent, cardId: o.cardId });
    if (first || o.cardId !== d.cardId) {
      d.cardId = o.cardId;
      // The warm-up's tile shows the framing's material, so that its program links before the first step.
      this.frameTile(o.cardId, o.key.startsWith('probe:'));
    }
    // The portrait is asked every frame: it may still be loading (a lookup, nothing allocated).
    const unknown = o.cardId === '' && this.team > 0;
    const art = unknown ? null : this.ctx.tileArt?.(o.cardId) ?? this.tileTexture ?? this.ctx.art(this.tile?.art ?? o.cardId);
    this.portraits.forEach((m, i) => { setMainTexture(m, unknown ? this.locked[i] ?? null : art); });
    for (const sl of this.slots) setMainTexture(sl.tile, art);
    if (first || o.ours !== d.ours) {
      d.ours = o.ours;
      const [r, g, b] = o.ours ? BORDER.self : BORDER.enemy;
      for (const m of this.frames) (m.uniforms.tint?.value as THREE.Vector4 | undefined)?.set(r, g, b, 1);
    }
    const armorChanged = o.armor !== d.armor;
    if (first || o.health !== d.health || o.maxHealth !== d.maxHealth || armorChanged) {
      d.health = o.health;
      d.maxHealth = o.maxHealth;
      d.armor = o.armor;
      const pct = Math.min(Math.max(o.health / Math.max(o.maxHealth, 1), 0), 1);
      for (const m of this.bars) {
        const u = m.uniforms;
        if (u.pct) u.pct.value = pct;
        (u.tint?.value as THREE.Vector4 | undefined)?.set(HEALTH_RED[0], HEALTH_RED[1], HEALTH_RED[2], 1);
      }
      const armor = Math.min(Math.max(o.armor / ARMOR_FULL, 0), 1);
      for (const m of this.armorBars) if (m.uniforms.pct) m.uniforms.pct.value = armor;
    }
    if (first || o.used !== d.used || o.fighting !== d.fighting || o.rank !== d.rank || armorChanged) {
      d.used = o.used;
      d.fighting = o.fighting;
      d.rank = o.rank;
      this.show('XPBar', !o.used);
      this.show('ArmorBar', !o.used && o.armor > 0);
      this.show('Bacon_Skull', o.used);
      this.show('Bacon_Swords', o.fighting);
      if (this.team === 0) for (const [n, icon] of RANK_ICONS) this.show(icon, o.rank === n);
      else {
        this.show('Bacon_Rank1', o.rank === 1);
        this.show('Bacon_Rank2', o.rank > 1);
      }
      for (const [n, num] of this.ranks) num.set(PLACES[n] ?? '', TONES.plain, o.rank === n);
    }
    if (first || o.opponent !== d.opponent) {
      d.opponent = o.opponent;
      this.glow.visible = o.opponent && this.team < 2;
    }
    this.reveal?.draw(o);
  }

  /** A tile texture of its own (`tex`), looked up once when the hero changes. */
  private tileTexture: THREE.Texture | null = null;

  /**
   * The hero's framing in the tile (P2g): the picture, the UVs and the colour of `portraits.json`, unlit, as the client's
   * `Custom/HistoryTilePortrait` draws it. A hero without an entry, or with a `default` one (its own art without
   * framing), keeps the prefab's material: its UVs and light, as before (review P4h m5).
   */
  private frameTile(cardId: string, probe = false): void {
    const entry = this.ctx.kit.portraits?.tile(cardId) ?? null;
    const ref = entry?.tex ? this.ctx.kit.poolTexture?.(entry.tex) ?? null : null;
    this.tile = entry && (entry.art !== null || ref) ? entry : null;
    this.tileTexture = ref ? this.ctx.tex(ref) : null;
    const framed = (this.tile !== null && this.tile.from !== 'default') || probe;
    for (const sl of this.slots) {
      (sl.mesh.material as THREE.Material[])[sl.index] = framed ? sl.tile : sl.prefab;
      if (!framed || !this.tile) continue;
      const st = sl.tile.uniforms.st0?.value as THREE.Vector4 | undefined;
      if (st) tileST(this.tile, st);
      const c = this.tile.color;
      (sl.tile.uniforms.tint?.value as THREE.Vector4 | undefined)?.set(c[0], c[1], c[2], c[3]);
    }
  }
}

/** From the prefab's root to the upper portrait, where a team's shared parts are drawn from. */
const SHARED = new THREE.Matrix4().makeTranslation(0, 0, -TEAM_TILE.portrait[0]);
/** The parts of a team's tile from the portrait of its hero `member`. */
function teamParts(parts: readonly Part[], member: 1 | 2): Part[] {
  const at = new THREE.Matrix4().makeTranslation(0, 0, -TEAM_TILE.portrait[member - 1 as 0 | 1]);
  return parts.map((p) => ({ ...p, matrix: at.clone().multiply(p.matrix) }));
}

const NONE: readonly THREE.Object3D[] = [];
const RANK_ICONS: readonly (readonly [number, string])[] = [[1, 'Bacon_Rank1'], [2, 'Bacon_Rank2'], [3, 'Bacon_Rank3'], [4, 'Bacon_Rank4']];
const PLACES: readonly string[] = ['', '1', '2', '3', '4'];

/** A soft glow around a square: brightest at the edge of the inner square, gone at the quad's edge. */
const GLOW_FRAG = /* glsl */ `
uniform vec3 color; uniform float uFade; varying vec2 vUv;
void main(){ vec2 d = max(abs(vUv - 0.5) - 0.34, 0.0); float r = length(d) / 0.16;
  float a = (1.0 - smoothstep(0.0, 1.0, r)) * step(0.0001, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) - 0.33);
  gl_FragColor = vec4(color * a * uFade, 1.0); }`;

/** The glow quad of a team's tile (1.73 high for a hero's 0.93) and the same ring round it, in units of the table. */
const TEAM_GLOW = [1.25, 2.05] as const;
const TEAM_GLOW_FRAG = /* glsl */ `
uniform vec3 color; uniform float uFade; uniform vec2 size; varying vec2 vUv;
void main(){ vec2 p = abs(vUv - 0.5) * size; float r = length(max(p - (size * 0.5 - 0.2), 0.0)) / 0.2;
  vec2 q = p - (size * 0.5 - 0.2125); float a = (1.0 - smoothstep(0.0, 1.0, r)) * step(0.0001, max(q.x, q.y));
  gl_FragColor = vec4(color * a * uFade, 1.0); }`;

/** The Duos portal with the partner's hero in it. */
class PortalActor extends Actor {
  private readonly portal: DuoPortal | null;

  constructor(ctx: ActorContext) {
    super('portal', ctx);
    const root = this.template('duoPortal')?.anchors.root;
    this.portal = root ? new DuoPortal(this.build('duoPortal'), root) : null;
  }

  protected update(o: Obj): void {
    this.portal?.draw(o, o.cardId ? this.ctx.art(o.cardId) : null, this.ctx.probe === true);
  }
}

/** An in-play trinket: the client's trinket medallion (`Battlegrounds_InPlay_Trinket` ring) with the card's portrait. */
class TrinketActor extends Actor {
  private readonly portraits: SceneMaterial[] = [];

  constructor(ctx: ActorContext) {
    super('trinket', ctx);
    this.build('trinket', this.portraits);
  }

  protected update(o: Obj): void {
    const art = this.ctx.art(o.cardId);
    for (const m of this.portraits) setMainTexture(m, art);
  }
}

/** A gem printed on a card render: the pack's gem image's box (centre, size) and the number's centre, px of the render. */
export interface RenderGem { x: number; y: number; w: number; h: number; nx: number; ny: number }

/**
 * Where a Battlegrounds card render (512 x 776, HearthstoneJSON's `bgs`) prints a minion's attack and health, in px of
 * the render: the pack's `minion.attack` and `minion.health` laid there cover the printed gems, sword and spike
 * included, and the number goes on the printed number's place. A golden card's frame has them smaller and further in.
 * `digit`: the printed digit's height. Fitted by eye on BG32_820, BG24_018, BG19_010_G and BG24_018_G (17.12).
 */
export const RENDER_GEMS = {
  size: [512, 776],
  plain: {
    attack: { x: 85, y: 630, w: 112, h: 119, nx: 88, ny: 642 },
    health: { x: 427, y: 628, w: 82, h: 123, nx: 428, ny: 645 },
    digit: 47, height: 776,
  },
  golden: {
    attack: { x: 72, y: 627, w: 97, h: 104, nx: 77, ny: 637 },
    health: { x: 416, y: 625, w: 74, h: 110, nx: 418, ny: 640 },
    digit: 42, height: 776,
  },
  // Constructed cards have a larger top margin and lower stat gems (BE_017, EX1_116).
  constructed: {
    attack: { x: 90, y: 662, w: 138, h: 154, nx: 95, ny: 674 },
    health: { x: 430, y: 664, w: 98, h: 146, nx: 430, ny: 676 },
    digit: 64, height: 776,
  },
  legendary: {
    attack: { x: 75, y: 640, w: 132, h: 150, nx: 79, ny: 653 },
    health: { x: 426, y: 641, w: 94, h: 142, nx: 426, ny: 654 },
    digit: 62, height: 715,
  },
  signature: {
    attack: { x: 79, y: 627, w: 144, h: 156, nx: 85, ny: 640 },
    health: { x: 451, y: 628, w: 96, h: 146, nx: 453, ny: 641 },
    digit: 65, height: 710,
  },
  // Manacost Battlegrounds frames, measured on BG26_146, BG26_146_G and BG32_873.
  normalApi: {
    attack: { x: 81, y: 622, w: 145, h: 153, nx: 85, ny: 634 },
    health: { x: 456, y: 625, w: 97, h: 145, nx: 455, ny: 636 },
    digit: 64, height: 705,
  },
  goldenApi: {
    attack: { x: 81, y: 644, w: 145, h: 153, nx: 85, ny: 656 },
    health: { x: 456, y: 647, w: 97, h: 145, nx: 455, ny: 658 },
    digit: 64, height: 725,
  },
} as const;

type GemLayout = typeof RENDER_GEMS[Exclude<keyof typeof RENDER_GEMS, 'size'>];

/** The bitmap decoder can round a rescaled height to either neighbouring pixel. */
export function renderGems(width: number, height: number, golden: boolean, constructed = false): GemLayout | null {
  if (!width || !height) return null;
  if (constructed) {
    for (const frame of [RENDER_GEMS.constructed, RENDER_GEMS.legendary, RENDER_GEMS.signature]) {
      if (Math.abs(height - frame.height * width / 512) < 1) return frame;
    }
  }
  for (const frame of [RENDER_GEMS.normalApi, RENDER_GEMS.goldenApi]) {
    if (Math.abs(height - frame.height * width / 512) < 1) return frame;
  }
  if (Math.abs(height / width / (776 / 512) - 1) < 0.015) return golden ? RENDER_GEMS.golden : RENDER_GEMS.plain;
  return null;
}

/** A render's gem in a hand card's units (`CARD_W` x `CARD_H`, the centre at 0, top at +z). */
function handGem(g: RenderGem, h: number): { x: number; z: number; w: number; h: number; nx: number; nz: number } {
  const [w] = RENDER_GEMS.size;
  const k = CARD_W / w;
  return { x: (g.x - w / 2) * k, z: (h / 2 - g.y) * k, w: g.w * k, h: g.h * k, nx: (g.nx - w / 2) * k, nz: (h / 2 - g.ny) * k };
}

/** The em of a hand card's stat number: a digit as tall as the printed one (the atlas's "5" is 51 px of a 64 px em). */
const HAND_DIGIT_EM = (RENDER_GEMS.plain.digit * 64 / 51) * (CARD_W / RENDER_GEMS.size[0]);
/** Widest a hand card's number may be: about two printed digits. */
const HAND_GEM_FIT = 0.32;

/** A hand card's gem shows the live stat when it differs from the render's printed one (a face-up card only). */
export function handGemShown(o: Pick<Obj, 'cardId'>, tone: Tone): boolean {
  return o.cardId !== '' && tone !== 'plain';
}

/**
 * A flat card: hand, choice, tavern spell (card render), trinket (round portrait), leaderboard tile; and the stand-ins of
 * a Constructed table until P2l's actors (P4r): a weapon (round portrait, attack and durability) and a counter (a number
 * on a dark disc).
 */
class FlatActor extends Actor {
  private readonly mat: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly num: Num | null;
  /** A weapon's durability (its attack is `num`). */
  private readonly num2: Num | null;
  /** The leaderboard tile of the current opponent: a ring in the target colour (design.md §П3). */
  private readonly rim: THREE.Mesh | null;
  constructor(kind: ObjKind, ctx: ActorContext) {
    super(kind, ctx);
    const round = kind === 'trinket' || kind === 'weapon' || kind === 'counter';
    this.mat = flatMaterial(this.fx, round);
    const square = kind === 'trinket' || kind === 'leader' || kind === 'weapon' || kind === 'counter';
    // A tavern spell: the top of its render in the size of the game's token until the token itself (P2d).
    const geo = square ? flatQuad(0.95, 0.95) : kind === 'spell' ? flatQuad(SPELL_TOKEN.w, SPELL_TOKEN.h, SPELL_TOKEN.cut) : flatQuad(CARD_W, CARD_H);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = kind === 'choice' ? LAYER.choice : kind === 'hand' ? LAYER.hand : 3_100_000;
    // A tavern spell stands in a minion's slot: above the table surface the slot height sits in, its render's top a
    // little above the slot center (recording 0:21).
    if (kind === 'spell') this.mesh.position.set(0, 0.15, SPELL_TOKEN.dz);
    this.body.add(this.mesh);
    this.owned.push(this.mat, geo);
    if (kind === 'leader') {
      // The leaderboard lies over the table and the decorations of its corners, as in the game.
      this.mat.depthTest = false;
      this.num = new Num(ctx.digits, this.fx.fade, DIGIT_EM * 0.8, new THREE.Matrix4().makeTranslation(0.36, 0.05, -0.36), { onTop: true });
      this.body.add(this.num.mesh);
      const rimGeo = flatQuad(1.13, 1.13);
      const rimMat = new THREE.MeshBasicMaterial({ color: PALETTE.target, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
      this.rim = new THREE.Mesh(rimGeo, rimMat);
      this.rim.position.y = -0.02;
      this.rim.renderOrder = 3_090_000;
      this.body.add(this.rim);
      this.owned.push(this.num, rimGeo, rimMat);
      this.num2 = null;
    } else if (kind === 'weapon' || kind === 'counter') {
      // Over the disc, as the gems of a minion are over its portrait.
      const weapon = kind === 'weapon';
      this.num = new Num(ctx.digits, this.fx.fade, DIGIT_EM * (weapon ? 0.9 : 0.75),
        new THREE.Matrix4().makeTranslation(weapon ? -0.42 : 0, 0.05, weapon ? -0.4 : 0), { onTop: true });
      this.body.add(this.num.mesh);
      this.owned.push(this.num);
      if (weapon) {
        this.num2 = new Num(ctx.digits, this.fx.fade, DIGIT_EM * 0.9, new THREE.Matrix4().makeTranslation(0.42, 0.05, -0.4), { onTop: true });
        this.body.add(this.num2.mesh);
        this.owned.push(this.num2);
      } else {
        this.num2 = null;
      }
      this.rim = null;
    } else {
      this.num = null;
      this.num2 = null;
      this.rim = null;
    }
  }

  protected update(o: Obj): void {
    let tex: THREE.Texture;
    // The standard game's kinds without their actors (P4t): a portrait, a card back, nothing.
    if (this.kind === 'mana' || this.kind === 'cnScreen') this.mesh.visible = false;
    if (this.kind === 'trinket' || this.kind === 'leader' || this.kind === 'weapon' || this.kind === 'location' || this.kind === 'secret') tex = this.ctx.art(o.cardId);
    else if (this.kind === 'deck' && this.ctx.back) tex = this.ctx.back();
    // A counter's disc: the dark slot of a card without a picture.
    else if (this.kind === 'counter') tex = this.ctx.art('');
    // A card of a Constructed table without its face: a card back (P4r).
    else if (this.kind === 'hand' && o.cardId === '' && o.side !== null && this.ctx.back) tex = this.ctx.back();
    else tex = this.ctx.render(o.golden ? this.ctx.goldenOf(o.cardId) : o.cardId, o.premium);
    const u = this.mat.uniforms.map;
    if (u) u.value = tex;
    if (this.kind === 'leader') {
      this.fx.death.value = o.used ? 0.8 : 0;
      this.num?.set(String(o.health), TONES.plain, !o.used);
      if (this.rim) this.rim.visible = o.opponent;
    }
    if (this.kind === 'weapon') {
      this.num?.set(formatStat(o.attack, this.ctx.lang), TONES[o.attackTone], true);
      this.num2?.set(formatStat(o.health, this.ctx.lang), TONES[o.healthTone], true);
    }
    // A counter: `attack` alone (`tier` 1, a deck), else `attack/health` (mana).
    if (this.kind === 'counter') this.num?.set(o.tier === 1 ? String(o.attack) : `${String(o.attack)}/${String(o.health)}`, TONES.plain, true);
    if (this.kind === 'hand' || this.kind === 'choice') {
      const size = tex.image as { width: number; height: number } | undefined;
      this.mesh.scale.z = size?.width && size.height ? CARD_W * size.height / (CARD_H * size.width) : 1;
      if (this.kind === 'hand') this.renderStats(o, tex);
    }
    // The picked option glows (the game's glow is a particle effect; калибровать).
    if (this.kind === 'choice' && o.used) this.fx.flash.value = Math.max(this.fx.flash.value, 0.3);
  }
}

export function createActor(kind: ObjKind, ctx: ActorContext, team: Obj['team'] = 0): Actor {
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
    // The client's actors (P2d) when the pack has them, else the flat stand-ins.
    case 'spell':
      return ctx.kit.templates.bobSpell ? new SpellTokenActor(ctx) : new FlatActor(kind, ctx);
    case 'portal':
      return new PortalActor(ctx);
    case 'trinket':
      return ctx.kit.templates.trinket ? new TrinketActor(ctx) : new FlatActor(kind, ctx);
    case 'leader':
      if (team > 0 && ctx.kit.templates.leaderTeam) return new LeaderActor(ctx, team);
      return ctx.kit.templates.leaderTile ? new LeaderActor(ctx, 0) : new FlatActor(kind, ctx);
    // The standard game's kinds (location to cnScreen) have their actors in `constructed/actors.ts` (through `ctx.actor`);
    // without them, flat.
    case 'hand':
    case 'choice':
    case 'screen':
    case 'weapon':
    case 'counter':
    case 'location':
    case 'secret':
    case 'deck':
    case 'mana':
    case 'cnScreen':
    case 'history':
      return new FlatActor(kind, ctx);
  }
}
