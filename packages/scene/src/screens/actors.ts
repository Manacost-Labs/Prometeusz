// Actors of the screens: the hero choice (offered heroes, banner, Confirm, the dark behind them), the end screen (its
// frame by place with our hero, the grey table behind), the offered cards of a Discover and the corners of the combat
// table turning over. Each draws one `Obj`; what it is comes from the object's key (`roleOf`).
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { Actor, type ActorContext } from '../render/actors.ts';
import type { Part } from '../render/kit.ts';
import { setMainTexture, type ActorFx, type SceneMaterial } from '../render/materials.ts';
import { TONES } from '../render/numbers.ts';
import { eulerQuat, sample } from './clips.ts';
import type { CornerPose, CornerRig, PlaceKit, ScreenKit } from './kit.ts';
import { screenMaterial } from './materials.ts';
import { CARD, PLACE_ROOT } from './layout.ts';
import { groupOf, placementOf, roleOf } from './objects.ts';
import { TEXT } from './text.ts';

/** Draw order: the table (up to ~4.2 M), the darkening behind a screen, the screen's glow, its parts, its words. */
const ORDER = { dim: 9_000_000, glow: 9_500_000, parts: 10_000_000, text: 20_000_000 } as const;

/** Meshes of parts with the screens' materials, drawn after the table (`base`) in their materials' order. */
function meshes(parts: readonly Part[], ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], portraits: SceneMaterial[], base: number): THREE.Mesh[] {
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
function picture(color: THREE.Color, fade: { value: number }, additive: boolean): THREE.ShaderMaterial {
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
 * The node's text plane laid on the table when it stands up: the button words (`ButtonText`, `Button_text`) have no
 * turn of their own in the data (the names and the banner's headline are turned 90° about X), and the recording shows
 * them read from above (0:02).
 */
function flatten(at: THREE.Matrix4): THREE.Matrix4 {
  UP.set(0, 0, 1).transformDirection(at);
  return Math.abs(UP.y) < 0.5 ? at.clone().multiply(LAY) : at;
}

/**
 * A picture of a string (P2f) at its `UberText` node: a quad of the picture's `size` in the node's local XY plane,
 * centred on the node (docs/assets.md "Text pictures"); nothing while the pack has no picture of it.
 */
class Words {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly at: THREE.Matrix4 | null;
  private key = '';

  constructor(at: THREE.Matrix4 | null, fx: ActorFx) {
    this.at = at ? flatten(at) : null;
    this.mat = picture(new THREE.Color(1, 1, 1), fx.fade, false);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = ORDER.text;
  }

  /** Shows the picture of `key` once it has loaded. */
  set(ctx: ActorContext, key: string, on: boolean): void {
    const pic = on && this.at ? ctx.text?.(key) ?? null : null;
    const img = pic?.texture.image as { width?: number } | null | undefined;
    this.mesh.visible = pic !== null && (img?.width ?? 0) > 0;
    if (!pic || !this.at || key === this.key) return;
    this.key = key;
    const u = this.mat.uniforms.map;
    if (u) u.value = pic.texture;
    this.mesh.matrix.copy(this.at).multiply(new THREE.Matrix4().makeScale(pic.size[0], pic.size[1], 1));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** A soft ring of light drawn once on a canvas: the selection glow (the client's is a silhouette effect; допущение). */
function glowTexture(round: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    g.filter = 'blur(5px)';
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
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** `GenFX_HighlightGreen` `_Color` and `_HiColor`: the green of a hero or card that can be picked. */
const GLOW = new THREE.Color(0.1, 1.0, 0.05);

function glowMesh(w: number, h: number, round: number, fx: ActorFx, owned: { dispose(): void }[]): THREE.Mesh {
  const tex = glowTexture(round);
  const mat = picture(GLOW, fx.fade, true);
  const u = mat.uniforms.map;
  if (u) u.value = tex;
  const geo = flat(w, h);
  owned.push(mat, geo);
  if (tex) owned.push(tex);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = ORDER.glow;
  mesh.visible = tex !== null;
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

/** The armor's number in the pack's digits, on the shield: while the pack has no picture of it (P2f `armor.<n>`, 0-99). */
class ArmorDigits {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly color = { value: new THREE.Color(1, 1, 1) };
  private text = '';
  private readonly ctx: ActorContext;
  private readonly em: number;

  constructor(ctx: ActorContext, fx: ActorFx, at: THREE.Matrix4 | null, em: number) {
    this.ctx = ctx;
    this.em = em;
    this.mesh = new THREE.Mesh(this.geo, ctx.digits.material(this.color, fx.fade, true));
    this.mesh.matrixAutoUpdate = false;
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    if (at) {
      const p = new THREE.Vector3().setFromMatrixPosition(at);
      m.setPosition(p.x, p.y + 0.1, p.z);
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

/** One role of a screen actor: built once, then set from the object every frame. */
interface Role {
  set(o: Obj): void;
  dispose(): void;
}

/** Screens and the corners of the combat table (`ObjKind` `screen`). */
export class ScreenActor extends Actor {
  private role: Role | null | undefined;
  private corners: boolean | null = null;

  constructor(ctx: ActorContext) {
    super('screen', ctx);
  }

  override apply(o: Obj, time: number): void {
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
    super.apply(o, time);
  }

  protected update(o: Obj): void {
    if (this.role === undefined) this.role = this.make(o);
    this.role?.set(o);
  }

  /** The role's parts; nothing for a role the pack has no parts of (a pack without the `scene` section). */
  private make(o: Obj): Role | null {
    const role = roleOf(o.key);
    if (role === 'dim' || role === 'grey') return this.backdrop(role === 'grey');
    const kit = this.ctx.kit.screens;
    if (!kit) return null;
    switch (role) {
      case 'hero':
        return kit.hero ? this.hero(kit.hero) : null;
      case 'banner':
        return kit.banner ? this.banner(kit.banner) : null;
      case 'confirm':
        return kit.confirm ? this.confirm(kit.confirm) : null;
      case 'place': {
        const p = kit.place[placementOf(o.tier)];
        return p ? this.place(p, kit, groupOf(o.key)) : null;
      }
      case 'corners':
        return this.cornerRigs(kit);
      case null:
        return null;
    }
  }

  private addAll(list: readonly THREE.Object3D[]): void {
    for (const ob of list) this.body.add(ob);
  }

  /** The table darkened behind the hero choice (recording 0:02), greyed behind the end screen (14:43.8). */
  private backdrop(grey: boolean): Role {
    const mat = new THREE.MeshBasicMaterial({
      // Depth-tested at its height: the table under it darkens, the screen's own parts above it (opaque ones are drawn
      // before any transparent object) stay as they are.
      color: grey ? 0x5a5a5a : 0x000000, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    const geo = new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = ORDER.dim;
    this.body.add(mesh);
    const strength = grey ? 0.75 : 0.74;
    return { set: (o) => { mat.opacity = strength * o.alpha; }, dispose: () => { mat.dispose(); geo.dispose(); } };
  }

  /** An offered hero: card, ribbon, frame, Reroll with its token (no price: not in the file), armor, the pick's glow. */
  private hero(k: NonNullable<ScreenKit['hero']>): Role {
    const portraits: SceneMaterial[] = [];
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, portraits, ORDER.parts));
    const armor = new THREE.Group();
    for (const m of meshes(k.armor, this.ctx, this.fx, this.mats, [], ORDER.parts)) armor.add(m);
    this.body.add(armor);
    // The number in the middle of the closed shield (recording 0:02: "12" centered on it, 50 px of 1080 high).
    const shield = box(k.armor, () => true);
    const middle = shield.isEmpty() ? k.armorText : new THREE.Matrix4().makeTranslation(shield.getCenter(new THREE.Vector3()));
    const number = new ArmorDigits(this.ctx, this.fx, middle, 0.62);
    this.body.add(number.mesh);
    // The glow follows the portrait's arch (recording 0:05.5-0:07: a green line around the frame).
    const arch = box(k.parts, (name) => name.endsWith('/RootObject/Mesh'));
    const size = arch.isEmpty() ? new THREE.Vector3(1.2, 0, 1.4) : arch.getSize(new THREE.Vector3());
    const center = arch.isEmpty() ? new THREE.Vector3().setFromMatrixPosition(k.portrait) : arch.getCenter(new THREE.Vector3());
    const glow = glowMesh(size.x * 1.42, size.z * 1.36, 1, this.fx, this.owned);
    glow.position.set(center.x, center.y - 0.02, center.z);
    this.body.add(glow);
    const name = new Words(k.nameText, this.fx);
    const reroll = new Words(k.rerollText, this.fx);
    const armorWords = new Words(k.armorText, this.fx);
    this.body.add(name.mesh, reroll.mesh, armorWords.mesh);
    return {
      set: (o) => {
        const art = this.ctx.art(o.cardId);
        for (const m of portraits) setMainTexture(m, art);
        // Armor: the shield with its number when the file has it (the picked hero), the shield alone when it does not.
        armor.visible = o.armor !== 0;
        // The number as the client's font draws it (P2f), else the pack's digits.
        armorWords.set(this.ctx, TEXT.armor(o.armor), o.armor > 0);
        number.set(armorWords.mesh.visible ? 0 : o.armor);
        glow.visible = o.used;
        name.set(this.ctx, TEXT.name(o.cardId), o.cardId !== '');
        reroll.set(this.ctx, TEXT.reroll, true);
      },
      dispose: () => { number.dispose(); name.dispose(); reroll.dispose(); armorWords.dispose(); },
    };
  }

  private banner(k: NonNullable<ScreenKit['banner']>): Role {
    this.addAll(meshes(k.parts, this.ctx, this.fx, this.mats, [], ORDER.parts));
    const title = new Words(k.title, this.fx);
    this.body.add(title.mesh);
    return { set: () => { title.set(this.ctx, TEXT.chooseHero, true); }, dispose: () => { title.dispose(); } };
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

  /** A piece of the end screen's frame (BaconTwoScoop); the frame piece carries our hero and the place's words. */
  private place(k: PlaceKit, kit: ScreenKit, group: string): Role {
    // The object stands at the TwoScoop root: the parts are moved so that it is their pivot.
    const pivot = new THREE.Matrix4().makeTranslation(-PLACE_ROOT[0], -PLACE_ROOT[1], -PLACE_ROOT[2]);
    const moved = (parts: readonly Part[], base: THREE.Matrix4): Part[] => parts.map((p) => ({ ...p, matrix: base.clone().multiply(p.matrix) }));
    this.addAll(meshes(moved(k.groups[group] ?? [], pivot), this.ctx, this.fx, this.mats, [], ORDER.parts));
    if (group !== 'frame') return { set: () => undefined, dispose: () => undefined };
    const portraits: SceneMaterial[] = [];
    this.addAll(meshes(moved(kit.placeHero, pivot.clone().multiply(k.hero)), this.ctx, this.fx, this.mats, portraits, ORDER.parts + 1_000_000));
    const label = new Words(k.label ? pivot.clone().multiply(k.label) : null, this.fx);
    this.body.add(label.mesh);
    return {
      set: (o) => {
        const art = this.ctx.art(o.cardId);
        for (const m of portraits) setMainTexture(m, art);
        label.set(this.ctx, TEXT.place(o.tier), o.tier > 0);
      },
      dispose: () => { label.dispose(); },
    };
  }

  /** The combat table's corners at the point `1 - pop` (0..1) of their `*_FlipToCombat` clips. */
  private cornerRigs(kit: ScreenKit): Role {
    const rigs = kit.corners.map((rig) => {
      const list = rig.nodes.map((n) => {
        const mesh = meshes([n.part], this.ctx, this.fx, this.mats, [], 0)[0] as THREE.Mesh;
        this.body.add(mesh);
        return { mesh, rel: n.rel, branch: n.branch };
      });
      return { rig, list };
    });
    const local = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    return {
      set: (o) => {
        for (const { rig, list } of rigs) {
          const pose = cornerPose(rig, kit, 1 - o.pop);
          p.fromArray(pose.p);
          q.fromArray(pose.r);
          s.fromArray(rig.rest.s);
          local.compose(p, q, s);
          const world = rig.parent.clone().multiply(local);
          for (const n of list) {
            n.mesh.matrix.copy(world).multiply(n.rel);
            n.mesh.visible = n.branch === null || pose.active[n.branch] !== false;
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

/**
 * A corner's root and branches at `progress` (0..1) of its clip: the clip's curves when they have arrived, else the
 * pose its state ends in (the still combat table).
 */
export function cornerPose(rig: CornerRig, kit: Pick<ScreenKit, 'clips'>, progress: number): CornerPose {
  const clip = kit.clips.get(rig.clip);
  if (!clip || progress >= 1) return rig.end;
  const t = Math.max(progress, 0) * clip.length;
  let p = rig.rest.p;
  let r = rig.rest.r;
  const active: Record<string, boolean> = { ...rig.end.active };
  for (const c of clip.curves) {
    if (c.path === '' && c.prop === 'position') p = sample(c.keys, t);
    else if (c.path === '' && c.prop === 'euler') r = eulerQuat(sample(c.keys, t));
    else if (c.path === '' && c.prop === 'rotation') r = sample(c.keys, t);
    else if (c.attr === 'm_IsActive') active[c.path] = (sample(c.keys, t)[0] ?? 1) > 0.5;
  }
  return { p, r, active };
}

/** An offered card of a Discover, a trinket or a quest: the card's render with the green glow of a card to pick. */
export class ChoiceActor extends Actor {
  private readonly mat: THREE.ShaderMaterial;
  private readonly glow: THREE.Mesh;

  constructor(ctx: ActorContext) {
    super('choice', ctx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, uFade: this.fx.fade },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float uFade; varying vec2 vUv; void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(t.rgb, t.a * uFade); }',
      transparent: true, depthWrite: true, side: THREE.DoubleSide,
    });
    const geo = flat(CARD.w, CARD.h);
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.renderOrder = 4_200_000;
    this.body.add(mesh);
    this.owned.push(this.mat, geo);
    // Around the card of the render (its share of the picture: x 20-469 of 512, y 65-693 of 776).
    this.glow = glowMesh(CARD.w * 0.877 * 1.18, CARD.h * 0.81 * 1.12, 0.15, this.fx, this.owned);
    this.glow.position.set(CARD.w * (244.5 / 512 - 0.5), 0.01, -CARD.h * (379 / 776 - 0.5));
    this.glow.renderOrder = 4_190_000;
    this.body.add(this.glow);
  }

  protected update(o: Obj): void {
    const u = this.mat.uniforms.map;
    if (u) u.value = this.ctx.render(o.golden ? this.ctx.goldenOf(o.cardId) : o.cardId);
    this.glow.visible = o.used;
  }
}
