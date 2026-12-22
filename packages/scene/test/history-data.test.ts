// The history column's numbers out of the pack: on a small section written here and, when a pack is at hand, on the pack.
import { describe, expect, it } from 'vitest';
import { readHistory, readHistoryLayout } from '../src/constructed/history-data.ts';
import { HISTORY_TEMPLATES, TILE_KINDS, TILE_PICTURES } from '../src/constructed/history-look.ts';
import { readPack } from '../src/pack.ts';
import { anchors, hierarchy, parts, spellPose, type SecInstance, type SecScene } from '../src/render/section.ts';
import { stdRecipes } from '../src/constructed/recipes.ts';
import { packFile } from './pack-data.ts';
import * as THREE from 'three';

const box = (path: string, t: number, size: number[], center = [0, 0, 0]): NonNullable<SecInstance['colliders']>[number] => ({ path, t, center, size });
const tile = (z: number): SecInstance => ({
  transforms: [
    { path: 'Tile', parent: -1, p: [4, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    { path: 'Tile/RootObject', parent: 0, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    // Turned over, as the client's: its length along z is the same.
    { path: 'Tile/RootObject/Mesh', parent: 1, p: [0, 0, 0], r: [0, 1, 0, 0], s: [1, 1, 1] },
    { path: 'Tile/RootObject/Mesh/Collider', parent: 2, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 0.5] },
  ],
  nodes: [{ path: 'Tile/RootObject/Mesh', t: 2, mesh: 'tile', mats: ['frame', 'portrait'], m: [], visible: true }, { path: 'Tile/RootObject/Mesh/History_Tile_Shadow', t: 2, mesh: 'quad', mats: ['shadow'], m: [], visible: true }],
  colliders: [box('Tile/RootObject/Mesh/Collider', 3, [0.5, 0.1, z])],
});
const SECTION = {
  boards: {
    standard: {
      transforms: [], nodes: [],
      behaviours: [
        { path: 'STW', class: 'Board', fields: { m_HistoryTileColor: { r: 0.5, g: 1, b: 1, a: 1 } } },
        { path: 'B/HistoryManager', class: 'HistoryManager', fields: { m_FatigueTexture: { texture: 'tired' }, m_mageSecretTexture: { texture: 'mage' }, m_hunterSecretTexture: null } },
      ],
      colliders: [box('B/HistoryManager', 0, [0.5, 0.1, 4]), box('B/HistoryManager', 0, [0.5, 0.1, 3], [0, 0, -1])],
    },
  },
  actors: { 'std.history.card': tile(1), 'std.history.attack': tile(0.5), 'std.history.trigger': tile(0.5) },
} as unknown as SecScene;
const LAYOUT = {
  bones: { HistoryManager: { world: { p: [-15, 0.5, -4], s: [1.1, 1.1, 1.1] } } },
  code: {
    history: {
      tiles: { played: 'std.history.card', attack: 'std.history.attack', trigger: 'std.history.trigger', fatigue: 'std.history.card', burned: 'std.history.card' },
      topY: -0.25, gap: 0.15, enterX: -20, moveTime: 1, moveEase: 'easeOutExpo', friendlyColor: [0.6, 0.6, 1, 1], opponentColor: [0.8, 0.2, 0.1, 1],
    },
  },
};
const CARDS = { version: 1, default: [1, 1, 0, 0, 2, 2, 0, 0.5], cards: { A: [1, 2, 3, 4, 5, 6, 7, 8], BROKEN: [1, 2] }, art: { A: 'OTHER' } };

describe('the column read from the pack', () => {
  it('has its places, lengths, colours and way from the pack\'s numbers', () => {
    const l = readHistoryLayout(SECTION, LAYOUT, { hierarchy });
    expect(l).toMatchObject({ scale: 1.1, gap: 0.15, enterX: -20, move: 1000, ease: 'outExpo', tint: [0.5, 1, 1, 1] });
    expect(l?.top[1]).toBeCloseTo(0.25, 9);
    expect(l?.top[2]).toBeCloseTo(-4 + 2 / 1.1, 9);
    expect(l?.length).toBeCloseTo(4.4, 9);
    expect(l?.width).toBeCloseTo(0.55, 9);
    expect(TILE_KINDS.map((k) => [l?.tiles[k].half, Number(l?.tiles[k].length.toFixed(6))])).toEqual([[false, 0.55], [true, 0.275], [true, 0.275], [false, 0.55], [false, 0.55]]);
    expect(l?.frame.L).toEqual([0.3, 0.6, 1, 1]);
  });

  it('has each card\'s crop, whole and half, the default for one it does not know, the card the art is of', () => {
    const b = readHistory(SECTION, LAYOUT, CARDS, { hierarchy });
    expect([b?.crop('A', false), b?.crop('A', true)]).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
    expect([b?.crop('toString', true), b?.crop('BROKEN', false), b?.crop(null, true)]).toEqual([[2, 2, 0, 0.5], [1, 1, 0, 0], [2, 2, 0, 0.5]]);
    expect([b?.art('A'), b?.art('B'), b?.art('constructor')]).toEqual(['OTHER', 'B', 'constructor']);
    expect(b?.pictures).toEqual({ fatigue: 'tired', 'secret:mage': 'mage' });
  });

  it.each([
    ['an older layout', SECTION, { code: {}, bones: LAYOUT.bones }, CARDS],
    ['a layout without the bone', SECTION, { code: LAYOUT.code }, CARDS],
    ['no tile actors', { ...SECTION, actors: {} }, LAYOUT, CARDS],
    ['no standard table', { boards: {}, actors: SECTION.actors }, LAYOUT, CARDS],
    ['another version of the crops', SECTION, LAYOUT, { ...CARDS, version: 2 }],
    ['nothing', SECTION, null, null],
  ])('is absent in a pack with %s', (_name, scene, layout, cards) => {
    expect(readHistory(scene as unknown as SecScene, layout, cards, { hierarchy })).toBeNull();
  });

  it('draws the frame and the portrait of a tile as the mesh\'s two materials', () => {
    const recipes = stdRecipes({ parts, anchors, hierarchy, spellPose, uberLabel: () => null });
    const loaded = { geometry: () => new THREE.BufferGeometry(), material: (id: string) => ({ name: id, shader: '', queue: 0, tex: {}, floats: {}, colors: {} }) };
    for (const name of HISTORY_TEMPLATES) {
      const t = recipes[name](SECTION, loaded, null);
      expect(t?.parts.map((p) => [p.portrait, p.mats.map((m) => m.name)])).toEqual([[1, ['frame', 'portrait']], [null, ['shadow']]]);
    }
  });

  it('is asked for only by a manifest that lists it', () => {
    const scene = { file: 'scene/scene.json', layout: { file: 'scene/layout.json' } };
    const read = (sc: object): unknown => readPack('https://pack.example/', { scene: sc }, 'https://pack.example/').scene;
    expect(read(scene)).toMatchObject({ layout: null, history: null });
    expect(read({ ...scene, history: { file: 'scene/history.json' } })).toMatchObject({ layout: 'https://pack.example/scene/layout.json', history: 'https://pack.example/scene/history.json' });
  });
});

const crops = packFile('history.json');
describe.skipIf(crops === null)('the column of the pack at hand', () => {
  it('stands where docs/assets.md says', () => {
    const b = readHistory(packFile('scene.json') as SecScene, packFile('layout.json'), crops, { hierarchy });
    expect(b?.layout.top.map((v) => Number(v.toFixed(4)))).toEqual([-15.05, 0.1719, -2.5809]);
    expect(b?.layout.length).toBeCloseTo(4.62, 6);
    expect(TILE_KINDS.map((k) => Number(b?.layout.tiles[k].length.toFixed(4)))).toEqual([0.5422, 0.275, 0.275, 0.5422, 0.5422]);
    expect(Object.keys(b?.pictures ?? {}).sort()).toEqual([...TILE_PICTURES].sort());
  });
});
