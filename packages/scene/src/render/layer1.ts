import * as THREE from 'three';
import type { MatDef, TexGetter, TexRef } from './materials.ts';

/**
 * Layer 1 of `Uber/UberCardBack` with `_LAYER1_FLOWMAP` (the first place's flame): blended as the pixel program does
 * (docs/assets.md "Leaderboard"), its UV moved by the flow map in two phases half a cycle apart. The vertex program is
 * not read: speeds and strength by the recording (14:46) (допущение).
 */
export const LAYER1_GLSL = /* glsl */ `
uniform sampler2D l1Tex; uniform sampler2D l1Flow; uniform sampler2D l1Mask;
uniform vec4 l1Color; uniform vec4 l1Blend; uniform vec4 l1Sel; uniform vec4 l1FlowScale; uniform vec4 l1FlowMove;
vec3 layer1(vec3 base, vec2 uv, float t) {
  if (uSimple > 0.5) return base;
  float m = min(dot(texture2D(l1Mask, uv), l1Sel), 1.0);
  if (m <= 0.0) return base;
  vec2 flow = (texture2D(l1Flow, uv).rg - 0.5) * 2.0 * l1FlowScale.xy * 0.06;
  float cycle = t * 0.25 * l1FlowMove.z;
  float p0 = fract(cycle); float p1 = fract(cycle + 0.5);
  vec2 luv = uv + vec2(0.0, -t * 0.35 * l1FlowMove.w * 4.0);
  vec4 a = texture2D(l1Tex, luv - flow * p0); vec4 b = texture2D(l1Tex, luv - flow * p1);
  vec4 f = mix(a, b, abs(p0 - 0.5) * 2.0);
  vec3 c = f.rgb * l1Color.rgb * l1Color.a;
  vec3 r = base + l1Blend.x * c + l1Blend.y * base * c;
  return mix(base, r, clamp(m * f.a, 0.0, 1.0));
}`;

/** The uniforms of `LAYER1_GLSL` from the material, or null when it has no flow-mapped layer 1. */
export function layer1Uniforms(def: MatDef, get: TexGetter): Record<string, THREE.IUniform> | null {
  const tex = def.tex._Layer1_Tex, flow = def.tex._Layer1_FlowTex, mask = def.tex._MaskTex;
  if (!tex || !flow || !mask) return null;
  const v = (k: string, d: readonly number[]): THREE.Vector4 => {
    const c = def.colors[k] ?? d;
    return new THREE.Vector4(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 0);
  };
  const wrap = (ref: TexRef): THREE.Texture => get({ ...ref, clamp: [false, false] });
  return {
    l1Tex: { value: wrap(tex) }, l1Flow: { value: wrap(flow) }, l1Mask: { value: get(mask) },
    l1Color: { value: v('_Layer1_Color', [1, 1, 1, 1]) }, l1Blend: { value: v('_Layer1_Blend', [0, 0, 0, 0]) },
    l1Sel: { value: v('_Layer1_Mask', [1, 0, 0, 0]) }, l1FlowScale: { value: v('_Layer1_FlowScale', [1, 1, 0.5, 0.5]) },
    l1FlowMove: { value: v('_Layer1_FlowTranslate', [0, 0, 0, 0]) },
  };
}
