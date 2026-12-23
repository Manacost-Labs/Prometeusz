// The three.js view: the game camera, the boards, one actor per scene object, our marks on top. It draws a
// `SceneState` and nothing else; time and steps live in `../scene.ts`. Camera and Z mirror as in the R3D proof
// viewer (`research-3d/render/view.js`).
import * as THREE from 'three';
import { LiveBoard } from '../constructed/live-board.ts';
import type { RopeMoment } from '../constructed/rope.ts';
import { RopeView } from '../constructed/rope-view.ts';
import { ASPECT, CAMERA, GOLD, project, rotate } from '../layout.ts';
import type { FrameBox } from '../hit.ts';
import type { Mark } from '../marks.ts';
import type { Obj, SceneState } from '../model.ts';
import { createActor, type Actor, type ActorContext } from './actors.ts';
import { boardGroup as boardTextures, ROPE_GROUP, textureGroup } from './needs.ts';
import type { Part } from './kit.ts';
import type { Appearance } from '../appearance.ts';
import { KEYS } from '../screens/objects.ts';
import { boardAmbient, boardLight, economical, TableLight, turnedAmbient } from './lighting.ts';
import { CoinRow } from './coins.ts';
import { COVERS, LAYER, raiseHand } from './order.ts';
import { Crossfade, MarksLayer } from './overlays.ts';
import { actorFx, makeMaterial, shared } from './materials.ts';
import type { Moment } from './moment.ts';
import { cameraShake, minionShake } from './shake.ts';
import { hopPose, minionHop } from './hops.ts';
import type { Clip } from '../screens/clips.ts';
import { Behind } from './behind.ts';
import { Edges } from './edges.ts';
import { FirstDraws, type PrimeMode, type Target } from './first-draws.ts';
import { probedRenderer } from '../webgl.ts';
import { applyAnisotropyQuality, detectRenderer, fineCanvas, isLowQuality, isSoftwareRenderer, renderRatio, setAnisotropy, type RenderQuality } from './quality.ts';

/** Stage colour around the 16:9 frame (design.md `--hp-stage`). */
const STAGE = 0x140d08;
/** The leaderboard frame's glow as bright as the recording's rim (0:14, 0:20.75: (73, 149, 178) at x 230 of 1920). */
const GLOW_LEVEL = 0.6;

export { Crossfade };

export interface Viewport { x: number; y: number; w: number; h: number }

/** Above this many device pixels the canvas is drawn without MSAA (R6 finding 9: 4K at DPR 2 is 8.3 Mp). */
export const MSAA_MAX_PIXELS = 4_000_000;

/**
 * Whether a canvas that may grow to `cssWidth` x `cssHeight` gets MSAA: not at a device pixel ratio of 2, where a pixel
 * is too small for the steps of an edge to show, and not above `MSAA_MAX_PIXELS`. A phone's screen (`fineCanvas`) gets it,
 * on a compact GPU too: the whole table is a few centimetres there, its frames and outlines a few pixels wide, and the
 * canvas never exceeds `SUPERSAMPLE_MAX_PIXELS`. Decided once, for the largest size
 * the canvas can reach: a WebGL context keeps its antialias, and a new one means every program and texture again.
 */
export function msaaFor(cssWidth: number, cssHeight: number, dpr: number, compact = false): boolean {
  if (fineCanvas(cssWidth, cssHeight, dpr)) return true;
  if (compact) return false;
  const r = Math.min(Math.max(dpr, 1), 2);
  return r < 2 && cssWidth * cssHeight * r * r <= MSAA_MAX_PIXELS;
}

/**
 * The largest 16:9 rectangle centered in a `w` x `h` canvas (device pixels). `visible` below 1: a canvas taller than
 * 16:9 may cut the frame's sides off, down to that share of its width in the middle; x is negative then.
 */
export function fit(w: number, h: number, visible = 1): Viewport {
  const vw = Math.min(Math.round(w / visible), Math.round(h * ASPECT));
  const vh = Math.min(h, Math.round(vw / ASPECT));
  return { x: Math.floor((w - vw) / 2), y: Math.floor((h - vh) / 2), w: vw, h: vh };
}

export function boardGroup(parts: readonly Part[], ctx: Pick<ActorContext, 'tex'>, fx = actorFx()): THREE.Group {
  const g = new THREE.Group();
  for (const p of parts) {
    const ms = p.mats.map((def) => makeMaterial(def, ctx.tex, fx));
    const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(p.matrix);
    mesh.renderOrder = (ms[0]?.userData.queue ?? 2000) * 1000 + p.order;
    if (p.decal) for (const m of ms) m.depthWrite = false;
    if (p.socket) mesh.userData.socket = p.socket;
    mesh.name = p.name;
    g.add(mesh);
  }
  return g;
}

/** A socket's back plate shows on the combat table once its hero is knocked out, never under a living one (QA P4i Q1). */
export function plateShown(socket: unknown, state: Pick<SceneState, 'board' | 'crater'>): boolean {
  return state.board === 'combat' && state.crater !== '' && state.crater === socket;
}

/** Frees the renderer's own GPU objects; the context is lost only when asked (review M5). */
export function freeRenderer(r: Pick<THREE.WebGLRenderer, 'dispose' | 'forceContextLoss'>, loseContext: boolean): void {
  r.dispose();
  if (loseContext) r.forceContextLoss();
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly boards: { tavern: THREE.Group; combat: THREE.Group; standard: THREE.Group };
  readonly compactGpu: boolean;
  readonly softwareRenderer: boolean;
  private quality: RenderQuality;
  private low: boolean;
  private lastResize: { w: number; h: number; dpr: number; ratio: number; low: boolean; visible: number } | null = null;
  /** What moves of the standard table itself. */
  private readonly live: LiveBoard | null;
  private readonly tableLight: TableLight;
  private readonly ambient: Record<'combat' | 'tavern' | 'standard', THREE.Vector3 | null>;
  private appearance: Appearance | undefined;
  /** The combat table's back plates of the sockets (`plateShown`). */
  private readonly plates: THREE.Object3D[];
  /** The leaderboard frame's glow (`Bacon_Leaderboard_Frame_glow`), over either board; its fade is the state's glow. */
  private readonly glow: THREE.Group;
  private readonly glowFx = actorFx();
  private readonly coins: CoinRow;
  /** What plays in the frame drawn next; null for a still one. */
  moment: Moment | null = null;
  /** The game's time in the frame drawn next (s), what the table's own motion goes by (`living.ts`). */
  tableTime = 0;
  /** The turn's rope in the frame drawn next (`constructed/rope.ts`); null, none. */
  rope: RopeMoment | null = null;
  private readonly fuse: RopeView | null;
  private readonly rest = new THREE.Vector3();
  private readonly jolt = new THREE.Vector3();
  private readonly nudge = new THREE.Vector2();
  /** The clips the minions hop by under a heavy blow (`render/hops.ts`), once they have arrived. */
  readonly hops = new Map<string, Clip>();
  private readonly hop = hopPose();
  private readonly turned = new THREE.Matrix4();
  private readonly actors = new Map<string, Actor>();
  /** Actors built ahead of the frames that show them (`prepare`), by object key. */
  private readonly ahead = new Map<string, Actor>();
  private readonly gold: { group: THREE.Group; set(text: string): void };
  private readonly marks = new MarksLayer();
  private readonly crossfade = new Crossfade();
  /** The edges of a canvas without MSAA, null with it and on a compact GPU. */
  private readonly edges: Edges | null;
  private readonly behind = new Behind();
  private readonly hidden: THREE.Object3D[] = [];
  /** The board of the frame drawn last ('' before the first). */
  private drawnBoard = '';
  private viewport: Viewport = { x: 0, y: 0, w: 1, h: 1 };
  private readonly ctx: ActorContext;
  private readonly warm: Actor[] = [];
  private readonly probes = new THREE.Group();
  private probed: readonly Obj[] = [];
  private readonly firsts: FirstDraws;
  /** `plan` ran: a new actor's or table's looks join the queue. */
  private planned = false;
  private readonly seen = new Set<string>();
  private readonly size = new THREE.Vector2();
  /** Gold and max gold last written to the label. */
  private shown = NaN;

  constructor(canvas: HTMLCanvasElement, ctx: ActorContext, quality: RenderQuality = 'auto') {
    this.ctx = ctx;
    this.quality = quality;
    // The canvas can grow to the screen (a full window, full screen): the larger of the two decides (review P4g m5).
    const win = canvas.ownerDocument.defaultView;
    const cssWidth = Math.max(canvas.clientWidth || Number.parseFloat(canvas.style.width) || 0, win?.screen.width ?? 0);
    const cssHeight = Math.max(canvas.clientHeight || Number.parseFloat(canvas.style.height) || 0, win?.screen.height ?? 0);
    // Hardware hints are available before creating the context. The texture limit arrives only afterwards.
    const compact = economical(win?.navigator ?? {}, Infinity);
    const dpr = win?.devicePixelRatio ?? 1;
    // An emulated phone on a CPU renderer: the samples would cost it a quarter of its frame rate.
    const slowPhone = fineCanvas(cssWidth, cssHeight, dpr) && isSoftwareRenderer(probedRenderer(canvas.ownerDocument));
    const antialias = quality !== 'low' && !slowPhone && msaaFor(cssWidth, cssHeight, dpr, compact);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias, alpha: false });
    // The client renders in gamma space: no colour conversions (research-3d.md section 6).
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(STAGE, 1);
    this.renderer.autoClear = false;
    this.softwareRenderer = isSoftwareRenderer(detectRenderer(this.renderer.getContext()));
    this.low = isLowQuality(quality, this.softwareRenderer);
    shared.simple.value = this.low ? 1 : 0;
    setAnisotropy(this.renderer.capabilities.getMaxAnisotropy(), this.low);
    this.root.scale.set(1, 1, -1);
    this.scene.add(this.root);
    this.compactGpu = this.softwareRenderer || economical(win?.navigator ?? {}, this.renderer.capabilities.maxTextureSize);
    this.edges = antialias || this.compactGpu ? null : new Edges();
    const tables = ctx.kit.section?.boards;
    this.ambient = { tavern: boardAmbient(tables?.tavern), combat: boardAmbient(tables?.combat), standard: boardAmbient(tables?.standard) };
    const std = ctx.kit.templates['std:board'] !== undefined;
    this.tableLight = new TableLight(this.compactGpu, std ? boardLight(tables?.standard) : ctx.lightSource, ctx.kit, std);
    if (!std) ctx.lighting = this.tableLight;
    this.root.add(this.tableLight.mesh);

    const cam = CAMERA;
    this.camera = new THREE.PerspectiveCamera(cam.fov, ASPECT, cam.near, cam.far);
    const f = rotate(cam.quat, [0, 0, 1]);
    const u = rotate(cam.quat, [0, 1, 0]);
    this.camera.position.set(cam.pos[0], cam.pos[1], -cam.pos[2]);
    this.camera.up.set(u[0], u[1], -u[2]);
    this.camera.lookAt(cam.pos[0] + f[0], cam.pos[1] + f[1], -(cam.pos[2] + f[2]));

    this.firsts = new FirstDraws(this.renderer, this.camera);
    // The combat table's textures are loaded once a step shows it (P4g); the tavern's with the first step.
    const standardCtx = ctx.lazy?.(boardTextures('standard')) ?? ctx;
    this.boards = {
      tavern: boardGroup(ctx.kit.boards.tavern, ctx),
      combat: boardGroup(ctx.kit.boards.combat, ctx.lazy?.(boardTextures('combat')) ?? ctx),
      standard: boardGroup(ctx.kit.templates['std:board']?.parts ?? [], standardCtx),
    };
    const table = ctx.kit.section;
    this.live = std && table?.boards.standard
      ? new LiveBoard(this.boards.standard, table.boards.standard, (id) => table.meshes.find((m) => m.id === id)?.skin, (name) => ctx.clip?.(name)) : null;
    const rope = std ? ctx.kit.templates.rope : undefined;
    const fuse = table?.spells['turn.timer'];
    this.fuse = rope ? new RopeView(boardGroup(rope.parts, ctx.lazy?.(ROPE_GROUP) ?? ctx), rope, (path) => {
      const node = fuse?.nodes.find((n) => n.path === path);
      const skin = node?.bones && table?.meshes.find((m) => m.id === node.mesh)?.skin;
      return node?.bones && skin ? { skin, bones: node.bones } : null;
    }, (name) => ctx.clip?.(name)) : null;
    if (this.fuse) this.root.add(this.fuse.group);
    this.boards.standard.visible = false;
    this.root.add(this.boards.tavern, this.boards.combat, this.boards.standard);
    this.plates = this.boards.combat.children.filter((m) => m.userData.socket !== undefined);
    this.glow = boardGroup(ctx.kit.glow ?? [], ctx, this.glowFx);
    this.glow.visible = false;
    this.coins = new CoinRow(ctx);
    this.root.add(this.glow, this.coins.group);

    // With the client's coins (P2d) the counter stands alone in its plaque, as in the game.
    this.gold = this.label(GOLD, 0.55, ctx.kit.templates.coin ? null : ctx.image('gold.coin'));
  }

  /** Called after a full model has loaded. The old model removes its own meshes on release. */
  setAppearance(appearance: Appearance): void {
    this.appearance = appearance;
    // Keep an already captured frame of the outgoing table when a combat changes its skin.
    for (const phase of ['tavern', 'combat'] as const) {
      const face = appearance.model?.[phase];
      if (face && !face.group.parent) {
        face.group.visible = false;
        this.root.add(face.group);
        if (this.planned) this.firsts.add(face.group, boardTextures(phase));
      }
      for (const part of this.boards[phase].children) part.visible = !face || face.keep(part.name);
    }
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
    mesh.renderOrder = LAYER.number;
    group.add(mesh);
    if (icon) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(em * 1.2, em * 1.2).rotateX(-Math.PI / 2).scale(1, 1, -1),
        new THREE.MeshBasicMaterial({ map: icon, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
      m.position.x = -em * 1.6;
      m.renderOrder = LAYER.numberIcon;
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

  /** An object drawn with the table in its space (Unity, Z mirrored at the root): the particle effects (K3b). */
  /**
   * Drawn before the scene in every frame, into targets of its own (the effects' render textures: the frost nova's wipe,
   * `SceneFx.prerender`); the frame's target and clear colour stay as they were.
   */
  before: ((renderer: THREE.WebGLRenderer) => void) | null = null;

  add(object: THREE.Object3D): void {
    this.root.add(object);
  }

  /** A small scene of its own, drawn off the table's canvas on a clear ground: its RGBA pixels, bottom row first. */
  pixels(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number): Uint8Array {
    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
    const before = r.getRenderTarget();
    const colour = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    const px = new Uint8Array(w * h * 4);
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);
    r.readRenderTargetPixels(target, 0, 0, w, h, px);
    r.setClearColor(colour, alpha);
    r.setRenderTarget(before);
    target.dispose();
    return px;
  }

  /**
   * Builds one hidden actor per probe for `plan`. Their textures are only named (`ActorContext.lazy`, P4g): a program
   * does not depend on its pictures.
   */
  probe(probes: readonly Obj[]): void {
    for (const o of probes) {
      const a = createActor(o.kind, { ...(this.ctx.lazy?.(textureGroup(o)) ?? this.ctx), probe: true }, o.team);
      a.apply(o);
      this.probes.add(a.root);
      this.warm.push(a);
    }
    this.probed = probes;
    this.probes.visible = false;
    this.root.add(this.probes);
  }

  /**
   * The programs of the first frame, linked side by side (`compileAsync`, KHR_parallel_shader_compile): the table, its
   * light and the actors `prepare` built. Everything else is linked and drawn first behind the frames after it
   * (`plan`, `prime`).
   */
  async warmUp(board: string, reducedMotion = false): Promise<void> {
    // The coins' pictures are asked for now.
    this.coins.draw(1, 1, null);
    this.coins.draw(0, 0, null);
    // Still steps are left to three's first-use compilation.
    if (reducedMotion) return;
    const { edges } = this;
    const table = board === 'standard' || board === 'combat' ? this.boards[board] : this.boards.tavern;
    const now = [table, this.tableLight.mesh, this.gold.group, this.coins.group, ...[...this.ahead.values()].map((a) => a.root)];
    await Promise.all([
      ...now.map((root) => this.renderer.compileAsync(root, this.camera, this.scene)),
      ...(edges && !this.low ? [edges.warm(this.renderer)] : []),
    ]);
  }

  /**
   * Finds the looks the game can show (`FirstDraws`), a slice between two `yield`s: after the first frame, whose own
   * are known already. `wanted`: the groups the game's steps draw (`textureGroup`, `boardGroup`); the rest of the probes
   * is left out. `effects`: the particle effects' (`SceneFx.looks`).
   */
  *plan(wanted: ReadonlySet<string>, effects: Iterable<{ root: THREE.Object3D; tag: string; target: Target }>): Generator<void> {
    const { firsts } = this;
    this.planned = true;
    firsts.saw(this.scene);
    for (const [i, a] of this.warm.entries()) {
      const o = this.probed[i] as Obj;
      const tag = textureGroup(o);
      if (!wanted.has(tag)) continue;
      firsts.add(a.root, tag);
      // A fading actor's opaque materials blend: another pipeline.
      a.apply({ ...o, alpha: 0.5 });
      firsts.add(a.root, tag);
      yield;
    }
    for (const board of ['tavern', 'combat', 'standard'] as const) {
      const tag = boardTextures(board);
      if (!wanted.has(tag)) continue;
      firsts.add(this.boards[board], tag);
      const face = board === 'standard' ? undefined : this.appearance?.model?.[board];
      if (face) firsts.add(face.group, tag);
      yield;
    }
    if (this.fuse) firsts.add(this.fuse.group, ROPE_GROUP);
    firsts.add(this.tableLight.mesh, '');
    firsts.add(this.coins.group, '');
    firsts.add(this.marks.scene, '');
    if (!this.low) {
      firsts.add(this.glow, '');
      firsts.add(this.crossfade.scene, '');
    }
    this.behind.looks(firsts);
    yield;
    for (const e of effects) {
      firsts.add(e.root, e.tag, e.target);
      yield;
    }
  }

  /** The looks of the steps to come go first (`tag`s as `plan` has them). */
  order(rank: (tag: string) => number): void {
    this.firsts.order(rank);
  }

  /** Whether a look under one of `tags` waits for its first draw (any look without `tags`). */
  unprimed(tags?: ReadonlySet<string>): boolean {
    return tags ? this.firsts.pending(tags) : this.firsts.left > 0;
  }

  /** A share of the first draws, right before `draw`: that clears the canvas over them. */
  prime(mode: PrimeMode): void {
    this.firsts.tick(mode);
  }

  /** True when low-quality rendering is active (selected by viewer or auto-enabled on a software renderer). */
  get lowQuality(): boolean {
    return this.low;
  }

  /** Switches the rendering quality tier at runtime: resolution, anisotropy, shadows, glow and simplified materials. */
  setQuality(quality: RenderQuality): void {
    const nextLow = isLowQuality(quality, this.softwareRenderer);
    const changed = quality !== this.quality || nextLow !== this.low;
    this.quality = quality;
    this.low = nextLow;
    shared.simple.value = nextLow ? 1 : 0;
    const aniso = applyAnisotropyQuality(nextLow);
    this.scene.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const list: THREE.Material[] = Array.isArray(ob.material) ? (ob.material as THREE.Material[]) : [ob.material as THREE.Material];
      for (const m of list) {
        if (!(m instanceof THREE.ShaderMaterial)) continue;
        for (const u of Object.values(m.uniforms)) {
          if (u.value instanceof THREE.Texture && u.value.anisotropy !== aniso) {
            u.value.anisotropy = aniso;
            u.value.needsUpdate = true;
          }
        }
      }
    });
    if (changed && this.lastResize) {
      this.resize(this.lastResize.w, this.lastResize.h, this.lastResize.dpr, this.lastResize.visible);
    }
  }

  resize(cssWidth: number, cssHeight: number, dpr: number, visible = 1): void {
    const r = renderRatio(cssWidth, cssHeight, dpr, this.compactGpu, this.low ? 'low' : this.quality);
    const last = this.lastResize;
    this.lastResize = { w: cssWidth, h: cssHeight, dpr, ratio: r, low: this.low, visible };
    // The panel and the stage can report the same layout on the first frame. Keep the
    // current buffer when only a notification changed. A tier switch also affects crossfade.
    if (last && last.w === cssWidth && last.h === cssHeight && last.ratio === r
      && last.low === this.low && last.visible === visible) return;
    // setPixelRatio calls setSize internally, allocating the old size at the new ratio.
    this.renderer.setDrawingBufferSize(Math.max(1, Math.round(cssWidth)), Math.max(1, Math.round(cssHeight)), r);
    this.renderer.getDrawingBufferSize(this.size);
    this.viewport = fit(this.size.x, this.size.y, visible);
    if (!this.low) this.crossfade.size(this.viewport.w / r, this.viewport.h / r, this.viewport);
    if (!this.low) this.edges?.size(this.viewport, this.size.x, this.size.y);
    this.behind.size(this.viewport, this.size.x, this.size.y);
  }

  /**
   * Draws the scene state; `time` (s) runs the idle effects; step marks at `marksAlpha` (0 = hidden); `fade`: the
   * opacity of the table before a turn over this frame (`crossfadeAlpha`, 0 outside a playing turn); `over`: an object
   * drawn over the state that is not part of it (the hero card under the cursor); `turning`: a playing step turns the
   * table later (this frame is kept for it); `still`: nothing but the idle effects moved since the frame before, so the
   * picture of the table behind an end screen serves again.
   */
  draw(state: SceneState, time: number, marks: readonly Mark[], marksAlpha: number, fade = 0, over: Obj | null = null, turning = false,
    still = false): void {
    shared.time.value = time;
    shared.simple.value = this.low ? 1 : 0;
    if (state.board !== this.drawnBoard) {
      if (!this.low && fade > 0 && this.drawnBoard !== '') this.crossfade.capture(this.renderer, this.scene, this.camera);
      this.drawnBoard = state.board;
    }
    const preset = this.appearance?.boardId;
    const fixed = preset === 'tavern' || preset === 'combat';
    const board = fixed ? preset : state.board;
    const model = this.appearance?.model;
    const face = board === 'standard' ? undefined : model?.[board];
    if (model) {
      model.combat.group.visible = face === model.combat;
      if (model.tavern) model.tavern.group.visible = face === model.tavern;
    }
    this.boards.tavern.visible = board === 'tavern';
    this.boards.combat.visible = board === 'combat';
    this.boards.standard.visible = state.board === 'standard';
    if (this.boards.standard.visible) this.live?.update(this.tableTime);
    this.fuse?.update(this.boards.standard.visible ? this.rope : null);
    // The lighting setting is the Battlegrounds tables' (their appearance); the standard one goes by the device.
    const ambient = turnedAmbient(face?.ambient ?? this.ambient[board], this.moment,
      (from) => (fixed || from === 'standard' ? null : model?.[from]?.ambient ?? this.ambient[from]));
    this.tableLight.update(state, ambient, this.appearance?.lighting ?? (board === 'standard' ? 'auto' : 'off'), this.low);
    for (const m of this.plates) m.visible = plateShown(m.userData.socket, state);
    this.glow.visible = !this.low && state.glow > 0.001;
    this.glowFx.fade.value = state.glow * GLOW_LEVEL;
    const seen = this.seen;
    seen.clear();
    const fading = this.low || turning || fade > 0 ? null : Crossfade.fading(state);
    for (const key in state.objects) {
      const o = over?.key === key ? over : key === fading?.key ? { ...fading, alpha: 1 } : state.objects[key] as Obj;
      if (key === KEYS.corners) {
        if (face && !face.corners) continue;
        if (fixed) {
          this.put({ ...o, used: board === 'combat', pop: 0 });
          continue;
        }
      }
      this.put(o);
    }
    if (over && !seen.has(over.key)) this.put(over);
    for (const [key, a] of this.actors) {
      if (!seen.has(key)) {
        a.dispose();
        this.actors.delete(key);
      }
    }
    const shown = state.gold * 1000 + state.maxGold * 10_000_000;
    if (shown !== this.shown) {
      this.shown = shown;
      this.gold.set(state.maxGold > 0 ? `${state.gold}/${state.maxGold}` : '');
    }
    this.coins.draw(state.gold, state.maxGold, this.moment);
    if (this.moment) this.shakeMinions(state, this.moment);
    let covered = false;
    for (let i = 0; i < (this.moment?.count ?? 0) && !covered; i++) covered = COVERS(this.moment?.effects[i]?.event.effect ?? '');
    for (const a of this.actors.values()) if (a.kind === 'hand') raiseHand(a.root, covered);

    const { renderer } = this;
    const pr = renderer.getPixelRatio();
    renderer.getDrawingBufferSize(this.size);
    renderer.setScissorTest(false);
    if (!this.low) this.before?.(renderer);
    renderer.setViewport(0, 0, this.size.x / pr, this.size.y / pr);
    renderer.clear();
    const vp = this.viewport;
    renderer.setViewport(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissor(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    renderer.setScissorTest(true);
    const drawMarks = (): void => {
      if (this.marks.draw(marks, marksAlpha, state, vp, this.ctx.partnerWord)) renderer.render(this.marks.scene, this.marks.camera);
    };
    let behind = 0;
    for (const a of this.actors.values()) behind = Math.max(behind, a.behind);
    if (behind > 0.001) {
      if (fading) this.actors.get(fading.key)?.apply(fading);
      // The marks belong to the table: they go out of focus with it.
      this.drawEnd(behind, still, over && !(over.key in state.objects) ? this.actors.get(over.key) : undefined, drawMarks);
    } else {
      this.behind.release();
      const card = fading ? this.actors.get(fading.key)?.root : undefined;
      this.shaking(() => {
        const drawn = (): void => { renderer.render(this.scene, this.camera); };
        if (!fading || !card) {
          drawn();
          return;
        }
        this.crossfade.layered(renderer, fading.alpha, (on) => {
          card.visible = on;
          drawn();
        });
      });
    }
    if (!this.low) {
      if (turning) this.crossfade.keep(renderer);
      else this.crossfade.kept = false;
      this.crossfade.overlay(renderer, fade);
      this.edges?.apply(renderer);
    } else {
      this.crossfade.kept = false;
    }
    renderer.setViewport(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    if (behind <= 0.001) drawMarks();
    renderer.setScissorTest(false);
  }

  /**
   * An end screen: the table behind it, drawn and blurred once and shown again while it stands still, then the screen's own
   * parts (and the card under the cursor), sharp.
   */
  private drawEnd(amount: number, still: boolean, card: Actor | undefined, drawMarks: () => void): void {
    const { renderer, hidden } = this;
    const vp = this.viewport;
    const pr = renderer.getPixelRatio();
    const inFrame = (): void => {
      renderer.setViewport(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
      renderer.setScissor(vp.x / pr, vp.y / pr, vp.w / pr, vp.h / pr);
    };
    const sharp = new Set<THREE.Object3D>();
    for (const a of this.actors.values()) if (a.over || a === card) sharp.add(a.root);
    const only = (want: (ob: THREE.Object3D) => boolean): void => {
      for (const ob of this.root.children) {
        if (!ob.visible || want(ob)) continue;
        ob.visible = false;
        hidden.push(ob);
      }
      renderer.render(this.scene, this.camera);
      for (const ob of hidden) ob.visible = true;
      hidden.length = 0;
    };
    if (!still || !this.behind.ready) {
      this.shaking(() => { only((ob) => !sharp.has(ob)); });
      drawMarks();
      this.behind.take(renderer, amount, !this.low);
    }
    this.behind.apply(renderer, amount);
    inFrame();
    renderer.clearDepth();
    only((ob) => sharp.has(ob));
  }

  /** Only the table's picture shakes: what is pointed at, the marks and an end screen's own parts stay at rest. */
  private shaking(draw: () => void): void {
    const shaken = this.moment !== null && cameraShake(this.moment.effects, this.moment.count, this.jolt);
    if (shaken) {
      this.rest.copy(this.camera.position);
      this.camera.position.add(this.jolt.set(this.jolt.x, this.jolt.y, -this.jolt.z));
    }
    draw();
    if (shaken) this.camera.position.copy(this.rest);
  }

  private shakeMinions(state: SceneState, { effects, count }: Moment): void {
    for (const key in state.objects) {
      const o = state.objects[key] as Obj;
      const root = o.kind === 'minion' ? this.actors.get(key)?.root : undefined;
      if (!root) continue;
      const m = root.matrix.elements;
      if (this.hops.size > 0) {
        if (!minionHop(effects, count, this.hops, key, o.x, o.z, this.hop)) continue;
        const [x, y, z] = [m[12], m[13], m[14]];
        root.matrix.setPosition(0, 0, 0).premultiply(this.turned.makeRotationFromQuaternion(this.hop.q));
        root.matrix.setPosition(x + this.hop.p.x, y + this.hop.p.y, z + this.hop.p.z);
        continue;
      }
      if (!minionShake(effects, count, key, o.x, o.z, this.nudge)) continue;
      m[12] += this.nudge.x;
      m[14] += this.nudge.y;
    }
  }

  /** The actor of `o` as it stands now, made (or remade for another kind) when needed. */
  private put(o: Obj): void {
    this.seen.add(o.key);
    let a = this.actors.get(o.key);
    if (!a || a.kind !== o.kind) {
      a?.dispose();
      const built = this.ahead.get(o.key);
      this.ahead.delete(o.key);
      if (built && built.kind !== o.kind) built.dispose();
      a = built?.kind === o.kind ? built : createActor(o.kind, this.ctx, o.team);
      this.actors.set(o.key, a);
      this.root.add(a.root);
    }
    a.apply(o);
  }

  /**
   * Builds the actor of `o` before a frame shows it, with its materials' programs bound: a step that brings many new
   * objects (a combat's start, both rows anew) made a 70 ms frame at CPU x4 building them (P4g). False when `o`
   * already has one.
   */
  prepare(o: Obj): boolean {
    if (this.actors.get(o.key)?.kind === o.kind || this.ahead.get(o.key)?.kind === o.kind) return false;
    this.ahead.get(o.key)?.dispose();
    const a = createActor(o.kind, this.ctx, o.team);
    a.apply(o);
    this.renderer.compile(a.root, this.camera, this.scene);
    this.ahead.set(o.key, a);
    if (this.planned) this.firsts.add(a.root, textureGroup(o));
    return true;
  }

  /** Frees the actors built ahead whose keys `keep` no longer wants. */
  dropAhead(keep: (key: string) => boolean): void {
    for (const [key, a] of this.ahead) {
      if (keep(key)) continue;
      a.dispose();
      this.ahead.delete(key);
    }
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
    for (const a of [...this.actors.values(), ...this.ahead.values(), ...this.warm]) a.dispose();
    this.actors.clear();
    this.ahead.clear();
    this.warm.length = 0;
    this.scene.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const geometry = ob.geometry as THREE.BufferGeometry;
      geometry.dispose();
      const list: THREE.Material[] = Array.isArray(ob.material) ? (ob.material as THREE.Material[]) : [ob.material as THREE.Material];
      for (const m of list) m.dispose();
    });
    this.firsts.dispose();
    this.marks.dispose();
    this.crossfade.dispose();
    this.edges?.dispose();
    this.behind.dispose();
    freeRenderer(this.renderer, loseContext);
  }
}
