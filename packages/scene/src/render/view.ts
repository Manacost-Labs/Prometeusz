// The three.js view: the game camera, the boards, one actor per scene object, our marks on top. It draws a
// `SceneState` and nothing else; time and steps live in `../scene.ts`. Camera and Z mirror as in the R3D proof
// viewer (`research-3d/render/view.js`).
import * as THREE from 'three';
import { ASPECT, CAMERA, COINS, GOLD, project, rotate } from '../layout.ts';
import type { FrameBox } from '../hit.ts';
import type { Mark } from '../marks.ts';
import type { Obj, SceneState } from '../model.ts';
import { createActor, type Actor, type ActorContext } from './actors.ts';
import type { Part } from './kit.ts';
import { drawPartners, drawStepMarks } from './marks-draw.ts';
import { actorFx, makeMaterial, shared, type SceneMaterial } from './materials.ts';

/** Stage colour around the 16:9 frame (design.md `--hp-stage`). */
const STAGE = 0x140d08;
/**
 * The coin rack (`MyManaRack`: 4.71 wide from x -5.05) holds ten coins from the bone `ManaCrystalMgr` (1330-1630 px);
 * with 16/19 the recording shows them all bright.
 */
const MAX_COINS = 10;
/** `_tint` of a coin the code sets: a bright coin, and a spent one as a share of it (recording: 0.44). */
const COIN_BRIGHT = 1;
const COIN_SPENT = 0.44;
/** The leaderboard frame's glow as bright as the recording's rim (0:14, 0:20.75: (73, 149, 178) at x 230 of 1920). */
const GLOW_LEVEL = 0.6;

export interface Viewport { x: number; y: number; w: number; h: number }

/** The largest 16:9 rectangle centered in a `w` x `h` canvas (device pixels). */
export function fit(w: number, h: number): Viewport {
  const vw = Math.min(w, Math.round(h * ASPECT));
  const vh = Math.min(h, Math.round(vw / ASPECT));
  return { x: Math.floor((w - vw) / 2), y: Math.floor((h - vh) / 2), w: vw, h: vh };
}

function boardGroup(parts: readonly Part[], ctx: ActorContext, fx = actorFx()): THREE.Group {
  const g = new THREE.Group();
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

const path = (d: string): Path2D => new Path2D(d);

/** Frees the renderer's own GPU objects; the context is lost only when asked (review M5). */
export function freeRenderer(r: Pick<THREE.WebGLRenderer, 'dispose' | 'forceContextLoss'>, loseContext: boolean): void {
  r.dispose();
  if (loseContext) r.forceContextLoss();
}

/** Our marks drawn with Canvas 2D into a texture over the frame; the canvas is redrawn only when the picture changes. */
class MarksLayer {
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
 * under the next one (`crossfadeAlpha`, a function of the step's time). On the frame of the turn the scene as it
 * stood is drawn once more into a texture made beforehand (`resize`: the frame's size in CSS px, one texture).
 */
class Crossfade {
  private target: THREE.WebGLRenderTarget | null = null;
  private captured = false;
  private readonly material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.scene.add(this.quad);
  }

  /** The texture at `w` x `h` (made here, never in the frame of a turn). */
  size(w: number, h: number): void {
    const cw = Math.max(1, Math.round(w));
    const ch = Math.max(1, Math.round(h));
    if (this.target?.width === cw && this.target.height === ch) return;
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(cw, ch);
    this.material.map = this.target.texture;
  }

  /** Its program linked before the first step (with a texture: the variant every fade uses). */
  warm(renderer: THREE.WebGLRenderer): void {
    if (!this.target) this.size(1, 1);
    renderer.compile(this.scene, this.camera);
  }

  /** The scene as it stands (the table before the turn) into the texture. */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.target) return;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.captured = true;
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
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * The brightness of each coin of the row: one per gold of the turn, ten at most (the rack), the first `gold` bright
 * and the rest spent (recording: a spent coin is 0.44 of a bright one).
 */
export function coinLevels(gold: number, max: number): number[] {
  const n = Math.min(Math.max(max, 0), MAX_COINS);
  return Array.from({ length: n }, (_, i) => (i < gold ? COIN_BRIGHT : COIN_BRIGHT * COIN_SPENT));
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly boards: { tavern: THREE.Group; combat: THREE.Group };
  /** The leaderboard frame's glow (`Bacon_Leaderboard_Frame_glow`), over either board; its fade is the state's glow. */
  private readonly glow: THREE.Group;
  private readonly glowFx = actorFx();
  /** Our gold coins (`Resource_Coin`), one per gold of the turn: each coin's own materials, bright or spent. */
  private readonly coins = new THREE.Group();
  private readonly coinMats: SceneMaterial[][] = [];
  private readonly actors = new Map<string, Actor>();
  private readonly gold: { group: THREE.Group; set(text: string): void };
  private readonly dim: THREE.Mesh;
  private readonly marks = new MarksLayer();
  private readonly crossfade = new Crossfade();
  /** The board of the frame drawn last ('' before the first). */
  private drawnBoard = '';
  private viewport: Viewport = { x: 0, y: 0, w: 1, h: 1 };
  private readonly ctx: ActorContext;
  private readonly warm: Actor[] = [];
  private readonly seen = new Set<string>();
  private readonly size = new THREE.Vector2();
  /** Gold and max gold last written to the label and the coins. */
  private shown = NaN;

  constructor(canvas: HTMLCanvasElement, ctx: ActorContext) {
    this.ctx = ctx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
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
    this.glow = boardGroup(ctx.kit.glow ?? [], ctx, this.glowFx);
    this.glow.visible = false;
    this.root.add(this.glow, this.coins);

    // With the client's coins (P2d) the counter stands alone in its plaque, as in the game.
    this.gold = this.label(GOLD, 0.55, ctx.kit.templates.coin ? null : ctx.image('gold.coin'));

    const dimMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
    this.dim = new THREE.Mesh(new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2), dimMat);
    this.dim.position.set(-7.8, 3.0, -5);
    // Over the table, its numbers and the hand; under the offered cards.
    this.dim.renderOrder = 4_100_000;
    this.root.add(this.dim);
  }

  /** A number lying on the table at `at` (the gold), with an optional icon to its left. */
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

  /** Coin `i` of the row, made when first needed. */
  private coin(i: number): SceneMaterial[] | null {
    const t = this.ctx.kit.templates.coin;
    if (!t) return null;
    while (this.coinMats.length <= i) {
      const mats: SceneMaterial[] = [];
      const g = new THREE.Group();
      g.position.set(COINS.first[0] + this.coinMats.length * COINS.step, COINS.first[1], COINS.first[2]);
      g.scale.setScalar(COINS.scale);
      for (const p of t.parts) {
        const ms = p.mats.map((def) => {
          const m = makeMaterial(def, this.ctx.tex, actorFx());
          mats.push(m);
          return m;
        });
        const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(p.matrix);
        mesh.renderOrder = (ms[0]?.userData.queue ?? 2000) * 1000 + p.order;
        g.add(mesh);
      }
      this.coins.add(g);
      this.coinMats.push(mats);
    }
    return this.coinMats[i] ?? null;
  }

  /** The row of `coinLevels(gold, max)`. */
  private setCoins(gold: number, max: number): void {
    const levels = coinLevels(gold, max);
    const n = levels.length;
    for (let i = 0; i < n; i++) {
      const mats = this.coin(i);
      if (!mats) return;
      const k = levels[i] ?? COIN_BRIGHT;
      for (const m of mats) {
        (m.uniforms.tintFx?.value as THREE.Vector4 | undefined)?.set(k, k, k, 1);
        // The coin's cyan `_Color` is the code's to set: the recording's coins are gold (207, 141, 53).
        (m.uniforms.tint?.value as THREE.Vector4 | undefined)?.set(1, 1, 1, 1);
      }
    }
    this.coins.children.forEach((c, i) => { c.visible = i < n; });
  }

  /** An object drawn with the table in its space (Unity, Z mirrored at the root): the particle effects (K3b). */
  add(object: THREE.Object3D): void {
    this.root.add(object);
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
    // compile() skips hidden objects: both boards, the glow and a coin are shown for it.
    this.boards.tavern.visible = true;
    this.boards.combat.visible = true;
    this.glow.visible = true;
    this.setCoins(1, 1);
    this.renderer.compile(this.scene, this.camera);
    // A fading actor's opaque materials turn transparent, another program variant in three.js: compile those too.
    for (const [i, a] of this.warm.entries()) a.apply({ ...(probes[i] as Obj), alpha: 0.5 }, 0);
    this.renderer.compile(this.scene, this.camera);
    this.crossfade.warm(this.renderer);
    // One frame of all of it off screen: the first draw of the combat table and the particles links and uploads now,
    // not in the frame of the board turn.
    const off = new THREE.WebGLRenderTarget(16, 16);
    this.renderer.setRenderTarget(off);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    off.dispose();
    g.visible = false;
    this.boards.combat.visible = false;
    this.glow.visible = false;
    this.setCoins(0, 0);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const r = Math.min(Math.max(dpr, 1), 2);
    this.renderer.setPixelRatio(r);
    this.renderer.setSize(Math.max(1, Math.round(cssWidth)), Math.max(1, Math.round(cssHeight)), false);
    this.renderer.getDrawingBufferSize(this.size);
    this.viewport = fit(this.size.x, this.size.y);
    this.crossfade.size(this.viewport.w / r, this.viewport.h / r);
  }

  /**
   * Draws the scene state; `time` (s) runs the idle effects; step marks at `marksAlpha` (0 = hidden); `fade`: the
   * opacity of the table before a turn over this frame (`crossfadeAlpha`, 0 outside a playing turn).
   */
  draw(state: SceneState, time: number, marks: readonly Mark[], marksAlpha: number, fade = 0): void {
    shared.time.value = time;
    if (state.board !== this.drawnBoard) {
      if (fade > 0 && this.drawnBoard !== '') this.crossfade.capture(this.renderer, this.scene, this.camera);
      this.drawnBoard = state.board;
    }
    this.boards.tavern.visible = state.board === 'tavern';
    this.boards.combat.visible = state.board === 'combat';
    this.glow.visible = state.glow > 0.001;
    this.glowFx.fade.value = state.glow * GLOW_LEVEL;
    const seen = this.seen;
    seen.clear();
    let choice = 0;
    for (const key in state.objects) {
      const o = state.objects[key] as Obj;
      seen.add(key);
      let a = this.actors.get(key);
      if (!a || a.kind !== o.kind) {
        a?.dispose();
        a = createActor(o.kind, this.ctx);
        this.actors.set(key, a);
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
    const shown = state.gold * 1000 + state.maxGold * 10_000_000;
    if (shown !== this.shown) {
      this.shown = shown;
      this.gold.set(state.maxGold > 0 ? `${state.gold}/${state.maxGold}` : '');
      this.setCoins(state.gold, state.maxGold);
    }

    const { renderer } = this;
    const pr = renderer.getPixelRatio();
    renderer.getDrawingBufferSize(this.size);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x / pr, this.size.y / pr);
    renderer.clear();
    const vp = this.viewport;
    renderer.setViewport(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissor(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    this.crossfade.overlay(renderer, fade);
    if (this.marks.draw(marks, marksAlpha, state, vp, this.ctx.partnerWord)) renderer.render(this.marks.scene, this.marks.camera);
    renderer.setScissorTest(false);
  }

  /** The 16:9 frame in the drawing buffer and its pixels per CSS pixel. */
  frameBox(): FrameBox {
    return { ...this.viewport, ratio: this.renderer.getPixelRatio() };
  }

  /** Screen position (CSS px in the canvas) of an object's root, for the player's overlay layer. */
  screenOf(o: Obj): [number, number] {
    const vp = this.viewport;
    const pr = this.renderer.getPixelRatio();
    const [px, py] = project([o.x, o.y + o.lift, o.z], vp.w, vp.h);
    return [(vp.x + px) / pr, (vp.y + py) / pr];
  }

  /**
   * Frees the actors, the boards' materials and geometry, our own meshes and the renderer. `loseContext`: also lose
   * the canvas's WebGL context (`dispose()` of a scene); a rejected `createScene` keeps it, so the caller can pass
   * the same canvas again (review M5).
   */
  dispose(loseContext = true): void {
    for (const a of [...this.actors.values(), ...this.warm]) a.dispose();
    this.actors.clear();
    this.warm.length = 0;
    this.scene.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const geometry = ob.geometry as THREE.BufferGeometry;
      geometry.dispose();
      const list: THREE.Material[] = Array.isArray(ob.material) ? (ob.material as THREE.Material[]) : [ob.material as THREE.Material];
      for (const m of list) m.dispose();
    });
    this.marks.dispose();
    this.crossfade.dispose();
    freeRenderer(this.renderer, loseContext);
  }
}
