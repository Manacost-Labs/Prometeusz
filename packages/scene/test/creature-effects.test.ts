// The effects that lie over a minion's portrait must leave the picture readable (docs/visual-audit.md, 4, 8 and 22).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeMaterial, SHIELD, type MatDef, type SceneMaterial, type TexRef } from '../src/render/materials.ts';
import { sectionKit, spellPose, type FsmDoc, type SecInstance, type SecScene } from '../src/render/section.ts';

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

describe('silence: `RingNox1`', () => {
  const material = (alpha: number): SceneMaterial => made({
    name: 'RingNox1', shader: 'Hero/Particle/Particle Additive Rotate UV', tex: { _MainTex: ref('runes') },
    floats: { _InitRot: 0, _RotSpeed: 6, _LightingBlend: 0 }, colors: { _Color: [0.99, 0.23, 0.5, alpha] },
  }).mat;

  it("adds its runes by the texture's alpha and the ends' vertex colour, never a solid band", () => {
    const mat = material(0.5);
    expect(mat.userData.family).toBe('additive');
    expect([mat.transparent, mat.depthWrite, mat.blendSrc, mat.blendDst]).toEqual([true, false, THREE.SrcAlphaFactor, THREE.OneFactor]);
    expect(mat.fragmentShader).toContain('vCol * tint * 2.0');
    expect(mat.fragmentShader).toContain('o.a * uFade');
  });

  it("turns by the client's clock (seconds / 20), still in the simple tier", () => {
    const mat = material(0.5);
    expect((uniform(mat, 'spin') as THREE.Vector2).toArray()).toEqual([0, 6 * 0.05]);
    expect(mat.fragmentShader).toContain('uSimple > 0.5 ? 0.0 : spin.y * time');
  });
});

describe("a spell's opacity from its FSM", () => {
  const rings = 'Silence/RingHalfFade1';
  const spell: SecInstance = { transforms: [], nodes: [], fsm: ['silence'] };
  const fade = (m_Alpha: number, enabled = true) => ({ action: 'iTweenFadeToAction', enabled, params: { gameObject: { node: rings }, m_Alpha } });
  const doc = (states: { name: string; actions: ReturnType<typeof fade>[] }[]): FsmDoc => ({
    fsms: { silence: { states, global: [{ event: 'Death', to: 'Gone' }, { event: 'Birth', to: 'Idle' }] } },
  });

  it('is what the state of its `Birth` event fades to, not its death', () => {
    expect(spellPose(spell, doc([{ name: 'Gone', actions: [fade(0)] }, { name: 'Idle', actions: [fade(0.5)] }])).alpha).toEqual({ [rings]: 0.5 });
  });

  it('is the material’s own without such an action', () => {
    expect(spellPose(spell, doc([{ name: 'Gone', actions: [fade(0)] }, { name: 'Idle', actions: [fade(0.5, false)] }])).alpha).toEqual({});
    expect(spellPose(spell, null).alpha).toEqual({});
  });
});

describe('the silence of the section', () => {
  it("draws its rings in the FSM's opacity: 0 in the prefab's material, which stays as it is for others", async () => {
    const at = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
    const path = 'Card_Play_Ally_Silence/GameObjectContainer/RingHalfFade1';
    const table: SecInstance = { transforms: [{ path: 'Board', parent: -1, ...at }], nodes: [] };
    const scene: SecScene = {
      boards: { tavern: table, combat: table }, actors: {},
      spells: {
        'std.silence': {
          transforms: [{ path: 'Card_Play_Ally_Silence', parent: -1, ...at }, { path, parent: 0, ...at }],
          nodes: [{ path, t: 1, mesh: 'ring', mats: ['nox'], m: [], visible: true }], fsm: ['silence'],
        },
      },
      meshes: [{ id: 'ring', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'ring.bin' }],
      materials: [{ id: 'nox', name: 'RingNox1', shader: 'Hero/Particle/Particle Additive Rotate UV', queue: -1, tex: {}, floats: {}, colors: { _Color: [0.99, 0.23, 0.5, 0] } }],
      textures: [],
    };
    const fsm: FsmDoc = {
      fsms: { silence: { global: [{ event: 'Birth', to: 'Idle' }], states: [{ name: 'Idle', actions: [{ action: 'iTweenFadeToAction', enabled: true, params: { gameObject: { node: path }, m_Alpha: 0.5 } }] }] } },
    };
    const kit = await sectionKit(scene, fsm, 'http://localhost/b/', () => Promise.resolve(new ArrayBuffer(48)), ['silence']);
    expect(kit.templates.silence?.parts.map((p) => p.mats[0]?.colors._Color)).toEqual([[0.99, 0.23, 0.5, 0.5]]);
    expect(kit.poolMaterial?.('nox')?.colors._Color).toEqual([0.99, 0.23, 0.5, 0]);
  });
});

describe('the divine shield at rest: `FX_DivineSheildCard1` / `2`', () => {
  const veil = (name: string): string => made({ name, shader: 'Hero/Unlit/Unlit_TransparentColor', tex: { _MainTex: ref('bubble') }, floats: {}, colors: { _Color: [1, 1, 1, 0.549] } }).mat.fragmentShader;
  const sparks = (name: string): string => made({
    name, shader: 'Hero/AddMultiply/AddMultiplyFXScrolling', tex: { _MainTex: ref('mask'), _FxTex: ref('clouds') }, floats: { _Intensity: 2.44, _FxIntensity: 1 }, colors: {},
  }).mat.fragmentShader;

  it('is thinned inside its edge alone: the edge keeps its own strength, nothing is ever stronger', () => {
    const thin = (a: number): number => a * Math.min(a / SHIELD.rim, 1);
    for (const edge of [SHIELD.rim, 0.95, 1]) expect(thin(edge)).toBe(edge);
    expect(thin(0.46) / 0.46).toBeCloseTo(0.53, 2);
    expect(veil(SHIELD.veil)).toContain('c.a *= min(c.a / 0.86, 1.0);');
    expect(sparks(SHIELD.sparks)).toContain('b.rgb *= min(b.rgb / 0.86, vec3(1.0));');
  });

  it("the simple tier dims the sparks by the clouds' mean, not at all by the texture it leaves out", () => {
    expect(sparks(SHIELD.sparks)).toContain(': vec4(0.34);');
  });

  it('no other effect of the same programs changes (the damage splat, the enraged glow)', () => {
    expect(veil('BloodSplatB')).not.toContain('min(');
    expect(sparks('GenFX_EnrageLayer1')).not.toContain('min(');
    expect(sparks('GenFX_EnrageLayer1')).toContain(': vec4(1.0);');
  });
});
