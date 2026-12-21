import { describe, expect, it } from 'vitest';
import { HandHover } from '../src/constructed/hover.ts';
import { stdHandPlace, STD } from '../src/constructed/layout.ts';
import { outline } from '../src/hit.ts';
import { blank, emptyState } from '../src/snapshot.ts';
import type { Obj, SceneState } from '../src/model.ts';

const box = { x: 0, y: 0, w: 1280, h: 720, ratio: 1 };
const { pos, rot } = stdHandPlace(0, 3);
const original: Obj = { ...blank('c10', 'hand', pos, STD.handScale), rot, side: 'L', cardId: 'TEST' };
const state: SceneState = { ...emptyState(), board: 'standard', objects: { c10: original } };
const [left, top, right] = outline(original, box.w, box.h);
const pointer = { x: (left + right) / 2, y: top + 5 };

describe('Constructed hand hover', () => {
  it('lifts the visible card, preserves the snapshot and returns to the fan on exit', () => {
    const hover = new HandHover();
    hover.pointer = pointer;
    hover.update(state, box, 0, false, true);
    hover.update(state, box, 160, false, true);
    expect(hover.pose?.scale).toBeGreaterThan(original.scale);
    expect(hover.pose?.z).toBeGreaterThan(original.z);
    expect(state.objects.c10).toEqual(original);
    hover.pointer = null;
    hover.update(state, box, 340, false, true);
    expect(hover.pose).toBeNull();
  });

  it('ignores hidden cards and settles instantly under reduced motion', () => {
    const hover = new HandHover();
    hover.pointer = pointer;
    hover.update(state, box, 0, true, true);
    expect(hover.pose?.rot).toBeCloseTo(0);
    expect(hover.moving).toBe(false);
    hover.update({ ...state, objects: { c10: { ...original, side: 'O', cardId: '' } } }, box, 16, true, true);
    expect(hover.pose).toBeNull();
  });

  it('raises the last card of a full hand above the lower edge', () => {
    const hover = new HandHover();
    const { pos, rot } = stdHandPlace(9, 10);
    const card = { ...original, x: pos[0], y: pos[1], z: pos[2], rot };
    const [l, t, r] = outline(card, box.w, box.h);
    hover.pointer = { x: (l + r) / 2, y: t + 5 };
    hover.update({ ...state, objects: { c10: card } }, box, 0, true, true);
    if (!hover.pose) throw new Error('test point missed the hand');
    expect(outline(hover.pose, box.w, box.h)[3]).toBeLessThan(box.h);
  });
});
