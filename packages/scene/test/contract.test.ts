import { afterEach, describe, expect, it, vi } from 'vitest';
import { objectAt, outline } from '../src/hit.ts';
import { project } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import { PackError, readPack } from '../src/pack.ts';
import { loadKit } from '../src/render/kit.ts';
import { StepScenes } from '../src/scene.ts';
import { fixtureReplay } from './fixtures.ts';

const W = 1600;
const H = 900;

describe('cardAt: the card under a point (full-card preview)', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const shop = replay.steps.findIndex((s) => s.frame.kind === 'TurnStart' && s.frame.cards.some((c) => c.zone === 'HAND'));
  const state = steps.snapshot(shop >= 0 ? shop : 5);
  const objects = Object.values(state.objects);
  const center = (o: Obj): [number, number] => project([o.x, o.y + o.lift, o.z], W, H);

  it('finds each minion, hero, Bob and hand card at its center', () => {
    const picked = objects.filter((o) => ['minion', 'hero', 'bob', 'hand', 'spell'].includes(o.kind));
    expect(picked.length).toBeGreaterThan(3);
    for (const o of picked) {
      const [x, y] = center(o);
      expect(objectAt(objects, x, y, W, H)?.key, o.key).toBe(o.key);
    }
  });

  it('nothing at an empty spot of the table or outside every outline', () => {
    expect(objectAt(objects, 20, 20, W, H)).toBeNull();
    expect(objectAt(objects, 1250, 500, W, H)).toBeNull();
  });

  it('a card above another (a choice over the table) wins', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const lifted: Obj = { ...minion, key: 'choice:0', kind: 'choice', cardId: 'BG25_001', y: minion.y + 3.6 };
    const [x, y] = center(minion);
    const [l, t, r, b] = outline(lifted, W, H);
    expect(x >= l && x <= r && y >= t && y <= b).toBe(true);
    expect(objectAt([...objects, lifted], x, y, W, H)?.key).toBe('choice:0');
  });

  it('a card fading out is not picked', () => {
    const minion = objects.find((o) => o.kind === 'minion');
    if (!minion) throw new Error('no minion');
    const [x, y] = center(minion);
    expect(objectAt([{ ...minion, alpha: 0.2 }], x, y, W, H)).toBeNull();
  });
});

describe('PackError: the pack could not be read', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a manifest that is not an object', () => {
    expect(() => readPack('/replay-assets/b/', 42, 'http://localhost/')).toThrow(PackError);
    try {
      readPack('/replay-assets/b/', null, 'http://localhost/');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).toBe('PackError');
    }
  });

  it('a scene section that does not load', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('missing', { status: 404 })));
    const pack = readPack('/replay-assets/b/', { scene: { file: 'scene/scene.json', fsm: { file: 'scene/fsm.json' } } }, 'http://localhost/');
    expect(pack.scene.kind).toBe('section');
    await expect(loadKit(pack.scene, {}, pack.base)).rejects.toBeInstanceOf(PackError);
  });

  it('a scene without a minion or a tavern board', async () => {
    const empty = { boards: { tavern: { transforms: [], nodes: [] }, combat: { transforms: [], nodes: [] } }, actors: {}, spells: {}, meshes: [], materials: [], textures: [] };
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(empty), { status: 200 })));
    const pack = readPack('/replay-assets/b/', { scene: { file: 'scene/scene.json' } }, 'http://localhost/');
    await expect(loadKit(pack.scene, {}, pack.base)).rejects.toThrow(/no minion template/);
  });
});
