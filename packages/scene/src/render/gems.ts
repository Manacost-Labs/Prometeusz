// The light of a gem (`Hero/Diffuse/DiffuseAlphaMaskScroller`: crystals, coins, prices), set by our code as the client's
// clips set it: `_Fade` darkens the whole gem, `_tint` colours the glow that runs over it (fidelity.md 46).
import * as THREE from 'three';

/** A gem's two factors on its material and the glow's own colour. */
export interface GemMaterial {
  whole: THREE.Vector4;
  glow: THREE.Vector4;
  tint: readonly number[];
  /** The program is the formula's: `_Fade` darkens the glow with the rest. */
  read: boolean;
}

/** The gem's factors of a material; null for another program. */
export function gemOf(mat: unknown): GemMaterial | null {
  if (!(mat instanceof THREE.ShaderMaterial)) return null;
  const { fade, tint2, tintFx } = mat.uniforms;
  const a: unknown = fade?.value, b: unknown = tint2?.value, c: unknown = tintFx?.value;
  if (!(c instanceof THREE.Vector4)) return null;
  if (a instanceof THREE.Vector4) return { whole: a, glow: c, tint: c.toArray(), read: true };
  // A pack without the formula: the program multiplies picture and glow by `_tint`, so its factors are given the sum.
  return b instanceof THREE.Vector4 ? { whole: c, glow: b, tint: c.toArray(), read: false } : null;
}

/** The gem at `fade` of its light, its glow at `glow` of its own colour. */
export function lightGem(g: GemMaterial, fade: number, glow: number): void {
  const k = g.read ? glow : glow / fade;
  g.whole.set(fade, fade, fade, 1);
  g.glow.set((g.tint[0] ?? 0) * k, (g.tint[1] ?? 0) * k, (g.tint[2] ?? 0) * k, 1);
}
