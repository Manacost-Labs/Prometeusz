import { describe, expect, it } from 'vitest';
import type { BgStep } from '@hearthpulse/hpr';
import { Builder, choreograph, sceneAt, type Timeline } from '../src/choreo.ts';
import { battlecry, LOOK_MAX, lookTurns } from '../src/looks.ts';
import { type Obj, type ObjKind, type SceneState } from '../src/model.ts';
import { DETAIL_MS } from '../src/render/details.ts';
import { neededTemplates, StepScenes } from '../src/scene.ts';
import { type CardBook, emptyState } from '../src/snapshot.ts';
import { PLAY_OUT } from '../src/moves.ts';
import { PAUSE, VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';

// The changes of a look (docs/scene.md): what S3 draws by `*Turn` runs wherever the look's own field switches.
const TABLE = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_046 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 1', 'L 2 O BG20_HERO_102 2 30 0 1', 'T 1 10', 'V L RESOURCES 10', 'V L PLAYER_TECH_LEVEL 1',
  'E 20 L PLAY 1 BGS_061 MINION ATK=1 HEALTH=9', 'E 21 L PLAY 2 BGS_061 MINION ATK=1 HEALTH=9',
];
const game = (...lines: string[]): StepScenes => new StepScenes(synthetic([...TABLE, ...lines]), BOOK);
const BOOK = {
  BGS_061: { attack: 1, health: 1, golden: null, mechanics: ['BATTLECRY'] },
  BG_LEGEND: { attack: 1, health: 1, golden: null, mechanics: [], elite: true },
} satisfies CardBook;
const stepOf = (s: StepScenes, kind: string, nth = 0): number =>
  s.replay.steps.map((x, k) => (x.frame.kind === kind ? k : -1)).filter((k) => k >= 0)[nth] as number;
const at = (tl: Timeline, t: number, key: string): Obj => sceneAt(tl, t).objects[key] as Obj;

const still = game('M TRIGGER 21', 'V 21 ATK 2');
const trigger = stepOf(still, 'Trigger');
const step = still.replay.steps[trigger] as BgStep;
const base = still.snapshot(trigger).objects;
const minion = base.c20 as Obj;

/** A trigger's step that changes one object `was` -> `is`. */
function change(kind: ObjKind, was: Partial<Obj>, is: Partial<Obj>): Timeline {
  const state = (o: Partial<Obj>): SceneState => ({ ...emptyState(), phase: 'Shop', objects: { x: { ...minion, key: 'x', kind, ...o } } });
  return choreograph(state(was), step, state(is));
}

const CASES: readonly [string, ObjKind, keyof Obj, Partial<Obj>, Partial<Obj>, number][] = [
  ['hero power used', 'heroPower', 'usedTurn', { used: false }, { used: true }, 533],
  ['hero power restored', 'heroPower', 'usedTurn', { used: true }, { used: false }, 433],
  ['taunt comes', 'minion', 'tauntTurn', { taunt: false }, { taunt: true }, 2000],
  ['taunt breaks', 'minion', 'tauntTurn', { taunt: true }, { taunt: false }, 1200],
  ['divine shield comes', 'minion', 'shieldTurn', { shield: 0 }, { shield: 1 }, 1100],
  ['stealth fades', 'minion', 'stealthTurn', { stealth: true }, { stealth: false }, 500],
  ['reborn comes', 'minion', 'rebornTurn', { reborn: false }, { reborn: true }, 1733],
  ['silenced', 'minion', 'silenceTurn', { silenced: false }, { silenced: true }, 500],
  ['silence gone', 'minion', 'silenceTurn', { silenced: true }, { silenced: false }, 500],
  ['dormant', 'minion', 'dormantTurn', { dormant: false }, { dormant: true }, 1833],
  ['awake', 'minion', 'dormantTurn', { dormant: true }, { dormant: false }, 1000],
  ['spellburst done', 'minion', 'burstTurn', { spellburst: true }, { spellburst: false }, 400],
  ['frenzy done', 'minion', 'burstTurn', { frenzy: true }, { frenzy: false }, 400],
  ['armor comes', 'hero', 'armorTurn', { armor: 0 }, { armor: 5 }, 1150],
  ['armor gone', 'hero', 'armorTurn', { armor: 5 }, { armor: 0 }, 1133],
];

describe('the changes of a look', () => {
  it.each(CASES)('%s: its turn runs 0 to 1 from the switch, and ends at rest', (_, kind, turn, was, is, ms) => {
    const tl = change(kind, was, is);
    const field = Object.keys(is)[0] as keyof Obj;
    const track = tl.tracks.find((t) => t.prop === turn && t.dur > 0);
    expect(track).toMatchObject({ key: 'x', from: 0, to: 1, dur: ms, ease: 'linear', lane: 'look' });
    const start = track?.start as number;
    // Before the switch the old look stands whole; from it the new one, at the turn's share.
    if (start > 0) expect(at(tl, start - 1, 'x')).toMatchObject({ [field]: was[field], [turn]: 1 });
    expect(at(tl, start, 'x')).toMatchObject({ [field]: is[field], [turn]: 0 });
    const mid = Math.min(ms / 2, (tl.duration - start) / 2);
    expect(at(tl, start + mid, 'x')[turn]).toBeCloseTo(mid / ms, 5);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
    // It asks for no more time than the step without it had.
    expect(tl.duration).toBe(change(kind, {}, {}).duration);
    expect(tl.carry.filter((t) => t.prop === turn).every((t) => t.start + t.dur === start + ms - tl.duration)).toBe(true);
  });

  it.each(CASES)('%s: any moment looks the same however it is reached', (_, kind, _turn, was, is) => {
    const tl = change(kind, was, is);
    let kept: SceneState | undefined;
    for (const share of [0.9, 0.1, 0.5, 0, 1, 0.3]) {
      const t = share * tl.duration;
      kept = sceneAt(tl, t, kept);
      expect(kept).toEqual(sceneAt(change(kind, was, is), t));
    }
  });

  it('switches at once what the client does: stealth on, reborn off, a new crack', () => {
    for (const [was, is] of [[{ stealth: false }, { stealth: true }], [{ reborn: true }, { reborn: false }], [{ frenzy: false }, { frenzy: true }]] as const) {
      expect(change('minion', was, is).tracks.filter((t) => t.prop.endsWith('Turn'))).toEqual([]);
    }
  });

  it('leaves alone armor that only grows or shrinks, a card of another kind and a dead minion', () => {
    const turns = (tl: Timeline): unknown[] => tl.tracks.filter((t) => t.prop.endsWith('Turn'));
    expect(turns(change('hero', { armor: 5 }, { armor: 2 }))).toEqual([]);
    expect(turns(change('minion', { kind: 'hand', taunt: false }, { taunt: true }))).toEqual([]);
    expect(turns(change('minion', { taunt: true }, { taunt: false, health: 0 }))).toEqual([]);
  });

  it('knows every length the drawing does', () => {
    expect(LOOK_MAX).toBe(Math.max(...Object.values(DETAIL_MS).flatMap((m) => [m.on, m.off])));
  });

  it('takes nothing from the tracks a choreography has already made', () => {
    const state = (o: Partial<Obj>): SceneState => ({ ...emptyState(), objects: { x: { ...minion, key: 'x', ...o } } });
    const b = new Builder(state({ taunt: false }), state({ taunt: true }));
    b.add('x', 'taunt', 300, 0, false, true, 'step', 'main');
    lookTurns(b);
    expect(b.tracks.filter((t) => t.prop === 'tauntTurn').map((t) => [t.start, t.dur])).toEqual([[0, 0], [300, 2000]]);
  });
});

describe('in a game of the Battlegrounds', () => {
  it('a taunt given in the tavern goes on growing in the steps after it', () => {
    const s = game('M TRIGGER 21', 'V 20 TAUNT 1', 'M FREEZE -', 'M TRIGGER 21', 'V 21 ATK 3', 'M TRIGGER 21', 'V 21 ATK 4');
    const first = stepOf(s, 'Trigger');
    const own = s.timeline(first);
    const start = own.tracks.find((t) => t.prop === 'tauntTurn' && t.dur > 0)?.start as number;
    let played = own.duration - start;
    for (let i = first + 1; played < 2000 && i < s.count; i++) {
      const tl = s.chained(i);
      expect(tl.duration).toBe(s.timeline(i).duration);
      expect(at(tl, 0, 'c20').tauntTurn).toBeCloseTo(played / 2000, 5);
      const t = Math.min(tl.duration - 1, 200);
      // The same moment of a game that was only just opened, and played on step by step.
      expect(sceneAt(game('M TRIGGER 21', 'V 20 TAUNT 1', 'M FREEZE -', 'M TRIGGER 21', 'V 21 ATK 3', 'M TRIGGER 21', 'V 21 ATK 4').chained(i), t)).toEqual(sceneAt(tl, t));
      expect(sceneAt(tl, tl.duration)).toEqual(s.snapshot(i));
      played += tl.duration;
    }
    expect(played).toBeGreaterThan(2000);
    // Opened by itself, a step stands at rest.
    expect(at(s.timeline(first + 1), 0, 'c20').tauntTurn).toBe(1);
  });

  const FIGHT = ['F 1 30', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BG26_146 MINION ATK=1 HEALTH=2 TAUNT=1',
    'E 8 O PLAY 2 BG26_146 MINION ATK=1 HEALTH=9 DIVINE_SHIELD=1'];

  it('a bubble a hit breaks plays once, by its own pop', () => {
    const s = game(...FIGHT, 'M ATTACK 20 8', 'V 8 DIVINE_SHIELD 0', 'V 20 DAMAGE 1', 'f TIE 0 0');
    const tl = s.timeline(stepOf(s, 'Attack'));
    expect(tl.carry.concat(tl.tracks).some((t) => t.key === 'c8' && t.prop === 'shield' && t.dur === VIDEO.shieldGone)).toBe(true);
    expect(tl.tracks.some((t) => t.prop === 'shieldTurn')).toBe(false);
  });

  it('a taunt that dies does not break over its death', () => {
    const s = game(...FIGHT, 'M ATTACK 20 7', 'V 7 DAMAGE 2', 'V 7 TAUNT 0', 'M DEATHS -', 'Y 7', 'f TIE 0 0');
    for (const kind of ['Attack', 'Deaths']) expect(s.timeline(stepOf(s, kind)).tracks.some((t) => t.prop === 'tauntTurn')).toBe(false);
  });

  it('the table turning plays none', () => {
    const s = game('M TRIGGER 21', 'V 20 TAUNT 1', 'F 1 30', 'V 20 TAUNT 0', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'f TIE 0 0');
    const tl = s.chained(stepOf(s, 'CombatStart'));
    expect(tl.tracks.some((t) => t.prop.endsWith('Turn'))).toBe(false);
  });

  it('a battlecry glows as its minion lands and goes out', () => {
    const s = game('E 30 L HAND 1 BGS_061 MINION ATK=1 HEALTH=1', 'E 31 L HAND 2 BG26_146 MINION ATK=1 HEALTH=1',
      'M PLAY 30', 'E 30 L PLAY 3 BGS_061 MINION ATK=1 HEALTH=1', 'M PLAY 31', 'E 31 L PLAY 4 BG26_146 MINION ATK=1 HEALTH=1');
    const tl = s.timeline(stepOf(s, 'Play'));
    const land = PLAY_OUT.land;
    expect(at(tl, land - 1, 'c30').battlecry).toBe(0);
    expect(at(tl, land, 'c30').battlecry).toBeCloseTo(0.08, 5);
    expect(at(tl, land + 100, 'c30').battlecry).toBe(1);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
    expect(tl.duration).toBe(PLAY_OUT.land + PAUSE);
    const next = s.chained(stepOf(s, 'Play', 1));
    expect(at(next, 0, 'c30').battlecry).toBeGreaterThan(0);
    expect(next.tracks.some((t) => t.key === 'c31' && t.prop === 'battlecry')).toBe(false);
    expect(neededTemplates(s.replay)).toContain('battlecry');
  });

  it("a battlecry waits for its cry when that comes later", () => {
    const b = new Builder(emptyState(), emptyState());
    battlecry(b, 'x', 700, 1000);
    expect(b.tracks.map((t) => [t.start, t.dur, t.from, t.to, t.ease])).toEqual([
      [0, 0, 0, 0, 'step'], [700, 100, 0.08, 1, 'inQuad'], [1000, 500, 1, 0, 'outQuad'],
    ]);
  });

  it('a legendary minion has its dragon, by the card data', () => {
    const s = game('E 40 L PLAY 3 BG_LEGEND MINION ATK=1 HEALTH=1');
    const objects = s.snapshot(s.count - 1).objects;
    expect(objects.c40?.elite).toBe(true);
    expect(objects.c20?.elite).toBe(false);
    expect(neededTemplates(s.replay)).toContain('dragon');
  });

  it('so has a legendary tavern spell', () => {
    const s = game('E 41 B PLAY 1 BG_LEGEND BATTLEGROUND_SPELL TECH_LEVEL=2', 'E 42 B PLAY 2 BG28_810 BATTLEGROUND_SPELL TECH_LEVEL=1');
    const objects = s.snapshot(s.count - 1).objects;
    expect(objects.c41).toMatchObject({ kind: 'spell', elite: true });
    expect(objects.c42).toMatchObject({ kind: 'spell', elite: false });
    expect(neededTemplates(s.replay)).toContain('dragonSpell');
  });
});
