// What is drawn over the finished frame of the table: our marks, and the table before a turn as it fades.
import * as THREE from 'three';
import { CN_KEYS } from '../constructed/snapshot.ts';
import type { Mark } from '../marks.ts';
import type { Obj, SceneState } from '../model.ts';
import { drawPartners, drawStepMarks } from './marks-draw.ts';
import type { Viewport } from './view.ts';

const path = (d: string): Path2D => new Path2D(d);

/** Our marks drawn with Canvas 2D into a texture over the frame; the canvas is redrawn only when the picture changes. */
export class MarksLayer {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly partners: Obj[] = [];
  private drawnList: readonly Mark[] | null = null;
  private drawnHash = NaN;

  constructor() {
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.scene.add(this.quad);
  }

  /**
   * Step marks at `alpha` (they fade in) and the partner mark on every Duos partner card (always shown). False when
   * there is nothing to draw.
   */
  draw(list: readonly Mark[], alpha: number, state: SceneState, vp: Viewport, word: string): boolean {
    this.partners.length = 0;
    // A number standing for the picture: positions of the marked objects, alpha and the frame size.
    let hash = vp.w * 7 + vp.h * 13 + Math.round(alpha * 100);
    for (const key in state.objects) {
      const o = state.objects[key] as Obj;
      if (o.partner && o.kind === 'minion' && o.alpha > 0.01) {
        this.partners.push(o);
        hash = (hash * 31 + Math.round((o.x + o.lift) * 40) * 17 + Math.round(o.z * 40)) % 1_000_000_007;
      }
    }
    const step = list.length > 0 && alpha > 0;
    if (this.partners.length === 0 && !step) return false;
    if (step) {
      for (const m of list) {
        const key = m.kind === 'arrow' ? m.from : m.key;
        const o = state.objects[key];
        if (o) hash = (hash * 31 + Math.round((o.y + o.lift) * 40) * 3 + Math.round(o.x * 40) * 5 + Math.round(o.z * 40)) % 1_000_000_007;
      }
    }
    if (list === this.drawnList && hash === this.drawnHash) return true;
    this.drawnList = list;
    this.drawnHash = hash;
    const c = this.canvas;
    if (c.width !== vp.w || c.height !== vp.h) {
      c.width = vp.w;
      c.height = vp.h;
    }
    const g = c.getContext('2d');
    if (!g) return false;
    g.clearRect(0, 0, c.width, c.height);
    if (this.partners.length > 0) drawPartners(g, this.partners, vp, word, path);
    if (step) drawStepMarks(g, list, alpha, state, vp, path);
    this.texture.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * Tavern <-> combat as the game turns the table (recording 3:14.45, 7:22.68): the table before the turn fades out
 * under the next one (`crossfadeAlpha`, a function of the step's time). Each frame of a step before its turn is
 * copied into a texture (`keep`, P4g: drawing the scene twice in the frame of the turn made it the longest of a
 * combat at CPU x4); without such a frame the scene as it stood is drawn once more into a texture made beforehand
 * (`resize`: the frame's size in CSS px).
 */
export class Crossfade {
  /** The large card of a play in `state` while it comes or goes: the one object drawn as one picture (`layered`). */
  static fading(state: Pick<SceneState, 'objects'>): Obj | null {
    const o = state.objects[CN_KEYS.played];
    return o && o.alpha > 0.001 && o.alpha < 0.999 ? o : null;
  }

  private target: THREE.WebGLRenderTarget | null = null;
  private frame: THREE.FramebufferTexture | null = null;
  private readonly at = new THREE.Vector2();
  private readonly frameSize = new THREE.Vector2();
  /** The last frame drawn was copied (`keep`). */
  kept = false;
  private captured = false;
  private readonly material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.scene.add(this.quad);
  }

  /** The textures for a frame of `vp` (device px) and `w` x `h` CSS px (made here, never in the frame of a turn). */
  size(w: number, h: number, vp: Viewport): void {
    if (!this.frame || this.frameSize.x !== vp.w || this.frameSize.y !== vp.h) {
      this.frame?.dispose();
      this.frame = new THREE.FramebufferTexture(Math.max(1, vp.w), Math.max(1, vp.h));
      this.frameSize.set(vp.w, vp.h);
      this.kept = false;
    }
    this.at.set(vp.x, vp.y);
    const cw = Math.max(1, Math.round(w));
    const ch = Math.max(1, Math.round(h));
    if (this.target?.width === cw && this.target.height === ch) return;
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(cw, ch);
    this.material.map = this.target.texture;
  }

  /** The frame just drawn, copied for a turn to come. */
  keep(renderer: THREE.WebGLRenderer): void {
    if (!this.frame) return;
    renderer.copyFramebufferToTexture(this.frame, this.at);
    this.kept = true;
  }

  /**
   * Its program linked and drawn once before the first step (with a texture: the variant every fade uses), into `off`:
   * three.js checks a program's link at its first draw, a round trip to the GPU process that waited for the frame's
   * work in the first turn's frame (P4o: 32 ms of its 71 at CPU x4, QA P4n's CombatStart over 50 ms).
   */
  warm(renderer: THREE.WebGLRenderer, off?: THREE.WebGLRenderTarget): void {
    if (!this.target) this.size(1, 1, { x: 0, y: 0, w: 1, h: 1 });
    renderer.compile(this.scene, this.camera);
    if (!off || !this.target) return;
    const before = renderer.getRenderTarget();
    // The texture it shows is made first (a target's texture is made by its first use as a target).
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.setRenderTarget(off);
    this.material.opacity = 0.5;
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
  }

  /** The table before the turn: the frame kept, else the scene as it stands drawn into the texture. */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.kept && this.frame) {
      this.material.map = this.frame;
      this.captured = true;
      return;
    }
    if (!this.target) return;
    this.material.map = this.target.texture;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.captured = true;
  }

  /**
   * A frame whose large card stands at `alpha`: `draw` draws it without the card, copied, then with the card whole, and
   * the copy lies over it at the rest. The card fades as one picture: every shader of a card's face in the client writes
   * its colour over what is under it (`Blend One Zero`), so no layer of it is ever seen through another.
   */
  layered(renderer: THREE.WebGLRenderer, alpha: number, draw: (card: boolean) => void): void {
    draw(false);
    if (!this.frame) return;
    renderer.copyFramebufferToTexture(this.frame, this.at);
    // The texture no longer holds a frame of a turn to come.
    this.kept = this.captured = false;
    renderer.clear();
    draw(true);
    this.material.map = this.frame;
    this.material.opacity = 1 - alpha;
    renderer.render(this.scene, this.camera);
  }

  /** Over the frame just drawn at `alpha`, while the fade of a captured turn lasts. */
  overlay(renderer: THREE.WebGLRenderer, alpha: number): void {
    if (alpha <= 0) {
      this.captured = false;
      return;
    }
    if (!this.captured) return;
    this.material.opacity = alpha;
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.target?.dispose();
    this.frame?.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
