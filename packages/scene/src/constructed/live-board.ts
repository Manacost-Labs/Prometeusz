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
  private readonly skin: Skin;
  private readonly bones: readonly (THREE.Matrix4 | null)[];
  private readonly geometry: THREE.BufferGeometry;
  private readonly at: THREE.Vector3[];
  private readonly up: THREE.Vector3[];
  private readonly bind: THREE.Matrix4[];
  private readonly moved: THREE.Matrix4[];
  private readonly p = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(mesh: THREE.Mesh, skin: Skin, bones: readonly (THREE.Matrix4 | null)[]) {
    this.skin = skin;
    this.bones = bones;
    this.geometry = mesh.geometry = mesh.geometry.clone();
    // Its vertices go where the bones do, the node's own place is not used.
    mesh.matrix.identity();
    mesh.matrixWorldNeedsUpdate = true;
    mesh.frustumCulled = false;
    const list = (name: string): THREE.Vector3[] => {
      const a = this.geometry.getAttribute(name);
      return Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a, i));
    };
    this.at = list('position');
    this.up = list('normal');
    this.bind = skin.bind.map((m) => new THREE.Matrix4().fromArray(m));
    this.moved = skin.bind.map(() => new THREE.Matrix4());
  }

  place(): void {
    this.moved.forEach((m, i) => {
      const bone = this.bones[i];
      if (bone) m.multiplyMatrices(bone, this.bind[i] as THREE.Matrix4);
    });
    const position = this.geometry.getAttribute('position'), normal = this.geometry.getAttribute('normal');
    this.at.forEach((at, i) => {
      this.p.set(0, 0, 0);
      this.n.set(0, 0, 0);
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        const share = this.skin.weights[k] ?? 0;
        const m = this.moved[this.skin.joints[k] ?? -1];
        if (share === 0 || !m) continue;
        this.p.addScaledVector(this.v.copy(at).applyMatrix4(m), share);
        this.n.addScaledVector(this.v.copy(this.up[i] as THREE.Vector3).transformDirection(m), share);
      }
      position.setXYZ(i, this.p.x, this.p.y, this.p.z);
      this.n.normalize();
      normal.setXYZ(i, this.n.x, this.n.y, this.n.z);
    });
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }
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
    this.rig = new Rig(inst, []);
    this.loops = Object.entries(BOARD_LOOPS).filter(([node]) => inst.transforms.some((t) => t.path === node));
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const node = inst.nodes.find((n) => n.path === mesh.name);
      const s = node?.bones && skin(node.mesh);
      if (node?.bones && s) this.bends.push(new Bend(mesh as THREE.Mesh, s, node.bones.map((t) => (t === null ? null : this.rig.world(t)))));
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
