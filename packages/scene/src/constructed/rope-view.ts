// The rope of a Constructed turn's last seconds (`TurnTimer`, docs/scene.md "The rope"): the coil that rolls out, the wick
// along the middle of the table and its shadow. A picture is a function of the rope's moment (`rope.ts`): how long ago it
// lit and how much of it is burnt. Its sparks are particles (`fx/rope.ts`), the smoke of a turn that ran out an effect of
// the step (`fx.ts`). A pack without the prefab draws no rope.
import * as THREE from 'three';
import type { Template } from '../render/kit.ts';
import { clipFloats, Rig, setFloat } from '../render/rig.ts';
import { sample, type Clip } from '../screens/clips.ts';
import { Bend, type Skin } from './live-board.ts';
import type { RopeMoment } from './rope.ts';

/** `TurnTimer`'s own numbers: the wick's `_Xamount` as it lights and as it is burnt (`m_FuseMatValStart`, `…Finish`). */
export const WICK = { start: 0.42, finish: -1.5 } as const;

/** The clips of its Birth and how fast it plays them (`AnimatorPlay` of the FSM: the coil at 1, the wick at 2). */
export const ROPE_CLIPS = {
  coil: { name: 'TurnTimer_SpiralUnwrap', node: 'TurnTimer/TurnTimer_Spiral', speed: 1 },
  wick: { name: 'TurnTimer_edit', node: 'TurnTimer/TurnTimer_Wick', speed: 2 },
  mask: { name: 'TurnTimer_Wick_mat', node: 'TurnTimer', speed: 2 },
} as const;
/** The Birth shows the prefab this long after the rope lit, s (its first state waits a frame). */
const SHOWN = 0.01;

const V = [0];

/**
 * The wick's `_Xamount` `age` s after it lit: it rolls out by the clip of the Birth, then the code takes it from 0.42 down
 * as the rope burns. The lesser of the two at any moment (допущение): the code's first value is not under the clip's
 * last, and a rope that lit with a part of it burnt never shows that part.
 */
export function wickAt(age: number, burnt: number, mask: Clip): number {
  const fuse = WICK.start + (WICK.finish - WICK.start) * burnt;
  const t = Math.min(age * ROPE_CLIPS.mask.speed, mask.length);
  const c = mask.curves.find((x) => x.attr === 'm_FuseXamountAnimation');
  return t >= mask.length || !c ? fuse : Math.min(fuse, sample(c.keys, t, V)[0] ?? fuse);
}

export class RopeView {
  readonly group: THREE.Group;
  private readonly rig: Rig;
  private readonly clip: (name: string) => Clip | undefined;
  private readonly bends: Bend[] = [];
  private readonly coil: THREE.Object3D | undefined;
  /** The wick and its shadow. */
  private readonly wick: THREE.Object3D[];
  private drawn = '';
  private posed = -1;

  /** `group`: the template's meshes, each named by its node (`boardGroup`). */
  constructor(group: THREE.Group, template: Template, skin: (node: string) => { skin: Skin; bones: readonly (number | null)[] } | null, clip: (name: string) => Clip | undefined) {
    this.group = group;
    this.clip = clip;
    const meshes = group.children.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh);
    const bent = new Set<THREE.Object3D>();
    // A bent mesh goes where its bones do, not where its node is: the rig leaves it alone.
    for (const m of meshes) if (skin(m.name)) bent.add(m);
    this.rig = new Rig(template.rig ?? { transforms: [] }, meshes.filter((m) => !bent.has(m)));
    for (const m of meshes) {
      const s = skin(m.name);
      if (s) this.bends.push(new Bend(m, s.skin, s.bones.map((t) => (t === null ? null : this.rig.world(t)))));
    }
    this.coil = meshes.find((m) => m.name === ROPE_CLIPS.coil.node);
    this.wick = meshes.filter((m) => m !== this.coil);
    group.visible = false;
  }

  /** The rope at a moment; null, or once it is gone, none. Before its clips have come there is none either. */
  update(m: RopeMoment | null): void {
    const coil = this.clip(ROPE_CLIPS.coil.name), wick = this.clip(ROPE_CLIPS.wick.name), mask = this.clip(ROPE_CLIPS.mask.name);
    this.group.visible = m !== null && !m.gone && m.age >= SHOWN && coil !== undefined && wick !== undefined && mask !== undefined;
    if (!this.group.visible || !m || !coil || !wick || !mask) return;
    const at = Math.min(m.age, 1000);
    const key = `${String(at)}|${String(m.burnt)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const unrolled = Math.min(at * ROPE_CLIPS.coil.speed, coil.length);
    const laid = Math.min(at * ROPE_CLIPS.wick.speed, wick.length);
    // Rolled out, it lies still: only the mask goes on.
    if (this.posed !== unrolled + laid) {
      this.posed = unrolled + laid;
      this.rig.rest().play(coil, ROPE_CLIPS.coil.node, unrolled).play(wick, ROPE_CLIPS.wick.node, laid).place();
      for (const b of this.bends) b.place();
      // Its last key takes the coil away.
      if (this.coil) clipFloats(coil, unrolled, (_, attr, value) => { setFloat(this.coil as THREE.Object3D, attr, value); });
    }
    const x = wickAt(at, m.burnt, mask);
    for (const mesh of this.wick) setFloat(mesh, '_Xamount', x);
  }
}
