// The pack's `scene/particles.json` as the pipeline writes it (docs/assets.md "Particles (particles.json)", K3a). Only
// the fields the runtime reads are typed; everything is checked by `readParticles` before use. A non-finite float is
// written as the string "Infinity", "-Infinity" or "NaN" (a stepped curve key, a material value).

import type { CommonDef } from '../render/commonfx.ts';

/** A number of the file: a non-finite one is a string. */
export type FileNum = number | string;

/** An AnimationCurve key `[t, value, inSlope, outSlope]` (a weighted key carries three more; none in particles). */
export type KeyData = readonly FileNum[];

/** MinMaxCurve: 0 constant `s`, 1 curve `c` x `s`, 2 between curves `d` and `c` x `s`, 3 between constants `n` and `s`. */
export interface CurveData {
  readonly m: number;
  readonly s: FileNum;
  readonly n: FileNum;
  readonly c?: readonly KeyData[] | null;
  readonly d?: readonly KeyData[] | null;
}

/** Gradient: colour keys `[t, r, g, b]`, alpha keys `[t, a]`; `f` 1 fixed, 0 blend. */
export interface GradientData {
  readonly c: readonly (readonly number[])[];
  readonly a: readonly (readonly number[])[];
  readonly f: number;
}

/** MinMaxGradient: 0 colour `a`, 1 gradient `ga`, 2 between colours `b` and `a`, 3 between `gb` and `ga`, 4 random of `ga`. */
export interface ColorData {
  readonly m: number;
  readonly a: readonly number[];
  readonly b: readonly number[];
  readonly ga?: GradientData | null;
  readonly gb?: GradientData | null;
}

export interface BurstData {
  readonly t: number;
  readonly count: CurveData;
  readonly cycles: number;
  readonly interval: number;
  readonly p: number;
}

export interface ShapeData {
  /** ParticleSystemShapeType: 0 sphere, 2 hemisphere, 4 cone, 5 box, 6 mesh, 10 circle, ... */
  readonly type: number;
  readonly radius: number;
  readonly thick: number;
  readonly arc: number;
  readonly arcMode?: number;
  readonly angle: number;
  readonly length: number;
  readonly donut: number;
  readonly pos: readonly number[];
  /** Euler degrees, applied Z, X, Y. */
  readonly rot: readonly number[];
  readonly scale: readonly number[];
  readonly randDir: number;
  readonly sphDir: number;
  readonly randPos: number;
  readonly mesh?: string | null;
  /** MeshShapeType: 0 vertex, 1 edge, 2 triangle. */
  readonly placement?: number;
  readonly normalOffset?: number;
}

export interface MainData {
  readonly duration: number;
  readonly loop: boolean;
  /** A looping system starts as if one loop had played (`prewarm`: the hero choice banner's smoke). */
  readonly prewarm?: boolean;
  readonly simSpeed: number;
  readonly delay: CurveData;
  readonly lifetime: CurveData;
  readonly speed: CurveData;
  readonly size: readonly CurveData[];
  readonly size3: boolean;
  /** Radians. */
  readonly rot: readonly CurveData[];
  readonly rot3: boolean;
  readonly flip: number;
  readonly color: ColorData;
  readonly gravity: CurveData;
  readonly max: number;
}

export interface EmissionData {
  readonly rate: CurveData;
  readonly rateOverDistance?: CurveData | null;
  readonly bursts: readonly BurstData[];
}

export interface Axes {
  readonly x?: CurveData | null;
  readonly y?: CurveData | null;
  readonly z?: CurveData | null;
  readonly sep?: boolean;
}

export interface VelocityData extends Axes {
  readonly world: boolean;
  readonly orbital?: readonly CurveData[] | null;
  readonly radial?: CurveData | null;
  readonly speedMod?: CurveData | null;
}

export interface ForceData extends Axes {
  readonly world: boolean;
}

export interface LimitData {
  readonly mag: CurveData;
  readonly dampen: number;
  readonly drag?: CurveData | null;
}

export interface SheetData {
  readonly tx: number;
  readonly ty: number;
  /** 0 whole sheet, 1 single row. */
  readonly anim: number;
  readonly row: number;
  readonly frame: CurveData;
  readonly start: CurveData;
  readonly cycles: number;
}

export interface NoiseData {
  readonly strength: CurveData;
  readonly strengthY?: CurveData | null;
  readonly strengthZ?: CurveData | null;
  readonly sep: boolean;
  readonly freq: number;
  readonly scroll: CurveData;
  readonly damping: boolean;
  readonly octaves: number;
  readonly octaveMul: number;
  readonly octaveScale: number;
  readonly position?: CurveData | null;
}

export interface PlaneData {
  /** Height of the plane in the effect root's space at t = 0. */
  readonly y: number;
  /** The plane moves this far along Y from `delay` over `dt` (seconds of the effect). */
  readonly dy?: number;
  readonly delay?: number;
  readonly dt?: number;
}

export interface CollisionData {
  readonly planes: readonly PlaneData[];
  readonly dampen: CurveData;
  readonly bounce: CurveData;
  readonly lifetimeLoss: CurveData;
  readonly minKill: number;
  readonly maxKill?: number;
  readonly radiusScale: number;
}

export interface SubData {
  /** Index of the child system in the effect. */
  readonly sys: number;
  /** 0 birth, 1 collision, 2 death. */
  readonly type: number;
  readonly p: number;
}

export interface RotBySpeedData extends Axes {
  readonly range: readonly number[];
}

export interface InheritData {
  /** 0 initial, 1 current. */
  readonly mode: number;
  readonly curve: CurveData;
}

export interface RenderData {
  /** 0 billboard, 1 stretched, 2 horizontal, 3 vertical, 4 mesh, 5 none. */
  readonly mode: number;
  readonly mat: number;
  readonly visible: boolean;
  readonly lengthScale: number;
  readonly velocityScale: number;
  readonly fudge: number;
  readonly order: number;
  /** Its sorting layer (a finisher's; 0 else). */
  readonly layer?: number;
  /** 0 view, 1 world, 2 local, 4 velocity (the last three drawn so for a finisher only). */
  readonly align: number;
  /** Moves the quad or mesh off its particle, in its own sizes (drawn for a finisher only). */
  readonly pivot?: readonly number[];
  readonly minSize: number;
  readonly maxSize: number;
  readonly mesh?: string | null;
}

export interface Pose {
  readonly p: readonly number[];
  readonly q: readonly number[];
  readonly s: readonly number[];
}

/** When a system plays in one run of the effect (seconds of the effect). */
export interface TimingData {
  readonly playAt: number | null;
  readonly stopAt?: number | null;
  readonly hideAt?: number | null;
  readonly end: number | null;
  readonly xf?: Pose | null;
  readonly planes?: readonly PlaneData[] | null;
}

export interface SystemData extends TimingData {
  readonly path: string;
  /** Index of its node in the effect's `transforms` (its own local scale). */
  readonly t?: number;
  readonly xf: Pose;
  /** 0 local, 1 world. */
  readonly space: number;
  /** 0 hierarchy, 1 local, 2 shape. */
  readonly scaling: number;
  readonly seed: number | null;
  readonly subOnly?: boolean;
  readonly inheritColor?: boolean;
  readonly main: MainData;
  readonly emission: EmissionData | null;
  readonly shape: ShapeData | null;
  readonly colol?: ColorData | null;
  readonly sizeol?: Axes | null;
  readonly rotol?: Axes | null;
  readonly vol?: VelocityData | null;
  readonly force?: ForceData | null;
  readonly limit?: LimitData | null;
  readonly uv?: SheetData | null;
  readonly noise?: NoiseData | null;
  readonly collision?: CollisionData | null;
  readonly subs?: readonly SubData[] | null;
  readonly rotBySpeed?: RotBySpeedData | null;
  readonly inherit?: InheritData | null;
  readonly render: RenderData;
}

export interface MaterialData {
  readonly id: string;
  readonly name: string;
  readonly shader: string;
  readonly colorProp?: string;
  readonly tint: readonly FileNum[];
  readonly mul: FileNum;
  /** Where `mul` comes from: `intensity`, `tintColor` or `none`. */
  readonly mulFrom?: string;
  readonly tex: string | null;
  readonly texST: readonly number[];
  readonly src: string | null;
  readonly dst: string | null;
  readonly zWrite: boolean | null;
  readonly zTest: number | null;
  readonly vertexColor: boolean;
  /** The pool material's `_Alpha` and `_LightingBlend` of a `Particles_Transparent` (`fx/materials.ts` `withPool`); 1 and 0 left out. */
  readonly alpha?: number;
  readonly lit?: number;
  /** Its pool material, for a system drawn with `FX/CommonFX` as the client does (a finisher's; `render/commonfx.ts`). */
  readonly common?: CommonDef;
}

/** An action of the effect's FSM on a node, timed from the effect's start (the ones the scene reads). */
export interface OpData {
  readonly t: number;
  readonly op: string;
  readonly node?: string;
  readonly time?: number;
}

export interface RunData {
  readonly length: number;
  readonly ops?: readonly OpData[];
  readonly systems: readonly TimingData[];
}

export interface EffectData {
  readonly prefab: string;
  readonly length: number;
  readonly runLength: number;
  readonly span: number;
  readonly tail?: number | null;
  readonly hold?: boolean | null;
  readonly ops?: readonly OpData[];
  readonly transforms: readonly Pose[];
  readonly systems: readonly SystemData[];
  readonly materials: readonly (MaterialData | null)[];
  readonly variants?: Readonly<Record<string, RunData>> | null;
}

export interface ParticlesDoc {
  readonly version: number;
  readonly effects: Readonly<Record<string, EffectData>>;
}

/** The pool entries of `scene.json` the effects use: textures and meshes by id (the scene section's form). */
export interface PoolTexture { readonly id: string; readonly file?: string; readonly wrap?: readonly number[] }
export interface PoolMesh {
  readonly id: string; readonly vcount: number; readonly sub: [number, number][]; readonly file: string;
  readonly pos: [number, number]; readonly nrm?: [number, number]; readonly uv0?: [number, number];
}

export class ParticlesError extends Error {
  override readonly name = 'ParticlesError';
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The document checked for the shape the runtime relies on: version 1, every effect with its systems, materials and
 * transforms, every system with `main`, `render` and `xf`. Values inside are read defensively where they are used.
 */
export function readParticles(doc: unknown): ParticlesDoc {
  if (!isObject(doc) || doc.version !== 1 || !isObject(doc.effects)) throw new ParticlesError('particles.json: not version 1');
  for (const [key, e] of Object.entries(doc.effects)) {
    if (!isObject(e) || !Array.isArray(e.systems) || !Array.isArray(e.materials) || !Array.isArray(e.transforms)) {
      throw new ParticlesError(`particles.json: effect ${key} has no systems, materials or transforms`);
    }
    for (const s of e.systems as unknown[]) {
      if (!isObject(s) || !isObject(s.main) || !isObject(s.render) || !isObject(s.xf)) {
        throw new ParticlesError(`particles.json: a system of ${key} has no main, render or xf`);
      }
    }
    if (typeof e.length !== 'number' || !Number.isFinite(e.length)) throw new ParticlesError(`particles.json: effect ${key} has no finite length`);
  }
  return doc as unknown as ParticlesDoc;
}
