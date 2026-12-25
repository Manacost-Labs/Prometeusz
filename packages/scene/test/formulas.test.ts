import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { byFormula, hasFormula, readFormulas } from '../src/render/formulas.ts';
import { makeMaterial, shared, type MatDef } from '../src/render/materials.ts';
import { readPack } from '../src/pack.ts';
import { setFloat } from '../src/render/rig.ts';
import { sectionMaterials, type SecScene } from '../src/render/section.ts';
import { packFile } from './pack-data.ts';

const SELF = 'Hero/Self-Illumin_Diffuse';
const TURN = 'Hero/AddMultiply/AddMultiplyFXRotation';
const INNER = 'Hero/Additive/AdditiveFresnelScrollInverse';
const MIST = 'Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll', COMET = 'Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision', RING = 'Hero/Particle/Particle Additive Rotate UV';
const BAR = 'Custom/FX/FX_XPBar', ARMOR = 'Custom/BaconLeaderboardArmor', GEM = 'Hero/Diffuse/DiffuseAlphaMaskScroller';
const METAL = 'Custom/Card/UnlitTextureReflection', GLASS = 'Hero/Particle/Particles_Transparent', POWER = 'Hero/Diffuse/DiffuseReflection', RUNE = 'Hero/Unlit/Unlit_Transparent_Desaturate';
const NEW = [
  'Custom/Card/Unlit_2Texture2uv', 'Hero/Unlit/Unlit_2Texture2uv', SELF, 'Hero/Additive/Additive', 'Hero/Additive/AdditiveFresnelScroll',
  'Hero/Particle/Particles_Transparent_ColorAsAlpha', 'Hero/FX_Wind_Diffuse', 'FX/CommonFX', TURN, INNER, MIST, COMET, RING, BAR, ARMOR, GEM, METAL, GLASS, POWER, RUNE,
];
const doc = (names: readonly string[]): unknown => ({ shaders: Object.fromEntries(names.map((n) => [n, { formula: { vertex: [], fragment: [] } }])) });
const slot = (url: string) => ({ url, scale: [1, 1] as const, offset: [0, 0] as const, clamp: [false, false] as const });
const def = (shader: string, o: Partial<MatDef> = {}): MatDef => ({ name: 'M', shader, queue: -1, tex: { _MainTex: slot('main') }, floats: {}, colors: {}, ...o });
const make = (d: MatDef): THREE.ShaderMaterial => makeMaterial(d, () => new THREE.Texture());
const value = (m: THREE.ShaderMaterial, name: string): unknown => m.uniforms[name]?.value;
const flat = (code: string): string => code.replace(/\s+/g, ' ');

afterEach(() => { readFormulas(null); });

describe('the shaders\' formulas (scene/shaders.json)', () => {
  it('are drawn only when the pack has them: without, the look of an older pack', () => {
    const looks = (): string[] => NEW.map((s) => { const m = make(def(s)); return m.vertexShader + m.fragmentShader; });
    const before = looks();
    // The old pack's file has formulas of other shaders.
    readFormulas(doc(['Hero/AddMultiply/AddMultiply', 'Hero/Additive/AdditivePower']));
    expect(looks()).toEqual(before);
    readFormulas({ shaders: { [SELF]: { formula: null }, x: null } });
    expect(hasFormula(SELF)).toBe(false);
    readFormulas(doc(NEW));
    looks().forEach((now, i) => { expect(now, NEW[i]).not.toBe(before[i]); });
    readFormulas(null);
    expect(looks()).toEqual(before);
  });

  it('the pack names the file', () => {
    const scene = (extra: object) => readPack('http://host/p/', { scene: { file: 'scene/scene.json', ...extra } }, 'http://host/').scene;
    expect(scene({ shaders: { file: 'scene/shaders.json' } })).toMatchObject({ shaders: 'http://host/p/scene/shaders.json' });
    expect(scene({})).toMatchObject({ shaders: null });
  });

  it('a shadow whose pass culls back faces is not drawn from below: the back of a golden hero power lies under its own', () => {
    const [shadow, both] = ['Hero/Multiply/Multiply', 'Hero/Particle/Particle Multiply'] as const;
    expect(make(def(shadow)).side).toBe(THREE.DoubleSide);
    readFormulas({ shaders: { [shadow]: { drawn: 0, passes: [{ cull: 'Back' }] }, [both]: { drawn: 0, passes: [{ cull: 'Off' }] } } });
    expect(make(def(shadow)).side).toBe(THREE.FrontSide);
    expect(make(def(both)).side).toBe(THREE.DoubleSide);
  });

  it('the gems glow by themselves over their light', () => {
    readFormulas(doc([SELF]));
    const m = make(def(SELF, { colors: { _Color: [0.75, 0.75, 0.75, 1] } }));
    expect(m.fragmentShader).toContain('c * (lit(vN) + pointL + own)');
    expect(m.fragmentShader).toContain('own = mix(vec3(1.0), ambient, lightBlend)');
    expect((value(m, 'tint') as THREE.Vector4).x).toBe(0.75);
    expect(m.transparent).toBe(false);
  });

  it('the shine of a golden frame crosses it twenty times as fast as the older look had it', () => {
    const o = { tex: { _MainTex: slot('main'), _SpecTex: slot('spec'), _ReflTex: slot('around') }, floats: { _ReflectionIntensity: 1.5, _ReflectionRotation: 0.2 } };
    const old = make(def(METAL, o));
    expect([value(old, 'reflRot'), old.fragmentShader.includes('time * reflRot * 0.01')]).toEqual([0.2, true]);
    readFormulas(doc([METAL]));
    const m = make(def(METAL, o));
    expect(value(m, 'reflV')).toBeCloseTo(0.04);
    expect(value(m, 'reflI')).toBe(1.5);
    expect(m.uniforms.time).toBe(shared.time);
    expect(flat(m.fragmentShader)).toContain('0.14 * (vec2(vW.x, -vW.z) - 0.3 * vUv.x * vec2(vBent.x, -vBent.z)) + time * reflV');
    expect(m.fragmentShader).toContain('c + 0.5 * reflI * texture2D(map2, vUv).rgb * texture2D(map3, at).rgb, 0.0, 1.0)');
    // The normal as the node's matrix gives it, its scale kept.
    expect(m.vertexShader).toContain('vBent = mat3(modelMatrix) * normal;');
    expect([m.transparent, m.depthWrite, m.side]).toEqual([false, true, THREE.FrontSide]);
    // An empty slot is white: a frame without both shines evenly.
    expect(make(def(METAL)).fragmentShader).toContain('c + 0.5 * reflI, 0.0, 1.0)');
  });

  it('a golden hero power shines in its own colour, lit with its picture', () => {
    readFormulas(doc([POWER]));
    const m = make(def(POWER, {
      tex: { _MainTex: { ...slot('main'), scale: [2, 2] }, _SpecTex: slot('spec'), _ReflTex: slot('around') },
      floats: { _ReflectionIntensity: 1, _ReflectionRotation: 0.1 }, colors: { _ReflectionColor: [0.588, 0.498, 0.247, 1], _Color: [0.9, 0.9, 0.9, 1] },
    }));
    expect(value(m, 'reflV')).toBeCloseTo(0.01);
    expect((value(m, 'reflC') as THREE.Vector4).toArray()).toEqual([0.588, 0.498, 0.247, 1]);
    // Lit unless the material says otherwise; the texture's scale is not read.
    expect(value(m, 'lightBlend')).toBe(1);
    expect((value(m, 'st0') as THREE.Vector4).toArray()).toEqual([1, 1, 0, 0]);
    expect(m.vertexShader).toContain('vBend = uv1x.x;');
    expect(flat(m.fragmentShader)).toContain('0.14 * (vec2(vW.x, -vW.z) - 0.3 * vBend * vec2(vN.x, -vN.z)) + time * reflV');
    expect(m.fragmentShader).toContain('shine = reflI * reflC.rgb * texture2D(map2, vUv).rgb * texture2D(map3, at).rgb');
    expect(m.fragmentShader).toContain('mix(c, (c + shine) * tint.rgb * lit(vN), lightBlend)');
    expect([m.transparent, m.depthWrite, m.side]).toEqual([false, true, THREE.FrontSide]);
  });

  it('a greyed rune: its colour is what the material tints it with', () => {
    readFormulas(doc([RUNE]));
    const m = make(def(RUNE, { floats: { _Desaturate: 0.9, _Contrast: 0.2 }, colors: { _Color: [1, 0.2, 0.2, 0.8] } }));
    expect((value(m, 'grey') as THREE.Vector3).toArray()).toEqual([0.9, 0.2, 0.5]);
    expect([value(m, 'inten'), (value(m, 'tint') as THREE.Vector4).w]).toEqual([1, 0.8]);
    expect(m.fragmentShader).toContain('mix(c, vec3(grey.z), grey.y) * k.rgb');
    expect([m.blendSrc, m.blendDst, m.depthWrite, m.side]).toEqual([THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor, false, THREE.FrontSide]);
    // Grey unless the material says otherwise.
    expect((value(make(def(RUNE)), 'grey') as THREE.Vector3).toArray()).toEqual([1, 0, 0.5]);
  });

  it('the dormant glass: the intensity brightens the colour and does not thicken it', () => {
    readFormulas(doc([GLASS]));
    const m = make(def(GLASS, { floats: { _Intensity: 1.4, _Alpha: 0.5, _LightingBlend: 1 }, colors: { _TintColor: [0.5, 0.4, 0.3, 0.6], _Color: [9, 9, 9, 9] } }));
    expect((value(m, 'tint2') as THREE.Vector4).toArray()).toEqual([0.5, 0.4, 0.3, 0.3]);
    expect(value(m, 'inten')).toBeCloseTo(2.8);
    expect(flat(m.fragmentShader)).toContain('t.rgb *= inten * (vec3(1.0) + lightBlend * (ambient - vec3(1.0)))');
    expect(m.fragmentShader).toContain('clamp(2.0 * t.a, 0.0, 1.0) * uFade');
    expect([m.blendSrc, m.blendDst, m.depthWrite, m.side]).toEqual([THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor, false, THREE.DoubleSide]);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    setFloat(mesh, '_Alpha', 0.25);
    setFloat(mesh, '_Intensity', 0.7);
    expect([(value(m, 'tint2') as THREE.Vector4).w, value(m, 'inten')]).toEqual([0.15, 1.4]);
  });

  it('the rope burns by the place of its mask: the clip and the code set it, not the clock', () => {
    const WICK = 'Hero/MaskUV2PanUV1Alpha', COIL = 'Obsolete/Pegasus/DiffuseMaskUV2PanAlpha';
    readFormulas(doc([WICK, COIL]));
    const o = { tex: { _Diffuse: { ...slot('rope'), scale: [10, 2] as const, offset: [0, 0.2] as const }, _Mask: slot('mask') }, floats: { _Xamount: -1.5, _Amount: 1, _LightingBlend: 1, _XSpeed: -150 }, colors: { _Color: [0.36, 0.36, 0.36, 1] } };
    const wick = make(def(WICK, o)), coil = make(def(COIL, o));
    for (const m of [wick, coil]) {
      expect(value(m, 'burn')).toBe(-1.5);
      expect([m.transparent, m.depthWrite]).toEqual([true, false]);
      setFloat(new THREE.Mesh(new THREE.BufferGeometry(), m), '_Xamount', 0.42);
      expect(value(m, 'burn')).toBe(0.42);
    }
    expect((value(wick, 'st0') as THREE.Vector4).toArray()).toEqual([10, 2, 0, 0.2]);
    expect(wick.fragmentShader).toContain('2.0 * vUv1 + vec2(burn, 0.0)');
    expect(wick.side).toBe(THREE.DoubleSide);
    // The coil reads neither scale, and hides its back faces.
    expect((value(coil, 'st0') as THREE.Vector4).toArray()).toEqual([1, 1, 0, 0]);
    expect(coil.side).toBe(THREE.FrontSide);
  });

  it('the second texture darkens the first by its alpha; a card\'s cannot brighten it', () => {
    readFormulas(doc(NEW));
    const both = { tex: { _MainTex: slot('main'), _SecondTex: { ...slot('two'), scale: [2, 3] as const, offset: [0.1, 0.2] as const } }, colors: { _SecondTint: [0.57, 0.56, 0.55, 0.78] }, floats: { _BlendIntensity: 2 } };
    const card = make(def('Custom/Card/Unlit_2Texture2uv', both));
    expect(card.fragmentShader).toContain('min(c, (c + 0.15) * k)');
    expect((value(card, 'st1') as THREE.Vector4).toArray()).toEqual([2, 3, 0.1, 0.2]);
    expect((value(card, 'secondTint') as THREE.Vector4).toArray()).toEqual([0.57, 0.56, 0.55, 0.78]);
    // `_Color` left out is the property's default.
    expect((value(card, 'tint') as THREE.Vector4).toArray()).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(make(def('Hero/Unlit/Unlit_2Texture2uv', both)).fragmentShader).toContain('fx(c * k)');
    // The quest's text tray has no second texture: white, not black.
    expect(make(def('Custom/Card/Unlit_2Texture2uv')).fragmentShader).not.toContain('texture2D(map2');
  });

  it('the plain glow adds its texture times twice `_TintColor`, by its alpha too', () => {
    readFormulas(doc(NEW));
    const m = make(def('Hero/Additive/Additive', { colors: { _Color: [9, 9, 9, 9] } }));
    expect(m.fragmentShader).toContain('2.0 * vCol * tint2');
    expect((value(m, 'tint2') as THREE.Vector4).toArray()).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect([m.blendSrc, m.blendDst]).toEqual([THREE.SrcAlphaFactor, THREE.OneFactor]);
  });

  it('a reborn minion\'s shards glow where they face the camera; the scroll is a place', () => {
    readFormulas(doc(NEW));
    const m = make(def('Hero/Additive/AdditiveFresnelScroll', {
      floats: { _Intensity: 0, _UScroll: 2, _VScroll: 3, _FresnelWidth: 1, _FresnelAlpha: 2, _FresnelIntensity: 3 },
      colors: { _Color: [0.02, 0.64, 0.73, 1], _FresnelColor: [0, 0.73, 0.83, 1] },
    }));
    expect([value(m, 'inten'), value(m, 'place'), value(m, 'placeV')]).toEqual([0, 2, 3]);
    expect((value(m, 'rim') as THREE.Vector3).toArray()).toEqual([1, 2, 3]);
    expect(m.vertexShader).toContain('(uv + vec2(place, placeV)) * st0.xy');
    expect(m.vertexShader).toContain('0.5 * smoothstep(');
    // The clock does not move it.
    expect(flat(m.vertexShader + (m.fragmentShader.split('uniform sampler2D map')[1] ?? ''))).not.toMatch(/\btime\b/);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    setFloat(mesh, '_Intensity', 0.8);
    expect(value(m, 'inten')).toBe(0.8);
  });

  it('the dome of elusive keeps its look: by the formula it blackens the portrait', () => {
    const dome = (): string => ['FX_UntargetableDome', 'GenFX_UntargetableDome_Diamond', 'FX_Battlecry_Glow'].map((name) => make(def(TURN, { name })).fragmentShader).join('|');
    const before = dome().split('|');
    readFormulas(doc([TURN]));
    const now = dome().split('|');
    expect(now.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(now[2]).not.toBe(before[2]);
    // The simple tier: the clouds' mean for their picture.
    expect(now[0]).toContain(': vec4(0.44)');
  });

  it('its inner shards glow at the rim, their back faces culled', () => {
    readFormulas(doc([INNER]));
    const m = make(def(INNER, { floats: { _FresnelWidth: 2.2, _FresnelAlpha: 2.2, _FresnelIntensity: 4.2, _Intensity: 0 } }));
    expect(m.vertexShader).toContain('smoothstep(1.0 - max(rim.x, 1e-4), 1.0, 1.0 - facing)');
    expect(flat(m.fragmentShader)).toContain('* k * a * rimC.rgb * rim.z * a');
    expect([m.side, m.blendSrc, m.blendDst]).toEqual([THREE.FrontSide, THREE.SrcAlphaFactor, THREE.OneFactor]);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    setFloat(mesh, '_FresnelWidth', 3);
    setFloat(mesh, '_Intensity', 0.3);
    expect((value(m, 'rim') as THREE.Vector3).toArray()).toEqual([3, 2.2, 4.2]);
    expect(value(m, 'inten')).toBe(0.3);
  });

  it('the turning glow: its colour adds whole, its alpha never brightens', () => {
    readFormulas(doc([TURN]));
    const m = make(def(TURN, {
      tex: { _MainTex: { ...slot('main'), scale: [2, 2] }, _FxTex: slot('clouds') }, colors: { _Color: [0.48, 0.83, 0.74, 0.5686] },
      floats: { _Intensity: 0, _FxIntensity: 4.5, _RotSpeed: -1.75, _RotPivotX: 0.5, _RotPivotY: 0.3, _ScaleX: 0.6, _ScaleY: 0.6 },
    }));
    expect([m.blendSrc, m.blendDst, m.depthWrite, m.side]).toEqual([THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, false, THREE.DoubleSide]);
    // Seconds / 20 by `_RotSpeed`, in radians; no scale and offset of the textures.
    expect(value(m, 'spin')).toBeCloseTo(-0.0875);
    expect((value(m, 'turn') as THREE.Vector4).toArray()).toEqual([0.5, 0.3, 0.6, 0.6]);
    expect((value(m, 'st0') as THREE.Vector4).toArray()).toEqual([1, 1, 0, 0]);
    expect(m.uniforms.time).toBe(shared.time);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    setFloat(mesh, '_Intensity', 0.4);
    setFloat(mesh, '_FxIntensity', 4);
    expect([value(m, 'inten'), value(m, 'fxInten')]).toEqual([0.4, 4]);
    expect(flat(m.fragmentShader)).toContain('k = vCol * 2.0 * inten * fxInten * tint.a;');
    expect(flat(m.fragmentShader)).toContain('clamp(vec4(t.rgb * tint.rgb * f.rgb * k.rgb, t.a * (tint.a - t.a) * f.a * k.a), 0.0, 1.0) * uFade');
  });

  it('colour as alpha: the texture is the alpha, `_TintColor` twice the colour', () => {
    readFormulas(doc(NEW));
    const m = make(def('Hero/Particle/Particles_Transparent_ColorAsAlpha', { floats: { _Intensity: 1, _AlphaIntensity: 0 }, colors: { _TintColor: [0, 0.14, 0.24, 1], _Color: [1, 0, 0, 1] } }));
    expect((value(m, 'tint2') as THREE.Vector4).toArray()).toEqual([0, 0.14, 0.24, 1]);
    expect(value(m, 'alphaI')).toBe(0);
    expect(m.fragmentShader).toContain('2.0 * k.rgb');
    expect([m.blendSrc, m.blendDst]).toEqual([THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor]);
    // Its sister for meshes keeps the texture's colour, as it always did.
    expect(make(def('Effects/FX_Transparent_ColorAsAlpha')).blendSrc).toBe(THREE.OneFactor);
  });

  it('the leaves sway in the object\'s space by the red of the vertex colour, still when the clock is', () => {
    readFormulas(doc(NEW));
    const m = make(def('Hero/FX_Wind_Diffuse', { floats: { _Speed: 0.7, _WindIntensity: 4 }, tex: { _MainTex: { ...slot('leaf'), scale: [2, 2] } } }));
    expect((value(m, 'wind') as THREE.Vector4).toArray()).toEqual([0.7, 15, 4, 1]);
    expect((value(m, 'st0') as THREE.Vector4).toArray()).toEqual([1, 1, 0, 0]);
    const code = flat(m.vertexShader);
    expect(code).toContain('w = time / 20.0 * wind.x');
    expect(code).toContain('* 0.2 * color4.r');
    expect(code).toContain('modelViewMatrix * vec4(pos, 1.0)');
    expect(code).not.toContain('vec4(position, 1.0)');
    expect(m.uniforms.time).toBe(shared.time);
  });

  const v4 = (m: THREE.ShaderMaterial, name: string): number[] => (value(m, name) as THREE.Vector4).toArray();

  it('the stealth mist: two noises run by the clock over a still shape, all of its opacity', () => {
    readFormulas(doc([MIST]));
    // `FX_StealthDome`.
    const m = make(def(MIST, {
      tex: { _MainTex: slot('mist'), _MaskTex: slot('mask') }, colors: { _Color: [1, 1, 1, 1] },
      floats: { _Intensity: 1, _ModIntensity: 2, _MaskModIntensity: 1.6, _LightingBlend: 1, _ScrollModX: 3.06, _ScrollModY: 1.63, _ScrollMaskX: -1.03, _ScrollMaskY: -2.08 },
    }));
    expect([v4(m, 'modM'), v4(m, 'maskM'), v4(m, 'mainM')]).toEqual([[1, 1, 3.06, 1.63], [1, 1, -1.03, -2.08], [1, 1, 0, 0]]);
    expect((value(m, 'power') as THREE.Vector3).toArray()).toEqual([1, 2, 1.6]);
    // Not from 0, where both noises lie on their thickest spot and hide the picture.
    expect(m.vertexShader).toContain('float T = (time + 318.0) / 20.0');
    expect(m.uniforms.time).toBe(shared.time);
    expect(flat(m.fragmentShader)).toContain('float a = r * power.y * b * power.z * texture2D(map2, vMist.zw).g');
    // Only the front of the dome; the simple tier takes the noises at their means.
    expect(m.side).toBe(THREE.FrontSide);
    expect(m.fragmentShader).toContain('float r = 0.72; float b = 0.74; if (uSimple < 0.5)');
  });

  it('the immune comets: the picture\'s red, its colour twice, eaten by the noise', () => {
    readFormulas(doc([COMET]));
    // `Immune-mat_ImmuneComet1`.
    const m = make(def(COMET, {
      tex: { _Diffuse: { ...slot('comet'), scale: [0.5, 1] as const }, _Mask: slot('white') }, colors: { _Color: [0.81, 0.98, 1, 1] },
      floats: { _Amount: 1.6, _power: 0.93, _Strength: -0.557, _Brightness: 4.03, _ErodeTile: 0.085, _XSpeedDiffuse: -10 },
    }));
    expect(v4(m, 'pan')).toEqual([-10, 0, 0, 0]);
    expect((value(m, 'eaten') as THREE.Vector3).toArray()).toEqual([1.6, 0.93, -0.557]);
    expect([value(m, 'bright'), value(m, 'erode')]).toEqual([4.03, 0.085]);
    // The picture runs at half the clock; its own scale (0.5) is not read.
    expect(flat(m.vertexShader)).toContain('uv + T / 2.0 * pan.xy, (2.0 * uv1x + T * pan.zw) * erode');
    expect(m.fragmentShader).toContain('t.r * bright * tint.rgb * (t.a * lightCol + tint.rgb * lightBlendL())');
  });

  it('the rings of silence turn by seconds / 20 from an angle in degrees', () => {
    readFormulas(doc([RING]));
    // `RingNox1`: 6 / 20 = 0.3 radians a second.
    const m = make(def(RING, { floats: { _RotSpeed: 6, _InitRot: 90 }, colors: { _TintColor: [1, 0.23, 0.5, 0.45], _Color: [9, 9, 9, 9] } }));
    const spin = value(m, 'spin') as THREE.Vector2;
    expect(spin.x).toBeCloseTo(0.3);
    expect(spin.y).toBeCloseTo(Math.PI / 2);
    expect(flat(m.vertexShader)).toContain('a = time * spin.x - spin.y');
    expect([m.blendSrc, m.blendDst]).toEqual([THREE.SrcAlphaFactor, THREE.OneFactor]);
  });

  it('a leaderboard tile: the health runs up to `_Percent`, the armor ends there in a round cap', () => {
    readFormulas(doc([BAR, ARMOR]));
    const bar = make(def(BAR, { tex: { _MainTex: slot('glass'), _NoiseTex: slot('noise') }, floats: { _Percent: 0.54, _Intensity: 1.07, _NoiseScale1: 1.71, _NoiseScale2: 2.14, _Uadd: 1 } }));
    expect([value(bar, 'pct'), value(bar, 'inten')]).toEqual([0.54, 1.07]);
    expect((value(bar, 'noise') as THREE.Vector3).toArray()).toEqual([1.71, 2.14, 1]);
    expect(bar.vertexShader).toContain('bar.x + 0.5 - pct');
    expect(bar.transparent).toBe(false);
    const armor = make(def(ARMOR, { floats: { _Percent: 0.8, _RoundingRadius: 0.26, _RoundingHeight: 0.75, _EndCapSize: 0.025 } }));
    expect(value(armor, 'pct')).toBe(0.8);
    expect((value(armor, 'cap') as THREE.Vector3).toArray()).toEqual([0.26, 0.75, 0.025]);
    expect([armor.transparent, armor.depthWrite]).toEqual([true, true]);
  });

  it('CommonFX is drawn with its keywords, premultiplied, by the shared clock', () => {
    readFormulas(doc(NEW));
    const m = make(def('FX/CommonFX', {
      keywords: ['_COLORING_RAMP', '_DISSOLVE_MAINALPHA', '_TEXTURETYPE_RGBA'], floats: { _AlphaMul: 0.3, _DissolveFactor: 0.225 }, colors: { _Color: [0.6, 0.6, 0.6, 1] },
    }));
    expect([value(m, 'cAlpha'), value(m, 'cRamp'), value(m, 'cType'), value(m, 'cDissolveBy'), value(m, 'cDissolve')]).toEqual([0.3, 1, 0, 1, 0.225]);
    expect(m.uniforms.cTime).toBe(shared.time);
    expect([m.blendSrc, m.blendDst, m.depthWrite]).toEqual([THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, false]);
    // A clip moves its own numbers.
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    setFloat(mesh, '_AlphaMul', 1);
    setFloat(mesh, '_Color.g', 0.25);
    expect([value(m, 'cAlpha'), (value(m, 'cTint') as THREE.Vector4).y]).toEqual([1, 0.25]);
  });

  const shaders = packFile('shaders.json') as { shaders: Record<string, { formula?: object }> } | null;
  const scene = packFile('scene.json') as SecScene | null;
  it.runIf(shaders && scene)('every material of the pack whose shader has a formula is made', () => {
    readFormulas(shaders);
    const defs = [...sectionMaterials(scene as SecScene, 'http://host/').values()];
    const with_ = Object.keys((shaders as NonNullable<typeof shaders>).shaders).filter(hasFormula);
    for (const d of defs) if (with_.includes(d.shader)) expect(() => make(d), d.name).not.toThrow();
    const reader = { T: () => null, st: () => new THREE.Vector4(), col: () => new THREE.Vector4(), f: () => 0, u: {}, vert: '', time: shared.time };
    // The older pack has none of these; the newer has them all.
    const got = NEW.filter((s) => byFormula(def(s), reader, () => new THREE.Texture()) !== null);
    expect([0, NEW.length]).toContain(got.length);
  });
});
