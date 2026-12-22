// The programs of the signature cards (docs/assets.md "Signature cards", `scene/shaders.json`): each line is a line of the
// pack's formula. Only a material marked `signature` (`constructed/signature-recipes.ts`) is drawn by them: some of these
// shaders are drawn on the other cards and tables by looks fitted to recordings before the formulas were read.
import * as THREE from 'three';
import type { Program } from './formulas.ts';
import type { TexRef } from './materials.ts';

const HALF = [0.5, 0.5, 0.5, 0.5] as const;
/** The clock of the client's programs: seconds / 20. */
const T = 'time * 0.05';

/** A moving layer of `Uber/UberCardBack`: nothing when it neither blends nor bends. */
const LAYERS = [1, 2, 3] as const;

const uberCardBack: Program = ({ T: tex, col, f, u }, def, get) => {
  const on = LAYERS.filter((n) => def.tex._MaskTex !== undefined && def.tex[`_Layer${String(n)}_Tex`] !== undefined
    && [...(def.colors[`_Layer${String(n)}_Blend`] ?? []), ...(def.colors[`_Layer${String(n)}_Distortion`] ?? [])].some((x) => x !== 0));
  const flow = on.includes(1) && def.keywords?.includes('_LAYER1_FLOWMAP') === true && def.tex._Layer1_FlowTex !== undefined;
  const map = (slot: string): THREE.Texture | null => {
    const r: TexRef | undefined = def.tex[slot];
    return r ? get({ ...r, scale: [1, 1], offset: [0, 0] }) : null;
  };
  u.seed = { value: f('_Seed') };
  if (on.length > 0) u.maskT = { value: tex('_MaskTex') };
  const decl: string[] = [];
  const vec = (name: string, prop: string, d: readonly number[]): void => {
    u[name] = { value: col(prop, d) };
    decl.push(`uniform vec4 ${name};`);
  };
  for (const n of on) {
    const p = `_Layer${String(n)}_`, k = String(n);
    u[`tex${k}`] = { value: map(`${p}Tex`) };
    decl.push(`uniform sampler2D tex${k};`);
    vec(`rot${k}`, `${p}Rotate`, [0, 0, 0.5, 0.5]);
    vec(`scl${k}`, `${p}Scale`, [1, 1, 0.5, 0.5]);
    vec(`mov${k}`, `${p}Translate`, [0, 0, 0, 0]);
    vec(`msk${k}`, `${p}Mask`, [0, 0, 0, 0]);
    vec(`cl${k}`, `${p}Color`, [1, 1, 1, 1]);
    vec(`bl${k}`, `${p}Blend`, [0, 0, 0, 0]);
    vec(`bend${k}`, `${p}Distortion`, [0, 0, 0, 0]);
  }
  if (flow) {
    u.flowT = { value: map('_Layer1_FlowTex') };
    decl.push('uniform sampler2D flowT;');
    vec('flowS', '_Layer1_FlowScale', [1, 1, 0.5, 0.5]);
    vec('flowM', '_Layer1_FlowTranslate', [0, 0, 0, 0]);
  }
  const at = (n: number, moved: string): string => `place(vUv, rot${String(n)}, scl${String(n)}, mov${String(n)}, T) + ${moved}`;
  const has = (n: 1 | 2 | 3): boolean => on.includes(n);
  const first = flow
    ? `vec4 f1 = texture2D(flowT, ${at(1, 'w2.zw')}); vec2 s1 = flowS.zw - flowM.xy;
        vec4 t1 = texture2D(tex1, (f1.xy - s1) * flowS.xy + s1 + flowM.xy + T * flowM.zw); t1.a *= f1.b;`
    : `vec4 t1 = texture2D(tex1, ${at(1, 'w2.zw')});`;
  return {
    family: 'opaque', uniforms: u,
    frag: `uniform sampler2D map; uniform float seed; ${on.length > 0 ? 'uniform sampler2D maskT;' : ''} ${decl.join(' ')}
      vec2 place(vec2 uv, vec4 rot, vec4 scl, vec4 mov, float T){ vec2 pivot = rot.zw - mov.xy; float a = rot.x + T * rot.y; vec2 d = uv - pivot;
        vec2 p = pivot + vec2(cos(a) * d.x + sin(a) * d.y, cos(a) * d.y - sin(a) * d.x); vec2 s = scl.zw - mov.xy;
        return (p - s) * scl.xy + s + mov.xy + T * mov.zw; }
      vec4 layer(vec4 c, float a, vec4 s, vec4 B){ vec4 n = B.w > 0.0 ? mix(c, s, clamp(s.a * B.w, 0.0, 1.0)) : c;
        n += n * s * B.y; n += s * B.x;
        if (B.z > 0.0) n = mix(c, mix(2.0 * n * s, 1.0 - 2.0 * (1.0 - n) * (1.0 - s), step(0.5, n)), B.z);
        return c + a * (n - c); }
      void main(){ vec4 c;
        if (uSimple > 0.5) c = texture2D(map, vUv);
        else { ${on.length === 0 ? 'c = texture2D(map, vUv);' : `
        float T = seed + ${T}; vec4 m = texture2D(maskT, vUv); vec4 w3 = vec4(0.0); vec4 w2 = vec4(0.0); vec2 w1 = vec2(0.0);
        ${has(3) ? `float a3 = min(1.0, dot(m, msk3)); vec4 t3 = texture2D(tex3, ${at(3, 'vec2(0.0)')}); a3 *= t3.a; w3 = a3 * t3.xyxy * bend3;` : ''}
        ${has(2) ? `float a2 = min(1.0, dot(m, msk2)); vec4 t2 = texture2D(tex2, ${at(2, 'w3.zw')}); a2 *= t2.a; w2 = a2 * t2.xyxy * bend2;` : ''}
        w2 += w3;
        ${has(1) ? `float a1 = min(1.0, dot(m, msk1)); ${first} a1 *= t1.a; w1 = a1 * t1.xy * bend1.xy;` : ''}
        c = texture2D(map, vUv + w2.xy + w1);
        ${has(1) ? 'c = layer(c, a1, t1 * cl1 * cl1.a, bl1);' : ''}
        ${has(2) ? 'c = layer(c, a2, a2 * t2 * cl2 * cl2.a, bl2);' : ''}
        ${has(3) ? 'c = layer(c, a3, a3 * t3 * cl3 * cl3.a, bl3);' : ''}
        c = clamp(c, 0.0, 1.0);`} }
        gl_FragColor = vec4(fx(c.rgb * lightBlendL()), uFade); }`,
  };
};

export const SIGNATURE_PROGRAMS: Readonly<Record<string, Program | undefined>> = {
  // The frame: an atlas under three moving layers of shine. A layer's own scale and offset are not read.
  'Uber/UberCardBack': uberCardBack,

  // The picture, then the pass that multiplies it by the shadow of the frame. Its own moving layers are not in the pack.
  'Uber/UberGoldenCard': ({ T: tex, u }, def) => {
    const shadow = def.tex._ShadowTex !== undefined;
    if (shadow) u.map2 = { value: tex('_ShadowTex') };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; ${shadow ? 'uniform sampler2D map2;' : ''}
        void main(){ vec3 c = texture2D(map, vUv).rgb * vCol.rgb * lightBlendL()${shadow ? ' * texture2D(map2, vUv1).rgb' : ''}; gl_FragColor = vec4(fx(c), uFade); }`,
    };
  },

  // The oldest frame's picture.
  'Custom/Card/Unlit_Portrait': ({ T: tex, st, col, f, u }, def) => {
    const second = def.tex._SecondTex !== undefined;
    if (second) u.map2 = { value: tex('_SecondTex') };
    u.st1 = { value: st('_SecondTex') };
    u.secondTint = { value: col('_SecondTint', HALF) };
    u.blendI = { value: f('_BlendIntensity', 2) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; ${second ? 'uniform sampler2D map2;' : ''} uniform vec4 tint; uniform vec4 secondTint; uniform float blendI;
        void main(){ vec4 s = ${second ? 'texture2D(map2, vUv1) * secondTint * blendI' : 'vec4(0.0)'}; vec3 m = texture2D(map, vUv).rgb;
          vec3 c = mix(m, m * s.rgb, s.a); gl_FragColor = vec4(fx(min(c, (c + 0.15) * cardL() * tint.rgb)), uFade); }`,
    };
  },

  // The class colour: two classes take a half each, by the mesh's own x.
  'Custom/Card/UnlitDualClassTextureTint': ({ col, f, u, vert }) => {
    u.second = { value: col('_SecondColor') };
    u.two = { value: f('_EnableDualClass') };
    u.edge = { value: new THREE.Vector3(f('_MiddleValue'), f('_FirstColorRightMargin'), f('_SecondColorLeftMargin')) };
    return {
      family: 'opaque', uniforms: u,
      vert: vert.replace('void main(){', 'uniform float two; varying float vX; void main(){ vX = position.x;')
        .replace('vUv = uv * st0.xy', 'vUv = (two > 0.5 ? uv1x : uv) * st0.xy'),
      frag: `uniform sampler2D map; uniform vec4 tint; uniform vec4 second; uniform float two; uniform vec3 edge; varying float vX;
        void main(){ float a = vX - edge.y >= edge.x ? 1.0 : 1.0 - two; float b = vX + edge.z >= edge.x ? 0.0 : two;
          vec3 c = tint.rgb * a + second.rgb * b + (1.0 - a - b); gl_FragColor = vec4(fx(texture2D(map, vUv).rgb * c * cardL()), uFade); }`,
    };
  },

  // The gems: the glow of the moving clouds where the texture's alpha is.
  'Hero/Diffuse/DiffuseAlphaMaskScroller': ({ T: tex, col, f, u }) => {
    u.map2 = { value: tex('_ScrollingTex') };
    u.tint2 = { value: col('_TintColor') };
    u.inten = { value: f('_Intensity', 1) };
    u.tintFx = { value: col('_tint') };
    u.fadeC = { value: col('_Fade') };
    u.speed = { value: new THREE.Vector4(f('_ScaleX', 1), f('_ScaleY', 1), f('_XSpeed'), f('_YSpeed')) };
    return {
      family: 'opaque', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint2; uniform vec4 tintFx; uniform vec4 fadeC; uniform float inten; uniform vec4 speed;
        void main(){ vec4 t = texture2D(map, vUv); float s = uSimple > 0.5 ? 0.0 : texture2D(map2, vUv * speed.xy + ${T} * speed.zw).r;
          vec3 c = (t.rgb + 1.5 * s * tintFx.rgb * t.a * inten) * fadeC.rgb * tint2.rgb * lightBlendL(); gl_FragColor = vec4(fx(c), uFade); }`,
    };
  },

  // The gem's shadow.
  'Hero/Multiply/Multiply_AlphaFade': ({ u }) => ({
    family: 'multiply', uniforms: u,
    frag: `uniform sampler2D map; uniform vec4 tint;
      void main(){ gl_FragColor = vec4(1.0 + tint.a * uFade * (texture2D(map, vUv).rgb - 1.0), 0.0); }`,
  }),

  // The shield of a stealthed minion.
  'Custom/Card/UnlitTransparent': ({ u }) => ({
    family: 'alpha', uniforms: u,
    frag: `uniform sampler2D map; uniform vec4 tint;
      void main(){ vec4 k = vCol * tint; k.rgb *= lightBlendL(); vec4 t = texture2D(map, vUv) * k; gl_FragColor = vec4(fx(t.rgb), t.a * uFade); }`,
  }),

  // The gleam over a new taunt shield: `_ScrollX` and `_ScrollY` are where the FSM puts it (`st1`), not speeds.
  'Hero/AddMultiply/AddMultiplyFXScrollingManual': ({ T: tex, f, u }) => {
    u.map2 = { value: tex('_FxTex') };
    u.st1 = { value: new THREE.Vector4(f('_ScaleX', 1), f('_ScaleY', 1), f('_ScrollX'), f('_ScrollY')) };
    u.inten = { value: f('_Intensity', 1) * f('_FxIntensity', 1) };
    return {
      family: 'premultiplied', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform float inten; uniform vec4 st1;
        void main(){ vec4 k = vCol * 2.0 * inten; k.rgb *= lightBlendL(); vec4 t = texture2D(map, vUv); vec4 f = texture2D(map2, vUv * st1.xy + st1.zw);
          gl_FragColor = clamp(vec4(f.rgb * t.rgb * tint.rgb * k.rgb, f.a * t.a * (tint.a - t.a) * k.a), 0.0, 1.0) * uFade; }`,
    };
  },

  // The oldest frame's glass over the lower half of the card.
  'Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll': ({ T: tex, st, f, u }) => {
    const v = (a: string, b: string, d = 0): THREE.Vector2 => new THREE.Vector2(f(a, d), f(b, d));
    u.map2 = { value: tex('_MaskTex') };
    // The shape is by the second UV set, with the main texture's scale and offset.
    u.st1 = { value: st('_MainTex') };
    u.main_ = { value: new THREE.Vector3(f('_ScaleMainX', 1), f('_UVOffsetMainU'), f('_UVOffsetMainV')) };
    u.mainV = { value: v('_ScrollMainX', '_ScrollMainY') };
    u.modS = { value: v('_ScaleModX', '_ScaleModY', 1) };
    u.modV = { value: v('_ScrollModX', '_ScrollModY') };
    u.maskS = { value: v('_ScaleMaskX', '_ScaleMaskY', 1) };
    u.maskV = { value: v('_ScrollMaskX', '_ScrollMaskY') };
    u.maskO = { value: v('_UVOffsetModMaskU', '_UVOffsetModMaskV') };
    u.shapeV = { value: v('_ScrollGMaskX', '_ScrollGMaskY') };
    u.power = { value: new THREE.Vector4(f('_Intensity', 1), f('_ModIntensity', 1), f('_MaskModIntensity', 1), f('_Seed')) };
    return {
      family: 'alpha', uniforms: u,
      frag: `uniform sampler2D map; uniform sampler2D map2; uniform vec4 tint; uniform vec3 main_; uniform vec2 mainV; uniform vec2 modS; uniform vec2 modV;
        uniform vec2 maskS; uniform vec2 maskV; uniform vec2 maskO; uniform vec2 shapeV; uniform vec4 power;
        void main(){ float T = ${T}; vec4 k = vCol * tint * power.x; k.rgb *= lightBlendL();
          float a = texture2D(map2, vUv * modS + T * modV + power.w).r * power.y
            * texture2D(map2, (vUv + maskO) * maskS + T * maskV + power.w).b * power.z * texture2D(map2, vUv1 + T * shapeV).g;
          gl_FragColor = vec4(clamp(texture2D(map, vUv * main_.x + T * mainV + main_.yz).rgb * k.rgb, 0.0, 1.0), clamp(a * k.a, 0.0, 1.0) * uFade); }`,
    };
  },
};
