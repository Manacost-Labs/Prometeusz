// The meshes an effect shows besides its particles (fx/nodes.ts poses them): drawn with the scene's materials of the
// client's shaders at the event's place; a card's portrait slot (`Hero_portrait_template` of a knocked-out hero's
// debris) takes the card's art.
import * as THREE from 'three';
import { makeMaterial, setMainTexture, type MatDef, type SceneMaterial, type TexRef } from '../render/materials.ts';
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
        const m = makeMaterial(def ? matDef(def, assets) : BLANK, (ref) => assets.texture(ref));
        const tint = rig.initialTint(n.path, index);
        if (tint && m.uniforms.tint?.value instanceof THREE.Vector4) m.uniforms.tint.value.fromArray(tint);
        this.mats.push(m);
        this.nodeMats[k]?.push(m);
        if (def && PORTRAIT.test(def.name ?? def.id)) this.portraits.push(m);
        return m;
      });
      const mesh = new THREE.Mesh(geo, mats.length === 1 ? mats[0] : mats);
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = ORDER + k;
      mesh.name = n.path;
      mesh.visible = false;
      if (offscreen(n.path) && this.off) this.off.group.add(mesh);
      else this.group.add(mesh);
      if (k === this.surface && this.off) for (const m of mats) setMainTexture(m, this.off.target.texture);
      return mesh;
    });
  }

  /**
   * Poses the meshes at `t` s of the effect at `place`; `portrait` is the art of the card it plays on, `seed` the
   * event's (a spinning coin's random start).
   */
  frame(t: number, place: Place, portrait: THREE.Texture | null, seed = 0, motion?: Motion): void {
    this.rig.pose(t, this.world, this.drawn, this.level, this.floats, seed);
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

const BLANK: MatDef = { name: 'blank', shader: 'Hero/Unlit/Unlit_Texture', queue: -1, tex: {}, floats: {}, colors: {} };

function matDef(d: PoolMatDef, assets: MeshAssets): MatDef {
  const tex: Record<string, TexRef | undefined> = {};
  for (const [slot, ref] of Object.entries(d.tex)) {
    const s = ref ? assets.slot(ref.tex) : null;
    if (!ref || !s) continue;
    tex[slot] = { ...s, scale: [ref.scale?.[0] ?? 1, ref.scale?.[1] ?? 1], offset: [ref.offset?.[0] ?? 0, ref.offset?.[1] ?? 0] };
  }
  return { name: d.name ?? d.id, shader: d.shader, queue: d.queue ?? -1, tex, floats: d.floats, colors: d.colors };
}
