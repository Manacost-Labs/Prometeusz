import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFx, SceneFx, type FxPools } from '../src/fx/index.ts';
import type { MeshAssets } from '../src/fx/meshes.ts';
import { NodeRig, type NodeEffectData } from '../src/fx/nodes.ts';
import type { ParticlesDoc } from '../src/fx/types.ts';
import { StepScenes } from '../src/scene.ts';
import { VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// P4h (review M2, m6): the meshes of an effect in the scene's effects: drawn only with the clip that moves them, never
// the crater, only while a step plays, freed when no frame draws them.

const T = (path: string, parent: number): { path: string; parent: number; p: number[]; r: number[]; s: number[] } =>
  ({ path, parent, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
const ROOT = 'Card_Play_Hero_EndGame_Lose_Impact';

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
  it('with the clip index: the debris, moved by their clip; never the crater (the recording shows none)', async () => {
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
    fx.draw({ step: i, t: crater() + 700, from: i }, 'combat', false);
    expect(pieces(fx).some(shown)).toBe(true);
    fx.draw(null, 'combat', false);
    expect(pieces(fx).some(shown)).toBe(false);
    fx.dispose();
  });

  it('freed once no frame drew them for a while; the warm-up\'s set out of the graph after the compile, its materials kept', () => {
    const fx = make();
    fx.draw({ step: i, t: crater() + 700, from: i }, 'combat', false);
    const material = pieces(fx)[0]?.material as THREE.Material;
    const disposed = vi.spyOn(material, 'dispose');
    for (let k = 0; k < 240; k++) fx.draw(null, 'combat', false);
    expect(disposed).toHaveBeenCalled();
    expect(pieces(fx)).toHaveLength(0);
    fx.warm();
    const warm = pieces(fx);
    expect(warm.length).toBeGreaterThan(0);
    const kept = vi.spyOn(warm[0]?.material as THREE.Material, 'dispose');
    fx.showAll(false);
    expect(pieces(fx)).toHaveLength(0);
    // Their programs stay linked: a material only an effect uses keeps its program (P4i: no link while a step plays).
    expect(kept).not.toHaveBeenCalled();
    fx.dispose();
    expect(kept).toHaveBeenCalled();
  });
});
