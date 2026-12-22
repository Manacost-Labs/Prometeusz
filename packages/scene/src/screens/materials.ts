// Shader families only the screens use, beside the scene's (`render/materials.ts`): transparent unlit textures (the
// name ribbon, the Reroll token, the banner), the desaturated Confirm before a pick and the end screen's frames. Not
// disassembled: drawn as their names say (допущение); everything else goes to the scene's families.
import * as THREE from 'three';
import { LAYER1_GLSL, layer1Uniforms, makeMaterial, shared, type ActorFx, type MatDef, type SceneMaterial, type TexGetter } from '../render/materials.ts';

const VERT = /* glsl */ `
uniform vec4 st0; varying vec2 vUv;
void main(){ vUv = uv * st0.xy + st0.zw; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

type Look = 'alpha' | 'cutout' | 'desaturate';

/** Unity shaders of the screens this module draws itself, and how. */
const LOOKS: Readonly<Record<string, Look>> = {
  'Unlit/Transparent': 'alpha',
  'Hero/Unlit_Transparent': 'alpha',
  'Hero/FX_Wind_Unlit': 'alpha',
  'Uber/UberCardBack': 'cutout',
  'Hero/Unlit/Unlit_Texture_Desaturate': 'desaturate',
};

const FRAG: Readonly<Record<Look, string>> = {
  alpha: `uniform sampler2D map; uniform vec4 tint; uniform float uFade; varying vec2 vUv;
    void main(){ vec4 t = texture2D(map, vUv) * tint; gl_FragColor = vec4(t.rgb, t.a * uFade); }`,
  cutout: `uniform sampler2D map; uniform float uFade; varying vec2 vUv;
    void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(t.rgb, uFade); }`,
  // Grey by luminance (`_Desaturate` 1), pulled to `_AvgLum` by `_Contrast`, times `_Intensity`.
  desaturate: `uniform sampler2D map; uniform float desat; uniform float avgLum; uniform float contrast; uniform float inten; uniform float uFade; varying vec2 vUv;
    void main(){ vec4 t = texture2D(map, vUv); float l = dot(vec3(0.3, 0.59, 0.11), t.rgb);
      vec3 c = mix(mix(t.rgb, vec3(l), desat), vec3(avgLum), contrast) * inten; gl_FragColor = vec4(c, uFade); }`,
};

/** A material of a screen's part: the screens' own families, else the scene's. */
export function screenMaterial(def: MatDef, get: TexGetter, fx: ActorFx): SceneMaterial {
  const look = LOOKS[def.shader];
  if (!look) return makeMaterial(def, get, fx);
  const slot = def.tex._MainTex;
  const c = def.colors._Color ?? [1, 1, 1, 1];
  const f = (k: string, d: number): number => def.floats[k] ?? d;
  const transparent = look === 'alpha';
  // The first place's frame: the flame of its wings (layer 1 of `Uber/UberCardBack`, P2g; `LAYER1_GLSL`).
  const l1 = look === 'cutout' ? layer1Uniforms(def, get) : null;
  const frag = l1
    ? `uniform sampler2D map; uniform float uFade; uniform float time; uniform float uSimple; varying vec2 vUv; ${LAYER1_GLSL}
      void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(layer1(t.rgb, vUv, time), uFade); }`
    : FRAG[look];
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: slot ? get(slot) : null },
      st0: { value: slot ? new THREE.Vector4(slot.scale[0], slot.scale[1], slot.offset[0], slot.offset[1]) : new THREE.Vector4(1, 1, 0, 0) },
      tint: { value: new THREE.Vector4(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, c[3] ?? 1) },
      desat: { value: f('_Desaturate', 1) },
      avgLum: { value: f('_AvgLum', 0.5) },
      contrast: { value: f('_Contrast', 0) },
      inten: { value: f('_Intensity', 1) },
      uFade: fx.fade,
      ...(l1 ? { ...l1, time: shared.time, uSimple: shared.simple } : {}),
    },
    vertexShader: VERT,
    fragmentShader: frag,
    transparent,
    depthWrite: !transparent,
    side: THREE.DoubleSide,
    // The canvas' alpha stays the table's (as the scene's own blends keep it). An opaque look: `seeThrough`'s note.
    ...(!transparent ? { blending: THREE.NoBlending } : { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }),
  }) as SceneMaterial;
  mat.userData = { def, family: transparent ? 'alpha' : 'opaque', queue: def.queue > 0 ? def.queue : transparent ? 3000 : 2000 };
  return mat;
}
