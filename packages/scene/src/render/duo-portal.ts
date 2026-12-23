// The Duos portal (`BaconFX_Duos_DeckPortal`) as its FSM draws it: blue at rest, green while a card goes to the partner,
// with the cone that draws the card in (docs/duos.md "The portal").
import * as THREE from 'three';
import { easeOf } from '../fx/node-ops.ts';
import type { Obj } from '../model.ts';
import { DETAIL_MS, played } from './details.ts';

/** `blueColor` and `greenColor` of the FSM, on the rim, the rays and the light it casts. */
const BLUE = [0, 0.835294, 1] as const;
const GREEN = [0.215686, 1, 0.117647] as const;
const TINTED: ReadonlySet<string> = new Set(['Mesh_Duos_PortalExterior', 'Mesh_Duos_PortalTransition', 'Mesh_Rays', 'Mesh_CastLight']);
/** `colorTweenTime` (the picture's `_ColorAdd` too, and the cone's coming and going), `scaleTime`, s; `Root`'s scale in both states. */
const COLOR_S = 0.2;
const SCALE_S = 0.4;
const SCALE = { blue: 1, green: 1.1 } as const;
const PICTURE_ADD = 0.1;
/** iTween's `easeOutCirc`. */
const OUT_CIRC = 19;
/** The scale the prefab was saved with: the first state sets its own. */
const SAVED = 1.1;

/** How green the portal is `t` s into a pass whose card is in at `card` s: by its colour, its size and the cone. */
export function portalAt(t: number, card: number): { green: number; scale: number } {
  const back = t - card;
  const share = (s: number): number => (back < 0 ? Math.min(1, t / s) : 1 - Math.min(1, back / s));
  const size = back < 0 ? easeOf(OUT_CIRC, Math.min(1, t / SCALE_S)) : 1 - easeOf(OUT_CIRC, Math.min(1, back / SCALE_S));
  return { green: share(COLOR_S), scale: SCALE.blue + (SCALE.green - SCALE.blue) * size };
}

const GROW = new THREE.Matrix4();

export class DuoPortal {
  private readonly meshes: { mesh: THREE.Mesh; at: THREE.Matrix4; name: string; u: Record<string, THREE.IUniform> }[] = [];
  private readonly root: THREE.Matrix4;
  private readonly back: THREE.Matrix4;
  /** The prefab's picture, for a partner the file does not name. */
  private plasma: THREE.Texture | null = null;

  /** `root`: the node `Root` of the prefab, its own scale left out. */
  constructor(group: THREE.Group, root: THREE.Matrix4) {
    this.root = root;
    this.back = root.clone().invert();
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.ShaderMaterial)) continue;
      const name = mesh.name.split('/').pop() ?? '';
      const u = mesh.material.uniforms;
      if (name === 'Mesh_Duos_PortalInterior') this.plasma = u.cMap?.value as THREE.Texture | null ?? null;
      this.meshes.push({ mesh: mesh as THREE.Mesh, at: mesh.matrix.clone(), name, u });
    }
  }

  draw(o: Obj, picture: THREE.Texture | null, probe: boolean): void {
    const { green, scale } = portalAt(played(o.passTurn, DETAIL_MS.pass.on), DETAIL_MS.pass.card / 1000);
    const k = scale / SAVED;
    const grown = GROW.makeScale(k, k, k).premultiply(this.root).multiply(this.back);
    for (const { mesh, at, name, u } of this.meshes) {
      mesh.matrix.multiplyMatrices(grown, at);
      mesh.matrixWorldNeedsUpdate = true;
      if (TINTED.has(name)) (u.cTint?.value as THREE.Vector4 | undefined)?.set(mix(0, green), mix(1, green), mix(2, green), 1);
      else if (name === 'Mesh_IntakeCone') {
        mesh.visible = green > 0 || probe;
        if (u.cAlpha) u.cAlpha.value = green;
      } else if (name === 'Mesh_Duos_PortalInterior') {
        if (u.cAdd) u.cAdd.value = PICTURE_ADD * green;
        if (u.cMap) u.cMap.value = picture ?? this.plasma;
      }
    }
  }
}

const mix = (i: 0 | 1 | 2, green: number): number => BLUE[i] + (GREEN[i] - BLUE[i]) * green;
