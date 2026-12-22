// The meshes an effect shows besides its particles (fx/nodes.ts poses them): drawn with the scene's materials of the
// client's shaders at the event's place; a card's portrait slot (`Hero_portrait_template` of a knocked-out hero's
// debris) takes the card's art.
import * as THREE from 'three';
import { makeMaterial, setMainTexture, type MatDef, type SceneMaterial, type TexRef } from '../render/materials.ts';
import { COMMON_CURVES, COMMON_FRAG, COMMON_FX, COMMON_TIME, COMMON_VERT, commonUniforms } from '../render/commonfx.ts';
import { CLIP_FLOATS, type NodeRig } from './nodes.ts';
import { Offscreen, surfaceShare } from './offscreen.ts';
import type { Place } from './world.ts';
import type { Motion } from './emit.ts';

/** A pool material as `scene.json` has it (the fields a mesh of an effect is drawn with). */
export interface PoolMatDef {
  readonly id: string;
  readonly name?: string;
  readonly shader: string;
  readonly queue?: number;
  readonly tex: Readonly<Record<string, { readonly tex: string; readonly scale?: readonly number[]; readonly offset?: readonly number[] } | undefined>>;
  readonly floats: Readonly<Record<string, number>>;
  readonly colors: Readonly<Record<string, readonly number[]>>;
  readonly keywords?: readonly string[];
}

/** What a mesh of an effect needs from the scene: geometry and textures of the pool, the card's art. */
export interface MeshAssets {
  geometry(id: string): THREE.BufferGeometry | null;
  material(id: string): PoolMatDef | undefined;
  /** A pool texture by id as a material slot; null when the pool has none. */
  slot(id: string): Omit<TexRef, 'scale' | 'offset'> | null;
  texture(ref: TexRef): THREE.Texture;
}

/** A material whose texture is the card's portrait (the code fills it in). */
const PORTRAIT = /portrait_template/i;
/** Over the table and its cards, under the particles (3 500 000). */
const ORDER = 3_400_000;
/** A finisher's meshes lie among its particles (`NodeRig.order`). */
const ORDER_AMONG = 3_500_000;

/**
 * The share of an effect's point light its lit meshes get (URP's 1 / d^2 at the knocked-out hero's `Point light`, 1.25
 * over the debris; the program's additional lights are not read: допущение). With `LightBurst` (to 1.62 at 0.167 s) the
 * portrait in pieces turns violet, as 880.25-880.35 show it (QA P4l: violet px 8 600-9 970 there).
 */
export const POINT_SHARE = 0.64;

const toWorld = new THREE.Matrix4();
const yaw = new THREE.Matrix4();
const size = new THREE.Matrix4();

/** The meshes of one playing event: built once, posed every frame it plays. */
export class EffectMeshes {
  readonly group = new THREE.Group();
  private readonly meshes: (THREE.Mesh | null)[];
  private readonly portraits: SceneMaterial[] = [];
  private readonly mats: SceneMaterial[] = [];
  private readonly world: Float64Array;
  private readonly drawn: Uint8Array;
  private readonly level: Float32Array;
  private readonly floats: Float32Array;
  /**
   * Each node's materials: a program that takes a clip's float itself (`userData.clip`, P2j) gets the clip's number;
   * any other has its `uFade` set by its clip's `_Intensity` as a share of the first key.
   */
  private readonly nodeMats: SceneMaterial[][];
  /** The uniforms the clips move: the row of the rig's `materialValues`, the component, the material's own value, what the clip's is added to. */
  private readonly moved: { row: number; u: THREE.IUniform; comp: number; own: number; base: number }[] = [];
  /** The clocks of the materials that run by the effect's own time (`FX/CommonFX`, the turning rings). */
  private readonly clocks: { value: number }[] = [];
  private readonly local = new THREE.Matrix4();
  private readonly offset = new Float64Array(3);
  private art: THREE.Texture | null = null;
  private readonly rig: NodeRig;
  /** The effect's render to texture (the frost nova's wipe), null for most. */
  readonly off: Offscreen | null;
  /** Its surface's node (index of `rig.nodes`) and the camera's transform, -1 when none. */
  private readonly surface: number = -1;
  private readonly camAt: number = -1;
  private readonly camMatrix = new THREE.Matrix4();

  constructor(rig: NodeRig, assets: MeshAssets, tokenOnly = false) {
    this.rig = rig;
    this.group.matrixAutoUpdate = false;
    this.world = new Float64Array(rig.transforms.length * 16);
    this.drawn = new Uint8Array(rig.nodes.length);
    this.level = new Float32Array(rig.nodes.length).fill(1);
    this.floats = new Float32Array(rig.nodes.length * CLIP_FLOATS.length);
    this.nodeMats = rig.nodes.map(() => []);
    const rtt = rig.rtt;
    this.off = rtt ? new Offscreen(rtt) : null;
    if (rtt) {
      this.surface = rig.nodes.findIndex((n) => n.path === rtt.surface);
      this.camAt = rig.transforms.findIndex((t) => t.path === rtt.node);
    }
    const offscreen = (path: string): boolean => rtt !== null && path.startsWith(`${rtt.object}/`);
    this.meshes = rig.nodes.map((n, k) => {
      if (tokenOnly && n.path.includes('/NewCardRoot/')) return null;
      const geo = assets.geometry(n.mesh);
      if (!geo) return null;
      const mats = n.mats.map((id, index) => {
        const def = id ? assets.material(id) : undefined;
        const m = def?.shader === COMMON_FX ? commonMesh(def, assets) : def?.shader === TURNING ? turningMesh(def, assets) : makeMaterial(def ? matDef(def, assets) : BLANK, (ref) => assets.texture(ref));
        if (m.uniforms.cTime) this.clocks.push(m.uniforms.cTime as { value: number });
        this.follow(n.t, m);
        const tint = rig.initialTint(n.path, index);
        if (tint && m.uniforms.tint?.value instanceof THREE.Vector4) m.uniforms.tint.value.fromArray(tint);
        this.mats.push(m);
        this.nodeMats[k]?.push(m);
        if (def && PORTRAIT.test(def.name ?? def.id)) this.portraits.push(m);
        return m;
      });
      const mesh = new THREE.Mesh(geo, mats.length === 1 ? mats[0] : mats);
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = rig.order ? ORDER_AMONG + (rig.order[k] ?? 0) : ORDER + k;
      mesh.name = n.path;
      mesh.visible = false;
      if (offscreen(n.path) && this.off) this.off.group.add(mesh);
      else this.group.add(mesh);
      if (k === this.surface && this.off) for (const m of mats) setMainTexture(m, this.off.target.texture);
      return mesh;
    });
  }

  /** Finds the uniforms of `m`, on the node of transform `t`, that the clips move. */
  private follow(t: number, m: SceneMaterial): void {
    this.rig.materialCurves.forEach((c, row) => {
      const axis = c.t === t ? SCROLLS.indexOf(c.prop) : -1;
      const speed: unknown = m.uniforms.scroll?.value;
      const st: unknown = m.uniforms.st0?.value;
      if (axis >= 0 && speed instanceof THREE.Vector2 && st instanceof THREE.Vector4) {
        // A clip that sets the scroll itself moves the picture by hand: its value is the shift, not a speed (допущение:
        // the wind's goes from -0.31 to 2 over a texture that does not repeat, once along the curl).
        speed.setComponent(axis, 0);
        const own = st.getComponent(2 + axis);
        this.moved.push({ row, u: m.uniforms.st0 as THREE.IUniform, comp: 2 + axis, own, base: own });
        return;
      }
      const shader = m.userData.def.shader;
      const names = shader === COMMON_FX ? COMMON_CURVES : FRESNEL.test(shader) ? FRESNEL_CURVES : CURVES;
      const u = c.t === t ? m.uniforms[names[c.prop] ?? ''] : undefined;
      if (!u) return;
      const v: unknown = u.value;
      if (v instanceof THREE.Vector4) this.moved.push({ row, u, comp: c.comp, own: v.getComponent(c.comp), base: 0 });
      else if (typeof v === 'number') this.moved.push({ row, u, comp: -1, own: v, base: 0 });
    });
  }

  /**
   * Poses the meshes at `t` s of the effect at `place`; `portrait` is the art of the card it plays on, `seed` the
   * event's (a spinning coin's random start).
   */
  frame(t: number, place: Place, portrait: THREE.Texture | null, seed = 0, motion?: Motion): void {
    this.rig.pose(t, this.world, this.drawn, this.level, this.floats, seed);
    for (const c of this.clocks) c.value = t;
    for (const m of this.moved) {
      const set = this.rig.materialValues[m.row] ?? Number.NaN;
      const v = Number.isNaN(set) ? m.own : m.base + set;
      if (m.comp < 0) m.u.value = v;
      else (m.u.value as THREE.Vector4).setComponent(m.comp, v);
    }
    const f = (place.fit ?? 1) * place.scale;
    if (!motion?.(t, this.offset)) this.offset.fill(0);
    toWorld.makeTranslation(place.at[0] + (this.offset[0] ?? 0), place.at[1] + (this.offset[1] ?? 0), place.at[2] + (this.offset[2] ?? 0))
      .multiply(yaw.makeRotationY((place.yaw * Math.PI) / 180))
      .multiply(size.makeScale(f, f, f));
    this.group.matrix.copy(toWorld);
    this.group.matrixWorldNeedsUpdate = true;
    if (this.off) {
      this.off.group.matrix.copy(toWorld);
      this.off.group.matrixWorldNeedsUpdate = true;
      if (this.camAt >= 0) this.off.aim(this.camMatrix.fromArray(this.world, this.camAt * 16).premultiply(toWorld));
    }
    const nodes = this.rig.nodes;
    const share = this.rig.rtt ? surfaceShare(this.rig.rtt, t) : 1;
    for (let k = 0; k < nodes.length; k++) {
      const mesh = this.meshes[k];
      if (!mesh) continue;
      mesh.visible = this.drawn[k] === 1 && (k !== this.surface || share > 0);
      if (!mesh.visible) continue;
      this.local.fromArray(this.world, (nodes[k] as { t: number }).t * 16);
      mesh.matrix.copy(this.local);
      mesh.matrixWorldNeedsUpdate = true;
      for (const m of this.nodeMats[k] ?? []) {
        clipFloats(m, this.floats, k, this.level[k] ?? 1);
        // The surface's colour after its clips (`RenderPlaneAlpha`; `SURFACE_AFTER` in an older pack).
        if (k === this.surface) (m.uniforms.uFade as { value: number }).value *= share;
      }
    }
    // The effect's light on its lit meshes (0 without one).
    const L = this.rig.light;
    for (const m of this.mats) {
      const p = m.uniforms.pointL?.value as THREE.Vector3 | undefined;
      p?.set((L[0] ?? 0) * POINT_SHARE, (L[1] ?? 0) * POINT_SHARE, (L[2] ?? 0) * POINT_SHARE);
    }
    if (portrait !== this.art) {
      this.art = portrait;
      for (const m of this.portraits) setMainTexture(m, portrait);
    }
    this.group.visible = true;
    // The target is drawn only while its surface shows (`SceneFx.prerender`).
    if (this.off) this.off.active = this.surface >= 0 && this.meshes[this.surface]?.visible === true;
  }

  /** Every mesh shown (the warm-up compiles their programs). */
  showAll(): void {
    for (const m of this.meshes) if (m) m.visible = true;
    // The warm-up's instance: its offscreen meshes in the main group, so the compile links their programs too.
    if (this.off) for (const m of [...this.off.group.children]) this.group.add(m);
    this.group.visible = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.mats) m.dispose();
    this.off?.dispose();
  }
}

/**
 * A node's clip floats into its material: the clip's own number where the program takes it (`userData.clip`), else the
 * material's; `uFade` 1 for a program that takes `_Intensity` itself (the frost ring's), else the clip's share.
 */
export function clipFloats(m: SceneMaterial, floats: Float32Array, k: number, level: number): void {
  const own = m.userData.clip;
  for (let f = 0; f < CLIP_FLOATS.length; f++) {
    const attr = CLIP_FLOATS[f] as string;
    const name = own?.[attr];
    if (!name) continue;
    const v = floats[k * CLIP_FLOATS.length + f] ?? Number.NaN;
    (m.uniforms[name] as { value: number }).value = Number.isNaN(v) ? (m.userData.def.floats[attr] ?? 0) : v;
  }
  (m.uniforms.uFade as { value: number }).value = own?._Intensity ? 1 : level;
}

/** The additive shaders' scroll, by axis (`uniforms.scroll`). */
const SCROLLS: readonly string[] = ['_UScroll', '_VScroll'];

/** Material properties the clips move on the other shaders -> the uniform (`render/materials.ts`). */
const CURVES: Readonly<Record<string, string>> = { _Color: 'tint', _TintColor: 'tint2', _MainTex_ST: 'st0', _tint: 'tintFx' };
/** The additive fresnel shaders draw their `_Color` as the others their `_TintColor`. */
const FRESNEL = /^Hero\/Additive\/.*Fresnel/;
const FRESNEL_CURVES: Readonly<Record<string, string>> = { ...CURVES, _Color: 'tint2' };

/** Unity's `BlendMode` numbers `FX/CommonFX` takes its factors from. */
const FACTORS: Readonly<Record<number, THREE.BlendingSrcFactor>> = {
  0: THREE.ZeroFactor, 1: THREE.OneFactor, 2: THREE.DstColorFactor, 3: THREE.SrcColorFactor, 4: THREE.OneMinusDstColorFactor,
  5: THREE.SrcAlphaFactor, 6: THREE.OneMinusSrcColorFactor, 7: THREE.DstAlphaFactor, 8: THREE.OneMinusDstAlphaFactor, 10: THREE.OneMinusSrcAlphaFactor,
};

/** A mesh drawn with `FX/CommonFX`. */
function commonMesh(def: PoolMatDef, assets: MeshAssets): SceneMaterial {
  const get = (id: string): THREE.Texture | null => {
    const s = assets.slot(id);
    return s ? assets.texture({ ...s, scale: [1, 1], offset: [0, 0] }) : null;
  };
  const m = new THREE.ShaderMaterial({
    vertexShader: `#define COMMON_TIME ${COMMON_TIME}\nattribute vec4 color4;\n${COMMON_VERT}
      void main() { common_(uv, color4, (modelMatrix * vec4(position, 1.0)).xyz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${COMMON_FRAG}\nuniform float uFade;\nvoid main() { gl_FragColor = common_() * uFade; }`,
    uniforms: { ...commonUniforms(def, get), uFade: { value: 1 } },
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    // The page never shows through the canvas (`render/materials.ts`).
    blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    blendSrc: FACTORS[def.floats._SrcBlendOutline ?? 1] ?? THREE.OneFactor,
    blendDst: (FACTORS[def.floats._DstBlendOutline ?? 10] ?? THREE.OneMinusSrcAlphaFactor) as THREE.BlendingDstFactor,
  }) as SceneMaterial;
  m.userData = { def: { name: def.name ?? def.id, shader: def.shader, queue: def.queue ?? -1, tex: {}, floats: def.floats, colors: def.colors }, family: 'premultiplied', queue: 3000 };
  return m;
}

/** The rings of runes behind a mage's secret banner. */
const TURNING = 'Hero/Unlit/Unlit_TransparentRotation';

/**
 * A mesh drawn with `Unlit_TransparentRotation`: its picture turned about its middle by `_RotSpeed` x the client's shader
 * time (seconds / 20), radians, as the silence's rings are (`render/materials.ts`; допущение from the properties).
 */
function turningMesh(def: PoolMatDef, assets: MeshAssets): SceneMaterial {
  const ref = def.tex._MainTex;
  const slot = ref ? assets.slot(ref.tex) : null;
  const m = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec4 tint; uniform float spin; uniform float inten; uniform float cTime; uniform float uFade;
      void main() { float a = spin * cTime; float c = cos(a); float s = sin(a);
        vec4 o = texture2D(map, mat2(c, s, -s, c) * (vUv - 0.5) + 0.5) * tint; gl_FragColor = vec4(clamp(o.rgb * inten, 0.0, 1.0), clamp(o.a, 0.0, 1.0) * uFade); }`,
    uniforms: {
      map: { value: slot ? assets.texture({ ...slot, scale: [1, 1], offset: [0, 0] }) : null },
      tint: { value: new THREE.Vector4().fromArray(def.colors._Color ?? [1, 1, 1, 1]) },
      spin: { value: (def.floats._RotSpeed ?? 0) * 0.05 }, inten: { value: def.floats._Intensity ?? 1 }, cTime: { value: 0 }, uFade: { value: 1 },
    },
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    // The page never shows through the canvas (`render/materials.ts`).
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }) as SceneMaterial;
  m.userData = { def: { name: def.name ?? def.id, shader: def.shader, queue: def.queue ?? -1, tex: {}, floats: def.floats, colors: def.colors }, family: 'alpha', queue: 3000 };
  return m;
}

/** Shaders of the effects that `render/materials.ts` has under another name: the same picture with its alpha and `_Color`. */
const SAME: Readonly<Record<string, string>> = { 'Hero/Unlit_Transparent': 'Hero/Unlit/Unlit_TransparentColor' };

const BLANK: MatDef = { name: 'blank', shader: 'Hero/Unlit/Unlit_Texture', queue: -1, tex: {}, floats: {}, colors: {} };

function matDef(d: PoolMatDef, assets: MeshAssets): MatDef {
  const tex: Record<string, TexRef | undefined> = {};
  for (const [slot, ref] of Object.entries(d.tex)) {
    const s = ref ? assets.slot(ref.tex) : null;
    if (!ref || !s) continue;
    tex[slot] = { ...s, scale: [ref.scale?.[0] ?? 1, ref.scale?.[1] ?? 1], offset: [ref.offset?.[0] ?? 0, ref.offset?.[1] ?? 0] };
  }
  return { name: d.name ?? d.id, shader: SAME[d.shader] ?? d.shader, queue: d.queue ?? -1, tex, floats: d.floats, colors: d.colors };
}
