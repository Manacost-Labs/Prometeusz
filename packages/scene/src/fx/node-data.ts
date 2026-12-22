// The mesh renderers of an effect's prefab as particles.json writes them, and the FSM ops they follow (`nodes.ts`).
import type { EffectData, OpData } from './types.ts';

/** A node of the prefab with a renderer (particles.json `nodes`). */
export interface NodeData {
  readonly path: string;
  /** Index of its transform. */
  readonly t: number;
  readonly mesh: string;
  readonly mats: readonly (string | null)[];
  /** Its renderer as the prefab has it. */
  readonly visible: boolean;
  /** Its sorting layer and order. */
  readonly sort?: readonly number[];
}

/** A transform of the prefab as particles.json writes it (relative to its parent; `r` a quaternion x, y, z, w). */
export interface NodeTransform {
  readonly path: string;
  readonly parent: number;
  readonly p: readonly number[];
  readonly r?: readonly number[];
  readonly s: readonly number[];
  readonly active?: boolean;
}

/** The FSM actions the nodes follow (the other fields of `OpData` as the file writes them). */
export interface NodeOp extends OpData {
  readonly prop?: string;
  readonly index?: number;
  readonly var?: string;
  readonly visible?: boolean;
  readonly children?: boolean;
  readonly actor?: boolean;
  readonly value?: unknown;
  readonly to?: unknown;
  readonly from?: number;
  readonly everyFrame?: boolean;
  readonly space?: number;
  readonly ease?: number;
  readonly name?: string;
  readonly clip?: string;
  readonly keys?: readonly (readonly (number | string)[])[];
  /** A float's curve speed; an `anim`'s, its clip then starting `from` s into it (a Timeline's clip, docs/finishers.md). */
  readonly speed?: number;
}

/** A curve of a clip on a material property of a node: `prop` with its component (x, r: 0). */
export interface MaterialCurve { readonly t: number; readonly prop: string; readonly comp: number }

/**
 * `material._Color.r` -> `_Color`, 0; null for a float that is not a material's. The pack names a curve both ways: without
 * the prefix only a component of a colour or vector and the scroll are read here (the other floats are `CLIP_FLOATS`).
 */
export function materialCurve(attr: string | undefined): { prop: string; comp: number } | null {
  const m = attr ? /^(?:material\.(\w+)(?:\.([xyzwrgba]))?|(_\w+)\.([xyzwrgba])|(_UScroll))$/.exec(attr) : null;
  const comp = m?.[2] ?? m?.[4];
  return m ? { prop: (m[1] ?? m[3] ?? m[5]) as string, comp: comp ? 'xyzwrgba'.indexOf(comp) % 4 : 0 } : null;
}

export interface NodeEffectData extends EffectData {
  readonly root?: string;
  readonly nodes?: readonly NodeData[] | null;
  readonly animations?: readonly { readonly path: string; readonly clips?: readonly string[] }[] | null;
}

/**
 * Material floats a clip sets that some programs take as they are (P2j, docs/assets.md "Shader programs"): the frost
 * ring's `_Intensity` (`Hero/AddMultiply/AddMultiply`), the cracks' `_Strength` (`Hero/Additive/AdditivePower`).
 */
export const CLIP_FLOATS = ['_Intensity', '_Strength'] as const;
export type ClipFloat = (typeof CLIP_FLOATS)[number];
