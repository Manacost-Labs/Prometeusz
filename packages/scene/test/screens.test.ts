import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { project } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import type { ActorContext } from '../src/render/actors.ts';
import type { Kit, Part } from '../src/render/kit.ts';
import type { MatDef } from '../src/render/materials.ts';
import { Digits } from '../src/render/numbers.ts';
import { sectionKit, type SecInstance, type SecScene } from '../src/render/section.ts';
import { templatesOf } from '../src/render/needs.ts';
import { neededTemplates, StepScenes } from '../src/scene.ts';
import { cornerPoseInto, newCornerPose, ScreenActor } from '../src/screens/actors.ts';
import { eulerQuat, sample, type Clip, type ClipKey } from '../src/screens/clips.ts';
import { cornerClipFiles, loadCornerClips, SCREEN_ACTORS, SCREEN_SPELLS, screenKit, type CornerRig, type ScreenKit } from '../src/screens/kit.ts';
import { CONFIRM_AT, DISCOVER, HERO_ROW, PLACE_ROOT, unproject, VIDEO_H, VIDEO_W } from '../src/screens/layout.ts';
import { KEYS, placeOf, placementOf, roleOf } from '../src/screens/objects.ts';
import { textPicture, TEXT } from '../src/screens/text.ts';
import { SCREEN_MS } from '../src/screens/timings.ts';
import { VIDEO } from '../src/timings.ts';
import { fixtureReplay, replayOf, synthetic } from './fixtures.ts';

/** An object's pixel in the recording's 1920x1080 frame. */
const px = (o: Pick<Obj, 'x' | 'y' | 'z' | 'lift'>): [number, number] => project([o.x, o.y + o.lift, o.z], VIDEO_W, VIDEO_H);

/** The first moment (10 ms steps) the object is drawn, Infinity when never. */
function shownAt(steps: StepScenes, i: number, key: string): number {
  const tl = steps.timeline(i);
  for (let t = 0; t <= tl.duration; t += 10) if ((sceneAt(tl, t).objects[key]?.alpha ?? 0) > 0) return t;
  return Infinity;
}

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
    [0, 1].forEach((i) => {
      const o = s.objects[KEYS.hero(i)] as Obj;
      const [x, y] = px(o);
      expect(x).toBeCloseTo(HERO_ROW.centerX + (i - 0.5) * HERO_ROW.step, 1);
      expect(y).toBeCloseTo(HERO_ROW.y, 1);
      expect([o.kind, o.id]).toEqual(['screen', 0]);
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
    expect([a.tier, b.tier]).toEqual([1, 1]);
    expect(s.objects[KEYS.confirm]?.used).toBe(true);
  });

  it('without a pick in the file Confirm stays grey, no hero glows, Reroll stays', () => {
    const first = new StepScenes(synthetic(['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'T 1 10'])).snapshot(0);
    expect(first.objects[KEYS.confirm]?.used).toBe(false);
    const heroes = Object.values(first.objects).filter((o) => roleOf(o.key) === 'hero');
    expect(heroes.map((o) => [o.used, o.armor, o.tier])).toEqual([[false, -1, 0], [false, -1, 0]]);
  });

  it('nothing of the pick shows before it: then the glow, the armor\'s number, empty Reroll plates and the blue Confirm', () => {
    const tl = steps.timeline(0);
    const before = sceneAt(tl, SCREEN_MS.heroPick - 1);
    for (const i of [0, 1]) expect([before.objects[KEYS.hero(i)]?.used, before.objects[KEYS.hero(i)]?.armor, before.objects[KEYS.hero(i)]?.tier]).toEqual([false, -1, 0]);
    expect(before.objects[KEYS.confirm]?.used).toBe(false);
    expect(sceneAt(tl, SCREEN_MS.heroIn / 2).objects[KEYS.banner]?.alpha).toBeLessThan(1);
    const after = sceneAt(tl, SCREEN_MS.heroPick);
    expect([after.objects[KEYS.hero(1)]?.used, after.objects[KEYS.hero(1)]?.armor, after.objects[KEYS.hero(0)]?.tier]).toEqual([true, 10, 1]);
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

  it('three cards in a row at the recording\'s places; the pick lit; no darkening of the table', () => {
    const cards = [0, 1, 2].map((k) => steps.snapshot(i).objects[KEYS.choice(i, k)] as Obj);
    cards.forEach((o, k) => {
      const [x, y] = px(o);
      expect(x).toBeCloseTo(DISCOVER.centerX + (k - 1) * DISCOVER.step, 1);
      expect(y).toBeCloseTo(DISCOVER.y, 1);
      expect(o.kind).toBe('choice');
    });
    expect(cards.map((o) => o.used)).toEqual([true, false, false]);
    expect(Object.values(steps.snapshot(i).objects).some((o) => roleOf(o.key) === 'dim')).toBe(false);
  });

  it('show within 2 frames and grow to their size; all glow until the pick', () => {
    const tl = steps.timeline(i);
    const k = KEYS.choice(i, 1);
    expect(sceneAt(tl, SCREEN_MS.discoverIn).objects[k]?.alpha).toBe(1);
    expect(sceneAt(tl, SCREEN_MS.discoverPick - 1).objects[k]?.used).toBe(true);
    expect(sceneAt(tl, SCREEN_MS.discoverPick).objects[k]?.used).toBe(false);
  });

  it('picked: the others vanish within a frame, the picked one stays 0.27 s and is in the hand 0.1 s later', () => {
    const tl = steps.timeline(i + 1);
    expect(sceneAt(tl, SCREEN_MS.discoverVanish).objects[KEYS.choice(i, 1)]).toBeUndefined();
    const picked = steps.snapshot(i).objects[KEYS.choice(i, 0)] as Obj;
    const hand = Object.values(steps.snapshot(i + 1).objects).find((o) => o.kind === 'hand' && o.cardId === picked.cardId) as Obj;
    expect(hand).toBeDefined();
    const still = sceneAt(tl, SCREEN_MS.discoverHold - 1).objects[KEYS.choice(i, 0)] as Obj;
    expect(px(still)).toEqual(px(picked));
    expect(SCREEN_MS.discoverHold).toBe(270);
    expect(SCREEN_MS.discoverFly).toBe(100);
    const late = sceneAt(tl, SCREEN_MS.discoverHold + SCREEN_MS.discoverFly - 60).objects[KEYS.choice(i, 0)] as Obj;
    expect(Math.abs(px(late)[1] - px(hand)[1])).toBeLessThan(Math.abs(px(picked)[1] - px(hand)[1]));
    expect(sceneAt(tl, tl.duration).objects[KEYS.choice(i, 0)]).toBeUndefined();
  });

  it('what the pick gives comes with the pick: the hand card, the trinket in its socket', () => {
    const lines = [
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
      'C DISCOVER BG23_HERO_306p BG26_135,BG28_603t,BG36_345', 'c BG36_345', 'E 7 L HAND 0 BG36_345 MINION ATK=3 HEALTH=3',
      'C TRINKET BG30_Trinket_1st BG30_MagicItem_416,BG35_MagicItem_302', 'c BG35_MagicItem_302',
      'E 8 L PLAY 0 BG35_MagicItem_302 BATTLEGROUND_TRINKET', 'M FREEZE -',
    ];
    const r = synthetic(lines);
    const s2 = new StepScenes(r);
    for (const [kind, key] of [['DISCOVER', 'c7'], ['TRINKET', 'c8']] as const) {
      const at = r.steps.findIndex((st) => st.frame.choice?.kind === kind);
      const tl = s2.timeline(at);
      expect(sceneAt(tl, SCREEN_MS.discoverPick - 1).objects[key]?.alpha, kind).toBe(0);
      expect(sceneAt(tl, SCREEN_MS.discoverPick + 100).objects[key]?.alpha, kind).toBe(1);
    }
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

/** A game of two steps ending on `R <place>` (a Duos game when `duos`). */
function ending(place: number, duos = false): StepScenes {
  const header = { kind: 'battlegrounds', summary: { mode: duos ? 'Duos' : 'Battlegrounds' }, truncated: false, events: 4 };
  const lines = ['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'L 1 L TB_BaconShop_HERO_01 1 30 0 1', 'T 1 10', `R ${place}`];
  return new StepScenes(replayOf(['HPR4', JSON.stringify(header), ...lines].join('\n') + '\n'));
}

describe('the end screen (recording 14:43.67-14:44.87)', () => {
  it('1st place: the table greys, the frame shows, then swords, wings and crown at the recording\'s moments', () => {
    const steps = ending(1);
    const last = steps.count - 1;
    const keys = steps.snapshot(last).objects;
    const at = (piece: string): number => shownAt(steps, last, Object.keys(keys).find((k) => k.startsWith(`screen:place:${piece}:`)) ?? '');
    // Video frames from the last plain frame (883.67): grey 883.80, frame 883.93, swords 884.33, wings 884.60, crown 884.73.
    expect(shownAt(steps, last, KEYS.grey)).toBeLessThanOrEqual(130);
    const seen = [at('frame'), at('swords'), at('wings'), at('crown')];
    [260, 660, 930, 1060].forEach((video, k) => { expect(Math.abs((seen[k] ?? Infinity) - video), `piece ${k}`).toBeLessThanOrEqual(70); });
  });

  it('our hero in the frame without a card under the cursor; its words by our place', () => {
    const steps = ending(3);
    const s = steps.snapshot(steps.count - 1);
    const frame = Object.values(s.objects).find((o) => o.key.startsWith('screen:place:frame:')) as Obj;
    expect(placeOf(frame.key)).toEqual({ piece: 'frame', placement: 'win', hero: 'TB_BaconShop_HERO_01' });
    expect([frame.cardId, frame.tier, frame.x, frame.y, frame.z]).toEqual(['', 3, ...PLACE_ROOT]);
  });

  it('places map to their frames: 1st the crown, the winners the posts, the others the banners (Duos: top 2 win)', () => {
    expect([1, 2, 4, 5, 8].map((p) => placementOf(p))).toEqual(['first', 'win', 'win', 'lost', 'lost']);
    expect([1, 2, 3, 4].map((p) => placementOf(p, true))).toEqual(['first', 'win', 'lost', 'lost']);
    const duos = ending(3, true);
    expect(Object.keys(duos.snapshot(duos.count - 1).objects).filter((k) => k.startsWith('screen:place:frame:'))[0]).toContain(':lost:');
  });

  it('an end without a place draws no end screen', () => {
    const steps = ending(0);
    expect(Object.keys(steps.snapshot(steps.count - 1).objects).some((k) => k.startsWith('screen:place') || k === KEYS.grey)).toBe(false);
  });
});

describe('the tables\' corners turn over with the table', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const start = replay.steps.findIndex((st) => st.frame.kind === 'CombatStart');
  const back = replay.steps.findIndex((st, k) => st.frame.kind === 'TurnStart' && steps.snapshot(k - 1).board === 'combat');

  it('stand in every step, the combat face up in combat, at the end of their clip', () => {
    replay.steps.forEach((st, i) => {
      const o = steps.snapshot(i).objects[KEYS.corners] as Obj;
      expect([o.used, o.pop], `step ${i}`).toEqual([st.frame.phase === 'Combat', 0]);
    });
  });

  it('into a combat: turned with the table at the middle of its turn, the 1 s clip plays on into the next step', () => {
    const tl = steps.timeline(start);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 - 1).objects[KEYS.corners]?.used).toBe(false);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 + 100).objects[KEYS.corners]?.pop).toBeCloseTo(0.9, 5);
    expect(sceneAt(tl, tl.duration).objects[KEYS.corners]?.pop).toBe(0);
    const left = 1 - (tl.duration - VIDEO.boardTurn / 2) / SCREEN_MS.cornerFlip.combat;
    expect(sceneAt(steps.chained(start + 1), 0).objects[KEYS.corners]?.pop).toBeCloseTo(left, 5);
  });

  it('back to the tavern: still the combat face until the table turns, then FlipToShop to its end within the step', () => {
    const tl = steps.timeline(back);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 - 1).objects[KEYS.corners]?.used).toBe(true);
    expect(sceneAt(tl, VIDEO.boardTurn / 2).objects[KEYS.corners]?.used).toBe(false);
    expect(tl.duration).toBeGreaterThanOrEqual(VIDEO.boardTurn / 2 + SCREEN_MS.cornerFlip.shop);
    expect(sceneAt(tl, VIDEO.boardTurn / 2 + SCREEN_MS.cornerFlip.shop).objects[KEYS.corners]?.pop).toBe(0);
  });
});

const key = (t: number, v: number[], tangent: number | string = 0): ClipKey => ({ t, v, in: v.map(() => tangent), out: v.map(() => tangent) });
const step = (t: number, v: number): ClipKey => key(t, [v], 'Infinity');

/** The bottom left corner's clips of 37.2 (clips.json `Bacon_BL_FlipToCombat`, `Bacon_BL_FlipToShop`). */
const TO_COMBAT: Clip = {
  name: 'Bacon_BL_FlipToCombat', length: 1,
  curves: [
    { path: '', prop: 'position', keys: [key(0, [-3, -0.07, -1.97]), key(0.1667, [-3, 2.57, -1.97]), key(0.8333, [-3, 2.57, -1.97]), key(1, [-3, -0.07, -1.97])] },
    { path: '', prop: 'euler', keys: [key(0, [0, 0, 0]), key(0.2333, [0, 0, 0]), key(0.7667, [-180, 0, 0]), key(1, [-180, 0, 0])] },
    { path: 'BL_CombatPhase', prop: 'float', attr: 'm_IsActive', keys: [step(0, 0), step(0.4333, 1)] },
    { path: 'BL_ShopPhase', prop: 'float', attr: 'm_IsActive', keys: [step(0, 1), step(0.5167, 0)] },
  ],
};
const TO_SHOP: Clip = {
  name: 'Bacon_BL_FlipToShop', length: 1,
  curves: [
    { path: '', prop: 'position', keys: [key(0, [-3, -0.07, -1.97]), key(0.1667, [-3, 2.57, -1.97]), key(0.8333, [-3, 2.57, -1.97]), key(1, [-3, -0.07, -1.97])] },
    { path: '', prop: 'euler', keys: [key(0, [-180, 0, 0]), key(0.2333, [-180, 0, 0]), key(0.7667, [0, 0, 0])] },
    { path: 'BL_CombatPhase', prop: 'float', attr: 'm_IsActive', keys: [step(0, 1), step(0.5667, 0)] },
    { path: 'BL_ShopPhase', prop: 'float', attr: 'm_IsActive', keys: [step(0, 0), step(0.4833, 1)] },
  ],
};
const RIG: CornerRig = {
  path: 'Default_C_Board/Corners/BL_Corner', clips: { combat: 'c', shop: 's' }, parent: new THREE.Matrix4(),
  rest: { p: [-3, -0.07, -1.97], r: [0, 0, 0, 1], s: [1, 1, 1] },
  ends: {
    combat: { p: [-3, -0.07, -1.97], r: [-1, 0, 0, 0], active: { BL_CombatPhase: true, BL_ShopPhase: false } },
    shop: { p: [-3, -0.07, -1.97], r: [0, 0, 0, 1], active: { BL_CombatPhase: false, BL_ShopPhase: true } },
  },
  nodes: [],
};

describe('clips of the client', () => {
  it('Hermite between keys, held outside them, stepped where a tangent is infinite', () => {
    const keys = [key(0, [0]), key(1, [1])];
    expect(sample(keys, -1)).toEqual([0]);
    expect(sample(keys, 0.5)[0]).toBeCloseTo(0.5);
    expect(sample(keys, 0.25)[0]).toBeCloseTo(0.15625);
    expect(sample(keys, 2)).toEqual([1]);
    expect(sample([step(0, 0), step(0.433, 1)], 0.4)).toEqual([0]);
  });

  it('Euler angles in Unity order', () => {
    const q = eulerQuat([-180, 0, 0]);
    expect(Math.abs(q[0] ?? 0)).toBeCloseTo(1);
    expect(q[3]).toBeCloseTo(0);
  });

  it('a corner always shows a face: one branch is on at every moment of both clips', () => {
    const kit = { clips: new Map([['c', TO_COMBAT], ['s', TO_SHOP]]) };
    const pose = newCornerPose();
    for (const face of ['combat', 'shop'] as const) {
      for (let t = 0; t <= 1.0001; t += 0.01) {
        cornerPoseInto(RIG, kit, face, t, pose);
        expect(pose.active.BL_CombatPhase === true || pose.active.BL_ShopPhase === true, `${face} ${t.toFixed(2)}`).toBe(true);
      }
    }
    expect(cornerPoseInto(RIG, kit, 'combat', 0.5, pose).p[1]).toBeCloseTo(2.57);
  });

  it('without its clips, and from the clip\'s end on, a corner stands in the pose its state ends in', () => {
    const pose = newCornerPose();
    expect(cornerPoseInto(RIG, { clips: new Map() }, 'combat', 0.3, pose)).toEqual(RIG.ends.combat);
    expect(cornerPoseInto(RIG, { clips: new Map([['s', TO_SHOP]]) }, 'shop', 5, pose)).toEqual(RIG.ends.shop);
  });
});

describe('text pictures of the pack (P2f)', () => {
  const manifest = {
    text: {
      pattern: 'text/{lang}/{key}.webp',
      styles: { confirmButton: { plane: 'xz' } },
      strings: {
        'heroChoice.confirm': { style: 'confirmButton', ru: { file: 'text/ru/heroChoice.confirm.webp', size: [0.43594, 0.34805] }, en: { file: 'text/en/heroChoice.confirm.webp', size: [0.9, 0.3] } },
        'heroChoice.reroll': { ru: { file: 'text/ru/heroChoice.reroll.webp', size: [0.74, 0.17] } },
        'heroName.X': { ru: { file: '../../outside.webp', size: [1, 1] } },
      },
    },
  };
  const base = 'https://pack.test/37.2/';

  it('a string\'s picture, its size at its UberText node and the plane of its style, by key and language', () => {
    expect(textPicture(manifest, base, 'ru', TEXT.confirm)).toEqual({ url: `${base}text/ru/heroChoice.confirm.webp`, size: [0.43594, 0.34805], plane: 'xz' });
    expect(textPicture(manifest, base, 'en', TEXT.confirm)?.size).toEqual([0.9, 0.3]);
    expect(textPicture(manifest, base, 'ru', TEXT.reroll)?.plane).toBeNull();
  });

  it('none without the section, the key, the language, or with a file outside the pack', () => {
    expect(textPicture({}, base, 'ru', TEXT.confirm)).toBeNull();
    expect(textPicture(manifest, base, 'ru', TEXT.name('Y'))).toBeNull();
    expect(textPicture(manifest, base, 'en', TEXT.name('X'))).toBeNull();
    expect(textPicture(manifest, base, 'ru', TEXT.name('X'))).toBeNull();
  });
});

// A section with each actor and spell the screens use (one triangle each, a mesh of their own) and the corner of both
// tables.
const I = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const tri = (path: string, t: number, visible = true): SecInstance['nodes'][number] => ({ path, t, mesh: 'tri', mats: ['m'], m: M, visible });
/** An instance of one root and one mesh node under it. */
const one = (root: string, node: string): SecInstance => ({
  transforms: [{ path: root, parent: -1, ...I }, { path: `${root}/${node}`, parent: 0, ...I }], nodes: [tri(`${root}/${node}`, 1)],
});
const corner = (board: string, animated: boolean): SecInstance => ({
  transforms: [
    { path: board, parent: -1, ...I },
    { path: `${board}/Corners`, parent: 0, ...I },
    { path: `${board}/Corners/BL_Corner`, parent: 1, ...I, p: [-3, -0.07, -1.97] },
    { path: `${board}/Corners/BL_Corner/BL_ShopPhase`, parent: 2, ...I },
    { path: `${board}/Corners/BL_Corner/BL_ShopPhase/NCE_GroundCorners_BL_mesh`, parent: 3, ...I },
    { path: `${board}/Corners/BL_Corner/BL_CombatPhase`, parent: 2, ...I, r: [-1, 0, 0, 0] },
    { path: `${board}/Table`, parent: 0, ...I },
  ],
  nodes: [
    tri(`${board}/Corners/BL_Corner/BL_ShopPhase/NCE_GroundCorners_BL_mesh`, 4, !animated),
    ...(animated ? [tri(`${board}/Corners/BL_Corner/BL_CombatPhase`, 5)] : []),
    tri(`${board}/Table`, 6),
  ],
  ...(animated ? {
    animators: [{
      path: `${board}/Corners/BL_Corner`,
      layers: [{ states: [{ name: 'Bacon_BL_Shop_Entry' }, {
        name: 'Bacon_BL_FlipToCombat', clip: 'c',
        pose: { [`${board}/Corners/BL_Corner`]: { p: [-3, -0.07, -1.97], r: [-1, 0, 0, 0] }, [`${board}/Corners/BL_Corner/BL_CombatPhase`]: { active: true }, [`${board}/Corners/BL_Corner/BL_ShopPhase`]: { active: false } },
      } as never, {
        name: 'Bacon_BL_FlipToShop', clip: 's',
        pose: { [`${board}/Corners/BL_Corner`]: { p: [-3, -0.07, -1.97], r: [0, 0, 0, 1] }, [`${board}/Corners/BL_Corner/BL_CombatPhase`]: { active: false }, [`${board}/Corners/BL_Corner/BL_ShopPhase`]: { active: true } },
      } as never] }],
    }],
  } : {}),
});
const TRI = (() => {
  const buf = new ArrayBuffer(36 + 12);
  new Float32Array(buf, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 0, 1]);
  new Uint32Array(buf, 36, 3).set([0, 1, 2]);
  return buf;
})();
/** The screens' instances on their own mesh, which only they make the kit download. */
const scr = (inst: SecInstance): SecInstance => ({ ...inst, nodes: inst.nodes.map((n) => ({ ...n, mesh: 'scr' })) });
function section(animated = true): SecScene {
  const actors: Record<string, SecInstance> = {
    'hero.choice': { ...one('Bacon_Leaderboard_Hero', 'RootObject/Mesh'), behaviours: [{ path: 'Bacon_Leaderboard_Hero', class: 'PlayerLeaderboardMainCardActor', fields: { m_portraitMesh: { node: 'Bacon_Leaderboard_Hero/RootObject/Mesh' }, m_portraitMatIdx: 0 } }] },
    'hero.choice.confirm': { ...one('MulliganManager', 'ConfirmButton'), nodes: [tri('MulliganManager/ConfirmButton/Button_mesh', 1)] },
    'hero.choice.banner': one('Mulligan_Banner_Choose', 'BannerBacon/Banner'),
    'place.screen': {
      transforms: [
        { path: 'BaconTwoScoop', parent: -1, ...I },
        { path: 'BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/frame', parent: 0, ...I },
        { path: 'BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/crown', parent: 0, ...I },
      ],
      nodes: [tri('BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/frame', 1, false), tri('BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/crown', 2, false)],
    },
    hero: one('Card_Play_Bacon_Hero', 'RootObject/Mesh'),
  };
  return {
    boards: { tavern: corner('Default_1T_Board', false), combat: corner('Default_C_Board', animated) },
    actors: Object.fromEntries(Object.entries(actors).map(([k, v]) => [k, scr(v)])),
    spells: { 'hero.armor': scr(one('Hero_Armor', 'Armor/Armor_L_mesh')) },
    meshes: [
      { id: 'tri', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/tri.bin' },
      { id: 'scr', vcount: 3, sub: [[36, 3]], pos: [0, 3], file: 'scene/mesh/scr.bin' },
    ],
    materials: [{ id: 'm', name: 'M', shader: 'Custom/Card/UnlitTexture', queue: -1, tex: {}, floats: {}, colors: {} }],
    textures: [],
  };
}

describe('the screens in the download set (templatesOf, review P4e M1)', () => {
  it('every screen object asks for `screens`; the scene downloads it for any replay (the corners are in every step)', () => {
    const replay = fixtureReplay('battlegrounds-steps');
    const steps = new StepScenes(replay);
    for (let i = 0; i < steps.count; i++) {
      const screens = Object.values(steps.snapshot(i).objects).filter((o) => o.kind === 'screen');
      expect(screens.length).toBeGreaterThan(0);
      for (const o of screens) expect(templatesOf(o)).toEqual(['screens']);
    }
    expect(neededTemplates(replay).has('screens')).toBe(true);
  });
});

describe('the screens\' kit from the section', () => {
  it('built from the actors and spells it names, every part with its mesh, by the template `screens` alone', async () => {
    const scene = section();
    expect(Object.keys(scene.actors).every((k) => (SCREEN_ACTORS as readonly string[]).includes(k))).toBe(true);
    expect(Object.keys(scene.spells).every((k) => (SCREEN_SPELLS as readonly string[]).includes(k))).toBe(true);
    const urls: string[] = [];
    const bin = (url: string): Promise<ArrayBuffer> => { urls.push(url); return Promise.resolve(TRI); };
    // Lazy (P4d): not asked, nothing of the screens is downloaded; `ensure(['screens'])` brings all of them.
    const lazy = await sectionKit(scene, null, 'https://pack.test/b/', bin, []);
    expect(lazy.screens).toBeUndefined();
    expect(urls).not.toContain('https://pack.test/b/scene/mesh/scr.bin');
    await lazy.ensure(['screens']);
    expect(urls).toContain('https://pack.test/b/scene/mesh/scr.bin');
    const kit = lazy.screens as ScreenKit;
    expect(kit.hero?.parts.length).toBeGreaterThan(0);
    expect(kit.hero?.armor.length).toBeGreaterThan(0);
    expect(kit.confirm?.active.length).toBeGreaterThan(0);
    expect(kit.place.first?.groups.frame?.length).toBeGreaterThan(0);
    expect(kit.place.first?.groups.crown?.length).toBeGreaterThan(0);
    expect(kit.placeHero.length).toBeGreaterThan(0);
    for (const p of [...(kit.hero?.parts ?? []), ...(kit.place.first?.groups.frame ?? []), ...kit.placeHero]) expect(p.geometry.getAttribute('position')).toBeDefined();
  });

  it('the corner rig draws both faces of both tables: the still tables leave them out', async () => {
    const kit = await sectionKit(section(), null, 'https://pack.test/b/', () => Promise.resolve(TRI));
    const rig = kit.screens?.corners[0] as CornerRig;
    expect(rig.nodes.map((n) => n.branch).sort()).toEqual(['BL_CombatPhase', 'BL_ShopPhase']);
    expect(rig.clips).toEqual({ combat: 'c', shop: 's' });
    expect(rig.ends.shop.active).toEqual({ BL_CombatPhase: false, BL_ShopPhase: true });
    expect(kit.boards.combat.map((p) => p.name)).toEqual(['Default_C_Board/Table']);
    expect(kit.boards.tavern.map((p) => p.name)).toEqual(['Default_1T_Board/Table']);
  });

  it('without the corners\' Animators the still tables keep their corners', async () => {
    const kit = await sectionKit(section(false), null, 'https://pack.test/b/', () => Promise.resolve(TRI));
    expect(kit.screens?.corners).toEqual([]);
    expect(kit.boards.tavern.map((p) => p.name)).toContain('Default_1T_Board/Corners/BL_Corner/BL_ShopPhase/NCE_GroundCorners_BL_mesh');
  });

  it('the corners\' clips: the Animators\' files when the clip index lists every rig\'s, else clips.json; only the rigs\' clips kept', async () => {
    const kit = screenKit(section(), { geometry: () => new THREE.BufferGeometry(), material: () => undefined });
    const base = 'https://pack.test/b/';
    const files: Record<string, unknown> = {
      [`${base}scene/clips/index.json`]: { version: 1, animators: { 'boards.combat|Default_C_Board/Corners/BL_Corner': { file: 'scene/clips/bl.json', clips: ['c', 's'] } } },
      [`${base}scene/clips/bl.json`]: { version: 1, clips: { c: TO_COMBAT, s: TO_SHOP, other: TO_SHOP } },
      [`${base}scene/clips/none.json`]: { version: 1, animators: {} },
    };
    const read: string[] = [];
    const fetch = (url: string): Promise<unknown> => {
      read.push(url);
      return url in files ? Promise.resolve(files[url]) : Promise.reject(new Error(`404 ${url}`));
    };
    const pack = (index: string | null): unknown => ({ scene: { clips: { file: 'scene/clips.json' }, ...(index ? { clipFiles: { file: index } } : {}) } });
    expect(await cornerClipFiles(pack('scene/clips/index.json'), base, kit, fetch)).toEqual([`${base}scene/clips/bl.json`]);
    expect(await cornerClipFiles(pack('scene/clips/none.json'), base, kit, fetch)).toEqual([`${base}scene/clips.json`]);
    expect(await cornerClipFiles(pack(null), base, kit, fetch)).toEqual([`${base}scene/clips.json`]);
    expect(await cornerClipFiles({}, base, kit, fetch)).toEqual([]);
    read.length = 0;
    await loadCornerClips(kit, pack('scene/clips/index.json'), base, fetch);
    expect(read).toEqual([`${base}scene/clips/index.json`, `${base}scene/clips/bl.json`]);
    expect([...kit.clips.keys()].sort()).toEqual(['c', 's']);
    await expect(loadCornerClips(kit, pack(null), base, fetch)).rejects.toThrow('404');
  });
});

// Actors with a fake context: one textured part per role.
const MAT: MatDef = { name: 'M', shader: 'Hero/Unlit/Unlit_Texture', queue: -1, tex: {}, floats: {}, colors: {} };
const part = (name: string): Part => ({ name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4(), mats: [MAT], portrait: null, order: 0 });
const FONT = { lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, glyphs: new Map([['1', { x: 0, y: 0, w: 40, h: 70, xo: 0, yo: 0, adv: 40 }], ['2', { x: 0, y: 0, w: 40, h: 70, xo: 0, yo: 0, adv: 40 }]]) };

function actorContext(screens: ScreenKit | null, pictures: Record<string, boolean | 'xy' | 'xz'> = {}): ActorContext {
  const tex = new THREE.Texture();
  const loaded = new THREE.Texture({ width: 64, height: 16 } as never);
  const kit: Kit = { boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve(), ...(screens ? { screens } : {}) };
  return {
    kit, tex: () => tex, digits: new Digits(FONT, tex), lang: 'ru', partnerWord: '', art: () => tex, render: () => tex,
    image: () => null, goldenOf: (id) => id,
    text: (k) => {
      const p = pictures[k];
      return p ? { texture: loaded, size: [1, 0.2], plane: p === true ? null : p } : null;
    },
  };
}

function kitOf(): ScreenKit {
  return {
    hero: {
      parts: [part('Bacon_Leaderboard_Hero/RootObject/Mesh')], reroll: [part('ButtonBack_Center_mesh')],
      token: [part('BattlegroundsToken/Token')], armor: [part('Hero_Armor/Armor/Armor_L_mesh')],
      armorText: new THREE.Matrix4(), nameText: new THREE.Matrix4().makeRotationX(Math.PI / 2), rerollText: new THREE.Matrix4(), portrait: new THREE.Matrix4(),
    },
    banner: null,
    confirm: { active: [part('ConfirmButton/Button_mesh')], disabled: [part('ConfirmButton/Button_mesh grey')], text: null },
    place: {}, placeHero: [], corners: [{ ...RIG, nodes: [{ part: part('combat'), rel: new THREE.Matrix4(), branch: 'BL_CombatPhase' }, { part: part('shop'), rel: new THREE.Matrix4(), branch: 'BL_ShopPhase' }] }],
    cornerPaths: { tavern: [], combat: [] }, clips: new Map(),
  };
}

const obj = (key: string, extra: Partial<Obj> = {}): Obj => {
  const base = new StepScenes(synthetic(['C HERO - A,B', 'T 1 10'])).snapshot(0).objects[KEYS.hero(0)] as Obj;
  return { ...base, key, alpha: 1, ...extra };
};
const visibleMeshes = (a: ScreenActor): string[] => {
  const out: string[] = [];
  a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && ob.name) out.push(ob.name); });
  return out.sort();
};

describe('the screens\' actors', () => {
  it('an offered hero: the shield without a number when the armor is not in the file, none at 0; Reroll gone once picked', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.hero(0), { armor: -1, tier: 0 }), 0);
    expect(visibleMeshes(a)).toEqual(['Bacon_Leaderboard_Hero/RootObject/Mesh', 'BattlegroundsToken/Token', 'ButtonBack_Center_mesh', 'Hero_Armor/Armor/Armor_L_mesh']);
    a.apply(obj(KEYS.hero(0), { armor: 0, tier: 1 }), 0);
    expect(visibleMeshes(a)).toEqual(['Bacon_Leaderboard_Hero/RootObject/Mesh']);
  });

  it('words show only with their picture; the name is the hero\'s, not its skin\'s', () => {
    const asked: string[] = [];
    const ctx = actorContext(kitOf(), { 'heroName.TB_BaconShop_HERO_93': true });
    const text = ctx.text;
    ctx.text = (k) => { asked.push(k); return text?.(k) ?? null; };
    const a = new ScreenActor(ctx);
    a.apply(obj(KEYS.hero(0), { cardId: 'TB_BaconShop_HERO_93_SKIN_D', armor: 12 }), 0);
    expect(asked).toContain('heroName.TB_BaconShop_HERO_93');
    let words = 0;
    a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) words++; });
    expect(words).toBe(1);
  });

  it('the word on Reroll in its style\'s plane, at its node and size, under the token (docs/assets.md)', () => {
    const quad = (plane: 'xy' | 'xz'): THREE.Object3D => {
      const a = new ScreenActor(actorContext(kitOf(), { 'heroChoice.reroll': plane }));
      a.apply(obj(KEYS.hero(0), { armor: -1, tier: 0 }), 0);
      const words: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) words.push(ob); });
      const [word] = words;
      if (!word) throw new Error('no word');
      return word;
    };
    const flat = quad('xz');
    // xz: the picture's up runs along the node's +Z, its face looks out of the table (the node is not turned here).
    expect(new THREE.Vector3(0, 1, 0).transformDirection(flat.matrix).toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, 1]);
    expect(new THREE.Vector3().setFromMatrixScale(flat.matrix).toArray().map((v) => +v.toFixed(6))).toEqual([1, 0.2, 1]);
    expect(new THREE.Vector3().setFromMatrixPosition(flat.matrix).toArray()).toEqual([0, 0, 0]);
    expect(new THREE.Vector3(0, 1, 0).transformDirection(quad('xy').matrix).toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, 1, 0]);
    const a = new ScreenActor(actorContext(kitOf(), { 'heroChoice.reroll': 'xz' }));
    a.apply(obj(KEYS.hero(0), { armor: -1, tier: 0 }), 0);
    let token = 0;
    a.root.traverse((ob) => { if (ob.name === 'BattlegroundsToken/Token') token = ob.renderOrder; });
    expect(token).toBeGreaterThan(flat.renderOrder);
  });

  it('Confirm: grey before the pick, blue after it', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.confirm, { used: false }), 0);
    expect(visibleMeshes(a)).toEqual(['ConfirmButton/Button_mesh grey']);
    a.apply(obj(KEYS.confirm, { used: true }), 0);
    expect(visibleMeshes(a)).toEqual(['ConfirmButton/Button_mesh']);
  });

  it('the corners show the face their pose has on', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.corners, { used: true, pop: 0 }), 0);
    expect(visibleMeshes(a)).toEqual(['combat']);
    a.apply(obj(KEYS.corners, { used: false, pop: 0 }), 0);
    expect(visibleMeshes(a)).toEqual(['shop']);
  });

  it('without the screens\' actors: no darkening, the offered hero as its card render', () => {
    const dim = new ScreenActor(actorContext(null));
    dim.apply(obj(KEYS.dim), 0);
    expect(dim.root.children.flatMap((c) => c.children)).toEqual([]);
    const hero = new ScreenActor(actorContext(null));
    hero.apply(obj(KEYS.hero(0)), 0);
    let quads = 0;
    hero.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh) quads++; });
    expect(quads).toBe(1);
  });
});
