import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFx, SceneFx, type FxPools } from '../src/fx/index.ts';
import { EffectMeshes, POINT_SHARE, type MeshAssets } from '../src/fx/meshes.ts';
import { CRACK_DECODE, makeMaterial } from '../src/render/materials.ts';
import { NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import type { ParticlesDoc } from '../src/fx/types.ts';
import { StepScenes } from '../src/scene.ts';
import { VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// P4h (review M2, m6): the meshes of an effect in the scene's effects: drawn only with the clip that moves them, never
// a frozen portrait, only while a step plays, freed when no frame draws them.

const T = (path: string, parent: number): { path: string; parent: number; p: number[]; r: number[]; s: number[] } =>
  ({ path, parent, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
const ROOT = 'Card_Play_Hero_EndGame_Lose_Impact';

it('keeps the Reborn silhouette still and its glow below the shatter intensity', () => {
  const rim = makeMaterial({
    name: 'FX_Reborn_EdgeGlow', shader: 'Hero/AddMultiply/AddMultiplyFXRotation', queue: -1,
    floats: { _RotSpeed: -1.75, _FxIntensity: 4.5 }, colors: {}, tex: {},
  }, () => new THREE.Texture());
  expect(rim.uniforms.spin?.value).toBe(0);
  expect(rim.uniforms.inten?.value).toBe(1);
  rim.dispose();
});

/** `hero.death` as particles.json holds it: the crater shown at State 3, the debris played by `HeroExplode`. */
const HERO_DEATH = {
  prefab: ROOT, length: 2, runLength: 2, span: 2, systems: [], materials: [],
  transforms: [T(ROOT, -1), T(`${ROOT}/EndGame_CraterPlayer`, 0), T(`${ROOT}/HeroBombDebris`, 0), T(`${ROOT}/HeroBombDebris/piece`, 2)],
  nodes: [
    { path: `${ROOT}/EndGame_CraterPlayer`, t: 1, mesh: 'crater', mats: [], visible: false },
    { path: `${ROOT}/HeroBombDebris/piece`, t: 3, mesh: 'piece', mats: ['m'], visible: false },
  ],
  ops: [
    { t: 0.5, op: 'show', node: `${ROOT}/EndGame_CraterPlayer`, visible: true },
    { t: 0.5, op: 'show', node: `${ROOT}/HeroBombDebris`, visible: true, children: true },
    { t: 0.5, op: 'anim', node: `${ROOT}/HeroBombDebris`, name: 'HeroExplode', clip: 'HeroExplode.1' },
    { t: 0.5, op: 'show', var: 'Actor', visible: false, actor: true },
  ],
} as unknown as NodeEffectData;
const EXPLODE = { name: 'HeroExplode', length: 1, curves: [{ path: 'piece', prop: 'position', keys: [{ t: 0, v: [0, 0, 0] }, { t: 1, v: [0, 10, 0] }] }] };
const POOLS: FxPools = { textures: [], meshes: [], materials: [] };
const BASE = 'http://localhost/p/';

afterEach(() => { vi.unstubAllGlobals(); });

function fetching(): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const body = url.endsWith('index.json') ? { version: 1, instances: { 'effects.hero.death': { file: 'scene/clips/effects.hero.death.json' } } }
      : { version: 1, clips: { 'HeroExplode.1': EXPLODE } };
    return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
  });
  return asked;
}

const doc = (): Promise<ParticlesDoc> => Promise.resolve({ version: 1, effects: { 'hero.death': HERO_DEATH } } as unknown as ParticlesDoc);
const texture = (): THREE.Texture => new THREE.Texture();

describe('loading the meshes of the effects (review P4h M2)', () => {
  it('keeps the BG crater even if the portrait animation is unavailable', async () => {
    const fx = await loadFx(doc(), POOLS, BASE, new Set(['hero.death']), texture, null, true);
    expect(fx?.rigs.get('hero.death')?.nodes.map(n => n.mesh)).toEqual(['crater']);
    fetching();
    const full = await loadFx(doc(), POOLS, BASE, new Set(['hero.death']), texture, `${BASE}scene/clips/index.json`, true);
    expect(full?.rigs.get('hero.death')?.nodes.map(n => n.mesh)).toEqual(['crater', 'piece']);
  });

  it('with the clip index: the debris, moved by their clip, no BG crater on the standard table', async () => {
    const asked = fetching();
    const fx = await loadFx(doc(), POOLS, BASE, new Set(['hero.death']), texture, `${BASE}scene/clips/index.json`);
    expect(asked).toEqual([`${BASE}scene/clips/index.json`, `${BASE}scene/clips/effects.hero.death.json`]);
    expect(fx?.rigs.get('hero.death')?.nodes.map((n) => n.path)).toEqual([`${ROOT}/HeroBombDebris/piece`]);
  });

  it('without it, or when the clip does not load: no debris at all (they would stand as the whole hero)', async () => {
    const asked = fetching();
    const none = await loadFx(doc(), POOLS, BASE, new Set(['hero.death']), texture);
    expect(asked).toEqual([]);
    expect(none?.rigs.has('hero.death')).toBe(false);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const failed = await loadFx(doc(), POOLS, BASE, new Set(['hero.death']), texture, `${BASE}scene/clips/index.json`);
    expect(failed?.rigs.has('hero.death')).toBe(false);
  });
});

describe('the coin of a purchase (QA on hs-assets-next: recording 34.85 -> 35.2)', () => {
  it('coins.buy gets its coin mesh as coins.sell does (no clip needed: its ops move it)', async () => {
    const coin = (root: string): unknown => ({
      prefab: root, length: 0.95, runLength: 0.95, span: 1.35, systems: [], materials: [],
      transforms: [T(root, -1), T(`${root}/GameObjectContainer`, 0), T(`${root}/GameObjectContainer/Coin_mesh`, 1)],
      nodes: [{ path: `${root}/GameObjectContainer/Coin_mesh`, t: 2, mesh: 'coin', mats: ['m'], visible: false }],
      ops: [
        { t: 0, op: 'show', node: `${root}/GameObjectContainer/Coin_mesh`, visible: true },
        { t: 0, op: 'move', node: `${root}/GameObjectContainer/Coin_mesh`, to: [-7.8, 0.5, -0.9], space: 0, time: 0.35, ease: 21 },
      ],
    });
    const fx = await loadFx(Promise.resolve({ version: 1, effects: { 'coins.buy': coin('Bacon_Purchase_AE_CoinThrow') } } as unknown as ParticlesDoc), POOLS, BASE, new Set(['coins.buy']), texture);
    expect(fx?.rigs.get('coins.buy')?.nodes.map((n) => n.mesh)).toEqual(['coin']);
    // Its texture is named at load, with the particles' (P4g's `fx` group a played step waits for), not when drawn.
    const asked: string[] = [];
    const pools = {
      textures: [{ id: 't', file: 'scene/textures/coin.png' }], meshes: [],
      materials: [{ id: 'm', shader: 'Hero/Diffuse/Diffuse', tex: { _MainTex: { tex: 't' } }, floats: {}, colors: {} }],
    } as unknown as FxPools;
    await loadFx(Promise.resolve({ version: 1, effects: { 'coins.buy': coin('Bacon_Purchase_AE_CoinThrow') } } as unknown as ParticlesDoc), pools, BASE, new Set(['coins.buy']), (url) => {
      asked.push(url);
      return new THREE.Texture();
    });
    expect(asked).toEqual([`${BASE}scene/textures/coin.png`]);
  });
});

describe("a freeze's frost nova ring (P4i item 5; review P4i m1)", () => {
  it('its ring mesh is drawn; the wipe the client renders into a texture first is not', async () => {
    const R = 'FX_FrostNova';
    const freeze = {
      prefab: R, length: 0.5, runLength: 0.5, span: 0.5, systems: [], materials: [],
      transforms: [T(R, -1), T(`${R}/Root`, 0), T(`${R}/Root/ShockwaveRing_mesh`, 1), T(`${R}/Root/Offscreen`, 1),
        T(`${R}/Root/Offscreen/Wipe_mesh`, 3), T(`${R}/PlaySurface_FullUV_Alpha_01`, 0)],
      nodes: [
        { path: `${R}/Root/ShockwaveRing_mesh`, t: 2, mesh: 'ring', mats: ['m'], visible: true },
        { path: `${R}/Root/Offscreen/Wipe_mesh`, t: 4, mesh: 'wipe', mats: ['m'], visible: true },
        { path: `${R}/PlaySurface_FullUV_Alpha_01`, t: 5, mesh: 'surface', mats: ['m'], visible: true },
      ],
      ops: [],
    };
    const fx = await loadFx(Promise.resolve({ version: 1, effects: { freeze } } as unknown as ParticlesDoc), POOLS, BASE, new Set(['freeze']), texture);
    expect(fx?.rigs.get('freeze')?.nodes.map((n) => n.mesh)).toEqual(['ring']);
  });
});

describe('the meshes of the effects in the frames (review P4h m6)', () => {
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 DAMAGE=20',
    'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f WIN 0 12', 'V 6 DAMAGE 32', 'Y 6', 'X 7', 'T 2 60',
  ]);
  const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
  const steps = new StepScenes(replay, undefined, false);
  const assets: MeshAssets = {
    geometry: () => new THREE.BufferGeometry(), material: () => undefined, slot: () => null, texture: () => new THREE.Texture(),
  };
  const make = (): SceneFx => {
    const rig = new NodeRig({ ...HERO_DEATH, nodes: [HERO_DEATH.nodes?.[1] as never] }, new Map([['HeroExplode.1', EXPLODE as never]]));
    const fx = new SceneFx(new Map(), { texture: () => null, geometry: () => null }, { rigs: new Map([['hero.death', rig]]), assets });
    fx.bind(steps);
    return fx;
  };
  const pieces = (fx: SceneFx): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    fx.group.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.name.endsWith('/piece')) out.push(ob as THREE.Mesh); });
    return out;
  };
  const shown = (ob: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = ob; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  const crater = (): number => (steps.timeline(i).impact ?? 0) + VIDEO.heroCrater;

  it('drawn while the step plays, past its crater; hidden in a still step (pause, seeking, reduced motion)', () => {
    const fx = make();
    fx.draw({ step: i, t: crater() + 700, from: i }, { board: 'combat', objects: {} }, false);
    expect(pieces(fx).some(shown)).toBe(true);
    fx.draw(null, { board: 'combat', objects: {} }, false);
    expect(pieces(fx).some(shown)).toBe(false);
    fx.dispose();
  });

  it('freed once no frame drew them for a while; the set for the first draws never in the graph, its materials kept', () => {
    const fx = make();
    fx.draw({ step: i, t: crater() + 700, from: i }, { board: 'combat', objects: {} }, false);
    const material = pieces(fx)[0]?.material as THREE.Material;
    const disposed = vi.spyOn(material, 'dispose');
    for (let k = 0; k < 240; k++) fx.draw(null, { board: 'combat', objects: {} }, false);
    expect(disposed).toHaveBeenCalled();
    expect(pieces(fx)).toHaveLength(0);
    const warm: THREE.Mesh[] = [];
    for (const { root, tag } of fx.looks()) {
      if (root instanceof THREE.Group) root.traverse((ob) => { if (ob instanceof THREE.Mesh) warm.push(ob as THREE.Mesh); });
      expect(tag).toMatch(/^fx:/);
    }
    expect(warm.length).toBeGreaterThan(0);
    const kept = vi.spyOn(warm[0]?.material as THREE.Material, 'dispose');
    expect(pieces(fx)).toHaveLength(0);
    // Their programs stay linked: a material only an effect uses keeps its program (P4i: no link while a step plays).
    expect(kept).not.toHaveBeenCalled();
    fx.dispose();
    expect(kept).toHaveBeenCalled();
  });
});

describe("a knocked-out hero's cracks, debris and light as the recording shows them (P4m; QA P4l Q1)", () => {
  const LIGHT = `${ROOT}/Point light`;
  const data = {
    ...HERO_DEATH,
    transforms: [...(HERO_DEATH.transforms as unknown[]), T(`${ROOT}/FX_CrackQuad`, 0), T(LIGHT, 0)],
    nodes: [...(HERO_DEATH.nodes ?? []), { path: `${ROOT}/FX_CrackQuad`, t: 4, mesh: 'quad', mats: [], visible: false }],
    ops: [
      { t: 0, op: 'show', node: `${ROOT}/FX_CrackQuad`, visible: true },
      ...(HERO_DEATH.ops as unknown[]),
      { t: 0.5, op: 'show', node: `${ROOT}/FX_CrackQuad`, visible: false },
      { t: 0.5, op: 'anim', node: LIGHT, name: 'LightBurst', clip: 'LightBurst.1' },
    ],
    lights: [{ path: LIGHT, type: 2, color: [0.622716, 0.544268, 0.984314, 1], intensity: 0, enabled: true }],
  } as unknown as NodeEffectData;
  const BURST = { name: 'LightBurst', length: 0.833333, curves: [{ path: '', prop: 'float', attr: 'm_Intensity', keys: [{ t: 0, v: [0] }, { t: 0.166667, v: [1.62] }, { t: 0.833333, v: [0] }] }] };
  const load = async (): Promise<NodeRig> => {
    vi.stubGlobal('fetch', (url: string) => {
      const body = url.endsWith('index.json') ? { version: 1, instances: { 'effects.hero.death': { file: 'scene/clips/effects.hero.death.json' } } }
        : { version: 1, clips: { 'HeroExplode.1': EXPLODE, 'LightBurst.1': BURST } };
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
    });
    const fx = await loadFx(Promise.resolve({ version: 1, effects: { 'hero.death': data } } as unknown as ParticlesDoc), POOLS, BASE, new Set(['hero.death']), texture, `${BASE}scene/clips/index.json`);
    return fx?.rigs.get('hero.death') as NodeRig;
  };
  const drawnAt = (rig: NodeRig, t: number): string[] => {
    const world = new Float64Array(rig.transforms.length * 16);
    const drawn = new Uint8Array(rig.nodes.length);
    rig.pose(t, world, drawn);
    return rig.nodes.filter((_, k) => drawn[k] === 1).map((n) => n.path.split('/').pop() ?? '');
  };

  it('the cracks still lie over the portrait in pieces for two frames past State 3 (880.233-880.25), gone after', async () => {
    const rig = await load();
    expect(drawnAt(rig, 0.49)).toEqual(['FX_CrackQuad']);
    expect(drawnAt(rig, 0.52)).toEqual(['piece', 'FX_CrackQuad']);
    expect(drawnAt(rig, 0.54)).toEqual(['piece']);
  });

  it('the debris have broken apart in their first frame: HeroExplode 33 ms ahead of their show', async () => {
    const rig = await load();
    const world = new Float64Array(rig.transforms.length * 16);
    rig.pose(0.5, world, new Uint8Array(rig.nodes.length));
    const piece = rig.transforms.findIndex((t) => t.path.endsWith('/piece'));
    // The clip moves the piece 10 up in 1 s (flat keys): at State 3's start it is 0.033 s in.
    const s = 0.033;
    expect(world[piece * 16 + 13]).toBeCloseTo(10 * (3 * s * s - 2 * s * s * s), 6);
  });

  it("its point light's colour times LightBurst's intensity: none before State 3, 1.62 at +0.167", async () => {
    const rig = await load();
    const light = (t: number): number[] => {
      rig.pose(t, new Float64Array(rig.transforms.length * 16), new Uint8Array(rig.nodes.length));
      return [...rig.light].map((v) => +v.toFixed(3));
    };
    expect(light(0.4)).toEqual([0, 0, 0]);
    expect(light(0.5 + 0.166667)).toEqual([+(0.622716 * 1.62).toFixed(3), +(0.544268 * 1.62).toFixed(3), +(0.984314 * 1.62).toFixed(3)]);
    expect(light(2)).toEqual([0, 0, 0]);
  });
});

describe("the frost nova's wipe as loaded (review P4l m4)", () => {
  it('its RenderToTexture: the surface until the end of its object\'s clips (0.683 s), then held and faded (P4m)', async () => {
    const R = 'Bacon_FreezeMinions_AE_OpponentSide';
    const freeze = {
      prefab: R, length: 3.4, runLength: 3.4, span: 5.38, systems: [], materials: [],
      transforms: [T(R, -1), T(`${R}/Root`, 0), T(`${R}/Root/RenderTexture`, 1), T(`${R}/Root/Offscreen`, 1), T(`${R}/Root/Offscreen/RingRoot`, 3),
        T(`${R}/Root/Offscreen/RingRoot/Ring_mesh`, 4), T(`${R}/Root/PlaySurface_FullUV_Alpha_FriendlySide`, 1)],
      nodes: [
        { path: `${R}/Root/Offscreen/RingRoot/Ring_mesh`, t: 5, mesh: 'ring', mats: [], visible: true },
        { path: `${R}/Root/PlaySurface_FullUV_Alpha_FriendlySide`, t: 6, mesh: 'surface', mats: [], visible: true },
      ],
      ops: [{ t: 0, op: 'anim', node: `${R}/Root/Offscreen/RingRoot`, name: 'Wipe', clip: 'Wipe.1' },
        { t: 2.683333, op: 'color', var: 'RenderPlaneAlpha', from: [0.4, 0.56, 0.88, 0.5], to: [0, 0, 0, 0.5], time: 1, ease: 4 }],
      behaviours: [{
        path: `${R}/Root/RenderTexture`, class: 'RenderToTexture', enabled: true,
        fields: { m_ObjectToRender: { node: `${R}/Root/Offscreen` }, m_RenderToObject: { node: `${R}/Root/PlaySurface_FullUV_Alpha_FriendlySide` }, m_Resolution: 350, m_Width: 13.96, m_Height: 7.33 },
      }],
    };
    const wipe = { name: 'Wipe', length: 0.683333, curves: [{ path: 'Ring_mesh', prop: 'scale', keys: [{ t: 0, v: [0, 0, 0] }, { t: 0.683333, v: [1, 1, 1] }] }] };
    vi.stubGlobal('fetch', (url: string) => {
      const body = url.endsWith('index.json') ? { version: 1, instances: { 'effects.freeze': { file: 'scene/clips/effects.freeze.json' } } }
        : { version: 1, clips: { 'Wipe.1': wipe } };
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
    });
    const fx = await loadFx(Promise.resolve({ version: 1, effects: { freeze } } as unknown as ParticlesDoc), POOLS, BASE, new Set(['freeze']), texture, `${BASE}scene/clips/index.json`);
    const rtt = fx?.rigs.get('freeze')?.rtt;
    expect(rtt?.until).toBeCloseTo(0.683, 3);
    // The surface's colour by the effect's EaseColor (P2k), not P4m's hold and fade.
    expect(rtt?.color).toEqual({ at: 2.683333, time: 1, ease: 4, to: 0 });
    expect(fx?.rigs.get('freeze')?.nodes.map((n) => n.mesh)).toEqual(['ring', 'surface']);
  });
});

describe("the programs of a knock-out's cracks and debris (P4m)", () => {
  const mat = (shader: string): THREE.ShaderMaterial =>
    makeMaterial({ name: 'M', shader, queue: -1, tex: {}, floats: { _power: 8.59, _Intensity: 2 }, colors: { _Color: [0.0295, 0.0828, 0.6275, 1] } }, () => new THREE.Texture());

  it("the cracks' texture read as linear (t^2.2: the haze a thin lilac, as 880.183-880.217), the threshold after it", () => {
    const m = mat('Hero/Additive/AdditivePower');
    expect(CRACK_DECODE).toBe(2.2);
    expect(m.fragmentShader).toMatch(/t\.rgb = pow\(t\.rgb, vec3\(2\.2\)\);\s*vec4 o = clamp\(\(t \* pw \* inten - strength\) \* c, 0\.0, 1\.0\);/);
  });

  it("a lit diffuse mesh adds the effect's point light (0 unless an effect sets it); EffectMeshes sets it from its rig", () => {
    const m = mat('Hero/Diffuse/Diffuse');
    expect(m.fragmentShader).toMatch(/t\.rgb \* \(lit\(vN\) \+ pointL\)/);
    expect((m.uniforms.pointL?.value as THREE.Vector3).toArray()).toEqual([0, 0, 0]);
    expect(POINT_SHARE).toBe(0.64);
    const rig = new NodeRig({ ...HERO_DEATH, nodes: [HERO_DEATH.nodes?.[1] as never], lights: [{ path: `${ROOT}/HeroBombDebris`, color: [1, 0.5, 0.25, 1], intensity: 1 }] } as unknown as NodeEffectData, new Map([['HeroExplode.1', EXPLODE as never]]));
    const assets: MeshAssets = {
      geometry: () => new THREE.BufferGeometry(), slot: () => null, texture: () => new THREE.Texture(),
      material: () => ({ id: 'm', shader: 'Hero/Diffuse/Diffuse', tex: {}, floats: {}, colors: {} }),
    };
    const meshes = new EffectMeshes(rig, assets);
    meshes.frame(0.6, { at: [0, 0, 0], yaw: 0, scale: 1 }, null);
    const piece = meshes.group.children[0] as THREE.Mesh;
    expect((((piece.material as THREE.ShaderMaterial).uniforms.pointL?.value) as THREE.Vector3).toArray().map((v) => +v.toFixed(3))).toEqual([0.64, 0.32, 0.16]);
    meshes.dispose();
  });
});
