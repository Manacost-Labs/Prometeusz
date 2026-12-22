// Smooth edges where a WebGL context has no MSAA: a pass over the finished frame (after Lottes' FXAA). It costs one copy
// and one full-screen draw whatever the scene holds, where MSAA's four samples a pixel grow with the canvas.
import * as THREE from 'three';
import type { Viewport } from './view.ts';

const VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * FXAA 3.11's way: a pixel on an edge finds the ends of its step along the row or the column and takes the colour from
 * across the edge by how near the closer end is. Nothing is averaged off the edges (no subpixel part), so digits and
 * words stay as they are drawn but for their steps. Pixels whose neighbours differ little in brightness are left at once.
 */
export const EDGES_FRAG = /* glsl */ `
uniform sampler2D map; uniform vec2 px; varying vec2 vUv;
float luma(vec2 uv){ return dot(texture2D(map, uv).rgb, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 rgb = texture2D(map, vUv).rgb;
  gl_FragColor = vec4(rgb, 1.0);
  float c = dot(rgb, vec3(0.299, 0.587, 0.114));
  float n = luma(vUv + vec2(0.0, px.y)); float s = luma(vUv - vec2(0.0, px.y));
  float e = luma(vUv + vec2(px.x, 0.0)); float w = luma(vUv - vec2(px.x, 0.0));
  float hi = max(c, max(max(n, s), max(e, w)));
  if (hi - min(c, min(min(n, s), min(e, w))) < max(0.05, hi * 0.125)) return;
  float ne = luma(vUv + px); float sw = luma(vUv - px);
  float nw = luma(vUv + vec2(-px.x, px.y)); float se = luma(vUv + vec2(px.x, -px.y));
  // An edge along the row (its brightness changes up and down) or along the column.
  bool row = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * c) + abs(ne + se - 2.0 * e)
    >= abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * c) + abs(sw + se - 2.0 * s);
  float a = row ? s : w; float b = row ? n : e;
  float ga = abs(a - c); float gb = abs(b - c);
  vec2 across = row ? vec2(0.0, px.y) : vec2(px.x, 0.0);
  if (ga >= gb) across = -across;
  float mean = 0.5 * (c + (ga >= gb ? a : b));
  float limit = 0.25 * max(ga, gb);
  // Both ways along the edge, between its two rows, until the brightness leaves their mean.
  vec2 along = row ? vec2(px.x, 0.0) : vec2(0.0, px.y);
  vec2 mid = vUv + across * 0.5;
  float d1 = 0.0; float d2 = 0.0; float l1 = 0.0; float l2 = 0.0; bool on1 = true; bool on2 = true;
  for (int i = 0; i < 8; i++) {
    float by = i < 4 ? 1.0 : i < 6 ? 2.0 : 4.0;
    if (on1) { d1 += by; l1 = luma(mid - along * d1) - mean; on1 = abs(l1) < limit; }
    if (on2) { d2 += by; l2 = luma(mid + along * d2) - mean; on2 = abs(l2) < limit; }
    if (!on1 && !on2) break;
  }
  // The nearer end must be a step towards the other side, not the edge turning away.
  if (((d1 < d2 ? l1 : l2) < 0.0) == (c - mean < 0.0)) return;
  gl_FragColor = vec4(texture2D(map, vUv + across * (0.5 - min(d1, d2) / (d1 + d2))).rgb, 1.0);
}`;

export class Edges {
  private frame: THREE.FramebufferTexture | null = null;
  private readonly at = new THREE.Vector2();
  private readonly shown = { w: 0, h: 0 };
  private readonly px = new THREE.Vector2(1, 1);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, px: { value: this.px } },
    vertexShader: VERT, fragmentShader: EDGES_FRAG, depthTest: false, depthWrite: false,
  });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** The texture for the part of the canvas the frame shows (`vp` may reach past the canvas's sides). */
  size(vp: Viewport, width: number, height: number): void {
    const x = Math.max(0, vp.x);
    const y = Math.max(0, vp.y);
    const w = Math.max(1, Math.min(width, vp.x + vp.w) - x);
    const h = Math.max(1, Math.min(height, vp.y + vp.h) - y);
    this.at.set(x, y);
    if (this.shown.w === w && this.shown.h === h) return;
    Object.assign(this.shown, { w, h });
    this.frame?.dispose();
    this.frame = new THREE.FramebufferTexture(w, h);
    this.frame.magFilter = THREE.LinearFilter;
    this.frame.minFilter = THREE.LinearFilter;
    this.px.set(1 / w, 1 / h);
    const { map } = this.material.uniforms;
    if (map) map.value = this.frame;
  }

  /** The program linked before the first frame. */
  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    await renderer.compileAsync(this.scene, this.camera);
  }

  /** The frame just drawn, its edges smoothed. */
  apply(renderer: THREE.WebGLRenderer): void {
    if (!this.frame) return;
    const pr = renderer.getPixelRatio();
    const { w, h } = this.shown;
    renderer.copyFramebufferToTexture(this.frame, this.at);
    renderer.setViewport(this.at.x / pr, this.at.y / pr, w / pr, h / pr);
    renderer.setScissor(this.at.x / pr, this.at.y / pr, w / pr, h / pr);
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.frame?.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
