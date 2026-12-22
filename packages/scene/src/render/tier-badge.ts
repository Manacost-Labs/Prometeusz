// Bob's tier badge rung by an upgrade (`actor:tier.badge`, state Action; `badgeAt`): its root is pushed along z and its
// shield swings about its own node. The counter of the same state (its number, glow and colour) is on the "Tavern Tier" banner,
// off in the prefab and in the recording, so it is not drawn.
import * as THREE from 'three';
import { badgeAt } from '../moves.ts';
import { DETAIL_MS } from './details.ts';

const AT = new THREE.Matrix4();

export class BadgeSwing {
  private readonly group: THREE.Object3D;
  private readonly rest: THREE.Matrix4;
  private readonly to: THREE.Matrix4;
  private readonly back: THREE.Matrix4;
  private moved = false;

  /** `group` at its rest (its matrix); `pivot`: the shield's node in the group's own space (`tierBadge`'s anchor), else its center. */
  constructor(group: THREE.Object3D, pivot: THREE.Matrix4 | undefined) {
    this.group = group;
    this.rest = group.matrix.clone();
    this.to = pivot?.clone() ?? new THREE.Matrix4();
    this.back = this.to.clone().invert();
  }

  /** The badge at `turn` (0..1) of its swing, in an object of the size `scale`. */
  set(turn: number, scale: number): void {
    if (turn >= 1 && !this.moved) return;
    this.moved = turn < 1;
    const m = this.group.matrix.copy(this.rest);
    if (this.moved) {
      const { z, turn: angle } = badgeAt(turn * DETAIL_MS.badge.on);
      m.multiply(this.to).multiply(AT.makeRotationY((angle * Math.PI) / 180)).multiply(this.back);
      // The ribbon's own node is turned half round: its z is the table's -z. The punch is of the world's units.
      m.elements[14] -= z / scale;
    }
    this.group.matrixWorldNeedsUpdate = true;
  }
}
