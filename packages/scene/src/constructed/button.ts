// The end turn button (`EndTurnButton`): one mesh with END TURN on its coloured face and ENEMY TURN on its grey one, turned
// over by the client's clips on `ButtonMesh`; green, with its green outline, while there is nothing left to do.
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { highlightMesh, partMeshes, type ActorContext, type Outline } from '../render/actors.ts';
import type { Template } from '../render/kit.ts';
import type { ActorFx, SceneMaterial } from '../render/materials.ts';
import { ORDER, Words } from '../screens/actors.ts';
import { sample, type Clip } from '../screens/clips.ts';
import { rootPoseAt } from './clip-pose.ts';
import { OBJECT_MS } from './objects.ts';
import { WAITING } from './recipes.ts';

/** The end turn button's words: over every part of the table, under the veil. */
const BUTTON_WORD_ORDER = 4_400_000;

/**
 * The two faces of the end turn button from its root (`ButtonMesh`, the grey one turned over and sunk by 0.33): the
 * height of the top, where its middle is seen (the camera stands to the left: the coloured dome shows its left bevel and
 * hides its right one) and the word's `m_Width`. `HALF`: half the width of either face.
 */
const BUTTON_FACE = { Mine: { y: 0.119, x: -0.008, width: 1 }, Theirs: { y: -0.176, x: 0, width: 1.06 } } as const;
const BUTTON_HALF = 0.651;
/** The share of the face a word may fill. The client's box is 0.91 of it (0.97 for ENEMY TURN) and the words fill the
 *  box, so they ran into the bevel (калибровка). */
const BUTTON_FILL = 0.84;

/**
 * A word's node laid on its face of the button, in the middle of what is seen of it, no wider than `BUTTON_FILL` of it.
 * The prefab's node hangs over the face, which moves the word right in our view.
 */
export function buttonWord(at: THREE.Matrix4 | undefined, side: keyof typeof BUTTON_FACE): THREE.Matrix4 | undefined {
  if (!at) return undefined;
  const face = BUTTON_FACE[side];
  const k = Math.min(1, (2 * BUTTON_HALF * BUTTON_FILL) / (face.width * new THREE.Vector3().setFromMatrixScale(at).x));
  return at.clone().scale(new THREE.Vector3(k, k, k)).setPosition(face.x, face.y, at.elements[14]);
}

/** The clips of `ButtonMesh`: pressed, over to the grey face (the same from the green one), back to ours, green. */
export const BUTTON_CLIPS = { press: 'ENDTURN_PRESSED', away: 'ENDTURN_WAITING', back: 'ENDTURN_YOUR_TURN', green: 'ENDTURN_NO_MORE_PLAYS' } as const;

const GREY = new THREE.Matrix4().compose(new THREE.Vector3(...WAITING.p), new THREE.Quaternion(...WAITING.r), new THREE.Vector3(1, 1, 1));

/** The button's own pose `turn` of its way (1 there) to the grey face (`used`) or back to ours, into `out`. */
export function buttonPose(clip: ((name: string) => Clip | undefined) | undefined, used: boolean, turn: number, out: THREE.Matrix4): THREE.Matrix4 {
  if (turn < 1) {
    const ms = Math.max(turn, 0) * (used ? OBJECT_MS.press + OBJECT_MS.away : OBJECT_MS.back);
    const press = used && ms < OBJECT_MS.press;
    const c = clip?.(press ? BUTTON_CLIPS.press : used ? BUTTON_CLIPS.away : BUTTON_CLIPS.back);
    if (c) return rootPoseAt(c, (used && !press ? ms - OBJECT_MS.press : ms) / 1000, out);
  }
  return used ? out.copy(GREY) : out.identity();
}

/** The green face is the lower half of the button's texture (`_MainTex.offset.y` of `ENDTURN_NO_MORE_PLAYS`). */
const GREEN = 0.5;

/**
 * The green outline's `_Intensity` as a share of its rest, `left` of its rise to come: the clip's curve, which was made
 * for an older plane of the button (`Highlight_Plane`) and ends at 1.7; today's `GreenHighlightPlane` has the same
 * colours at 1 (допущение: it rises the same way).
 */
export function greenGlow(clip: Clip | undefined, left: number): number {
  const c = clip?.curves.find((x) => x.attr?.endsWith('_Intensity') === true && x.path === 'Highlight_Plane' && !/Color|Mote|Flare/.test(x.attr));
  if (!clip || !c || left <= 0) return 1;
  return (sample(c.keys, (1 - left) * clip.length)[0] ?? 0) / (sample(c.keys, clip.length)[0] ?? 1);
}

export class EndTurnButton {
  readonly group = new THREE.Group();
  private readonly grey = new THREE.Group();
  private readonly frame: THREE.Matrix4;
  private readonly back: THREE.Matrix4;
  private readonly greyBack: THREE.Matrix4;
  private readonly pose = new THREE.Matrix4();
  private readonly faces: { material: THREE.ShaderMaterial; y: number }[] = [];
  private readonly glow: { outline: Outline; intensity: { value: number }; rest: number } | null;
  private readonly words: { w: Words; key: string; grey: boolean }[] = [];
  private readonly ctx: ActorContext;

  constructor(t: Template, ctx: ActorContext, fx: ActorFx, mats: SceneMaterial[], owned: { dispose(): void }[]) {
    this.ctx = ctx;
    this.frame = t.anchors.Frame ?? new THREE.Matrix4();
    this.back = this.frame.clone().invert();
    this.greyBack = this.place(GREY, new THREE.Matrix4()).invert();
    this.group.matrixAutoUpdate = this.grey.matrixAutoUpdate = false;
    const plane = t.parts.find((p) => p.name.endsWith('/GreenHighlightPlane'));
    for (const m of partMeshes(t.parts.filter((p) => p !== plane), ctx, fx, mats, [])) {
      this.group.add(m);
      const material = m instanceof THREE.Mesh ? (m.material as unknown) : null;
      const st = material instanceof THREE.ShaderMaterial ? material.uniforms.st0?.value as unknown : null;
      if (material instanceof THREE.ShaderMaterial && st instanceof THREE.Vector4) this.faces.push({ material, y: st.w });
    }
    this.glow = plane ? this.outline(plane, fx, owned) : null;
    this.group.add(this.grey);
    // The words are the table's: a screen's veil darkens them with the button.
    for (const [side, key] of [['Mine', 'endTurn.end'], ['Theirs', 'endTurn.enemy']] as const) {
      const at = buttonWord(t.anchors[side], side);
      if (!at) continue;
      const w = new Words(at, fx);
      w.mesh.renderOrder += BUTTON_WORD_ORDER - ORDER.text;
      (side === 'Mine' ? this.group : this.grey).add(w.mesh);
      owned.push(w);
      this.words.push({ w, key, grey: side === 'Theirs' });
    }
  }

  private outline(plane: Template['parts'][number], fx: ActorFx, owned: { dispose(): void }[]): EndTurnButton['glow'] {
    const def = plane.mats[0];
    const mat = def && this.ctx.kit.section?.materials.find((m) => m.name === def.name && m.shader === def.shader);
    const mask = def?.tex._MainTex ? this.ctx.tex(def.tex._MainTex) : null;
    if (!mat || !mask) return null;
    const outline = highlightMesh(this.group, fx, owned, this.ctx, mat, { plane, mask });
    const intensity = (outline.mesh.material as THREE.ShaderMaterial).uniforms.inten as { value: number };
    outline.strength.value = 1;
    return { outline, intensity, rest: intensity.value };
  }

  /** The button's pose as a move of what the prefab's rest pose has drawn. */
  private place(pose: THREE.Matrix4, out: THREE.Matrix4): THREE.Matrix4 {
    return out.copy(this.frame).multiply(pose).multiply(this.back);
  }

  draw(o: Obj): void {
    this.place(buttonPose(this.ctx.clip, o.used, o.usedTurn, this.pose), this.group.matrix);
    this.grey.matrix.copy(this.greyBack);
    this.group.matrixWorldNeedsUpdate = true;
    const green = o.rank > 0;
    for (const f of this.faces) (f.material.uniforms.st0?.value as THREE.Vector4).w = f.y + (green ? GREEN : 0);
    if (this.glow) {
      this.glow.outline.mesh.visible = green && !o.used;
      this.glow.intensity.value = this.glow.rest * greenGlow(this.ctx.clip?.(BUTTON_CLIPS.green), o.hurt);
    }
    // The word of the face that is up.
    const up = this.group.matrix.elements[5] > 0;
    for (const { w, key, grey } of this.words) w.set(this.ctx, key, grey !== up);
  }
}
