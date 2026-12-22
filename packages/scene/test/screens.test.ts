import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BgHeroSlot, BgStep } from '@hearthpulse/hpr';
import { fxEvents, neededEffects } from '../src/fx/index.ts';
import { sceneAt } from '../src/choreo.ts';
import { objectAt, outline } from '../src/hit.ts';
import { leaderPlace, project } from '../src/layout.ts';
import type { Obj } from '../src/model.ts';
import type { CardInfo } from '../src/snapshot.ts';
import type { ActorContext } from '../src/render/actors.ts';
import type { Kit, Part } from '../src/render/kit.ts';
import type { MatDef } from '../src/render/materials.ts';
import { Digits, TONES } from '../src/render/numbers.ts';
import { sectionKit, type SecInstance, type SecScene } from '../src/render/section.ts';
import { templatesOf } from '../src/render/needs.ts';
import { readPortraits } from '../src/render/portraits.ts';
import { neededTemplates, skinHero, StepScenes, textureUrls } from '../src/scene.ts';
import { cornerPoseInto, newCornerPose, ScreenActor } from '../src/screens/actors.ts';
import { eulerQuat, sample, type Clip, type ClipKey } from '../src/screens/clips.ts';
import { cornerClipFiles, loadCornerClips, SCREEN_ACTORS, SCREEN_SPELLS, screenKit, type CornerRig, type ScreenKit } from '../src/screens/kit.ts';
import { CONFIRM_AT, DISCOVER, HERO_ROW, PLACE_ROOT, PREVIEW, unproject, VIDEO_H, VIDEO_W } from '../src/screens/layout.ts';
import { heroRerolls, KEYS, placeOf, placementOf, previewObject, roleOf, screenProbes } from '../src/screens/objects.ts';
import { heroPickAt, rerollAt } from '../src/screens/choreo.ts';
import { minionTypesKey, textPicture, TEXT } from '../src/screens/text.ts';
import { DEITY_FLIP, SCREEN_MS } from '../src/screens/timings.ts';
import { ease } from '../src/easing.ts';
import { PAUSE, SPAWN_IN, VIDEO } from '../src/timings.ts';
import { fixtureReplay, replayOf, synthetic } from './fixtures.ts';

/** An object's pixel in the recording's 1920x1080 frame. */
const px = (o: Pick<Obj, 'x' | 'y' | 'z' | 'lift'>): [number, number] => project([o.x, o.y + o.lift, o.z], VIDEO_W, VIDEO_H);

/** The first moment (10 ms steps) the object is drawn, Infinity when never. */
function shownAt(steps: StepScenes, i: number, key: string): number {
  const tl = steps.timeline(i);
  for (let t = 0; t <= tl.duration; t += 10) if ((sceneAt(tl, t).objects[key]?.alpha ?? 0) > 0) return t;
  return Infinity;
}

describe('shader probes of the screens', () => {
  it('every probe stands for a role, keys unique (a probe without one warms nothing)', () => {
    const blank = (key: string, kind: Obj['kind'], at: readonly number[], scale: number): Obj => ({ ...obj(key), kind, x: at[0] ?? 0, y: at[1] ?? 0, z: at[2] ?? 0, scale });
    const probes = screenProbes(blank, [0, 0, 0]);
    for (const p of probes) expect(roleOf(p.key), p.key).not.toBeNull();
    expect(new Set(probes.map((p) => p.key)).size).toBe(probes.length);
    expect(probes.map((p) => roleOf(p.key))).toEqual(expect.arrayContaining(['endturn', 'sign', 'cbanner', 'chide', 'corners']));
  });
});

describe('shader warm-up of the screens', () => {
  it('every shader the probes\' actors use is on a mesh they draw, before any word\'s picture has loaded (review m12)', () => {
    const blank = (key: string, kind: Obj['kind'], at: readonly number[], scale: number): Obj => ({ ...obj(key), kind, x: at[0] ?? 0, y: at[1] ?? 0, z: at[2] ?? 0, scale });
    const ctx = actorContext(kitOf());
    // Every word has a picture, none loaded yet.
    ctx.text = () => ({ texture: new THREE.Texture(), size: [1, 0.2], box: [2, 0.4] });
    const used = new Set<string>();
    const drawn = new Set<string>();
    for (const p of screenProbes(blank, [0, 0, 0])) {
      const a = new ScreenActor(ctx);
      a.apply(p);
      a.root.traverse((ob) => { if (ob instanceof THREE.Mesh && ob.material instanceof THREE.ShaderMaterial) used.add(ob.material.fragmentShader); });
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && ob.material instanceof THREE.ShaderMaterial) drawn.add(ob.material.fragmentShader); });
    }
    expect(used.size).toBeGreaterThan(0);
    for (const frag of used) expect(drawn.has(frag), frag.slice(0, 80)).toBe(true);
  });
});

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

  it('the picked hero has the armor the file shows; without cards.json the others no shield, never an empty one', () => {
    const [a, b] = [s.objects[KEYS.hero(0)] as Obj, s.objects[KEYS.hero(1)] as Obj];
    expect([a.cardId, b.cardId]).toEqual(['BG22_HERO_305', 'TB_BaconShop_HERO_01']);
    expect([a.used, b.used]).toEqual([false, true]);
    expect([a.armor, b.armor]).toEqual([0, 10]);
    expect([a.tier, b.tier]).toEqual([1, 1]);
    expect(s.objects[KEYS.confirm]?.used).toBe(true);
  });

  it("the banner's purple haze from its coming in until it is gone after Confirm (P2k hero.choice.banner.motes; 0:02-7.7)", () => {
    const motes = (i: number) => fxEvents(steps.timeline(i), steps.replay.steps[i] as BgStep, i).filter((e) => e.effect === 'hero.choice.banner.motes');
    const [m] = motes(0);
    const banner = s.objects[KEYS.banner] as Obj;
    const d = steps.timeline(0).duration;
    expect([m?.key, m?.start, m?.until, m?.stopAt]).toEqual([KEYS.banner, 0, d + SCREEN_MS.heroOut, (d + SCREEN_MS.heroOut) / 1000]);
    // At the banner's place and size: its root's own 1.75 is the effect's.
    expect(m?.place.at).toEqual([banner.x, banner.y, banner.z]);
    expect(m?.place.scale).toBeCloseTo(banner.scale / 1.75, 9);
    for (let i = 1; i < steps.count; i++) expect(motes(i)).toEqual([]);
    expect(neededEffects(steps.replay).has('hero.choice.banner.motes')).toBe(true);
  });
  it('without a pick in the file Confirm stays grey, no hero glows, Reroll stays', () => {
    const first = new StepScenes(synthetic(['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'T 1 10'])).snapshot(0);
    expect(first.objects[KEYS.confirm]?.used).toBe(false);
    const heroes = Object.values(first.objects).filter((o) => roleOf(o.key) === 'hero');
    expect(heroes.map((o) => [o.used, o.armor, o.tier])).toEqual([[false, 0, 0], [false, 0, 0]]);
  });

  it("the banner carries the lobby's minion types (the header's `summary.tribes`) as its words, no card (P4i, review m3)", () => {
    const lines = ['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'T 1 10'];
    const banner = (tribes?: string[] | null): Obj | undefined => {
      const replay = synthetic(lines);
      if (tribes !== undefined) replay.header.summary = { ...replay.header.summary, tribes };
      return new StepScenes(replay).snapshot(0).objects[KEYS.banner];
    };
    const five = banner(['UNDEAD', 'ABERRATION', 'QUILBOAR', 'DEMON', 'ELEMENTAL']);
    expect(five?.words).toBe('heroChoice.minionTypes.ABERRATION,DEMON,ELEMENTAL,QUILBOAR,UNDEAD');
    // Nothing under the cursor there, however many types: the banner is no card (`cardAt` of the contract).
    for (const o of [five, banner(['BEAST'])]) {
      if (!o) throw new Error('no banner');
      expect(o.cardId).toBe('');
      const [l, t, r, b] = outline(o, VIDEO_W, VIDEO_H);
      expect(objectAt([o], (l + r) / 2, (t + b) / 2, VIDEO_W, VIDEO_H)).toBeNull();
    }
    for (const none of [[], null, undefined]) expect(banner(none)?.words ?? '').toBe('');
  });

  it('the key of the minion types: upper case, once each, in ordinal order, whatever the file has (review P4i m4)', () => {
    expect(minionTypesKey(['undead', 'Aberration', 'DEMON', 'DEMON'])).toBe('heroChoice.minionTypes.ABERRATION,DEMON,UNDEAD');
    expect(minionTypesKey(['NAGA', 'MECHANICAL', 'MURLOC'])).toBe('heroChoice.minionTypes.MECHANICAL,MURLOC,NAGA');
    // A key the scene does not know keeps its place: the pack has no picture of it, so no line.
    expect(minionTypesKey(['ZEBRA', 'BEAST'])).toBe('heroChoice.minionTypes.BEAST,ZEBRA');
    for (const none of [[], null, undefined, ['BEAST', ''], ['BEAST,DEMON'], ['BEAST ']]) expect(minionTypesKey(none)).toBe('');
  });

  it("every offered hero's armor from cards.json, the file's own for the hero it shows (P4i; recording 0:02: 12 20 15 18)", () => {
    const info = (armor?: number): CardInfo => ({ attack: 0, health: 30, golden: null, mechanics: [], ...(armor === undefined ? {} : { armor }) });
    const cards = { BG22_HERO_305: info(18), TB_BaconShop_HERO_01: info(5), BG_NO_ARMOR: info(0), BG_UNKNOWN: info() };
    const replay = synthetic(['C HERO - BG22_HERO_305,TB_BaconShop_HERO_01,BG_NO_ARMOR,BG_UNKNOWN', 'c TB_BaconShop_HERO_01',
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO ARMOR=10 HEALTH=30', 'T 1 10']);
    const first = new StepScenes(replay, cards).snapshot(0);
    expect([0, 1, 2, 3].map((i) => first.objects[KEYS.hero(i)]?.armor)).toEqual([18, 10, 0, 0]);
    // Shown from the start, before the pick (the game shows every hero's armor while choosing).
    const tl = new StepScenes(replay, cards).timeline(0);
    expect(sceneAt(tl, 1).objects[KEYS.hero(0)]?.armor).toBe(18);
  });

  it('nothing of the pick shows before it: then the glow, empty Reroll plates and the blue Confirm', () => {
    const tl = steps.timeline(0);
    const before = sceneAt(tl, SCREEN_MS.heroPick - 1);
    for (const i of [0, 1]) expect([before.objects[KEYS.hero(i)]?.used, before.objects[KEYS.hero(i)]?.tier]).toEqual([false, 0]);
    expect(before.objects[KEYS.confirm]?.used).toBe(false);
    expect(sceneAt(tl, SCREEN_MS.heroIn / 2).objects[KEYS.banner]?.alpha).toBeLessThan(1);
    const after = sceneAt(tl, SCREEN_MS.heroPick);
    expect([after.objects[KEYS.hero(1)]?.used, after.objects[KEYS.hero(1)]?.armor, after.objects[KEYS.hero(0)]?.tier]).toEqual([true, 10, 1]);
    expect(after.objects[KEYS.confirm]?.used).toBe(true);
  });

  it('confirmed: the others go within 0.15 s, the picked card is our hero at 7.8 s, held in the middle to 8.9, then down into its socket as the table lights up (QA P4h Q2)', () => {
    const tl = steps.timeline(1);
    const early = sceneAt(tl, SCREEN_MS.heroOut);
    expect(early.objects[KEYS.hero(0)]).toBeUndefined();
    expect(early.objects[KEYS.banner]).toBeUndefined();
    const hero = Object.values(steps.snapshot(1).objects).find((o) => o.kind === 'hero' && o.side === 'L') as Obj;
    const { swap, light } = SCREEN_MS.intro;
    // The picked card until the swap, then our hero.
    expect(sceneAt(tl, swap - 1).objects[KEYS.hero(1)]?.alpha).toBe(1);
    expect(sceneAt(tl, swap - 1).objects[hero.key]?.alpha).toBe(0);
    // It starts where the picked card stands (7.8 s) and is down as the clip's fall is (8.27 s).
    const card = steps.snapshot(0).objects[KEYS.hero(1)] as Obj;
    const falling = sceneAt(tl, swap).objects[hero.key] as Obj;
    expect(falling.alpha).toBe(1);
    expect([falling.x, falling.z, falling.y + falling.lift].map((v) => +v.toFixed(4))).toEqual([card.x, card.z, card.y].map((v) => +v.toFixed(4)));
    // Bright in the dark once down (the dim leaves its socket clear), not before: the empty socket stays dark.
    expect(sceneAt(tl, swap).objects[KEYS.dim]?.used).toBe(false);
    // Shown in the middle of the screen (8.27 s), a little further at 8.6 and held there in the dark to 8.9 (frames
    // 516-534); the recording is cut after that: down in its socket from the light as the clip falls, upright.
    const { show, drift } = SCREEN_MS.intro;
    const middle = sceneAt(tl, swap + show).objects[hero.key] as Obj;
    const [mx] = project([middle.x, middle.y + middle.lift, middle.z], VIDEO_W, VIDEO_H);
    expect(mx).toBeCloseTo(860, 0);
    const held = (t: number): number[] => {
      const o = sceneAt(tl, t).objects[hero.key] as Obj;
      return [o.x, o.z, o.lift, o.tilt, o.roll].map((v) => +v.toFixed(5));
    };
    expect(held(swap + show + drift)).toEqual(held(light));
    expect(project([sceneAt(tl, light).objects[hero.key]?.x ?? 0, (middle.y + middle.lift), sceneAt(tl, light).objects[hero.key]?.z ?? 0], VIDEO_W, VIDEO_H)[0]).toBeCloseTo(943, 0);
    const down = light;
    expect(held(down + 100)).not.toEqual(held(light));
    const landed = sceneAt(tl, down + 467).objects[hero.key] as Obj;
    expect(Math.hypot(landed.x - hero.x, landed.z - hero.z)).toBeLessThan(0.05);
    expect(landed.tilt).toBe(0);
    expect([landed.x, landed.z, landed.lift]).toEqual([hero.x, hero.z, 0]);
    // The turn is over with Bob's row: its flags 0.8 s after it shows (QA P4h Q1), not long after the hero is down.
    const offers = Object.values(sceneAt(tl, tl.duration).objects).filter((o) => o.side === 'B' && (o.kind === 'minion' || o.kind === 'spell')).length;
    expect(tl.duration).toBe(light + VIDEO.boardTurn + VIDEO.rowAppear + (offers - 1) * VIDEO.rowStagger + SPAWN_IN.flag + PAUSE);
    expect(sceneAt(tl, light - 1).objects[KEYS.dim]?.alpha).toBe(1);
    expect(sceneAt(tl, light + SCREEN_MS.intro.fade).objects[KEYS.dim]).toBeUndefined();
    expect(Object.keys(sceneAt(tl, tl.duration).objects).some((k) => k.startsWith('screen:'))).toBe(false);
  });
});

/** The example of Hearthpulse's docs/match-replay.md (2026-12-08 game 1): slot 2 rerolled, slot 3 picked; 1 and 4 locked. */
const REROLL_LINES = [
  'H 1 BG36_HERO_105 1 0 1', 'H 2 TB_BaconShop_HERO_39_SKIN_F 1 0 0', 'H 3 BG20_HERO_201_SKIN_B 1 0 0', 'H 4 BG31_HERO_802 1 0 1',
  'H 1 BG36_HERO_105 1 1 1', 'H 2 TB_BaconShop_HERO_55_SKIN_E 0 1 0', 'H 3 BG20_HERO_201_SKIN_B 1 1 0', 'H 4 BG31_HERO_802 1 1 1',
  'C HERO - BG36_HERO_105,TB_BaconShop_HERO_55_SKIN_E,BG20_HERO_201_SKIN_B,BG31_HERO_802', 'c BG20_HERO_201_SKIN_B',
  'E 1 L PLAY 0 BG20_HERO_201_SKIN_B HERO HEALTH=30', 'T 1 10',
];
const NO_H = REROLL_LINES.filter((l) => !l.startsWith('H '));

describe('the hero choice\'s reroll tokens by the file\'s H lines (P1b; recording 3.27-3.75)', () => {
  const info = (armor: number): CardInfo => ({ attack: 0, health: 30, golden: null, mechanics: [], armor });
  const cards = { BG36_HERO_105: info(12), TB_BaconShop_HERO_39_SKIN_F: info(18), TB_BaconShop_HERO_55_SKIN_E: info(10), BG20_HERO_201_SKIN_B: info(15), BG31_HERO_802: info(20) };
  const steps = new StepScenes(synthetic(REROLL_LINES), cards);
  const s = steps.snapshot(0);
  const hero = (st: { objects: Record<string, Obj> }, i: number): Obj => st.objects[KEYS.hero(i)] as Obj;

  it('the plan of the lines: the offer before the reroll, the pick\'s options last; null when they do not describe the choice', () => {
    const replay = synthetic(REROLL_LINES);
    const lines = replay.steps[0]?.changes.filter((c) => c.kind === 'heroSlot') ?? [];
    const options = replay.steps[0]?.frame.choice?.options ?? [];
    const plan = heroRerolls(options, lines);
    expect(plan?.before.map((b) => b.map((l) => [l.cardId, l.price, l.left, l.locked]))).toEqual([
      [['BG36_HERO_105', 0, 1, true]], [['TB_BaconShop_HERO_39_SKIN_F', 0, 1, false]], [['BG20_HERO_201_SKIN_B', 0, 1, false]], [['BG31_HERO_802', 0, 1, true]],
    ]);
    expect(plan?.last.map((l) => [l.cardId, l.price, l.left, l.locked])).toEqual([
      ['BG36_HERO_105', 1, 1, true], ['TB_BaconShop_HERO_55_SKIN_E', 1, 0, false], ['BG20_HERO_201_SKIN_B', 1, 1, false], ['BG31_HERO_802', 1, 1, true],
    ]);
    // Only the offer: no reroll, the slots as offered.
    expect(heroRerolls(options.map((o, i) => (i === 1 ? 'TB_BaconShop_HERO_39_SKIN_F' : o)), lines.slice(0, 4))?.before.every((b) => b.length === 0)).toBe(true);
    // Two rerolls of one slot whose price stays (a slot written again closes a reroll), and one of another slot.
    const two = heroRerolls(['A2', 'B1'], [
      { kind: 'heroSlot', slot: 1, cardId: 'A0', left: 2, price: 0, locked: false }, { kind: 'heroSlot', slot: 2, cardId: 'B0', left: 2, price: 0, locked: false },
      { kind: 'heroSlot', slot: 1, cardId: 'A1', left: 1, price: 0, locked: false }, { kind: 'heroSlot', slot: 2, cardId: 'B1', left: 1, price: 0, locked: false },
      { kind: 'heroSlot', slot: 1, cardId: 'A2', left: 0, price: 0, locked: false },
    ]);
    expect(two?.before.map((b) => b.map((l) => l.cardId))).toEqual([['A0', 'A1', 'A1'], ['B0', 'B0', 'B1']]);
    expect(heroRerolls(options, [])).toBeNull();
    expect(heroRerolls(options, lines.slice(0, 3))).toBeNull();
    expect(heroRerolls(options, lines.slice(0, 4))).toBeNull();
  });

  it('the snapshot at the pick: the number 1 on every token, the rerolled slot\'s plate empty, two heroes locked, the slots before as history', () => {
    expect([0, 1, 2, 3].map((i) => [hero(s, i).cardId, hero(s, i).armor, hero(s, i).attack, hero(s, i).health, hero(s, i).rank])).toEqual([
      ['BG36_HERO_105', 12, 1, 1, 1], ['TB_BaconShop_HERO_55_SKIN_E', 10, 1, 0, 0], ['BG20_HERO_201_SKIN_B', 30, 1, 1, 0], ['BG31_HERO_802', 20, 1, 1, 1],
    ].map(([id, armor, ...rest]) => [id, id === 'BG20_HERO_201_SKIN_B' ? 0 : armor, ...rest]));
    expect(hero(s, 1).history).toEqual([{ cardId: 'TB_BaconShop_HERO_39_SKIN_F', armor: 18, price: 0, left: 1, locked: false }]);
    expect(hero(s, 0).history).toEqual([{ cardId: 'BG36_HERO_105', armor: 12, price: 0, left: 1, locked: true }]);
  });

  it('without H lines, as before: the free reroll\'s 0 on every token, no lock, no history', () => {
    const plain = new StepScenes(synthetic(NO_H), cards).snapshot(0);
    for (const i of [0, 1, 2, 3]) expect([hero(plain, i).attack, hero(plain, i).health, hero(plain, i).rank, hero(plain, i).history]).toEqual([0, 1, 0, undefined]);
    // H lines that end on other heroes than the options are left out the same way.
    const wrong = REROLL_LINES.map((l) => (l === 'H 2 TB_BaconShop_HERO_55_SKIN_E 0 1 0' ? 'H 2 TB_BaconShop_HERO_99 0 1 0' : l));
    const off = new StepScenes(synthetic(wrong), cards).snapshot(0);
    for (const i of [0, 1, 2, 3]) expect([hero(off, i).attack, hero(off, i).health, hero(off, i).rank, hero(off, i).history]).toEqual([0, 1, 0, undefined]);
  });

  it('the step: the offer, then at the swap the new hero and every token\'s 1; the plate empty a moment before; the pick after it', () => {
    const tl = steps.timeline(0);
    const swap = rerollAt(0) + SCREEN_MS.reroll.swap;
    const before = sceneAt(tl, swap - 1);
    expect([hero(before, 1).cardId, hero(before, 1).armor]).toEqual(['TB_BaconShop_HERO_39_SKIN_F', 18]);
    expect([0, 1, 2, 3].map((i) => hero(before, i).attack)).toEqual([0, 0, 0, 0]);
    expect(hero(sceneAt(tl, rerollAt(0) + SCREEN_MS.reroll.plate - 1), 1).health).toBe(1);
    expect(hero(sceneAt(tl, rerollAt(0) + SCREEN_MS.reroll.plate), 1).health).toBe(0);
    const after = sceneAt(tl, swap);
    expect([hero(after, 1).cardId, hero(after, 1).armor]).toEqual(['TB_BaconShop_HERO_55_SKIN_E', 10]);
    expect([0, 1, 2, 3].map((i) => hero(after, i).flash)).toEqual([0, 1, 0, 0]);
    expect(hero(sceneAt(tl, rerollAt(0)), 1).flash).toBe(0);
    expect(hero(sceneAt(tl, swap + 80), 1).flash).toBeGreaterThan(0);
    expect(hero(sceneAt(tl, heroPickAt(1)), 1).flash).toBe(0);
    expect([0, 1, 2, 3].map((i) => hero(after, i).attack)).toEqual([1, 1, 1, 1]);
    expect([0, 1, 2, 3].map((i) => hero(after, i).health)).toEqual([1, 0, 1, 1]);
    // Locked from the start (the offer's lock).
    expect([0, 1, 2, 3].map((i) => hero(sceneAt(tl, 0), i).rank)).toEqual([1, 0, 0, 1]);
    // Nothing of the pick before it; the pick waits for the reroll.
    const pick = heroPickAt(1);
    expect(pick).toBeGreaterThan(swap);
    expect(hero(sceneAt(tl, pick - 1), 2).used).toBe(false);
    expect(hero(sceneAt(tl, pick), 2).used).toBe(true);
    expect(sceneAt(tl, pick - 1).objects[KEYS.confirm]?.used).toBe(false);
    expect(sceneAt(tl, pick).objects[KEYS.confirm]?.used).toBe(true);
    // The step ends on its snapshot; without H lines it is as long as before.
    const end = sceneAt(tl, tl.duration);
    for (const i of [0, 1, 2, 3]) expect(end.objects[KEYS.hero(i)]).toEqual(s.objects[KEYS.hero(i)]);
    expect(new StepScenes(synthetic(NO_H), cards).timeline(0).duration).toBe(new StepScenes(synthetic(['C HERO - BG36_HERO_105,TB_BaconShop_HERO_55_SKIN_E,BG20_HERO_201_SKIN_B,BG31_HERO_802', 'c BG20_HERO_201_SKIN_B', 'E 1 L PLAY 0 BG20_HERO_201_SKIN_B HERO HEALTH=30', 'T 1 10']), cards).timeline(0).duration);
    expect(heroPickAt(0)).toBe(SCREEN_MS.heroPick);
  });

  it('review P4k m3: a slot past the heroes leaves the plan as it is; an offer of 3 of 4 slots is no plan, no exception', () => {
    const replay = synthetic(REROLL_LINES);
    const lines = (replay.steps[0]?.changes.filter((c) => c.kind === 'heroSlot') ?? []);
    const options = replay.steps[0]?.frame.choice?.options ?? [];
    const plan = heroRerolls(options, lines);
    expect(heroRerolls(options, [...lines.slice(0, 4), { kind: 'heroSlot', slot: 5, cardId: 'X', left: 1, price: 0, locked: false }, ...lines.slice(4)])).toEqual(plan);
    // Three slots offered whose heroes are the options': the fourth is missing.
    const three = lines.slice(0, 3).map((l, i) => ({ ...l, cardId: options[i] as string }));
    expect(() => heroRerolls(options, three)).not.toThrow();
    expect(heroRerolls(options, three)).toBeNull();
  });

  it('review P4k m3: the pick waits for the second reroll of a step with two', () => {
    const two = [
      'H 1 A0 2 0 0', 'H 2 B0 2 0 0', 'H 1 A1 1 1 0', 'H 2 B0 2 1 0', 'H 1 A2 0 2 0', 'H 2 B0 2 2 0',
      'C HERO - A2,B0', 'c B0', 'E 1 L PLAY 0 B0 HERO HEALTH=30', 'T 1 10',
    ];
    const tl = new StepScenes(synthetic(two)).timeline(0);
    const second = rerollAt(1) + SCREEN_MS.reroll.swap;
    expect(heroPickAt(2)).toBeGreaterThan(second);
    expect(hero(sceneAt(tl, second - 1), 0).cardId).toBe('A1');
    expect(hero(sceneAt(tl, second), 0).cardId).toBe('A2');
    expect(hero(sceneAt(tl, heroPickAt(2) - 1), 1).used).toBe(false);
    expect(hero(sceneAt(tl, heroPickAt(2)), 1).used).toBe(true);
  });

  it('review P4k m1: a stream of rerolls past the ceiling or not lowering the rerolls left is no plan: the step as without H', () => {
    const offer = Array.from({ length: 16 }, (_, i) => `H ${String(i + 1)} S${String(i)} 1 0 0`);
    const options = Array.from({ length: 16 }, (_, i) => `S${String(i)}`);
    const choice = [`C HERO - ${options.join(',')}`, 'c S0', 'E 1 L PLAY 0 S0 HERO HEALTH=30', 'T 1 10'];
    // Slot 1 turned back and forth 1000 times (each line a "reroll" of the other hero), as review m1's hostile file.
    const stream = Array.from({ length: 1000 }, (_, k) => `H 1 ${k % 2 === 0 ? 'X' : 'S0'} 1 0 0`);
    const hostile = new StepScenes(synthetic([...offer, ...stream, ...choice]));
    const plain = new StepScenes(synthetic(choice));
    expect(hostile.timeline(0).duration).toBe(plain.timeline(0).duration);
    expect(hostile.snapshot(0).objects[KEYS.hero(0)]?.history).toBeUndefined();
    // The fold keeps 16 x 18 H lines of a step at most.
    expect(hostile.replay.steps[0]?.changes.filter((c) => c.kind === 'heroSlot')).toHaveLength(16 * 18);
    // A reroll that does not lower its slot's rerolls left, and 17 rerolls of 17 left: no plan either.
    const lines = (l: readonly string[]): BgHeroSlot[] => (synthetic([...l, ...choice]).steps[0]?.changes.filter((c) => c.kind === 'heroSlot') ?? []);
    expect(heroRerolls(options, lines([...offer, 'H 1 X 1 1 0', 'H 1 S0 0 1 0']))).toBeNull();
    expect(heroRerolls(options, lines([...offer, 'H 1 X 0 1 0', 'H 1 S0 0 1 0']))).toBeNull();
    // 18 rerolls of slot 1 (99 left), ending on its offered hero: past the 16; 16 of them are a plan.
    const many = [...offer.map((l) => l.replace(/ 1 0 0$/, ' 99 0 0')), ...Array.from({ length: 18 }, (_, k) => `H 1 ${k % 2 === 0 ? 'X' : 'S0'} ${String(98 - k)} 1 0`)];
    expect(heroRerolls(options, lines(many))).toBeNull();
    expect(heroRerolls(options, lines(many.slice(0, -2)))?.before[0]).toHaveLength(16);
    // More lines than the offer, 16 rewrites of every slot and the pick, even without a reroll: no plan.
    const four = options.slice(0, 4);
    const prices = Array.from({ length: 4 * 18 }, (_, k) => `H ${String((k % 4) + 1)} S${String(k % 4)} 1 ${String(k % 3)} 0`);
    expect(heroRerolls(four, lines([...offer.slice(0, 4), ...prices.slice(0, -4)]))).not.toBeNull();
    expect(heroRerolls(four, lines([...offer.slice(0, 4), ...prices]))).toBeNull();
  });

  it('the hero a reroll turned away is preloaded with the step\'s textures', () => {
    const pack = { base: 'http://localhost/a/', artPattern: 'art/{cardId}.webp', artAlias: {}, artMissing: new Set<string>(), renders: null };
    const urls = textureUrls(s, pack, (id) => id, 'ru');
    expect(urls.some((u) => u.includes('TB_BaconShop_HERO_39_SKIN_F'))).toBe(true);
    expect(urls.some((u) => u.includes('TB_BaconShop_HERO_55_SKIN_E'))).toBe(true);
  });
});

describe("the Deity's medallion over the heroes (header deityDbfId, P1b; recording 9.3-900 s, 858, 880.6)", () => {
  const lines = [
    'C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'c TB_BaconShop_HERO_01', 'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10',
    'E 3 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=1 TECH_LEVEL=1', 'F 1 40', 'E 9 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
    'E 10 O PLAY 1 BGS_004 MINION ATK=1 HEALTH=1', 'f WIN 0 0', 'T 2 70',
  ];
  const game = (deity: number | null): StepScenes => {
    const header = { kind: 'battlegrounds', summary: { mode: 'Battlegrounds', ...(deity === null ? {} : { deityDbfId: deity }) }, truncated: false, events: lines.length };
    return new StepScenes(replayOf(['HPR4', JSON.stringify(header), ...lines].join('\n') + '\n'));
  };
  const L = KEYS.deity('L');
  const O = KEYS.deity('O');
  const at = (steps: StepScenes, i: number): [boolean, boolean] => [L in steps.snapshot(i).objects, O in steps.snapshot(i).objects];

  it("over our hero from the first turn on, over the opponent's in a combat only, never on the hero choice or over Bob", () => {
    const steps = game(132532);
    const kinds = steps.replay.steps.map((s) => s.frame.kind);
    expect(kinds).toEqual(['Choice', 'TurnStart', 'CombatStart', 'CombatEnd', 'TurnStart']);
    expect(kinds.map((_, i) => at(steps, i))).toEqual([[false, false], [true, false], [true, true], [true, true], [true, false]]);
    // At the client's secret zones (P2i): within 5 px of the recording's medallions.
    const [lx, ly] = px(steps.snapshot(2).objects[L] as Obj);
    const [ox, oy] = px(steps.snapshot(2).objects[O] as Obj);
    expect([Math.abs(lx - 958), Math.abs(ly - 720), Math.abs(ox - 960), Math.abs(oy - 118)].every((d) => d < 6)).toBe(true);
    // No card under the cursor there.
    expect(objectAt([steps.snapshot(2).objects[L] as Obj], lx, ly, VIDEO_W, VIDEO_H)).toBeNull();
  });

  it("without the header's Deity (an older file, a lobby without one) none, as before", () => {
    const steps = game(null);
    for (let i = 0; i < steps.count; i++) expect(at(steps, i)).toEqual([false, false]);
  });

  it("ours comes as the table lights up after the hero choice: faint at +300, whole at +400 (9.2 -> 9.3)", () => {
    const tl = game(130610).timeline(1);
    const { light } = SCREEN_MS.intro;
    expect(sceneAt(tl, light + SCREEN_MS.deityIn.after - 1).objects[L]?.alpha).toBe(0);
    expect(sceneAt(tl, light + SCREEN_MS.deityIn.after + SCREEN_MS.deityIn.fade).objects[L]?.alpha).toBe(1);
  });

  it("its probe warms its parts and its digits up (review P4k m3)", () => {
    const blank = (key: string, kind: Obj['kind'], at: readonly number[], scale: number): Obj => ({ ...obj(key), kind, x: at[0] ?? 0, y: at[1] ?? 0, z: at[2] ?? 0, scale });
    const probe = screenProbes(blank, [0, 0, 0]).find((p) => roleOf(p.key) === 'deity');
    expect(probe).toMatchObject({ used: true, splat: 1, attack: 2, health: 3 });
  });

  it("drawn by the pack's actor, nothing without it", () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(L));
    expect(visibleMeshes(a)).toEqual(['Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh']);
    const k = kitOf();
    k.deity = null;
    const none = new ScreenActor(actorContext(k));
    none.apply(obj(L));
    expect(visibleMeshes(none)).toEqual([]);
  });
});

describe("the Deity's medallion by the file's sigil (P1c; recording 156-166, 198.9-200, 852-872)", () => {
  const OURS = 'E 3 L SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1';
  const THEIRS = 'E 12 O SECRET 0 BG_OldGod SPELL BACON_DEITY_SIGIL=1 BACON_EVOLUTION_CARD_ID=132532 QUEST_PROGRESS_TOTAL=4 TAG_SCRIPT_DATA_NUM_2=1 TAG_SCRIPT_DATA_NUM_3=1';
  // The lines of the owner's game of 2026-12-08 (4dd2ae820403, written by the app with P1c): turn 1 with our sigil, a
  // combat with the opponent's, the next turn; `extra` goes into the combat after its attack.
  const lines = (extra: readonly string[] = [], combat2 = true): string[] => [
    'C HERO - BG22_HERO_305,TB_BaconShop_HERO_01', 'c TB_BaconShop_HERO_01', 'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
    'T 1 34', OURS, 'V 3 QUEST_PROGRESS_TOTAL 4', 'E 4 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=1 TECH_LEVEL=1',
    'F 1 82', 'X 4', 'E 8 O PLAY 0 BG32_HERO_002 HERO ARMOR=16 HEALTH=30', 'E 9 O PLAY 0 BG32_HERO_002p HERO_POWER', THEIRS,
    'V 12 QUEST_PROGRESS 0', 'E 11 O PLAY 1 BG33_886 MINION ATK=2 HEALTH=3 TECH_LEVEL=1', 'M ATTACK 11 -', 'V 11 DAMAGE 1',
    ...extra, 'f WIN 0 2', 'X 12', 'X 11', 'X 9', 'X 8', 'T 2 82', 'V 3 EXHAUSTED 0',
    'E 13 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=1 TECH_LEVEL=1',
    // The next combat's opponent has no sigil (P1c: not every lobby, and here not every player).
    ...(combat2 ? ['F 2 120', 'X 13', 'E 20 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 21 O PLAY 1 BGS_004 MINION ATK=1 HEALTH=1', 'f TIE 0 0', 'X 21', 'X 20', 'T 3 150'] : []),
  ];
  const game = (extra: readonly string[] = [], deity: number | null = 132532): StepScenes => {
    const events = lines(extra);
    const header = { kind: 'battlegrounds', summary: { mode: 'Battlegrounds', ...(deity === null ? {} : { deityDbfId: deity }) }, truncated: false, events: events.length };
    return new StepScenes(replayOf(['HPR4', JSON.stringify(header), ...events].join('\n') + '\n'));
  };
  const L = KEYS.deity('L');
  const O = KEYS.deity('O');
  const kinds = (steps: StepScenes): string[] => steps.replay.steps.map((s) => s.frame.kind);
  const at = (steps: StepScenes, i: number): [boolean, boolean] => [L in steps.snapshot(i).objects, O in steps.snapshot(i).objects];

  it('only where the file has a sigil: ours from its E line, the opponent’s in its combat, none for an opponent without one', () => {
    const steps = game();
    expect(kinds(steps)).toEqual(['Choice', 'TurnStart', 'CombatStart', 'Attack', 'CombatEnd', 'TurnStart', 'CombatStart', 'CombatEnd', 'TurnStart']);
    expect(kinds(steps).map((_, i) => at(steps, i))).toEqual([
      [false, false], [true, false], [true, true], [true, true], [true, true], [true, false], [true, false], [true, false], [true, false],
    ]);
    // A file without sigil lines keeps the header's Deity: the second opponent gets one then (an older file).
    const plain = lines().filter((l) => !l.includes('BG_OldGod') && !/^V (3|12) /.test(l) && l !== 'X 12');
    const old = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 132532 }, events: plain.length }), ...plain].join('\n') + '\n'));
    expect(at(old, 6)).toEqual([true, true]);
  });

  it('the sigil without the header’s Deity is drawn, and our sigil is no trinket (no card of it on the table)', () => {
    const steps = game([], null);
    expect(at(steps, 2)).toEqual([true, true]);
    for (let i = 0; i < steps.count; i++) {
      const cards = Object.values(steps.snapshot(i).objects).filter((o) => o.cardId === 'BG_OldGod' || o.id === 3 || o.id === 12);
      expect(cards).toEqual([]);
    }
  });

  it('light with no number at rest; its progress and total in `attack` / `health`', () => {
    const steps = game(['V 12 QUEST_PROGRESS 1']);
    const o = steps.snapshot(3).objects[O] as Obj;
    expect([o.used, o.roll, o.attack, o.health, o.splat]).toEqual([false, 0, 1, 4, 0]);
    const ours = steps.snapshot(1).objects[L] as Obj;
    expect([ours.used, ours.roll, ours.attack, ours.health]).toEqual([false, 0, 0, 4]);
  });

  it('the progress pops up as the FSM grows it and goes as its HideText shrinks it, on into the next step, gone in every snapshot', () => {
    // As in the owner's game (step 28): the sigil's own block comes with a trigger's step.
    const steps = game(['M TRIGGER 11', 'V 12 QUEST_PROGRESS 1']);
    expect(kinds(steps)[4]).toBe('Trigger');
    const tl = steps.timeline(4);
    const { grow, hideAt, hide, off, lead } = SCREEN_MS.deityProgress;
    const show = off - lead;
    expect(sceneAt(tl, 0).objects[O]?.splat).toBe(1);
    // Its size (1 + hurt): ShowText's easeOutElastic over 0.4 s from lead ms before the step (P2k), against
    // 198.87-198.98 (P4m, QA P4l Q4): 0.48x as it shows, 1.35x at +33..+50, about 1 from +67.
    const size = (t: number): number => +(1 + (sceneAt(tl, t).objects[O]?.hurt ?? 0)).toFixed(3);
    expect([0, 33, 50, 67, 200].map(size)).toEqual([0, 33, 50, 67, 200].map((t) => +ease('outElastic', (t + lead) / grow).toFixed(3)));
    expect(size(0)).toBeCloseTo(0.53, 2);
    expect(size(33)).toBeCloseTo(1.36, 2);
    expect(size(tl.duration)).toBe(1);
    // HideText, played on in the next step: whole to 1.15 s of the FSM, half way down at 1.25 s, nothing at 1.35 s.
    const next = steps.chained(5);
    const later = (t: number): number => +(1 + (sceneAt(next, t - tl.duration).objects[O]?.hurt ?? 0)).toFixed(3);
    expect(later(hideAt - lead - 1)).toBe(1);
    expect(later(hideAt - lead + hide / 2)).toBeCloseTo(1 - ease('outQuad', 0.5), 3);
    expect(later(hideAt - lead + hide + 1)).toBe(0);
    expect(sceneAt(tl, 10).objects[O]?.attack).toBe(1);
    // The step does not wait for it (lane tail): its end is its snapshot, the next step plays the rest on, at most to
    // its own end (switched off at 1.55 s of the FSM, or there).
    expect(tl.duration).toBeLessThan(show);
    expect(sceneAt(tl, tl.duration).objects[O]?.splat).toBe(0);
    expect(tl.duration).toBe(game(['M TRIGGER 11']).timeline(4).duration);
    expect(sceneAt(next, hideAt - lead + hide - tl.duration).objects[O]?.splat).toBe(1);
    const off0 = Math.min(show - tl.duration, next.duration);
    expect(sceneAt(next, off0 - 1).objects[O]?.splat).toBe(1);
    expect(sceneAt(next, next.duration).objects[O]?.splat).toBe(0);
    // No pop where it does not rise (the reveal at 0, the reset).
    expect(steps.timeline(2).tracks.some((t) => t.key === O && t.prop === 'splat')).toBe(false);
  });

  it("each trigger of the sigil flashes FX_StarBurst under its number from the FSM's start (P2k hero.deity.action)", () => {
    const steps = game(['M TRIGGER 11', 'V 12 QUEST_PROGRESS 1']);
    const flashes = (s: StepScenes, i: number): [string, number][] =>
      fxEvents(s.timeline(i), s.replay.steps[i] as BgStep, i).filter((e) => e.effect === 'hero.deity.action').map((e) => [e.key, e.start]);
    expect(flashes(steps, 4)).toEqual([[O, -SCREEN_MS.deityProgress.lead]]);
    for (let i = 0; i < steps.count; i++) if (i !== 4) expect(flashes(steps, i), String(i)).toEqual([]);
    expect(neededEffects(steps.replay).has('hero.deity.action')).toBe(true);
    // The Deity waking (the last trigger) flashes it too.
    const woke = game(['V 3 QUEST_PROGRESS 4', 'V 3 EXHAUSTED 1']);
    const all = Array.from({ length: woke.count }, (_, i) => flashes(woke, i)).flat();
    expect(all.filter(([k]) => k === L)).toHaveLength(1);
    // A lobby without the sigil needs none.
    const plain = lines().filter((l) => !l.includes('BG_OldGod') && !/^V (3|12) /.test(l) && l !== 'X 12');
    const old = replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 132532 }, events: plain.length }), ...plain].join('\n') + '\n');
    expect(neededEffects(old).has('hero.deity.action')).toBe(false);
  });

  it("waking, FX_StarBurst goes over with the medallion: to its side, then over the dark face (HeroPower_Used, P4q)", () => {
    const woke = game(['V 3 QUEST_PROGRESS 4', 'V 3 EXHAUSTED 1']);
    const events = Array.from({ length: woke.count }, (_, i) => fxEvents(woke.timeline(i), woke.replay.steps[i] as BgStep, i))
      .flat().filter((e) => e.effect === 'hero.deity.action' && e.key === L);
    expect(events).toHaveLength(1);
    const e = events[0] as (typeof events)[number];
    expect(e.place.fit).toBeLessThan(1);
    const motion = e.motion?.(0, {} as never, []);
    expect(motion).toBeTruthy();
    const at = (s: number): number[] => { const out = new Float64Array(3); motion?.(s, out); return [...out]; };
    // Before the clip starts (16 ms before the effect's start): where it stood.
    expect(Math.hypot(...at(-0.016))).toBeLessThan(1e-9);
    // Mid-turn (the clip at +167): out to the side; turned over: 0.44 up in the root's space, the lift on top.
    expect(Math.abs(at(0.15)[0] as number)).toBeGreaterThan(0.15);
    const end = at(0.6);
    expect(end[0]).toBeCloseTo(0, 6);
    expect(end[1]).toBeCloseTo(0.44 + DEITY_FLIP.lift / (e.place.fit ?? 1), 6);
    // A rise of the progress does not move it.
    const rise = game(['M TRIGGER 11', 'V 12 QUEST_PROGRESS 1']);
    expect(fxEvents(rise.timeline(4), rise.replay.steps[4] as BgStep, 4).find((x) => x.effect === 'hero.deity.action')?.motion).toBeUndefined();
  });

  it('a drop of the progress flashes nothing: only a rise or the waking does (review P4m+P4n m2)', () => {
    // In the owner's files the progress of our sigil falls 17 times (TurnStart, Choice), the medallion on before and after.
    const steps = game(['M TRIGGER 11', 'V 12 QUEST_PROGRESS 2', 'M TRIGGER 11', 'V 12 QUEST_PROGRESS 1']);
    const flashes = (i: number): [string, number][] =>
      fxEvents(steps.timeline(i), steps.replay.steps[i] as BgStep, i).filter((e) => e.effect === 'hero.deity.action').map((e) => [e.key, e.start]);
    expect(kinds(steps).slice(4, 6)).toEqual(['Trigger', 'Trigger']);
    expect([(steps.snapshot(4).objects[O] as Obj).attack, (steps.snapshot(5).objects[O] as Obj).attack]).toEqual([2, 1]);
    expect(flashes(4)).toEqual([[O, -SCREEN_MS.deityProgress.lead]]);
    expect(flashes(5)).toEqual([]);
  });
  it('dark once the Deity awoke in the combat: turned over by HeroPower_Used, back by HeroPower_Restore at the reset', () => {
    const steps = game(['V 3 QUEST_PROGRESS 4', 'V 3 EXHAUSTED 1']);
    const rest = steps.snapshot(2).objects[L] as Obj;
    const dark = steps.snapshot(3).objects[L] as Obj;
    expect([dark.used, dark.roll]).toEqual([true, 180]);
    expect(dark.y - rest.y).toBeCloseTo(DEITY_FLIP.lift, 6);
    expect([(steps.snapshot(4).objects[L] as Obj).used, (steps.snapshot(5).objects[L] as Obj).used]).toEqual([true, false]);
    const over = steps.timeline(3);
    // The clips run DEITY_FLIP.lead ahead of the step (156.6-157.9: on its edge at +100..+133; QA P4l Q4).
    expect(DEITY_FLIP.lead).toBe(33);
    expect(sceneAt(over, 0).objects[L]?.roll).toBeGreaterThan(10);
    const mid = sceneAt(over, 233 - DEITY_FLIP.lead).objects[L] as Obj;
    expect(mid.roll).toBeCloseTo(211.1, 1);
    expect(mid.y - rest.y).toBeCloseTo(1.334, 3);
    expect(sceneAt(over, 0).objects[L]?.used).toBe(true);
    // The number shows as it turns over, then lies under it.
    expect(sceneAt(over, 10).objects[L]?.splat).toBe(1);
    const back = steps.timeline(5);
    expect(sceneAt(back, 150 - DEITY_FLIP.lead).objects[L]?.roll).toBeCloseTo(-25.8, 1);
    expect(sceneAt(back, back.duration).objects[L]?.roll).toBe(0);
    expect(sceneAt(back, back.duration).objects[L]?.y).toBeCloseTo(rest.y, 6);
  });

  it("the whole table turns: the combat's objects whole until the swap, Bob and the buttons whole from it (QA P4k, QA P4l Q6)", () => {
    const back = game().timeline(5);
    const swap = VIDEO.boardSwap;
    expect(sceneAt(back, swap - 1).objects.bob?.alpha).toBe(0);
    expect(sceneAt(back, swap).objects.bob?.alpha).toBe(1);
    expect(sceneAt(back, swap).objects['btn:refresh']?.alpha).toBe(1);
    // The opponent and its medallion stand whole until the swap: the frame the cross-fade keeps shows them.
    expect([sceneAt(back, swap - 1).objects.c8?.alpha, sceneAt(back, swap - 1).objects[O]?.alpha]).toEqual([1, 1]);
    expect(sceneAt(back, swap).objects.c8?.alpha ?? 0).toBe(0);
    // Into a combat likewise: Bob whole until the swap, the opponent whole from it.
    const into = game().timeline(2);
    expect([sceneAt(into, swap - 1).objects.bob?.alpha, sceneAt(into, swap - 1).objects.c8?.alpha ?? 0]).toEqual([1, 0]);
    expect([sceneAt(into, swap).objects.bob?.alpha ?? 0, sceneAt(into, swap).objects.c8?.alpha]).toEqual([0, 1]);
  });

  it("the opponent's never stands over Bob: a sigil of theirs the file leaves in the tavern (no X) draws none", () => {
    const events = lines([], false).filter((l) => l !== 'X 12');
    const steps = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds' }, events: events.length }), ...events].join('\n') + '\n'));
    expect(steps.contexts[4]?.sigils?.map((s) => s.side)).toEqual(['L', 'O']);
    // Gone with the table at the next turn (review P4l m2).
    expect(steps.contexts[5]?.sigils?.map((s) => s.side)).toEqual(['L']);
    expect(at(steps, 5)).toEqual([true, false]);
  });

  it("a sigil of theirs without X does not stand over the next opponent with its state (review P4l m2)", () => {
    // Combat 1: their sigil 12 goes dark at 3/4 and is never removed; combat 2: sigil 22 of the next, light at 0/4.
    const events = lines(['V 12 QUEST_PROGRESS 3', 'V 12 EXHAUSTED 1']).filter((l) => l !== 'X 12');
    events.splice(events.indexOf('E 21 O PLAY 1 BGS_004 MINION ATK=1 HEALTH=1'), 0, THEIRS.replace('E 12 ', 'E 22 '));
    events.splice(events.indexOf('X 20'), 0, 'X 22');
    const steps = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds' }, events: events.length }), ...events].join('\n') + '\n'));
    expect(kinds(steps)[6]).toBe('CombatStart');
    const o = steps.snapshot(6).objects[O] as Obj;
    expect([o.used, o.roll, o.attack, o.health]).toEqual([false, 0, 0, 4]);
  });

  it("a file that says it writes the sigil (header deitySigils) draws none without one, the header's Deity notwithstanding (review P4l m1)", () => {
    const plain = lines().filter((l) => !l.includes('BG_OldGod') && !/^V (3|12) /.test(l) && l !== 'X 12');
    const file = (summary: object): StepScenes => new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 132532, ...summary }, events: plain.length }), ...plain].join('\n') + '\n'));
    const written = file({ deitySigils: true });
    for (let i = 0; i < written.count; i++) expect(at(written, i), `step ${String(i)}`).toEqual([false, false]);
    // An older file (no field, or false) keeps the header's Deity.
    for (const old of [file({}), file({ deitySigils: false })]) expect([at(old, 1), at(old, 2)]).toEqual([[true, false], [true, true]]);
    // With its sigils it goes by them, as without the field.
    const events = lines();
    const sigils = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 132532, deitySigils: true }, events: events.length }), ...events].join('\n') + '\n'));
    expect(kinds(sigils).map((_, i) => at(sigils, i))).toEqual(kinds(game()).map((_, i) => at(game(), i)));
  });

  it("the tavern's EXHAUSTED 1 -> 0 (with a Discover between) never turns it over", () => {
    const events = lines([], false);
    events.splice(events.indexOf('V 3 EXHAUSTED 0'), 1, 'V 3 EXHAUSTED 1', 'C DISCOVER BG34_BlackMarket BGS_004,BGS_039', 'c BGS_004',
      'E 30 L HAND 0 BGS_004 MINION ATK=1 HEALTH=1', 'V 3 EXHAUSTED 0', 'M REFRESH -');
    const steps = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds' }, events: events.length }), ...events].join('\n') + '\n'));
    expect(kinds(steps).slice(5)).toEqual(['TurnStart', 'Choice', 'Refresh']);
    for (let i = 1; i < steps.count; i++) {
      expect(steps.snapshot(i).objects[L]?.used).toBe(false);
      expect(steps.timeline(i).tracks.some((t) => t.key === L && t.prop === 'roll')).toBe(false);
    }
  });

  it("the opponent's comes and goes with its hero, never over Bob as the table turns back (review P4k m2)", () => {
    const steps = game();
    const into = steps.timeline(2);
    const hero = 'c8';
    for (const t of [0, 40, 80, 100, 130, 200, 400]) {
      expect(sceneAt(into, t).objects[O]?.alpha, `combat start +${String(t)}`).toBeCloseTo(sceneAt(into, t).objects[hero]?.alpha ?? -1, 6);
    }
    const back = steps.timeline(5);
    for (const t of [VIDEO.boardSwap, 80, 100, 148, 200]) expect(sceneAt(back, t).objects[O]?.alpha ?? 0, `turn start +${String(t)}`).toBe(0);
    // And with the header's Deity alone (a file before P1c).
    const plain = lines([], false).filter((l) => !l.includes('BG_OldGod'));
    const old = new StepScenes(replayOf(['HPR4', JSON.stringify({ kind: 'battlegrounds', summary: { mode: 'Battlegrounds', deityDbfId: 1 }, events: plain.length }), ...plain].join('\n') + '\n'));
    const tl = old.timeline(5);
    expect(sceneAt(tl, VIDEO.boardSwap).objects[O]?.alpha ?? 0).toBe(0);
    for (const t of [80, 130]) expect(sceneAt(old.timeline(2), t).objects[O]?.alpha).toBeCloseTo(sceneAt(old.timeline(2), t).objects[hero]?.alpha ?? -1, 6);
  });

  it("the actor: its progress over it while it pops up and faces up, at ProgressText; none at rest", () => {
    const k = kitOf();
    k.deity = { parts: [part('Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh')], text: new THREE.Matrix4().makeTranslation(0.002, 0.1058, -0.01) };
    const a = new ScreenActor(actorContext(k));
    const digits = (): THREE.Object3D[] => {
      const out: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name) out.push(ob); });
      return out;
    };
    a.apply(obj(L, { attack: 2, health: 3, splat: 0 }));
    expect(digits()).toEqual([]);
    // `hurt` is its size less 1 as it pops up (SCREEN_MS.deityProgress).
    a.apply(obj(L, { attack: 2, health: 3, splat: 1, hurt: 0.35 }));
    expect(digits()).toHaveLength(1);
    const big = new THREE.Vector3().setFromMatrixScale((digits()[0] as THREE.Object3D).matrix).x;
    a.apply(obj(L, { attack: 2, health: 3, splat: 1, hurt: -0.52 }));
    const small = new THREE.Vector3().setFromMatrixScale((digits()[0] as THREE.Object3D).matrix).x;
    a.apply(obj(L, { attack: 2, health: 3, splat: 1, hurt: 0 }));
    const p = new THREE.Vector3().setFromMatrixPosition((digits()[0] as THREE.Object3D).matrix);
    expect([p.x, p.z]).toEqual([0.002, -0.01]);
    const rest = new THREE.Vector3().setFromMatrixScale((digits()[0] as THREE.Object3D).matrix).x;
    expect([big / rest, small / rest].map((v) => +v.toFixed(6))).toEqual([1.35, 0.48]);
    a.apply(obj(L, { attack: 2, health: 3, splat: 1, roll: 180, used: true }));
    expect(digits()).toEqual([]);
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

/** A game of two steps ending on `R <place>` (a Duos game when `duos`, its partner's hero when the header names it). */
function ending(place: number, duos = false, partnerHeroCardId?: string): StepScenes {
  const header = { kind: 'battlegrounds', summary: { mode: duos ? 'Duos' : 'Battlegrounds', partnerHeroCardId }, truncated: false, events: 4 };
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
    for (const paired of [true, false]) {
      const result = ending(2, paired);
      const pieces = Object.values(result.snapshot(result.count - 1).objects).filter(o => o.key.startsWith('screen:place:'));
      expect(pieces.map(o => o.used)).toEqual([paired, paired, paired, paired]);
    }
  });

  it("Duos: the partner's hero of the header is in the frame, its picture asked for, no card under the cursor", () => {
    const pack = { base: 'http://localhost/a/', artPattern: 'art/{cardId}.webp', artAlias: {}, artMissing: new Set<string>(), renders: null };
    const frameOf = (steps: StepScenes): Obj => Object.values(steps.snapshot(steps.count - 1).objects).find((o) => o.key.startsWith('screen:place:frame:')) as Obj;
    const asked = (steps: StepScenes): boolean => textureUrls(steps.snapshot(steps.count - 1), pack, (id) => id, 'ru').some((u) => u.includes('BG20_HERO_102'));
    for (const place of [1, 2, 3, 4]) {
      const steps = ending(place, true, 'BG20_HERO_102');
      expect([frameOf(steps).look, frameOf(steps).tier, frameOf(steps).cardId]).toEqual(['BG20_HERO_102', place, '']);
      expect(asked(steps)).toBe(true);
    }
    // An older file, and a game that is no Duos one: as before.
    for (const steps of [ending(2, true), ending(2, false, 'BG20_HERO_102')]) {
      expect(frameOf(steps)).not.toHaveProperty('look');
      expect(asked(steps)).toBe(false);
    }
  });

  it("the Duos frame draws both heroes; without the partner's only ours beside the glyph", () => {
    const k = kitOf();
    k.duosPlace = { win: { groups: { frame: [part('frame')] }, hero: new THREE.Matrix4(), teammate: new THREE.Matrix4().makeTranslation(1, 0, 0), label: null } };
    k.placeHero = [{ ...part('Hero/Portrait_mesh'), portrait: 0 }];
    const drawn = (extra: Partial<Obj>): { art: string[]; heroes: number } => {
      const art: string[] = [];
      const ctx = { ...actorContext(k), art: (id: string) => { art.push(id); return new THREE.Texture(); } };
      const a = new ScreenActor(ctx);
      a.apply(obj(KEYS.place('frame', 'win', 'OURS'), { tier: 2, used: true, ...extra }));
      return { art: [...new Set(art)], heroes: visibleMeshes(a).filter((n) => n === 'Hero/Portrait_mesh').length };
    };
    expect(drawn({ look: 'PARTNER' })).toEqual({ art: ['OURS', 'PARTNER'], heroes: 2 });
    expect(drawn({}).art).toEqual(['OURS']);
  });

  it('an end without a place draws no end screen', () => {
    const steps = ending(0);
    expect(Object.keys(steps.snapshot(steps.count - 1).objects).some((k) => k.startsWith('screen:place') || k === KEYS.grey)).toBe(false);
  });
});

describe('the phase signs and a Discover\'s banner and Hide', () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const first = replay.steps.findIndex((st) => st.frame.kind === 'TurnStart' && st.frame.turn === 1);
  const second = replay.steps.findIndex((st) => st.frame.kind === 'TurnStart' && st.frame.turn === 2);
  const start = replay.steps.findIndex((st) => st.frame.kind === 'CombatStart');
  const discover = replay.steps.findIndex((st) => st.frame.choice?.kind === 'DISCOVER');

  it('every step has the end turn plate (Combat in a combat) and the Recruit sign, hidden', () => {
    replay.steps.forEach((st, i) => {
      const o = steps.snapshot(i).objects;
      expect(o[KEYS.endTurn]?.used, `step ${i}`).toBe(st.frame.phase === 'Combat');
      expect(o[KEYS.turnSign]?.alpha, `step ${i}`).toBe(0);
    });
  });

  it('the Recruit sign at the first tavern turn: popping up as the table lights up after the hero choice, never over the dark, 0.3 s, gone (QA P4h Q2)', () => {
    const tl = steps.timeline(first);
    const { in: grow, hold, out } = SCREEN_MS.sign;
    // From the light on (8.9; the recording's 8.917-9.033 is an edit), whole by its Popup's 0.33 s.
    const whole = SCREEN_MS.intro.light + grow;
    const at = (t: number): Obj => sceneAt(tl, t).objects[KEYS.turnSign] as Obj;
    expect(at(whole - grow - 1).alpha).toBe(0);
    expect(at(whole - grow / 2).scale).toBeCloseTo(0.5, 5);
    expect([at(whole).scale, at(whole + hold).scale, at(whole).alpha]).toEqual([1, 1, 1]);
    // It goes in 0.22 s towards our row: a fifth of its size, 12 px lower, then gone (9.283 -> 9.50, QA Q10).
    expect(at(whole + hold + out - 1).scale).toBeCloseTo(0.2, 2);
    const [, y0] = project([at(whole).x, at(whole).y, at(whole).z], VIDEO_W, VIDEO_H);
    const end = at(whole + hold + out - 1);
    expect(project([end.x, end.y, end.z], VIDEO_W, VIDEO_H)[1] - y0).toBeCloseTo(12, 0);
    expect(at(whole + hold + out).alpha).toBe(0);
    expect(out).toBe(220);
    expect(tl.duration).toBeGreaterThanOrEqual(whole + hold + out);
    // Not at a later turn (the recording's 7:22.7 has none).
    const later = steps.timeline(second);
    for (let t = 0; t <= later.duration; t += 50) expect(sceneAt(later, t).objects[KEYS.turnSign]?.alpha).toBe(0);
  });

  it('the plate\'s word turns to Combat with the table, at the middle of its turn', () => {
    const tl = steps.timeline(start);
    expect(sceneAt(tl, VIDEO.boardSwap - 1).objects[KEYS.endTurn]?.used).toBe(false);
    expect(sceneAt(tl, VIDEO.boardSwap).objects[KEYS.endTurn]?.used).toBe(true);
  });

  it('a Discover\'s banner (bone ChoiceBanner) shows with its cards, Hide a moment later; both go with the pick', () => {
    const z = steps.snapshot(discover).objects;
    const banner = z[KEYS.choiceBanner(discover)] as Obj;
    expect([banner.x, banner.y, banner.z]).toEqual([-7.755752, 4.371788, -1.8]);
    const hide = z[KEYS.choiceHide(discover)] as Obj;
    const [hx, hy] = project([hide.x, hide.y, hide.z], VIDEO_W, VIDEO_H);
    expect([Math.round(hx), Math.round(hy)]).toEqual([565, 812]);
    const tl = steps.timeline(discover);
    expect(sceneAt(tl, SCREEN_MS.discoverIn).objects[banner.key]?.alpha).toBe(1);
    expect(sceneAt(tl, SCREEN_MS.hideIn).objects[hide.key]?.alpha).toBe(0);
    expect(sceneAt(tl, SCREEN_MS.hideIn + SCREEN_MS.hideFade).objects[hide.key]?.alpha).toBe(1);
    const out = steps.timeline(discover + 1);
    expect(sceneAt(out, SCREEN_MS.discoverVanish).objects[banner.key]?.alpha ?? 0).toBe(0);
    expect(sceneAt(out, SCREEN_MS.discoverVanish).objects[hide.key]?.alpha ?? 0).toBe(0);
    expect(steps.snapshot(discover + 1).objects[banner.key]).toBeUndefined();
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

  it('until the middle of the table\'s turn the corners stay as the step before left them, both ways (QA Q7, review M2)', () => {
    for (const i of [start, back]) {
      const tl = steps.timeline(i);
      const before = steps.snapshot(i - 1).objects[KEYS.corners] as Obj;
      for (const t of [0, VIDEO.boardSwap - 1]) {
        const o = sceneAt(tl, t).objects[KEYS.corners] as Obj;
        expect([o.used, o.pop], `step ${i} at ${t} ms`).toEqual([before.used, 0]);
      }
    }
    // The actor shows the old face in its end pose then: the tavern face before a combat.
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(sceneAt(steps.timeline(start), VIDEO.boardSwap - 1).objects[KEYS.corners] as Obj);
    expect(visibleMeshes(a)).toEqual(['shop']);
  });

  it('into a combat: turned with the table at the middle of its turn, the 1 s clip plays on into the next step', () => {
    const tl = steps.timeline(start);
    expect(sceneAt(tl, VIDEO.boardSwap - 1).objects[KEYS.corners]?.used).toBe(false);
    expect(sceneAt(tl, VIDEO.boardSwap + 100).objects[KEYS.corners]?.pop).toBeCloseTo(0.9, 5);
    expect(sceneAt(tl, tl.duration).objects[KEYS.corners]?.pop).toBe(0);
    const left = 1 - (tl.duration - VIDEO.boardSwap) / SCREEN_MS.cornerFlip.combat;
    expect(sceneAt(steps.chained(start + 1), 0).objects[KEYS.corners]?.pop).toBeCloseTo(left, 5);
  });

  it('back to the tavern: still the combat face until the table turns, then FlipToShop to its end within the step', () => {
    const tl = steps.timeline(back);
    expect(sceneAt(tl, VIDEO.boardSwap - 1).objects[KEYS.corners]?.used).toBe(true);
    expect(sceneAt(tl, VIDEO.boardSwap).objects[KEYS.corners]?.used).toBe(false);
    expect(tl.duration).toBeGreaterThanOrEqual(VIDEO.boardSwap + SCREEN_MS.cornerFlip.shop);
    expect(sceneAt(tl, VIDEO.boardSwap + SCREEN_MS.cornerFlip.shop).objects[KEYS.corners]?.pop).toBe(0);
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
      styles: { confirmButton: { box: [0.81, 0.47] } },
      strings: {
        'heroChoice.confirm': { style: 'confirmButton', ru: { file: 'text/ru/heroChoice.confirm.webp', size: [0.43594, 0.34805] }, en: { file: 'text/en/heroChoice.confirm.webp', size: [0.9, 0.3] } },
        'heroChoice.reroll': { ru: { file: 'text/ru/heroChoice.reroll.webp', size: [0.74, 0.17] } },
        'heroName.X': { ru: { file: '../../outside.webp', size: [1, 1] } },
      },
    },
  };
  const base = 'https://pack.test/37.2/';

  it('a string\'s picture, its size at its UberText node and the box of its style, by key and language', () => {
    expect(textPicture(manifest, base, 'ru', TEXT.confirm)).toEqual({ url: `${base}text/ru/heroChoice.confirm.webp`, size: [0.43594, 0.34805], box: [0.81, 0.47] });
    expect(textPicture(manifest, base, 'en', TEXT.confirm)?.size).toEqual([0.9, 0.3]);
    expect(textPicture(manifest, base, 'ru', TEXT.reroll)?.box).toBeNull();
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
        { path: 'BaconTwoScoop/TwoScoop/Root/DuoHeroBone', parent: 0, ...I, p: [-1, 0, 0] },
        { path: 'BaconTwoScoop/TwoScoop/Root/DuoHeroTeammateBone', parent: 0, ...I, p: [1, 0, 0] },
        { path: 'BaconTwoScoop/TwoScoop/Root/Placement_Lost/Duos /LossBG_Mesh', parent: 0, ...I },
        { path: 'BaconTwoScoop/TwoScoop/Root/Placement_Lost/Duos /SugarBagel_Purple_Mesh', parent: 0, ...I },
      ],
      animators: [{ path: 'BaconTwoScoop/TwoScoop/Root/Placement_Lost/Duos ' }],
      nodes: [
        tri('BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/frame', 1, false),
        tri('BaconTwoScoop/TwoScoop/Root/Placement_1st/Singles/Bacon_VictoryFrame1/crown', 2, false),
        tri('BaconTwoScoop/TwoScoop/Root/Placement_Lost/Duos /LossBG_Mesh', 5, false),
        tri('BaconTwoScoop/TwoScoop/Root/Placement_Lost/Duos /SugarBagel_Purple_Mesh', 6, false),
      ],
    },
    hero: one('Card_Play_Bacon_Hero', 'RootObject/Mesh'),
    'phase.banner': {
      transforms: [
        { path: 'BaconTurnIndicator', parent: -1, ...I, p: [-7.72, 4.58, -4.93], r: [0.707107, 0, 0, 0.707107] },
        { path: 'BaconTurnIndicator/RootObject/Shop/Mesh', parent: 0, ...I },
        { path: 'BaconTurnIndicator/RootObject/Shop/RecruitCurvedText/Recruit_bottom_mesh', parent: 0, ...I },
        { path: 'BaconTurnIndicator/RootObject/Combat/Mesh', parent: 0, ...I },
      ],
      nodes: [
        tri('BaconTurnIndicator/RootObject/Shop/Mesh', 1),
        { ...tri('BaconTurnIndicator/RootObject/Shop/RecruitCurvedText/Recruit_bottom_mesh', 2), mats: [] },
        tri('BaconTurnIndicator/RootObject/Combat/Mesh', 3),
      ],
    },
    'end.turn.button': {
      transforms: [
        { path: 'EndTurnButton', parent: -1, ...I, r: [0, 1, 0, 0], s: [0.923, 0.93, 0.93] },
        { path: 'EndTurnButton/ButtonContainer/ButtonMesh', parent: 0, ...I },
        { path: 'EndTurnButton/ButtonContainer/ButtonMesh/WaitingText', parent: 1, ...I, p: [0, -0.15, 0] },
      ],
      nodes: [tri('EndTurnButton/ButtonContainer/ButtonMesh', 1)],
    },
    'choice.banner': one('Mulligan_Banner_Choose', 'BannerMulligan'),
    // As 37.2's (scene.json): the trigger turned about Y, the medallion off until its Spawn, ProgressText off at scale 0.
    'hero.deity': {
      transforms: [
        { path: 'Card_Play_Hero_Deity_Sigil', parent: -1, ...I, p: [-7.775, 0.472, -6.93] },
        { path: 'Card_Play_Hero_Deity_Sigil/RootObject', parent: 0, ...I },
        { path: 'Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger', parent: 1, ...I, r: [0, 1, 0, 0] },
        { path: 'Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion', parent: 2, ...I, s: [1.665579, 1.665579, 1.665579] },
        { path: 'Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh', parent: 3, ...I },
        { path: 'Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/ProgressText', parent: 2, p: [0.002, 0.1058, -0.01], r: [0, 0.707107, -0.707107, 0], s: [0, 0, 0] },
      ],
      nodes: [tri('Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh', 4)],
    },
    'choice.hide': {
      transforms: [
        { path: 'MulliganButton', parent: -1, ...I, p: [-7.79, 1.9, 1.6] },
        { path: 'MulliganButton/Button_FloatyButton/GameObjectContainer/ButtonFloaty2_mesh', parent: 0, ...I },
        { path: 'MulliganButton/Button_FloatyButton/GameObjectContainerDisabled/ButtonFloaty2_mesh', parent: 0, ...I },
      ],
      nodes: [
        tri('MulliganButton/Button_FloatyButton/GameObjectContainer/ButtonFloaty2_mesh', 1),
        tri('MulliganButton/Button_FloatyButton/GameObjectContainerDisabled/ButtonFloaty2_mesh', 2),
      ],
    },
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
    expect(kit.duosPlace?.lost?.groups.frame).toHaveLength(1);
    expect(kit.duosPlace?.lost?.groups.crown).toHaveLength(1);
    expect(kit.duosPlace?.lost?.teammate?.elements[12]).toBe(1);
    expect(kit.duosPlace?.lost?.hero.elements[12]).toBe(-1);
    expect(kit.duosPlace?.first).toBeUndefined();
    expect(kit.placeHero.length).toBeGreaterThan(0);
    for (const p of [...(kit.hero?.parts ?? []), ...(kit.place.first?.groups.frame ?? []), ...kit.placeHero]) expect(p.geometry.getAttribute('position')).toBeDefined();
  });

  it('the signs: the Recruit sign\'s Shop branch and its strip, the plate, the banner, the blue Hide; at their object, the root turned', async () => {
    const kit = (await sectionKit(section(), null, 'https://pack.test/b/', () => Promise.resolve(TRI))).screens as ScreenKit;
    expect(kit.turnSign?.parts.map((p) => p.name)).toEqual(['BaconTurnIndicator/RootObject/Shop/Mesh']);
    expect(kit.turnSign?.strip?.name).toBe('BaconTurnIndicator/RootObject/Shop/RecruitCurvedText/Recruit_bottom_mesh');
    expect(kit.choiceHide?.parts.map((p) => p.name)).toEqual(['MulliganButton/Button_FloatyButton/GameObjectContainer/ButtonFloaty2_mesh']);
    expect(kit.choiceBanner?.parts.length).toBe(1);
    // The root's place is the object's: none in the parts, its turn and scale kept.
    const sign = kit.turnSign?.parts[0]?.matrix ?? new THREE.Matrix4();
    expect(new THREE.Vector3().setFromMatrixPosition(sign).toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, 0]);
    const plate = kit.endTurn?.parts[0]?.matrix ?? new THREE.Matrix4();
    expect(new THREE.Vector3().setFromMatrixScale(plate).toArray().map((v) => +v.toFixed(3))).toEqual([0.923, 0.93, 0.93]);
    // Its grey face up (ENDTURN_WAITING's end: over about X, down 0.33): the word on WaitingText, now above the mesh.
    const word = new THREE.Vector3().setFromMatrixPosition(kit.endTurn?.text ?? new THREE.Matrix4());
    expect(word.y / 0.93).toBeCloseTo(-0.33 + 0.15, 4);
  });

  it("the Deity's medallion: its disc switched on, its progress at ProgressText (P1c), turned as the trigger is", () => {
    const kit = screenKit(section(), { geometry: () => new THREE.BufferGeometry(), material: () => ({ name: 'M', shader: 'Custom/Card/UnlitTexture', queue: -1, tex: {}, floats: {}, colors: {} }) });
    expect(kit.deity?.parts.map((p) => p.name)).toEqual(['Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh']);
    const at = new THREE.Vector3().setFromMatrixPosition(kit.deity?.text ?? new THREE.Matrix4());
    expect(at.toArray().map((v) => +v.toFixed(4) + 0)).toEqual([-0.002, 0.1058, 0.01]);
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

function actorContext(screens: ScreenKit | null, pictures: Record<string, boolean> = {}): ActorContext {
  const tex = new THREE.Texture();
  const loaded = new THREE.Texture({ width: 64, height: 16 } as never);
  const kit: Kit = { boards: { tavern: [], combat: [] }, templates: {}, ensure: () => Promise.resolve(), ...(screens ? { screens } : {}) };
  return {
    kit, tex: () => tex, digits: new Digits(FONT, tex), lang: 'ru', partnerWord: '', art: () => tex, render: () => tex,
    image: () => null, goldenOf: (id) => id,
    text: (k) => (pictures[k] ? { texture: loaded, size: [1, 0.2], box: [2, 0.4] } : null),
  };
}

function kitOf(): ScreenKit {
  return {
    hero: {
      parts: [part('Bacon_Leaderboard_Hero/RootObject/Mesh')], frames: { default: [part('Bacon_HeroFrame_Default/Frame')] },
      ribbon: [], locked: [part('Bacon_Leaderboard_Hero/RootObject/Mesh/Locked hero bg new')],
      plate: [part('Bacon_ButtonFrame')],
      health: [part('Bacon_Leaderboard_Hero/RootObject/HealthObject/Gem_Health')], healthText: new THREE.Matrix4(),
      reroll: [part('ButtonBack_Center_mesh')],
      token: [part('BattlegroundsToken/Token')], armor: [part('Hero_Armor/Armor/Armor_L_mesh')],
      armorText: new THREE.Matrix4(), nameText: new THREE.Matrix4().makeRotationX(Math.PI / 2), rerollText: new THREE.Matrix4(), costText: new THREE.Matrix4(), portrait: new THREE.Matrix4(),
    },
    banner: null,
    confirm: { active: [part('ConfirmButton/Button_mesh')], disabled: [part('ConfirmButton/Button_mesh grey')], text: null },
    place: {}, placeHero: [], placeHeroFrames: {}, corners: [{ ...RIG, nodes: [{ part: part('combat'), rel: new THREE.Matrix4(), branch: 'BL_CombatPhase' }, { part: part('shop'), rel: new THREE.Matrix4(), branch: 'BL_ShopPhase' }] }],
    turnSign: { parts: [part('BaconTurnIndicator/RootObject/Shop/Mesh')], text: null, strip: part('BaconTurnIndicator/RootObject/Shop/RecruitCurvedText/Recruit_bottom_mesh') },
    endTurn: { parts: [part('EndTurnButton/ButtonContainer/ButtonMesh')], text: new THREE.Matrix4() },
    choiceBanner: { parts: [part('Mulligan_Banner_Choose/BannerMulligan')], text: new THREE.Matrix4() },
    choiceHide: { parts: [part('MulliganButton/Button_FloatyButton/GameObjectContainer/ButtonFloaty2_mesh')], text: new THREE.Matrix4() },
    cornerPaths: { tavern: [], combat: [] }, clips: new Map(),
    deity: { parts: [part('Card_Play_Hero_Deity_Sigil/RootObject/Card_InPlay_Trigger/Deity_Medallion/Deity_Medallion_Mesh')], text: null },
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
  it('a hero offered locked: the grey plate with the padlock instead of its ribbon (review P4k m3)', () => {
    const k = kitOf();
    if (!k.hero) throw new Error('no hero kit');
    k.hero.ribbon = [part('Bacon_Leaderboard_Hero/RootObject/Mesh/mulligan hero banner')];
    k.hero.parts = [...k.hero.parts, ...k.hero.ribbon];
    const a = new ScreenActor(actorContext(k));
    a.apply(obj(KEYS.hero(0), { rank: 0 }));
    expect(visibleMeshes(a)).toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/mulligan hero banner');
    expect(visibleMeshes(a)).not.toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/Locked hero bg new');
    a.apply(obj(KEYS.hero(0), { rank: 1 }));
    expect(visibleMeshes(a)).not.toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/mulligan hero banner');
    expect(visibleMeshes(a)).toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/Locked hero bg new');
  });

  it('an offered hero: the shield with its armor, none at 0; Reroll gone once picked', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0 }));
    expect(visibleMeshes(a)).toEqual(['Bacon_ButtonFrame', 'Bacon_HeroFrame_Default/Frame', 'Bacon_Leaderboard_Hero/RootObject/Mesh', 'BattlegroundsToken/Token', 'ButtonBack_Center_mesh', 'Hero_Armor/Armor/Armor_L_mesh']);
    a.apply(obj(KEYS.hero(0), { armor: 0, tier: 1 }));
    expect(visibleMeshes(a)).toEqual(['Bacon_ButtonFrame', 'Bacon_HeroFrame_Default/Frame', 'Bacon_Leaderboard_Hero/RootObject/Mesh']);
  });

  it("the banner's caption: the picture of the lobby's minion types at `CaptionText`, none without types or picture", () => {
    const k = kitOf();
    k.banner = { parts: [part('Mulligan_Banner_Choose/BannerBacon/Banner')], title: new THREE.Matrix4(), caption: new THREE.Matrix4().makeTranslation(0, 0, 0.3) };
    const key = TEXT.minionTypes(['UNDEAD', 'QUILBOAR', 'ELEMENTAL', 'DEMON', 'ABERRATION']);
    expect(key).toBe('heroChoice.minionTypes.ABERRATION,DEMON,ELEMENTAL,QUILBOAR,UNDEAD');
    const words = (a: ScreenActor): THREE.Object3D[] => {
      const out: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) out.push(ob); });
      return out;
    };
    const asked: string[] = [];
    const ctx = actorContext(k, { 'heroChoice.title': true, [key]: true });
    const text = ctx.text;
    ctx.text = (q) => { asked.push(q); return text?.(q) ?? null; };
    const a = new ScreenActor(ctx);
    a.apply(obj(KEYS.banner, { words: key }));
    expect(asked).toContain(key);
    expect(words(a)).toHaveLength(2);
    const none = new ScreenActor(actorContext(k, { 'heroChoice.title': true, [key]: true }));
    none.apply(obj(KEYS.banner, { words: '' }));
    expect(words(none)).toHaveLength(1);
    // A pack without the picture: the title alone.
    const without = new ScreenActor(actorContext(k, { 'heroChoice.title': true }));
    without.apply(obj(KEYS.banner, { words: key }));
    // A key the pack has no picture of (an unknown type): no line, no word asked of the cards.
    const unknown = new ScreenActor(actorContext(k, { 'heroChoice.title': true, [key]: true }));
    unknown.apply(obj(KEYS.banner, { words: minionTypesKey(['BEAST', 'ZEBRA']) }));
    expect(words(unknown)).toHaveLength(1);
    expect(words(without)).toHaveLength(1);
  });

  it("Reroll's price: a green 0 in the client's font on the token while Reroll shows (P4i; recording 0:02)", () => {
    const k = kitOf();
    if (!k.hero) throw new Error('kit');
    k.hero.costText = new THREE.Matrix4().makeTranslation(-0.5, 0.2, 0);
    const a = new ScreenActor(actorContext(k, { 'armor.0': true }));
    const price = (): THREE.Object3D[] => {
      const out: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => {
        if (!(ob instanceof THREE.Mesh)) return;
        const c = (ob.material as THREE.ShaderMaterial).uniforms.color?.value as THREE.Color | undefined;
        if (c?.equals(TONES.buffed)) out.push(ob);
      });
      return out;
    };
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0 }));
    expect(price()).toHaveLength(1);
    // Drawn after the token, whose parts add their render queue to their order.
    let token = 0;
    a.root.traverse((ob) => { if (ob.name === 'BattlegroundsToken/Token') token = ob.renderOrder; });
    expect(price()[0]?.renderOrder).toBeGreaterThan(token);
    expect(new THREE.Vector3().setFromMatrixPosition(price()[0]?.matrix ?? new THREE.Matrix4()).x).toBeCloseTo(-0.5);
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 1 }));
    expect(price()).toHaveLength(0);
  });

  it('the token\'s number by the file: 0 green, a price after a reroll white; a slot without rerolls left an empty plate; a locked hero the grey plate (P4k)', () => {
    const k = kitOf();
    if (!k.hero) throw new Error('kit');
    k.hero.costText = new THREE.Matrix4().makeTranslation(-0.5, 0.2, 0);
    const asked: string[] = [];
    const ctx = actorContext(k, { 'armor.0': true, 'armor.1': true });
    const text = ctx.text;
    ctx.text = (q) => { asked.push(q); return text?.(q) ?? null; };
    const a = new ScreenActor(ctx);
    const tinted = (c: THREE.Color): number => {
      let n = 0;
      a.root.traverseVisible((ob) => {
        if (ob instanceof THREE.Mesh && ((ob.material as THREE.ShaderMaterial).uniforms.color?.value as THREE.Color | undefined)?.equals(c)) n++;
      });
      return n;
    };
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0, attack: 0, health: 1 }));
    // (the armor's digits are white too: the price is the one more)
    const white = tinted(TONES.plain);
    expect(tinted(TONES.buffed)).toBe(1);
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0, attack: 1, health: 1 }));
    expect(asked).toContain('armor.1');
    expect([tinted(TONES.buffed), tinted(TONES.plain)]).toEqual([0, white + 1]);
    expect(visibleMeshes(a)).toContain('BattlegroundsToken/Token');
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0, attack: 1, health: 0 }));
    expect(visibleMeshes(a)).toEqual(['Bacon_ButtonFrame', 'Bacon_HeroFrame_Default/Frame', 'Bacon_Leaderboard_Hero/RootObject/Mesh', 'Hero_Armor/Armor/Armor_L_mesh']);
    expect(visibleMeshes(a)).not.toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/Locked hero bg new');
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 0, attack: 1, health: 1, rank: 1 }));
    expect(visibleMeshes(a)).toContain('Bacon_Leaderboard_Hero/RootObject/Mesh/Locked hero bg new');
  });

  it('an offered hero wears the frame of its rarity (P2g; video 0:02: Epic gold for N\'Zoth\'s skin, Default for Blackthorn)', () => {
    const k = kitOf();
    if (!k.hero) throw new Error('kit');
    k.hero.frames.epic = [part('Bacon_HeroFrame_Epic/Frame')];
    const ctx = actorContext(k);
    const book = readPortraits({ version: 1, cards: { TB_BaconShop_HERO_93_SKIN_D: { art: 'X', frame: 'epic' }, BG20_HERO_103: { art: 'Y', frame: 'default' } } });
    if (book) ctx.kit.portraits = book;
    const a = new ScreenActor(ctx);
    const frames = (): string[] => visibleMeshes(a).filter((n) => n.endsWith('/Frame'));
    a.apply(obj(KEYS.hero(0), { cardId: 'TB_BaconShop_HERO_93_SKIN_D', armor: -1, tier: 0 }));
    expect(frames()).toEqual(['Bacon_HeroFrame_Epic/Frame']);
    a.apply(obj(KEYS.hero(0), { cardId: 'BG20_HERO_103', armor: -1, tier: 0 }));
    expect(frames()).toEqual(['Bacon_HeroFrame_Default/Frame']);
  });

  it('words show only with their picture; the name is the hero\'s, not its skin\'s', () => {
    const asked: string[] = [];
    const ctx = actorContext(kitOf(), { 'heroName.TB_BaconShop_HERO_93': true });
    const text = ctx.text;
    ctx.text = (k) => { asked.push(k); return text?.(k) ?? null; };
    const a = new ScreenActor(ctx);
    a.apply(obj(KEYS.hero(0), { cardId: 'TB_BaconShop_HERO_93_SKIN_D', armor: 12 }));
    expect(asked).toContain('heroName.TB_BaconShop_HERO_93');
    let words = 0;
    a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) words++; });
    expect(words).toBe(1);
  });

  it('a skin\'s name is its parent hero\'s from cards.json, by card id or dbfId; else the id without _SKIN_', () => {
    const cards = {
      BG_HERO_A: { attack: 0, health: 30, golden: null, mechanics: [], dbfId: 7 },
      BG_HERO_A_SKIN_X: { attack: 0, health: 30, golden: null, mechanics: [], parent: 'BG_OTHER' },
      BG_SKIN_9: { attack: 0, health: 30, golden: null, mechanics: [], parent: 7 },
    };
    const heroOf = skinHero(cards);
    expect([heroOf('BG_HERO_A_SKIN_X'), heroOf('BG_SKIN_9'), heroOf('BG_HERO_A'), heroOf('NOPE')]).toEqual(['BG_OTHER', 'BG_HERO_A', '', '']);
    const asked: string[] = [];
    const ctx = actorContext(kitOf(), { 'heroName.BG_OTHER': true });
    const text = ctx.text;
    ctx.text = (k) => { asked.push(k); return text?.(k) ?? null; };
    ctx.heroOf = heroOf;
    new ScreenActor(ctx).apply(obj(KEYS.hero(0), { cardId: 'BG_HERO_A_SKIN_X' }));
    expect(asked).toContain('heroName.BG_OTHER');
    expect(asked).not.toContain('heroName.BG_HERO_A');
  });

  it('a word faces the camera at its node and size (a standing node laid flat); the token over the word on Reroll', () => {
    const quad = (node: THREE.Matrix4): THREE.Object3D => {
      const kit = kitOf();
      if (kit.hero) kit.hero.rerollText = node;
      const a = new ScreenActor(actorContext(kit, { 'heroChoice.reroll': true }));
      a.apply(obj(KEYS.hero(0), { armor: -1, tier: 0 }));
      const words: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) words.push(ob); });
      const [word] = words;
      if (!word) throw new Error('no word');
      return word;
    };
    // The node stands up (its XY plane upright, as Reroll's `ButtonText`): the picture's up runs along its +Z.
    const flat = quad(new THREE.Matrix4());
    expect(new THREE.Vector3(0, 1, 0).transformDirection(flat.matrix).toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, 1]);
    expect(new THREE.Vector3().setFromMatrixScale(flat.matrix).toArray().map((v) => +v.toFixed(6))).toEqual([1, 0.2, 1]);
    expect(new THREE.Vector3().setFromMatrixPosition(flat.matrix).toArray()).toEqual([0, 0, 0]);
    // A node lying flat (Hide's `UberText`, the names) keeps its own plane.
    const lying = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    expect(new THREE.Vector3(0, 1, 0).transformDirection(quad(lying).matrix).toArray().map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, -1]);
    const a = new ScreenActor(actorContext(kitOf(), { 'heroChoice.reroll': true }));
    a.apply(obj(KEYS.hero(0), { armor: -1, tier: 0 }));
    let token = 0;
    a.root.traverse((ob) => { if (ob.name === 'BattlegroundsToken/Token') token = ob.renderOrder; });
    expect(token).toBeGreaterThan(flat.renderOrder);
  });

  it('the end turn plate: Combat in a combat, no word in the tavern (its timer is not in the file); Discover\'s words', () => {
    const asked: string[] = [];
    const ctx = actorContext(kitOf(), { 'endTurn.combat': true, 'choice.title': true, 'choice.hide': true });
    const text = ctx.text;
    ctx.text = (k) => { asked.push(k); return text?.(k) ?? null; };
    const words = (a: ScreenActor): number => {
      let n = 0;
      a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && !ob.name && ob.geometry instanceof THREE.PlaneGeometry) n++; });
      return n;
    };
    const plate = new ScreenActor(ctx);
    plate.apply(obj(KEYS.endTurn, { used: false }));
    expect(visibleMeshes(plate)).toEqual(['EndTurnButton/ButtonContainer/ButtonMesh']);
    expect(words(plate)).toBe(0);
    plate.apply(obj(KEYS.endTurn, { used: true }));
    expect(words(plate)).toBe(1);
    expect(asked).toContain('endTurn.combat');
    for (const [k, word] of [[KEYS.choiceBanner(3), 'choice.title'], [KEYS.choiceHide(3), 'choice.hide']] as const) {
      const a = new ScreenActor(ctx);
      a.apply(obj(k));
      expect(words(a)).toBe(1);
      expect(asked).toContain(word);
    }
  });

  it('the Recruit sign: its name on the strip, the picture centred in its box (fit = box / size)', () => {
    const a = new ScreenActor(actorContext(kitOf(), { 'phase.recruit': true }));
    a.apply(obj(KEYS.turnSign));
    expect(visibleMeshes(a)).toContain('BaconTurnIndicator/RootObject/Shop/Mesh');
    const strips: THREE.Object3D[] = [];
    a.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh && ob.material instanceof THREE.ShaderMaterial && 'fit' in ob.material.uniforms) strips.push(ob); });
    expect(strips.length).toBe(1);
    const mat = (strips[0] as THREE.Mesh).material as THREE.ShaderMaterial;
    expect((mat.uniforms.fit?.value as THREE.Vector2).toArray()).toEqual([2, 2]);
  });

  it("the armor's number: the client's font, nothing while its picture loads, the pack's digits only without one (review m13)", () => {
    const quads = (a: ScreenActor): { words: number; digits: number } => {
      const n = { words: 0, digits: 0 };
      a.root.traverseVisible((ob) => {
        if (!(ob instanceof THREE.Mesh) || ob.name) return;
        if (ob.geometry instanceof THREE.PlaneGeometry) n.words++;
        else n.digits++;
      });
      return n;
    };
    const loading = actorContext(kitOf());
    loading.text = (k) => (k === 'armor.12' ? { texture: new THREE.Texture(), size: [1, 0.2], box: null } : null);
    const a = new ScreenActor(loading);
    a.apply(obj(KEYS.hero(0), { armor: 12, tier: 1 }));
    expect(quads(a)).toEqual({ words: 0, digits: 0 });
    const loaded = new ScreenActor(actorContext(kitOf(), { 'armor.12': true }));
    loaded.apply(obj(KEYS.hero(0), { armor: 12, tier: 1 }));
    expect(quads(loaded)).toEqual({ words: 1, digits: 0 });
    const none = new ScreenActor(actorContext(kitOf()));
    none.apply(obj(KEYS.hero(0), { armor: 12, tier: 1 }));
    expect(quads(none)).toEqual({ words: 0, digits: 1 });
  });

  it('Confirm: grey before the pick, blue after it', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.confirm, { used: false }));
    expect(visibleMeshes(a)).toEqual(['ConfirmButton/Button_mesh grey']);
    a.apply(obj(KEYS.confirm, { used: true }));
    expect(visibleMeshes(a)).toEqual(['ConfirmButton/Button_mesh']);
  });

  it('the corners show the face their pose has on', () => {
    const a = new ScreenActor(actorContext(kitOf()));
    a.apply(obj(KEYS.corners, { used: true, pop: 0 }));
    expect(visibleMeshes(a)).toEqual(['combat']);
    a.apply(obj(KEYS.corners, { used: false, pop: 0 }));
    expect(visibleMeshes(a)).toEqual(['shop']);
  });

  it('under a corner the clip lifts lies the tavern face in its place, a little lower; none once it has landed (QA Q8)', () => {
    const kit = kitOf();
    kit.clips.set('c', TO_COMBAT);
    const a = new ScreenActor(actorContext(kit));
    const shops = (): THREE.Object3D[] => {
      const out: THREE.Object3D[] = [];
      a.root.traverseVisible((ob) => { if (ob.name === 'shop') out.push(ob); });
      return out;
    };
    // 0.3 s into FlipToCombat: the corner is up at y 2.57, still its tavern face; the plug under it.
    a.apply(obj(KEYS.corners, { used: true, pop: 0.7 }));
    const heights = shops().map((ob) => +new THREE.Vector3().setFromMatrixPosition(ob.matrix).y.toFixed(3)).sort((x, y) => x - y);
    expect(heights).toEqual([-0.09, 2.57]);
    a.apply(obj(KEYS.corners, { used: true, pop: 0 }));
    expect(visibleMeshes(a)).toEqual(['combat']);
  });

  it('the end screen: its pieces are drawn over the table, which the grey object takes out of focus by its fade', () => {
    const place = { first: { pieces: {} } } as unknown as ScreenKit['place'];
    const grey = new ScreenActor(actorContext({ place, corners: [] } as unknown as ScreenKit));
    grey.apply(obj(KEYS.grey, { alpha: 0.4 }));
    expect([grey.over, grey.behind]).toEqual([false, 0.4]);
    // A pack without the end screens: nothing would stand before the table, so it stays as it is.
    const none = new ScreenActor(actorContext(null));
    none.apply(obj(KEYS.grey));
    expect(none.behind).toBe(0);
  });

  it('without the screens\' actors: no darkening, the offered hero as its card render', () => {
    const dim = new ScreenActor(actorContext(null));
    dim.apply(obj(KEYS.dim));
    expect(dim.root.children.flatMap((c) => c.children)).toEqual([]);
    const hero = new ScreenActor(actorContext(null));
    hero.apply(obj(KEYS.hero(0)));
    let quads = 0;
    hero.root.traverseVisible((ob) => { if (ob instanceof THREE.Mesh) quads++; });
    expect(quads).toBe(1);
  });
});

describe('the hero card under the cursor (P4f: Bacon_Leaderboard_Hero, never the CDN)', () => {
  it('the card with its ribbon, health gem and its number; the armor shield only with armor', () => {
    const asked: string[] = [];
    const ctx = actorContext(kitOf());
    const text = ctx.text;
    const a = new ScreenActor({ ...ctx, text: (k) => { asked.push(k); return text?.(k) ?? null; } });
    a.apply(obj(KEYS.preview, { cardId: 'TB_BaconShop_HERO_93_SKIN_D', health: 27, armor: 5 }));
    expect(visibleMeshes(a)).toEqual(expect.arrayContaining(['Bacon_Leaderboard_Hero/RootObject/Mesh',
      'Bacon_Leaderboard_Hero/RootObject/HealthObject/Gem_Health', 'Hero_Armor/Armor/Armor_L_mesh']));
    expect(visibleMeshes(a)).not.toContain('ButtonBack_Center_mesh');
    expect(visibleMeshes(a)).not.toContain('Bacon_ButtonFrame');
    expect(asked).toEqual(expect.arrayContaining([TEXT.health(27), TEXT.armor(5)]));
    a.apply(obj(KEYS.preview, { cardId: 'TB_BaconShop_HERO_93_SKIN_D', health: 27, armor: 0 }));
    expect(visibleMeshes(a)).not.toContain('Hero_Armor/Armor/Armor_L_mesh');
  });

  it('a pack without the actor shows no card at all', () => {
    const a = new ScreenActor(actorContext({ ...kitOf(), hero: null }));
    a.apply(obj(KEYS.preview, { cardId: 'TB_BaconShop_HERO_93_SKIN_D' }));
    expect(visibleMeshes(a)).toEqual([]);
  });

  it('beside a leaderboard tile as the recording pops it out (9:54), right of a hero clear of its power, inside the frame', () => {
    const place = (o: Obj): [number, number] => project([o.x, o.y, o.z], VIDEO_W, VIDEO_H);
    // The fourth tile, as in the recording (the top one's card is held inside the frame).
    const any = Object.values(new StepScenes(fixtureReplay('battlegrounds-steps')).snapshot(3).objects).find((o) => o.kind === 'leader') as Obj;
    const [lx, ly, lz] = leaderPlace(3);
    const tile: Obj = { ...any, x: lx, y: ly, z: lz };
    const card = previewObject(tile);
    const [x, y] = place(card);
    const [tx, ty] = place(tile);
    expect(card.key).toBe(KEYS.preview);
    expect(card.kind).toBe('screen');
    expect(x - tx).toBeGreaterThan(PREVIEW.gap);
    expect(Math.abs(y - (ty + PREVIEW.dy))).toBeLessThan(4);
    expect([card.cardId, card.health, card.armor]).toEqual([tile.cardId, tile.health, tile.armor]);
    const hero: Obj = { ...tile, kind: 'hero', ...Object.fromEntries(['x', 'y', 'z'].map((k, i) => [k, [-7.7726, 0.0056, -8.054][i]])), scale: 1.134 };
    const [hx, hy] = place(previewObject(hero));
    // Clear of the hero power (1140 ± 65 px), and kept inside the frame at the bottom.
    expect(hx - 245 / 2).toBeGreaterThan(1205);
    expect(hy).toBeLessThanOrEqual(VIDEO_H - PREVIEW.bottom - PREVIEW.margin + 1);
  });
});
