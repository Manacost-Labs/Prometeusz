// Where the things over the table lie on each other: three's `renderOrder`, the later the higher. One list, because a
// number of one file means something only beside those of the others. Under it are the meshes of the pack, by their
// material's queue x 1000 (3 000 000 and below); over it the hero choice, the offered cards and the end screen
// (`screens/actors.ts` `ORDER`). Constructed's own objects (`constructed/actors.ts`) still write theirs in place.
import * as THREE from 'three';

export const LAYER = {
  /** Meshes of the effects, over the table and its cards. */
  effectMeshes: 3_400_000,
  /** The effects' particles, under the hand, the splats and the numbers. */
  effects: 3_500_000,
  /** Constructed's drawn accents of a play (`constructed/play-effects.ts`). */
  accents: 3_580_000,
  /** A hand card; its live gems and their numbers right over it. */
  hand: 3_600_000,
  handGem: 3_600_001,
  handNumber: 3_600_002,
  /** The effects that end on the hand: a triple coming together, the burst at the hero's gem. */
  effectsOverHand: 3_650_000,
  /** The stand-ins of a pack without a tier shield or an armor one: the disc and the icon under their number. */
  badge: 3_800_000,
  /** A minion's damage splat and a healing one: under the numbers, their own among them. */
  splat: 3_900_000,
  /** The icon beside a number. */
  numberIcon: 3_990_000,
  /** Attack, health and every other number of the table. */
  number: 4_000_000,
  /** The effects that hide the numbers with the cards they are on (`COVERS`). */
  cover: 4_100_000,
  /** The hand while such an effect plays: over it, as it is over every other one (`raiseHand`). */
  handOverCover: 4_120_000,
  /** A hero's splat and its number, over that fire and smoke. */
  heroSplat: 4_150_000,
  heroSplatNumber: 4_151_000,
  /** An offered card, over all of the table. */
  choice: 4_200_000,
  /** The effects between the dark of the hero choice and its cards. */
  effectsOverDim: 9_600_000,
} as const;

/**
 * The effects of `LAYER.cover`, by their key: a finisher's fire (docs/finishers.md) hides the numbers it burns over, and
 * so does the smoke of the Fatigue card, a plane the client holds over the table (docs/scene.md C4).
 */
export const COVERS = (effect: string): boolean => effect.startsWith('finisher.') || effect === 'std.fatigue.death';

const RAISE = LAYER.handOverCover - LAYER.hand;

/**
 * Puts a hand card (its `root`) over a covering effect, or back. Only while one plays: at rest the hand is under the
 * numbers and under the bursts that end on it (`effectsOverHand`).
 */
export function raiseHand(root: THREE.Object3D, up: boolean): void {
  root.traverse((ob) => {
    if (!(ob instanceof THREE.Mesh) || (ob.userData.raised === true) === up) return;
    ob.renderOrder += up ? RAISE : -RAISE;
    ob.userData.raised = up;
  });
}
