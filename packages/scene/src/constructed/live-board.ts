// The standard table's own things that never stand still: the tavern's sign swings, the flag waves (`STW_InnSignSkinned`,
// `STW_Flag` of `boards.standard`), the gryphon sits in its nest (`gryphon.ts`). The FSMs of the first two loop one clip
// each until they are clicked; the game's time runs it here (`living.ts`).
import * as THREE from 'three';
import type { SecInstance } from '../render/section.ts';
import { Rig } from '../render/rig.ts';
import type { Clip } from '../screens/clips.ts';
import { GRYPHON, GryphonActs } from './gryphon.ts';

/** The clip a node loops at rest, by the node it plays on. */
export const BOARD_LOOPS: Readonly<Record<string, string>> = {
  'STW/Clickables/STW_InnSignSkinned/SignBrokenRoot/joint2': 'STW_InnSignIdleSwing1',
  'STW/Clickables/STW_Flag': 'STW_FlagIdleWind',
};

/** What bends a mesh (`meshes[].skin`, docs/assets.md): a bind matrix a bone, four joints and weights a vertex. */
export interface Skin { bind: number[][]; joints: number[]; weights: number[] }

/** A mesh bent by its bones: a pose writes its vertices anew, in the table's space. */
export class Bend {
  private readonly bones: readonly (THREE.Matrix4 | null)[];
  private readonly geometry: THREE.BufferGeometry;
  /** The vertices and normals of the pack, three numbers each. */
  private readonly at: Float32Array;
  private readonly up: Float32Array;
  private readonly bind: THREE.Matrix4[];
  private readonly moved: THREE.Matrix4[];
  /** The bones that hold a vertex (`from[i]` to `from[i + 1]`) and their shares: the pack's four with a weight. */
  private readonly from: Int32Array;
  private readonly bone: readonly number[];
  private readonly share: readonly number[];

  constructor(mesh: THREE.Mesh, skin: Skin, bones: readonly (THREE.Matrix4 | null)[]) {
    this.bones = bones;
    this.geometry = mesh.geometry = mesh.geometry.clone();
    // Its vertices go where the bones do, the node's own place is not used.
    mesh.matrix.identity();
    mesh.matrixWorldNeedsUpdate = true;
    mesh.frustumCulled = false;
    const v = new THREE.Vector3();
    const list = (name: string): Float32Array => {
      const a = this.geometry.getAttribute(name);
      const out = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) v.fromBufferAttribute(a, i).toArray(out, i * 3);
      return out;
    };
    this.at = list('position');
    this.up = list('normal');
    this.bind = skin.bind.map((m) => new THREE.Matrix4().fromArray(m));
    this.moved = skin.bind.map(() => new THREE.Matrix4());
    const count = this.at.length / 3, bone: number[] = [], share: number[] = [];
    this.from = new Int32Array(count + 1);
    for (let i = 0; i < count; i++) {
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        const w = skin.weights[k] ?? 0, j = skin.joints[k] ?? -1;
        if (w === 0 || !this.moved[j]) continue;
        bone.push(j);
        share.push(w);
      }
      this.from[i + 1] = bone.length;
    }
    this.bone = bone;
    this.share = share;
  }

  /** Every vertex by its bones: plain numbers, this runs in every frame of the standard table. */
  place(): void {
    const { at, up, from, bone, share, moved } = this;
    for (let i = 0; i < moved.length; i++) {
      const b = this.bones[i];
      if (b) (moved[i] as THREE.Matrix4).multiplyMatrices(b, this.bind[i] as THREE.Matrix4);
    }
    const position = this.geometry.getAttribute('position'), normal = this.geometry.getAttribute('normal');
    for (let i = 0; i + 1 < from.length; i++) {
      const x = at[i * 3] as number, y = at[i * 3 + 1] as number, z = at[i * 3 + 2] as number;
      const u = up[i * 3] as number, v = up[i * 3 + 1] as number, w = up[i * 3 + 2] as number;
      let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
      for (let k = from[i] as number, end = from[i + 1] as number; k < end; k++) {
        const s = share[k] as number;
        const [a0, a1, a2, , b0, b1, b2, , c0, c1, c2, , d0, d1, d2] = (moved[bone[k] as number] as THREE.Matrix4).elements;
        px += (a0 * x + b0 * y + c0 * z + d0) * s;
        py += (a1 * x + b1 * y + c1 * z + d1) * s;
        pz += (a2 * x + b2 * y + c2 * z + d2) * s;
        const dx = a0 * u + b0 * v + c0 * w, dy = a1 * u + b1 * v + c1 * w, dz = a2 * u + b2 * v + c2 * w;
        const t = s / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
        nx += dx * t;
        ny += dy * t;
        nz += dz * t;
      }
      const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      position.setXYZ(i, px, py, pz);
      normal.setXYZ(i, nx * l, ny * l, nz * l);
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }
}

/**
 * The table's transforms that its bones and its moving nodes hang on, parents first, and where each of the pack's went:
 * the other six hundred stand still and are left out of the frame.
 */
function branches(inst: SecInstance, moving: readonly string[], bent: (mesh: string) => boolean): { transforms: SecInstance['transforms']; at: ReadonlyMap<number, number> } {
  const want = new Set<number>();
  const take = (t: number): void => {
    for (let i = t; i >= 0 && !want.has(i); i = inst.transforms[i]?.parent ?? -1) want.add(i);
  };
  inst.transforms.forEach((t, i) => { if (moving.includes(t.path)) take(i); });
  for (const n of inst.nodes) if (n.bones && bent(n.mesh)) for (const t of n.bones) if (t !== null) take(t);
  const kept = [...want].sort((a, b) => a - b);
  const at = new Map(kept.map((t, i) => [t, i] as const));
  return { at, transforms: kept.map((t) => { const x = inst.transforms[t] as SecInstance['transforms'][number]; return { ...x, parent: at.get(x.parent) ?? -1 }; }) };
}

/**
 * Bends the table's meshes (`boardGroup`, each named by its node) whose bones the pack has. A pack built before them
 * (until 2026-12-22) gives nothing to bend: its meshes stand as they did, the sign out of the picture.
 */
export class LiveBoard {
  private readonly rig: Rig;
  private readonly bends: Bend[] = [];
  private readonly loops: [node: string, clip: string][];
  private readonly clip: (name: string) => Clip | undefined;
  /** The gryphon's mesh, when the pack can seat it (`std:board` leaves it out of an older one). */
  private readonly gryphon: THREE.Mesh | undefined;
  private readonly acts = new GryphonActs();
  private drawn = -1;

  constructor(group: THREE.Group, inst: SecInstance, skin: (mesh: string) => Skin | undefined, clip: (name: string) => Clip | undefined) {
    this.clip = clip;
    this.loops = Object.entries(BOARD_LOOPS).filter(([node]) => inst.transforms.some((t) => t.path === node));
    const { transforms, at } = branches(inst, [...this.loops.map(([node]) => node), GRYPHON], (id) => skin(id) !== undefined);
    this.rig = new Rig({ transforms }, []);
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const node = inst.nodes.find((n) => n.path === mesh.name);
      const s = node?.bones && skin(node.mesh);
      if (node?.bones && s) this.bends.push(new Bend(mesh as THREE.Mesh, s, node.bones.map((t) => (t === null ? null : this.rig.world(at.get(t) ?? -1)))));
      // The prefab has it in flight over the camera: unseen until its clips seat it.
      if (mesh.name.startsWith(`${GRYPHON}/`)) {
        this.gryphon = mesh as THREE.Mesh;
        mesh.visible = false;
      }
    }
  }

  /** The table at `time` s of the game; until its clips have come, as the prefab has it. */
  update(time: number): void {
    if (this.bends.length === 0 || time === this.drawn) return;
    this.rig.rest();
    let came = true;
    for (const [node, name] of this.loops) {
      const c = this.clip(name);
      if (c) this.rig.play(c, node, time % c.length);
      else came = false;
    }
    if (this.gryphon) {
      const { clip, t } = this.acts.at(time);
      const c = this.clip(clip);
      // A bone the clip leaves alone is the prefab's (`writeDefaults`): what `rest` put there.
      if (c) this.rig.play(c, GRYPHON, t);
      else came = false;
      this.gryphon.visible = c !== undefined;
    }
    this.rig.place();
    for (const b of this.bends) b.place();
    this.drawn = came ? time : -1;
  }
}
