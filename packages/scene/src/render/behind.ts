// What stands behind an end screen: the table out of focus and nearly without colour, as the client's full-screen effect
// shows it. The table is drawn and blurred once, in a small picture; the end screen's own parts go over it, sharp.
import * as THREE from 'three';
import type { Viewport } from './view.ts';

/**
 * The look, measured on the client's own end screens (docs/scene.md, "Behind the end screen"): the pack holds no number of
 * this effect, the client's code sets it. `grey`: how far every colour goes to its brightness; `blur`: the Gaussian's
 * sigma, a share of the frame's height. The brightness stays, to the corners.
 */
export const BEHIND = { grey: 0.88, blur: 0.0045 } as const;

/** The small picture's height: the blur costs the same on every canvas. */
const SMALL_H = 360;

const VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** The frame made smaller: 4 x 4 samples over each pixel's square, so nothing thin flickers or doubles. */
const SHRINK_FRAG = /* glsl */ `
uniform sampler2D map; uniform vec2 px; varying vec2 vUv;
void main(){
  vec3 sum = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++)
    sum += texture2D(map, vUv + (vec2(float(x), float(y)) - 1.5) * 0.25 * px).rgb;
  gl_FragColor = vec4(sum / 16.0, 1.0);
}`;

/** One direction of the Gaussian: 13 samples up to 3 sigma (`by`: one sigma along the row or the column). */
const BLUR_FRAG = /* glsl */ `
uniform sampler2D map; uniform vec2 by; varying vec2 vUv;
void main(){
  vec3 sum = vec3(0.0); float all = 0.0;
  for (int i = -6; i <= 6; i++) {
    float s = float(i) * 0.5; float w = exp(-0.5 * s * s);
    sum += texture2D(map, vUv + by * s).rgb * w; all += w;
  }
  gl_FragColor = vec4(sum / all, 1.0);
}`;

/** The picture back in the frame at `amount`: soft and grey. */
const SHOW_FRAG = /* glsl */ `
uniform sampler2D sharp; uniform sampler2D soft; uniform float amount; uniform float blurred;
varying vec2 vUv;
void main(){
  vec3 c;
  // A blur that is only starting is finer than the small picture: the sharp frame gives way to it.
  float k = blurred * min(1.0, amount * 4.0);
  if (k < 1.0) c = texture2D(sharp, vUv).rgb;
  if (k > 0.0) { vec3 s = texture2D(soft, vUv).rgb; c = k < 1.0 ? mix(c, s, k) : s; }
  gl_FragColor = vec4(mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), ${BEHIND.grey.toFixed(3)} * amount), 1.0);
}`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });

export class Behind {
  private frame: THREE.FramebufferTexture | null = null;
  private small: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private readonly at = new THREE.Vector2();
  private readonly shown = { w: 0, h: 0 };
  private taken = false;
  private readonly px = new THREE.Vector2();
  private readonly by = new THREE.Vector2();
  private readonly shrink = pass(SHRINK_FRAG, { map: { value: null }, px: { value: this.px } });
  private readonly blur = pass(BLUR_FRAG, { map: { value: null }, by: { value: this.by } });
  private readonly show = pass(SHOW_FRAG, {
    sharp: { value: null }, soft: { value: null }, amount: { value: 0 }, blurred: { value: 0 },
  });
  private readonly quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2), this.show);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Whether the picture of the table taken last still serves. */
  get ready(): boolean {
    return this.taken;
  }

  /** The part of the canvas the frame shows (`vp` may reach past its sides). The textures are made by `take`. */
  size(vp: Viewport, width: number, height: number): void {
    const x = Math.max(0, vp.x);
    const y = Math.max(0, vp.y);
    const w = Math.max(1, Math.min(width, vp.x + vp.w) - x);
    const h = Math.max(1, Math.min(height, vp.y + vp.h) - y);
    this.at.set(x, y);
    if (this.shown.w === w && this.shown.h === h) return;
    Object.assign(this.shown, { w, h });
    this.release();
  }

  /** Its programs linked and drawn once into `off` before the first end screen (as `Crossfade.warm`). */
  warm(renderer: THREE.WebGLRenderer, off: THREE.WebGLRenderTarget): void {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(off);
    for (const m of [this.shrink, this.blur, this.show]) {
      this.quad.material = m;
      renderer.render(this.scene, this.camera);
    }
    renderer.setRenderTarget(before);
  }

  /** The table just drawn on the canvas becomes the picture, blurred for `amount` (`soft` false: kept sharp). */
  take(renderer: THREE.WebGLRenderer, amount: number, soft: boolean): void {
    const { w, h } = this.shown;
    if (!this.frame) {
      this.frame = new THREE.FramebufferTexture(w, h);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
    }
    renderer.copyFramebufferToTexture(this.frame, this.at);
    this.taken = true;
    const u = this.show.uniforms;
    if (u.sharp) u.sharp.value = this.frame;
    if (u.blurred) u.blurred.value = soft ? 1 : 0;
    if (!soft) return;
    const sh = Math.min(SMALL_H, h);
    const sw = Math.max(1, Math.round((w * sh) / h));
    this.small ??= [0, 1].map(() => new THREE.WebGLRenderTarget(sw, sh, { depthBuffer: false })) as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
    const [a, b] = this.small;
    const before = renderer.getRenderTarget();
    this.px.set(1 / sw, 1 / sh);
    this.draw(renderer, this.shrink, this.frame, a);
    const sigma = BEHIND.blur * amount;
    this.by.set((sigma * h) / w, 0);
    this.draw(renderer, this.blur, a.texture, b);
    this.by.set(0, sigma);
    this.draw(renderer, this.blur, b.texture, a);
    renderer.setRenderTarget(before);
    if (u.soft) u.soft.value = a.texture;
  }

  private draw(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, from: THREE.Texture, to: THREE.WebGLRenderTarget): void {
    if (m.uniforms.map) m.uniforms.map.value = from;
    this.quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(this.scene, this.camera);
  }

  /** The picture over the frame's place on the canvas, the effect at `amount` (0..1). */
  apply(renderer: THREE.WebGLRenderer, amount: number): void {
    const pr = renderer.getPixelRatio();
    const { w, h } = this.shown;
    if (this.show.uniforms.amount) this.show.uniforms.amount.value = amount;
    this.quad.material = this.show;
    renderer.setViewport(this.at.x / pr, this.at.y / pr, w / pr, h / pr);
    renderer.setScissor(this.at.x / pr, this.at.y / pr, w / pr, h / pr);
    renderer.render(this.scene, this.camera);
  }

  /** The textures go with the end screen: a whole frame's worth of memory. */
  release(): void {
    this.taken = false;
    this.frame?.dispose();
    this.frame = null;
    this.small?.forEach((t) => { t.dispose(); });
    this.small = null;
  }

  dispose(): void {
    this.release();
    for (const m of [this.shrink, this.blur, this.show]) m.dispose();
    this.quad.geometry.dispose();
  }
}
