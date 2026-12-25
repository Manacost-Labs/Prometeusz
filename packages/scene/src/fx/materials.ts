// The particle material: one shader program for every system (render mode, blending and colour rule are uniforms
// and blend state, not program variants), so warming it up at load compiles it once and no frame of a step links a
// program. Colour = texture x material colour x `mul` x vertex colour (K3a, docs/assets.md "Drawing"), blended with
// the material's Unity factors in gamma space as the rest of the scene.
import * as THREE from 'three';
import { CAMERA, rotate } from '../layout.ts';
import { COMMON_FRAG, COMMON_TIME, COMMON_VERT, commonUniforms, type CommonDef } from '../render/commonfx.ts';
import { hasFormula } from '../render/formulas.ts';
import { shared } from '../render/materials.ts';
import { num } from './curves.ts';
import type { EffectData, MaterialData } from './types.ts';

const VERT = /* glsl */ `
attribute vec4 iPos;   // x, y, z (Unity world), rotation about the view or vertical axis (rad)
attribute vec4 iSize;  // width, height, stretched length or mesh depth, rotation about Y (mesh, rad)
attribute vec4 iColor;
attribute vec4 iUv;    // sheet frame: offset, scale
attribute vec4 iVel;   // velocity (Unity world), rotation about X (mesh, rad)
uniform int uMode;     // 0 billboard, 1 stretched, 2 horizontal, 3 vertical, 4 mesh
uniform int uAlign;    // mesh: 0 facing the view, else the world's axes
uniform int uFrame;    // a finisher's system: 1 lies in uBasis (Unity's Local and World alignment), 2 along its velocity
uniform mat3 uBasis;
uniform vec3 uPivot;   // moves the shape before it turns, in its own sizes
uniform vec3 uStretch; // the node's own scale along its axes over its X: taken by a mesh after it turned
uniform float uMaxSize;
uniform vec4 uTexST;
uniform vec3 uCamRight; uniform vec3 uCamUp; uniform vec3 uCamFwd;
varying vec2 vUv;
varying vec4 vColor;
vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
// Unity applies Euler rotations Z, then X, then Y.
vec3 rotZXY(vec3 p, vec3 r) {
  p.xy = rot2(p.xy, r.z);
  p.yz = rot2(p.yz, r.x);
  p.zx = rot2(p.zx, r.y);
  return p;
}
// The largest size at the particle's depth: uMaxSize of the frame's height (Unity's max particle size); an orthographic
// camera (a window's) sees one height at every depth.
float most(float depth) { return uMaxSize * 2.0 * (projectionMatrix[3][3] == 1.0 ? 1.0 : depth) / projectionMatrix[1][1]; }
float capped(float s, float depth) { return min(s, most(depth)); }
void place() {
  vColor = iColor;
  vUv = (iUv.xy + uv * iUv.zw) * uTexST.xy + uTexST.zw;
  vec3 c = iPos.xyz;
  bool along = uFrame == 2 && dot(iVel.xyz, iVel.xyz) > 1e-6;
  if (uFrame == 1 || along) {
    mat3 basis = uBasis;
    if (along) {
      vec3 z = normalize(iVel.xyz), y = cross(z, uCamFwd);
      y = dot(y, y) > 1e-6 ? normalize(y) : uCamRight;
      basis = mat3(cross(y, z), y, z);
    }
    vec3 size = uMode == 4 ? iSize.xyz : vec3(iSize.xy, 0.0);
    if (uMode != 4) {
      float far = max(-(viewMatrix * modelMatrix * vec4(c, 1.0)).z, 1e-3);
      size *= min(1.0, most(far) / max(max(iSize.x, iSize.y), 1e-6));
    }
    vec3 m = basis * (uStretch * rotZXY((position + uPivot) * size, vec3(iVel.w, iSize.w, iPos.w)));
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(c + m, 1.0);
    WORLD(c + m)
    return;
  }
  if (uMode == 4) {
    vec3 m = uStretch * rotZXY(position * vec3(iSize.x, iSize.y, iSize.z), vec3(iVel.w, iSize.w, iPos.w));
    if (uAlign == 0) m = m.x * uCamRight + m.y * uCamUp + m.z * uCamFwd;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(c + m, 1.0);
    WORLD(c + m)
    return;
  }
  vec4 mv = viewMatrix * modelMatrix * vec4(c, 1.0);
  float depth = max(-mv.z, 1e-3);
  vec2 q = position.xy;
  if (uMode == 2) {
    vec2 r = rot2(q * iSize.xy * min(1.0, most(depth) / max(max(iSize.x, iSize.y), 1e-6)), -iPos.w);
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(c + vec3(r.x, 0.0, -r.y), 1.0);
    WORLD(c + vec3(r.x, 0.0, -r.y))
    return;
  }
  vec3 mid = mv.xyz;
  if (uMode == 1) {
    vec3 vv = (viewMatrix * modelMatrix * vec4(iVel.xyz, 0.0)).xyz;
    vec2 d = length(vv.xy) > 1e-5 ? normalize(vv.xy) : vec2(0.0, 1.0);
    vec2 n = vec2(-d.y, d.x);
    // The head at the particle, the tail behind it along -velocity (Unity's stretched billboard).
    mv.xy += n * q.x * capped(iSize.x, depth) + d * (q.y - 0.5) * iSize.z;
  } else if (uMode == 3) {
    vec2 r = q * vec2(capped(iSize.x, depth), capped(iSize.y, depth));
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    mv.xyz += vec3(r.x, 0.0, 0.0) + normalize(up) * r.y;
  } else {
    mv.xy += rot2((q + uPivot.xy) * vec2(capped(iSize.x, depth), capped(iSize.y, depth)), iPos.w);
  }
  gl_Position = projectionMatrix * mv;
  WORLD(c + (mv.xyz - mid) * mat3(viewMatrix * modelMatrix))
}`;
/** A plain particle needs no place of its corners in the world. */
const PLAIN = '\n#define WORLD(p)\n';
const CORNER = '\nvec3 corner;\n#define WORLD(p) corner = p;\n';

/** The Fatigue smoke's tint in the dark of a puff's picture and in its full light: допущение, by eye. */
const SMOKE = { fold: 0.35, billow: 2.3 };

const FRAG = /* glsl */ `
#define SMOKE_FOLD ${SMOKE.fold.toFixed(2)}
#define SMOKE_BILLOW ${SMOKE.billow.toFixed(2)}
uniform sampler2D uTex;
uniform float uHasTex;
uniform vec4 uTint;
uniform float uMul;
uniform float uVC;
uniform vec3 uLight;
uniform float uLit;      // how much of the table's ambient light the colour takes
uniform vec3 ambient;
uniform int uBlend;    // 0 as the blend state says, 2 multiply (towards white by alpha), 5 opaque, 6 premultiplied, 7 add-multiply, 8 sneaky smoke, 9 colour as alpha
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 t = uHasTex > 0.5 ? texture2D(uTex, vUv) : vec4(1.0);
  vec4 vc = mix(vec4(1.0), vColor, uVC);
  vec4 c = uMul * vc * uTint * t;
  c.rgb *= uLight * (vec3(1.0) + uLit * (ambient - vec3(1.0)));
  if (uBlend == 2) { gl_FragColor = vec4(mix(vec3(1.0), c.rgb, clamp(c.a, 0.0, 1.0)), 1.0); return; }
  if (uBlend == 5) { if (t.a < 0.3) discard; c.a = 1.0; }
  if (uBlend == 6) c.rgb *= c.a;
  // Add-multiply: the colour adds, the alpha darkens under it only as much as the colour is bright (a black start
  // of the gradient draws nothing; допущение, the program is not read).
  if (uBlend == 7) c.a *= max(c.r, max(c.g, c.b));
  // Sneaky smoke (the Fatigue card's): the light the additive puff would add is how much its tint covers. It nears full
  // cover and does not stop at it, so many puffs still end softly, and a puff's own picture shades it from the dark of its
  // folds to the light of its billows round the tint: both допущение, until the program's formula is in the pack.
  if (uBlend == 8) {
    vec4 l = uMul * vc * t;
    float light = max(t.r, max(t.g, t.b));
    gl_FragColor = vec4(uTint.rgb * mix(SMOKE_FOLD, SMOKE_BILLOW, light), (1.0 - exp(-max(l.r, max(l.g, l.b)) * l.a)) * uTint.a);
    return;
  }
  // Colour as alpha (the ice's burst of mist): the texture has no alpha, its light is how much of the plain colour covers.
  if (uBlend == 9) c = uMul * vc * uTint * vec4(1.0, 1.0, 1.0, dot(vec3(0.3, 0.59, 0.11), t.rgb));
  gl_FragColor = c;
}`;

const FACTOR: Readonly<Record<string, THREE.BlendingSrcFactor>> = {
  Zero: THREE.ZeroFactor, One: THREE.OneFactor, DstColor: THREE.DstColorFactor, SrcColor: THREE.SrcColorFactor,
  OneMinusDstColor: THREE.OneMinusDstColorFactor, SrcAlpha: THREE.SrcAlphaFactor, OneMinusSrcColor: THREE.OneMinusSrcColorFactor,
  DstAlpha: THREE.DstAlphaFactor, OneMinusDstAlpha: THREE.OneMinusDstAlphaFactor, SrcAlphaSaturate: THREE.SrcAlphaSaturateFactor,
  OneMinusSrcAlpha: THREE.OneMinusSrcAlphaFactor,
};

/** `BaconBoard` ambient + key light (render/materials.ts): what a lit debris piece gets facing the light. */
const AMBIENT_KEY = [0.8015 + 0.3, 0.6781 + 0.3, 0.607 + 0.3] as const;
/**
 * Shaders lit in the game: a hero's rubble (`Hero/Diffuse`) under the table's ambient and key light; card debris
 * (`Custom/Card/SelfIlluminDiffuse`, `_Illum` 0.95) glows by itself on top of it (допущение: the program is not read).
 */
function lightOf(shader: string): THREE.Vector3 {
  if (/SelfIllum/.test(shader)) return new THREE.Vector3(...AMBIENT_KEY.map((v) => v + 0.95));
  if (/Diffuse/.test(shader)) return new THREE.Vector3(...AMBIENT_KEY);
  return new THREE.Vector3(1, 1, 1);
}

const AXES = {
  right: rotate(CAMERA.quat, [1, 0, 0]),
  up: rotate(CAMERA.quat, [0, 1, 0]),
  fwd: rotate(CAMERA.quat, [0, 0, 1]),
};

/** `Particles_Transparent_ColorAsAlpha`: the texture's light is the alpha (its formula; `_AlphaIntensity` is 1 in every material of the particles). */
const COLOR_AS_ALPHA = /ColorAsAlpha/;

/** The program of the smoke, the dust and the debris. */
const TRANSPARENT = 'Hero/Particle/Particles_Transparent';

/** The effect with what its `Particles_Transparent` take of their pool materials: particles.json has neither `_Alpha` nor `_LightingBlend`. */
export function withPool<T extends EffectData>(e: T, pool: ReadonlyMap<string, { readonly floats: Readonly<Record<string, number>> }>): T {
  const materials = e.materials.map((m) => {
    const f = m?.shader === TRANSPARENT ? pool.get(m.id)?.floats : undefined;
    const { _Alpha: alpha = 1, _LightingBlend: lit = 0 } = f ?? {};
    return m && (alpha !== 1 || lit !== 0) ? { ...m, alpha, lit } : m;
  });
  return { ...e, materials };
}

/** Blend state of a material: three's factors and the fragment rule. */
export function blendOf(mat: MaterialData | null): { src: THREE.BlendingSrcFactor; dst: THREE.BlendingDstFactor; rule: number; opaque: boolean } {
  const src = mat?.src ?? 'SrcAlpha';
  const dst = mat?.dst ?? 'OneMinusSrcAlpha';
  const f = (k: string, d: THREE.BlendingSrcFactor): THREE.BlendingSrcFactor => FACTOR[k] ?? d;
  if (src === 'One' && dst === 'Zero') return { src: THREE.OneFactor, dst: THREE.ZeroFactor, rule: 5, opaque: true };
  const shader = mat?.shader ?? '';
  // `Custom/FX/FX_SneakySmoke` (fx/world.ts SEEN_AS): its dark colour blended over by the puff's light.
  if (/SneakySmoke/.test(shader)) return { src: THREE.SrcAlphaFactor, dst: THREE.OneMinusSrcAlphaFactor, rule: 8, opaque: false };
  const rule = src === 'Zero' && dst === 'SrcColor' ? 2 : /Premultiply/.test(shader) ? 6 : /AddMultiply/.test(shader) ? 7
    : COLOR_AS_ALPHA.test(shader) ? 9 : 0;
  return { src: f(src, THREE.SrcAlphaFactor), dst: f(dst, THREE.OneMinusSrcAlphaFactor) as THREE.BlendingDstFactor, rule, opaque: false };
}

/**
 * The colour multiplier: the material's `mul`, and x2 more for the legacy `_TintColor` of `Particles_Transparent`
 * (its `_Intensity` is `mul`; its `_ColorAsAlpha` sister has a plain white tint): at x1 the purchase's coins were dark half-transparent discs (QA K3b Q4, video 35.05).
 */
export function mulOf(mat: MaterialData | null): number {
  const m = num(mat?.mul, 1);
  const base = Number.isFinite(m) ? m : 1;
  return mat?.colorProp === '_TintColor' && mat.mulFrom === 'intensity' && !COLOR_AS_ALPHA.test(mat.shader) ? base * 2 : base;
}

export interface ParticleLook {
  mode: number;
  align: number;
  maxSize: number;
  /** A finisher's system: how it is turned (`uFrame`) and its pivot, in the sizes of its quad or mesh. */
  frame?: number;
  pivot?: readonly number[];
  /** `Sys.stretch` of a mesh. */
  stretch?: readonly number[] | undefined;
}

/** Unity's alignment of a finisher's quads and meshes: World and Local lie in a basis, Velocity along the flight. */
export function frameOf(mode: number, align: number): number {
  if (mode !== 0 && mode !== 4) return 0;
  return align === 1 || align === 2 ? 1 : align === 4 ? 2 : 0;
}

function lookUniforms(look: ParticleLook): Record<string, THREE.IUniform> {
  return {
    uMode: { value: look.mode },
    uAlign: { value: look.align },
    uFrame: { value: look.frame ?? 0 },
    uBasis: { value: new THREE.Matrix3() },
    uPivot: { value: new THREE.Vector3(...(look.pivot ?? [0, 0, 0])) },
    uStretch: { value: new THREE.Vector3(...(look.stretch ?? [1, 1, 1])) },
    uMaxSize: { value: look.maxSize > 0 ? look.maxSize : 1000 },
    uCamRight: { value: new THREE.Vector3(...AXES.right) },
    uCamUp: { value: new THREE.Vector3(...AXES.up) },
    uCamFwd: { value: new THREE.Vector3(...AXES.fwd) },
  };
}

/** A system drawn with `FX/CommonFX` (`render/commonfx.ts`) by its pool material `def`. */
export function commonParticles(mat: MaterialData, def: CommonDef, get: (id: string) => THREE.Texture | null, look: ParticleLook): THREE.ShaderMaterial {
  const b = blendOf(mat);
  return new THREE.ShaderMaterial({
    vertexShader: `#define COMMON_TIME ${COMMON_TIME}\n${CORNER}${VERT}\n${COMMON_VERT}\nvoid main() { place(); common_(iUv.xy + uv * iUv.zw, iColor, corner); }`,
    fragmentShader: `${COMMON_FRAG}\nvoid main() { gl_FragColor = common_(); }`,
    uniforms: { ...commonUniforms(def, get), uTexST: { value: new THREE.Vector4(1, 1, 0, 0) }, ...lookUniforms(look) },
    transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending, blendSrc: b.src, blendDst: b.dst,
  });
}

/** The material of one system: its texture (or none), colour, blending and how its particles are drawn. */
export function particleMaterial(mat: MaterialData | null, tex: THREE.Texture | null, look: ParticleLook): THREE.ShaderMaterial {
  const tint = mat?.tint ?? [1, 1, 1, 1];
  const st = mat?.texST ?? [1, 1, 0, 0];
  const b = blendOf(mat);
  // The formula of the colour as alpha counts the colour twice, its alpha once.
  const formula = hasFormula(mat?.shader ?? '');
  // By its formula the `_Intensity` of `Particles_Transparent` is on the colour alone and `_Alpha` on the alpha; the 2 on both.
  const own = formula && mat?.shader === TRANSPARENT;
  const k = own ? mulOf(mat) / 2 : b.rule === 9 && formula ? 2 : 1;
  const m = new THREE.ShaderMaterial({
    vertexShader: `${PLAIN}${VERT}\nvoid main() { place(); }`,
    fragmentShader: FRAG,
    uniforms: {
      uTex: { value: tex },
      uHasTex: { value: tex ? 1 : 0 },
      uTint: { value: new THREE.Vector4(num(tint[0], 1) * k, num(tint[1], 1) * k, num(tint[2], 1) * k, num(tint[3], 1) * (own ? mat.alpha ?? 1 : 1)) },
      uMul: { value: own ? 2 : mulOf(mat) },
      uVC: { value: mat?.vertexColor === false ? 0 : 1 },
      uLight: { value: lightOf(mat?.shader ?? '') },
      uLit: { value: own ? mat.lit ?? 0 : 0 },
      ambient: shared.ambient,
      uBlend: { value: b.rule },
      uTexST: { value: new THREE.Vector4(st[0] ?? 1, st[1] ?? 1, st[2] ?? 0, st[3] ?? 0) },
      ...lookUniforms(look),
    },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: b.opaque || mat?.zWrite === true,
    depthTest: true,
  });
  if (b.opaque) {
    m.blending = THREE.NoBlending;
  } else {
    m.blending = THREE.CustomBlending;
    m.blendSrc = b.src;
    m.blendDst = b.dst;
  }
  return m;
}
