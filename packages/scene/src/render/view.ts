// The three.js view: the game camera, the boards, one actor per scene object, our marks on top. It draws a
// `SceneState` and nothing else; time and steps live in `../scene.ts`. Camera and Z mirror as in the R3D proof
// viewer (`research-3d/render/view.js`).
import * as THREE from 'three';
import { ASPECT, CAMERA, GOLD, project, rotate } from '../layout.ts';
import type { Mark } from '../marks.ts';
import type { Obj, SceneState } from '../model.ts';
import { createActor, type Actor, type ActorContext } from './actors.ts';
import type { Part } from './kit.ts';
import { actorFx, makeMaterial, shared } from './materials.ts';

/** Stage colour around the 16:9 frame (design.md `--hp-stage`). */
const STAGE = 0x140d08;

export interface Viewport { x: number; y: number; w: number; h: number }

/** The largest 16:9 rectangle centered in a `w` x `h` canvas (device pixels). */
export function fit(w: number, h: number): Viewport {
  const vw = Math.min(w, Math.round(h * ASPECT));
  const vh = Math.min(h, Math.round(vw / ASPECT));
  return { x: Math.floor((w - vw) / 2), y: Math.floor((h - vh) / 2), w: vw, h: vh };
}

function boardGroup(parts: readonly Part[], ctx: ActorContext): THREE.Group {
  const g = new THREE.Group();
  const fx = actorFx();
  for (const p of parts) {
    const ms = p.mats.map((def) => makeMaterial(def, ctx.tex, fx));
    const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(p.matrix);
    mesh.renderOrder = (ms[0]?.userData.queue ?? 2000) * 1000 + p.order;
    mesh.name = p.name;
    g.add(mesh);
  }
  return g;
}

/** Our marks (design.md §П3) drawn with Canvas 2D into a texture over the frame. */
class MarksLayer {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private drawn = '';

  constructor() {
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.scene.add(this.quad);
  }

  /**
   * Step marks at `alpha` (they fade in) and the partner mark on every Duos partner card (always shown).
   * Returns false when there is nothing to draw. Redraws the canvas only when the picture changes.
   */
  draw(list: readonly Mark[], alpha: number, state: SceneState, vp: Viewport, lang: 'ru' | 'en'): boolean {
    const partners = Object.values(state.objects).filter((o) => o.partner && o.kind === 'minion' && o.alpha > 0.01);
    if (partners.length === 0 && (list.length === 0 || alpha <= 0)) return false;
    const at = (key: string): [number, number] | null => {
      const o = state.objects[key];
      return o ? project([o.x, o.y + o.lift, o.z], vp.w, vp.h) : null;
    };
    const sig = JSON.stringify([vp, alpha.toFixed(2), list, partners.map((o) => at(o.key)?.map(Math.round)),
      list.map((m) => ('key' in m ? at(m.key)?.map(Math.round) : null))]);
    if (sig === this.drawn) return true;
    this.drawn = sig;
    const c = this.canvas;
    if (c.width !== vp.w || c.height !== vp.h) {
      c.width = vp.w;
      c.height = vp.h;
    }
    const g = c.getContext('2d');
    if (!g) return false;
    g.clearRect(0, 0, c.width, c.height);
    const k = vp.h / 900;
    this.partners(g, partners.map((o) => at(o.key)).filter((p): p is [number, number] => p !== null), k, lang);
    g.globalAlpha = alpha;
    const radius = (key: string): number => (state.objects[key]?.kind === 'hero' ? 62 : 54) * k;
    g.lineCap = 'round';
    for (const m of list) {
      if (m.kind !== 'arrow') continue;
      const a = at(m.from);
      const b = at(m.to);
      if (!a || !b) continue;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const ra = radius(m.from);
      const rb = radius(m.to) + 6 * k;
      const x0 = a[0] + ux * ra, y0 = a[1] + uy * ra, x1 = b[0] - ux * rb, y1 = b[1] - uy * rb;
      g.strokeStyle = m.attack ? '#ff5a4c' : '#f1d27e';
      g.fillStyle = g.strokeStyle;
      g.shadowColor = 'rgba(0,0,0,0.5)';
      g.shadowBlur = 6 * k;
      g.lineWidth = 6 * k;
      g.setLineDash(m.attack ? [] : [14 * k, 10 * k]);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1 - ux * 12 * k, y1 - uy * 12 * k);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 - ux * 20 * k - uy * 12 * k, y1 - uy * 20 * k + ux * 12 * k);
      g.lineTo(x1 - ux * 20 * k + uy * 12 * k, y1 - uy * 20 * k - ux * 12 * k);
      g.closePath();
      g.fill();
      g.shadowBlur = 0;
    }
    for (const m of list) {
      if (m.kind === 'actor' || m.kind === 'target') {
        const p = at(m.key);
        if (!p) continue;
        g.lineWidth = 4 * k;
        g.strokeStyle = m.kind === 'target' && m.attack ? '#ff5a4c' : '#f1d27e';
        g.setLineDash(m.kind === 'target' && !m.attack ? [10 * k, 8 * k] : []);
        g.beginPath();
        g.ellipse(p[0], p[1], radius(m.key) * 0.9, radius(m.key) * 1.15, 0, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      } else if (m.kind === 'damage') {
        const p = at(m.key);
        if (!p) continue;
        const r = 20 * k;
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.beginPath();
        g.arc(p[0], p[1], r, 0, Math.PI * 2);
        g.fill();
        g.font = `700 ${Math.round(20 * k)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 3 * k;
        g.strokeStyle = '#050508';
        g.strokeText(`−${m.value}`, p[0], p[1]);
        g.fillStyle = '#ff5a4c';
        g.fillText(`−${m.value}`, p[0], p[1]);
      }
    }
    g.globalAlpha = 1;
    this.texture.needsUpdate = true;
    return true;
  }

  /** design.md §П3: a disc with a ring and a two-people glyph on each partner card, the word by the first one. */
  private partners(g: CanvasRenderingContext2D, at: readonly [number, number][], k: number, lang: 'ru' | 'en'): void {
    const first = [...at].sort((a, b) => a[0] - b[0])[0];
    for (const [x, y] of at) {
      const cx = x - 40 * k;
      const cy = y - 52 * k;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.beginPath();
      g.arc(cx, cy, 12 * k, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 2 * k;
      g.strokeStyle = '#6fb8f2';
      g.stroke();
      g.fillStyle = '#f5e7c6';
      for (const [dx, r] of [[-3, 1], [3, 0.85]] as const) {
        g.beginPath();
        g.arc(cx + dx * k, cy - 3 * k, 2.6 * k * r, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(cx + dx * k, cy + 4.5 * k, 4.2 * k * r, 3 * k * r, 0, Math.PI, 0);
        g.fill();
      }
    }
    if (!first) return;
    const word = lang === 'en' ? 'Partner' : 'Напарник';
    g.font = `600 ${Math.round(12 * k)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
    const w = g.measureText(word).width + 16 * k;
    const lx = first[0] - 56 * k - w;
    const ly = first[1] - 12 * k;
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(lx, ly, w, 24 * k);
    g.fillStyle = '#f5e7c6';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(word, lx + 8 * k, ly + 12 * k);
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly boards: { tavern: THREE.Group; combat: THREE.Group };
  private readonly actors = new Map<string, Actor>();
  private readonly gold: { group: THREE.Group; set(text: string): void };
  private readonly place: { group: THREE.Group; set(text: string): void };
  private readonly dim: THREE.Mesh;
  private readonly marks = new MarksLayer();
  /** The 16:9 frame in the drawing buffer (device px). */
  viewport: Viewport = { x: 0, y: 0, w: 1, h: 1 };
  private readonly ctx: ActorContext;
  private readonly warm: Actor[] = [];

  constructor(canvas: HTMLCanvasElement, ctx: ActorContext) {
    this.ctx = ctx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
    // The client renders in gamma space: no colour conversions (research-3d.md section 6).
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(STAGE, 1);
    this.renderer.autoClear = false;
    this.root.scale.set(1, 1, -1);
    this.scene.add(this.root);

    const cam = CAMERA;
    this.camera = new THREE.PerspectiveCamera(cam.fov, ASPECT, cam.near, cam.far);
    const f = rotate(cam.quat, [0, 0, 1]);
    const u = rotate(cam.quat, [0, 1, 0]);
    this.camera.position.set(cam.pos[0], cam.pos[1], -cam.pos[2]);
    this.camera.up.set(u[0], u[1], -u[2]);
    this.camera.lookAt(cam.pos[0] + f[0], cam.pos[1] + f[1], -(cam.pos[2] + f[2]));

    this.boards = { tavern: boardGroup(ctx.kit.boards.tavern, ctx), combat: boardGroup(ctx.kit.boards.combat, ctx) };
    this.root.add(this.boards.tavern, this.boards.combat);

    this.gold = this.label(GOLD, 0.55, ctx.image('gold.coin'));
    this.place = this.label([-7.77, 1.2, -6.4], 1.6, null);

    const dimMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
    this.dim = new THREE.Mesh(new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2), dimMat);
    this.dim.position.set(-7.8, 3.0, -5);
    // Over the table, its numbers and the hand; under the offered cards.
    this.dim.renderOrder = 4_100_000;
    this.root.add(this.dim);
  }

  /** A number lying on the table at `at` (gold, place), with an optional icon to its left. */
  private label(at: readonly [number, number, number], em: number, icon: THREE.Texture | null): { group: THREE.Group; set(text: string): void } {
    const group = new THREE.Group();
    group.position.set(at[0], at[1], at[2]);
    const fade = { value: 1 };
    const color = { value: new THREE.Color(1, 1, 1) };
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geo, this.ctx.digits.material(color, fade));
    mesh.rotation.x = Math.PI / 2;
    mesh.renderOrder = 4_000_000;
    group.add(mesh);
    if (icon) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(em * 1.2, em * 1.2).rotateX(-Math.PI / 2).scale(1, 1, -1),
        new THREE.MeshBasicMaterial({ map: icon, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.position.x = -em * 1.6;
      m.renderOrder = 3_990_000;
      group.add(m);
    }
    this.root.add(group);
    let last = '';
    return {
      group,
      set: (text: string): void => {
        group.visible = text !== '';
        if (text !== last) {
          last = text;
          this.ctx.digits.layout(text, em, geo);
        }
      },
    };
  }

  /** Builds one actor per probe and compiles every shader program now; the probes stay hidden to keep them. */
  warmUp(probes: readonly Obj[]): void {
    const g = new THREE.Group();
    for (const o of probes) {
      const a = createActor(o.kind, this.ctx);
      a.apply(o, 0);
      g.add(a.root);
      this.warm.push(a);
    }
    this.root.add(g);
    // compile() skips hidden objects: both boards are shown for it.
    this.boards.tavern.visible = true;
    this.boards.combat.visible = true;
    this.renderer.compile(this.scene, this.camera);
    // A fading actor's opaque materials turn transparent, another program variant in three.js: compile those too.
    for (const [i, a] of this.warm.entries()) a.apply({ ...(probes[i] as Obj), alpha: 0.5 }, 0);
    this.renderer.compile(this.scene, this.camera);
    g.visible = false;
    this.boards.combat.visible = false;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const r = Math.min(Math.max(dpr, 1), 2);
    this.renderer.setPixelRatio(r);
    this.renderer.setSize(Math.max(1, Math.round(cssWidth)), Math.max(1, Math.round(cssHeight)), false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.viewport = fit(size.x, size.y);
  }

  /** Draws the scene state; `time` (s) runs the idle effects; step marks at `marksAlpha` (0 = hidden). */
  draw(state: SceneState, time: number, marks: readonly Mark[], marksAlpha: number): void {
    shared.time.value = time;
    this.boards.tavern.visible = state.board === 'tavern';
    this.boards.combat.visible = state.board === 'combat';
    const seen = new Set<string>();
    let choice = 0;
    for (const o of Object.values(state.objects)) {
      seen.add(o.key);
      let a = this.actors.get(o.key);
      if (!a || a.kind !== o.kind) {
        a?.dispose();
        a = createActor(o.kind, this.ctx);
        this.actors.set(o.key, a);
        this.root.add(a.root);
      }
      a.apply(o, time);
      if (o.kind === 'choice') choice = Math.max(choice, o.alpha);
    }
    for (const [key, a] of this.actors) {
      if (!seen.has(key)) {
        a.dispose();
        this.actors.delete(key);
      }
    }
    (this.dim.material as THREE.MeshBasicMaterial).opacity = 0.55 * choice;
    this.dim.visible = choice > 0;
    this.gold.set(state.maxGold > 0 ? `${state.gold}/${state.maxGold}` : '');
    this.place.set(state.place > 0 ? String(state.place) : '');

    const { renderer } = this;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x / renderer.getPixelRatio(), size.y / renderer.getPixelRatio());
    renderer.clear();
    const vp = this.viewport;
    const pr = renderer.getPixelRatio();
    renderer.setViewport(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissor(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    if (this.marks.draw(marks, marksAlpha, state, vp, this.ctx.lang)) renderer.render(this.marks.scene, this.marks.camera);
    renderer.setScissorTest(false);
  }

  /** A canvas point (CSS px) in frame pixels, null outside the 16:9 frame. */
  toFrame(cssX: number, cssY: number): [number, number] | null {
    const pr = this.renderer.getPixelRatio();
    const x = cssX * pr - this.viewport.x;
    const y = cssY * pr - this.viewport.y;
    return x < 0 || y < 0 || x > this.viewport.w || y > this.viewport.h ? null : [x, y];
  }

  /** Screen position (CSS px in the canvas) of an object's root, for the player's overlay layer. */
  screenOf(o: Obj): [number, number] {
    const vp = this.viewport;
    const pr = this.renderer.getPixelRatio();
    const [px, py] = project([o.x, o.y + o.lift, o.z], vp.w, vp.h);
    return [(vp.x + px) / pr, (vp.y + py) / pr];
  }

  dispose(): void {
    for (const a of [...this.actors.values(), ...this.warm]) a.dispose();
    this.actors.clear();
    this.marks.dispose();
    this.renderer.dispose();
  }
}
