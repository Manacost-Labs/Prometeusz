// "Secret!" on the banner of a secret that goes off (docs/fidelity.md 9): the three `UberText` of `Secret_Banner_<Class>`
// (`Root/UberText/Bottom`, `Middle`, `Top`: a dark rim, an outline and the letters, one over another), each a picture of the
// pack (`text.strings` `secret.*`). They ride on the prefab's nodes, so they grow, turn and go with its banner.
import * as THREE from 'three';
import { picture } from '../screens/actors.ts';
import type { EffectMeshes } from './meshes.ts';

/** A picture of a string and its size at its node. */
export interface WordPicture { readonly texture: THREE.Texture; readonly size: readonly [number, number] }

const LAYERS = ['bottom', 'middle', 'top'] as const;
export const SECRET_WORDS: readonly string[] = LAYERS.map((l) => `secret.${l}`);
export const isSecretBanner = (effect: string): boolean => effect.startsWith('std.secret.banner.');

/** Puts the words on the banner's meshes; null without a picture of them (an older pack). */
export function labelSecret(meshes: EffectMeshes, words: (key: string) => WordPicture | null): { dispose(): void } | null {
  const made: { dispose(): void }[] = [];
  for (const layer of LAYERS) {
    const pic = words(`secret.${layer}`);
    if (!pic) continue;
    const mat = picture(new THREE.Color(1, 1, 1), { value: 1 }, false);
    (mat.uniforms.map as THREE.IUniform).value = pic.texture;
    const geo = new THREE.PlaneGeometry(pic.size[0], pic.size[1]);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `secret.${layer}`;
    const width = (): number => (pic.texture.image as { width?: number } | null | undefined)?.width ?? 0;
    meshes.ride(`Root/UberText/${layer.charAt(0).toUpperCase()}${layer.slice(1)}`, 'Root/Secret_Banner', mesh, () => width() > 0);
    made.push(geo, mat);
  }
  return made.length > 0 ? { dispose: () => { for (const d of made) d.dispose(); } } : null;
}
