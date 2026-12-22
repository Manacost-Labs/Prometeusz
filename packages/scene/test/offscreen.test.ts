// The frost nova's wipe (P4l; P2j's RenderToTexture, docs/assets.md "Freeze's wipe"): the offscreen camera, its 8-bit
// target, the play surface that shows it, the programs of its meshes.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EffectMeshes, type MeshAssets, type PoolMatDef } from '../src/fx/meshes.ts';
import { NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import { Offscreen, renderToTexture, SURFACE_AFTER, surfaceColor, surfaceShare, targetSize, type RenderToTextureDef } from '../src/fx/offscreen.ts';
import { easeOf } from '../src/fx/nodes.ts';
import { makeMaterial } from '../src/render/materials.ts';
import type { Clip } from '../src/screens/clips.ts';

const ROOT = 'Bacon_FreezeMinions_AE_OpponentSide';
/** The behaviour as particles.json 37.2 has it (fields the scene reads). */
const BEHAVIOUR = {
  path: `${ROOT}/Root/RenderTexture`, class: 'RenderToTexture', enabled: true,
  fields: {
    m_ObjectToRender: { node: `${ROOT}/Root/Offscreen` },
    m_RenderToObject: { node: `${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges/PlaySurface_FullUV_Alpha_FriendlySide` },
    m_Resolution: 350, m_Width: 13.96, m_Height: 7.33, m_NearClip: -0.54, m_FarClip: 1.84,
    m_ClearColor: { r: 0, g: 0, b: 0, a: 1 }, m_CameraOffset: { x: 0, y: 0, z: 0 }, m_RenderTextureFormat: 0,
  },
};

describe('the RenderToTexture of an effect', () => {
  it('read from its behaviour: object, surface, size, clip planes, clear colour; none without one', () => {
    const d = renderToTexture([{ class: 'Spell', path: ROOT }, BEHAVIOUR], 0.683) as RenderToTextureDef;
    expect(d).toEqual({
      node: `${ROOT}/Root/RenderTexture`, object: `${ROOT}/Root/Offscreen`,
      surface: `${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges/PlaySurface_FullUV_Alpha_FriendlySide`,
      width: 13.96, height: 7.33, near: -0.54, far: 1.84, resolution: 350, offset: [0, 0, 0], clear: [0, 0, 0, 1], until: 0.683,
      color: null, hold: SURFACE_AFTER.hold, fade: SURFACE_AFTER.fade,
    });
    // A pack without the colour's curve (before P2k): the band held 0.25 s past the clips, gone 67 ms later (P4m).
    expect([SURFACE_AFTER.hold, SURFACE_AFTER.fade]).toEqual([0.25, 0.067]);
    expect([0.5, 0.9, 0.933 + 0.0335, 1.0, 2].map((t) => +surfaceShare(d, t).toFixed(3))).toEqual([1, 1, 0.5, 0, 0]);
    // No clips, no surface.
    expect(surfaceShare({ ...d, until: 0 }, 0.1)).toBe(0);
    // 350 on the longer side: 350 x 183.
    expect(targetSize(d)).toEqual([350, 183]);
    expect(targetSize({ ...d, width: 2, height: 4 })).toEqual([175, 350]);
    expect(renderToTexture([{ class: 'Spell' }], 1)).toBeNull();
    expect(renderToTexture(null, 1)).toBeNull();
    expect(renderToTexture([{ ...BEHAVIOUR, fields: { ...BEHAVIOUR.fields, m_RenderToObject: null } }], 1)).toBeNull();
  });

  it("past its clips the surface goes as its colour does: RenderPlaneAlpha's EaseColor to black (P2k), none in an older pack", () => {
    // effects.freeze.ops of 37.2: Action 3 holds the default 2 s past the clips, then 1 s to black, easeOutCubic.
    const ops = [
      { t: 0.683333, op: 'anim', node: `${ROOT}/Root/Offscreen` },
      { t: 2.683333, op: 'color', var: 'RenderPlaneAlpha', from: [0.396078, 0.560784, 0.882353, 0.501961], to: [0, 0, 0, 0.501961], time: 1, ease: 4, state: 'Action 3' },
    ];
    const color = surfaceColor(ops);
    expect(color).toEqual({ at: 2.683333, time: 1, ease: 4, to: 0 });
    const d = renderToTexture([BEHAVIOUR], 0.683, color) as RenderToTextureDef;
    expect([0.5, 1.0, 2.6].map((t) => surfaceShare(d, t))).toEqual([1, 1, 1]);
    expect(surfaceShare(d, 3.183333)).toBeCloseTo(1 - easeOf(4, 0.5), 6);
    expect(surfaceShare(d, 3.7)).toBe(0);
    // Its colour to a half: half of the light left.
    expect(surfaceColor([{ ...ops[1] as (typeof ops)[1], to: [0.198, 0.28, 0.441, 0.5] }])?.to).toBeCloseTo(0.5, 2);
    expect(surfaceColor([ops[0] as (typeof ops)[0]])).toBeNull();
    expect(surfaceShare({ ...d, until: 0 }, 3)).toBe(0);
  });
  it('its camera at the node plus offset, looking down, the texture\'s top towards +z (three\'s -z); an 8-bit target', () => {
    const d = renderToTexture([BEHAVIOUR], 0.683) as RenderToTextureDef;
    const off = new Offscreen({ ...d, offset: [0, 0.5, 0] });
    off.aim(new THREE.Matrix4().makeTranslation(-7.77, 0.27, -5.89));
    expect(off.camera.position.toArray().map((v) => +v.toFixed(4))).toEqual([-7.77, 0.77, 5.89]);
    const fwd = new THREE.Vector3();
    off.camera.getWorldDirection(fwd);
    expect(fwd.toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, -1, 0]);
    // A point at Unity +z of the camera (three -z) lands at the texture's top.
    const top = new THREE.Vector3(-7.77, 0.27, 5.89 - 2).project(off.camera);
    expect(top.y).toBeGreaterThan(0.5);
    const right = new THREE.Vector3(-7.77 + 3, 0.27, 5.89).project(off.camera);
    expect(right.x).toBeGreaterThan(0.4);
    expect([off.camera.left, off.camera.right, off.camera.top, off.camera.bottom, off.camera.near, off.camera.far]).toEqual([-6.98, 6.98, 3.665, -3.665, -0.54, 1.84]);
    expect([off.target.width, off.target.height, off.target.texture.type]).toEqual([350, 183, THREE.UnsignedByteType]);
    off.dispose();
  });

  it('draws into its target cleared to its colour, the renderer\'s target and clear colour kept', () => {
    const off = new Offscreen(renderToTexture([BEHAVIOUR], 0.683) as RenderToTextureDef);
    const calls: string[] = [];
    let target: unknown = 'screen';
    let clear = new THREE.Color(0.1, 0.2, 0.3);
    let alpha = 1;
    const renderer = {
      getRenderTarget: () => target,
      setRenderTarget: (t: unknown) => { calls.push(t === off.target ? 'target' : `back:${String(t)}`); target = t; },
      getClearColor: (c: THREE.Color) => c.copy(clear),
      getClearAlpha: () => alpha,
      setClearColor: (c: THREE.Color, a: number) => { calls.push(`clear ${c.getHexString()} ${String(a)}`); clear = c.clone(); alpha = a; },
      clear: () => { calls.push('clear'); },
      render: (s: unknown, c: unknown) => { calls.push(s === off.scene && c === off.camera ? 'render' : 'render?'); },
    } as unknown as THREE.WebGLRenderer;
    off.render(renderer);
    expect(calls).toEqual(['target', 'clear 000000 1', 'clear', 'render', `clear ${new THREE.Color(0.1, 0.2, 0.3).getHexString()} 1`, 'back:screen']);
    off.dispose();
  });
});

describe('the wipe\'s meshes: offscreen under the camera, the surface showing the target', () => {
  const T = (path: string, parent: number, p: number[] = [0, 0, 0]): unknown => ({ path, parent, p, r: [0, 0, 0, 1], s: [1, 1, 1] });
  const data: NodeEffectData = {
    prefab: ROOT, length: 3.4, runLength: 3.4, span: 5.38, systems: [], materials: [],
    ops: [{ t: 0, op: 'show', node: `${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges/PlaySurface_FullUV_Alpha_FriendlySide`, visible: true }] as never,
    transforms: [
      T(ROOT, -1), T(`${ROOT}/Root`, 0, [0.227, 0.221, -1.42]), T(`${ROOT}/Root/RenderTexture`, 1), T(`${ROOT}/Root/Offscreen`, 1),
      T(`${ROOT}/Root/Offscreen/RingRoot/Ring_mesh`, 3), T(`${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges`, 1),
      T(`${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges/PlaySurface_FullUV_Alpha_FriendlySide`, 5), T(`${ROOT}/ShockwaveRing_mesh`, 0),
    ] as never,
    nodes: [
      { path: `${ROOT}/Root/Offscreen/RingRoot/Ring_mesh`, t: 4, mesh: 'ring', mats: ['ring1'], visible: true },
      { path: `${ROOT}/Root/PlayArea_Mesh_FullUV_AlphaEdges/PlaySurface_FullUV_Alpha_FriendlySide`, t: 6, mesh: 'surface', mats: ['render'], visible: false },
      { path: `${ROOT}/ShockwaveRing_mesh`, t: 7, mesh: 'ring', mats: ['nova'], visible: true },
    ],
  };
  const pool: Record<string, PoolMatDef> = {
    ring1: { id: 'ring1', shader: 'Hero/Particle/Particle Additive + 1', tex: {}, floats: { _ColorMul: 2 }, colors: { _Color: [1, 1, 1, 1] } },
    render: { id: 'render', shader: 'Hero/Particle/Particle Additive + 1', tex: {}, floats: { _ColorMul: 2 }, colors: { _Color: [0.396, 0.563, 0.886, 0.549] } },
    nova: { id: 'nova', shader: 'Hero/AddMultiply/AddMultiply', tex: {}, floats: { _Intensity: 1.04 }, colors: {} },
  };
  const assets: MeshAssets = {
    geometry: () => new THREE.PlaneGeometry(1, 1), material: (id) => pool[id], slot: () => null, texture: () => new THREE.Texture(),
  };
  const make = (): EffectMeshes => {
    const rig = new NodeRig(data, new Map<string, Clip>());
    rig.rtt = renderToTexture([BEHAVIOUR], 0.683);
    return new EffectMeshes(rig, assets);
  };
  const place = { at: [-7.995, 0.05, -4.467] as [number, number, number], yaw: 0, scale: 1 };

  it('the offscreen mesh only under the camera\'s group, the others in the scene; the surface\'s map the target', () => {
    const m = make();
    const names = (g: THREE.Object3D): string[] => g.children.map((c) => c.name.split('/').pop() ?? '');
    expect(names(m.group)).toEqual(['PlaySurface_FullUV_Alpha_FriendlySide', 'ShockwaveRing_mesh']);
    expect(names(m.off?.group as THREE.Group)).toEqual(['Ring_mesh']);
    const surface = m.group.children[0] as THREE.Mesh;
    expect((surface.material as THREE.ShaderMaterial).uniforms.map?.value).toBe(m.off?.target.texture);
    m.dispose();
  });

  it('the surface shows while the wipe runs and 0.25 s past its clips, then fades out by 1 s; the pass drawn only then', () => {
    const m = make();
    m.frame(0.3, place, null);
    const surface = m.group.children[0] as THREE.Mesh;
    const fade = (): number => ((surface.material as THREE.ShaderMaterial).uniforms.uFade as { value: number }).value;
    expect(surface.visible).toBe(true);
    expect(m.off?.active).toBe(true);
    expect(fade()).toBe(1);
    // The camera at the RenderTexture node, from the effect's place.
    expect(m.off?.camera.position.toArray().map((v) => +v.toFixed(3))).toEqual([-7.768, 0.271, 5.887]);
    expect(m.off?.group.matrix.equals(m.group.matrix)).toBe(true);
    // Held past the clips (0.683) to 0.933 (61.583-61.833: the band over Bob's row), then fading (P4m).
    m.frame(0.9, place, null);
    expect([surface.visible, m.off?.active, fade()]).toEqual([true, true, 1]);
    m.frame(0.933 + 0.0335, place, null);
    expect(fade()).toBeCloseTo(0.5, 2);
    m.frame(1.0, place, null);
    expect(surface.visible).toBe(false);
    expect(m.off?.active).toBe(false);
    m.dispose();
  });

  it('frees its target with its meshes (review P4l m4: no GPU memory left as the seek runs through freezes)', () => {
    const m = make();
    const freed = vi.spyOn(m.off?.target as THREE.WebGLRenderTarget, 'dispose');
    m.dispose();
    expect(freed).toHaveBeenCalled();
  });

  it('the warm-up instance takes its offscreen meshes into the scene, so the compile links their programs', () => {
    const m = make();
    m.showAll();
    expect(m.group.children.map((c) => c.name.split('/').pop())).toContain('Ring_mesh');
    m.dispose();
  });
});

describe('the wipe\'s programs (P2j)', () => {
  const tex = { _MainTex: { url: 'x', scale: [2, 3] as const, offset: [0.25, 0.5] as const, clamp: [false, false] as const } };
  const mat = (shader: string, floats: Record<string, number> = {}): THREE.ShaderMaterial =>
    makeMaterial({ name: 'M', shader, queue: -1, tex, floats, colors: { _Color: [0.5, 0.5, 0.5, 0.5] } }, () => new THREE.Texture());

  it('Particle Additive + 1: tex(uv0) * vc * _Color * _ColorMul, no scale and offset; Particle Additive: x 2; both added', () => {
    const plus = mat('Hero/Particle/Particle Additive + 1', { _ColorMul: 2 });
    expect(plus.uniforms.mul?.value).toBe(2);
    expect((plus.uniforms.st0?.value as THREE.Vector4).toArray()).toEqual([1, 1, 0, 0]);
    expect(plus.fragmentShader).toMatch(/vec4 k = vCol \* tint \* mul;/);
    expect(plus.fragmentShader).toMatch(/clamp\(texture2D\(map, vUv\) \* k, 0\.0, 1\.0\)/);
    expect([plus.blendSrc, plus.blendDst]).toEqual([THREE.SrcAlphaFactor, THREE.OneFactor]);
    const plain = mat('Hero/Particle/Particle Additive');
    expect(plain.uniforms.mul?.value).toBe(2);
    expect((plain.uniforms.st0?.value as THREE.Vector4).toArray()).toEqual([2, 3, 0.25, 0.5]);
  });

  it('Custom/UnlitColor: its colour, opaque, ZTest Always and ZWrite On (the black disc over the ground)', () => {
    const disc = mat('Custom/UnlitColor');
    expect(disc.fragmentShader).toMatch(/gl_FragColor = vec4\(tint\.rgb, uFade\);/);
    expect(disc.depthFunc).toBe(THREE.AlwaysDepth);
    expect(disc.depthWrite).toBe(true);
    expect(disc.transparent).toBe(false);
  });
});

describe('the ease types of the effects', () => {
  it('takes 30 as iTween\'s easeOutElastic (a secret\'s banner, the taunt\'s shield): past its goal, then settling on it', () => {
    expect(easeOf(30, 0)).toBe(0);
    expect(easeOf(30, 1)).toBe(1);
    expect(easeOf(30, 0.15)).toBeCloseTo(1.3536, 4);
    expect(easeOf(30, 0.225)).toBeCloseTo(1, 6);
    expect(easeOf(30, 0.3)).toBeCloseTo(0.875, 6);
  });
});
