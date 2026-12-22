// The green number of a healing (Constructed): the client's `DamageSplatSpell` shows `HealSplat_mesh` with "+n" where a
// hit has its star with "-n". The hit's splat belongs to the actors (`render/actors.ts` `Splat`); this one plays as an
// effect at the healed card, so it lives on over the next step.
import * as THREE from 'three';
import { ease } from '../easing.ts';
import { Num } from '../render/actors.ts';
import { LAYER } from '../render/order.ts';
import { outlinePx, type NumLook } from '../render/num-look.ts';
import { TONES, type Digits } from '../render/numbers.ts';
import { UBER_EM } from '../render/section.ts';
import { VIDEO } from '../timings.ts';
import type { EffectMeshes } from './meshes.ts';
import type { NodeEffectData, NodeTransform } from './nodes.ts';
import type { FxEvent } from './track.ts';
import type { Place } from './world.ts';

/** Healing shown over a card: `heal` is the health it got back, `until` when the splat is gone. */
export interface HealEvent extends FxEvent {
  readonly heal: number;
}

export const healOf = (event: FxEvent): number => (event as Partial<HealEvent>).heal ?? 0;

/** What the splats are drawn with, of a minion (`spells.damage`) and a hero (`spells['std.hero.damage']`; scene.json, 37.2). */
interface HealSplat {
  /** The prefab's root on its actor. */
  readonly at: readonly [number, number, number];
  readonly scale: number;
  /** `HealSplat_mesh`: its place under the root (turned by 180° about Y) and its size. */
  readonly mesh: { readonly p: readonly number[]; readonly s: number };
  /** The number's `UberText` under the root; its turn is the same in both. */
  readonly label: readonly [number, number, number];
}

const SPLATS: Readonly<Record<string, HealSplat>> = {
  'std.heal': { at: [-0.076654, 0.36, 0.26], scale: 1, mesh: { p: [0.113, 0, -0.189], s: 14.487423 }, label: [0.065086, 0.015753, -0.181393] },
  'std.heal.hero': { at: [-0.111993, 0.271982, 0.05006], scale: 0.877193, mesh: { p: [0.071, -0.06, -0.055], s: 14.487421 }, label: [0.062784, 0.029874, -0.034067] },
};
export const HEAL_EFFECTS: readonly string[] = Object.keys(SPLATS);

const LABEL_TURN = new THREE.Quaternion(0.701323, -0.090252, 0.090252, 0.701323);
const LABEL_SCALE = 1.027027;
/** `m_FontSize` 70 x `m_CharacterSize` 7.79; `m_Width` 1, `m_ResizeToFit`. */
const LABEL_EM = 70 * 7.79 * UBER_EM;
const LABEL_BOX = 1;
/** `m_OutlineSize` 3.09, black. */
const LABEL_LOOK: NumLook = { px: outlinePx(3.09, 70), color: [0, 0, 0] };

/** The splat's mesh as an effect of one node: loaded, warmed and drawn with the other effects' meshes. */
export function healEffect(key: string): NodeEffectData | null {
  const splat = SPLATS[key];
  if (!splat) return null;
  const { p, s } = splat.mesh;
  const transforms: NodeTransform[] = [
    { path: key, parent: -1, p: [0, 0, 0], s: [1, 1, 1] },
    { path: `${key}/HealSplat_mesh`, parent: 0, p, r: [0, 1, 0, 0], s: [s, s, s] },
  ];
  return {
    prefab: key, root: key, length: 0, runLength: 0, span: 0, ops: [], systems: [], materials: [],
    transforms: transforms as unknown as NodeEffectData['transforms'],
    nodes: [{ path: `${key}/HealSplat_mesh`, t: 1, mesh: 'WeldSparkQuad.ef131d5c', mats: ['HealSplat.5e77a626'], visible: true }],
  };
}

/** Where the splat's root stands on a card at `o`. */
export function healPlace(key: string, o: { x: number; y: number; z: number; lift: number; scale: number }): Place {
  const { at, scale } = SPLATS[key] as HealSplat;
  return { at: [o.x + at[0] * o.scale, o.y + o.lift + at[1] * o.scale, o.z + at[2] * o.scale], yaw: 0, scale: scale * o.scale };
}

/** The splat's size at `t` s: it grows and goes as a hit's does (`VIDEO.splatPop`, `splatFade`). */
export function healSize(event: FxEvent, t: number): number {
  const ms = t * 1000;
  const left = (event.until ?? Infinity) - event.start - ms;
  return left < VIDEO.splatFade ? Math.max(left / VIDEO.splatFade, 0) : ease('splatPop', Math.min(ms / VIDEO.splatGrow, 1));
}

/** Puts the number on the splat's mesh, both over the table and its cards as a hit's splat; returns what frees it. */
export function labelHeal(meshes: EffectMeshes, event: FxEvent, digits: Digits): { dispose(): void } {
  meshes.group.traverse((ob) => {
    if (!(ob instanceof THREE.Mesh)) return;
    ob.renderOrder = LAYER.splat;
    for (const m of [ob.material as THREE.Material | THREE.Material[]].flat()) m.depthTest = false;
  });
  const at = new THREE.Matrix4().compose(
    new THREE.Vector3(...(SPLATS[event.effect] as HealSplat).label), LABEL_TURN, new THREE.Vector3().setScalar(LABEL_SCALE));
  const num = new Num(digits, { value: 1 }, LABEL_EM, at, { onTop: true, pose: true, fit: LABEL_BOX, look: LABEL_LOOK });
  num.set(`+${String(healOf(event))}`, TONES.plain, true);
  meshes.group.add(num.mesh);
  return num;
}
