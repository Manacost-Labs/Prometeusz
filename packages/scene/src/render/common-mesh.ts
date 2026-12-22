// A mesh drawn with `FX/CommonFX` (`commonfx.ts`): an effect's (`fx/meshes.ts`) or a part of the table's that a clip lights.
import * as THREE from 'three';
import { COMMON_CURVES, COMMON_FRAG, COMMON_TIME, COMMON_VERT, commonUniforms, type CommonDef } from './commonfx.ts';
import type { SceneMaterial, TexGetter, TexRef } from './materials.ts';

/** Unity's `BlendMode` numbers `FX/CommonFX` takes its factors from. */
const FACTORS: Readonly<Record<number, THREE.BlendingSrcFactor>> = {
  0: THREE.ZeroFactor, 1: THREE.OneFactor, 2: THREE.DstColorFactor, 3: THREE.SrcColorFactor, 4: THREE.OneMinusDstColorFactor,
  5: THREE.SrcAlphaFactor, 6: THREE.OneMinusSrcColorFactor, 7: THREE.DstAlphaFactor, 8: THREE.OneMinusDstAlphaFactor, 10: THREE.OneMinusSrcAlphaFactor,
};

/** A pool material of the shader; `slot` names its textures, `texture` gives them. */
export function commonMesh(
  def: CommonDef & { readonly id: string; readonly name?: string; readonly shader: string; readonly queue?: number },
  slot: (id: string) => Omit<TexRef, 'scale' | 'offset'> | null, texture: TexGetter, fade: { value: number } = { value: 1 },
): SceneMaterial {
  const get = (id: string): THREE.Texture | null => {
    const s = slot(id);
    return s ? texture({ ...s, scale: [1, 1], offset: [0, 0] }) : null;
  };
  const m = new THREE.ShaderMaterial({
    vertexShader: `#define COMMON_TIME ${COMMON_TIME}\nattribute vec4 color4;\n${COMMON_VERT}
      void main() { common_(uv, color4, (modelMatrix * vec4(position, 1.0)).xyz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${COMMON_FRAG}\nuniform float uFade;\nvoid main() { gl_FragColor = common_() * uFade; }`,
    uniforms: { ...commonUniforms(def, get), uFade: fade },
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    // The page never shows through the canvas (`render/materials.ts`).
    blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    blendSrc: FACTORS[def.floats._SrcBlendOutline ?? 1] ?? THREE.OneFactor,
    blendDst: (FACTORS[def.floats._DstBlendOutline ?? 10] ?? THREE.OneMinusSrcAlphaFactor) as THREE.BlendingDstFactor,
  }) as SceneMaterial;
  m.userData = { def: { name: def.name ?? def.id, shader: def.shader, queue: def.queue ?? -1, tex: {}, floats: def.floats, colors: def.colors }, family: 'premultiplied', queue: 3000 };
  return m;
}

const COMPONENT: Readonly<Record<string, number | undefined>> = { r: 0, g: 1, b: 2, a: 3, x: 0, y: 1, z: 2, w: 3 };

/** Sets a property of the material as a clip moves it (`_LastColor.g`, `_MainTex_ST.x`, `_AlphaMul`). */
export function commonFloat(m: THREE.ShaderMaterial, attr: string, value: number): void {
  const [prop = '', component] = attr.split('.');
  const u = m.uniforms[COMMON_CURVES[prop] ?? ''];
  const c = component === undefined ? undefined : COMPONENT[component];
  if (u?.value instanceof THREE.Vector4) {
    if (c !== undefined) u.value.setComponent(c, value);
  } else if (u && component === undefined) u.value = value;
}
