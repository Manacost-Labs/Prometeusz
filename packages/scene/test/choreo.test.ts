import type { BgFrame, BgStep, StepKind } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { choreograph, sceneAt, type Lane, type Timeline, type Track } from '../src/choreo.ts';
import { HERO_STOP, MINION_STOP, OPPOSING_HERO, project } from '../src/layout.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { StepScenes } from '../src/scene.ts';
import { snapshot } from '../src/snapshot.ts';
import { PLAY_OUT } from '../src/moves.ts';
import { CLIENT, endRoundLead, KIND_MS, PART, PAUSE, SPAWN_IN, SPAWN_IN_TURN, VIDEO } from '../src/timings.ts';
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

  it('the attack: thrown when the birth state ends (533), move 120, then the recoil 483', () => {
    expect(PART.attackImpact).toBe(533 + 120);
    expect(KIND_MS.Attack).toBe(533 + 120 + 483);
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

    it(`${name}: played on from the start of each combat, the end of every step is its snapshot too`, () => {
      const steps = new StepScenes(fixtureReplay(name));
      for (let i = 0; i < steps.count; i++) {
        const tl = steps.chained(i);
        expectSameScene(sceneAt(tl, tl.duration), steps.snapshot(i), `${name} step ${i} ${tl.kind} played on`);
      }
    });

    if (name === games[0]) {
      it('a dying card whose carried splat runs past the step\'s end is gone at the end all the same (review P4f m1)', () => {
        const replay = synthetic([
          'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
          'E 4 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=2 TECH_LEVEL=1', 'E 7 L PLAY 1 BG26_146 MINION ATK=2 HEALTH=9 TECH_LEVEL=1',
          'M ATTACK 7 4', 'V 4 DAMAGE 2', 'V 7 DAMAGE 3', 'M DEATHS - -', 'Y 4', 'f WIN 0 3', 'X 2', 'T 2 60',
        ]);
        const steps = new StepScenes(replay, undefined, false);
        const i = replay.steps.findIndex((s) => s.frame.kind === 'Deaths');
        const own = steps.timeline(i).duration;
        const carry: Track[] = [{ key: 'c4', prop: 'splat', start: own - 50, dur: 200, from: 1, to: 0, ease: 'linear', lane: 'carry' }];
        const tl = choreograph(steps.snapshot(i - 1), replay.steps[i] as BgStep, steps.snapshot(i), { carry, before: replay.steps[i - 1], stars: false });
        expect(tl.duration).toBe(own);
        expect(sceneAt(tl, tl.duration - 1).objects.c4).toBeDefined();
        expect(sceneAt(tl, tl.duration).objects.c4).toBeUndefined();
      });
    }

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
    // A splat lives 1.3 s from the impact: past the step's end it switches off there and goes on in the next step.
    const tail = tl.carry.filter((t) => t.prop === 'splat');
    expect(new Set(tail.map((t) => t.key))).toEqual(new Set(['c5', 'c8']));
    expect(Math.max(...tail.map((t) => t.start + t.dur))).toBe((impact as number) + VIDEO.splat - tl.duration);
    expect(sceneAt(tl, tl.duration - 1).objects.c8?.splat).toBe(1);
    expect(sceneAt(tl, tl.duration).objects.c8?.splat).toBe(0);
    expect(laneStart(tl, 'death')).toBeNull();
  });

  it('ATTACK with DIVINE_SHIELD 1 -> 0: "−0" on both; the shields stay whole 1.13 s, then break in the next step', () => {
    const { tl } = stepOf('Attack', 1);
    const impact = tl.impact as number;
    const zero = tl.tracks.filter((t) => t.lane === 'damage' && t.prop === 'splat' && t.to === 1);
    expect(zero.map((t) => [t.key, t.start]).sort()).toEqual([['c4', impact], ['c7', impact]]);
    expect(tl.tracks.some((t) => t.prop === 'splatValue' && t.to !== 0)).toBe(false);
    expect(sceneAt(tl, tl.duration - 1).objects.c7?.shield).toBe(1);
    const rest = tl.carry.filter((t) => t.prop === 'shield');
    expect(rest.map((t) => t.key).sort()).toEqual(['c4', 'c7']);
    for (const t of rest) {
      expect(t.start + tl.duration - impact).toBe(VIDEO.shieldHold);
      expect([t.from, t.to, t.dur]).toEqual([1, 0, VIDEO.shieldGone]);
    }
  });

  it('DEATHS with a summon: the dying stand, vanish within a frame, then the summon lands, then neighbours close up', () => {
    const { tl } = stepOf('Deaths');
    const death = laneStart(tl, 'death');
    const summon = laneStart(tl, 'summon');
    expect(death).toBe(PART.deathHold);
    const vanish = tl.tracks.filter((t) => t.lane === 'death');
    expect(vanish.map((t) => [t.prop, t.from, t.to, t.dur])).toEqual([['alpha', 1, 0, VIDEO.vanish]]);
    // Played on from the attack, its splat stays on the spot after the card is gone (video 18.717 -> 19.03 s).
    const played = new StepScenes(AC11).chained(stepOf('Deaths').i);
    const after = sceneAt(played, PART.deathHold + VIDEO.vanish + 50).objects.c8;
    expect(after?.alpha).toBe(0);
    expect(after?.splat).toBe(1);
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

  it('CombatEnd with dealt > 0: our hero hits theirs after the stars, the number shows dealt from the impact', () => {
    const { tl } = stepOf('CombatEnd');
    const lead = endRoundLead(Object.values(tl.prev.objects).filter((o) => o.kind === 'minion' && o.side === 'L').length);
    expect(lead).toBeGreaterThan(0);
    // The hero rises once the last survivor's stars have burst at its gem and faded (QA K3b Q9), and hits after it.
    expect(tl.impact).toBe(lead + PART.heroImpact);
    expect(Math.min(...tl.tracks.filter((t) => t.key === 'c1' && t.prop !== 'attack' && t.prop !== 'attackTone').map((t) => t.start))).toBe(lead);
    const number = tl.tracks.find((t) => t.prop === 'splatValue' && t.to === 4);
    expect(number?.key).toBe('c6');
    expect(number?.start).toBe(lead + PART.heroImpact + VIDEO.heroSplat);
    expect(tl.duration).toBe(KIND_MS.CombatEnd + lead + PAUSE);
    expect(tl.tracks.some((t) => t.key === 'c1' && t.lane === 'lunge')).toBe(true);
  });

  it('CombatEnd: the winner’s attack gem shows its tier, then the damage from the stars’ burst, gone at the step’s end (P4f)', () => {
    const { tl } = stepOf('CombatEnd');
    const lead = endRoundLead(Object.values(tl.prev.objects).filter((o) => o.kind === 'minion' && o.side === 'L').length);
    const burst = lead - VIDEO.burstFade;
    const tier = tl.prev.tier;
    // Green, as the game draws it (review P4f m3), and as the snapshot at the end.
    expect(sceneAt(tl, burst).objects.c1?.attackTone).toBe('buffed');
    expect(sceneAt(tl, tl.duration).objects.c1?.attackTone).toBe(tl.next.objects.c1?.attackTone);
    expect(sceneAt(tl, 0).objects.c1?.attack).toBe(tier > 0 && tier < 4 ? tier : 0);
    expect(sceneAt(tl, burst - 1).objects.c1?.attack).toBe(tier > 0 && tier < 4 ? tier : 0);
    expect(sceneAt(tl, burst).objects.c1?.attack).toBe(4);
    expect(sceneAt(tl, tl.duration - 1).objects.c1?.attack).toBe(4);
    expect(sceneAt(tl, tl.duration).objects.c1?.attack).toBe(tl.next.objects.c1?.attack);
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
    const lead = endRoundLead(1);
    expect(tl.impact).toBe(lead + PART.heroImpact);
    const number = tl.tracks.find((t) => t.prop === 'splatValue' && t.to === 5);
    expect(number?.key).toBe('c1');
    expect(number?.start).toBe(lead + PART.heroImpact + VIDEO.heroSplat);
    expect(tl.tracks.some((t) => t.key === 'c6' && t.lane === 'lunge')).toBe(true);
    expect(tl.tracks.some((t) => t.key === 'c1' && t.lane === 'lunge')).toBe(false);
    expect(tl.duration).toBe(KIND_MS.CombatEnd + lead + PAUSE);
  });

  it('the stars take longer with more survivors: one stagger each', () => {
    expect(endRoundLead(3) - endRoundLead(1)).toBe(2 * VIDEO.starsStagger);
    expect(endRoundLead(0)).toBe(0);
  });
});

describe('tavern steps', () => {
  const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
  const find = (kind: StepKind): Timeline => {
    const i = steps.replay.steps.findIndex((s) => s.frame.kind === kind);
    return steps.timeline(i);
  };

  it('Buy: the bought card is its hand card as it is picked up (recording 34.4 s) and lands in the hand in 0.25 s', () => {
    const tl = find('Buy');
    const kind = tl.tracks.find((t) => t.prop === 'kind');
    expect(kind?.from).toBe('minion');
    expect(kind?.to).toBe('hand');
    expect(kind?.start).toBe(0);
    expect(PART.buyFlight).toBe(250);
    const flight = tl.tracks.filter((t) => t.key === kind?.key && t.prop === 'x');
    expect(Math.max(...flight.map((t) => t.start + t.dur))).toBe(PART.buyFlight);
    expect(tl.duration).toBeGreaterThanOrEqual(KIND_MS.Buy + PAUSE);
  });

  it('Play: hand card -> minion over the slot, then it lands', () => {
    const tl = find('Play');
    const kind = tl.tracks.find((t) => t.prop === 'kind');
    expect([kind?.from, kind?.to]).toEqual(['hand', 'minion']);
    expect(kind?.start).toBe(PLAY_OUT.drop);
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

describe('timings of the recording (gaps.md §3, AC25)', () => {
  const steps = new StepScenes(AC11);
  const at = (kind: StepKind, nth = 0): Timeline => steps.timeline(stepOf(kind, nth).i);

  it('a minion attack: risen at 0.2 s, thrown at 0.533 s, impact at 0.653 s, back in its slot 40 ms later', () => {
    const tl = at('Attack');
    const rise = tl.tracks.filter((t) => t.key === 'c5' && t.lane === 'windup');
    expect(Math.max(...rise.map((t) => t.start + t.dur))).toBe(VIDEO.readyAttack);
    expect(laneStart(tl, 'lunge')).toBe(CLIENT.attackBirth);
    expect(tl.impact).toBe(653);
    const home = tl.tracks.filter((t) => t.key === 'c5' && t.lane === 'main' && (t.prop === 'x' || t.prop === 'z'));
    for (const t of home) expect([t.start, t.dur]).toEqual([653, VIDEO.attackReturn]);
  });

  it('the dying vanish 1 s after the impact of the attack before', () => {
    const attack = at('Attack');
    const deaths = at('Deaths');
    expect(attack.duration - (attack.impact as number) + (laneStart(deaths, 'death') as number)).toBe(VIDEO.impactToDeath);
  });

  it('a splat carried into a step of the same combat plays there; a step outside it does not take it', () => {
    const attack = at('Attack');
    const deaths = steps.continued(stepOf('Deaths').i, attack);
    expect(at('Deaths').tracks.some((t) => t.lane === 'carry')).toBe(false);
    const taken = deaths.tracks.filter((t) => t.lane === 'carry');
    expect(taken.length).toBeGreaterThan(0);
    expect(taken.every((t) => attack.carry.some((c) => c.key === t.key && c.prop === t.prop))).toBe(true);
    const tavern = synthetic(['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'T 2 20']);
    const s = new StepScenes(tavern);
    const prev = s.snapshot(0);
    const tl = choreograph(prev, tavern.steps[1] as BgStep, s.snapshot(1), {
      carry: [{ key: 'c1', prop: 'splat', start: 0, dur: 100, from: 1, to: 0, ease: 'linear', lane: 'carry' }],
    });
    expect(tl.tracks.some((t) => t.lane === 'carry')).toBe(false);
  });

  it('combat start: the table turns over in 0.13 s, the first attack begins 0.48 s later', () => {
    const tl = at('CombatStart');
    expect(tl.tracks.find((t) => t.prop === 'board')?.start).toBe(VIDEO.boardSwap);
    expect(tl.duration).toBe(VIDEO.boardTurn + VIDEO.combatHold);
  });

  it('the hero hits right at the other hero', () => {
    const tl = at('CombatEnd');
    const x = tl.tracks.find((t) => t.key === 'c1' && t.lane === 'lunge' && t.prop === 'x');
    const z = tl.tracks.find((t) => t.key === 'c1' && t.lane === 'lunge' && t.prop === 'z');
    const target = tl.prev.objects.c6 ?? { x: OPPOSING_HERO.center[0], z: OPPOSING_HERO.center[2] };
    expect(Math.hypot((x?.to as number) - target.x, (z?.to as number) - target.z)).toBeCloseTo(HERO_STOP, 6);
    expect(x?.dur).toBe(CLIENT.moveToTarget);
    const back = tl.tracks.filter((t) => t.key === 'c1' && t.lane === 'tail' && t.ease === 'outExpo');
    expect(back.every((t) => t.dur === CLIENT.heroMoveBack)).toBe(true);
  });
});

describe("the hero's own attack before the combat end (fixture battlegrounds-steps)", () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const ends = replay.steps.map((s, i) => [s, i] as const).filter(([s]) => s.frame.kind === 'CombatEnd').map(([, i]) => i);

  it('one hit: the combat end after it does not throw the hero again, and the table turns 0.8 s after the impact', () => {
    let seen = 0;
    for (const i of ends) {
      const before = steps.timeline(i - 1);
      if (before.kind !== 'Attack' || before.tracks.every((t) => t.lane !== 'tail')) continue;
      const end = steps.timeline(i);
      expect(end.tracks.some((t) => t.lane === 'lunge'), `step ${i}`).toBe(false);
      expect(end.duration).toBe(PART.afterHeroAttack + PAUSE);
      expect(before.duration - (before.impact as number) + end.duration).toBe(VIDEO.heroAfter);
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('tavern rows from Bob (recording 10:59.38, 7:22.77)', () => {
  const steps = new StepScenes(fixtureReplay('battlegrounds-steps'));
  const find = (kind: StepKind): Timeline => steps.timeline(steps.replay.steps.findIndex((s) => s.frame.kind === kind));

  it('refresh: the old row is gone from the first frame (659.383 -> 659.400); the new one shows tiny on the row under Bob and spreads, in place at 0.27 s', () => {
    const tl = find('Refresh');
    const out = tl.tracks.filter((t) => t.lane === 'leave' && t.prop === 'alpha');
    expect(out.length).toBeGreaterThan(0);
    expect(Math.max(...out.map((t) => t.start + t.dur))).toBe(0);
    for (const t of out) expect(sceneAt(tl, 1).objects[t.key]).toBeUndefined();
    const fly = tl.tracks.filter((t) => t.lane === 'main' && t.prop === 'x').sort((a, b) => a.start - b.start);
    expect(fly.length).toBeGreaterThan(1);
    expect(fly[0]?.from).toBe(OPPOSING_HERO.center[0]);
    expect(fly[0]?.start).toBe(VIDEO.rowAppear);
    for (const t of fly) expect(t.start + t.dur).toBe(VIDEO.rowIn);
    // On the row's line from the start (no z); size and height by `refresh.in`'s clip (QA on hs-assets-next).
    const keys = new Set(fly.map((t) => t.key));
    expect(tl.tracks.some((t) => keys.has(t.key) && t.prop === 'z')).toBe(false);
    const key = fly[0]?.key as string;
    const z = tl.next.objects[key] as Obj;
    const at = (t: number): Obj => sceneAt(tl, t).objects[key] as Obj;
    const s = VIDEO.rowAppear;
    expect(at(s).scale).toBeCloseTo(z.scale * VIDEO.rowFrom, 6);
    expect(at(s + SPAWN_IN.peak).scale).toBeCloseTo(z.scale * SPAWN_IN.size, 6);
    expect(at(s + SPAWN_IN.peak).lift).toBeCloseTo(z.lift + SPAWN_IN.height, 6);
    expect(at(s + SPAWN_IN.down).scale).toBeCloseTo(z.scale, 6);
    expect(at(s + SPAWN_IN.down).lift).toBeCloseTo(z.lift + SPAWN_IN.float, 6);
    // The float lands and the tier flags show within the step, as played (QA P4h Q1: +850 ms, recording 660.233)...
    expect(z.tier).toBeGreaterThan(0);
    expect(at(s + SPAWN_IN.flag - 1).tier).toBe(0);
    expect(at(s + SPAWN_IN.flag).tier).toBe(z.tier);
    expect(at(s + SPAWN_IN.hover).lift).toBeCloseTo(z.lift + SPAWN_IN.float, 6);
    expect(at(s + (SPAWN_IN.hover + SPAWN_IN.land) / 2).lift).toBeLessThan(z.lift + SPAWN_IN.float);
    expect(at(s + SPAWN_IN.land)).toMatchObject({ lift: z.lift, scale: z.scale });
    const last = Math.max(...fly.map((t) => t.start));
    expect(tl.duration).toBe(last + SPAWN_IN.flag + PAUSE);
    // ...nothing carried on: the step's last frame is the snapshot, the next step starts from it without a jump.
    expect(tl.carry.filter((t) => keys.has(t.key))).toEqual([]);
    expect(at(tl.duration - 1)).toMatchObject({ lift: z.lift, tier: z.tier, scale: z.scale, x: z.x });
    const i = steps.replay.steps.findIndex((st) => st.frame.kind === 'Refresh');
    const next = steps.continued(i + 1, tl);
    expect(sceneAt(next, 0).objects[key]).toMatchObject({ lift: z.lift, tier: z.tier, scale: z.scale, x: z.x });
  });

  it("refresh: each new offer wobbles by one of SpawnIn's three clips, picked by its card's id, upright as it lands (P4i; review P4i m1)", () => {
    const tl = find('Refresh');
    const fly = tl.tracks.filter((t) => t.lane === 'main' && t.prop === 'x');
    const variants = new Set<number>();
    for (const f of fly) {
      const z = tl.next.objects[f.key] as Obj;
      const turn = SPAWN_IN_TURN[z.id % SPAWN_IN_TURN.length] ?? [];
      variants.add(z.id % SPAWN_IN_TURN.length);
      const at = (t: number): Obj => sceneAt(tl, t).objects[f.key] as Obj;
      // Every key of the clip: its lean about X (`tilt`) and its turn about Z (`roll`), from the offer's first frame.
      for (const [ms, x, zz] of turn) {
        expect(at(f.start + ms).tilt, `${f.key} ${String(ms)}`).toBeCloseTo(x, 6);
        expect(at(f.start + ms).roll, `${f.key} ${String(ms)}`).toBeCloseTo(zz, 6);
      }
      expect(Math.max(...turn.map(([, x]) => Math.abs(x)))).toBeGreaterThan(10);
      expect(at(tl.duration)).toMatchObject({ tilt: 0, roll: 0 });
    }
    // The fixture's row has offers of more than one clip: the pick is by the id, not one clip for all.
    expect(variants.size).toBeGreaterThan(1);
  });

  it('a new turn after a combat: the table turns over in 0.13 s, then the row is in place 0.27 s later', () => {
    const i = steps.replay.steps.findIndex((st, k) => st.frame.kind === 'TurnStart' && steps.snapshot(k - 1).board === 'combat');
    const tl = steps.timeline(i);
    expect(tl.tracks.find((t) => t.prop === 'board')?.start).toBe(VIDEO.boardSwap);
    const fly = tl.tracks.filter((t) => t.lane === 'main' && t.prop === 'x');
    for (const t of fly) expect(t.start + t.dur).toBe(VIDEO.boardTurn + VIDEO.rowIn);
  });
});

describe('carried effects give way to the step\'s own (review M1, m1)', () => {
  it('a card hit in two attacks running: the carried splat keeps its "−2" until the next attack takes it off', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
      'T 1 10',
      'F 1 30',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 5 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=9 TECH_LEVEL=1',
      'E 7 O PLAY 1 BGS_061 MINION ATK=3 HEALTH=9 TECH_LEVEL=1',
      'E 8 O PLAY 2 BGS_061 MINION ATK=2 HEALTH=9 TECH_LEVEL=1',
      'M ATTACK 5 8',
      'V 8 DAMAGE 1',
      'V 5 DAMAGE 2',
      'M ATTACK 7 5',
      'V 5 DAMAGE 5',
      'V 7 DAMAGE 3',
    ]);
    const steps = new StepScenes(replay);
    const i = replay.steps.findLastIndex((st) => st.frame.kind === 'Attack');
    const tl = steps.chained(i);
    const early = sceneAt(tl, VIDEO.splatFade / 2).objects.c5;
    expect(early?.splat).toBeGreaterThan(0);
    expect(early?.splatValue).toBe(2);
    expect(sceneAt(tl, VIDEO.splatFade + 1).objects.c5?.splat).toBe(0);
    const hit = sceneAt(tl, (tl.impact as number) + VIDEO.splatGrow).objects.c5;
    expect([hit?.splat, hit?.splatValue]).toEqual([1, 3]);
  });

  it('on every fixture played on: a splat of 0 only on a card whose divine shield broke in the combat', () => {
    for (const name of games) {
      const steps = new StepScenes(fixtureReplay(name));
      let broke = new Set<string>();
      for (let i = 0; i < steps.count; i++) {
        if (steps.replay.steps[i]?.frame.kind === 'CombatStart') broke = new Set();
        const before = steps.snapshot(i - 1);
        for (const [key, o] of Object.entries(steps.snapshot(i).objects)) if (before.objects[key]?.shield === 1 && o.shield === 0) broke.add(key);
        const tl = steps.chained(i);
        for (const t of [0, 50, 300, 700, tl.duration * 0.9]) {
          for (const o of Object.values(sceneAt(tl, t).objects)) {
            if (o.splat > 0 && o.splatValue === 0) expect(broke.has(o.key), `${name} step ${i} at ${t} ${o.key}`).toBe(true);
          }
        }
      }
    }
  });

  it('a shield given back after it broke is not taken again by the carried break (AC10)', () => {
    const replay = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30',
      'T 1 10',
      'F 1 30',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 5 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=9 TECH_LEVEL=1',
      'E 7 O PLAY 1 BGS_061 MINION ATK=3 HEALTH=9 DIVINE_SHIELD=1 TECH_LEVEL=1',
      'M TRIGGER 7',
      'V 7 DIVINE_SHIELD 0',
      'M TRIGGER 7',
      'V 7 DIVINE_SHIELD 1',
      'M ATTACK 5 7',
      'V 5 DAMAGE 3',
    ]);
    const steps = new StepScenes(replay);
    for (let i = 0; i < steps.count; i++) {
      const tl = steps.chained(i);
      expectSameScene(sceneAt(tl, tl.duration), steps.snapshot(i), `step ${i} ${tl.kind}`);
    }
    const again = replay.steps.findLastIndex((st) => st.frame.kind === 'Trigger');
    expect(steps.chained(again).carry.some((t) => t.key === 'c7' && t.prop === 'shield')).toBe(false);
  });
});

describe("the hero's attack (recording 1136 -> 1175, clip HeroAttack_Attack_Friendly)", () => {
  const replay = fixtureReplay('battlegrounds-steps');
  const steps = new StepScenes(replay);
  const heroAttacks = replay.steps.map((_, i) => i).filter((i) => steps.timeline(i).tracks.some((t) => t.lane === 'tail' && t.prop === 'x'));
  const at = (o: SceneState['objects'][string] | undefined): [number, number] => project([o?.x ?? 0, (o?.y ?? 0) + (o?.lift ?? 0), o?.z ?? 0], 1920, 1080);

  it('rises, is thrown at 0.15 s, hits at 0.27 s leaning: ours back 36° (frame 1153), the opponent the other way (its clip); upright 83 ms later', () => {
    expect(heroAttacks.length).toBeGreaterThan(0);
    const sides = new Set<string>();
    for (const i of heroAttacks) {
      const tl = steps.timeline(i);
      const hero = tl.tracks.find((t) => t.lane === 'tail' && t.prop === 'x')?.key as string;
      const side = tl.prev.objects[hero]?.side ?? 'L';
      sides.add(side);
      expect(tl.impact).toBe(VIDEO.heroThrow + CLIENT.moveToTarget);
      // Review P4c m8: HeroAttack_Attack_Opponent leans -45.7° from 4.92 high, the friendly clip +32.9° from 5.46.
      expect(sceneAt(tl, tl.impact as number).objects[hero]?.tilt).toBeCloseTo(side === 'O' ? CLIENT.heroTiltOpponent : VIDEO.heroLean, 6);
      expect(sceneAt(tl, VIDEO.heroRise).objects[hero]?.lift).toBeCloseTo(side === 'O' ? CLIENT.heroHighOpponent : CLIENT.heroHigh, 6);
      expect(sceneAt(tl, (tl.impact as number) + CLIENT.heroTiltBack).objects[hero]?.tilt).toBe(0);
    }
    expect([...sides].sort()).toEqual(['L', 'O']);
  });

  it('played on, its way back runs on into the combat end: no jump at the steps\' edges (review m2)', () => {
    for (const i of heroAttacks) {
      const tl = steps.chained(i);
      const hero = tl.tracks.find((t) => t.lane === 'tail' && t.prop === 'x')?.key as string;
      const end = steps.continued(i + 1, tl);
      const [ax, ay] = at(sceneAt(tl, tl.duration - 0.01).objects[hero]);
      const [bx, by] = at(sceneAt(end, 0).objects[hero]);
      expect(Math.hypot(ax - bx, ay - by), `step ${i}`).toBeLessThan(1);
      const [cx, cy] = at(sceneAt(end, end.duration - 0.01).objects[hero]);
      const [dx, dy] = at(steps.snapshot(i + 1).objects[hero]);
      expect(Math.hypot(cx - dx, cy - dy), `step ${i + 1}`).toBeLessThan(1);
    }
  });

  it('a minion stops short of its target as far as the frames touch (frame 881)', () => {
    const tl = new StepScenes(AC11).timeline(stepOf('Attack').i);
    const x = tl.tracks.find((t) => t.key === 'c5' && t.lane === 'lunge' && t.prop === 'x');
    const z = tl.tracks.find((t) => t.key === 'c5' && t.lane === 'lunge' && t.prop === 'z');
    const target = tl.prev.objects.c8;
    expect(Math.hypot((x?.to as number) - (target?.x ?? 0), (z?.to as number) - (target?.z ?? 0))).toBeCloseTo(MINION_STOP, 6);
  });
});

describe('P4d: the summon as the client plays it (AllyInPlaySpawn, Actor_Summon_In, Card_Play_Ally_Spawn_Minion)', () => {
  it('high over its slot unseen, hangs, shows as it drops leaning and turning by the clip, lands upright; the glow fades in and out', () => {
    const { tl } = stepOf('Deaths', 0);
    const key = 'c9';
    const start = tl.tracks.find((t) => t.key === key && t.prop === 'alpha')?.start as number;
    const at = (t: number): SceneState['objects'][string] => sceneAt(tl, start + t).objects[key] as SceneState['objects'][string];
    const k = tl.next.objects[key]?.scale as number;
    // Unseen while it hangs and most of its drop, faint in 980, see-through in 981-986, whole as it lands in 987 (m4).
    expect(at(1).alpha).toBe(0);
    expect(at(VIDEO.summonShows).alpha).toBe(0);
    expect(at(380).alpha).toBeLessThan(0.25);
    expect(at((VIDEO.summonShows + CLIENT.spawn) / 2).alpha).toBeCloseTo(0.5, 6);
    expect(at(CLIENT.spawn).alpha).toBe(1);
    expect(at(0).lift).toBeCloseTo(3.205 * k, 3);
    expect(at(CLIENT.spawnHang).lift).toBeCloseTo(3.057 * k, 3);
    // The clip's turn at its keys: 41.3° about X and 19.8° about Z at 0.4 s, 49.6° and 10.3° at 0.467 s.
    expect(at(400).tilt).toBeCloseTo(-41.3, 6);
    expect(at(400).roll).toBeCloseTo(19.8, 6);
    expect(at(467).tilt).toBeCloseTo(-49.6, 6);
    expect(at(467).roll).toBeCloseTo(10.3, 6);
    expect(at(CLIENT.spawn).lift).toBe(0);
    expect(at(CLIENT.spawn).tilt).toBe(0);
    expect(at(CLIENT.spawn).roll).toBe(0);
    expect(at(CLIENT.summonGlowIn).summon).toBeCloseTo(1, 6);
    expect(at(CLIENT.summonGlowIn + CLIENT.summonGlowOut).summon).toBe(0);
  });

  it('a deathrattle’s summon starts 0.217 s after its minion vanished; the step ends as before (frames 945 -> 958 -> 1022)', () => {
    const { tl } = stepOf('Deaths', 0);
    const vanish = tl.tracks.find((t) => t.lane === 'death' && t.prop === 'alpha') as { start: number; dur: number };
    const start = tl.tracks.find((t) => t.key === 'c9' && t.prop === 'alpha')?.start as number;
    expect(start).toBe(vanish.start + vanish.dur + VIDEO.summonAfterDeath);
    expect(tl.duration).toBeGreaterThanOrEqual(start + CLIENT.summonIn - VIDEO.summonAfterDeath + PAUSE);
    expect(tl.duration).toBe(Math.max(KIND_MS.Deaths, vanish.start + vanish.dur + CLIENT.summonIn) + PAUSE);
  });
});

describe('P4d: carried splats fade from where they are (review P4c m7)', () => {
  // The second Attack of AC11 takes over a splat of c5, which it does not hit, as the steps before left it running.
  const steps = new StepScenes(AC11);
  const i = AC11.steps.map((s, k) => [s.frame.kind, k] as const).filter(([k]) => k === 'Attack').map(([, k]) => k)[1] as number;
  const play = (carry: Track[]): Timeline => choreograph(steps.snapshot(i - 1), AC11.steps[i] as BgStep, steps.snapshot(i), { carry });
  const fade = (start: number): Track => ({ key: 'c5', prop: 'splat', start, dur: 90, from: 1, to: 0, ease: 'linear', lane: 'carry' });
  const reset = (start: number): Track => ({ key: 'c5', prop: 'splatValue', start, dur: 0, from: 2, to: 0, ease: 'step', lane: 'carry' });

  it('a fade that had begun goes on from where it is, never brighter, the number kept while it shows', () => {
    const tl = play([fade(-30), reset(60)]);
    const at0 = sceneAt(tl, 0).objects.c5?.splat ?? 0;
    expect(at0).toBeCloseTo(2 / 3, 6);
    for (let t = 0; t <= 100; t += 2) {
      const o = sceneAt(tl, t).objects.c5;
      expect(o?.splat ?? 0).toBeLessThanOrEqual(at0 + 1e-9);
      if ((o?.splat ?? 0) > 0.001) expect(o?.splatValue).toBe(2);
    }
    expect(sceneAt(tl, 60).objects.c5?.splat).toBe(0);
  });

  it('a splat whose number the carry already took: gone at once, no "−0"', () => {
    const tl = play([fade(-30), reset(-10)]);
    for (let t = 0; t <= 100; t += 2) expect(sceneAt(tl, t).objects.c5?.splat).toBe(0);
  });

  it('a "−0" of a broken shield still fades as a splat (its number is 0 from the start)', () => {
    const zero: Track = { key: 'c5', prop: 'splatValue', start: -500, dur: 0, from: 0, to: 0, ease: 'step', lane: 'carry' };
    const tl = play([{ ...fade(-500), start: 1500 }, zero]);
    expect(sceneAt(tl, 0).objects.c5?.splat).toBe(1);
    expect(sceneAt(tl, VIDEO.splatFade).objects.c5?.splat).toBe(0);
  });
});

describe('P4d: by the recording', () => {
  it('new offers start in a compact line from under Bob to the right (frame 39568)', () => {
    const { tl } = stepOf('TurnStart', 0);
    const xs = tl.tracks.filter((t) => t.prop === 'x' && t.lane === 'main' && tl.next.objects[t.key]?.side === 'B').map((t) => t.from as number);
    expect(xs.length).toBeGreaterThan(0);
    xs.forEach((x, i) => { expect(x).toBeCloseTo(OPPOSING_HERO.center[0] + i * 0.77, 6); });
  });

  it('the attacker is x1.18 at its impact (recording x1.16-1.20), x1.14 when ready', () => {
    const { tl } = stepOf('Attack', 0);
    const key = tl.tracks.find((t) => t.lane === 'windup' && t.prop === 'pop')?.key as string;
    expect(sceneAt(tl, VIDEO.readyAttack).objects[key]?.pop).toBeCloseTo(1, 6);
    expect(sceneAt(tl, tl.impact as number).objects[key]?.pop).toBeCloseTo(VIDEO.attackGrow, 6);
    expect(1 + 0.14 * VIDEO.attackGrow).toBeCloseTo(1.18, 2);
  });

  it('the leaderboard frame glows from the first combat on (0:13.5), not before', () => {
    const steps = new StepScenes(AC11);
    const first = AC11.steps.findIndex((s) => s.frame.kind === 'CombatStart');
    for (let i = 0; i < AC11.steps.length; i++) expect(steps.snapshot(i).glow).toBe(i >= first ? 1 : 0);
  });
});

describe('P4f: a hit as the recording and the client play it (AllyAttack_IMPACT_Hit, splats, gems)', () => {
  const replay = synthetic([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 ARMOR=5',
    'E 4 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=5 TECH_LEVEL=1', 'E 5 O PLAY 2 BG26_146 MINION ATK=3 HEALTH=5 DIVINE_SHIELD=1 TECH_LEVEL=1',
    'E 7 L PLAY 1 BG26_146 MINION ATK=2 HEALTH=9 TECH_LEVEL=1',
    'M ATTACK 7 4', 'V 4 DAMAGE 2', 'V 7 DAMAGE 3',
    'M ATTACK 7 5', 'V 5 DIVINE_SHIELD 0', 'V 7 DAMAGE 6',
    'M ATTACK 1 2', 'V 2 ARMOR 2',
    'f WIN 0 3', 'X 2', 'T 2 60',
  ]);
  const steps = new StepScenes(replay);
  const attacks = replay.steps.map((s, i) => (s.frame.kind === 'Attack' ? i : -1)).filter((i) => i >= 0);
  const at = (i: number, t: number, key: string): Obj => sceneAt(steps.timeline(i), t).objects[key] as Obj;

  it('the hit minion bounces twice, grows and rocks by the clip; no shake', () => {
    const i = attacks[0] as number;
    const impact = steps.timeline(i).impact as number;
    const k = steps.snapshot(i).objects.c4?.scale as number;
    expect(at(i, impact + 250, 'c4').lift).toBeCloseTo(0.36 * k, 6);
    expect(at(i, impact + 333, 'c4').lift).toBeCloseTo(0, 6);
    expect(at(i, impact + 383, 'c4').lift).toBeCloseTo(0.318 * k, 6);
    expect(at(i, impact + 250, 'c4').pop).toBeCloseTo(0.152 / 0.14, 6);
    expect(at(i, impact + 250, 'c4').tilt).toBeCloseTo(-22.4, 6);
    expect(at(i, impact + 250, 'c4').roll).toBeCloseTo(-14.4, 6);
    expect(at(i, impact + 383, 'c4').tilt).toBeCloseTo(14.6, 6);
    const rest = at(i, impact + CLIENT.impactHit, 'c4');
    expect([rest.lift, rest.pop, rest.tilt, rest.roll]).toEqual([0, 0, 0, 0]);
    expect('shake' in rest).toBe(false);
  });

  it('a minion the hit kills stands: no clip (recording 1061-1092, QA P4f Q1)', () => {
    const kill = synthetic([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 2 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      'E 4 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=2 TECH_LEVEL=1', 'E 7 L PLAY 1 BG26_146 MINION ATK=2 HEALTH=9 TECH_LEVEL=1',
      'M ATTACK 7 4', 'V 4 DAMAGE 2', 'V 7 DAMAGE 3', 'M DEATHS - -', 'Y 4', 'f WIN 0 3', 'X 2', 'T 2 60',
    ]);
    const i = kill.steps.findIndex((st) => st.frame.kind === 'Attack');
    const tl = new StepScenes(kill).timeline(i);
    expect(tl.tracks.filter((tr) => tr.key === 'c4' && ['lift', 'pop', 'tilt', 'roll'].includes(tr.prop) && tr.lane === 'impact')).toEqual([]);
    // It still shows its new number and its splat.
    expect(tl.tracks.some((tr) => tr.key === 'c4' && tr.prop === 'splat')).toBe(true);
  });

  it('a divine shield takes the hit without the clip; so does a hero (recording 881-893, 1153-1172)', () => {
    const shielded = steps.timeline(attacks[1] as number).tracks.filter((tr) => tr.key === 'c5' && tr.lane === 'impact');
    expect(shielded).toEqual([]);
    const hero = steps.timeline(attacks[2] as number).tracks.filter((tr) => tr.key === 'c2' && ['lift', 'pop', 'tilt', 'roll', 'hurt'].includes(tr.prop));
    expect(hero).toEqual([]);
  });

  it('a splat shows small, swells to 1.32x, dips to 0.82x and settles (882 -> 888 -> 897 -> 906; P4q)', () => {
    const i = attacks[0] as number;
    const impact = steps.timeline(i).impact as number;
    const first = at(i, impact + 17, 'c4').splat;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.5);
    expect(at(i, impact + 50, 'c4').splat).toBeCloseTo(0.95, 2);
    expect(at(i, impact + 100, 'c4').splat).toBeCloseTo(1.32, 2);
    expect(at(i, impact + 75, 'c4').splat).toBeLessThan(1.32);
    expect(at(i, impact + 250, 'c4').splat).toBeCloseTo(0.82, 2);
    expect(at(i, impact + 175, 'c4').splat).toBeGreaterThan(0.82);
    expect(at(i, impact + VIDEO.splatGrow, 'c4').splat).toBeCloseTo(1, 6);
  });

  it('the hit minions\' health gems jump with their numbers, the attacker\'s too', () => {
    const i = attacks[0] as number;
    const impact = steps.timeline(i).impact as number;
    const up = VIDEO.hurt * 0.4;
    for (const key of ['c4', 'c7']) {
      expect(at(i, impact + up, key).hurt).toBeCloseTo(1, 6);
      expect(at(i, impact + up, key).health).toBe(steps.snapshot(i).objects[key]?.health);
      expect(at(i, impact + VIDEO.hurt, key).hurt).toBe(0);
    }
  });

  it('the attacking hero shows its attack on its gem through its step (recording 1136-1165)', () => {
    const i = attacks[2] as number;
    const tl = steps.timeline(i);
    expect(at(i, 1, 'c1').attack).toBe(3);
    expect(at(i, tl.duration - 1, 'c1').attack).toBe(3);
    expect(sceneAt(tl, tl.duration).objects.c1?.attack).toBe(steps.snapshot(i).objects.c1?.attack);
  });
});
