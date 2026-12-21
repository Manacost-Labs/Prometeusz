import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BgStep } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { boardTurnAt, sceneAt, type Timeline } from '../src/choreo.ts';
import { fxEvents, fxTimes, NO_FX_TIMES } from '../src/fx/index.ts';
import { readParticles, type EffectData } from '../src/fx/types.ts';
import { EffectDef, EffectInstance } from '../src/fx/world.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { plateShown } from '../src/render/view.ts';
import { StepScenes } from '../src/scene.ts';
import { PART, VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// P4h, item 1 (review P2g M1, QA P2g Q2): a hero knocked out at the combat's end. Video 879.733 the hit, 880.183 the
// portrait gone and the crater open (State 3 of `Card_Play_Hero_EndGame_Lose_Impact`), 880.233 the debris, 881.15 the
// table still there, 881.167 it turns.

/** Our hero at 25 damage of 30 loses a combat that deals `taken`: the real order, `f`, then `V DAMAGE` and `Y` if it dies. */
function lost(taken: number): { steps: StepScenes; i: number; step: BgStep } {
  return combat([
    'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30 DAMAGE=25', 'T 1 10', 'F 1 20',
    'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
    `f LOSS ${String(taken)} 0`, `V 1 DAMAGE ${String(25 + taken)}`, ...(taken >= 5 ? ['Y 1'] : []), 'X 7', 'X 6', 'T 2 60',
  ]);
}

function combat(lines: string[]): { steps: StepScenes; i: number; step: BgStep } {
  const replay = synthetic(lines);
  const steps = new StepScenes(replay, undefined, false);
  const i = replay.steps.findIndex((s) => s.frame.kind === 'CombatEnd');
  return { steps, i, step: replay.steps[i] as BgStep };
}

// P4i item 3: 7 of the owner's 13 hero deaths have the hit's damage and `Y` in `M DEATHS` steps before `f`
// (89f72b92d567 lines 3010-3019: `M DEATHS -`, `Y 414`, `V 1 ATK 0`, `V 397 DAMAGE 37`, `M DEATHS -`, `Y 397`, `L ...`,
// `f WIN 0 10`). The scene shows them as the other order: alive until the combat end, then the hit and the explosion.
const diesBeforeF = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 DAMAGE=27',
  'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 8 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'M ATTACK 7 8', 'V 8 DAMAGE 3', 'M DEATHS -', 'Y 8', 'V 1 ATK 0', 'V 6 DAMAGE 37', 'M DEATHS -', 'Y 6',
  'L 1 - BG20_HERO_102 8 0 0 3', 'f WIN 0 10', 'X 7', 'T 2 60',
];

/** The data of `hero.death` as the pack holds it, with State 3 at `crater` s (P2g: 0.5; before it: 0). */
function heroDeath(crater: number): EffectData {
  return {
    prefab: 'Card_Play_Hero_EndGame_Lose_Impact', play: 'State 2', states: [['State 2', 0], ['State 3', crater]],
    ops: [
      { t: 0, op: 'show', node: 'Card_Play_Hero_EndGame_Lose_Impact/FX_CrackQuad', visible: true, state: 'State 2' },
      { t: crater, op: 'show', var: 'Actor', visible: false, children: true, actor: true, state: 'State 3' },
      { t: crater, op: 'play', node: 'Card_Play_Hero_EndGame_Lose_Impact/FX_FlareBurst1', state: 'State 3' },
    ],
    systems: [], materials: [], transforms: [], length: 2, runLength: 2, span: 2,
  } as unknown as EffectData;
}

describe('which hero a combat end knocks out: by the fight\'s end in the log (review P4h M1, real orders of lines)', () => {
  it('our damage written before `f` that leaves us 8: not knocked out (86b48710b2d7, step 187)', () => {
    const { steps, i } = combat([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'V 1 DAMAGE 22', 'f LOSS 13 0', 'X 7', 'X 6', 'T 2 60',
    ]);
    expect(steps.contexts[i]?.knockedOut).toBeUndefined();
    expect(steps.snapshot(i).objects.c1).toBeDefined();
  });

  it("a knocked-out player's ghost (Kel'Thuzad at 0) beaten again: not knocked out", () => {
    const { steps, i } = combat([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20',
      'E 6 O PLAY 0 TB_BaconShop_HERO_KelThuzad HERO HEALTH=30 DAMAGE=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'f WIN 0 15', 'X 7', 'X 6', 'T 2 60',
    ]);
    expect(steps.contexts[i]?.knockedOut).toBeUndefined();
    expect(steps.snapshot(i).objects.c6).toBeDefined();
  });

  it('`f WIN`, then the opponent\'s damage and `Y`: the opponent knocked out (6 of the owner\'s 7; QA P4h Q3)', () => {
    const { steps, i } = combat([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 DAMAGE=20',
      'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f WIN 0 12', 'V 6 DAMAGE 32', 'Y 6', 'X 7', 'T 2 60',
    ]);
    expect(steps.contexts[i]?.knockedOut).toBe(6);
    expect(steps.snapshot(i).objects.c6).toBeUndefined();
    expect(steps.snapshot(i).objects.c1).toBeDefined();
    expect(steps.timeline(i).tracks.some((t) => t.key === 'c6' && t.lane === 'crater')).toBe(true);
  });

  it('our hero already at 0 in the combat end\'s own frame (its damage before `f`, no `Y` after): knocked out (QA P4h Q3)', () => {
    // The lines after an attack belong to its step: the combat started with our hero alive, the combat end's frame has
    // it at 0 (the `after` branch, not `diesNext`).
    const head = [
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'M ATTACK 7 1', 'V 1 DAMAGE 30',
    ];
    const { steps, i } = combat([...head, 'f LOSS 5 0', 'X 7', 'X 6', 'R 8']);
    expect(steps.contexts[i]?.knockedOut).toBe(1);
    expect(steps.snapshot(i).objects.c1).toBeUndefined();
    // Lines with no step line before `f` belong to the combat's start: a hero dead there is a ghost (M1).
    const ghost = combat([...head.filter((l) => !l.startsWith('M ')), 'Y 1', 'f LOSS 5 0', 'X 7', 'X 6', 'R 8']);
    expect(ghost.steps.contexts[ghost.i]?.knockedOut).toBeUndefined();
    // A `Y` before `f` takes the hero out of the combat end's frame: still knocked out there (P4i, below).
    const early = combat([...head, 'M DEATHS -', 'Y 1', 'f LOSS 5 0', 'X 7', 'X 6', 'R 8']);
    expect(early.steps.contexts[early.i]?.knockedOut).toBe(1);
  });

  it('the opponent killed before `f`: knocked out by the combat end, alive and whole in the steps before it', () => {
    const { steps, i } = combat(diesBeforeF);
    expect(steps.contexts[i]?.knockedOut).toBe(6);
    expect(steps.snapshot(i).objects.c6).toBeUndefined();
    // The steps of its damage and its `Y`: the hero as it was before (3 health), not dying, no splat or vanishing.
    for (const k of [i - 2, i - 1]) {
      expect(steps.snapshot(k).objects.c6?.health, `step ${String(k)}`).toBe(3);
      const tl = steps.timeline(k);
      expect(tl.tracks.some((t) => t.key === 'c6' && (t.prop === 'alpha' || t.prop === 'splat' || t.prop === 'health'))).toBe(false);
    }
    const tl = steps.timeline(i);
    expect(tl.impact).not.toBeNull();
    expect(tl.tracks.some((t) => t.key === 'c6' && t.lane === 'crater')).toBe(true);
    expect(tl.duration - (tl.impact ?? 0)).toBe(VIDEO.heroKnockedOut);
    expect(fxEvents(tl, steps.replay.steps[i] as BgStep, i).some((e) => e.effect === 'hero.death' && e.key === 'c6')).toBe(true);
    // The table after it: no hero, as when `f` comes first.
    expect(steps.snapshot(i + 1).objects.c6).toBeUndefined();
  });

  it('a step between its `Y` and `f` (no card of the hero left): it stands there too, then explodes (review P4i m2)', () => {
    const { steps, i } = combat(diesBeforeF.flatMap((l) => (l === 'Y 6' ? [l, 'M DEATHS -'] : [l])));
    expect(steps.contexts[i]?.knockedOut).toBe(6);
    for (const k of [i - 2, i - 1]) expect(steps.snapshot(k).objects.c6?.health, `step ${String(k)}`).toBe(3);
    expect(steps.timeline(i - 1).tracks.some((t) => t.key === 'c6')).toBe(false);
    expect(steps.timeline(i).tracks.some((t) => t.key === 'c6' && t.lane === 'crater')).toBe(true);
  });

  it('no false explosion: a hero that dies before `f` of a tie or of a combat its side won, a ghost, a living hero', () => {
    // The fight's end does not say this side lost (a tie; the other result).
    for (const end of ['f TIE 0 0', 'f LOSS 4 0']) {
      const { steps, i } = combat(diesBeforeF.map((l) => (l.startsWith('f ') ? end : l)));
      expect(steps.contexts[i]?.knockedOut, end).toBeUndefined();
    }
    // Dead when the combat started (a ghost): its `Y` belongs to the combat's start.
    const ghost = combat(diesBeforeF.map((l) => (l === 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 DAMAGE=27' ? l.replace('DAMAGE=27', 'DAMAGE=30') : l)));
    expect(ghost.steps.contexts[ghost.i]?.knockedOut).toBeUndefined();
    // Damaged in the fight, never dead: no knock-out, the hero stays.
    const living = combat(diesBeforeF.filter((l) => l !== 'Y 6').map((l) => (l === 'V 6 DAMAGE 37' ? 'V 6 DAMAGE 28' : l)));
    expect(living.steps.contexts[living.i]?.knockedOut).toBeUndefined();
    expect(living.steps.snapshot(living.i).objects.c6).toBeDefined();
  });

  it('`f`, then the damage and `Y` of our hero: knocked out', () => {
    const { steps, i } = combat([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30 DAMAGE=27', 'T 1 10', 'F 1 20',
      'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
      'f LOSS 15 0', 'V 1 DAMAGE 42', 'Y 1', 'X 7', 'X 6', 'R 8',
    ]);
    expect(steps.contexts[i]?.knockedOut).toBe(1);
    expect(steps.snapshot(i).objects.c1).toBeUndefined();
  });
});

describe('a hero knocked out at the combat\'s end', () => {
  it('is gone from the snapshot of the combat end (its crater stands there), our own one also from the end step', () => {
    const { steps, i } = lost(5);
    expect(steps.contexts[i]?.knockedOut).toBe(1);
    expect(steps.snapshot(i).objects.c1).toBeUndefined();
    expect(steps.snapshot(i - 1).objects.c1).toBeDefined();
    const survived = lost(4);
    expect(survived.steps.snapshot(survived.i).objects.c1).toBeDefined();
  });

  it('stands until its crater opens 0.45 s after the hit, then is gone with its splat in that frame', () => {
    const { steps, i } = lost(5);
    const tl = steps.timeline(i);
    const impact = tl.impact ?? NaN;
    const at = (t: number): { alpha: number; splat: number } | undefined => {
      const o = sceneAt(tl, t).objects.c1;
      return o ? { alpha: o.alpha, splat: o.splat } : undefined;
    };
    expect(at(impact + VIDEO.heroCrater - 1)?.alpha).toBe(1);
    expect(at(impact + VIDEO.heroCrater - 1)?.splat).toBeGreaterThan(0);
    // Hero and splat go in the same frame (880.183: the portrait gone, the cracks shown).
    const gone = at(impact + VIDEO.heroCrater);
    expect(gone === undefined || (gone.alpha === 0 && gone.splat === 0)).toBe(true);
  });

  it('the table stays 1.42 s after the hit, 0.62 s longer than after a hit that does not knock out', () => {
    const knocked = lost(5);
    const survived = lost(4);
    const a = knocked.steps.timeline(knocked.i);
    const b = survived.steps.timeline(survived.i);
    expect(a.duration - (a.impact ?? 0)).toBe(VIDEO.heroKnockedOut);
    expect(b.duration - (b.impact ?? 0)).toBe(VIDEO.heroAfter);
    expect(a.impact).toBe(PART.heroImpact);
  });

  it("hero.death's State 3 (the debris) three frames after the crater: the old data there, P2g's 0.5 s before it (P4i)", () => {
    const { steps, i, step } = lost(5);
    const tl = steps.timeline(i);
    const crater = (tl.impact ?? NaN) + VIDEO.heroDebris;
    const start = (times = NO_FX_TIMES): number | undefined => fxEvents(steps.timeline(i), step, i, times).find((e) => e.effect === 'hero.death')?.start;
    expect(start()).toBe(crater);
    const defs = (c: number): Map<string, EffectDef> => new Map([['hero.death', new EffectDef('hero.death', heroDeath(c), () => null)]]);
    expect(fxTimes(defs(0.5)).heroCrater).toBe(500);
    expect(fxTimes(defs(0)).heroCrater).toBe(0);
    // The same timeline with the data of P2g: the events are kept by the times they were made with (review P4h m1).
    expect(fxEvents(steps.timeline(i), step, i, fxTimes(defs(0.5))).find((e) => e.effect === 'hero.death')?.start).toBe(crater - 500);
    expect(start()).toBe(crater);
    expect(fxEvents(steps.timeline(i), step, i).filter((e) => e.effect === 'hero.death')).toHaveLength(1);
    const survived = lost(4);
    expect(fxEvents(survived.steps.timeline(survived.i), survived.step, survived.i).some((e) => e.effect === 'hero.death')).toBe(false);
  });
});

describe("a socket's back plate: only the knocked-out hero's (QA P4i Q1)", () => {
  /** The scene every frame of the step at x1 and at its end. */
  const frames = (tl: Timeline): { t: number; s: SceneState }[] => {
    const out: { t: number; s: SceneState }[] = [];
    for (let t = 0; t < tl.duration; t += 1000 / 60) out.push({ t, s: sceneAt(tl, t) });
    out.push({ t: tl.duration, s: sceneAt(tl, tl.duration) });
    return out;
  };

  it('a lost combat with damage that does not knock out: the opponent flies out to hit, both sockets stay dark', () => {
    const { steps, i } = lost(4);
    const tl = steps.timeline(i);
    const home = steps.snapshot(i).objects.c6 as Obj;
    let out = false;
    for (const { t, s } of frames(tl)) {
      const hero = s.objects.c6;
      if (hero && (hero.x !== home.x || hero.z !== home.z || hero.lift !== 0)) out = true;
      expect(s.board, `t ${String(t)}`).toBe('combat');
      expect(s.crater, `t ${String(t)}`).toBe('');
      expect(plateShown('O', s) || plateShown('L', s), `t ${String(t)}`).toBe(false);
    }
    expect(out).toBe(true);
    for (let k = 0; k < steps.count; k++) expect(steps.snapshot(k).crater, `step ${String(k)}`).toBe('');
  });

  it('our hero knocked out: our plate from its crater on, the opponent\'s never; the table turns with it', () => {
    const { steps, i } = lost(5);
    const tl = steps.timeline(i);
    const crack = (tl.impact ?? NaN) + VIDEO.heroCrater;
    for (const { t, s } of frames(tl)) {
      expect(s.crater, `t ${String(t)}`).toBe(t < crack ? '' : 'L');
      expect(plateShown('L', s), `t ${String(t)}`).toBe(t >= crack);
      expect(plateShown('O', s), `t ${String(t)}`).toBe(false);
    }
    expect(steps.snapshot(i).crater).toBe('L');
    // The new turn: the plate stays while the combat table stands, the tavern has none.
    const turn = steps.timeline(i + 1);
    const at = boardTurnAt(turn) ?? NaN;
    expect(turn.kind).toBe('TurnStart');
    expect(plateShown('L', sceneAt(turn, at - 1))).toBe(true);
    for (const t of [at, turn.duration]) expect(sceneAt(turn, t).crater, `t ${String(t)}`).toBe('');
  });

  it('the opponent knocked out, after `f` or before it: its plate from its crater on, ours never', () => {
    const after = combat([
      'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'T 1 10', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30 DAMAGE=20',
      'E 7 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'f WIN 0 12', 'V 6 DAMAGE 32', 'Y 6', 'X 7', 'T 2 60',
    ]);
    for (const { steps, i } of [after, combat(diesBeforeF)]) {
      const tl = steps.timeline(i);
      const crack = (tl.impact ?? NaN) + VIDEO.heroCrater;
      for (const { t, s } of frames(tl)) {
        expect(plateShown('O', s), `t ${String(t)}`).toBe(t >= crack);
        expect(plateShown('L', s), `t ${String(t)}`).toBe(false);
      }
      // Every step of the combat before it: dark.
      for (let k = 0; k < i; k++) expect(steps.snapshot(k).crater, `step ${String(k)}`).toBe('');
    }
  });
});

// With the pack's particles.json at hand (HP_ASSETS_DIR or the owner's machine; the P2g pack: HP_ASSETS_DIR=hs-assets-next).
const PACK = process.env.HP_ASSETS_DIR ?? 'D:/HeartLens-main/hs-assets';
function packParticles(): string | null {
  try {
    const current = JSON.parse(readFileSync(join(PACK, 'current.json'), 'utf8')) as { build: string };
    const file = join(PACK, current.build, 'scene', 'particles.json');
    return existsSync(file) ? file : null;
  } catch {
    return null;
  }
}
const real = packParticles();

describe.skipIf(real === null)('hero.death of the pack (review P2g M1)', () => {
  it('placed by fxEvents, the explosion has particles before the combat end ends, none before its crater', () => {
    const doc = readParticles(JSON.parse(readFileSync(real as string, 'utf8')));
    const data = doc.effects['hero.death'];
    if (!data) throw new Error('no hero.death in the pack');
    const def = new EffectDef('hero.death', data, () => null, true);
    const drawn = (name: string): boolean | undefined => def.drawn[data.systems.findIndex((s) => s.path.endsWith(`/${name}`))];
    for (const name of ['FX_DustWave1_new', 'FX_GlowDebris', 'FX_SmokeStay']) expect(drawn(name), name).toBe(false);
    expect(drawn('FX_Rubble1')).toBe(true);
    const rubble = def.data.systems.find(s => s.path.endsWith('/FX_Rubble1'));
    expect(rubble?.emission?.bursts[0]?.count.s).toBe(12);
    expect(drawn('FX_FlareBurst1')).toBe(true);
    const times = fxTimes(new Map([['hero.death', def]]));
    const { steps, i, step } = lost(5);
    const tl = steps.timeline(i);
    const ev = fxEvents(tl, step, i, times).find((e) => e.effect === 'hero.death');
    if (!ev) throw new Error('no event');
    const inst = new EffectInstance(def, { seed: ev.seed, place: ev.place });
    const into = (ms: number): number => (ms - ev.start) / 1000;
    const crater = (tl.impact ?? NaN) + VIDEO.heroCrater;
    // The step's last frame: the debris still fly (QA P2g Q2: 0 particles at the turn of the table with P2g's data).
    expect(inst.count(into(tl.duration - 17))).toBeGreaterThan(0);
    // Nothing of it shows before the hero is hidden: State 3 lands three frames after the crater (P4i).
    expect(inst.count(into(crater - 34))).toBe(0);
    expect(ev.start + times.heroCrater).toBe((tl.impact ?? NaN) + VIDEO.heroDebris);
    expect(inst.count(into(crater + 100))).toBeGreaterThan(0);
  });
});
