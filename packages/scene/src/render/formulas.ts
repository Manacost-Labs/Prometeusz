// The programs the pack gives a `formula` of (`scene/shaders.json`, docs/assets.md "Shaders"), written in GLSL: each
// line below is a line of the formula. A pack without the formula keeps the older look of `materials.ts`, so what a
// pack says is asked by the shader's name (`hasFormula`). The programs that were read before (`AddMultiply`,
// `AdditivePower`, the particle additives, the highlights) are drawn by their formulas in any pack, where they stand.
import * as THREE from 'three';
import { COMMON_FRAG, COMMON_FX, COMMON_TIME, COMMON_VERT, commonUniforms } from './commonfx.ts';
import type { MatDef, TexGetter } from './materials.ts';
import { SIGNATURE_PROGRAMS } from './signature-formulas.ts';

export type Family = 'opaque' | 'alpha' | 'additive' | 'premultiplied' | 'multiply';

export interface Built {
  frag: string;
  family: Family;
  uniforms: Record<string, THREE.IUniform>;
  /** Clip floats the program takes as they are: Unity property -> uniform (`fx/meshes.ts` `clipFloats`). */
  clip?: Readonly<Record<string, string>>;
  /** ZTest Always (the frost nova's black disc, `Custom/UnlitColor`). */
  depthAlways?: boolean;
  /** ZWrite On of a blended shader (else a blended one writes no depth). */
  depthWrite?: boolean;
  /** A vertex program of its own (else `VERT`). */
  vert?: string;
  /** Cull Back where a back face would show (else both faces are drawn, as flat meshes want). */
  cull?: boolean;
}

const read = new Set<string>();
const culled = new Set<string>();

interface ShaderEntry { formula?: unknown; drawn?: unknown; passes?: unknown }

/** The pass the client draws culls back faces (`passes[drawn].cull`). */
const cullOf = ({ passes, drawn }: ShaderEntry): boolean => {
  const pass: unknown = Array.isArray(passes) ? passes[typeof drawn === 'number' ? drawn : 0] : null;
  return typeof pass === 'object' && pass !== null && (pass as { cull?: unknown }).cull === 'Back';
};

/** Takes from `shaders.json` which shaders have a formula and which cull back faces; null (a pack without the file) leaves none. */
export function readFormulas(doc: unknown): void {
  read.clear();
  culled.clear();
  const shaders = typeof doc === 'object' && doc !== null ? (doc as { shaders?: unknown }).shaders : null;
  if (typeof shaders !== 'object' || shaders === null) return;
  for (const [name, s] of Object.entries(shaders as Record<string, ShaderEntry | null>)) {
    if (typeof s?.formula === 'object' && s.formula !== null) read.add(name);
    if (s && cullOf(s)) culled.add(name);
  }
}

/** The pack has the formula of the shader's program. */
export const hasFormula = (shader: string): boolean => read.has(shader);

/** The pack says the client draws only the front faces of the shader. */
export const cullsBack = (shader: string): boolean => culled.has(shader);

/** What `materials.ts` reads of a material for its families. */
export interface MatReader {
  T: (slot: string) => THREE.Texture | null;
  st: (slot: string) => THREE.Vector4;
  col: (name: string, fallback?: readonly number[]) => THREE.Vector4;
  f: (name: string, fallback?: number) => number;
  /** The uniforms every family has. */
  u: Record<string, THREE.IUniform>;
  /** The common vertex program and the shared clock. */
  vert: string;
  time: { value: number };
}

const HALF = [0.5, 0.5, 0.5, 0.5] as const;
const MAIN = 'void main(){';
/** Seconds the stealth mist's clock is ahead of the replay's. */
const MIST_START = '318.0';

/**
 * What a fresnel program's vertices share: the texture moved by `_UScroll` and `_VScroll` as a clip sets them (the clock
 * does not) and `facing`, how far the surface faces the camera, both taken in the object's space.
 */
const fresnel = ({ col, f, u, vert }: MatReader, face: string): Pick<Built, 'uniforms' | 'vert' | 'clip'> => {
  u.tint2 = { value: col('_Color') };
  u.inten = { value: f('_Intensity', 1) };
  u.place = { value: f('_UScroll') };
  u.placeV = { value: f('_VScroll') };
  u.rimC = { value: col('_FresnelColor', [1, 0, 0, 1]) };
  u.rim = { value: new THREE.Vector3(f('_FresnelWidth', 0.75), f('_FresnelAlpha', 1), f('_FresnelIntensity', 1)) };
  return {
    uniforms: u, clip: { _Intensity: 'inten' },
    vert: vert.replace(MAIN, `uniform vec3 rim; uniform float place; uniform float placeV; varying float vFace; ${MAIN}
      vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
      float facing = clamp(dot(normal, normalize(eye)), 0.0, 1.0);
      vFace = 0.5 * smoothstep(1.0 - max(rim.x, 1e-4), 1.0, ${face});`)
      .replace('uv * st0.xy', '(uv + vec2(place, placeV)) * st0.xy'),
  };
};

export type Program = (m: MatReader, def: MatDef, get: TexGetter) => Built;

/** `Unlit_2Texture2uv`: the second texture darkens the first by its alpha; the card's program can only darken (`min`). */
const twoTextures = (card: boolean): Program => ({ T, st, col, f, u }, def) => {
  // A texture the material leaves empty is the property's default, white.
  const second = def.tex._SecondTex !== undefined;
  u.map2 = { value: T('_SecondTex') };
  u.st1 = { value: st('_SecondTex') };
  u.tint = { value: col('_Color', HALF) };
  u.secondTint = { value: col('_SecondTint', HALF) };
  u.blendI = { value: f('_BlendIntensity', 2) };
  return {
    family: 'opaque', uniforms: u,
    frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 secondTint; uniform float blendI;
      void main(){ vec4 t = texture2D(map, vUv); vec4 s = ${second ? 'texture2D(map2, vUv1) * ' : ''}secondTint * blendI;
        vec3 k = cardL() * tint.rgb; vec3 c = mix(t.rgb, t.rgb * s.rgb, s.a);
        gl_FragColor = vec4(fx(${card ? 'min(c, (c + 0.15) * k)' : 'c * k'}), uFade); }`,
  };
};

const PROGRAMS: Readonly<Record<string, Program>> = {
  'Custom/Card/Unlit_2Texture2uv': twoTextures(true),
  'Hero/Unlit/Unlit_2Texture2uv': twoTextures(false),

  // The golden frames, the golden dragon, a coin: a picture of the metal's surroundings lies over the table (Unity's world,
  // whose Z our root mirrors), bent by the surface and moving by seconds / 5 x `_ReflectionRotation`; `_SpecTex` says where
  // the metal shines. The normal keeps its node's scale. A slot the material leaves empty is white: the light is even there.
  // The simple tier has no shine.
  'Custom/Card/UnlitTextureReflection': ({ T, f, u, vert }, def) => {
    u.map2 = { value: T('_SpecTex') };
    u.map3 = { value: T('_ReflTex') };
    u.reflI = { value: f('_ReflectionIntensity', 1) };
    u.reflV = { value: f('_ReflectionRotation', 1) / 5 };
    const { _SpecTex: spec, _ReflTex: around } = def.tex;
    return {
      family: 'opaque', cull: true, uniforms: u,
      vert: vert.replace(MAIN, `varying vec3 vBent; ${MAIN} vBent = mat3(modelMatrix) * normal;`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform sampler2D map3; uniform float reflI; uniform float reflV; varying vec3 vBent;
        void main(){ vec3 c = texture2D(map, vUv).rgb;
          if (uSimple < 0.5) { vec2 at = 0.14 * (vec2(vW.x, -vW.z) - 0.3 * vUv.x * vec2(vBent.x, -vBent.z)) + time * reflV;
            c = clamp(c + 0.5 * reflI${spec ? ' * texture2D(map2, vUv).rgb' : ''}${around ? ' * texture2D(map3, at).rgb' : ''}, 0.0, 1.0); }
          gl_FragColor = vec4(fx(c * lightBlendL()), uFade); }`,
    };
  },

  // The frame and the back of a golden hero power: the same surroundings over the table, moving half as fast for the same
  // `_ReflectionRotation`, bent by the second UV set, in a colour of their own and lit with the picture. No texture's scale is read.
  'Hero/Diffuse/DiffuseReflection': ({ T, col, f, u, vert }, def) => {
    u.st0 = { value: new THREE.Vector4(1, 1, 0, 0) };
    u.map2 = { value: T('_SpecTex') };
    u.map3 = { value: T('_ReflTex') };
    u.reflI = { value: f('_ReflectionIntensity', 1) };
    u.reflC = { value: col('_ReflectionColor', [0.8, 0.8, 0.8, 1]) };
    u.reflV = { value: f('_ReflectionRotation', 1) / 10 };
    u.lightBlend = { value: f('_LightingBlend', 1) };
    const { _SpecTex: spec, _ReflTex: around } = def.tex;
    return {
      family: 'opaque', cull: true, uniforms: u,
      vert: vert.replace(MAIN, `varying float vBend; ${MAIN} vBend = uv1x.x;`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform sampler2D map3; uniform vec4 tint; uniform float reflI; uniform vec4 reflC; uniform float reflV; varying float vBend;
        void main(){ vec3 c = texture2D(map, vUv).rgb; vec3 shine = vec3(0.0);
          if (uSimple < 0.5) { vec2 at = 0.14 * (vec2(vW.x, -vW.z) - 0.3 * vBend * vec2(vN.x, -vN.z)) + time * reflV;
            shine = reflI * reflC.rgb${spec ? ' * texture2D(map2, vUv).rgb' : ''}${around ? ' * texture2D(map3, at).rgb' : ''}; }
          gl_FragColor = vec4(fx(clamp(mix(c, (c + shine) * tint.rgb * lit(vN), lightBlend), 0.0, 1.0)), uFade); }`,
    };
  },

  // The weapon's and the location's gems: the colour once lit and once by itself. `pointL`: an effect's own light.
  'Hero/Self-Illumin_Diffuse': ({ u }) => {
    u.pointL = { value: new THREE.Vector3(0, 0, 0) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec3 pointL;
        void main(){ vec3 c = texture2D(map, vUv).rgb * tint.rgb; vec3 own = mix(vec3(1.0), ambient, lightBlend);
          gl_FragColor = vec4(fx(c * (lit(vN) + pointL + own)), uFade); }`,
    };
  },

  // Half of `_TintColor` is the texture as it is; `_Color` is not read. What adds is colour x alpha.
  'Hero/Additive/Additive': ({ col, u }) => {
    u.tint2 = { value: col('_TintColor', HALF) };
    return {
      family: 'additive', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint2;
        void main(){ vec4 k = 2.0 * vCol * tint2; k.rgb *= lightBlendL();
          vec4 o = clamp(texture2D(map, vUv) * k, 0.0, 1.0); gl_FragColor = vec4(o.rgb, o.a * uFade); }`,
    };
  },

  // The shards of a reborn minion, the wind: it glows where the surface faces the camera.
  'Hero/Additive/AdditiveFresnelScroll': (m) => ({
    family: 'additive', ...fresnel(m, 'facing'),
    frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten; uniform vec4 rimC; uniform vec3 rim; varying float vFace;
      void main(){ vec3 k = vCol.rgb * tint2.rgb * inten * lightBlendL(); float a = vFace * rim.y;
        vec3 c = texture2D(map, vUv).rgb * k * vFace * rimC.rgb * rim.z * a;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a * a, 0.0, 1.0) * uFade); }`,
  }),

  // Its inner shards glow at their rims; `_FresnelAlpha` is in both factors of the colour. A back face is all rim.
  'Hero/Additive/AdditiveFresnelScrollInverse': (m) => ({
    family: 'additive', cull: true, ...fresnel(m, '1.0 - facing'),
    frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten; uniform vec4 rimC; uniform vec3 rim; varying float vFace;
      void main(){ vec3 k = vCol.rgb * tint2.rgb * inten * lightBlendL(); float a = vFace * rim.y;
        vec3 c = texture2D(map, vUv).rgb * k * a * rimC.rgb * rim.z * a;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(a * a, 0.0, 1.0) * uFade); }`,
  }),

  // A glow under a second picture that turns (radians, `_RotSpeed` / 20 a second) about the middle moved by the pivot:
  // reborn's rim, battlecry's light (not the elusive dome: `FITTED`), the rays of "Your Turn". Neither texture's scale and offset is read.
  // The colour adds whole (Blend One), the alpha only darkens under it, where the target clamps it at 0.
  'Hero/AddMultiply/AddMultiplyFXRotation': ({ T, f, u, vert, time }, def) => {
    u.st0 = { value: new THREE.Vector4(1, 1, 0, 0) };
    u.map2 = { value: T('_FxTex') };
    u.inten = { value: f('_Intensity', 1) };
    u.fxInten = { value: f('_FxIntensity', 1) };
    u.turn = { value: new THREE.Vector4(f('_RotPivotX'), f('_RotPivotY'), f('_ScaleX', 1), f('_ScaleY', 1)) };
    u.spin = { value: f('_RotSpeed', 5) / 20 };
    u.time = time;
    return {
      family: 'premultiplied', uniforms: u, clip: { _Intensity: 'inten', _FxIntensity: 'fxInten' },
      vert: vert.replace(MAIN, `uniform float time; uniform vec4 turn; uniform float spin; varying vec2 vFx; ${MAIN}
        float a = time * spin; vec2 d = (uv - 0.5 - turn.xy) * turn.zw;
        vFx = vec2(cos(a) * d.x + sin(a) * d.y, cos(a) * d.y - sin(a) * d.x) + 0.5;`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float inten; uniform float fxInten; varying vec2 vFx;
        void main(){ vec4 t = texture2D(map, vUv); vec4 f = ${def.tex._FxTex ? 'texture2D(map2, vFx)' : 'vec4(1.0)'};
          vec4 k = vCol * 2.0 * inten * fxInten * tint.a; k.rgb *= lightBlendL();
          gl_FragColor = clamp(vec4(t.rgb * tint.rgb * f.rgb * k.rgb, t.a * (tint.a - t.a) * f.a * k.a), 0.0, 1.0) * uFade; }`,
    };
  },

  // The rope of a turn's end and its shadow: `_Xamount` is where the mask stands along it, the rope burns as it goes from
  // 0.42 to -1.5. The mask's UV counts twice.
  'Hero/MaskUV2PanUV1Alpha': ({ T, st, f, u }) => {
    u.map = { value: T('_Diffuse') };
    u.st0 = { value: st('_Diffuse') };
    u.map2 = { value: T('_Mask') };
    u.st1 = { value: st('_Mask') };
    u.amount = { value: f('_Amount', 1) };
    u.burn = { value: f('_Xamount', 0.1) };
    return {
      family: 'alpha', uniforms: u, clip: { _Xamount: 'burn' },
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float amount; uniform float burn;
        void main(){ vec4 c = texture2D(map, vUv) * tint; float m = texture2D(map2, 2.0 * vUv1 + vec2(burn, 0.0)).r;
          gl_FragColor = vec4(clamp(c.rgb * (2.0 * lightBlendL() + 1.0), 0.0, 1.0), clamp(c.a * m * amount, 0.0, 1.0) * uFade); }`,
    };
  },

  // The coil of the rope as it rolls out: neither texture's scale and offset is read, nor the texture's alpha.
  'Obsolete/Pegasus/DiffuseMaskUV2PanAlpha': ({ T, f, u, time }) => {
    u.map = { value: T('_Diffuse') };
    u.st0 = { value: new THREE.Vector4(1, 1, 0, 0) };
    u.map2 = { value: T('_Mask') };
    u.burn = { value: f('_Xamount') };
    u.rise = { value: f('_YSpeed') / 20 };
    u.time = time;
    return {
      family: 'alpha', cull: true, uniforms: u, clip: { _Xamount: 'burn' },
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float burn; uniform float rise;
        void main(){ vec3 c = texture2D(map, vUv).rgb * tint.rgb * (lightCol + 1.0);
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), texture2D(map2, vUv1 + vec2(burn, time * rise)).r * uFade); }`,
    };
  },

  // The glass of a dormant minion (the particles with it: `fx/materials.ts`): `_TintColor` counts twice, `_Intensity` on the
  // colour alone, `_Alpha` on the alpha. `tint2` and `inten` hold what a clip sets (`rig.ts` `special`).
  'Hero/Particle/Particles_Transparent': ({ col, f, u }) => {
    const tint = col('_TintColor', HALF);
    tint.w *= f('_Alpha', 1);
    u.tint2 = { value: tint };
    u.inten = { value: 2 * f('_Intensity', 1) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten;
        void main(){ vec4 t = texture2D(map, vUv) * vCol * tint2; t.rgb *= inten * (vec3(1.0) + lightBlend * (ambient - vec3(1.0)));
          gl_FragColor = vec4(fx(clamp(t.rgb, 0.0, 1.0)), clamp(2.0 * t.a, 0.0, 1.0) * uFade); }`,
    };
  },

  // A Death Knight's runes where the game greys or tints them; the ones on a card stand in `Hero/Unlit_Transparent` (`runeSlots`).
  // `_Contrast` flattens the grey to `_AvgLum`; `_Intensity` counts on the alpha too.
  'Hero/Unlit/Unlit_Transparent_Desaturate': ({ f, u }) => {
    u.inten = { value: f('_Intensity', 1) };
    // `_Desaturate`, `_Contrast`, `_AvgLum`.
    u.grey = { value: new THREE.Vector3(f('_Desaturate', 1), f('_Contrast'), f('_AvgLum', 0.5)) };
    return {
      family: 'alpha', cull: true, uniforms: u, clip: { _Intensity: 'inten' },
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float inten; uniform vec3 grey;
        void main(){ vec4 t = texture2D(map, vUv); vec4 k = vCol * tint * inten; k.rgb *= lightBlendL();
          vec3 c = mix(t.rgb, vec3(dot(t.rgb, vec3(0.3, 0.59, 0.11))), grey.x);
          gl_FragColor = vec4(fx(clamp(mix(c, vec3(grey.z), grey.y) * k.rgb, 0.0, 1.0)), clamp(t.a * k.a, 0.0, 1.0) * uFade); }`,
    };
  },

  // The texture gives only its brightness, as the alpha; `_Intensity` multiplies the alpha too.
  'Hero/Particle/Particles_Transparent_ColorAsAlpha': ({ col, f, u }) => {
    u.tint2 = { value: col('_TintColor', HALF) };
    u.inten = { value: f('_Intensity', 1) };
    u.alphaI = { value: f('_AlphaIntensity', 1) };
    return {
      family: 'alpha', uniforms: u, clip: { _Intensity: 'inten' },
      frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten; uniform float alphaI;
        void main(){ vec4 k = vCol * tint2 * inten; k.rgb *= vec3(1.0) + lightBlend * (ambient - vec3(1.0));
          float a = clamp(dot(texture2D(map, vUv).rgb, vec3(0.3, 0.59, 0.11)) * alphaI, 0.0, 1.0) * k.a;
          gl_FragColor = vec4(clamp(2.0 * k.rgb, 0.0, 1.0), clamp(a, 0.0, 1.0) * uFade); }`,
    };
  },

  // The mist over a stealthed minion or hero: one mask read three times (red and blue the moving noises, green the still
  // shape by the second UV set) is all of its opacity. The simple tier takes the noises at their means (0.72, 0.74).
  // The client's clock runs from its own start, ours from the replay's: at 0 both noises lie on their thickest spot and
  // hide the picture (8 % of it seen, 17 % on average over time). `MIST_START` starts ours at a clear moment (35 %).
  'Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll': ({ T, f, u, vert, time }) => {
    const four = (a: string, b: string, c: string, d: string, k = 0): THREE.IUniform => ({ value: new THREE.Vector4(f(a, k), f(b, k), f(c), f(d)) });
    u.map2 = { value: T('_MaskTex') };
    // Scale and scroll of the main picture, of the two noises; the scroll of the shape and the main picture's offset.
    u.mainM = four('_ScaleMainX', '_ScaleMainX', '_ScrollMainX', '_ScrollMainY', 1);
    u.modM = four('_ScaleModX', '_ScaleModY', '_ScrollModX', '_ScrollModY', 1);
    u.maskM = four('_ScaleMaskX', '_ScaleMaskY', '_ScrollMaskX', '_ScrollMaskY', 1);
    u.shapeM = four('_UVOffsetMainU', '_UVOffsetMainV', '_ScrollGMaskX', '_ScrollGMaskY');
    u.maskO = { value: new THREE.Vector3(f('_UVOffsetModMaskU'), f('_UVOffsetModMaskV'), f('_Seed')) };
    u.power = { value: new THREE.Vector3(f('_Intensity', 1), f('_ModIntensity', 1), f('_MaskModIntensity', 1)) };
    u.time = time;
    return {
      family: 'alpha', cull: true, uniforms: u,
      vert: vert.replace(MAIN, `uniform float time; uniform vec4 mainM; uniform vec4 modM; uniform vec4 maskM; uniform vec4 shapeM; uniform vec3 maskO;
        varying vec4 vMist; varying vec4 vMask; ${MAIN} float T = (time + ${MIST_START}) / 20.0; vec2 at = uv * st0.xy + st0.zw;
        vMist = vec4(at * mainM.xy + T * mainM.zw + shapeM.xy, uv1x * st0.xy + st0.zw + T * shapeM.zw);
        vMask = vec4(at * modM.xy + T * modM.zw, (at + maskO.xy) * maskM.xy + T * maskM.zw) + maskO.z;`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec3 power; varying vec4 vMist; varying vec4 vMask;
        void main(){ vec4 k = vCol * tint * power.x; k.rgb *= lightBlendL();
          float r = 0.72; float b = 0.74; if (uSimple < 0.5) { r = texture2D(map2, vMask.xy).r; b = texture2D(map2, vMask.zw).b; }
          float a = r * power.y * b * power.z * texture2D(map2, vMist.zw).g;
          gl_FragColor = vec4(clamp(texture2D(map, vMist.xy).rgb * k.rgb, 0.0, 1.0), clamp(a * k.a, 0.0, 1.0) * uFade); }`,
    };
  },

  // The comets round an immune minion, hero or weapon: the red of the picture and its alpha, under a noise that eats it.
  // Lit in spite of its name, by the light without the surface's direction; the colour counts twice.
  'Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision': ({ T, f, u, vert, time }) => {
    u.map = { value: T('_Diffuse') };
    u.map2 = { value: T('_Mask') };
    u.pan = { value: new THREE.Vector4(f('_XSpeedDiffuse'), f('_YSpeedDiffuse'), f('_XSpeed'), f('_YSpeed')) };
    u.erode = { value: f('_ErodeTile', 1) };
    u.bright = { value: f('_Brightness', 1) };
    // `_Amount`, `_power`, `_Strength`.
    u.eaten = { value: new THREE.Vector3(f('_Amount', 1), f('_power', 1), f('_Strength')) };
    u.time = time;
    return {
      family: 'alpha', uniforms: u,
      vert: vert.replace(MAIN, `uniform float time; uniform vec4 pan; uniform float erode; varying vec4 vComet; ${MAIN} float T = time / 20.0;
        vComet = vec4(uv + T / 2.0 * pan.xy, (2.0 * uv1x + T * pan.zw) * erode);`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float bright; uniform vec3 eaten; varying vec4 vComet;
        void main(){ vec4 t = texture2D(map, vComet.xy); float m = texture2D(map2, vComet.zw).r;
          vec3 c = t.r * bright * tint.rgb * (t.a * lightCol + tint.rgb * lightBlendL());
          float a = t.a * (min(pow(m, eaten.x), eaten.x) * t.r * eaten.y - eaten.z) * tint.a;
          gl_FragColor = vec4(fx(clamp(c, 0.0, 1.0)), clamp(a, 0.0, 1.0) * uFade); }`,
    };
  },

  // The Fatigue card's smoke, through its window (`fx/offscreen.ts`): the red of what its particles drew says how thick it is.
  'Custom/FX/FX_SneakySmoke': ({ col, f, u }) => {
    u.second = { value: col('_SecondColor') };
    u.inten = { value: f('_Intensity', 1) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec4 second; uniform float inten;
        void main(){ float m = texture2D(map, vUv).r * vCol.a * tint.a;
          gl_FragColor = vec4(clamp(mix(tint.rgb, second.rgb, m) * inten, 0.0, 1.0), clamp(m * inten, 0.0, 1.0) * uFade); }`,
    };
  },

  // The rings of silence turn about the middle of their picture.
  'Hero/Particle/Particle Additive Rotate UV': ({ f, u, vert, time }) => {
    u.spin = { value: new THREE.Vector2(f('_RotSpeed') / 20, f('_InitRot') * Math.PI / 180) };
    u.time = time;
    return {
      family: 'additive', uniforms: u,
      vert: vert.replace(MAIN, `uniform float time; uniform vec2 spin; varying vec2 vTurn; ${MAIN} float a = time * spin.x - spin.y;
        vec2 d = uv * st0.xy + st0.zw - 0.5; vTurn = vec2(cos(a) * d.x + sin(a) * d.y, cos(a) * d.y - sin(a) * d.x) + 0.5;`),
      frag: `uniform sampler2D map; uniform vec4 tint; varying vec2 vTurn;
        void main(){ vec4 k = 2.0 * vCol * tint; k.rgb *= vec3(1.0) + lightBlend * (ambient - vec3(1.0));
          vec4 o = clamp(texture2D(map, vTurn) * k, 0.0, 1.0); gl_FragColor = vec4(o.rgb, o.a * uFade); }`,
    };
  },

  // A leaderboard tile's health: the glass by the first UV set, over it two noises run where the glass' alpha, read across
  // the bar, is full: left of `_Percent`. The code sets it; no colour of the material is read.
  'Custom/FX/FX_XPBar': ({ T, f, u, vert, time }) => {
    u.map2 = { value: T('_NoiseTex') };
    u.pct = { value: f('_Percent', 1) };
    u.inten = { value: f('_Intensity', 1) };
    // `_NoiseScale1`, `_NoiseScale2`, `_Uadd`.
    u.noise = { value: new THREE.Vector3(f('_NoiseScale1', 1), f('_NoiseScale2', 1), f('_Uadd')) };
    u.time = time;
    return {
      family: 'opaque', uniforms: u,
      vert: vert.replace(MAIN, `uniform float time; uniform vec3 noise; uniform float pct; varying vec4 vNoise; varying vec2 vFill; ${MAIN} float T = time / 20.0;
        vec2 bar = uv1x * st0.xy + st0.zw; vFill = vec2(bar.x + 0.5 - pct, 0.04 * bar.y - 0.4 * T);
        vNoise = vec4((vec2(uv1x.x * noise.x - 1.7 * T - noise.z, 0.1 * uv1x.y - 0.15 * T)) * st0.xy + st0.zw,
          vec2(uv1x.x * noise.y - 3.5 * T - noise.z, 0.3 * uv1x.y - 0.45 * T) * st0.xy + st0.zw);`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform float inten; varying vec4 vNoise; varying vec2 vFill;
        void main(){ float full = texture2D(map, vec2(clamp(vFill.x, 0.1, 0.9), vFill.y)).a;
          vec3 p = texture2D(map2, vNoise.xy).rgb; vec3 q = texture2D(map2, vNoise.zw).rgb;
          gl_FragColor = vec4(fx(clamp(texture2D(map, vUv).rgb + (p + q * (q - p)) * inten * full, 0.0, 1.0)), uFade); }`,
    };
  },

  // Its armor: the bar ends at `_Percent`, the code's, in a round cap with a dark seam. Green and blue change places on
  // the way out: the client's program does that.
  'Custom/BaconLeaderboardArmor': ({ f, u }) => {
    u.pct = { value: f('_Percent', 1) };
    // `_RoundingRadius`, `_RoundingHeight`, `_EndCapSize`.
    u.cap = { value: new THREE.Vector3(f('_RoundingRadius'), f('_RoundingHeight'), f('_EndCapSize')) };
    return {
      family: 'alpha', depthWrite: true, uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 st0; uniform vec4 tint; uniform float pct; uniform vec3 cap;
        void main(){ vec2 bar = vUv1 * st0.xy + st0.zw; float end = pct - cap.x; float r = length(bar - vec2(end, cap.y));
          if (max(cap.x - r, end - bar.x) < 0.0) discard;
          float edge = clamp(-75.0 * max(cap.x - cap.z - r, end - bar.x), 0.0, 1.0); vec4 t = texture2D(map, vUv) * tint;
          gl_FragColor = vec4(fx(t.rbg * (1.0 - edge)), t.a * uFade); }`,
    };
  },

  // The gems. The glow runs over the gem where the texture's alpha is, in `_tint`; `_Fade` is the light of the whole.
  // The glow's picture is read with the gem's own wrap, its scale and offset are not read.
  'Hero/Diffuse/DiffuseAlphaMaskScroller': ({ T, col, f, u, vert, time }, def, get) => {
    const { _ScrollingTex: runs, _MainTex: main } = def.tex;
    u.map2 = { value: runs && main ? get({ ...runs, clamp: main.clamp }) : T('_ScrollingTex') };
    u.tint2 = { value: col('_TintColor') };
    u.tintFx = { value: col('_tint') };
    u.fade = { value: col('_Fade') };
    u.inten = { value: f('_Intensity', 1) };
    // `_ScaleX`, `_ScaleY`; `_XSpeed`, `_YSpeed` by seconds / 20.
    u.runs = { value: new THREE.Vector4(f('_ScaleX', 1), f('_ScaleY', 1), f('_XSpeed') / 20, f('_YSpeed') / 20) };
    u.time = time;
    return {
      family: 'opaque', uniforms: u, clip: { _Intensity: 'inten' },
      vert: vert.replace(MAIN, `uniform float time; uniform vec4 runs; varying vec2 vRun; ${MAIN} vRun = uv * runs.xy + time * runs.zw;`),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint2; uniform vec4 tintFx; uniform vec4 fade; uniform float inten; varying vec2 vRun;
        void main(){ vec4 t = texture2D(map, vUv); float s = texture2D(map2, vRun).r;
          gl_FragColor = vec4(fx((t.rgb + 1.5 * s * tintFx.rgb * t.a * inten) * fade.rgb * tint2.rgb * lightBlendL()), uFade); }`,
    };
  },

  // The leaves on the table: the red of the vertex colour says how far a vertex sways (0 at the stem). The clock is the
  // scene's, still under reduced motion. The texture's scale and offset are not read.
  'Hero/FX_Wind_Diffuse': ({ f, u, vert }) => {
    u.st0 = { value: new THREE.Vector4(1, 1, 0, 0) };
    // `_Speed`, `_WindGust`, `_WindIntensity`, `_WindDetail`.
    u.wind = { value: new THREE.Vector4(f('_Speed', 1), f('_WindGust', 15), f('_WindIntensity', 1), f('_WindDetail', 1)) };
    return {
      family: 'opaque', uniforms: u,
      vert: vert.replaceAll('vec4(position, 1.0)', 'vec4(pos, 1.0)').replace(MAIN, `uniform float time; uniform vec4 wind; ${MAIN}
        vec3 pos = position; float w = time / 20.0 * wind.x; float gust = (sin(w * wind.y) + 2.0) * wind.z * 0.2 * color4.r;
        float a = 0.01 * gust * sin(30.0 * w + position.x * wind.w); float b = 0.02 * gust * cos(42.0 * w + position.z * wind.w);
        pos.x -= 0.5 * a + 0.3 * b; pos.z += 0.25 * a - 0.5 * b;`),
      frag: `uniform sampler2D map;
        void main(){ gl_FragColor = vec4(fx(texture2D(map, vUv).rgb * lit(vN)), uFade); }`,
    };
  },

  // One program for every material of it (`commonfx.ts`); the scene's all blend One, OneMinusSrcAlpha. Its global UV is
  // Unity's world, whose Z our root mirrors.
  [COMMON_FX]: ({ u, vert, time }, def, get) => {
    const slots = Object.fromEntries(Object.entries(def.tex).map(([slot, r]) => [slot, r && { tex: slot, scale: r.scale, offset: r.offset }]));
    const own = commonUniforms({ keywords: def.keywords ?? [], tex: slots, floats: def.floats, colors: def.colors }, (slot) => {
      const r = def.tex[slot];
      return r ? get({ ...r, scale: [1, 1], offset: [0, 0] }) : null;
    });
    return {
      family: 'premultiplied', uniforms: { ...u, ...own, cTime: time },
      vert: `#define COMMON_TIME ${COMMON_TIME}\n${vert.replace(MAIN, `${COMMON_VERT}\n${MAIN} vec3 at = (modelMatrix * vec4(position, 1.0)).xyz; common_(uv, color4, vec3(at.xy, -at.z));`)}`,
      frag: `${COMMON_FRAG}\nvoid main(){ gl_FragColor = clamp(common_(), 0.0, 1.0) * uFade; }`,
    };
  },
};

/**
 * The dome of elusive keeps its fitted look. By the formula its alpha, t.a * (1 - t.a) * 3.46, is up to 0.86 where
 * `UntargetableDome_D` is half clear and nearly black: a dark blot over the portrait. The pack's numbers are the game's
 * (the hero's FSM brings `_Intensity` to the material's 1.33, the picture is DXT5), so the cause is not known: a
 * recording of an elusive minion is needed.
 */
const FITTED: ReadonlySet<string> = new Set(['FX_UntargetableDome', 'GenFX_UntargetableDome_Diamond']);

/** The material drawn by its shader's formula; null when the pack has none (or it is drawn by it in `materials.ts`). */
export function byFormula(def: MatDef, m: MatReader, get: TexGetter): Built | null {
  if (!hasFormula(def.shader) || FITTED.has(def.name)) return null;
  return ((def.signature && SIGNATURE_PROGRAMS[def.shader]) || PROGRAMS[def.shader])?.(m, def, get) ?? null;
}
