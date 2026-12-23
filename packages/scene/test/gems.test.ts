// The light of the gems (`Hero/Diffuse/DiffuseAlphaMaskScroller`): `_tint` colours the glow that runs over the gem and
// nothing else, `_Fade` is the light of the whole.
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { readFormulas } from '../src/render/formulas.ts';
import { gemOf, lightGem, type GemMaterial } from '../src/render/gems.ts';
import { makeMaterial, shared, type MatDef } from '../src/render/materials.ts';
import { lightCoins } from '../src/render/price.ts';

const GEM = 'Hero/Diffuse/DiffuseAlphaMaskScroller';
const slot = (url: string, clamp: readonly [boolean, boolean] = [false, false]) => ({ url, scale: [1, 1] as const, offset: [0, 0] as const, clamp });
/** `Gem_Mana_Blue`. */
const BLUE: MatDef = {
  name: 'Gem_Mana_Blue', shader: GEM, queue: -1, tex: { _MainTex: slot('gem', [true, true]), _ScrollingTex: slot('clouds') },
  floats: { _Intensity: 1, _LightingBlend: 0, _ScaleX: 1, _ScaleY: 1, _XSpeed: 5, _YSpeed: 0.2 },
  colors: { _Color: [0.627, 1, 0.984, 1], _Fade: [1, 1, 1, 1], _TintColor: [1, 1, 1, 1], _tint: [0.11, 0.41, 1, 1] },
};
const make = (d: MatDef, get: (s: { url: string }) => THREE.Texture = () => new THREE.Texture()): THREE.ShaderMaterial => makeMaterial(d, get);
const v4 = (m: THREE.ShaderMaterial, name: string): number[] => (m.uniforms[name]?.value as THREE.Vector4).toArray();
const byFormula = (): void => { readFormulas({ shaders: { [GEM]: { formula: { vertex: [], fragment: [] } } } }); };

afterEach(() => { readFormulas(null); });

describe('a gem', () => {
  it('runs its glow by `_XSpeed`, `_YSpeed` a twentieth of a second, in `_tint`; `_Fade` darkens it all', () => {
    byFormula();
    const asked: unknown[] = [];
    const m = make(BLUE, (s) => { asked.push(s); return new THREE.Texture(); });
    expect(v4(m, 'runs')).toEqual([1, 1, 0.25, 0.01]);
    expect(m.uniforms.time).toBe(shared.time);
    expect([v4(m, 'tintFx'), v4(m, 'fade')]).toEqual([[0.11, 0.41, 1, 1], [1, 1, 1, 1]]);
    const code = m.fragmentShader.replace(/\s+/g, ' ');
    expect(code).toContain('(t.rgb + 1.5 * s * tintFx.rgb * t.a * inten) * fade.rgb * tint2.rgb');
    // `_Color` is no property of the shader.
    expect(code.slice(code.indexOf('void main'))).not.toMatch(/\btint\b/);
    // The clouds are read with the gem's own wrap.
    expect(asked).toContainEqual(expect.objectContaining({ url: 'clouds', clamp: [true, true] }));
  });

  it('spent: its picture at `_Fade`, its glow out; the glow\'s own colour comes back with it', () => {
    byFormula();
    const m = make(BLUE);
    const g = gemOf(m) as GemMaterial;
    lightGem(g, 0.462745, 0);
    expect(v4(m, 'fade')).toEqual([0.462745, 0.462745, 0.462745, 1]);
    expect(v4(m, 'tintFx')).toEqual([0, 0, 0, 1]);
    lightGem(g, 1, 1);
    expect([v4(m, 'fade'), v4(m, 'tintFx')]).toEqual([[1, 1, 1, 1], [0.11, 0.41, 1, 1]]);
  });

  it('on a pack without the formula the same light comes from the program\'s own factors', () => {
    const m = make(BLUE);
    const g = gemOf(m) as GemMaterial;
    expect(g.read).toBe(false);
    lightGem(g, 0.5, 0.25);
    // The program multiplies the glow by both.
    expect(v4(m, 'tintFx')).toEqual([0.5, 0.5, 0.5, 1]);
    const glow = v4(m, 'tint2');
    [0.055, 0.205, 0.5].forEach((x, i) => { expect(glow[i]).toBeCloseTo(x); });
  });

  it('a price\'s coin is at its full light on either pack', () => {
    const coin = (): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), make({ ...BLUE, name: 'Gem_Mana_Coin' }));
      mesh.name = 'x/Gem_Mana';
      return mesh;
    };
    const old = coin();
    byFormula();
    const now = coin();
    lightCoins([old, now]);
    expect(v4(old.material as THREE.ShaderMaterial, 'tintFx')).toEqual([1, 1, 1, 1]);
    expect(v4(old.material as THREE.ShaderMaterial, 'tint2')).toEqual([0.11, 0.41, 1, 1]);
    expect(v4(now.material as THREE.ShaderMaterial, 'fade')).toEqual([1, 1, 1, 1]);
    expect(v4(now.material as THREE.ShaderMaterial, 'tintFx')).toEqual([0.11, 0.41, 1, 1]);
  });

  it('another program is no gem', () => {
    expect(gemOf(make({ ...BLUE, shader: 'Hero/Unlit_Transparent' }))).toBeNull();
    expect(gemOf(new THREE.MeshBasicMaterial())).toBeNull();
  });
});
