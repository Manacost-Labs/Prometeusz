import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBoard } from '../src/render/board-skins.ts';
import type { SecScene } from '../src/render/section.ts';

const base = 'https://local.test/pack/';
const file = base + 'skins/one/board.json';
const skin = { id: 'Test_One', name: 'Test', file };
const node = (path: string) => ({ path, t: 0, mesh: 'm', mats: ['paint'], visible: true, m: [] });
const board = {
  nodes: [node('Table/PlaySurface1')],
  transforms: [{ path: 'Table', parent: -1, p: [2, 0, 3], r: [0, 0, 0, 1], s: [1, 1, 1] }],
};
const pool = {
  meshes: [{ id: 'm', file: 'mesh.bin', vcount: 3, pos: [0, 3], sub: [[36, 3]] }],
  materials: [{
    id: 'paint', shader: 'Hero/Diffuse/Diffuse', name: 'paint', queue: 2000, floats: {}, colors: {},
    tex: { _MainTex: { tex: 't', scale: [1, 1], offset: [0, 0] } },
  }],
  textures: [{ id: 't', file: 'image.webp', wrap: [1, 0] }],
} satisfies Pick<SecScene, 'meshes' | 'materials' | 'textures'>;

function stubSkin(body: unknown): ReturnType<typeof vi.fn> {
  const mesh = new ArrayBuffer(48);
  new Uint32Array(mesh, 36).set([0, 1, 2]);
  const fetch = vi.fn((url: string) => {
    if (url === file) return Promise.resolve(Response.json(body));
    if (url === base + 'mesh.bin') return Promise.resolve(new Response(mesh));
    return Promise.reject(new Error('unexpected URL ' + url));
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const resources = () => ({
  base, current: () => true, compact: false,
  texture: vi.fn(() => Promise.resolve(new THREE.Texture())), free: vi.fn(),
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('load only the selected skin', () => {
  it('reuses live board geometry, animated corners and the frame for a viewer surface', async () => {
    const surface = { ...board, nodes: [...board.nodes, { ...node('Board/Frame'), mesh: 'no-download' }] };
    const fetch = stubSkin({ version: 1, surfaceOnly: true, boards: { combat: surface, tavern: surface }, ...pool });
    const geo = new THREE.BufferGeometry();
    const freed = vi.fn();
    geo.addEventListener('dispose', freed);
    const part = { name: 'Table/PlaySurface1', geometry: geo, matrix: new THREE.Matrix4().makeTranslation(3, 0, 0),
      order: 3, mats: [], portrait: null };
    const ctx = { ...resources(), live: { combat: [part], tavern: [part] } };
    const model = await loadBoard({ ...skin, viewer: true }, ctx);
    for (const phase of [model.combat, model.tavern]) {
      expect(phase?.corners).toBe(true);
      expect(phase?.keep('Board/Frame')).toBe(true);
      expect(phase?.keep(part.name)).toBe(false);
      expect(phase?.group.children).toHaveLength(1);
      const mesh = phase?.group.children[0];
      if (!(mesh instanceof THREE.Mesh)) throw new Error('board has no mesh');
      expect(mesh.geometry).toBe(geo);
      expect(mesh.matrix.elements[12]).toBe(3);
    }
    expect(fetch).toHaveBeenCalledOnce();
    expect(ctx.texture).toHaveBeenCalledOnce();
    model.dispose();
    expect(ctx.free).toHaveBeenCalledOnce();
    expect(freed).not.toHaveBeenCalled();
    geo.dispose();
  });

  it('rejects incomplete viewer surfaces before any downloads of meshes or images', async () => {
    const fetch = stubSkin({ version: 1, surfaceOnly: true, boards: { combat: board, tavern: board }, ...pool });
    const part = { name: 'Table/PlaySurface2', geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(),
      order: 1, mats: [], portrait: null };
    const ctx = { ...resources(), live: { combat: [part], tavern: [part] } };
    await expect(loadBoard({ ...skin, viewer: true }, ctx)).rejects.toThrow('Incomplete table surface');
    expect(fetch).toHaveBeenCalledOnce();
    expect(ctx.texture).not.toHaveBeenCalled();
    part.geometry.dispose();
  });

  it('uses the pack material slots, keeps the wrapper for a combat-only board, and frees every owned resource', async () => {
    const fetch = stubSkin({ version: 1, boards: { combat: board }, ...pool });
    const ctx = resources();
    const model = await loadBoard(skin, ctx);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(ctx.texture).toHaveBeenCalledWith(expect.objectContaining({ url: base + 'image.webp', clamp: [true, false] }));
    expect(model.tavern).toBeUndefined();
    expect(model.combat.keep('Wrapper/TableTop')).toBe(true);
    expect(model.combat.keep('Wrapper/Bacon_Leaderboard_Frame_shadow')).toBe(true);
    expect(model.combat.keep('Wrapper/PlaySurface1')).toBe(false);
    const mesh = model.combat.group.children[0];
    if (!(mesh instanceof THREE.Mesh)) throw new Error('board has no mesh');
    expect(mesh.matrix.elements.slice(12, 15)).toEqual([2, 0, 3]);
    const freed = vi.fn();
    (mesh.geometry as THREE.BufferGeometry).addEventListener('dispose', freed);
    (mesh.material as THREE.Material).addEventListener('dispose', freed);
    const root = new THREE.Group();
    root.add(model.combat.group);
    model.dispose();
    expect(root.children).toHaveLength(0);
    expect(freed).toHaveBeenCalledTimes(2);
    expect(ctx.free).toHaveBeenCalledOnce();
  });

  it('avoids downloading the standard deck and uses only the surface on small GPUs', async () => {
    const section: SecScene = { actors: {}, spells: {}, ...pool, boards: {
      combat: board, tavern: board,
      standard: { ...board, nodes: [
        node('STW/Board_STW/STW_PlaySurfaceProjected/PlaySurface1'), node('STW/Board_STW/STW_InnProjected/House'),
        { ...node('BoardStandardGame/DeckStates/Deck'), mesh: 'unused' },
      ] },
    } };
    const fetch = stubSkin({});
    const opt = { id: 'stormwind', name: 'Stormwind' };
    const low = await loadBoard(opt, { ...resources(), section, compact: true });
    expect(low.combat.group.children).toHaveLength(1);
    expect(low.combat.corners).toBe(true);
    expect(low.tavern).toBe(low.combat);
    expect(low.combat.keep('Board/Frame')).toBe(true);
    expect(low.combat.keep('Board/PlaySurface1')).toBe(false);
    low.dispose();
    const full = await loadBoard(opt, { ...resources(), section });
    expect(full.combat.group.children).toHaveLength(2);
    expect(full.combat.corners).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    full.dispose();
  });

  it('rejects a malformed optional model and never fetches a texture outside the pack', async () => {
    const fetch = stubSkin({ version: 1, boards: { combat: board }, ...pool, textures: [{ id: 't', file: '../escape.webp' }] });
    const ctx = resources();
    await expect(loadBoard(skin, ctx)).rejects.toThrow('outside the pack');
    expect(fetch).toHaveBeenCalledOnce();
    expect(ctx.texture).not.toHaveBeenCalled();
  });

  it('releases successful decodes after another texture fails or the user switches during a decode', async () => {
    const mat = pool.materials[0];
    if (!mat) throw new Error('test material');
    stubSkin({
      version: 1, boards: { combat: board }, ...pool,
      materials: [{ ...mat, tex: { ...mat.tex, _FxTex: { ...mat.tex._MainTex, tex: 'b' } } }],
      textures: [...pool.textures, { id: 'b', file: 'b.webp' }],
    });
    const ctx = resources();
    ctx.texture.mockRejectedValueOnce(new Error('absent'));
    await expect(loadBoard(skin, ctx)).rejects.toThrow('absent');
    expect(ctx.free).toHaveBeenCalledOnce();
    let current = true;
    const second = resources();
    second.texture.mockImplementation(() => { current = false; return Promise.resolve(new THREE.Texture()); });
    await expect(loadBoard(skin, { ...second, current: () => current })).rejects.toThrow('Superseded');
    expect(second.free).toHaveBeenCalledOnce();
  });
});
