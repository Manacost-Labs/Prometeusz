import type { BgFrame, BgStep, StepKind } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { choreograph, sceneAt, type Lane, type Timeline } from '../src/choreo.ts';
import { project } from '../src/layout.ts';
import type { SceneState } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { snapshot } from '../src/snapshot.ts';
import { KIND_MS, PART, PAUSE } from '../src/timings.ts';
import { fixtureReplay, games, synthetic } from './fixtures.ts';

const KINDS: StepKind[] = [
  'Start', 'TurnStart', 'Play', 'HeroPower', 'Use', 'Attack', 'Choice', 'End', 'Buy', 'Sell', 'Upgrade', 'Refresh',
  'Freeze', 'Move', 'CombatStart', 'Deaths', 'Trigger', 'CombatEnd',
];

/** Compares two scenes: the same objects, positions within 0.5 px of a 1600x900 frame, every other field equal. */
function expectSameScene(actual: SceneState, expected: SceneState, where: string): void {
  expect(Object.keys(actual.objects).sort(), where).toEqual(Object.keys(expected.objects).sort());
  const { objects: ao, ...ag } = actual;
  const { objects: eo, ...eg } = expected;
  expect(ag, where).toEqual(eg);
  for (const [key, e] of Object.entries(eo)) {
    const a = ao[key];
    if (!a) throw new Error(`${where}: ${key} missing`);
    const [ax, ay] = project([a.x, a.y + a.lift, a.z], 1600, 900);
    const [ex, ey] = project([e.x, e.y + e.lift, e.z], 1600, 900);
    expect(Math.abs(ax - ex), `${where} ${key} x`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(ay - ey), `${where} ${key} y`).toBeLessThanOrEqual(0.5);
    const { x: _x, y: _y, z: _z, lift: _l, scale: as, ...rest } = a;
    const { x: _ex, y: _ey, z: _ez, lift: _el, scale: es, ...erest } = e;
    expect(Math.abs(as - es), `${where} ${key} scale`).toBeLessThan(1e-6);
    expect(rest, `${where} ${key}`).toEqual(erest);
  }
}

function laneStart(tl: Timeline, lane: Lane): number | null {
  const starts = tl.tracks.filter((t) => t.lane === lane).map((t) => t.start);
  return starts.length ? Math.min(...starts) : null;
}

function emptyFrame(kind: StepKind, phase: BgFrame['phase']): BgFrame {
  return {
    index: 1, turn: 1, phase, kind, seconds: 0, cards: [], leaderboard: [], gold: 0, maxGold: 0, tier: 1, taken: 0,
    dealt: 0, place: 0, movedFrom: 0, ...(kind === 'CombatEnd' ? { result: 'WIN' as const, dealt: 3 } : {}),
  };
}

describe('timings (AC10)', () => {
  it.each(KINDS)('a %s step without consequences lasts its table time plus the pause', (kind) => {
    const phase = ['Attack', 'Deaths', 'CombatStart', 'CombatEnd'].includes(kind) ? 'Combat' : kind === 'End' ? 'End' : 'Shop';
    const frame = emptyFrame(kind, phase);
    const step: BgStep = { frame, changes: [] };
    const state = snapshot(frame, { heroPowerUsed: false });
    const tl = choreograph(state, step, state);
    expect(tl.duration).toBe(KIND_MS[kind] + PAUSE);
  });

  it('a combat end without damage (tie) lasts the tie time', () => {
    const frame: BgFrame = { ...emptyFrame('CombatEnd', 'Combat'), result: 'TIE', dealt: 0, taken: 0 };
    const state = snapshot(frame, { heroPowerUsed: false });
    expect(choreograph(state, { frame, changes: [] }, state).duration).toBe(PART.tie + PAUSE);
  });

  it('the attack is the client clip and controller timing: ready 250, move 120, recoil 483', () => {
    expect(KIND_MS.Attack).toBe(250 + 120 + 483);
  });
});

describe('the end of every step is its snapshot (AC10)', () => {
  for (const name of games) {
    it(`${name}: sceneAt(timeline, duration) equals snapshot(frame) on every step`, () => {
      const steps = new StepScenes(fixtureReplay(name));
      for (let i = 0; i < steps.count; i++) {
        const tl = steps.timeline(i);
        expectSameScene(sceneAt(tl, tl.duration), steps.snapshot(i), `${name} step ${i} ${tl.kind}`);
      }
    });

    it(`${name}: frames written over one state (no new objects per frame, review m7) equal fresh ones, back and forth`, () => {
      const steps = new StepScenes(fixtureReplay(name));
      for (let i = 0; i < steps.count; i++) {
        const tl = steps.timeline(i);
        let frame: SceneState | undefined;
        for (const t of [0, tl.duration * 0.3, tl.duration * 0.8, tl.duration * 0.1, tl.duration]) {
          const reused = sceneAt(tl, t, frame);
          if (frame) expect(reused).toBe(frame);
          frame = reused;
          expectSameScene(reused, sceneAt(tl, t), `${name} step ${i} at ${t}`);
        }
      }
    });

    it(`${name}: the scene at 0 shows the step before (objects present then stay where they were)`, () => {
      const steps = new StepScenes(fixtureReplay(name));
      for (let i = 1; i < steps.count; i++) {
        const tl = steps.timeline(i);
        const at0 = sceneAt(tl, 0);
        for (const [key, before] of Object.entries(steps.snapshot(i - 1).objects)) {
          const o = at0.objects[key];
          if (!o || !(key in tl.prev.objects)) continue;
          if (o.kind !== before.kind) continue;
          const [ax, ay] = project([o.x, o.y + o.lift, o.z], 1600, 900);
          const [bx, by] = project([before.x, before.y, before.z], 1600, 900);
          expect(Math.hypot(ax - bx, ay - by), `${name} step ${i} ${key}`).toBeLessThanOrEqual(0.5);
        }
      }
    });
  }
});

/** A synthetic combat with each case of AC11 in its own step. */
const AC11 = synthetic([
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
  'E 2 L PLAY 0 TB_BaconShop_HP_001 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 1',
  'T 1 10',
  'E 3 B PLAY 1 BG26_146 MINION ATK=2 HEALTH=2 TECH_LEVEL=1',
  'V L RESOURCES 3',
  'E 4 L PLAY 1 BG36_345 MINION ATK=3 HEALTH=3 DIVINE_SHIELD=1 TECH_LEVEL=1',
  'E 5 L PLAY 2 BG26_146 MINION ATK=3 HEALTH=5 TECH_LEVEL=1',
  'F 1 30',
  'X 3',
  'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
  'E 7 O PLAY 1 BGS_119 MINION ATK=1 HEALTH=2 DIVINE_SHIELD=1 TECH_LEVEL=1',
  'E 8 O PLAY 2 BGS_061 MINION ATK=2 HEALTH=3 TECH_LEVEL=1',
  'M ATTACK 5 8',
  'V 8 DAMAGE 3',
  'V 5 DAMAGE 2',
  'M DEATHS -',
  'Y 8',
  'E 9 O PLAY 2 BG28_603t MINION ATK=2 HEALTH=2 TECH_LEVEL=1',
  'M ATTACK 4 7',
  'V 7 DIVINE_SHIELD 0',
  'V 4 DIVINE_SHIELD 0',
  'M TRIGGER 5',
  'V 5 ATK 4',
  'V 5 HEALTH 6',
  'f WIN 0 4',
  'V 6 DAMAGE 4',
  'X 7',
  'X 9',
  'X 6',
  'T 2 60',
  'V L RESOURCES 4',
]);

function stepOf(kind: StepKind, nth = 0): { tl: Timeline; i: number } {
  const steps = new StepScenes(AC11);
  const idx = AC11.steps.map((s, i) => [s.frame.kind, i] as const).filter(([k]) => k === kind).map(([, i]) => i);
  const i = idx[nth];
  if (i === undefined) throw new Error(`no ${kind}`);
  return { tl: steps.timeline(i), i };
}

describe('combat order of wave 1 (AC11)', () => {
  it('ATTACK with damage on both cards: ready, lunge, impact, then both numbers at the impact', () => {
    const { tl } = stepOf('Attack', 0);
    const windup = laneStart(tl, 'windup');
    const lunge = laneStart(tl, 'lunge');
    const impact = laneStart(tl, 'impact');
    const damage = laneStart(tl, 'damage');
    expect(windup).toBe(0);
    expect(lunge).not.toBeNull();
    expect(impact).not.toBeNull();
    expect(lunge as number).toBeLessThan(impact as number);
    expect(damage).toBe(impact);
    expect(tl.impact).toBe(impact);
    const splatted = new Set(tl.tracks.filter((t) => t.lane === 'damage' && t.prop === 'splatValue' && t.to !== 0).map((t) => t.key));
    expect([...splatted].sort()).toEqual(['c5', 'c8']);
    const numbers = tl.tracks.filter((t) => t.lane === 'damage' && t.prop === 'splat');
    expect(Math.max(...numbers.map((t) => t.start + t.dur)) - (impact as number)).toBe(PART.damageNumber);
    expect(laneStart(tl, 'death')).toBeNull();
  });

  it('ATTACK with DIVINE_SHIELD 1 -> 0: the shields pop from the impact, no damage number', () => {
    const { tl } = stepOf('Attack', 1);
    const impact = tl.impact as number;
    const shields = tl.tracks.filter((t) => t.lane === 'shield');
    expect(shields.map((t) => t.key).sort()).toEqual(['c4', 'c7']);
    for (const t of shields) {
      expect(t.start).toBe(impact);
      expect([t.from, t.to]).toEqual([1, 0]);
    }
    expect(tl.tracks.some((t) => t.lane === 'damage')).toBe(false);
  });

  it('DEATHS with a summon: shake and vanish, then the summon lands, then neighbours close up', () => {
    const { tl } = stepOf('Deaths');
    const death = laneStart(tl, 'death');
    const summon = laneStart(tl, 'summon');
    expect(death).toBe(0);
    expect(summon).not.toBeNull();
    expect(death as number).toBeLessThanOrEqual(summon as number);
    expect(tl.tracks.filter((t) => t.lane === 'death').every((t) => t.key === 'c8')).toBe(true);
    expect(tl.tracks.filter((t) => t.lane === 'summon').every((t) => t.key === 'c9')).toBe(true);
    // The dead card is on the scene during its animation, gone at the end.
    expect(sceneAt(tl, 100).objects.c8).toBeDefined();
    expect(sceneAt(tl, tl.duration).objects.c8).toBeUndefined();
  });

  it('TRIGGER with ATK/HEALTH growth: the source flashes at 0, the grown numbers pulse after', () => {
    const { tl } = stepOf('Trigger');
    expect(laneStart(tl, 'flash')).toBe(0);
    const pulse = laneStart(tl, 'pulse');
    expect(pulse).not.toBeNull();
    expect(pulse as number).toBeGreaterThanOrEqual(PART.flash);
    const stats = tl.tracks.filter((t) => t.key === 'c5' && (t.prop === 'attack' || t.prop === 'health'));
    expect(stats.map((t) => [t.prop, t.to]).sort()).toEqual([['attack', 4], ['health', 4]]); // HEALTH 6 minus DAMAGE 2
    for (const t of stats) expect(t.start).toBe(pulse);
    // Grown numbers turn green only without the card data: plain here; the tone switch rides with the value.
  });

  it('every step keeps the wave-1 order: flash <= lunge < impact <= damage <= death <= summon <= pulse', () => {
    for (const replay of [AC11, ...games.map(fixtureReplay)]) {
      const steps = new StepScenes(replay);
      for (let i = 0; i < steps.count; i++) {
        const tl = steps.timeline(i);
        const order: Lane[] = ['flash', 'lunge', 'impact', 'damage', 'death', 'summon', 'pulse'];
        let last = -1;
        let lastLane: Lane | null = null;
        for (const lane of order) {
          const s = laneStart(tl, lane);
          if (s === null) continue;
          if (lane === 'impact' && lastLane === 'lunge') expect(s).toBeGreaterThan(last);
          else expect(s, `step ${i} ${tl.kind} ${lane}`).toBeGreaterThanOrEqual(last);
          last = s;
          lastLane = lane;
        }
        const died = replay.steps[i]?.changes.some((c) => c.kind === 'die') ?? false;
        if (!died) expect(laneStart(tl, 'death'), `step ${i} ${tl.kind}`).toBeNull();
      }
    }
  });

  it('CombatStart: Bob leaves, the opponent enters after', () => {
    const { tl } = stepOf('CombatStart');
    const leave = tl.tracks.filter((t) => t.lane === 'leave');
    expect(leave.some((t) => t.key === 'bob')).toBe(true);
    const enter = tl.tracks.filter((t) => t.key === 'c6' && t.prop === 'alpha');
    expect(enter.length).toBeGreaterThan(0);
    expect(Math.min(...enter.map((t) => t.start))).toBeGreaterThanOrEqual(Math.min(...leave.map((t) => t.start)));
    expect(tl.duration).toBe(KIND_MS.CombatStart + PAUSE);
    expect(sceneAt(tl, tl.duration).board).toBe('combat');
    expect(sceneAt(tl, 0).board).toBe('tavern');
  });

  it('CombatEnd with dealt > 0: our hero hits theirs, the number shows dealt from the impact', () => {
    const { tl } = stepOf('CombatEnd');
    expect(tl.impact).toBe(PART.heroImpact);
    const number = tl.tracks.find((t) => t.prop === 'splatValue' && t.to === 4);
    expect(number?.key).toBe('c6');
    expect(number?.start).toBe(PART.heroImpact);
    expect(tl.tracks.some((t) => t.key === 'c1' && t.lane === 'lunge')).toBe(true);
    expect(tl.duration).toBe(KIND_MS.CombatEnd + PAUSE);
  });
});

describe('the attacker goes home to its slot after the step (review M2)', () => {
  // As `M ATTACK 131 95` of an owner's replay: a minion is summoned into the attacker's row during its attack, so
  // every slot of that row moves by half a slot; the attacker must come back to its new slot, not the old one.
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
    'T 1 10',
    'F 1 20',
    'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
    'E 4 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
    'E 5 O PLAY 2 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
    'E 7 L PLAY 1 BGS_061 MINION ATK=2 HEALTH=5 TECH_LEVEL=1',
    'M ATTACK 4 7',
    'V 7 DAMAGE 3',
    'V 4 DAMAGE 2',
    'E 10 O PLAY 3 BG28_603t MINION ATK=2 HEALTH=2 TECH_LEVEL=1',
  ]);
  const steps = new StepScenes(replay);
  const i = replay.steps.findIndex((st) => st.frame.kind === 'Attack');

  it('the end of the attack is its snapshot, the attacker in its new slot', () => {
    const tl = steps.timeline(i);
    const before = steps.snapshot(i - 1).objects.c4;
    const after = steps.snapshot(i).objects.c4;
    expect(before && after && before.x !== after.x).toBe(true);
    expectSameScene(sceneAt(tl, tl.duration), steps.snapshot(i), 'attack with a summon in the row');
    const back = tl.tracks.filter((t) => t.key === 'c4' && t.prop === 'x' && t.lane === 'main');
    expect(back.map((t) => t.to)).toEqual([after?.x]);
  });
});

describe('CombatEnd LOSS (QA Q8)', () => {
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
    'T 1 10',
    'F 1 20',
    'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
    'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
    'f LOSS 5 0',
    'V 1 DAMAGE 5',
    'X 7',
    'X 6',
    'T 2 60',
  ]);
  const steps = new StepScenes(replay);
  const i = replay.steps.findIndex((st) => st.frame.kind === 'CombatEnd');

  it('the opponent hero hits ours and our hero shows taken from the impact', () => {
    const tl = steps.timeline(i);
    expect(tl.impact).toBe(PART.heroImpact);
    const number = tl.tracks.find((t) => t.prop === 'splatValue' && t.to === 5);
    expect(number?.key).toBe('c1');
    expect(number?.start).toBe(PART.heroImpact);
    expect(tl.tracks.some((t) => t.key === 'c6' && t.lane === 'lunge')).toBe(true);
    expect(tl.tracks.some((t) => t.key === 'c1' && t.lane === 'lunge')).toBe(false);
    expect(tl.duration).toBe(KIND_MS.CombatEnd + PAUSE);
  });
});

describe('tavern steps', () => {
  const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
  const find = (kind: StepKind): Timeline => {
    const i = steps.replay.steps.findIndex((s) => s.frame.kind === kind);
    return steps.timeline(i);
  };

  it('Buy: the bought card flies from Bob\'s row to the hand and turns into a hand card', () => {
    const tl = find('Buy');
    const kind = tl.tracks.find((t) => t.prop === 'kind');
    expect(kind?.from).toBe('minion');
    expect(kind?.to).toBe('hand');
    expect(kind?.start).toBe(PART.buyFlight);
    expect(tl.duration).toBeGreaterThanOrEqual(KIND_MS.Buy + PAUSE);
  });

  it('Play: hand card -> minion over the slot, then it lands', () => {
    const tl = find('Play');
    const kind = tl.tracks.find((t) => t.prop === 'kind');
    expect([kind?.from, kind?.to]).toEqual(['hand', 'minion']);
    expect(kind?.start).toBe(PART.playFlight);
  });

  it('Refresh: old offers leave first, new ones land later from left to right', () => {
    const tl = find('Refresh');
    const out = tl.tracks.filter((t) => t.lane === 'leave');
    const inn = tl.tracks.filter((t) => t.lane === 'main' && t.prop === 'alpha');
    expect(out.length).toBeGreaterThan(0);
    expect(inn.length).toBeGreaterThan(0);
    expect(Math.min(...inn.map((t) => t.start))).toBeGreaterThanOrEqual(Math.max(...out.map((t) => t.start)));
    const starts = inn.map((t) => t.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });
});
