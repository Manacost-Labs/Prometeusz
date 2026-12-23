// Shader families of the client recreated in three.js. Ported from the R3D proof viewer
// (TASK-2026-12-05-web-replay-player `research-3d/render/view.js`, formulas from the DXBC of the client shaders,
// research-3d.md section 6) and extended: shared time, light and the per-actor fade, flash, death and frost the
// replay needs. Families the research did not disassemble are marked "допущение".
import * as THREE from 'three';
import { dyingRole, withDeath } from './dying.ts';
import { byFormula, cullsBack, type Built, type Family } from './formulas.ts';
import { LAYER1_GLSL, layer1Uniforms } from './layer1.ts';
import { windCurls } from './wind.ts';
import { rotate } from '../layout.ts';

/** A texture slot of a Unity material. */
export interface TexRef {
  url: string;
  scale: readonly [number, number];
  offset: readonly [number, number];
  /** Clamp instead of repeat, per axis. */
  clamp: readonly [boolean, boolean];
}

/** A Unity material as the exports give it: shader name, texture slots, floats and colours, render queue. */
export interface MatDef {
  name: string;
  shader: string;
  queue: number;
  keywords?: readonly string[];
  tex: Readonly<Record<string, TexRef | undefined>>;
  floats: Readonly<Record<string, number>>;
  colors: Readonly<Record<string, readonly number[]>>;
  /**
   * A material of a signature card (`constructed/signature-recipes.ts`): drawn by the formulas of `signature-formulas.ts`
   * where the other cards keep the look they were fitted to.
   */
  signature?: true;
  /** Drawn from its front only. */
  oneSided?: true;
}

/** `BaconBoard`: directional light (48.25, -120.3, 15.9) at 0.3, white; ambient = the skin's `m_AmbientColor`. */
const LIGHT_INTENSITY = 0.3;
const AMBIENT_TAVERN: readonly [number, number, number] = [0.8015, 0.6781, 0.607];
/**
 * The power the cracks' texture is read with (`Hero/Additive/AdditivePower`): 2.2, fitted to the recording
 * (калибровка по видео 880.183-880.25, P4m). Not a linear-space client: that hypothesis did not hold (P4n, docs/scene.md
 * "The programs of P2j"); the other programs read their textures as they are.
 */
export const CRACK_DECODE = 2.2;

function eulerToQuat(ex: number, ey: number, ez: number): [number, number, number, number] {
  const d = Math.PI / 180;
  const cx = Math.cos((ex * d) / 2), sx = Math.sin((ex * d) / 2);
  const cy = Math.cos((ey * d) / 2), sy = Math.sin((ey * d) / 2);
  const cz = Math.cos((ez * d) / 2), sz = Math.sin((ez * d) / 2);
  // Unity applies Z, then X, then Y.
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}

const LIGHT_DIR = rotate(eulerToQuat(48.25, -120.3, 15.9), [0, 0, 1]);

/** Uniforms every material shares: time (s), light, ambient, and simplified-material flag (`simple`: 1 in low quality). */
export const shared = {
  time: { value: 0 },
  lightDir: { value: new THREE.Vector3(-LIGHT_DIR[0], -LIGHT_DIR[1], LIGHT_DIR[2]) },
  lightCol: { value: new THREE.Vector3(1, 1, 1).multiplyScalar(LIGHT_INTENSITY) },
  ambient: { value: new THREE.Vector3(...AMBIENT_TAVERN) },
  simple: { value: 0 },
};

export { LAYER1_GLSL, layer1Uniforms };

/** Per-actor effect uniforms, set by the actor every frame. */
export interface ActorFx {
  fade: { value: number };
  flash: { value: number };
  death: { value: number };
  frost: { value: number };
  spot?: { value: THREE.Vector4 };
  /** A dying minion of a Constructed table, 0..1 (`render/dying.ts`). */
  dying?: { value: number };
}

export function actorFx(): ActorFx {
  return { fade: { value: 1 }, flash: { value: 0 }, death: { value: 0 }, frost: { value: 0 } };
}

const VERT = /* glsl */ `
attribute vec2 uv1x; attribute vec4 color4;
uniform vec4 st0; uniform vec4 st1;
varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vCol; varying vec3 vW;
void main(){ vUv = uv * st0.xy + st0.zw; vUv1 = uv1x * st1.xy + st1.zw; vCol = color4;
  vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const prelude = (portrait: boolean): string => /* glsl */ `
uniform float time; uniform vec3 lightDir; uniform vec3 lightCol; uniform vec3 ambient; uniform float uSimple;
uniform float uFade; uniform float uFlash; uniform float uDeath; uniform float uFrost; uniform float lightBlend;
${portrait ? 'uniform vec4 uSpot;' : ''}
varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vCol; varying vec3 vW;
vec3 lit(vec3 n){ return lightCol * clamp(dot(normalize(n), lightDir), 0.0, 1.0) + ambient; }
vec3 cardL(){ return mix(vCol.rgb, ambient + lightCol, lightBlend); }
vec3 lightBlendL(){ return vec3(1.0) + lightBlend * (ambient + lightCol - vec3(1.0)); }
// Our replay effects on top of the client look: a warm glow, a knocked-out player's tile, frost (no client model).
vec3 fx(vec3 c){
  float lum = dot(vec3(0.3, 0.59, 0.11), c);
  c = mix(c, vec3(lum) * vec3(0.78, 0.9, 1.05) + vec3(0.12, 0.16, 0.22), 0.55 * uFrost);
  c = mix(c, vec3(lum * 0.35), uDeath);
${portrait ? `
  if (uSimple < 0.5) {
    vec2 p = (vW.xz - uSpot.xy) * uSpot.z;
    c += (1.0 - smoothstep(0.06, 1.0, dot(p, p))) * uSpot.w * (1.0 - c) * c;
  }
` : ''}
  return c + uFlash * vec3(0.55, 0.45, 0.22);
}`;
const COMMON = prelude(false);
const PORTRAIT = prelude(true);

/**
 * `Obsolete/Pegasus/DiffuseMaskUV2World`'s vertex program (the weapon's sheath doors): as `VERT`, its mask's UV either
 * the mesh's second set or, once the actor sets `maskOwn`, `maskM` applied to the vertex (`MASK_UV2_WORLD`).
 */
const VERT_MASK_WORLD = VERT.replace('uniform vec4 st0; uniform vec4 st1;', 'uniform vec4 st0; uniform vec4 st1; uniform mat4 maskM; uniform float maskOwn;')
  .replace('vUv1 = uv1x * st1.xy + st1.zw;', 'vUv1 = maskOwn > 0.5 ? (maskM * vec4(position, 1.0)).xy : uv1x * st1.xy + st1.zw;');

/** The shader whose mask stands still in the world while its mesh moves (`StdWeaponActor` sets `maskM`). */
export const MASK_UV2_WORLD = 'Obsolete/Pegasus/DiffuseMaskUV2World';

/** The shader of a hand card's frame; with a `_SecondTex` it joins the frames of two classes. */
export const DUAL_CLASS = 'Custom/Card/UnlitTextureDualClass';

export type TexGetter = (ref: TexRef) => THREE.Texture;

/**
 * The divine shield at rest, thinner over the portrait than the client's own numbers draw it (the owner's audit, 22: the
 * veil and the white sparks hid the picture, most of all a golden card's): the veil's alpha and the sparks' colour are
 * taken times themselves over `rim`, the value the shield's edge has in both textures. So the edge stays as it is,
 * the middle of the veil (0.46 in the texture) is about half as thick, and the sparks inside (0.5 at most) about half as
 * bright. `clouds`: the mean of the cloud texture that dims the sparks, for the simple tier, which does not read it (at 1 they were three
 * times as bright there). Its break is another effect (`SHIELD_FIT`, `fx/world.ts`).
 */
export const SHIELD = { veil: 'FX_DivineSheildCard1', sparks: 'FX_DivineSheildCard2', rim: 0.86, clouds: 0.34 } as const;

function family(def: MatDef, get: TexGetter): Built {
  const sh = def.shader;
  const T = (slot: string): THREE.Texture | null => {
    const r = def.tex[slot];
    // Without a URL: a picture its actor sets (a signature card's), only its scale and offset known.
    return r?.url ? get(r) : null;
  };
  // A whole turn of offset is nothing to a repeating texture, but our card art is clamped: the portrait of a tavern
  // spell (offset v 1.015) would show the art's top row stretched. Only the fraction is kept.
  const st = (slot: string): THREE.Vector4 => {
    const r = def.tex[slot];
    return r ? new THREE.Vector4(r.scale[0], r.scale[1], r.offset[0] % 1, r.offset[1] % 1) : new THREE.Vector4(1, 1, 0, 0);
  };
  const col = (k: string, d: readonly number[] = [1, 1, 1, 1]): THREE.Vector4 => {
    const c = def.colors[k] ?? d;
    return new THREE.Vector4(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, c[3] ?? 1);
  };
  const f = (k: string, d = 0): number => def.floats[k] ?? d;
  const u: Record<string, THREE.IUniform> = {
    map: { value: T('_MainTex') }, map2: { value: null }, map3: { value: null },
    st0: { value: st('_MainTex') }, st1: { value: new THREE.Vector4(1, 1, 0, 0) },
    tint: { value: col('_Color') }, lightBlend: { value: f('_LightingBlend', 0) },
  };
  // What the pack has the formula of; the rest below is the look without one.
  const read = byFormula(def, { T, st, col, f, u, vert: VERT, time: shared.time }, get);
  if (read) return read;

  if (sh === 'Custom/FX/FX_XPBar') {
    // The leaderboard tile's health bar (допущение: the shader is not disassembled): left of `_Percent` the fill
    // colour (`_Color`, the code sets it), the rest `_DarkColor`, both shaded by the glass texture's left column.
    u.pct = { value: f('_Percent', 1) };
    u.darkC = { value: col('_DarkColor', [0.3, 0.3, 0.3, 1]) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec4 darkC; uniform float pct;
        void main(){ float on = step(vUv.x, pct); vec3 glass = texture2D(map, vec2(0.25, vUv.y)).rgb;
          vec3 c = mix(darkC.rgb * 0.35, tint.rgb, on) * (0.45 + 0.9 * glass); gl_FragColor = vec4(fx(c), uFade); }`,
    };
  }
  if (sh === 'Custom/HistoryTilePortrait') {
    // A hero's portrait in its leaderboard tile (P2g, DXBC): texture x vertex colour x `_Color`, unlit; its UVs are set by
    // the tile (`tileST`).
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint;
        void main(){ vec4 t = texture2D(map, vUv) * vCol * tint; gl_FragColor = vec4(fx(t.rgb), uFade); }`,
    };
  }
  if (sh === 'Custom/BaconLeaderboardArmor') {
    // The leaderboard tile's armor over its health bar (допущение: the shader is not disassembled): the stone bar of its
    // texture (the material's row of it) from the bar's left end to `_Percent`, the code's armor share, with a dark
    // seam of `_EndCapSize` where it stops (recording 0:14.5, 0:20.5, 9:08).
    u.pct = { value: f('_Percent', 1) };
    u.cap = { value: f('_EndCapSize', 0.025) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec4 st0; uniform float pct; uniform float cap;
        void main(){ float u = (vUv.x - st0.z) / st0.x; if (u > pct) discard; vec4 t = texture2D(map, vUv) * tint;
          t.rgb *= mix(1.0, 0.35, step(pct - cap, u)); gl_FragColor = vec4(fx(t.rgb), t.a * uFade); }`,
    };
  }
  if (sh === 'Uber/UberCardBack' || sh === 'Obsolete/Pegasus/UnlitTransparent') {
    // The crown of the first place with the flame of its layer 1 (`LAYER1_GLSL`), and the atlas icons: the main
    // texture with its alpha.
    const l1 = sh === 'Uber/UberCardBack' ? layer1Uniforms(def, get) : null;
    if (l1) Object.assign(u, l1);
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; ${l1 ? LAYER1_GLSL : ''}
        void main(){ vec4 t = texture2D(map, vUv) * tint; vec3 c = ${l1 ? 'layer1(t.rgb, vUv, time)' : 't.rgb'};
          gl_FragColor = vec4(fx(c), t.a * uFade); }`,
    };
  }
  if (sh.startsWith('Hero/Multiply') || sh.endsWith('Particle Multiply')) {
    // DXBC: out.rgb = tex.rgb + vertexColor * _Color * (1 + _LightingBlend * (ambient + mainLight - 1)); DstColor Zero.
    // A shadow lies under its card: seen from below, as the card lies turned over, the client does not draw it.
    return {
      family: 'multiply', uniforms: u, cull: cullsBack(sh),
      frag: `uniform sampler2D map; uniform vec4 tint;
        void main(){ vec3 add = vCol.rgb * tint.rgb * lightBlendL(); vec3 c = texture2D(map, vUv).rgb + add;
          gl_FragColor = vec4(mix(vec3(1.0), c, uFade), 0.0); }`,
    };
  }
  if (sh.includes('Render Late Split')) {
    const top = T('_TopTex') ?? T('_MainTex');
    u.map = { value: top };
    u.st0 = { value: st('_TopTex') };
    u.map2 = { value: T('_BotTex') ?? top };
    u.mid = { value: f('_MiddleValue', 0) };
    u.bw = { value: f('_BlendWidthValue', 1) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform float mid; uniform float bw;
        void main(){ float x = clamp((-vW.z + mid + bw) / (2.0 * bw), 0.0, 1.0);
          vec4 t = mix(texture2D(map, vUv), texture2D(map2, vUv), x); gl_FragColor = vec4(t.rgb * lit(vN), uFade); }`,
    };
  }
  if (sh === 'Custom/Card/UnlitTexture' || sh === 'Hero/Unlit/Unlit_Texture' || sh === 'Hero/Unlit/Unlit_TextureColor'
    || sh === 'Custom/Card/UnlitTextureTint') {
    // UnlitTextureTint (the frozen spell's ice) is drawn as texture x _Color with its alpha: допущение.
    const withTint = sh.endsWith('TextureColor') || sh.endsWith('Tint');
    return {
      family: withTint ? 'alpha' : 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint;
        void main(){ vec4 t = texture2D(map, vUv)${withTint ? ' * tint' : ''};
          gl_FragColor = vec4(fx(t.rgb * cardL()), ${withTint ? 't.a * uFade' : 'uFade'}); }`,
    };
  }
  if (sh === 'Hero/Unlit_Transparent') {
    // The runes on a Death Knight's card: the texture with its alpha; Blend SrcAlpha OneMinusSrcAlpha, no colour among the
    // shader's properties (shaders.json). Drawn as the default they were black squares with white corners.
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map;
        void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(fx(t.rgb * lightBlendL()), t.a * uFade); }`,
    };
  }
  if (sh === DUAL_CLASS) {
    // DXBC: unlit; a card of two classes has a hard border at `_MiddleValue`, both frames by the UV of the first.
    const two = def.tex._SecondTex !== undefined;
    u.map2 = { value: T('_SecondTex') };
    u.mid = { value: f('_MiddleValue', 0.5) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform float mid;
        void main(){ vec4 t = texture2D(map, vUv);${two ? ' if (vUv.x > mid) t = texture2D(map2, vUv);' : ''} gl_FragColor = vec4(fx(t.rgb * cardL()), uFade); }`,
    };
  }
  if (sh === 'Custom/Card/UnlitTextureReflection') {
    u.map2 = { value: T('_SpecTex') };
    u.map3 = { value: T('_ReflTex') };
    u.reflI = { value: f('_ReflectionIntensity', 1) };
    u.reflRot = { value: f('_ReflectionRotation', 0) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform sampler2D map3; uniform float reflI; uniform float reflRot;
        void main(){ vec4 b = texture2D(map, vUv);
          if (uSimple > 0.5) { gl_FragColor = vec4(fx(b.rgb * lightBlendL()), uFade); return; }
          vec2 wxz = vec2(vW.x, -vW.z) - vUv.x * vec2(vN.x, -vN.z) * 0.3; vec2 ruv = 2.0 * (wxz * 0.07) + time * reflRot * 0.01;
          vec4 r = texture2D(map2, vUv) * texture2D(map3, ruv) * reflI; vec4 c = clamp(r * 0.5 + b, 0.0, 1.0);
          gl_FragColor = vec4(fx(c.rgb * lightBlendL()), uFade); }`,
    };
  }
  if (sh === 'Hero/Diffuse/DiffuseAlphaMaskScroller') {
    u.map2 = { value: T('_ScrollingTex') };
    u.st1 = { value: st('_ScrollingTex') };
    u.tint2 = { value: col('_TintColor') };
    u.inten = { value: f('_Intensity', 1) };
    u.tintFx = { value: col('_tint') };
    u.speed = { value: new THREE.Vector2(f('_XSpeed', 0), f('_YSpeed', 0)) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 tint2; uniform vec4 tintFx; uniform float inten; uniform vec2 speed;
        void main(){ vec4 b = texture2D(map, vUv);
          vec3 sc = uSimple > 0.5 ? vec3(0.0) : texture2D(map2, vUv1 + time * speed * 0.01).r * tint2.rgb * b.a * 1.5;
          vec3 c = (sc * inten + b.rgb) * tintFx.rgb; gl_FragColor = vec4(fx(c * lightBlendL() * tint.rgb), uFade); }`,
    };
  }
  if (sh === 'Custom/Card/Unlit_Desaturate_2Texture2uv' || sh === 'Custom/Card/Unlit_Portrait') {
    u.map2 = { value: T('_SecondTex') };
    u.st1 = { value: st('_SecondTex') };
    u.secondTint = { value: col('_SecondTint', [0.5, 0.5, 0.5, 0.5]) };
    u.blendI = { value: f('_BlendIntensity', 2) };
    u.darkC = { value: col('_DarkColor', [0.3, 0.3, 0.3, 1]) };
    u.avgLum = { value: col('_AvgLum', [0.5, 0.5, 0.5, 1]) };
    u.desat = { value: f('_Desaturate', 0) };
    u.contrast = { value: f('_Contrast', 0) };
    u.inten = { value: f('_Intensity', 1) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 secondTint; uniform float blendI; uniform vec4 darkC; uniform vec4 avgLum; uniform float desat; uniform float contrast; uniform float inten;
        void main(){ vec4 s2 = texture2D(map2, vUv1) * secondTint * blendI; vec4 b = texture2D(map, vUv); vec4 c = mix(b, b * s2, s2.a);
          float lum = dot(vec3(0.3, 0.59, 0.11), c.rgb); vec4 d = mix(c, lum * (tint - darkC) + darkC, desat); d = mix(d, avgLum, contrast);
          vec4 L = vec4(cardL(), 1.0) * tint; d = min(d, (d + 0.15) * L); gl_FragColor = vec4(fx(d.rgb * inten), uFade); }`,
    };
  }
  if (sh === 'Hero/Unlit/Unlit_TransparentColor') {
    const rim = def.name === SHIELD.veil;
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint;
        void main(){ vec4 c = texture2D(map, vUv);${rim ? ` c.a *= min(c.a / ${SHIELD.rim.toFixed(2)}, 1.0);` : ''} c *= tint; gl_FragColor = vec4(c.rgb, c.a * uFade); }`,
    };
  }
  if (sh === 'Hero/AddMultiply/AddMultiply') {
    // The program (P2j, shaders.json `formula`): k = vc * 2 * _Intensity, its colour lit by _LightingBlend;
    // rgb = saturate(t.rgb * _Color.rgb * k.rgb), a = saturate(t.a * (_Color.a - t.a) * k.a); Blend One,
    // OneMinusSrcAlpha. A clip's `_Intensity` (the frost ring's 1 -> 0) is this very number: the bright texels stay at
    // full blue while it falls.
    u.inten = { value: f('_Intensity', 1) };
    return {
      family: 'premultiplied', uniforms: u, clip: { _Intensity: 'inten' },
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float inten;
        void main(){ vec4 t = texture2D(map, vUv); vec4 k = vCol * 2.0 * inten; k.rgb *= lightBlendL();
          vec4 r = vec4(clamp(t.rgb * tint.rgb * k.rgb, 0.0, 1.0), clamp(t.a * (tint.a - t.a) * k.a, 0.0, 1.0));
          gl_FragColor = r * uFade; }`,
    };
  }
  if (sh.startsWith('Hero/AddMultiply/')) {
    // AddMultiplyFXScrolling (DXBC; the alpha constant is an assumption); FXRotation and FXScrollingManual: допущение.
    // Without an `_FxTex` (the frost nova's ring, P4i) the main texture alone.
    u.map2 = { value: T('_FxTex') };
    u.hasFx = { value: u.map2.value ? 1 : 0 };
    u.st1 = { value: st('_FxTex') };
    u.inten = { value: Math.max(f('_Intensity', 1), f('_FxIntensity', 0)) };
    const spin = sh === 'Hero/AddMultiply/AddMultiplyFXRotation';
    if (spin) u.spin = { value: f('_RotSpeed') * Math.PI / 180 };
    // This rim surrounds an oval, not a rotating square. Keep its silhouette fixed and scroll only the clouds.
    if (def.name === 'FX_Reborn_EdgeGlow') {
      u.spin = { value: 0 };
      u.inten = { value: 1 };
    }
    u.scroll = { value: new THREE.Vector2(f('_ScrollX', f('_FxScrollX', 0)), f('_ScrollY', f('_FxScrollY', 0))) };
    const sparks = def.name === SHIELD.sparks;
    // The simple tier takes the clouds' mean for their picture: at 1 the elusive dome was bright gold (`GenFX_clouds1`: 111 of 255).
    const clouds = sparks ? SHIELD.clouds : def.name === 'FX_UntargetableDome' ? 0.44 : 1;
    return {
      family: 'premultiplied', uniforms: u, ...(spin && { clip: { _Intensity: 'inten' } }),
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float inten; uniform vec2 scroll; uniform float hasFx;
        ${spin ? 'uniform float spin;' : ''}
        void main(){ vec2 p = vUv;
          ${spin ? 'if (uSimple < 0.5) { float a = spin * time; p = mat2(cos(a), sin(a), -sin(a), cos(a)) * (p - 0.5) + 0.5; }' : ''}
          vec4 b = texture2D(map, p); vec4 fxc = (hasFx > 0.5 && uSimple < 0.5) ? texture2D(map2, vUv1 + time * scroll * 0.1) : vec4(${clouds === 1 ? '1.0' : clouds.toFixed(2)});${sparks ? `
          b.rgb *= min(b.rgb / ${SHIELD.rim.toFixed(2)}, vec3(1.0));` : ''}
          vec4 r = vec4(b.rgb * tint.rgb, b.a * max(tint.a - b.a, 0.0)) * fxc; gl_FragColor = clamp(r * inten, 0.0, 1.0) * uFade; }`,
    };
  }
  if (sh === 'Hero/Particle/Particle_AddMultiply_Cull' || sh === 'Hero/Particle/Particle_AddMultiply') {
    // A hero's taunt, the armor behind it. Blend One, OneMinusSrcAlpha (shaders.json); the program is not read: as
    // the particles of this shader are drawn (rule 7 of `fx/materials.ts`, held against the recording), допущение.
    u.inten = { value: f('_Intensity', 1) };
    return {
      family: 'premultiplied', uniforms: u, clip: { _Intensity: 'inten' },
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float inten;
        void main(){ vec4 k = vCol * tint * inten; k.rgb *= lightBlendL(); vec4 c = clamp(texture2D(map, vUv) * k, 0.0, 1.0);
          c.a *= max(c.r, max(c.g, c.b)); gl_FragColor = c * uFade; }`,
    };
  }
  if (sh === 'Hero/Particle/Particle Additive + 1' || sh === 'Hero/Particle/Particle Additive') {
    // The programs (P2j): `+ 1` out = tex(uv0) * vc * _Color * _ColorMul (the main texture's scale and offset not
    // applied), the other out = tex(_ST) * vc * 2 * _Color; colour lit by _LightingBlend (ambient); Blend SrcAlpha, One;
    // their second (glow) pass is not drawn by URP. The frost nova's wipe: its ring and frost ground in the render
    // texture, the play surface that shows it (`fx/offscreen.ts`).
    const plus = sh.endsWith('+ 1');
    if (plus) u.st0 = { value: new THREE.Vector4(1, 1, 0, 0) };
    u.mul = { value: plus ? f('_ColorMul', 2) : 2 };
    return {
      family: 'additive', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float mul;
        void main(){ vec4 k = vCol * tint * mul; k.rgb *= vec3(1.0) + lightBlend * (ambient - vec3(1.0));
          vec4 o = clamp(texture2D(map, vUv) * k, 0.0, 1.0); gl_FragColor = vec4(o.rgb, o.a * uFade); }`,
    };
  }
  if (sh === 'Hero/Particle/Particle Additive Rotate UV') {
    // The silence's rings (`RingNox1`, P2l): `Particle Additive`'s program with its UV turned about the picture's middle
    // by `_InitRot` + `_RotSpeed` x the client's shader time (seconds / 20). The runes are in the texture's alpha, the
    // fade to the half ring's ends in the vertex colour, the strength in `_Color`'s alpha (0 in the material, set by the
    // spell's FSM: `section.ts`); Blend SrcAlpha, One (shaders.json). Not disassembled: допущение from its properties
    // (radians). Drawn as the default, without alpha, it was two solid pink bands over the minion's attack.
    u.spin = { value: new THREE.Vector2(f('_InitRot'), f('_RotSpeed') * 0.05) };
    return {
      family: 'additive', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec2 spin;
        void main(){ float a = spin.x + (uSimple > 0.5 ? 0.0 : spin.y * time); float c = cos(a); float s = sin(a);
          vec2 p = mat2(c, s, -s, c) * (vUv - 0.5) + 0.5; vec4 k = vCol * tint * 2.0; k.rgb *= vec3(1.0) + lightBlend * (ambient - vec3(1.0));
          vec4 o = clamp(texture2D(map, p) * k, 0.0, 1.0); gl_FragColor = vec4(o.rgb, o.a * uFade); }`,
    };
  }
  if (sh === 'Custom/UnlitColor') {
    // P2j: out = _Color; Blend One, Zero; ZTest Always, ZWrite On (the frost nova's black disc over the ground).
    return {
      family: 'opaque', uniforms: u, depthAlways: true,
      frag: `uniform vec4 tint; void main(){ gl_FragColor = vec4(tint.rgb, uFade); }`,
    };
  }
  if (sh === 'Hero/Additive/AdditivePower') {
    // A knocked-out hero's cracks (`FX_HeroCracks`). The program (P2j): out = (t * _power * _Intensity - _Strength) *
    // 2 * _Color, its colour lit by _LightingBlend (ambient only), no vertex colour, no saturate: the 8-bit frame clamps
    // it, then Blend SrcAlpha, One. `_Strength` is a threshold the clip `HeroCrackQuad_FadeIn` lowers from 15.88 to 0:
    // the cracks grow from their brightest lines, which clamp to white (the white core, 880.183-880.217). The texture's
    // colour is read as the client reads an sRGB texture in linear space (t^2.2): its faint haze around the lines (0.1-0.3)
    // stays a thin lilac over the plate and the arch's rim a thin line, as 880.183-880.217 show them; read as it is, k =
    // 17 saturates the haze into a wide blue glow (QA P4l: 5-20x the recording's blue px; калибровка по видео, P4m).
    u.map = { value: T('_Diffuse') ?? T('_MainTex') };
    u.st0 = { value: st(def.tex._Diffuse ? '_Diffuse' : '_MainTex') };
    u.pw = { value: f('_power', 1) };
    u.inten = { value: f('_Intensity', 1) };
    u.strength = { value: f('_Strength', 0) };
    return {
      family: 'additive', uniforms: u, clip: { _Strength: 'strength' },
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float pw; uniform float inten; uniform float strength;
        void main(){ vec4 c = 2.0 * tint; c.rgb *= vec3(1.0) + lightBlend * (ambient - vec3(1.0));
          vec4 t = texture2D(map, vUv); t.rgb = pow(t.rgb, vec3(${CRACK_DECODE.toFixed(1)}));
          vec4 o = clamp((t * pw * inten - strength) * c, 0.0, 1.0);
          gl_FragColor = vec4(o.rgb, o.a * uFade); }`,
    };
  }
  if (sh.startsWith('Hero/Additive/')) {
    // Additive (assumed tex * _TintColor * 2) and the fresnel-scroll variants of wind and reborn (допущение).
    const fresnel = sh.includes('Fresnel');
    u.tint2 = { value: fresnel ? col('_Color') : col('_TintColor', [0.5, 0.5, 0.5, 0.5]) };
    u.inten = { value: fresnel ? f('_Intensity', 1) * 0.5 : 2 };
    u.scroll = { value: new THREE.Vector2(f('_UScroll', 0), f('_VScroll', 0)) };
    u.place = { value: 0 };
    return {
      family: 'additive', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten; uniform vec2 scroll; uniform float place;
        void main(){ vec4 t = texture2D(map, vUv + vec2(place, 0.0) + time * scroll);
          gl_FragColor = vec4(t.rgb * tint2.rgb * inten * tint2.a * t.a * uFade, 1.0); }`,
    };
  }
  if (sh === 'Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll') {
    // The stealth dome. Not disassembled: допущение from its properties and its pictures. `_MainTex` (the fog) has no
    // alpha, so all of the opacity is in `_MaskTex`, whose channels are three masks: G, still (`_ScrollGMask` 0), is the
    // dome itself, thick at the frame and thin (0.42) over the middle of the portrait; R, moved by `_ScrollMask`, the
    // clouds under it, times `_MaskModIntensity`; B, moved by `_ScrollMod`, the wisps that modulate the fog's colour,
    // times `_ModIntensity`. Read as one mask over a floor of 0.6 it was an almost solid grey disc. The simple tier
    // reads the mask once and leaves the clouds and wisps at their means (0.72, 0.74).
    u.map2 = { value: T('_MaskTex') };
    u.scroll = { value: new THREE.Vector4(f('_ScrollMaskX'), f('_ScrollMaskY'), f('_ScrollModX'), f('_ScrollModY')) };
    u.scrollG = { value: new THREE.Vector2(f('_ScrollGMaskX'), f('_ScrollGMaskY')) };
    u.power = { value: new THREE.Vector3(f('_Intensity', 1), f('_ModIntensity', 1), f('_MaskModIntensity', 1)) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 scroll; uniform vec2 scrollG;
        uniform vec3 power;
        void main(){ vec4 t = texture2D(map, vUv) * tint; float T = time * 0.05; float cloud = 0.72; float wisp = 0.74;
          float dome = texture2D(map2, vUv1 + T * scrollG).g;
          if (uSimple < 0.5) { cloud = texture2D(map2, vUv1 + T * scroll.xy).r; wisp = texture2D(map2, vUv1 + T * scroll.zw).b; }
          gl_FragColor = vec4(min(t.rgb * wisp * power.y * power.x, vec3(1.0)) * cardL(), clamp(dome * cloud * power.z * t.a, 0.0, 1.0) * uFade); }`,
    };
  }
  if (sh === 'Effects/FX_Transparent_ColorAsAlpha' || sh === 'Hero/Particle/Particles_Transparent_ColorAsAlpha') {
    u.inten = { value: f('_Intensity', 1) };
    u.alphaI = { value: f('_AlphaIntensity', 1) };
    return {
      family: 'premultiplied', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float inten; uniform float alphaI;
        void main(){ vec4 t = texture2D(map, vUv);
          gl_FragColor = vec4(t.rgb * tint.rgb, dot(vec3(0.3, 0.59, 0.11), t.rgb) * alphaI) * inten * uFade; }`,
    };
  }
  if (sh === MASK_UV2_WORLD) {
    // The weapon's sheath doors (`Card_Inplay_Weapon_SheatheDome`): `_Diffuse` by the mesh's UV, its opacity the round
    // `_Mask` fixed in the world (the client's `WeaponUVWorldspace` keeps `_OffsetX/Y` and `_Scale` on the socket), so
    // the doors swinging aside are cut by the socket's round hole. The mesh's second UV set is that mask at rest (an
    // exact planar map of the closed doors). Unlit, no colour: the shader has none (shaders.json); Blend SrcAlpha,
    // OneMinusSrcAlpha. Not disassembled: допущение from its properties and the meshes.
    u.map = { value: T('_Diffuse') };
    u.st0 = { value: st('_Diffuse') };
    u.map2 = { value: T('_Mask') };
    u.maskM = { value: new THREE.Matrix4() };
    u.maskOwn = { value: 0 };
    return {
      family: 'alpha', uniforms: u, vert: VERT_MASK_WORLD,
      frag: `uniform sampler2D map; uniform sampler2D map2;
        void main(){ vec4 t = texture2D(map, vUv); float m = texture2D(map2, vUv1).r;
          gl_FragColor = vec4(fx(t.rgb), m * uFade); }`,
    };
  }
  if (sh === 'Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision') {
    // The comets that run round an immune minion's or hero's edge (`Immune-mat_ImmuneComet*`): Blend SrcAlpha,
    // OneMinusSrcAlpha (shaders.json); the comet texture `_Diffuse` panned along the edge by `_XSpeedDiffuse` /
    // `_YSpeedDiffuse`, under the `_Mask` noise panned by `_XSpeed` / `_YSpeed` at `_ErodeTile`, in `_Color` times
    // `_Brightness`. Not disassembled: допущение from its properties (the speeds at the stealth dome's 0.05 per s).
    // Drawn as the default it was an opaque black arch round the hero's portrait.
    u.map = { value: T('_Diffuse') };
    u.st0 = { value: st('_Diffuse') };
    u.map2 = { value: T('_Mask') };
    u.pan = { value: new THREE.Vector4(f('_XSpeedDiffuse', 0), f('_YSpeedDiffuse', 0), f('_XSpeed', 0), f('_YSpeed', 0)) };
    u.erode = { value: f('_ErodeTile', 1) };
    u.bright = { value: f('_Brightness', 1) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec4 pan; uniform float erode;
        uniform float bright;
        void main(){ vec4 t = texture2D(map, vUv + time * 0.05 * pan.xy);
          float m = uSimple > 0.5 ? 1.0 : texture2D(map2, vUv * erode + time * 0.05 * pan.zw).r;
          float a = clamp(max(t.r, max(t.g, t.b)) * t.a * m * tint.a, 0.0, 1.0);
          gl_FragColor = vec4(fx(min(t.rgb * tint.rgb * bright, vec3(1.0))), a * uFade); }`,
    };
  }
  if (sh === 'Hero/Particle/Particles_Transparent') {
    // A mesh with the particles' alpha-blended shader (the dormant minion's glass, `GenFX_Dormant_Glass`): the legacy
    // particle rule, texture x `_TintColor` x 2 x `_Intensity` in colour and alpha (as `fx/materials.ts` `mulOf`), unlit.
    // Drawn as the default it was an opaque black disc over the portrait (owner QA, a dormant Imprisoned minion).
    u.tint2 = { value: col('_TintColor', [0.5, 0.5, 0.5, 0.5]) };
    u.inten = { value: 2 * f('_Intensity', 1) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint2; uniform float inten;
        void main(){ vec4 t = texture2D(map, vUv) * tint2 * inten; gl_FragColor = vec4(fx(t.rgb), clamp(t.a, 0.0, 1.0) * uFade); }`,
    };
  }
  if (sh === 'Hero/Diffuse/Diffuse_Transparent') {
    // A lit diffuse texture with its alpha (the crater of a knocked-out hero, P4h; допущение: not disassembled).
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform vec4 tint;
        void main(){ vec4 t = texture2D(map, vUv) * tint; gl_FragColor = vec4(fx(t.rgb * lit(vN)), t.a * uFade); }`,
    };
  }
  if (sh === 'Hero/Diffuse/Diffuse_Cutout') {
    // The hay round the Stormwind table's tower: a lit diffuse texture in `_Color`, cut below `_Cutoff`; Blend One
    // OneMinusSrcAlpha, ZWrite On (shaders.json; the cut itself by the shader's name, допущение: not disassembled).
    // Drawn as the default its clear texels were opaque: black holes and loose stones in the empty nest.
    u.cutoff = { value: f('_Cutoff', 0.5) };
    return {
      family: 'premultiplied', uniforms: u, depthWrite: true,
      frag: `uniform sampler2D map; uniform vec4 tint; uniform float cutoff;
        void main(){ vec4 t = texture2D(map, vUv) * tint; if (t.a < cutoff) discard;
          float a = t.a * uFade; gl_FragColor = vec4(fx(t.rgb * lit(vN)) * a, a); }`,
    };
  }
  if (sh === 'Unlit/Transparent Cutout') {
    // Unity's built-in one: the texture as it is where its alpha passes `_Cutoff`.
    u.cutoff = { value: f('_Cutoff', 0.5) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform float cutoff;
        void main(){ vec4 t = texture2D(map, vUv); if (t.a < cutoff) discard; gl_FragColor = vec4(fx(t.rgb), uFade); }`,
    };
  }
  // Hero/Diffuse/Diffuse, DiffuseColor, Custom/Card/Diffuse, DiffuseBlend2 (drawn as Diffuse: допущение) and the rest.
  // `pointL`: an effect's own point light on its lit meshes (a knocked-out hero's `LightBurst`, `fx/meshes.ts`), 0 else.
  const useTint = sh.includes('DiffuseColor');
  u.pointL = { value: new THREE.Vector3(0, 0, 0) };
  return {
    family: 'opaque', uniforms: u,
    frag: `uniform sampler2D map; uniform vec4 tint; uniform vec3 pointL;
      void main(){ vec4 t = texture2D(map, vUv)${useTint ? ' * tint' : ''}; gl_FragColor = vec4(fx(t.rgb * (lit(vN) + pointL)), uFade); }`,
  };
}

export interface SceneMaterial extends THREE.ShaderMaterial {
  userData: { def: MatDef; family: Family; queue: number; clip?: Readonly<Record<string, string>> };
}

/** A three.js material for a Unity material, with the actor's effect uniforms when given. */
export function makeMaterial(def: MatDef, get: TexGetter, fxu: ActorFx = actorFx(), portrait = false): SceneMaterial {
  const spot = portrait ? fxu.spot : undefined;
  const role = fxu.dying ? dyingRole(def.shader, portrait) : null;
  const b = family(def, get);
  const uniforms: Record<string, THREE.IUniform> = {
    ...b.uniforms,
    time: shared.time, lightDir: shared.lightDir, lightCol: shared.lightCol, ambient: shared.ambient, uSimple: shared.simple,
    uFade: fxu.fade, uFlash: fxu.flash, uDeath: fxu.death, uFrost: fxu.frost,
    ...(spot && { uSpot: spot }),
    ...(role && { uDying: fxu.dying }),
  };
  const blend: Partial<THREE.ShaderMaterialParameters> = {};
  let transparent = false;
  let depthWrite = true;
  // three.js r171 always makes its context with alpha: blends that change the canvas' alpha would let the page show
  // through (pale shadows on a dark page), so every blend keeps the alpha the opaque table wrote.
  const keepAlpha = { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
  switch (b.family) {
    case 'multiply':
      Object.assign(blend, keepAlpha, { blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor });
      transparent = true; depthWrite = false; break;
    case 'alpha':
      Object.assign(blend, keepAlpha, { blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      transparent = true; depthWrite = false; break;
    case 'premultiplied':
      Object.assign(blend, keepAlpha, { blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      transparent = true; depthWrite = false; break;
    case 'additive':
      Object.assign(blend, keepAlpha, { blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor });
      transparent = true; depthWrite = false; break;
    case 'opaque':
      blend.blending = THREE.NoBlending;
      break;
  }
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: b.vert ?? VERT, fragmentShader: (spot ? PORTRAIT : COMMON) + (role ? withDeath(b.frag, role) : b.frag), transparent, depthWrite,
    side: THREE.DoubleSide, ...blend,
  }) as SceneMaterial;
  if (def.name === 'FX_Wind1' && b.uniforms.place) windCurls(mat);
  if (b.depthWrite) mat.depthWrite = true;
  if (b.cull || def.oneSided) mat.side = THREE.FrontSide;
  if (b.depthAlways) mat.depthFunc = THREE.AlwaysDepth;
  mat.userData = { def, family: b.family, queue: def.queue > 0 ? def.queue : transparent ? 3000 : 2000, ...(b.clip && { clip: b.clip }) };
  return mat;
}

/**
 * An opaque material drawn see-through while its actor fades, and back. Its blending goes with it: left at three's
 * default, an opaque material got `#define OPAQUE` and with it a second program of the same code (11 of a replay's 56).
 */
export function seeThrough(mat: THREE.Material, on: boolean): void {
  mat.transparent = on;
  mat.blending = on ? THREE.NormalBlending : THREE.NoBlending;
}

/**
 * A badge its own star shines behind: the bolt and the heart lie 0.05 over `FX_StarBurst`, and their shader writes depth in
 * the client (`Hero/Unlit/Unlit_TextureColor`: ZWrite On). Ours fades by its alpha and writes none, so the star hid them.
 */
export function overItsStar(badge: THREE.Object3D): void {
  for (const m of badge.children) if (m instanceof THREE.Mesh) for (const mat of [m.material as THREE.Material | THREE.Material[]].flat()) mat.depthWrite = true;
}

/** Material slot that takes a per-card texture (the portrait). */
export function setMainTexture(mat: THREE.ShaderMaterial, tex: THREE.Texture | null): void {
  const u = mat.uniforms.map;
  if (u) u.value = tex;
}
