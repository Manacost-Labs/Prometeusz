// Actors of the screens: the hero choice (offered heroes, banner, Confirm, the dark behind them), the end screen (its
// frame by place with our hero), the offered cards of a Discover with its banner and Hide, the
// corners of the combat table turning over, the end turn plate and the Recruit sign. Each draws one `Obj`; what it is
// comes from the object's key (`roleOf`).
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { ICONS, PALETTE } from '../palette.ts';
import { Actor, type ActorContext } from '../render/actors.ts';
import { haloTexture } from '../render/halo.ts';
import type { Part } from '../render/kit.ts';
import { setMainTexture, type ActorFx, type SceneMaterial } from '../render/materials.ts';
import type { HeroFrame } from '../render/portraits.ts';
import { numLook, STAT_LOOK, type NumLook } from '../render/num-look.ts';
import { TONES } from '../render/numbers.ts';
import { eulerQuat, sample } from './clips.ts';
import type { CornerPose, CornerRig, Face, PlaceKit, ScreenKit, SignKit } from './kit.ts';
import { screenMaterial } from './materials.ts';
import { CARD, PLACE_ROOT, pxWidth, SECRET_ZONE } from './layout.ts';
import { FRIENDLY_HERO } from '../layout.ts';
import { placeOf, roleOf } from './objects.ts';
import { SCREEN_MS } from './timings.ts';
import { heroNameKey, TEXT } from './text.ts';

/** Draw order: the table (up to ~4.2 M), the darkening behind a screen, the screen's glow, its parts, its words. */
export const ORDER = {
  dim: 9_000_000, glow: 9_500_000, parts: 10_000_000, gem: 15_000_000, text: 20_000_000, over: 30_000_000,
  // Over the `over` parts, which add their render queue (x1000) to it: the price on Reroll's token.
  overText: 40_000_000,
} as const;

/** Meshes of parts with the screens' materials, drawn after the table (`base`) in their materials' order. */
export function meshes(parts: readonly Part[], ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], portraits: SceneMaterial[], base: number): THREE.Mesh[] {
  return parts.map((p) => {
    const ms = p.mats.map((def, i) => {
      const m = screenMaterial(def, ctx.tex, fx);
      mats.push(m);
      if (p.portrait === i) portraits.push(m);
      return m;
    });
    const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(p.matrix);
    // A multiply shadow goes under what casts it (Unity sorts a queue back to front; the shadow lies lower).
    const under = ms[0]?.userData.family === 'multiply' ? -500 : 0;
    mesh.renderOrder = base + (ms[0]?.userData.queue ?? 2000) * 1000 + p.order + under;
    mesh.name = p.name;
    return mesh;
  });
}

/** A flat quad lying on the table facing the camera, top of the picture towards +z (as the scene's flat cards). */
function flat(w: number, h: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).scale(1, 1, -1);
}

/** A picture tinted and faded with its actor: alpha-blended (words) or added (glow); the canvas keeps the table's alpha. */
export function picture(color: THREE.Color, fade: { value: number }, additive: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, color: { value: color }, uFade: fade },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform vec3 color; uniform float uFade; varying vec2 vUv; void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rgb * color, t.a * uFade); }',
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

const UP = new THREE.Vector3();
const LAY = new THREE.Matrix4().makeRotationX(Math.PI / 2);

/**
 * The plane a picture lies in at its node, facing the camera: the node's XY plane, laid on the table (its XZ plane)
 * where it stands up (the button words; the recording shows them read from above, 0:02). The styles' `plane` (P2f)
 * says the same for every string but 37.2's `hideButton`: `xz`, though its node lies flat (MulliganButton's root and
 * `Button_FloatyButton` turn back each other), which would stand the word edge-on; so the node's transform decides.
 */
function textPlane(at: THREE.Matrix4): THREE.Matrix4 {
  UP.set(0, 0, 1).transformDirection(at);
  return Math.abs(UP.y) < 0.5 ? at.clone().multiply(LAY) : at;
}

/** The picture of a string with its size at its node; null while the pack has none. */
type TextPic = ReturnType<NonNullable<ActorContext['text']>>;

/**
 * A picture of a string (P2f) at its `UberText` node: a quad of the picture's `size` centred on the node, facing the
 * camera (`textPlane`; docs/assets.md "Text pictures"); nothing while the pack has no picture of it.
 */
export class Words {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly at: THREE.Matrix4 | null;
  private key = '';
  private pic: TextPic = null;
  private placed = false;
  /** The picture's left edge stays right of this x of its actor's frame (`fitRight`). */
  private readonly minX: number | null;

  constructor(at: THREE.Matrix4 | null, fx: ActorFx, minX: number | null = null, tint = new THREE.Color(1, 1, 1)) {
    this.at = at;
    this.minX = minX;
    this.mat = picture(tint, fx.fade, false);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = ORDER.text;
  }

  /** Whether the pack has a picture of the current key (loaded or not). */
  get has(): boolean {
    return this.pic !== null;
  }

  /** Shows the picture of `key` once it has loaded; the pack is asked only when the key changes. */
  set(ctx: ActorContext, key: string, on: boolean): void {
    if (key !== this.key) {
      this.key = key;
      this.pic = this.at ? ctx.text?.(key) ?? null : null;
      this.placed = false;
    }
    const img = this.pic?.texture.image as { width?: number } | null | undefined;
    this.mesh.visible = on && this.pic !== null && (img?.width ?? 0) > 0;
    if (!this.mesh.visible || this.placed || !this.pic || !this.at) return;
    this.placed = true;
    const u = this.mat.uniforms.map;
    if (u) u.value = this.pic.texture;
    const [w, h] = this.pic.size;
    this.mesh.matrix.copy(textPlane(this.at)).multiply(new THREE.Matrix4().makeScale(w, h, 1));
    if (this.minX !== null) fitRight(this.mesh.matrix, this.minX);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/**
 * A word's quad `m` whose left edge would reach past `minX` (its actor's frame) shrinks about its right edge into the
 * room left: "Заменить" fills Reroll's `UberText` box, which reaches under the token, where "Reroll" stays right of it
 * (recording 0:02; P4i).
 */
function fitRight(m: THREE.Matrix4, minX: number): void {
  const left = new THREE.Vector3(-0.5, 0, 0).applyMatrix4(m);
  const right = new THREE.Vector3(0.5, 0, 0).applyMatrix4(m);
  if (left.x >= minX || right.x <= minX) return;
  const s = (right.x - minX) / (right.x - left.x);
  const about = new THREE.Matrix4().makeTranslation(right.x, right.y, right.z)
    .multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-right.x, -right.y, -right.z));
  m.premultiply(about);
}

/** Glow pictures by the roundness of their top: drawn once per page (heroes 1). */
const GLOWS = new Map<number, HTMLCanvasElement>();

/** A soft ring of light: the selection glow (the client's is a silhouette effect; допущение). */
function glowPicture(round: number): HTMLCanvasElement | null {
  const cached = GLOWS.get(round);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    // Only the shadow of a stroke drawn past the canvas: a blur of 5 px (`shadowBlur` is twice the deviation) in every
    // browser. Safari has no `filter` on a canvas and drew the ring sharp.
    g.shadowColor = '#fff';
    g.shadowBlur = 10;
    g.shadowOffsetX = 2 * c.width;
    g.translate(-2 * c.width, 0);
    g.strokeStyle = '#fff';
    g.lineWidth = 12;
    g.beginPath();
    // An arch (round top) for a hero, a rounded card for a Discover.
    const [l, t, r, b] = [28, 28, 228, 228];
    const rad = round * 100;
    g.moveTo(l, b);
    g.lineTo(l, t + rad);
    g.arcTo(l, t, l + rad, t, rad);
    g.lineTo(r - rad, t);
    g.arcTo(r, t, r, t + rad, rad);
    g.lineTo(r, b - 20);
    g.arcTo(r, b, r - 20, b, 20);
    g.lineTo(l + 20, b);
    g.arcTo(l, b, l, b - 20, 20);
    g.stroke();
  }
  GLOWS.set(round, c);
  return c;
}

/** `GenFX_HighlightGreen` `_Color` and `_HiColor`: the green of a hero or card that can be picked. */
const GLOW = new THREE.Color(0.1, 1.0, 0.05);
const REROLL_GLOW = new THREE.Color(0.53, 0.84, 1);

/** A glow quad; its picture is shared (not freed with the actor). */
function glowMesh(ctx: ActorContext, w: number, h: number, round: number, fade: ActorFx['fade'], owned: { dispose(): void }[], tint = GLOW): THREE.Mesh {
  const mat = picture(tint, fade, true);
  const u = mat.uniforms.map;
  // The image can live for the page. A texture has renderer-specific dispose listeners
  // which would otherwise keep every past WebGL context (and its canvas) alive.
  const image = glowPicture(round);
  if (u && image) {
    const glows = ctx.kit.glows ??= new Map<number, THREE.CanvasTexture>();
    let texture = glows.get(round);
    if (!texture) {
      texture = new THREE.CanvasTexture(image);
      texture.colorSpace = THREE.NoColorSpace;
      glows.set(round, texture);
    }
    u.value = texture;
  }
  const geo = flat(w, h);
  owned.push(mat, geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = ORDER.glow;
  return mesh;
}

/** Box of the parts `take` picks by name, in the actor's frame. */
function box(parts: readonly Part[], take: (name: string) => boolean): THREE.Box3 {
  const b = new THREE.Box3();
  for (const p of parts) {
    if (!take(p.name)) continue;
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) b.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix));
  }
  return b;
}

/**
 * The place of the armor's number: the middle of its shield, at the shield's own height (the words are drawn over it
 * all the same). Above it the number slides off in perspective, one way on the left of the table, the other on the right.
 */
function onShield(text: THREE.Matrix4 | null, shield: THREE.Box3): THREE.Matrix4 | null {
  return !text || shield.isEmpty() ? text : text.clone().setPosition(shield.getCenter(new THREE.Vector3()));
}

/** The armor's number in the pack's digits, on the shield: while the pack has no picture of it (P2f `armor.<n>`, 0-99). */
class ArmorDigits {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private text = '';
  private readonly ctx: ActorContext;
  private readonly em: number;

  constructor(ctx: ActorContext, fx: ActorFx, at: THREE.Matrix4 | null, em: number, look: NumLook) {
    this.ctx = ctx;
    this.em = em;
    this.mesh = new THREE.Mesh(this.geo, ctx.digits.material(this.color, fx.fade, true, 0, look));
    this.mesh.matrixAutoUpdate = false;
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    if (at) {
      m.setPosition(new THREE.Vector3().setFromMatrixPosition(at));
    }
    this.mesh.matrix.copy(m);
    this.mesh.renderOrder = ORDER.text;
  }

  set(value: number): void {
    const text = value > 0 ? String(value) : '';
    this.mesh.visible = text !== '';
    if (text !== this.text) {
      this.text = text;
      this.ctx.digits.layout(text, this.em, this.geo);
    }
    this.color.value.copy(TONES.plain);
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * The Deity's progress over its medallion (P1c), "2/3" in the pack's digits (the client's Belwe with its black outline,
 * as `ProgressText`'s `Belwe_Outline`) at `ProgressText`: shown by `splat`, `hurt` its grow; only while the medallion
 * faces up (turned over, the number would show through it), centred on the medallion. One em is `PROGRESS_PX` of the
 * recording at the secret zone (калибровка по видео: "2/3" 42 x 27 px over the 64-px medallion, 199.0).
 */
const PROGRESS_PX = 38;

class ProgressDigits {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private readonly fade = { value: 0 };
  private readonly at: THREE.Matrix4;
  private readonly size = new THREE.Matrix4();
  private text = '';
  private readonly ctx: ActorContext;

  constructor(ctx: ActorContext, at: THREE.Matrix4 | null) {
    this.ctx = ctx;
    this.mesh = new THREE.Mesh(this.geo, ctx.digits.material(this.color, this.fade, true, 0, numLook(ctx.kit.section, 'hero.deity', '/ProgressText')));
    this.mesh.matrixAutoUpdate = false;
    this.at = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    if (at) {
      const p = new THREE.Vector3().setFromMatrixPosition(at);
      this.at.setPosition(p.x, p.y, p.z);
    }
    this.mesh.matrix.copy(this.at);
    this.mesh.renderOrder = ORDER.text;
  }

  set(o: Obj): void {
    const up = Math.cos((o.roll * Math.PI) / 180) * Math.cos((o.tilt * Math.PI) / 180) > 0;
    this.mesh.visible = o.splat > 0.001 && up;
    if (!this.mesh.visible) return;
    const text = `${String(o.attack)}/${String(o.health)}`;
    if (text !== this.text) {
      this.text = text;
      this.ctx.digits.layout(text, pxWidth(SECRET_ZONE.L, PROGRESS_PX), this.geo);
    }
    this.fade.value = o.alpha * o.splat;
    // Its size as it pops up (`SCREEN_MS.deityProgress.pop`): `hurt` is the size less 1, 0 at rest.
    const k = Math.max(0, 1 + o.hurt);
    this.mesh.matrix.copy(this.at).multiply(this.size.makeScale(k, k, k));
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** The price on Reroll's token: the armor's picture of 0 at `CostText`, this much of its size (recording: 31 px). */
const COST_SIZE = 0.8;
/** Room between the token and the word on Reroll (units of the hero card). */
const WORD_GAP = 0.02;

/** One role of a screen actor: built once, then set from the object every frame. */
interface Role {
  set(o: Obj): void;
  dispose(): void;
}

/**
 * What the light of a hero choice or a mulligan leaves of the table's red, green and blue: the client turns the table's
 * light down to a dim blue. Not in the pack (the code sets it): the client's own screens against our table (docs/scene.md).
 */
export const DIM_LIGHT = [0.15, 0.2, 0.31] as const;

/** The dark of the screens, with our hero's socket left clear while `hole` is on (an ellipse in the table's x, z). */
const DIM_VERT = /* glsl */ `
uniform vec2 origin; varying vec2 vW; void main(){ vW = position.xz + origin; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DIM_FRAG = /* glsl */ `
uniform float amount; uniform float hole; uniform vec3 light; varying vec2 vW;
void main(){
  float r = length((vW - vec2(${FRIENDLY_HERO.center[0].toFixed(4)}, ${FRIENDLY_HERO.center[2].toFixed(4)})) / vec2(1.05, 1.25));
  float clear = hole * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(mix(vec3(1.0), light, amount * (1.0 - clear)), 1.0); }`;

/** The table darkened behind the hero choice and the mulligan. */
export class Veil {
  readonly mesh: THREE.Mesh;
  private readonly amount = { value: 0 };
  private readonly hole = { value: 0 };
  /** The plane's Unity x, z (its root's place; the view mirrors z above it). */
  private readonly origin = { value: new THREE.Vector2() };

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { amount: this.amount, hole: this.hole, origin: this.origin, light: { value: new THREE.Vector3(...DIM_LIGHT) } },
      vertexShader: DIM_VERT, fragmentShader: DIM_FRAG,
      // Depth-tested at its height: the table under it darkens, the screen's own parts above it (opaque ones are drawn
      // before any transparent object) stay as they are.
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // The table times the light.
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2), mat);
    this.mesh.name = 'veil';
    this.mesh.renderOrder = ORDER.dim;
  }

  set(alpha: number, hole: boolean, x: number, z: number): void {
    this.amount.value = alpha;
    this.hole.value = hole ? 1 : 0;
    this.origin.value.set(x, z);
  }

  dispose(): void {
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

/** The partner's place in a file that does not name its hero: the same partner glyph as on the board. */
function teammatePortrait(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  const bg = g.createRadialGradient(128, 128, 0, 128, 128, 140);
  bg.addColorStop(0, '#284e78');
  bg.addColorStop(1, '#09192b');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  // The foreground portrait overlaps the inner edge of the rear arch.
  g.translate(45, 70);
  g.scale(5, 5);
  g.fillStyle = PALETTE.partner;
  g.fill(new Path2D(ICONS.accountMultiple));
  return new THREE.CanvasTexture(c);
}

/** Screens and the corners of the combat table (`ObjKind` `screen`). */
export class ScreenActor extends Actor {
  private role: Role | null | undefined;
  private corners: boolean | null = null;

  constructor(ctx: ActorContext) {
    super('screen', ctx);
  }

  override apply(o: Obj): void {
    // The corners stand in the world and turn by their clip (`pop`: the share of the clip still to play, not a grow).
    this.corners ??= roleOf(o.key) === 'corners';
    if (this.corners) {
      this.root.matrix.identity();
      this.root.matrixWorldNeedsUpdate = true;
      this.root.visible = o.alpha > 0.001;
      this.body.visible = this.root.visible;
      this.fx.fade.value = o.alpha;
      this.update(o);
      return;
    }
    super.apply(o);
  }

  protected update(o: Obj): void {
    if (this.role === undefined) this.role = this.make(o);
    this.role?.set(o);
  }

  /**
   * The role's parts. A pack without the screens' actors (no `scene` section, or one before P2d) shows the offered
   * heroes as card renders over the table as it is, without the darkening, banner and Confirm.
   */
  private make(o: Obj): Role | null {
    const kit = this.ctx.kit.screens;
    switch (roleOf(o.key)) {
      case 'dim':
        return kit?.hero ? this.backdrop() : null;
      case 'grey':
        // The table itself goes out of focus (`render/behind.ts`): this object only says how far.
        return kit && Object.keys(kit.place).length > 0
          ? { set: (ob) => { this.behind = ob.alpha; }, dispose: () => undefined } : null;
      case 'hero':
        return kit?.hero ? this.hero(kit.hero) : this.card();
      // No card render from the CDN for a hero (owner's bug, P4f): without the pack's actor there is no preview.
      case 'preview':
        return kit?.hero ? this.preview(kit.hero) : null;
      case 'banner':
        return kit?.banner ? this.banner(kit.banner) : null;
      case 'confirm':
        return kit?.confirm ? this.confirm(kit.confirm) : null;
      case 'place': {
        const { piece, placement, hero } = placeOf(o.key);
        this.over = true;
        const p = (o.used ? kit?.duosPlace?.[placement] : undefined) ?? kit?.place[placement];
        return kit && p ? this.place(p, kit, piece, hero, o.look ?? '') : null;
      }
      case 'corners':
        return kit && kit.corners.length > 0 ? this.cornerRigs(kit) : null;
      // The plate's word in the tavern is the turn's timer (0:10, 194.0), which the file does not hold: none there.
      case 'endturn':
        return kit?.endTurn ? this.sign(kit.endTurn, (ob) => (ob.used ? TEXT.endTurnCombat : null)) : null;
      case 'cbanner':
        return kit?.choiceBanner ? this.sign(kit.choiceBanner, () => TEXT.chooseOne) : null;
      case 'chide':
        return kit?.choiceHide ? this.sign(kit.choiceHide, () => TEXT.hide) : null;
      case 'sign':
        return kit?.turnSign ? this.turnSign(kit.turnSign) : null;
      case 'deity':
        return kit?.deity ? this.deity(kit.deity) : null;
      case null:
        return null;
    }
  }

  private addAll(list: readonly THREE.Object3D[]): void {
    for (const ob of list) this.body.add(ob);
  }

  /**
   * A hero card's frames (P2g): one group per frame the pack has, the one of the card's rarity shown (`portraits.json`
   * `frame`; recording 0:02: N'Zoth, Mutanus and George Epic's gold edge, Blackthorn the Default's silver one).
   */
  private framesOf(frames: Partial<Record<HeroFrame, readonly Part[]>>, base: THREE.Matrix4 | null, order: number): (cardId: string) => void {
    const groups = new Map<HeroFrame, THREE.Group>();
    for (const [kind, parts] of Object.entries(frames) as [HeroFrame, readonly Part[]][]) {
      const g = new THREE.Group();
      const placed = base ? parts.map((p) => ({ ...p, matrix: base.clone().multiply(p.matrix) })) : parts;
      for (const m of meshes(placed, this.ctx, this.fx, this.mats, [], order)) g.add(m);
      g.visible = false;
      this.body.add(g);
      groups.set(kind, g);
    }
    let shown: HeroFrame | null = null;
    return (cardId) => {
      const want = this.ctx.kit.portraits?.frame(cardId) ?? 'default';
      const kind = groups.has(want) ? want : 'default';
      if (kind === shown) return;
      shown = kind;
      for (const [k, g] of groups) g.visible = k === kind;
    };
  }

  /** The dark behind the hero choice, at the object's place. */
  private backdrop(): Role {
    const veil = new Veil();
    this.body.add(veil.mesh);
    return {
      // `used`: our hero is down in its socket after the pick and stays bright in the dark (recording 8.3-8.9).
      set: (o) => { veil.set(o.alpha, o.used, o.x, o.z); },
      dispose: () => { veil.dispose(); },
    };
  }

  /** An offered hero as its card render (a pack without the hero choice's actors). */
  private card(): Role {
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, uFade: this.fx.fade },
      vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide,
    });
    const geo = flat(CARD.w * 0.6, CARD.h * 0.6);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = ORDER.parts;
    this.body.add(mesh);
    this.owned.push(mat, geo);
    return {
      set: (o) => {
        const u = mat.uniforms.map;
        if (u) u.value = this.ctx.render(o.cardId);
      },
      dispose: () => undefined,
    };
  }

  /**
   * An offered hero: card, ribbon with the hero's name, frame, Reroll with its token and its price, armor, the pick's
   * glow. Once the choice is made (`tier` 1) the Reroll plates are empty (recording 0:06.4).
   */
  private hero(k: NonNullable<ScreenKit['hero']>): Role {
    const portraits: SceneMaterial[] = [];
    this.addAll(meshes([...k.parts.filter((p) => !k.ribbon.includes(p)), ...k.plate], this.ctx, this.fx, this.mats, portraits, ORDER.parts));
    // The name ribbon, or for a hero offered locked the grey plate with the padlock in its place (не сверено).
    const ribbon = new THREE.Group();
    for (const m of meshes(k.ribbon, this.ctx, this.fx, this.mats, [], ORDER.parts)) ribbon.add(m);
    const locked = new THREE.Group();
    for (const m of meshes(k.locked, this.ctx, this.fx, this.mats, [], ORDER.parts)) locked.add(m);
    locked.visible = false;
    this.body.add(ribbon, locked);
    const frame = this.framesOf(k.frames, null, ORDER.parts);
    const reroll = new THREE.Group();
    for (const m of meshes(k.reroll, this.ctx, this.fx, this.mats, [], ORDER.parts)) reroll.add(m);
    for (const m of meshes(k.token, this.ctx, this.fx, this.mats, [], ORDER.over)) reroll.add(m);
    // The number on the token at its `CostText` (recording 0:02: 31 px of 1080, the client's outlined font): the free
    // reroll's 0 in the buffed green, a price after a reroll in white (3.75: "1"; the file's `H` lines, P1b).
    const tint = new THREE.Color().copy(TONES.buffed);
    const price = new Words(k.costText ? k.costText.clone().multiply(new THREE.Matrix4().makeScale(COST_SIZE, COST_SIZE, COST_SIZE)) : null,
      this.fx, null, tint);
    price.mesh.renderOrder = ORDER.overText;
    reroll.add(price.mesh);
    const tokenBox = box(k.token, () => true);
    const armor = new THREE.Group();
    for (const m of meshes(k.armor, this.ctx, this.fx, this.mats, [], ORDER.parts)) armor.add(m);
    this.body.add(reroll, armor);
    // The number in the middle of the closed shield (recording 0:02: "12" centered on it, 50 px of 1080 high).
    const shield = box(k.armor, () => true);
    const middle = shield.isEmpty() ? k.armorText : new THREE.Matrix4().makeTranslation(shield.getCenter(new THREE.Vector3()));
    // The pack's digits: made only for a pack without the number's picture (its material then is never drawn idle).
    let number: ArmorDigits | null = null;
    // The glow follows the portrait's arch (recording 0:05.5-0:07: a green line around the frame).
    const arch = box(k.parts, (name) => name.endsWith('/RootObject/Mesh'));
    const size = arch.isEmpty() ? new THREE.Vector3(1.2, 0, 1.4) : arch.getSize(new THREE.Vector3());
    const center = arch.isEmpty() ? new THREE.Vector3().setFromMatrixPosition(k.portrait) : arch.getCenter(new THREE.Vector3());
    const glowTint = new THREE.Color();
    const glowFade = { value: 0 };
    const glow = glowMesh(this.ctx, size.x * 1.42, size.z * 1.36, 1, glowFade, this.owned, glowTint);
    glow.position.set(center.x, center.y - 0.02, center.z);
    this.body.add(glow);
    const name = new Words(k.nameText, this.fx);
    const word = new Words(k.rerollText, this.fx, tokenBox.isEmpty() ? null : tokenBox.max.x + WORD_GAP);
    const armorWords = new Words(onShield(k.armorText, shield), this.fx);
    this.body.add(name.mesh, word.mesh, armorWords.mesh);
    let named = '';
    let nameKey = '';
    return {
      set: (o) => {
        const art = this.ctx.art(o.cardId);
        for (const m of portraits) setMainTexture(m, art);
        frame(o.cardId);
        // Armor: the shield with its number; none at 0 (or not known), as the game draws no empty shield.
        armor.visible = o.armor > 0;
        // The number as the client's font draws it (P2f), nothing while its picture loads; the pack's digits only for a
        // pack without the picture (review m13).
        armorWords.set(this.ctx, TEXT.armor(o.armor), o.armor > 0);
        const digits = armorWords.has ? 0 : o.armor;
        if (digits > 0 && !number) {
          number = new ArmorDigits(this.ctx, this.fx, middle, 0.62, numLook(this.ctx.kit.section, 'hero.armor', '/ArmorText'));
          this.body.add(number.mesh);
        }
        number?.set(digits);
        this.fx.flash.value = 0; // the reroll belongs to the outline, not the frame and price
        glowTint.copy(o.used ? GLOW : REROLL_GLOW);
        glowFade.value = o.alpha * (o.used ? 1 : o.flash);
        glow.visible = glowFade.value > 0.001;
        if (o.cardId !== named) {
          named = o.cardId;
          nameKey = this.nameKey(o.cardId);
        }
        name.set(this.ctx, nameKey, nameKey !== '');
        ribbon.visible = o.rank !== 1;
        locked.visible = o.rank === 1;
        // Reroll with its token while the slot has rerolls left, until the pick; then the plate is empty (3.600, 6.4).
        const button = o.tier === 0 && o.health > 0;
        reroll.visible = button;
        tint.copy(o.attack > 0 ? TONES.plain : TONES.buffed);
        price.set(this.ctx, TEXT.armor(o.attack), button);
        word.set(this.ctx, TEXT.reroll, button);
      },
      dispose: () => { number?.dispose(); price.dispose(); name.dispose(); word.dispose(); armorWords.dispose(); },
    };
  }

  /**
   * The hero card a leaderboard tile pops out under the cursor (recording 9:54): the game writes the player's name on it,
   * which the file has not, so the hero's name goes on the hero choice's ribbon. The pack's digits only without pictures.
   */
  private preview(k: NonNullable<ScreenKit['hero']>): Role {
    const portraits: SceneMaterial[] = [];
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, portraits, ORDER.parts));
    const frame = this.framesOf(k.frames, null, ORDER.parts);
    // The health gem lies over the frame's corner (recording 9:54), under its number.
    this.addAll(meshes(k.health, this.ctx, this.fx, this.mats, [], ORDER.gem));
    const armor = new THREE.Group();
    for (const m of meshes(k.armor, this.ctx, this.fx, this.mats, [], ORDER.parts)) armor.add(m);
    this.body.add(armor);
    const shield = box(k.armor, () => true);
    const middle = shield.isEmpty() ? k.armorText : new THREE.Matrix4().makeTranslation(shield.getCenter(new THREE.Vector3()));
    const name = new Words(k.nameText, this.fx);
    const armorWords = new Words(onShield(k.armorText, shield), this.fx);
    const healthWords = new Words(k.healthText, this.fx);
    this.body.add(name.mesh, armorWords.mesh, healthWords.mesh);
    let armorDigits: ArmorDigits | null = null;
    let healthDigits: ArmorDigits | null = null;
    let named = '';
    let nameKey = '';
    // The pictures' keys, made when their number changes (a frame makes no string).
    let armorOf = NaN;
    let armorKey = '';
    let healthOf = NaN;
    let healthKey = '';
    return {
      set: (o) => {
        const art = this.ctx.art(o.cardId);
        for (const m of portraits) setMainTexture(m, art);
        frame(o.cardId);
        armor.visible = o.armor > 0;
        if (o.armor !== armorOf) [armorOf, armorKey] = [o.armor, TEXT.armor(o.armor)];
        armorWords.set(this.ctx, armorKey, o.armor > 0);
        const armorShown = armorWords.has ? 0 : o.armor;
        if (armorShown > 0 && !armorDigits) {
          armorDigits = new ArmorDigits(this.ctx, this.fx, middle, 0.62, numLook(this.ctx.kit.section, 'hero.armor', '/ArmorText'));
          this.body.add(armorDigits.mesh);
        }
        armorDigits?.set(armorShown);
        const health = Math.max(o.health, 0);
        if (health !== healthOf) [healthOf, healthKey] = [health, TEXT.health(health)];
        healthWords.set(this.ctx, healthKey, true);
        const healthShown = healthWords.has ? 0 : health;
        if (healthShown > 0 && !healthDigits) {
          healthDigits = new ArmorDigits(this.ctx, this.fx, k.healthText, 0.5, STAT_LOOK);
          this.body.add(healthDigits.mesh);
        }
        healthDigits?.set(healthShown);
        if (o.cardId !== named) {
          named = o.cardId;
          nameKey = this.nameKey(o.cardId);
        }
        name.set(this.ctx, nameKey, nameKey !== '');
      },
      dispose: () => { armorDigits?.dispose(); healthDigits?.dispose(); name.dispose(); armorWords.dispose(); healthWords.dispose(); },
    };
  }

  /** The name on a hero's ribbon (`heroNameKey`; a pack without the skin's `parent` is wrong for 23 skins, P2f m1). */
  private nameKey(cardId: string): string {
    return heroNameKey(cardId, this.ctx.heroOf, (key) => this.ctx.text?.(key) != null);
  }

  /** The hero choice's banner: its title and, under it, the lobby's minion types (the object's `words`). */
  private banner(k: NonNullable<ScreenKit['banner']>): Role {
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, [], ORDER.parts));
    const title = new Words(k.title, this.fx);
    const caption = new Words(k.caption, this.fx);
    this.body.add(title.mesh, caption.mesh);
    return {
      set: (o) => {
        title.set(this.ctx, TEXT.chooseHero, true);
        if (o.words) caption.set(this.ctx, o.words, true);
      },
      dispose: () => { title.dispose(); caption.dispose(); },
    };
  }

  /**
   * The Deity's medallion: the prefab's disc and shadow; dark, the object turns it over (`roll`, `HeroPower_Used`); its
   * progress pops up over it (`ProgressDigits`).
   */
  private deity(k: SignKit): Role {
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, [], ORDER.parts));
    const digits = new ProgressDigits(this.ctx, k.text);
    this.body.add(digits.mesh);
    return { set: (o) => { digits.set(o); }, dispose: () => { digits.dispose(); } };
  }

  /** A prefab drawn whole with its word (`word` of the object; null shows none). */
  private sign(k: SignKit, word: (o: Obj) => string | null): Role {
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, [], ORDER.parts));
    const words = new Words(k.text, this.fx);
    this.body.add(words.mesh);
    return {
      set: (o) => {
        const key = word(o);
        words.set(this.ctx, key ?? '', key !== null);
      },
      dispose: () => { words.dispose(); },
    };
  }

  /**
   * The Recruit sign with its name on the curved strip: the client renders the name into a texture of its box that the
   * strip's UVs span, the picture centred in it (docs/assets.md "Text pictures", `renderOn`).
   */
  private turnSign(k: NonNullable<ScreenKit['turnSign']>): Role {
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, [], ORDER.parts));
    const strip = k.strip;
    if (!strip) return { set: () => undefined, dispose: () => undefined };
    const fit = new THREE.Vector2(1, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, fit: { value: fit }, uFade: this.fx.fade },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec2 fit; uniform float uFade; varying vec2 vUv;
        void main(){ vec2 p = (vUv - 0.5) * fit + 0.5; if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
          vec4 t = texture2D(map, p); gl_FragColor = vec4(t.rgb, t.a * uFade); }`,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(strip.geometry, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(strip.matrix);
    mesh.renderOrder = ORDER.text;
    // Drawn from the role's first frame, clear until its picture has loaded: the shader warm-up links its program then,
    // not the first tavern turn (review m12).
    const map = mat.uniforms.map as { value: THREE.Texture | null };
    // A clear picture: what a word's quad shows until its own has loaded.
    const clear = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    clear.needsUpdate = true;
    this.owned.push(clear);
    map.value = clear;
    this.body.add(mesh);
    this.owned.push(mat);
    const pic = this.ctx.text?.(TEXT.recruit) ?? null;
    if (pic) {
      const [bw, bh] = pic.box ?? pic.size;
      fit.set(bw / pic.size[0], bh / pic.size[1]);
    }
    return {
      set: () => {
        const img = pic?.texture.image as { width?: number } | null | undefined;
        if (pic && map.value !== pic.texture && (img?.width ?? 0) > 0) map.value = pic.texture;
      },
      dispose: () => undefined,
    };
  }

  /** Confirm: grey until a hero is picked (recording 0:02), then blue (0:05.5). */
  private confirm(k: NonNullable<ScreenKit['confirm']>): Role {
    const on = new THREE.Group();
    const off = new THREE.Group();
    for (const m of meshes(k.active, this.ctx, this.fx, this.mats, [], ORDER.parts)) on.add(m);
    for (const m of meshes(k.disabled, this.ctx, this.fx, this.mats, [], ORDER.parts)) off.add(m);
    this.body.add(on, off);
    const word = new Words(k.text, this.fx);
    this.body.add(word.mesh);
    return {
      set: (o) => {
        on.visible = o.used;
        off.visible = !o.used;
        word.set(this.ctx, TEXT.confirm, true);
      },
      dispose: () => { word.dispose(); },
    };
  }

  /**
   * A piece of the end screen's frame (BaconTwoScoop); the frame piece carries our hero, in Duos the partner's too
   * (`partner`, else its glyph), and the place's words.
   */
  private place(k: PlaceKit, kit: ScreenKit, piece: string, hero: string, partner: string): Role {
    // The object stands at the TwoScoop root: the parts are moved so that it is their pivot.
    const pivot = new THREE.Matrix4().makeTranslation(-PLACE_ROOT[0], -PLACE_ROOT[1], -PLACE_ROOT[2]);
    const moved = (parts: readonly Part[], base: THREE.Matrix4): Part[] => parts.map((p) => ({ ...p, matrix: base.clone().multiply(p.matrix) }));
    this.addAll(meshes(moved(k.groups[piece] ?? [], pivot), this.ctx, this.fx, this.mats, [], ORDER.parts));
    if (piece !== 'frame') return { set: () => undefined, dispose: () => undefined };
    const portraits: SceneMaterial[] = [];
    this.addAll(meshes(moved(kit.placeHero, pivot.clone().multiply(k.hero)), this.ctx, this.fx, this.mats, portraits, ORDER.parts + 1_000_000));
    this.framesOf(kit.placeHeroFrames, pivot.clone().multiply(k.hero), ORDER.parts + 1_000_000)(hero);
    for (const m of portraits) setMainTexture(m, this.ctx.art(hero));
    const icon = k.teammate && !partner ? teammatePortrait() : null;
    if (k.teammate && (partner || icon)) {
      const base = pivot.clone().multiply(k.teammate);
      const teammate: SceneMaterial[] = [];
      this.addAll(meshes(moved(kit.placeHero, base), this.ctx, this.fx, this.mats, teammate, ORDER.parts + 1_000_000));
      this.framesOf(kit.placeHeroFrames, base, ORDER.parts + 1_000_000)(partner);
      for (const m of teammate) setMainTexture(m, icon ?? this.ctx.art(partner));
    }
    const label = new Words(k.label ? pivot.clone().multiply(k.label) : null, this.fx);
    this.body.add(label.mesh);
    return {
      set: (o) => { label.set(this.ctx, TEXT.place(o.tier), o.tier > 0); },
      dispose: () => { icon?.dispose(); label.dispose(); },
    };
  }

  /** The corners with the face `used` gives (combat or tavern), at the point `1 - pop` of the clip turning them to it. */
  private cornerRigs(kit: ScreenKit): Role {
    const local = new THREE.Matrix4();
    const world = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const rigs = kit.corners.map((rig) => {
      // Under a corner the clip lifts (to y 2.57) the frame's cut-out would show the room behind the table: the tavern
      // face lies in its place meanwhile, a little lower so that the corner landing covers it (QA Q8, the coordinator's
      // decision; the recording's boards are skins whose corners do not lift).
      const shop = rig.ends.shop;
      const rest = new THREE.Matrix4().makeTranslation(0, -PLUG_DROP, 0).multiply(rig.parent)
        .multiply(local.compose(p.fromArray(shop.p), q.fromArray(shop.r), s.fromArray(rig.rest.s)));
      const plug = new THREE.Group();
      for (const n of rig.nodes) {
        if (n.branch !== null && shop.active[n.branch] !== true) continue;
        const mesh = meshes([n.part], this.ctx, this.fx, this.mats, [], 0)[0] as THREE.Mesh;
        mesh.matrix.copy(rest).multiply(n.rel);
        plug.add(mesh);
      }
      plug.visible = false;
      this.body.add(plug);
      return {
        rig,
        plug,
        pose: newCornerPose(),
        list: rig.nodes.map((n) => {
          const mesh = meshes([n.part], this.ctx, this.fx, this.mats, [], 0)[0] as THREE.Mesh;
          this.body.add(mesh);
          return { mesh, rel: n.rel, branch: n.branch };
        }),
      };
    });
    return {
      set: (o) => {
        const face: Face = o.used ? 'combat' : 'shop';
        const t = ((1 - o.pop) * SCREEN_MS.cornerFlip[face]) / 1000;
        for (const { rig, plug, pose, list } of rigs) {
          cornerPoseInto(rig, kit, face, o.pop > 0 ? t : Infinity, pose);
          const end = rig.ends[face].p;
          plug.visible = Math.hypot((pose.p[0] ?? 0) - (end[0] ?? 0), (pose.p[1] ?? 0) - (end[1] ?? 0), (pose.p[2] ?? 0) - (end[2] ?? 0)) > PLUG_LIFT;
          local.compose(p.fromArray(pose.p), q.fromArray(pose.r), s.fromArray(rig.rest.s));
          world.copy(rig.parent).multiply(local);
          for (const n of list) {
            n.mesh.matrix.copy(world).multiply(n.rel);
            n.mesh.visible = n.branch === null || pose.active[n.branch] === true;
          }
        }
      },
      dispose: () => undefined,
    };
  }

  override dispose(): void {
    this.role?.dispose();
    super.dispose();
  }
}

/** The tavern face under a lifted corner: shown while the corner is off its place by more than this, this much lower. */
const PLUG_LIFT = 0.01;
const PLUG_DROP = 0.02;

/** A pose with its own arrays, written over each frame by `cornerPoseInto`. */
export function newCornerPose(): CornerPose {
  return { p: [0, 0, 0], r: [0, 0, 0, 1], active: {} };
}

const ANGLES = [0, 0, 0];
const FLAG = [0];

function setAll(out: number[], from: readonly number[]): void {
  for (let i = 0; i < out.length; i++) out[i] = from[i] ?? 0;
}

/**
 * A corner turned to `face`, `t` s into the clip doing it, written into `out`: the clip's curves when they have arrived,
 * else (and from its end on) the pose its state ends in, so the corner never stands without a face.
 */
export function cornerPoseInto(rig: CornerRig, kit: Pick<ScreenKit, 'clips'>, face: Face, t: number, out: CornerPose): CornerPose {
  const id = rig.clips[face];
  const clip = id ? kit.clips.get(id) : undefined;
  const end = rig.ends[face];
  for (const k of Object.keys(end.active)) out.active[k] = end.active[k] === true;
  if (!clip || t >= clip.length) {
    setAll(out.p, end.p);
    setAll(out.r, end.r);
    return out;
  }
  setAll(out.p, rig.rest.p);
  setAll(out.r, rig.rest.r);
  for (const c of clip.curves) {
    if (c.path === '' && c.prop === 'position') sample(c.keys, t, out.p);
    else if (c.path === '' && c.prop === 'euler') eulerQuat(sample(c.keys, t, ANGLES), out.r);
    else if (c.path === '' && c.prop === 'rotation') sample(c.keys, t, out.r);
    else if (c.attr === 'm_IsActive') out.active[c.path] = (sample(c.keys, t, FLAG)[0] ?? 1) > 0.5;
  }
  return out;
}

const CARD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const CARD_FRAG = 'uniform sampler2D map; uniform float uFade; varying vec2 vUv; void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(t.rgb, t.a * uFade); }';

/**
 * An offered card of a Discover, a trinket or a quest: the card's render in its own proportions, with the green glow of a
 * card to pick round the outline of what the render shows (`haloTexture`).
 */
export class ChoiceActor extends Actor {
  private readonly mat: THREE.ShaderMaterial;
  private readonly card: THREE.Mesh;
  private readonly glow: THREE.Mesh;
  private readonly light: THREE.ShaderMaterial;
  /** The picture the glow was made of, and the glow's own. */
  private lit: THREE.Texture | null = null;
  private halo: THREE.Texture | null = null;

  constructor(ctx: ActorContext) {
    super('choice', ctx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, uFade: this.fx.fade },
      vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide,
    });
    const geo = flat(CARD.w, CARD.w);
    this.card = new THREE.Mesh(geo, this.mat);
    this.card.renderOrder = 4_200_000;
    this.light = picture(GLOW, this.fx.fade, true);
    this.glow = new THREE.Mesh(geo, this.light);
    this.glow.position.y = 0.01;
    this.glow.renderOrder = 4_190_000;
    this.body.add(this.card, this.glow);
    this.owned.push(this.mat, this.light, geo);
  }

  protected update(o: Obj): void {
    const tex = this.ctx.render(o.golden ? this.ctx.goldenOf(o.cardId) : o.cardId);
    const u = this.mat.uniforms.map;
    if (u) u.value = tex;
    const size = tex.image as { width: number; height: number } | undefined;
    this.card.scale.z = size?.width && size.height ? size.height / size.width : CARD.h / CARD.w;
    if (o.used && this.lit !== tex) this.relight(tex);
    this.glow.visible = o.used && this.halo !== null;
  }

  private relight(tex: THREE.Texture): void {
    this.lit = tex;
    this.halo?.dispose();
    const halo = haloTexture(tex);
    this.halo = halo?.texture ?? null;
    const u = this.light.uniforms.map;
    if (u) u.value = this.halo;
    if (halo) this.glow.scale.set(halo.w, 1, halo.h * this.card.scale.z);
  }

  override dispose(): void {
    this.halo?.dispose();
    super.dispose();
  }
}
