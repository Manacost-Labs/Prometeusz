// `FX/CommonFX`, the client's shader of the newer effects (docs/finishers.md "FX/CommonFX"): meshes and particles of
// the finishers are drawn with it. Its rules are read from the program's disassembly and written anew here. One program
// serves every material: the keywords are uniforms, so nothing links while a step plays. Its fresnel, glow, colour
// lookup and distance fade are left out: no mesh the finishers show uses them.
import * as THREE from 'three';

export const COMMON_FX = 'FX/CommonFX';

/** What the shader takes of a pool material. */
export interface CommonDef {
  readonly keywords?: readonly string[];
  readonly tex: Readonly<Record<string, { readonly tex: string; readonly scale?: readonly number[]; readonly offset?: readonly number[] } | undefined>>;
  readonly floats: Readonly<Record<string, number>>;
  readonly colors: Readonly<Record<string, readonly number[]>>;
}

/** The clock the shader scrolls by: `_Time.z`, twice the seconds. */
export const COMMON_TIME = '(2.0 * cTime)';

/** The material's properties a clip moves -> the uniform with the same meaning. */
export const COMMON_CURVES: Readonly<Record<string, string>> = {
  _Color: 'cTint', _MainTex_ST: 'cST', _SecondTex_ST: 'cST2', _ColorMul: 'cMul', _ColorAdd: 'cAdd', _AlphaMul: 'cAlpha',
  _WhiteColor: 'cWhite', _MidColor: 'cMid', _LastColor: 'cLast', _MiddlePointPos: 'cMidAt', _ScrollingSpeed: 'cScroll',
  _Color2: 'cTint2', _ColorMul2: 'cMul2', _SecondTexSpeed_NoiseForce: 'cSpeed2', _DissolveFactor: 'cDissolve',
  _DissolveSmoothness: 'cSmooth', _VertexMaskUVScaleOffset: 'cMaskST',
};

/** What the second texture does: 0 nothing, 1 pushes the first one's UV, 2 adds, 3 masks (or dissolves), 5 a flow map. */
const secondOf = (keys: ReadonlySet<string>): number => (keys.has('_SECONDTEXTURE_NOISEUV') ? 1 : keys.has('_SECONDTEXTURE_ADD') ? 2
  : keys.has('_SECONDTEXTURE_MASK') ? 3 : keys.has('_SECONDTEXTURE_FLOWMAP') ? 5 : 0);

/** The textures the material is drawn with. */
export function commonTextures(def: CommonDef): string[] {
  const second = secondOf(new Set(def.keywords ?? [])) > 0 ? def.tex._SecondTex?.tex : undefined;
  return [def.tex._MainTex?.tex, second].filter((t): t is string => t !== undefined);
}

/** What a texture gives: 0 rgba, 1 rgb with the red as alpha, 2 the alpha in all four, 3 the luminance in all four. */
const typeOf = (keys: ReadonlySet<string>, prefix: string): number =>
  (keys.has(`${prefix}_RGBA`) ? 0 : keys.has(`${prefix}_AAAA`) ? 2 : keys.has(`${prefix}_MAKEBW`) ? 3 : 1);

/** The uniforms of a material; `get` hands out its textures. `cTime` is the effect's own clock, s. */
export function commonUniforms(def: CommonDef, get: (id: string) => THREE.Texture | null): Record<string, THREE.IUniform> {
  const keys = new Set(def.keywords ?? []);
  const f = (k: string, d: number): number => { const v = def.floats[k]; return typeof v === 'number' && Number.isFinite(v) ? v : d; };
  const v4 = (c: readonly number[] | undefined, d: readonly number[]): THREE.Vector4 =>
    new THREE.Vector4(c?.[0] ?? d[0], c?.[1] ?? d[1], c?.[2] ?? d[2], c?.[3] ?? d[3]);
  const st = (slot: string): THREE.Vector4 => {
    const t = def.tex[slot];
    return new THREE.Vector4(t?.scale?.[0] ?? 1, t?.scale?.[1] ?? 1, t?.offset?.[0] ?? 0, t?.offset?.[1] ?? 0);
  };
  const tex = (slot: string): THREE.Texture | null => { const t = def.tex[slot]; return t ? get(t.tex) : null; };
  const main = tex('_MainTex');
  const second = secondOf(keys);
  const map2 = second > 0 ? tex('_SecondTex') : null;
  const one = [1, 1, 1, 1];
  return {
    cTime: { value: 0 },
    cMap: { value: main }, cHasMap: { value: main ? 1 : 0 }, cMap2: { value: map2 },
    cType: { value: typeOf(keys, '_TEXTURETYPE') }, cType2: { value: typeOf(keys, '_SECONDTEXTURETYPE') },
    cRamp: { value: keys.has('_COLORING_RAMP') ? 1 : 0 },
    // A second texture the material does not have changes nothing.
    cSecond: { value: map2 ? second : 0 },
    cDissolveBy: { value: keys.has('_DISSOLVE_MAINALPHA') ? 1 : keys.has('_DISSOLVE_SECONDALPHA') ? 2 : 0 },
    cFlags: { value: new THREE.Vector4(keys.has('_SCROLLING_ON') ? 1 : 0, keys.has('_SECONDTEXGLOBALUV_ON') ? 1 : 0, keys.has('_SECONDTEXROTATION_ON') ? 1 : 0, keys.has('_VERTEXMASK_ON') ? 1 : 0) },
    cST: { value: st('_MainTex') }, cST2: { value: st('_SecondTex') },
    cUv: { value: new THREE.Vector4(f('_SwapUV', 0), f('_ClampUV', 0), f('_SecondTexSwapUV', 0), f('_SecondTexClampUV', 0)) },
    cScroll: { value: v4(def.colors._ScrollingSpeed, [0.5, 0.5, 0, 0]) },
    cSpeed2: { value: v4(def.colors._SecondTexSpeed_NoiseForce, [0.5, 0.5, 0.5, 0.5]) },
    cSpin2: { value: new THREE.Vector2(f('_SecondTexRotSpeed', 0), f('_SecondTexInitRot', 0)) },
    cTint: { value: v4(def.colors._Color, one) }, cTint2: { value: v4(def.colors._Color2, one) },
    cWhite: { value: v4(def.colors._WhiteColor, one) }, cMid: { value: v4(def.colors._MidColor, one) }, cLast: { value: v4(def.colors._LastColor, [1, 1, 0, 0]) },
    cMidAt: { value: f('_MiddlePointPos', 0.8) },
    cMul: { value: f('_ColorMul', 1) }, cAdd: { value: f('_ColorAdd', 0) }, cAlpha: { value: f('_AlphaMul', 1) }, cMul2: { value: f('_ColorMul2', 1) },
    cPremultiplied: { value: f('_PremultipliedRGBTexture', 1) },
    cDissolve: { value: f('_DissolveFactor', 0) }, cSmooth: { value: f('_DissolveSmoothness', 0.1) }, cMinAlpha: { value: f('_MinAlpha', 0) },
    cIgnoreAlpha: { value: f('_IgnoreVertexAlpha', 0) },
    cMaskMul: { value: f('_VertexMaskAlphaMul', 1) },
    cMaskST: { value: v4(def.colors._VertexMaskUVScaleOffset, [1, 1, 0, 0]) }, cMaskGrad: { value: v4(def.colors._VertexMaskLinearGradient, one) },
  };
}

/**
 * The vertex half: `common(uv, colour, world)` fills the varyings. The vertex colour times `_Color` is brightened past
 * its half (up to x2), and what is brighter covers less of what is under it: the blend One, OneMinusSrcAlpha goes from
 * covering to adding.
 */
export const COMMON_VERT = /* glsl */ `
uniform float cTime; uniform vec4 cST; uniform vec4 cST2; uniform vec4 cUv; uniform vec4 cFlags; uniform vec4 cScroll;
uniform vec4 cSpeed2; uniform vec2 cSpin2; uniform vec4 cTint; uniform vec4 cTint2; uniform float cAlpha; uniform float cMul2;
uniform float cDissolve; uniform float cSmooth; uniform float cMinAlpha; uniform float cIgnoreAlpha; uniform int cDissolveBy;
uniform int cSecond; uniform float cMaskMul; uniform vec4 cMaskST; uniform vec4 cMaskGrad;
varying vec4 cvUv; varying vec4 cvCol; varying vec4 cvCol2; varying float cvEdge;
vec4 spread(vec4 c) {
  return c.a * vec4(2.0 * c.rgb, 1.0 - clamp(2.0 * max(c.r, max(c.g, c.b)) - 1.0, 0.0, 1.0));
}
void common_(vec2 uv0, vec4 col, vec3 world) {
  vec2 a = uv0 * cST.xy + cST.zw;
  a = mix(a, a.yx, cUv.x);
  if (cFlags.x > 0.5) a += fract(COMMON_TIME * cScroll.xy);
  vec2 b = (cFlags.y > 0.5 ? world.xz : uv0) * cST2.xy + cST2.zw;
  b = mix(b, b.yx, cUv.z) + fract(COMMON_TIME * cSpeed2.xy);
  if (cFlags.z > 0.5) {
    float r = cSpin2.x * COMMON_TIME - radians(cSpin2.y);
    b -= 0.5 * cST2.xy;
    b = vec2(b.x * cos(r) + b.y * sin(r), b.y * cos(r) - b.x * sin(r)) + 0.5 * cST2.xy;
  }
  cvUv = vec4(a, b);
  float alpha = col.a;
  if (cFlags.w > 0.5) {
    vec2 m = uv0 * cMaskST.xy + cMaskST.zw;
    vec2 g = mix(cMaskGrad.xz, cMaskGrad.yw, m.x);
    vec2 c = 2.0 * m - 1.0;
    alpha *= clamp(mix(g.x, g.y, m.y) * clamp((1.0 - dot(c, c)) * cMaskMul, 0.0, 1.0), 0.0, 1.0);
  }
  // How far the dissolve has come: its factor, or a particle fading by its colour.
  cvEdge = max(1.01 * cDissolve, 1.0 - alpha - cMinAlpha) * (2.0 * cSmooth + 1.0) - cSmooth;
  float shown = max(alpha, cIgnoreAlpha);
  cvCol = spread(vec4(col.rgb, cDissolveBy == 0 ? alpha : cDissolveBy == 1 ? shown : 1.0) * cTint) * cAlpha;
  cvCol2 = cSecond == 2 ? spread(col * cTint2) * vec4(vec3(cMul2), 1.0) : vec4(0.0, 0.0, 0.0, shown);
}`;

/** The fragment half: `common()` is the colour for the blend One, OneMinusSrcAlpha (or the material's own factors). */
export const COMMON_FRAG = /* glsl */ `
uniform sampler2D cMap; uniform sampler2D cMap2; uniform float cHasMap; uniform int cType; uniform int cType2; uniform int cRamp;
uniform int cSecond; uniform int cDissolveBy; uniform vec4 cUv; uniform vec4 cSpeed2; uniform float cTime; uniform float cMul; uniform float cAdd;
uniform float cPremultiplied; uniform vec4 cWhite; uniform vec4 cMid; uniform vec4 cLast; uniform float cMidAt; uniform vec4 cTint2;
uniform float cMul2; uniform float cDissolve; uniform float cSmooth;
varying vec4 cvUv; varying vec4 cvCol; varying vec4 cvCol2; varying float cvEdge;
vec4 typed(vec4 t, int type) {
  if (type == 1) return vec4(t.rgb, t.r);
  if (type == 2) return vec4(t.a);
  if (type == 3) return vec4(dot(t.rgb, vec3(0.299, 0.587, 0.114)));
  return t;
}
vec4 common_() {
  vec2 a = cvUv.xy;
  vec2 b = mix(cvUv.zw, clamp(cvUv.zw, 0.0, 1.0), cUv.w);
  vec4 second = cSecond > 0 ? texture2D(cMap2, b) : vec4(1.0);
  if (cSecond == 1) a += (2.0 * second.xy - 1.0) * cSpeed2.zw;
  a = mix(a, clamp(a, 0.0, 1.0), cUv.y);
  vec4 t;
  if (cHasMap < 0.5) t = vec4(1.0);
  else if (cSecond == 5) {
    // A flow: two copies pushed along it half a period apart, each unseen as it jumps back.
    vec2 flow = (2.0 * second.xy - 1.0) * cSpeed2.zw * mix(vec2(1.0), clamp(3.0 * (1.0 - abs(2.0 * a - 1.0)), 0.0, 1.0), cUv.y);
    float p = fract(0.5 * cTime), q = fract(0.5 * cTime + 0.5);
    t = mix(texture2D(cMap, a + q * flow), texture2D(cMap, a + p * flow), abs(1.0 - 2.0 * q));
  } else t = texture2D(cMap, a);
  t = typed(t, cType);
  vec3 c = (t.rgb + cAdd) * max(t.a, cPremultiplied);
  if (cRamp == 1) {
    float g = c.g;
    vec3 low = mix(cLast.rgb, cMid.rgb, g / max(cMidAt, 1e-4));
    vec3 high = mix(cMid.rgb, cWhite.rgb, (g - cMidAt) / max(1.0 - cMidAt, 1e-4));
    c *= mix(low, high, clamp(5.0 * (g - cMidAt), 0.0, 1.0));
  }
  vec4 o = vec4(c * cMul, t.a);
  vec4 s = typed(second, cType2);
  if (cSecond == 2) o += s * cvCol2;
  else if (cSecond == 3 && cDissolveBy != 2) o *= mix(1.0, s.a, cTint2.a);
  if (cDissolveBy == 1) {
    float from = clamp(cvEdge - cSmooth, 0.0, 1.0) - 1e-5, to = clamp(cvEdge + cSmooth, 0.0, 1.0);
    float x = clamp((t.a - from) / (to - from), 0.0, 1.0);
    o *= x * x * (3.0 - 2.0 * x);
  } else if (cDissolveBy == 2) {
    float x = pow(clamp(s.a - (2.0 * (cvEdge + cDissolve) - 1.0), 0.0, 1.0), max(10.0 * cSmooth, 1e-4));
    // The rim of what is gone burns in the second colour.
    float rim = pow(1.0 - x, 10.0) * o.a * clamp(1e6 * s.a, 0.0, 1.0);
    o *= x;
    o.rgb += rim * cTint2.rgb * cMul2 * cvCol2.a;
  }
  return o * cvCol;
}`;
