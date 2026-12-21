import type { BgStep } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { fxEvents, neededEffects } from '../src/fx/index.ts';
import { createActor, type ActorContext } from '../src/render/actors.ts';
import type { Kit } from '../src/render/kit.ts';
import { Digits } from '../src/render/numbers.ts';
import { StepScenes } from '../src/scene.ts';
import { SCREEN_MS } from '../src/screens/timings.ts';
import { CLIENT, TRIPLE } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// P4h: the steps' own looks by the recording and the client's data (items 5-7, 9).

/** A combat: our 2/1 attacks their 2/1, both die; their hero is at 10. */
const combat = synthetic([
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'E 3 L PLAY 1 BG28_300 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
  'F 1 20', 'E 10 O PLAY 0 BG36_HERO_101 HERO HEALTH=30', 'E 12 O PLAY 1 BG31_330 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
  'M ATTACK 3 12', 'V 3 DAMAGE 2', 'V 12 DAMAGE 1', 'M DEATHS -', 'Y 3', 'Y 12', 'f TIE 0 0', 'X 10', 'T 2 60',
]);

describe('the attacking minion\'s red outline (QA P4f: recording 841-880, 1058-1061)', () => {
  const steps = new StepScenes(combat, undefined, false);
  const i = combat.steps.findIndex((s) => s.frame.kind === 'Attack');
  const tl = steps.timeline(i);

  it('on from the rise to the impact, then gone; never on the defender; off in the snapshots', () => {
    const at = (t: number, key: string): number => sceneAt(tl, t).objects[key]?.outline ?? 0;
    expect(tl.impact).toBe(CLIENT.attackBirth + CLIENT.moveToTarget);
    expect(at(0, 'c3')).toBe(1);
    expect(at((tl.impact ?? 0) - 1, 'c3')).toBe(1);
    expect(at(tl.impact ?? 0, 'c3')).toBe(0);
    expect(at(100, 'c12')).toBe(0);
    for (let k = 0; k < steps.count; k++) for (const o of Object.values(steps.snapshot(k).objects)) expect(o.outline).toBe(0);
  });

  it('a hero that hits gets none', () => {
    const hero = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30 ATK=3', 'T 1 10', 'F 1 20', 'E 10 O PLAY 0 BG36_HERO_101 HERO HEALTH=30',
      'M ATTACK 1 10', 'V 10 DAMAGE 3', 'f WIN 0 3', 'X 10', 'T 2 60',
    ]);
    const s = new StepScenes(hero, undefined, false);
    const k = hero.steps.findIndex((st) => st.frame.kind === 'Attack');
    expect(s.timeline(k).tracks.some((tr) => tr.prop === 'outline')).toBe(false);
  });

  it('the minion draws the band while it is outlined, under its card', () => {
    const tex = new THREE.Texture();
    const kit: Kit = { boards: { tavern: [], combat: [] }, templates: { minion: { parts: [], anchors: {} } }, ensure: () => Promise.resolve() };
    const ctx: ActorContext = {
      kit, tex: () => tex, digits: new Digits({ lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, glyphs: new Map() }, tex),
      lang: 'en', partnerWord: '', art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => id,
    };
    const a = createActor('minion', ctx);
    const o = steps.snapshot(i - 1).objects.c3;
    if (!o) throw new Error('c3');
    const band = (): THREE.Mesh | undefined => a.root.children.flatMap((c) => c.children).find((m): m is THREE.Mesh => m instanceof THREE.Mesh && m.renderOrder === 2_999_000);
    a.apply(o);
    expect(band()).toBeUndefined();
    a.apply({ ...o, outline: 1 });
    expect(band()?.visible).toBe(true);
    expect(band()?.position.y).toBeLessThan(0.011);
    a.apply({ ...o, outline: 0 });
    expect(band()?.visible).toBe(false);
  });
});

describe('the tavern actions by the client\'s data (P2g supers)', () => {
  const tavern = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'V L RESOURCES 4',
    'E 6 L PLAY 1 BG28_300 MINION ATK=1 HEALTH=1 TECH_LEVEL=1',
    'E 20 L PLAY 2 BG31_330 MINION ATK=2 HEALTH=1 TECH_LEVEL=1', 'E 21 L PLAY 3 BG31_330 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
    'E 22 B PLAY 1 BG31_330 MINION ATK=2 HEALTH=1 TECH_LEVEL=1',
    'M SELL 6', 'X 6', 'V L RESOURCES_USED 0',
    'M BUY 22', 'V L RESOURCES_USED 3', 'X 20', 'X 21', 'X 22', 'E 24 L HAND 0 BG31_330_G MINION ATK=4 HEALTH=2 TECH_LEVEL=1 PREMIUM=1',
  ]);
  const steps = new StepScenes(tavern, undefined, false);
  const sell = tavern.steps.findIndex((s) => s.frame.kind === 'Sell');
  const buy = tavern.steps.findIndex((s) => s.frame.kind === 'Buy');

  it('a sale: the minion hidden at once (no flight to Bob), its coins burst on our hero (recording 189.617), the coin to our hero', () => {
    const tl = steps.timeline(sell);
    expect(sceneAt(tl, 1).objects.c6).toBeUndefined();
    const fx = fxEvents(tl, tavern.steps[sell] as BgStep, sell);
    const hero = steps.snapshot(sell - 1).objects.c1;
    expect(fx.find((e) => e.effect === 'sell')?.place.at).toEqual([hero?.x, (hero?.y ?? 0) + (hero?.lift ?? 0), hero?.z]);
    expect(fx.find((e) => e.effect === 'coins.sell')).toMatchObject({ start: 0, place: { at: [0, 0, 0], yaw: 0, scale: 1 } });
  });

  it('a triple: the copies fly to CenterPoint and are gone at 0.35 s, the golden card comes out of it to its slot in 0.35 s', () => {
    const tl = steps.timeline(buy);
    const at = (t: number, key: string): { x: number; y: number; z: number; alpha: number } | undefined => {
      const o = sceneAt(tl, t).objects[key];
      return o ? { x: o.x, y: o.y, z: o.z, alpha: o.alpha } : undefined;
    };
    for (const key of ['c20', 'c21', 'c22']) {
      expect(at(TRIPLE.fly, key)).toMatchObject({ x: TRIPLE.center[0], y: TRIPLE.center[1], z: TRIPLE.center[2], alpha: 1 });
      expect(at(TRIPLE.gone, key)).toBeUndefined();
    }
    expect(at(TRIPLE.gone - 1, 'c24')?.alpha).toBe(0);
    expect(at(TRIPLE.gone, 'c24')).toMatchObject({ x: TRIPLE.center[0], y: TRIPLE.center[1], z: TRIPLE.center[2], alpha: 1 });
    expect(sceneAt(tl, TRIPLE.gone + 130).objects.c24?.flash).toBeGreaterThan(0);
    expect(sceneAt(tl, tl.duration)).toEqual(steps.snapshot(buy));
    const slot = steps.snapshot(buy).objects.c24;
    expect(at(TRIPLE.gone + TRIPLE.spawn, 'c24')).toMatchObject({ x: slot?.x, z: slot?.z });
    const fx = fxEvents(tl, tavern.steps[buy] as BgStep, buy);
    expect(fx.filter((e) => e.effect === 'triple.merge').map((e) => [e.key, e.run ?? '']).sort()).toEqual([['c20', ''], ['c21', ''], ['c22', '']]);
    expect(fx.find((e) => e.effect === 'triple.spawn')).toMatchObject({ key: 'c24', start: TRIPLE.gone });
    expect(fx.filter((e) => e.effect === 'triple.merge' && !e.tokenOnly)).toHaveLength(1);
    // The rays peak after the copies disappear. Keep them over the meeting point throughout the tail.
    for (const e of fx.filter((event) => event.effect === 'triple.merge')) {
      const shift = new Float64Array(3);
      expect(e.meshMotion?.(0.5, shift)).toBe(true);
      TRIPLE.center.forEach((v, i) => { expect((shift[i] ?? 0) + (e.place.at[i] ?? 0)).toBeCloseTo(v); });
    }
  });
});

describe('premium minions without a separate triple step', () => {
  it('waits for the old body to vanish before lighting a golden replacement with a new entity id', () => {
    const game = synthetic(['T 2 10', 'E 2 L PLAY 1 BG31_330 MINION', 'E 4 L HAND 1 BG28_603t SPELL',
      'M USE 4 2', 'X 4', 'Y 2', 'E 3 L PLAY 1 BG31_330_G MINION']);
    const tl = new StepScenes(game).timeline(1);
    const death = tl.tracks.find(t => t.key === 'c2' && t.lane === 'death');
    if (!death) throw new Error('missing replacement death');
    const at = death.start + death.dur;
    expect(sceneAt(tl, at - 1).objects.c3?.alpha ?? 0).toBe(0);
    expect(sceneAt(tl, at + 100).objects.c3?.summon).toBeGreaterThan(0);
    expect(fxEvents(tl, game.steps[1] as BgStep, 1).filter(e => e.effect === 'summon.premium').map(e => e.start)).toEqual([at]);
  });

  it('resolves a Discover triple in the hand after the pick and preloads its effects even without PREMIUM', () => {
    const game = synthetic(['T 2 10', 'E 2 L PLAY 1 BG31_330 MINION', 'E 3 L HAND 1 BG31_330 MINION',
      'C DISCOVER BG23_HERO_306p BG31_330,BG28_603t,BG36_345', 'c BG31_330', 'X 2', 'X 3', 'E 5 L HAND 1 BG31_330_G MINION']);
    const tl = new StepScenes(game).timeline(1);
    const events = fxEvents(tl, game.steps[1] as BgStep, 1);
    expect(neededEffects(game)).toContain('triple.spawn');
    expect(events.filter(e => e.effect === 'triple.merge').map(e => e.start)).toEqual([SCREEN_MS.discoverPick, SCREEN_MS.discoverPick]);
    const gone = SCREEN_MS.discoverPick + TRIPLE.gone;
    expect(sceneAt(tl, gone - 1).objects.c5?.alpha).toBe(0);
    expect(sceneAt(tl, gone).objects.c5).toMatchObject({ alpha: 1, z: tl.next.objects.c5?.z });
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('lights the same minion once as its frame changes even if the stats stay the same', () => {
    const game = synthetic(['T 2 10', 'E 2 L PLAY 1 BG31_330 MINION ATK=4 HEALTH=4', 'M TRIGGER 2',
      'E 2 L PLAY 1 BG31_330_G MINION ATK=4 HEALTH=4']);
    const tl = new StepScenes(game).timeline(1);
    const events = fxEvents(tl, game.steps[1] as BgStep, 1);
    expect(neededEffects(game)).toContain('summon.premium');
    expect(events.filter(e => e.effect === 'summon.premium')).toHaveLength(1);
    expect(events.some(e => e.effect === 'buff')).toBe(false);
    const at = tl.tracks.find(t => t.prop === 'golden')?.start ?? -1;
    expect(sceneAt(tl, at - 1).objects.c2?.golden).toBe(false);
    expect(sceneAt(tl, at + 100).objects.c2?.summon).toBeGreaterThan(0);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });
});

describe('a triple whose golden card is not <id>_G (review P4h m2)', () => {
  it('the copies are matched through the pack\'s cards.json: Wrath Weaver and TB_BaconUps', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'V L RESOURCES 4',
      'E 20 L PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1', 'E 21 L PLAY 2 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1',
      'E 22 B PLAY 1 BGS_004 MINION ATK=1 HEALTH=3 TECH_LEVEL=1',
      'M BUY 22', 'V L RESOURCES_USED 3', 'X 20', 'X 21', 'X 22', 'E 24 L HAND 0 TB_BaconUps_004 MINION ATK=2 HEALTH=6 TECH_LEVEL=1 PREMIUM=1',
    ]);
    const buy = replay.steps.findIndex((s) => s.frame.kind === 'Buy');
    const cards = { BGS_004: { attack: 1, health: 3, golden: 'TB_BaconUps_004', mechanics: [] }, TB_BaconUps_004: { attack: 2, health: 6, golden: null, mechanics: [] } };
    const lane = (s: StepScenes): string[] => [...new Set(s.timeline(buy).tracks.filter((t) => t.lane === 'triple').map((t) => t.key))].sort();
    expect(lane(new StepScenes(replay, cards, false))).toEqual(['c20', 'c21', 'c22', 'c24']);
    // Without the card data such a golden card is not matched (the rule of main: its glow in the hand).
    expect(lane(new StepScenes(replay, undefined, false))).toEqual([]);
  });
});
