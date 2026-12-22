// The first draw of every look before a step shows it. Linking a program is not enough: the GPU's driver builds the
// pipeline of a draw (the program with its blending, its vertex layout and the target's format and samples) when it
// first meets it, tens of ms each, and a draw into another target builds another one. So each is drawn once on the
// canvas itself, as a triangle of no size, at the start of a frame that then clears and draws the table.
// The looks are read off the scene's own meshes: a new material needs no line here.
import * as THREE from 'three';

/** A look to draw: a material of its own, without pictures, and a triangle laid out as its mesh's geometry. */
interface Look {
  readonly material: THREE.Material;
  readonly geometry: THREE.BufferGeometry;
  readonly tag: string;
  readonly target: Target;
  linked: boolean;
  /** A frame has shown it: only its program is kept. */
  drawn: boolean;
}

/** The canvas, or a texture with a depth buffer or without one. */
export type Target = 'canvas' | 'depth' | 'flat';

/** `still`: nothing moves; `wait`: a step waits for its looks; `play`: a step plays; `busy`: with effects on the table. */
export type PrimeMode = 'still' | 'wait' | 'play' | 'busy';

/** Programs are handed to the driver for at most this long a frame (ms of the page); a frame that a step waits in. */
const LINK_MS = 4;
const LINK_WAIT_MS = 16;
/** At most this many first draws in a frame. */
const MOST = 4;
/** The GPU done with a frame's first draws sooner than this (ms, seen a frame later): the next takes twice as many. */
const QUICK_MS = 45;
/** A GPU that does not answer for this long (ms) is not waited for. */
const SILENT_MS = 1000;

type Program = { isReady(): boolean } | undefined;

export class FirstDraws {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.Camera;
  /**
   * The looks found so far. Their materials are kept until the scene's end: a program lives as long as a material that
   * uses it, and the one it was found on may leave the table (its actor's) and take the program along.
   */
  private readonly known = new Map<string, Look>();
  private queue: Look[] = [];
  private readonly shaders = new Map<string, number>();
  private readonly shapes = new Map<string, THREE.BufferGeometry>();
  private readonly blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  private rank: (tag: string) => number = () => 0;
  private readonly mesh = new THREE.Mesh();
  private readonly scene = new THREE.Scene();
  private readonly targets = new Map<Target, THREE.WebGLRenderTarget>();
  private sync: WebGLSync | null = null;
  private since = 0;
  private batch = 1;

  constructor(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    this.renderer = renderer;
    this.camera = camera;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.scene.add(this.mesh);
  }

  /** How many looks wait. */
  get left(): number {
    return this.queue.length;
  }

  /** The looks of `root`'s meshes, shown or not, wait under `tag` (what `order` and `pending` go by). */
  add(root: THREE.Object3D, tag: string, target: Target = 'canvas'): void {
    root.traverse((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const mesh = ob as THREE.Mesh;
      for (const m of materialsOf(mesh)) this.look(mesh.geometry, m, tag, target);
    });
  }

  /** One look that no mesh of the scene has (a full-screen pass whose material is set as it is drawn). */
  look(geometry: THREE.BufferGeometry, material: THREE.Material, tag: string, target: Target = 'canvas', drawn = false): void {
    // A number not laid out yet: another one's look serves.
    if (!geometry.hasAttribute('position')) return;
    const layout = layoutOf(geometry, material);
    const key = this.key(layout, material, target);
    if (this.known.has(key)) return;
    let shape = this.shapes.get(layout);
    if (!shape) this.shapes.set(layout, (shape = triangle(geometry, layout)));
    const look: Look = { material: this.copy(material), geometry: shape, tag, target, linked: false, drawn };
    this.known.set(key, look);
    this.queue.push(look);
    this.sort();
  }

  /** What `root` shows was drawn by the frame before: its programs are kept, there is nothing to draw. */
  saw(root: THREE.Object3D): void {
    root.traverseVisible((ob) => {
      if (!(ob instanceof THREE.Mesh)) return;
      const mesh = ob as THREE.Mesh;
      if (mesh.geometry instanceof THREE.InstancedBufferGeometry && mesh.geometry.instanceCount === 0) return;
      for (const m of materialsOf(mesh)) this.look(mesh.geometry, m, '', 'canvas', true);
    });
  }

  /** The looks of the lowest rank go first. */
  order(rank: (tag: string) => number): void {
    this.rank = rank;
    this.sort();
  }

  pending(tags: ReadonlySet<string>): boolean {
    return this.queue.some((l) => !l.drawn && tags.has(l.tag));
  }

  private sort(): void {
    this.queue.sort((a, b) => this.rank(a.tag) - this.rank(b.tag));
  }

  /**
   * The frame's share of the work, before the frame is cleared and drawn. The GPU's answer to the last share is waited
   * for (without blocking the page), except while a step waits.
   */
  tick(mode: PrimeMode): void {
    if (this.queue.length === 0) {
      this.rest();
      return;
    }
    const t0 = performance.now();
    for (const l of this.queue) {
      if (l.linked) continue;
      if (performance.now() - t0 > (mode === 'wait' ? LINK_WAIT_MS : LINK_MS)) break;
      this.show(l);
      this.renderer.compile(this.scene, this.camera);
      l.linked = true;
    }
    this.queue = this.queue.filter((l) => !(l.linked && l.drawn));
    // An effect's own frames have no room for a draw; a program not linked by its first show would hold them longer.
    if (mode === 'busy' || (mode !== 'wait' && !this.answered(t0))) return;
    const n = mode === 'play' ? 1 : mode === 'wait' ? MOST : this.batch;
    const now = this.queue.filter((l) => l.linked && this.ready(l)).slice(0, n);
    if (now.length === 0) return;
    this.queue = this.queue.filter((l) => !now.includes(l));
    this.draw(now);
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (this.sync) gl.deleteSync(this.sync);
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.since = t0;
  }

  /** The GPU is done with the last share; how soon sets the size of the next. */
  private answered(now: number): boolean {
    if (!this.sync) return true;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const took = now - this.since;
    if (gl.getSyncParameter(this.sync, gl.SYNC_STATUS) !== gl.SIGNALED && took < SILENT_MS) return false;
    gl.deleteSync(this.sync);
    this.sync = null;
    this.batch = took < QUICK_MS ? Math.min(this.batch * 2, MOST) : 1;
    return true;
  }

  /** The program is linked: a draw does not wait for the driver's compiler. */
  private ready(l: Look): boolean {
    const p = (this.renderer.properties.get(l.material) as { currentProgram?: Program }).currentProgram;
    return p === undefined || p.isReady();
  }

  private draw(looks: readonly Look[]): void {
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    for (const l of looks) {
      renderer.setRenderTarget(this.target(l.target));
      this.show(l);
      renderer.render(this.scene, this.camera);
    }
    renderer.setRenderTarget(before);
  }

  private show(l: Look): void {
    this.mesh.geometry = l.geometry;
    this.mesh.material = l.material;
  }

  private target(kind: Target): THREE.WebGLRenderTarget | null {
    if (kind === 'canvas') return null;
    let t = this.targets.get(kind);
    if (!t) this.targets.set(kind, (t = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: kind === 'depth' })));
    return t;
  }

  /** The material's program and state without its pictures: those go up in their own time. */
  private copy(m: THREE.Material): THREE.Material {
    if (!(m instanceof THREE.ShaderMaterial)) {
      const c = m.clone() as THREE.Material & { map?: THREE.Texture | null };
      if (c.map) c.map = this.blank;
      return c;
    }
    const c = new THREE.ShaderMaterial({
      vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: { ...(m.defines as Record<string, unknown>) },
      uniforms: Object.fromEntries(Object.entries(m.uniforms).map(([k, u]) => [k, { value: u.value instanceof THREE.Texture ? null : u.value as unknown }])),
    });
    for (const k of STATE) Object.assign(c, { [k]: m[k] });
    return c;
  }

  /** What the driver tells one pipeline from another by, as far as our materials differ in it. */
  private key(layout: string, m: THREE.Material, target: Target): string {
    const program = m instanceof THREE.ShaderMaterial
      ? `${this.shader(m.vertexShader)},${this.shader(m.fragmentShader)},${JSON.stringify(m.defines)}`
      : `${m.type},${String((m as { map?: unknown }).map != null)}`;
    const opaque = !m.transparent && m.blending === THREE.NormalBlending;
    const blend = opaque || m.blending === THREE.NoBlending ? 'none'
      : [m.blending, m.blendSrc, m.blendDst, m.blendEquation, m.blendSrcAlpha, m.blendDstAlpha, m.blendEquationAlpha].join();
    return `${target}|${program}|${String(m.side)}${String(opaque)}|${blend}|${layout}`;
  }

  private shader(text: string): number {
    let id = this.shaders.get(text);
    if (id === undefined) this.shaders.set(text, (id = this.shaders.size));
    return id;
  }

  /** Nothing waits: what was only for the drawing goes. */
  private rest(): void {
    for (const t of this.targets.values()) t.dispose();
    this.targets.clear();
    if (this.sync) (this.renderer.getContext() as WebGL2RenderingContext).deleteSync(this.sync);
    this.sync = null;
  }

  dispose(): void {
    this.queue = [];
    this.rest();
    for (const l of this.known.values()) l.material.dispose();
    this.known.clear();
    for (const g of this.shapes.values()) g.dispose();
    this.shapes.clear();
    this.blank.dispose();
  }
}

/** The settings of a material that reach its program or its pipeline. */
const STATE = ['side', 'transparent', 'blending', 'blendSrc', 'blendDst', 'blendEquation', 'blendSrcAlpha', 'blendDstAlpha', 'blendEquationAlpha',
  'premultipliedAlpha', 'depthTest', 'depthWrite', 'depthFunc', 'alphaTest', 'vertexColors', 'toneMapped', 'forceSinglePass'] as const;

/** The attributes the material's program reads, as the vertex layout has them. */
function layoutOf(geometry: THREE.BufferGeometry, m: THREE.Material): string {
  const vertex = m instanceof THREE.ShaderMaterial ? m.vertexShader : null;
  return Object.entries(geometry.attributes).filter(([name]) => vertex === null || name === 'position' || vertex.includes(name))
    .map(([name, a]) => `${name}:${String(a.itemSize)}${a.array.constructor.name}${a.normalized ? 'n' : ''}${a instanceof THREE.InstancedBufferAttribute ? 'i' : ''}`)
    .sort().join();
}

/** A triangle of no size with the attributes of `layout`, as `geometry` has them. */
function triangle(geometry: THREE.BufferGeometry, layout: string): THREE.BufferGeometry {
  const instanced = geometry instanceof THREE.InstancedBufferGeometry;
  const out = instanced ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  if (out instanceof THREE.InstancedBufferGeometry) out.instanceCount = 1;
  for (const part of layout.split(',')) {
    const name = part.slice(0, part.indexOf(':'));
    const a = geometry.getAttribute(name);
    const rows = new (a.array.constructor as Float32ArrayConstructor)(a.itemSize * 3);
    out.setAttribute(name, a instanceof THREE.InstancedBufferAttribute
      ? new THREE.InstancedBufferAttribute(rows, a.itemSize, a.normalized) : new THREE.BufferAttribute(rows, a.itemSize, a.normalized));
  }
  return out;
}

function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}
