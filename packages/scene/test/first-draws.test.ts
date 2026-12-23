// The first draws of the looks to come (`render/first-draws.ts`) on a renderer that writes down what it is asked.
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorFx, makeMaterial, seeThrough, type MatDef } from '../src/render/materials.ts';
import { FirstDraws } from '../src/render/first-draws.ts';

interface Drawn { material: THREE.Material; blending: THREE.Blending; picture: unknown; instances: number; target: string }

function renderer() {
  const drawn: Drawn[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const gpu = { done: true, ready: true, syncs: 0 };
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => { gpu.syncs++; return {}; }, deleteSync: () => { gpu.syncs--; }, getSyncParameter: () => (gpu.done ? 3 : 0),
  };
  const linked: THREE.Material[] = [];
  const r = {
    getContext: () => gl, getPixelRatio: () => 1, getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; },
    properties: { get: () => ({ currentProgram: { isReady: () => gpu.ready } }) },
    compile: (scene: THREE.Scene) => { linked.push((scene.children[0] as THREE.Mesh).material as THREE.Material); },
    render: (scene: THREE.Scene) => {
      const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      drawn.push({
        material: mesh.material, blending: mesh.material.blending, picture: mesh.material.uniforms.map?.value,
        instances: (mesh.geometry as { instanceCount?: number }).instanceCount ?? 1, target: target === null ? 'canvas' : target.depthBuffer ? 'depth' : 'flat',
      });
    },
  };
  return { r: r as unknown as THREE.WebGLRenderer, drawn, linked, gpu };
}

const def = (shader = 'Hero/Diffuse/Diffuse'): MatDef => ({ name: 'x', shader, queue: -1, tex: { _MainTex: { url: 'a', scale: [1, 1], offset: [0, 0], clamp: [false, false] } }, floats: {}, colors: {} });
const picture = new THREE.Texture();
const mesh = (m: THREE.Material): THREE.Mesh => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
const opaque = () => makeMaterial(def(), () => picture, actorFx());
const all = (f: FirstDraws, mode: 'still' | 'play' | 'wait' = 'still'): void => { for (let i = 0; i < 50 && f.left > 0; i++) f.tick(mode); };

afterEach(() => { vi.restoreAllMocks(); });

describe('one program for an opaque look and its fade', () => {
  it("never takes three's OPAQUE define: the same key opaque and see-through, blended only while it fades", () => {
    const m = opaque();
    const isOpaque = (): boolean => !m.transparent && m.blending === THREE.NormalBlending;
    expect([isOpaque(), m.blending]).toEqual([false, THREE.NoBlending]);
    seeThrough(m, true);
    expect([isOpaque(), m.transparent, m.blending]).toEqual([false, true, THREE.NormalBlending]);
    seeThrough(m, false);
    expect([m.transparent, m.blending]).toEqual([false, THREE.NoBlending]);
  });
});

describe('the first draws', () => {
  it('one a look, however many materials have it; the fade of an opaque one is another', () => {
    const { r, drawn } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    const a = opaque();
    f.add(mesh(a), 'minion');
    f.add(mesh(opaque()), 'minion');
    seeThrough(a, true);
    f.add(mesh(a), 'minion');
    seeThrough(a, false);
    expect(f.left).toBe(2);
    all(f);
    expect(drawn.map((d) => d.blending)).toEqual([THREE.NoBlending, THREE.NormalBlending]);
  });

  it('draws a copy without its pictures, one instance of an empty batch', () => {
    const { r, drawn } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    const m = opaque();
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    geo.instanceCount = 0;
    f.add(new THREE.Mesh(geo, m), 'fx:freeze', 'depth');
    all(f);
    expect(drawn).toMatchObject([{ picture: null, instances: 1, target: 'depth' }]);
    expect(m.uniforms.map?.value).toBe(picture);
    expect(geo.instanceCount).toBe(0);
  });

  it('a mesh without a geometry yet (a number not laid out) is left to another of its kind', () => {
    const { r } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    f.add(new THREE.Mesh(new THREE.BufferGeometry(), opaque()), 'minion');
    expect(f.left).toBe(0);
    f.add(mesh(opaque()), 'minion');
    expect(f.left).toBe(1);
  });

  it('what a frame has shown is not drawn, only kept', () => {
    const { r, drawn, linked } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    const root = new THREE.Group();
    root.add(mesh(opaque()));
    f.saw(root);
    f.add(mesh(opaque()), 'minion');
    expect(f.pending(new Set(['minion', '']))).toBe(false);
    all(f);
    // Its program is kept by a material of its own.
    expect([drawn.length, linked.length, f.left]).toEqual([0, 1, 0]);
  });

  it('the looks of the steps to come go first; a waiting step sees its own done', () => {
    const { r, drawn } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    const [late, soon] = [makeMaterial(def('Hero/Diffuse/Diffuse_Transparent'), () => picture), opaque()];
    f.add(mesh(late), 'hero');
    f.add(mesh(soon), 'minion');
    f.order((tag) => (tag === 'minion' ? 0 : 1));
    expect(f.pending(new Set(['minion']))).toBe(true);
    f.tick('play');
    expect(drawn.map((d) => (d.material as { fragmentShader?: string }).fragmentShader)).toEqual([soon.fragmentShader]);
    expect([f.pending(new Set(['minion'])), f.pending(new Set(['hero']))]).toEqual([false, true]);
  });

  it('waits for the GPU to finish a share, but not while a step waits; never draws an unlinked program', () => {
    const { r, drawn, gpu } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    f.add(mesh(opaque()), 'a');
    f.add(mesh(makeMaterial(def('Hero/Diffuse/Diffuse_Transparent'), () => picture)), 'b');
    f.add(mesh(makeMaterial(def('Hero/Particle/Particles_Transparent'), () => picture)), 'c');
    gpu.ready = false;
    f.tick('wait');
    expect(drawn).toHaveLength(0);
    gpu.ready = true;
    gpu.done = false;
    f.tick('still');
    f.tick('still');
    expect(drawn).toHaveLength(1);
    f.tick('wait');
    expect(drawn).toHaveLength(3);
  });

  it('with an effect on the table the programs are linked, nothing is drawn', () => {
    const { r, drawn, linked } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    f.add(mesh(opaque()), 'a');
    f.add(mesh(makeMaterial(def('Hero/Diffuse/Diffuse_Transparent'), () => picture)), 'b');
    f.tick('busy');
    f.tick('busy');
    expect([linked.length, drawn.length, f.left]).toEqual([2, 0, 2]);
  });

  it('a material that leaves the table does not take the look along; dispose frees everything', () => {
    const { r, drawn, gpu } = renderer();
    const f = new FirstDraws(r, new THREE.Camera());
    const m = opaque();
    f.add(mesh(m), 'a');
    m.dispose();
    f.tick('still');
    expect(drawn).toHaveLength(1);
    const kept = vi.spyOn(drawn[0]?.material as THREE.Material, 'dispose');
    f.add(mesh(makeMaterial(def('Hero/Diffuse/Diffuse_Transparent'), () => picture)), 'b');
    f.dispose();
    f.tick('still');
    expect(kept).toHaveBeenCalled();
    expect([drawn.length, f.left, gpu.syncs]).toEqual([1, 0, 0]);
  });
});
