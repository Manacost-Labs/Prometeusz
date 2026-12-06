import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { project } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import { sectionKit, type SecInstance, type SecScene } from '../src/render/section.ts';
import { StepScenes } from '../src/scene.ts';
import { cornerPose } from '../src/screens/actors.ts';
import { eulerQuat, sample, type Clip, type ClipKey } from '../src/screens/clips.ts';
import { screenKit, type ScreenKit } from '../src/screens/kit.ts';
import { CONFIRM_AT, DISCOVER, HERO_ROW, PLACE_ROOT, unproject, VIDEO_H, VIDEO_W } from '../src/screens/layout.ts';
import { KEYS, PLACE_PIECES, placementOf, roleOf } from '../src/screens/objects.ts';
import { textPicture, TEXT } from '../src/screens/text.ts';
import { SCREEN_MS } from '../src/screens/timings.ts';
import { VIDEO } from '../src/timings.ts';
import { fixtureReplay, synthetic } from './fixtures.ts';

/** An object's pixel in the recording's 1920x1080 frame. */
const px = (o: Pick<Obj, 'x' | 'y' | 'z' | 'lift'>): [number, number] => project([o.x, o.y + o.lift, o.z], VIDEO_W, VIDEO_H);

describe('screen places by the recording', () => {
  it('a world point found for a pixel of the recording projects back onto that pixel', () => {
    for (const [x, y, h] of [[460, 460, 3.1], [963, 852, 3.1], [710, 160, 2.38], [1345, 512, 3.65]] as const) {
      const [bx, by] = project(unproject(x, y, h), VIDEO_W, VIDEO_H);
      expect(Math.abs(bx - x)).toBeLessThan(0.01);
      expect(Math.abs(by - y)).toBeLessThan(0.01);
    }
  });
});

describe('the hero choice (recording 0:01-0:09)', () => {
  const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
  const s = steps.snapshot(0);

  it('the offered heroes stand in a row centred under the banner, Confirm under the middle', () => {
    const heroes = [0, 1].map((i) => s.objects[KEYS.hero(i)] as Obj);
    heroes.forEach((o, i) => {
      const [x, y] = px(o);
      expect(x).toBeCloseTo(HERO_ROW.centerX + (i - 0.5) * HERO_ROW.step, 1);
      expect(y).toBeCloseTo(HERO_ROW.y, 1);
      expect(o.kind).toBe('screen');
      expect(o.id).toBe(0);
    });
    const [cx, cy] = px(s.objects[KEYS.confirm] as Obj);
    expect([Math.round(cx), Math.round(cy)]).toEqual([CONFIRM_AT.x, CONFIRM_AT.y]);
    expect(s.objects[KEYS.banner]).toBeDefined();
    expect(s.objects[KEYS.dim]).toBeDefined();
  });

  it('only what the file holds: the picked hero has its armor, the others the shield without a number', () => {
    const [a, b] = [s.objects[KEYS.hero(0)] as Obj, s.objects[KEYS.hero(1)] as Obj];
    expect([a.cardId, b.cardId]).toEqual(['BG22_HERO_305', 'TB_BaconShop_HERO_01']);
    expect([a.used, b.used]).toEqual([false, true]);
    expect([a.armor, b.armor]).toEqual([-1, 10]);
    expect(s.objects[KEYS.confirm]?.used).toBe(true);
  });

  it('without a pick in the file Confirm stays grey and no hero glows', () => {
    const replay = synthetic(['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'T 1 10']);
    const first = new StepScenes(replay).snapshot(0);
    expect(first.objects[KEYS.confirm]?.used).toBe(false);
    expect(Object.values(first.objects).filter((o) => roleOf(o.key) === 'hero').every((o) => !o.used && o.armor === -1)).toBe(true);
  });

  it('comes in from the dark, then the pick lights the hero and turns Confirm blue', () => {
    const tl = steps.timeline(0);
    const before = sceneAt(tl, SCREEN_MS.heroPick - 1);
    expect(before.objects[KEYS.hero(1)]?.used).toBe(false);
    expect(before.objects[KEYS.confirm]?.used).toBe(false);
    expect(sceneAt(tl, SCREEN_MS.heroIn / 2).objects[KEYS.banner]?.alpha).toBeLessThan(1);
    const after = sceneAt(tl, SCREEN_MS.heroPick);
    expect(after.objects[KEYS.hero(1)]?.used).toBe(true);
    expect(after.objects[KEYS.confirm]?.used).toBe(true);
  });

  it('confirmed: the others go within 0.15 s, the picked hero comes down onto our hero and the screen is gone', () => {
    const tl = steps.timeline(1);
    const early = sceneAt(tl, SCREEN_MS.heroOut);
    expect(early.objects[KEYS.hero(0)]).toBeUndefined();
    expect(early.objects[KEYS.banner]).toBeUndefined();
    const flying = sceneAt(tl, SCREEN_MS.heroHold + SCREEN_MS.heroFly / 2).objects[KEYS.hero(1)] as Obj;
    const hero = Object.values(steps.snapshot(1).objects).find((o) => o.kind === 'hero' && o.side === 'L') as Obj;
    const [fx, fy] = px(flying);
    const [hx, hy] = px(hero);
    const [sx, sy] = px(steps.snapshot(0).objects[KEYS.hero(1)] as Obj);
    expect(Math.hypot(fx - hx, fy - hy)).toBeLessThan(Math.hypot(sx - hx, sy - hy));
    expect(Object.keys(sceneAt(tl, tl.duration).objects).some((k) => k.startsWith('screen:'))).toBe(false);
  });
});

describe('a Discover (recording 2:49.8-2:55.5)', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const i = replay.steps.findIndex((st) => st.frame.choice?.kind === 'DISCOVER');

  it('three cards in a row at the recording\'s places, each the size of its card there; the pick lit', () => {
    const cards = [0, 1, 2].map((k) => steps.snapshot(i).objects[KEYS.choice(i, k)] as Obj);
    cards.forEach((o, k) => {
      const [x, y] = px(o);
      expect(x).toBeCloseTo(DISCOVER.centerX + (k - 1) * DISCOVER.step, 1);
      expect(y).toBeCloseTo(DISCOVER.y, 1);
      expect(o.kind).toBe('choice');
    });
    expect(cards.map((o) => o.used)).toEqual([true, false, false]);
    // No darkening of the table under a Discover (the recording shows none).
    expect(Object.values(steps.snapshot(i).objects).some((o) => roleOf(o.key) === 'dim')).toBe(false);
  });

  it('show within 2 frames and grow to their size; all glow until the pick', () => {
    const tl = steps.timeline(i);
    const k = KEYS.choice(i, 1);
    expect(sceneAt(tl, SCREEN_MS.discoverIn).objects[k]?.alpha).toBe(1);
    expect(sceneAt(tl, SCREEN_MS.discoverPick - 1).objects[k]?.used).toBe(true);
    expect(sceneAt(tl, SCREEN_MS.discoverPick).objects[k]?.used).toBe(false);
  });

  it('picked: the other cards vanish within a frame, the picked one goes into its hand card', () => {
    const tl = steps.timeline(i + 1);
    const at = sceneAt(tl, SCREEN_MS.discoverVanish);
    expect(at.objects[KEYS.choice(i, 1)]).toBeUndefined();
    expect(at.objects[KEYS.choice(i, 2)]).toBeUndefined();
    const picked = steps.snapshot(i).objects[KEYS.choice(i, 0)] as Obj;
    const hand = Object.values(steps.snapshot(i + 1).objects).find((o) => o.kind === 'hand' && o.cardId === picked.cardId);
    const mid = sceneAt(tl, SCREEN_MS.discoverHold + SCREEN_MS.discoverFly - 60).objects[KEYS.choice(i, 0)] as Obj;
    expect(hand).toBeDefined();
    expect(Math.abs(px(mid)[1] - px(hand as Obj)[1])).toBeLessThan(Math.abs(px(picked)[1] - px(hand as Obj)[1]));
    expect(sceneAt(tl, tl.duration).objects[KEYS.choice(i, 0)]).toBeUndefined();
  });

  it('a choice right after another one is new cards, not the old ones changed', () => {
    const two = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'C TRINKET BG30_Trinket_1st BG30_MagicItem_416,BG35_MagicItem_302', 'c BG35_MagicItem_302',
      'C DISCOVER BG23_HERO_306p BG26_135,BG28_603t,BG36_345', 'c BG36_345',
    ]);
    const s2 = new StepScenes(two);
    const keys = (n: number): string[] => Object.keys(s2.snapshot(n).objects).filter((k) => k.startsWith('choice:'));
    const [a, b] = [two.steps.findIndex((st) => st.frame.choice?.kind === 'TRINKET'), two.steps.findIndex((st) => st.frame.choice?.kind === 'DISCOVER')];
    expect(keys(a).some((k) => keys(b).includes(k))).toBe(false);
  });
});

describe('the end screen (recording 14:43.7-14:44.9)', () => {
  it('the frame of the place with our hero, piece after piece over the greying table', () => {
    for (const name of ['battlegrounds-5th', 'battlegrounds-steps'] as const) {
      const replay = fixtureReplay(name);
      const steps = new StepScenes(replay);
      const last = replay.steps.length - 1;
      const frame = (replay.steps[last] as (typeof replay.steps)[number]).frame;
      const s = steps.snapshot(last);
      const pieces = PLACE_PIECES[placementOf(frame.place)];
      for (const piece of pieces) {
        const o = s.objects[KEYS.place(piece)] as Obj;
        expect(o.tier).toBe(frame.place);
        expect([o.x, o.y, o.z]).toEqual([...PLACE_ROOT]);
      }
      expect(s.objects[KEYS.place('frame')]?.cardId).toBe(frame.leaderboard.find((l) => l.local)?.heroCardId);
      const tl = steps.timeline(last);
      const shown = (key: string): number => {
        for (let t = 0; t <= tl.duration; t += 10) if ((sceneAt(tl, t).objects[key]?.alpha ?? 0) > 0) return t;
        return Infinity;
      };
      const times = [KEYS.grey, ...pieces.map((p) => KEYS.place(p))].map(shown);
      expect(times).toEqual([...times].sort((x, y) => x - y));
      expect(times[0]).toBeLessThan(SCREEN_MS.greyIn);
    }
  });

  it('places map to their frames: 1st the crown, 2nd-4th the posts, 5th-8th the banners', () => {
    expect([1, 2, 4, 5, 8].map(placementOf)).toEqual(['first', 'win', 'win', 'lost', 'lost']);
  });
});

describe('the combat table\'s corners turn over by their clips', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const start = replay.steps.findIndex((st) => st.frame.kind === 'CombatStart');

  it('stand in every combat step at the end of their clip, none in the tavern', () => {
    replay.steps.forEach((st, i) => {
      const o = steps.snapshot(i).objects[KEYS.corners];
      expect(o !== undefined, `step ${i}`).toBe(st.frame.phase === 'Combat');
      if (o) expect(o.pop).toBe(0);
    });
  });

  it('come with the combat table at the middle of its turn and play their 1 s clip on into the next step', () => {
    const tl = steps.timeline(start);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 - 1).objects[KEYS.corners]?.alpha ?? 0).toBe(0);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 + 100).objects[KEYS.corners]?.pop).toBeCloseTo(0.9, 5);
    expect(sceneAt(tl, tl.duration).objects[KEYS.corners]?.pop).toBe(0);
    const next = steps.chained(start + 1);
    const left = 1 - (tl.duration - VIDEO.boardTurn / 2) / SCREEN_MS.cornerFlip;
    expect(sceneAt(next, 0).objects[KEYS.corners]?.pop).toBeCloseTo(left, 5);
  });
});

const key = (t: number, v: number[], tangent: number | string = 0): ClipKey => ({ t, v, in: v.map(() => tangent), out: v.map(() => tangent) });

describe('clips of the client', () => {
  it('Hermite between keys, held outside them, stepped where a tangent is infinite', () => {
    const keys = [key(0, [0]), key(1, [1])];
    expect(sample(keys, -1)).toEqual([0]);
    expect(sample(keys, 0.5)[0]).toBeCloseTo(0.5);
    expect(sample(keys, 0.25)[0]).toBeCloseTo(0.15625);
    expect(sample(keys, 2)).toEqual([1]);
    expect(sample([key(0, [0], 'Infinity'), key(0.433, [1], 'Infinity')], 0.4)).toEqual([0]);
  });

  it('Euler angles in Unity order', () => {
    const q = eulerQuat([-180, 0, 0]);
    expect(Math.abs(q[0])).toBeCloseTo(1);
    expect(q[3]).toBeCloseTo(0);
  });

  it('a corner rises, turns and lands; its combat branch comes on at 0.433 s; at 1 the pose of its state', () => {
    const clip: Clip = {
      name: 'Bacon_BL_FlipToCombat', length: 1,
      curves: [
        { path: '', prop: 'position', keys: [key(0, [-3, -0.07, -1.97]), key(0.1667, [-3, 2.57, -1.97]), key(0.8333, [-3, 2.57, -1.97]), key(1, [-3, -0.07, -1.97])] },
        { path: '', prop: 'euler', keys: [key(0, [0, 0, 0]), key(0.2333, [0, 0, 0]), key(0.7667, [-180, 0, 0]), key(1, [-180, 0, 0])] },
        { path: 'BL_CombatPhase', prop: 'float', attr: 'm_IsActive', keys: [key(0, [0], 'Infinity'), key(0.4333, [1], 'Infinity')] },
      ],
    };
    const rig = {
      path: 'B/Corners/BL_Corner', clip: 'c', parent: null as never, rest: { p: [-3, -0.07, -1.97], r: [0, 0, 0, 1], s: [1, 1, 1] },
      end: { p: [-3, -0.07, -1.97], r: [-1, 0, 0, 0], active: { BL_CombatPhase: true, BL_ShopPhase: false } }, nodes: [],
    };
    const kit: Pick<ScreenKit, 'clips'> = { clips: new Map([['c', clip]]) };
    expect(cornerPose(rig, kit, 0.5).p[1]).toBeCloseTo(2.57);
    expect(cornerPose(rig, kit, 0.4).active.BL_CombatPhase).toBe(false);
    expect(cornerPose(rig, kit, 0.45).active.BL_CombatPhase).toBe(true);
    expect(cornerPose(rig, kit, 1)).toBe(rig.end);
    expect(cornerPose(rig, { clips: new Map() }, 0.3)).toBe(rig.end);
  });
});

describe('text pictures of the pack (P2f)', () => {
  const manifest = {
    text: {
      pattern: 'text/{lang}/{key}.webp',
      strings: {
        'heroChoice.confirm': { ru: { file: 'text/ru/heroChoice.confirm.webp', size: [0.43594, 0.34805] }, en: { file: 'text/en/heroChoice.confirm.webp', size: [0.9, 0.3] } },
        'heroName.X': { ru: { file: '../../outside.webp', size: [1, 1] } },
      },
    },
  };
  const base = 'https://pack.test/37.2/';

  it('a string\'s picture and its size at its UberText node, by key and language', () => {
    expect(textPicture(manifest, base, 'ru', TEXT.confirm)).toEqual({ url: `${base}text/ru/heroChoice.confirm.webp`, size: [0.43594, 0.34805] });
    expect(textPicture(manifest, base, 'en', TEXT.confirm)?.size).toEqual([0.9, 0.3]);
  });

  it('none without the section, the key, the language, or with a file outside the pack', () => {
    expect(textPicture({}, base, 'ru', TEXT.confirm)).toBeNull();
    expect(textPicture(manifest, base, 'ru', TEXT.name('Y'))).toBeNull();
    expect(textPicture(manifest, base, 'en', TEXT.name('X'))).toBeNull();
    expect(textPicture(manifest, base, 'ru', TEXT.name('X'))).toBeNull();
  });
});

// A combat table with one corner and its Animator, in the section's format (docs/assets.md "Animators").
const I = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const BOARD: SecInstance = {
  transforms: [
    { path: 'Default_C_Board', parent: -1, ...I },
    { path: 'Default_C_Board/Corners', parent: 0, ...I },
    { path: 'Default_C_Board/Corners/BL_Corner', parent: 1, ...I, p: [-3, -0.07, -1.97] },
    { path: 'Default_C_Board/Corners/BL_Corner/BL_CombatPhase', parent: 2, ...I, r: [-1, 0, 0, 0] },
    { path: 'Default_C_Board/Table', parent: 0, ...I },
  ],
  nodes: [
    { path: 'Default_C_Board/Corners/BL_Corner/BL_CombatPhase', t: 3, mesh: 'tri', mats: ['m'], m: M, visible: true },
    { path: 'Default_C_Board/Table', t: 4, mesh: 'tri', mats: ['m'], m: M, visible: true },
  ],
  animators: [{
    path: 'Default_C_Board/Corners/BL_Corner',
    layers: [{ states: [{ name: 'Bacon_BL_Shop_Entry' }, {
      name: 'Bacon_BL_FlipToCombat', clip: 'flip',
      pose: { 'Default_C_Board/Corners/BL_Corner': { p: [-3, -0.07, -1.97], r: [-1, 0, 0, 0] }, 'Default_C_Board/Corners/BL_Corner/BL_CombatPhase': { active: true } },
    } as never] }],
  }],
};
const TRI = (() => {
  const buf = new ArrayBuffer(36 + 12);
  new Float32Array(buf, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  new Uint32Array(buf, 36, 3).set([0, 1, 2]);
  return buf;
})();
const SECTION: SecScene = {
  boards: { tavern: { transforms: [{ path: 'T', parent: -1, ...I }], nodes: [] }, combat: BOARD },
  actors: {}, spells: {},
  meshes: [{ id: 'tri', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/tri.bin' }],
  materials: [{ id: 'm', name: 'M', shader: 'Custom/Card/UnlitTexture', queue: -1, tex: {}, floats: {}, colors: {} }],
  textures: [],
};

describe('the screens\' kit from the section', () => {
  it('the corner with an Animator goes to its rig, out of the still combat table; its clip arrives later', async () => {
    let asked = 0;
    const kit = await sectionKit(SECTION, null, 'https://pack.test/b/', () => Promise.resolve(TRI), () => {
      asked++;
      return Promise.resolve({ clips: { flip: { name: 'Bacon_BL_FlipToCombat', length: 1, curves: [] } } });
    });
    expect(kit.boards.combat.map((p) => p.name)).toEqual(['Default_C_Board/Table']);
    const rig = kit.screens?.corners[0];
    expect(rig?.path).toBe('Default_C_Board/Corners/BL_Corner');
    expect(rig?.nodes.map((n) => n.branch)).toEqual(['BL_CombatPhase']);
    expect(rig?.end.active).toEqual({ BL_CombatPhase: true });
    expect(asked).toBe(1);
    await Promise.resolve();
    expect(kit.screens?.clips.has('flip')).toBe(true);
  });

  it('a pack without the screens\' actors builds no screens and keeps the corners on the still table', () => {
    const plain = { ...SECTION, boards: { ...SECTION.boards, combat: { ...BOARD, animators: [] } } };
    const kit = screenKit(plain, { geometry: () => undefined, material: () => undefined }, null);
    expect([kit.hero, kit.banner, kit.confirm, kit.corners.length]).toEqual([null, null, null, 0]);
  });
});
