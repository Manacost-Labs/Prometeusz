// What an effect renders into a texture first (P2j, docs/assets.md "Freeze's wipe"): the client's `RenderToTexture`
// draws its object (`m_ObjectToRender`, the frost nova's `Root/Offscreen`: the ring, the frost ground, the black disc
// that grows with the ring) with its own orthographic camera looking down into an 8-bit target cleared every frame,
// and the play surface it names (`m_RenderToObject`, `PlaySurface_*`) shows that texture with its own material (Particle
// Additive + 1): the white band over Bob's row (61.27-61.9 s).
import * as THREE from 'three';
import { hasFormula } from '../render/formulas.ts';
import { easeOf } from './nodes.ts';

/** The `RenderToTexture` of an effect, as the scene needs it (node paths are the effect's transform paths). */
export interface RenderToTextureDef {
  /** The behaviour's node: the camera's centre. */
  node: string;
  /** `m_ObjectToRender`: what the camera draws (its nodes are drawn only there). */
  object: string;
  /** `m_RenderToObject`: the surface whose material takes the texture. */
  surface: string;
  /** World units across and along the texture (`m_Width`, `m_Height`), near and far of the camera (`m_NearClip`/`m_FarClip`). */
  width: number;
  height: number;
  near: number;
  far: number;
  /** `m_Resolution`: pixels on the longer side. */
  resolution: number;
  /** `m_CameraOffset` (Unity world). */
  offset: readonly [number, number, number];
  /** `m_ClearColor`. */
  clear: readonly [number, number, number, number];
  /**
   * The end of the clips of its object (s; the frost nova: its ring and disc, `FX_FrostNovaWipeRoot` to 0.683 s), 0 when
   * none loaded (the surface is not drawn then).
   */
  until: number;
  /**
   * The surface's colour after the clips (P2k): the FSM sets its `_Color` every frame from `RenderPlaneAlpha`, which an
   * `EaseColor` (the effect's op `color`) takes from its default to `to` from `at` s over `time` s by iTween ease
   * `ease`: the frost nova's holds 2 s past the clips, then goes black in 1 s (easeOutCubic), at 2.683-3.683 s. Null in a
   * pack before P2k: then `hold` / `fade` (`SURFACE_AFTER`).
   */
  color: SurfaceColor | null;
  hold: number;
  fade: number;
}

/** Effects whose particles the client draws only into the texture, and the program of the surface that shows it. */
const WINDOWS: Readonly<Record<string, string>> = { 'std.fatigue.death': 'Custom/FX/FX_SneakySmoke' };

/**
 * The effect's particles are drawn through its window as the client's are: the pack has the program of its surface. In a
 * pack without it they are drawn straight on the table (`fx/def.ts` `SNEAKY_SMOKE`).
 */
export const windowed = (key: string): boolean => {
  const shader = WINDOWS[key];
  return shader !== undefined && hasFormula(shader);
};

/** An `EaseColor` of the surface's colour: its share of the default's light from `at` s, down to `to`'s. */
export interface SurfaceColor {
  at: number;
  time: number;
  ease: number;
  /** The share of the default colour's light the colour ends at (0: black). */
  to: number;
}

/**
 * The surface past its clips in a pack without the curve (before P2k): the recording holds the band over Bob's row
 * 0.25 s past the clips' end (+683 -> +933) and it is gone 67 ms later (61.9 s; калибровка по видео, P4m).
 */
export const SURFACE_AFTER = { hold: 0.25, fade: 0.067 } as const;

/**
 * The surface's share at `t` s of its effect, 0 without clips: by its colour's ease (`color`: 1 until it starts, then
 * down to its `to`), else 1 to `until + hold` and down to 0 over `fade`.
 */
export function surfaceShare(d: Pick<RenderToTextureDef, 'until' | 'hold' | 'fade'> & { color?: SurfaceColor | null }, t: number): number {
  if (d.until <= 0) return 0;
  const c = d.color;
  if (c) {
    if (t < c.at) return 1;
    const share = 1 + (c.to - 1) * easeOf(c.ease, c.time > 0 ? (t - c.at) / c.time : 1);
    return share > 1e-6 ? share : 0;
  }
  const end = d.until + d.hold;
  if (t < end) return 1;
  const share = d.fade > 0 ? 1 - (t - end) / d.fade : 0;
  return share > 1e-6 ? share : 0;
}

/**
 * The `EaseColor` of the surface's colour among the effect's ops (`op` `color` of `RenderPlaneAlpha`, P2k), null
 * without one: its start, length, ease and the share of its `from`'s light it ends at.
 */
export function surfaceColor(ops: readonly { t: number; op: string; var?: string; from?: unknown; to?: unknown; time?: number; ease?: number }[]): SurfaceColor | null {
  const o = ops.find((x) => x.op === 'color' && x.var === 'RenderPlaneAlpha');
  if (!o) return null;
  const light = (v: unknown): number => (Array.isArray(v) ? (v as unknown[]).slice(0, 3).reduce<number>((s, x) => s + num(x, 0), 0) : Number.NaN);
  const from = light(o.from);
  const to = light(o.to);
  return { at: o.t, time: num(o.time, 0), ease: num(o.ease, 21), to: from > 0 && Number.isFinite(to) ? to / from : 0 };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const nodeOf = (v: unknown): string | null => (isObject(v) && typeof v.node === 'string' ? v.node : null);

/**
 * The effect's `RenderToTexture` (particles.json `effects.<key>.behaviours`, exported since P2j), null without one or
 * when it names no object or surface; `until` from the clip that ends its object (`ends`, s).
 */
export function renderToTexture(behaviours: unknown, ends: number, color: SurfaceColor | null = null): RenderToTextureDef | null {
  if (!Array.isArray(behaviours)) return null;
  const b = (behaviours as unknown[]).find((x) => isObject(x) && x.class === 'RenderToTexture');
  if (!isObject(b) || typeof b.path !== 'string' || !isObject(b.fields)) return null;
  const f = b.fields;
  const object = nodeOf(f.m_ObjectToRender);
  const surface = nodeOf(f.m_RenderToObject);
  if (!object || !surface) return null;
  const v3 = (v: unknown): [number, number, number] => (isObject(v) ? [num(v.x, 0), num(v.y, 0), num(v.z, 0)] : [0, 0, 0]);
  const c = isObject(f.m_ClearColor) ? f.m_ClearColor : {};
  return {
    node: b.path, object, surface, width: num(f.m_Width, 1), height: num(f.m_Height, 1), near: num(f.m_NearClip, -1),
    far: num(f.m_FarClip, 1), resolution: Math.max(1, Math.round(num(f.m_Resolution, 256))), offset: v3(f.m_CameraOffset),
    clear: [num(c.r, 0), num(c.g, 0), num(c.b, 0), num(c.a, 1)], until: ends, color, hold: SURFACE_AFTER.hold,
    fade: SURFACE_AFTER.fade,
  };
}

/** The target's size: `resolution` on the longer side, the other its share (13.96 x 7.33 at 350: 350 x 183). */
export function targetSize(d: RenderToTextureDef): [number, number] {
  const wide = d.width >= d.height;
  const long = d.resolution;
  const short = Math.max(1, Math.floor((long * (wide ? d.height : d.width)) / (wide ? d.width : d.height)));
  return wide ? [long, short] : [short, long];
}

/** The offscreen pass of one playing event: its scene (Unity's z turned as the main scene's root), camera and target. */
export class Offscreen {
  readonly scene = new THREE.Scene();
  /** The effect's place in Unity world (the main group's matrix): the offscreen meshes go under it. */
  readonly group = new THREE.Group();
  readonly camera: THREE.OrthographicCamera;
  readonly target: THREE.WebGLRenderTarget;
  readonly def: RenderToTextureDef;
  /** Drawn in this frame (the event plays and its surface shows). */
  active = false;
  private readonly at = new THREE.Vector3();
  private readonly root = new THREE.Group();

  constructor(def: RenderToTextureDef) {
    this.def = def;
    this.root.scale.set(1, 1, -1);
    this.root.add(this.group);
    this.group.matrixAutoUpdate = false;
    this.scene.add(this.root);
    this.camera = new THREE.OrthographicCamera(-def.width / 2, def.width / 2, def.height / 2, -def.height / 2, def.near, def.far);
    const [w, h] = targetSize(def);
    // 8-bit, no HDR (`m_RenderTextureFormat` 0, ARGB32), with depth: the black disc writes depth over the ground.
    this.target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
    this.target.texture.minFilter = THREE.LinearFilter;
    this.target.texture.magFilter = THREE.LinearFilter;
  }

  /**
   * The camera at the behaviour's node (`node`, Unity world from the effect's place) plus its offset, looking down, the
   * texture's top towards +z (in three's turned world -z).
   */
  aim(node: THREE.Matrix4): void {
    this.at.setFromMatrixPosition(node);
    const [ox, oy, oz] = this.def.offset;
    const x = this.at.x + ox;
    const y = this.at.y + oy;
    const z = -(this.at.z + oz);
    this.camera.position.set(x, y, z);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(x, y - 1, z);
    this.camera.updateMatrixWorld();
  }

  /**
   * Draws the object into the target, with `particles` (in Unity world, taken from where they were) for a window of them;
   * the renderer's target and clear colour as they were.
   */
  render(renderer: THREE.WebGLRenderer, particles: THREE.Object3D | null = null): void {
    if (particles) {
      particles.visible = true;
      this.root.add(particles);
    }
    const before = renderer.getRenderTarget();
    const colour = renderer.getClearColor(SCRATCH);
    const alpha = renderer.getClearAlpha();
    const [r, g, b, a] = this.def.clear;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(CLEAR.setRGB(r, g, b), a);
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(colour, alpha);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target.dispose();
  }
}

const SCRATCH = new THREE.Color();
const CLEAR = new THREE.Color();
