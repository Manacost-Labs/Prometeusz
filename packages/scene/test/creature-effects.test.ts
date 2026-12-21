// The effects that lie over a minion's portrait must leave the picture readable (docs/visual-audit.md, 4, 8 and 22).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeMaterial, type MatDef, type SceneMaterial, type TexRef } from '../src/render/materials.ts';

const ref = (url: string): TexRef => ({ url, scale: [1, 1], offset: [0, 0], clamp: [false, false] });
/** The material and the textures it asked for. */
function made(def: Omit<MatDef, 'queue'>): { mat: SceneMaterial; asked: string[] } {
  const asked: string[] = [];
  return { mat: makeMaterial({ queue: -1, ...def }, (r) => { asked.push(r.url); return new THREE.Texture(); }), asked };
}
const uniform = (mat: SceneMaterial, name: string): unknown => mat.uniforms[name]?.value;

describe('stealth: `FX_StealthDome`', () => {
  const { mat, asked } = made({
    name: 'FX_StealthDome', shader: 'Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll',
    tex: { _MainTex: ref('fog'), _MaskTex: ref('mask') },
    floats: { _Intensity: 1, _ModIntensity: 2, _MaskModIntensity: 1.6, _ScrollMaskX: -1.03, _ScrollMaskY: -2.08, _ScrollModX: 3.06, _ScrollModY: 1.63, _ScrollGMaskX: 0, _ScrollGMaskY: 0 },
    colors: { _Color: [1, 1, 1, 1] },
  });

  it('takes its opacity from the mask alone: the fog has no alpha, and there is no floor under it', () => {
    expect(asked).toEqual(['fog', 'mask']);
    expect(mat.userData.family).toBe('alpha');
    expect(mat.fragmentShader).toContain('clamp(dome * cloud * power.z * t.a, 0.0, 1.0)');
  });

  it("the still G is the dome, R and B move by the material's own speeds", () => {
    expect((uniform(mat, 'scrollG') as THREE.Vector2).toArray()).toEqual([0, 0]);
    expect((uniform(mat, 'scroll') as THREE.Vector4).toArray()).toEqual([-1.03, -2.08, 3.06, 1.63]);
    expect((uniform(mat, 'power') as THREE.Vector3).toArray()).toEqual([1, 2, 1.6]);
  });

  it('the simple tier keeps the dome: only the moving channels are left out', () => {
    const [before, moving = ''] = mat.fragmentShader.split('if (uSimple < 0.5)');
    expect(before).toContain('texture2D(map2, vUv1 + T * scrollG).g');
    expect(moving.split('}')[0]).toMatch(/\.r;.*\.b;/);
  });
});
