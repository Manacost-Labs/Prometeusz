import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  Appearance, BOB, DEFAULT_BOARD, bartenderOptions, boardOptions, combatBoards, recordedBartender, recordedBoard,
} from '../src/appearance.ts';
import { type BoardModel } from '../src/render/board-skins.ts';
import type { Kit } from '../src/render/kit.ts';
import { Actor } from '../src/render/actors.ts';
import { boardAmbient, boardLight, economical, spotlight, TableLight } from '../src/render/lighting.ts';
import { actorFx, makeMaterial, shared } from '../src/render/materials.ts';
import { StepScenes, neededTemplates, type CardsJson } from '../src/scene.ts';
import { blank, emptyState } from '../src/snapshot.ts';
import { fixtureReplay, synthetic } from './fixtures.ts';

const base = 'https://pack.test/1/';
const card = { attack: 0, health: 0, golden: null, mechanics: [] };
const skin = 'TB_BaconShopBob_SKIN_BZ';
const cards: CardsJson = {
  [BOB]: { ...card, dbfId: 57110 }, [skin]: { ...card, dbfId: 131115, name: { en: 'Vanessa VanCleef', ru: 'Ванесса ван Клиф' } },
  TB_BaconShopBob_SKIN_MISSING: { ...card, dbfId: 6 }, Other: { ...card, dbfId: 7 }, TB_BaconShopBob_fake: card,
};
const bartenders = bartenderOptions(cards, new Set(['TB_BaconShopBob_SKIN_MISSING']), 'ru');
const catalog = boardOptions({ scene: { boardSkins: [
  { prefab: 'Example_C', tavern: 'Example_T', name: { en: 'Example' }, dbfId: 9101, file: 'skin/one.json' },
  { prefab: 'Example_Other', dbfId: 9102, file: 'skin/two.json' },
  { prefab: 'Example_Fake', dbfId: 9102, file: 'skin/duplicate.json' },
  { prefab: 'Example_Broken', dbfId: 9103, file: '../escape.json' },
  { prefab: 'Viewer_Custom', dbfId: 9104, file: 'skin/three.json', viewer: true },
  null,
] } }, base, undefined, 'en');

describe('recorded appearance is a lookup in local pack metadata', () => {
  it('can open a hero reroll recording that ends before the first minion', () => {
    const replay = synthetic(['C HERO - BG36_HERO_105,BG31_HERO_802', 'c BG36_HERO_105',
      'E 1 L PLAY 0 BG36_HERO_105 HERO HEALTH=30', 'T 1 10']);
    expect(neededTemplates(replay).has('minion')).toBe(true);
  });

  it('accepts known numeric ids and exact desktop prefab names, never a path or a viewer preset', () => {
    expect(catalog.map((x) => x.id)).toEqual([DEFAULT_BOARD, 'Example_C', 'Example_Other', 'Viewer_Custom']);
    expect(catalog[1]?.file).toBe(base + 'skin/one.json');
    expect(recordedBoard({ boardSkinId: 9102 }, catalog)).toBe('Example_Other');
    expect(recordedBoard({ boardSkin: 'Example_T', boardSkinId: 9102 }, catalog)).toBe('Example_C');
    expect(recordedBoard({ boardSkin: 'Example_C' }, catalog)).toBe('Example_C');
    expect(recordedBoard({ boardSkin: 'Viewer_Custom', boardSkinId: 9104 }, catalog)).toBe(DEFAULT_BOARD);
    for (const id of [-1, 0, '9101', 71, null, {}, 9101.2, 0x80000000]) {
      expect(recordedBoard({ boardSkin: '../escape.json', boardSkinId: id }, catalog)).toBe(DEFAULT_BOARD);
    }
    expect(boardOptions({}, base, undefined, 'ru')).toHaveLength(1);
  });

  it('resolves a bartender by card id first, then by DBF, and skips absent art and non-bartenders', () => {
    expect(bartenders.map((x) => x.id).sort()).toEqual([BOB, skin]);
    expect(bartenders.find((x) => x.id === skin)?.name).toBe('Ванесса ван Клиф');
    expect(recordedBartender({ bartenderDbfId: 131115 }, cards, bartenders)).toBe(skin);
    expect(recordedBartender({ bartenderCardId: BOB, bartenderDbfId: 131115 }, cards, bartenders)).toBe(BOB);
    expect(recordedBartender({ bartenderCardId: 'Other', bartenderDbfId: 6 }, cards, bartenders)).toBe(BOB);
    expect(recordedBartender({ bartenderCardId: 'Other', bartenderDbfId: 131115 }, cards, bartenders)).toBe(skin);
    expect(recordedBartender(undefined, {}, [])).toBe(BOB);
  });

  it('changes old snapshots, future snapshots and cached timelines without touching the HPR', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const before = JSON.stringify(replay);
    const scenes = new StepScenes(replay);
    const first = scenes.timeline(2);
    expect(first.next.objects.bob?.cardId).toBe(BOB);
    scenes.setBartender(skin);
    expect(first.next.objects.bob?.cardId).toBe(skin);
    expect(scenes.snapshot(14).objects.bob?.cardId).toBe(skin);
    expect(scenes.snapshot(8).objects.bob).toBeUndefined();
    expect(JSON.stringify(replay)).toBe(before);
  });
});

const model = (): BoardModel => ({
  combat: { group: new THREE.Group(), keep: () => false, ambient: null, corners: false },
  dispose: vi.fn(),
});

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let release: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { release = resolve; });
  return { promise, resolve: release };
}

describe('selection while playing, rewinding and disposing', () => {
  it('discards out-of-order combat loads, and applies the latest round when a manual override fails', async () => {
    const old = deferred<BoardModel>();
    const manual = deferred<BoardModel | null>();
    const stale = model();
    const current = model();
    const host = {
      loadBoard: vi.fn<() => Promise<BoardModel | null>>().mockReturnValueOnce(old.promise)
        .mockResolvedValueOnce(current).mockReturnValueOnce(manual.promise),
      loadPortrait: () => Promise.resolve(true), redraw: vi.fn(),
    };
    const combats = new Map([[1, 'Example_C'], [2, 'Example_Other']]);
    const a = new Appearance(catalog, bartenders, { board: DEFAULT_BOARD, bartender: BOB, combats }, 'en', host);
    a.follow(1, true);
    a.follow(2, true);
    await vi.waitFor(() => { expect(a.model).toBe(current); });
    old.resolve(stale);
    await vi.waitFor(() => { expect(stale.dispose).toHaveBeenCalledOnce(); });
    expect(a.model).toBe(current);
    const request = a.selectBoard('Viewer_Custom');
    a.follow(2, false);
    expect(a.model).toBe(current);
    manual.resolve(null);
    expect(await request).toBe(false);
    expect(a.boardId).toBe(DEFAULT_BOARD);
    expect(current.dispose).toHaveBeenCalledOnce();
  });

  it('matches exact combat turns, supports out-of-order records, manual overrides and resuming Auto', async () => {
    const combats = combatBoards({ boardSkins: [
      { turn: 3, id: 9101 }, { turn: 2, id: 9101 }, { turn: 1, id: 9101 }, { turn: 2, id: 9102 },
      { turn: 3, id: 777 }, { turn: 4, id: '9101' }, null, { turn: -1, id: 9101 },
    ] }, catalog);
    expect([...combats]).toEqual([[3, DEFAULT_BOARD], [2, 'Example_Other'], [1, 'Example_C']]);
    const host = { loadBoard: vi.fn(() => Promise.resolve(model())), loadPortrait: () => Promise.resolve(true), redraw: vi.fn() };
    const a = new Appearance(catalog, bartenders, { board: DEFAULT_BOARD, bartender: skin, combats }, 'ru', host);
    a.follow(2, true);
    await vi.waitFor(() => { expect(a.boardId).toBe('Example_Other'); });
    const first = a.model;
    a.follow(2, true);
    expect(host.loadBoard).toHaveBeenCalledTimes(1);
    a.follow(2, false);
    expect(a.boardId).toBe(DEFAULT_BOARD);
    expect(first?.dispose).toHaveBeenCalledTimes(1);
    a.follow(1, true);
    await vi.waitFor(() => { expect(a.boardId).toBe('Example_C'); });
    expect(await a.selectBoard('Example_Other')).toBe(true);
    a.follow(3, true);
    expect(a.boardId).toBe('Example_Other');
    await a.selectBoard('auto');
    expect(a.boardId).toBe(DEFAULT_BOARD);
    expect(await a.selectBartender('auto')).toBe(true);
    expect(a.bartenderId).toBe(skin);
    expect(await a.selectBartender('Other')).toBe(false);
    expect(await a.selectBoard('../../bad.json')).toBe(false);
    expect(host.loadBoard).toHaveBeenCalledTimes(3);
  });

  it('keeps the previous table on failure and discards late results, including after release', async () => {
    const late = deferred<BoardModel>();
    const picture = deferred<boolean>();
    const first = model();
    const stale = model();
    const host = {
      loadBoard: vi.fn<() => Promise<BoardModel>>().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('missing')).mockReturnValue(late.promise),
      loadPortrait: () => picture.promise, redraw: vi.fn(),
    };
    const a = new Appearance(catalog, bartenders, { board: DEFAULT_BOARD, bartender: BOB }, 'ru', host);
    await a.selectBoard('Example_C');
    expect(await a.selectBoard('Example_Other')).toBe(false);
    expect(a.model).toBe(first);
    const loading = a.selectBoard('Example_Other');
    await a.selectBoard('auto');
    expect(first.dispose).toHaveBeenCalledOnce();
    late.resolve(stale);
    expect(await loading).toBe(false);
    expect(stale.dispose).toHaveBeenCalledOnce();
    const loadingPicture = a.selectBartender(skin);
    a.dispose();
    picture.resolve(true);
    expect(await loadingPicture).toBe(false);
    expect(a.bartenderId).toBe(BOB);
    expect(host.redraw).toHaveBeenCalledTimes(2);
  });
});

describe('light and shadows', () => {
  it('projects the prefab once per caster and rotates the mask with the actor', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    const part = { geometry, matrix: new THREE.Matrix4(), mats: [{ shader: 'Custom/Card/UnlitTexture' }] };
    const kit = {
      templates: { minion: { parts: [part] } },
      section: { actors: { minion: { behaviours: [{ class: 'ProjectedShadow' }] } } },
    } as unknown as Kit;
    const light = new TableLight(false, null, kit);
    const state = emptyState();
    state.objects.m = { ...blank('m', 'minion', [0, 0, 0], 1), rot: 90 };
    light.update(state, null, 'full');
    const pose = light.mesh.geometry.getAttribute('pose');
    expect(pose.getZ(0)).toBe(0);
    expect(pose.getY(0)).toBeCloseTo(1);
    const masks = light.mesh.material.uniforms.masks?.value as THREE.DataTexture;
    expect(masks.image.data[4 * (36 * 64 + 36)]).toBe(255);
    expect(masks.image.data[4 * (28 * 64 + 28)]).toBe(0);
    const version = masks.version;
    light.update(state, null, 'full');
    expect(masks.version).toBe(version);
    const release = vi.spyOn(masks, 'dispose');
    light.mesh.material.dispose();
    expect(release).toHaveBeenCalledOnce();
    geometry.dispose();
    light.mesh.geometry.dispose();
  });

  it('lights the struck portrait at its rotated lamp anchor only in full lighting', () => {
    class Probe extends Actor { protected update(): void { /* no meshes */ } }
    const lighting = { full: true };
    const lamp = { path: 'Hero/Spotlight', intensity: 2, range: 13.3, spotAngle: 62,
      m: new THREE.Matrix4().makeTranslation(0, 2, -0.1).toArray() };
    const actor = new Probe('hero', { lighting, kit: { section: { actors: { hero: { lights: [lamp] } } } } } as never);
    const hero = { ...blank('h', 'hero', [1, 0, 3], 1), rot: 90, splat: 1 };
    actor.apply(hero);
    expect(actor.fx.spot?.value.x).toBeCloseTo(0.9);
    expect(actor.fx.spot?.value.y).toBeCloseTo(-3);
    expect(actor.fx.spot?.value.w).toBeGreaterThan(0);
    lighting.full = false;
    actor.apply(hero);
    expect(actor.fx.spot?.value.w).toBe(0);
  });

  it('only links the spotlight into portrait materials, leaving the ribbon and frame alone', () => {
    const fx = actorFx();
    fx.spot = { value: new THREE.Vector4(1, 2, 0.6, 0.4) };
    const def = { shader: 'Hero/Diffuse/Diffuse', name: 'surface', queue: 2000, floats: {}, tex: {}, colors: {} };
    const frame = makeMaterial(def, () => new THREE.Texture(), fx);
    const portrait = makeMaterial(def, () => new THREE.Texture(), fx, true);
    expect(frame.fragmentShader).not.toContain('uSpot');
    expect(frame.uniforms.uSpot).toBeUndefined();
    expect(portrait.fragmentShader).toContain('uSpot');
    expect(portrait.uniforms.uSpot).toBe(fx.spot);
    portrait.dispose();
    frame.dispose();
  });

  // The numbers of `boards.standard` in the pack's scene.json (37.2.2): its `Board` and `Directional light Main`.
  const stormwind = {
    nodes: [], transforms: [],
    lights: [{ path: 'STW/Directional light Main', color: [1, 1, 1, 1], intensity: 0.55, range: 10, spotAngle: 30, shadowStrength: 0.634791,
      m: [-0.661694, 0.182424, 0.727243, 0, -0.481279, 0.640406, -0.598541, 0, -0.574919, -0.746057, -0.335956, 0, -1.468589, 11.35976, 7.760948, 1] }],
    behaviours: [{ path: 'STW', class: 'Board', fields: {
      m_AmbientColor: { r: 0.801474, g: 0.848658, b: 0.961, a: 1 }, m_DirectionalLight: { node: 'STW/Directional light Main' },
      m_DirectionalLightIntensity: 0.275, m_ShadowColor: { r: 0.098, g: 0.098, b: 0.235, a: 0.45 },
    } }],
  };
  const standardKit = (): Kit => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    const template = { parts: [{ geometry, matrix: new THREE.Matrix4(), mats: [{ shader: 'Custom/Card/UnlitTexture' }] }] };
    const cast = { behaviours: [{ class: 'ProjectedShadow' }] };
    return {
      templates: { 'minion': template, 'std:hero': template, 'std:weapon': template, 'std:location': template },
      section: { actors: { 'minion': cast, 'std.hero': cast, 'std.weapon': cast, 'std.location': cast } },
    } as unknown as Kit;
  };

  it('lights the standard table by its own Board: colour, intensity and direction', () => {
    const light = new TableLight(false, boardLight(stormwind), undefined, true);
    const state = { ...emptyState(), board: 'standard' as const };
    light.update(state, boardAmbient(stormwind), 'auto');
    expect(shared.ambient.value.toArray()).toEqual([0.801474, 0.848658, 0.961]);
    expect(shared.lightCol.value.toArray()).toEqual([0.275, 0.275, 0.275]);
    // To the light, in the scene's space (Z mirrored).
    [0.574919, 0.746057, -0.335956].forEach((v, i) => { expect(shared.lightDir.value.getComponent(i)).toBeCloseTo(v, 5); });
    // The economy keeps the light and leaves the shadows out.
    light.update(state, boardAmbient(stormwind), 'auto', true);
    expect(shared.ambient.value.z).toBe(0.961);
    expect(light.mesh.visible).toBe(false);
    expect(boardLight({ nodes: [], transforms: [] })).toBeNull();
    // A Battlegrounds table drawn next on the page has its own light again.
    new TableLight(false, null).update(emptyState(), null, 'auto');
    expect(shared.ambient.value.toArray()).toEqual([0.8015, 0.6781, 0.607]);
    expect(shared.lightCol.value.x).toBe(0.3);
  });

  it('casts the shadows of minions, heroes, weapons, locations and hero powers in the colour of the standard Board', () => {
    const light = new TableLight(false, boardLight(stormwind), standardKit(), true);
    const state = { ...emptyState(), board: 'standard' as const };
    const kinds = ['minion', 'hero', 'weapon', 'location', 'heroPower', 'secret', 'hand', 'deck'] as const;
    for (const kind of kinds) state.objects[kind] = blank(kind, kind, [0, 0, 0], 1);
    light.update(state, boardAmbient(stormwind), 'auto');
    expect(light.mesh.geometry.instanceCount).toBe(5);
    const pose = light.mesh.geometry.getAttribute('pose');
    // Each of its own outline; the hero power a soft round one.
    expect([0, 1, 2, 3, 4].map((i) => pose.getZ(i))).toEqual([0, 1, 2, 3, -1]);
    // A weapon's tray stands over the play surface, and its shadow with it.
    state.objects.weapon = blank('weapon', 'weapon', [0, 0.12, 0], 1);
    light.update(state, boardAmbient(stormwind), 'auto');
    expect(pose.getW(2)).toBeCloseTo(0.102, 5);
    expect(pose.getW(0)).toBeCloseTo(-0.018, 5);
    const masks = light.mesh.material.uniforms.masks?.value as THREE.DataTexture;
    const at = 4 * (36 * 64 + 36);
    expect([...masks.image.data.slice(at, at + 4)]).toEqual([255, 255, 255, 255]);
    const tint = light.mesh.material.uniforms.tint?.value as THREE.Vector4;
    expect(tint.toArray().slice(0, 3)).toEqual([0.098, 0.098, 0.235]);
    expect(tint.w).toBeCloseTo(0.45 * 0.634791, 6);
  });

  it('uses the selected board ambient, respects the device budget and drops dissolved objects', () => {
    expect(economical({ hardwareConcurrency: 4 }, 16384)).toBe(true);
    expect(economical({ hardwareConcurrency: 12, deviceMemory: 4 }, 8192)).toBe(true);
    expect(economical({}, 4096)).toBe(true);
    expect(economical({}, 16384)).toBe(false);
    const ambient = boardAmbient({ nodes: [], transforms: [], behaviours: [
      { path: 'Board', class: 'Board', fields: { m_AmbientColor: { r: 0.3, g: 0.5, b: 0.7 } } },
    ] });
    const light = new TableLight(true, { direction: [-1, -1, 0], intensity: 0.4 });
    const state = emptyState();
    const actor = blank('m', 'minion', [1, 0, 3], 1);
    state.objects = { m: actor, hidden: { ...actor, alpha: 0 }, dead: { ...actor, dissolve: 1 }, ui: { ...actor, kind: 'screen' } };
    light.update(state, ambient, 'auto');
    expect(light.mesh.visible).toBe(false);
    expect(shared.ambient.value.toArray()).toEqual([0.3, 0.5, 0.7]);
    expect(shared.lightCol.value.x).toBe(0.4);
    light.update(state, ambient, 'full');
    const geometry = light.mesh.geometry;
    expect(geometry.instanceCount).toBe(1);
    const x = geometry.getAttribute('bounds').getX(0);
    const opacity = geometry.getAttribute('level').getX(0);
    actor.lift = 1;
    light.update(state, ambient, 'full');
    expect(geometry.getAttribute('bounds').getX(0)).toBeCloseTo(x - 1);
    expect(geometry.getAttribute('level').getX(0)).toBeLessThan(opacity);
    light.update(state, ambient, 'low');
    expect(geometry.instanceCount).toBe(0);
    light.update(state, ambient, 'off');
    expect(shared.lightCol.value.x).toBe(0.3);
    expect(shared.ambient.value.x).toBeCloseTo(0.8015);
    state.board = 'standard';
    light.update(state, ambient, 'full');
    expect(light.mesh.visible).toBe(false);
  });

  it('reads the actual light cone and rejects a spotlight that cannot reach the portrait', () => {
    const lamp = { path: 'Hero/Spotlight', color: [1, 1, 1], intensity: 2, range: 13.3, spotAngle: 62,
      m: new THREE.Matrix4().makeTranslation(0, 2, -0.1).toArray() };
    const actor = { nodes: [], transforms: [], lights: [lamp] };
    const spot = spotlight(actor);
    expect(spot?.z).toBeCloseTo(2 * Math.tan(31 * Math.PI / 180));
    expect(spot?.w).toBeGreaterThan(1.9);
    lamp.range = 1.99;
    expect(spotlight(actor)).toBeNull();
    expect(spotlight()).toBeNull();
  });
});
