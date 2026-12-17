// P4t: a hand card's race plates and the Death Knight's rune banner — which of the prefab's hidden parts a card shows,
// each rune slot's material by rune type, the race words' layout and the text's share of its box beside the plate.
import { describe, expect, it } from 'vitest';
import { handMark, runeMat, textShare } from '../src/constructed/actors.ts';
import { runeList } from '../src/constructed/looks.ts';
import { HAND_MARKS, runeSlots } from '../src/constructed/recipes.ts';
import type { RuneSlot } from '../src/render/kit.ts';
import type { MatDef } from '../src/render/materials.ts';
import type { SecInstance } from '../src/render/section.ts';
import { wordsKind } from '../src/pack.ts';

const mat = (name: string): MatDef => ({ name } as unknown as MatDef);
const ROOT = 'RootObject/RuneBanner/RuneLayouts';
const slot = (count: number, index: number): RuneSlot => ({ count, index, mats: { 1: mat(`b${String(count)}`), 2: mat(`f${String(count)}`), 3: mat(`u${String(count)}`) } });
const RUNES: Record<string, RuneSlot> = {
  [`${ROOT}/OneRune/Resource_Rune/Rune`]: slot(1, 0),
  [`${ROOT}/TwoRunes/Resource_Rune (1)/Rune`]: slot(2, 0),
  [`${ROOT}/TwoRunes/Resource_Rune (2)/Rune`]: slot(2, 1),
  [`${ROOT}/ThreeRunes/Resource_Rune (3)/Rune`]: slot(3, 0),
  [`${ROOT}/ThreeRunes/Resource_Rune (4)/Rune`]: slot(3, 1),
  [`${ROOT}/ThreeRunes/Resource_Rune (5)/Rune`]: slot(3, 2),
};

describe('runeList', () => {
  it('lists one rune type a rune in blood, frost, unholy order, at most three', () => {
    expect(runeList(undefined)).toEqual([]);
    expect(runeList({ blood: 3 })).toEqual([1, 1, 1]);
    expect(runeList({ unholy: 1, blood: 1, frost: 1 })).toEqual([1, 2, 3]);
    expect(runeList({ frost: 2, unholy: 2 })).toEqual([2, 2, 3]);
    expect(runeList({ blood: 0, frost: -1 })).toEqual([]);
  });
});

describe('handMark', () => {
  const none = { races: 0, runes: [] };
  it('shows the race plate for one race and the multi-race plate for two', () => {
    expect(handMark('RootObject/RacePlate_mesh', none, RUNES)).toBe(false);
    expect(handMark('RootObject/RacePlate_mesh', { races: 1, runes: [] }, RUNES)).toBe(true);
    expect(handMark('RootObject/Multi_RacePlate_mesh', { races: 1, runes: [] }, RUNES)).toBe(false);
    expect(handMark('RootObject/RacePlate_mesh', { races: 2, runes: [] }, RUNES)).toBe(false);
    expect(handMark('RootObject/Multi_RacePlate_mesh', { races: 2, runes: [] }, RUNES)).toBe(true);
    expect(handMark('RootObject/Mesh/Frame', none, RUNES)).toBe(true);
  });
  it('shows the rune banner with the one slot set as large as the card\'s runes', () => {
    const holder = 'RootObject/RuneBanner/Card_Hand_Deathknight_Banner/RuneHolder_Mesh';
    expect(handMark(holder, none, RUNES)).toBe(false);
    expect(handMark(holder, { races: 0, runes: [1] }, RUNES)).toBe(true);
    const two = { races: 0, runes: [1, 2] };
    const shown = Object.keys(RUNES).filter((p) => handMark(p, two, RUNES));
    expect(shown).toEqual([`${ROOT}/TwoRunes/Resource_Rune (1)/Rune`, `${ROOT}/TwoRunes/Resource_Rune (2)/Rune`]);
    expect(handMark(`${ROOT}/TwoRunes/Resource_Rune (1)/Rune`, two, undefined)).toBe(false);
  });
});

describe('runeMat', () => {
  it('gives each slot its rune type\'s material', () => {
    const list = [1, 3, 3];
    expect(runeMat(`${ROOT}/ThreeRunes/Resource_Rune (3)/Rune`, list, RUNES)).toEqual(mat('b3'));
    expect(runeMat(`${ROOT}/ThreeRunes/Resource_Rune (5)/Rune`, list, RUNES)).toEqual(mat('u3'));
    expect(runeMat(`${ROOT}/OneRune/Resource_Rune/Rune`, list, RUNES)).toBeNull();
    expect(runeMat(`${ROOT}/OneRune/Resource_Rune/Rune`, [2], RUNES)).toEqual(mat('f1'));
    expect(runeMat('RootObject/Mesh/Frame', [2], RUNES)).toBeNull();
  });
});

describe('runeSlots', () => {
  it('reads the slot sets and each rune\'s materials from the behaviours', () => {
    const one = `${ROOT}/OneRune/Resource_Rune`, a = `${ROOT}/TwoRunes/Resource_Rune (1)`, b = `${ROOT}/TwoRunes/Resource_Rune (2)`;
    const table = (big: boolean) => [1, 2, 3].map((t) => ({
      m_assetRuneType: t, m_runeMaterial: { material: `m${String(t)}${big ? '' : 's'}` }, m_runeMaterialEmpty: { material: 'empty' },
    }));
    const inst = {
      transforms: [], nodes: [],
      behaviours: [
        { path: `${ROOT}/OneRune`, class: 'RuneSlotVisual', fields: { m_runes: [{ node: one }] } },
        { path: `${ROOT}/TwoRunes`, class: 'RuneSlotVisual', fields: { m_runes: [{ node: b }, { node: a }] } },
        { path: one, class: 'Rune', fields: { m_runeAssetTable: table(true) } },
        { path: a, class: 'Rune', fields: { m_runeAssetTable: table(false) } },
        { path: b, class: 'Rune', fields: { m_runeAssetTable: table(false) } },
      ],
    } as unknown as SecInstance;
    const slots = runeSlots(inst, { material: (id) => mat(id) });
    expect(slots[`${one}/Rune`]).toEqual({ count: 1, index: 0, mats: { 1: mat('m1'), 2: mat('m2'), 3: mat('m3') } });
    expect(slots[`${b}/Rune`]?.index).toBe(0);
    expect(slots[`${a}/Rune`]).toMatchObject({ count: 2, index: 1, mats: { 3: mat('m3s') } });
    const bare: SecInstance = { transforms: [], nodes: [] };
    expect(runeSlots(bare, { material: () => undefined })).toEqual({});
  });
  it('names the race plates\' text nodes', () => {
    expect(HAND_MARKS.RaceUberText.endsWith('/RaceUberText')).toBe(true);
    expect(HAND_MARKS.MultiRaceUberText).toBe('/Multi_RaceUberText');
  });
});

describe('words layout with the race plates', () => {
  const plate = (y: number) => ({ shape: [0, y, 187, 37], fill: [0, y + 59, 187, 37], box: [0.85, 0.17], colour: [1, 1, 1, 1], outline: [0.08, 0.06, 0.04, 1] });
  const base = {
    name: { shape: [0, 0, 418, 66], fill: [0, 66, 418, 66], box: [1.9, 0.3], colour: [1, 1, 1, 1], outline: [0, 0, 0, 1] },
    text: { shape: [0, 132, 429, 191], box: [1.95, 0.87], colour: [0.1, 0.1, 0.1, 1], raced: 0.83 },
    size: [429, 441],
  };
  it('reads the race plates and the text\'s share', () => {
    const k = wordsKind({ ...base, race: plate(323), multiRace: { ...plate(323), shape: [0, 323, 187, 59], fill: [0, 382, 187, 59] } });
    expect(k?.race?.box).toEqual([0.85, 0.17]);
    expect(k?.multiRace?.fill).toEqual([0, 382, 187, 59]);
    expect(k?.text.raced).toBe(0.83);
    expect(k && textShare(k, 1)).toBe(0.83);
    expect(k && textShare(k, 0)).toBe(1);
  });
  it('leaves out a plate outside the picture and reads an older layout', () => {
    const k = wordsKind({ ...base, race: plate(420) });
    expect(k).not.toBeNull();
    expect(k?.race).toBeUndefined();
    const old = wordsKind({ ...base, text: { ...base.text, raced: undefined }, size: [429, 323] });
    expect(old?.text.raced).toBeUndefined();
    expect(old && textShare(old, 2)).toBe(1);
  });
});
