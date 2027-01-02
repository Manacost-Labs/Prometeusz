import { describe, expect, it } from 'vitest';
import type { BgReplay } from '@hearthpulse/hpr';
import { sceneAt, type Timeline, type Track } from '../src/choreo.ts';
import { neededEffects, type FxEvent, fxEvents } from '../src/fx/index.ts';
import { lastOfTriple } from '../src/fx/states.ts';
import type { Obj } from '../src/model.ts';
import { badgeAt, FINISH_ATTACK, HAND_OUT, PLAY_OUT, punch, SLIDE, SUPER_FLIP, TIER_BADGE, TILE_POP } from '../src/moves.ts';
import { StepScenes } from '../src/scene.ts';
import { CAST, CLIENT, KIND_MS, PAUSE, VIDEO } from '../src/timings.ts';
import { synthetic } from './fixtures.ts';
import { packFile, type PackLayout } from './pack-data.ts';

// Rows 12, 28-30, 37, 49, 54, 92, 93, 95, 101, 118, 120 and 121 of docs/fidelity.md: the client's number, then the scene's.
type Vec = readonly number[];
interface Key { readonly t: number; readonly v: Vec; readonly in: Vec; readonly out: Vec }
interface Clips { readonly clips: Readonly<Record<string, { readonly length: number; readonly curves: readonly { readonly prop: string; readonly keys: readonly Key[] }[] }>> }
interface Fsms { readonly fsms: Readonly<Record<string, { readonly states: readonly { readonly name: string; readonly actions: readonly { readonly action: string; readonly params: Record<string, unknown> }[] }[] }>> }
const layout = packFile('layout.json') as PackLayout | null;
const clips = packFile('clips.json') as Clips | null;
const fsm = packFile('fsm.json') as Fsms | null;
const noPack = layout === null || clips === null || fsm === null;

/** A clip's curve at `t` s: Unity's Hermite between its keys. */
function curve(name: string, prop: string): (t: number) => number[] {
  const all = (clips as Clips).clips;
  const id = Object.keys(all).find((k) => k.startsWith(`${name}.`)) as string;
  const keys = all[id]?.curves.find((c) => c.prop === prop)?.keys as readonly Key[];
  return (t) => {
    const i = Math.max(0, keys.findIndex((_, n) => n === keys.length - 1 || t <= (keys[n + 1] as Key).t));
    const a = keys[i] as Key, b = keys[i + 1] ?? a;
    const h = b.t - a.t;
    const u = h > 0 ? Math.min(1, Math.max(0, (t - a.t) / h)) : 0;
    return a.v.map((v, k) => (2 * u ** 3 - 3 * u ** 2 + 1) * v + (u ** 3 - 2 * u ** 2 + u) * h * (a.out[k] as number)
      + (3 * u ** 2 - 2 * u ** 3) * (b.v[k] as number) + (u ** 3 - u ** 2) * h * (b.in[k] as number));
  };
}

/** Unity's Euler angles (degrees) of a quaternion. */
function euler(q: readonly number[]): [number, number, number] {
  const n = Math.hypot(...q);
  const [x, y, z, w] = q.map((v) => v / n) as [number, number, number, number];
  const deg = 180 / Math.PI;
  return [Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z)))) * deg, Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * deg,
    Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) * deg];
}
const turn = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** A turn of the tavern and a combat with a step for every row (no file of the client, no game of a player). */
const GAME = [
  'E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'E 2 L PLAY 0 TB_BaconShop_HP_046 HERO_POWER',
  'L 1 L TB_BaconShop_HERO_01 1 30 0 1', 'L 2 O BG20_HERO_102 2 30 0 1', 'T 1 10', 'V L RESOURCES 10', 'V L PLAYER_TECH_LEVEL 1',
  'E 20 B PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 21 B PLAY 2 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'E 22 B PLAY 3 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1', 'E 23 B PLAY 4 BGS_119 MINION ATK=1 HEALTH=2 WINDFURY=1 TECH_LEVEL=1',
  'M FREEZE -', 'V 20 FROZEN 1', 'V 21 FROZEN 1', 'V 22 FROZEN 1', 'V 23 FROZEN 1',
  'M FREEZE -', 'V 20 FROZEN 0', 'V 21 FROZEN 0', 'V 22 FROZEN 0',
  'M UPGRADE -', 'V L PLAYER_TECH_LEVEL 2', 'V L RESOURCES_USED 5',
  'M BUY 20', 'E 20 L HAND 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'M PLAY 20', 'E 20 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'M BUY 21', 'E 21 L HAND 1 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'M PLAY 21', 'E 21 L PLAY 2 BG26_146 MINION ATK=3 HEALTH=3 TECH_LEVEL=1',
  'M BUY 23', 'E 23 L HAND 1 BGS_119 MINION ATK=1 HEALTH=2 WINDFURY=1 TECH_LEVEL=1',
  'M PLAY 23', 'E 23 L PLAY 3 BGS_119 MINION ATK=1 HEALTH=2 WINDFURY=1 TECH_LEVEL=1',
  'M TRIGGER 20', 'V 21 ATK 5', 'V 21 HEALTH 5', 'E 30 L HAND 1 BG28_603t SPELL',
  'F 1 30', 'X 22', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'E 7 O PLAY 1 BGS_061 MINION ATK=1 HEALTH=2 REBORN=1 TECH_LEVEL=1',
  'E 8 O PLAY 2 BGS_061 MINION ATK=1 HEALTH=20 REBORN=1 TECH_LEVEL=1',
  'M ATTACK 23 7', 'V 7 DAMAGE 2', 'M DEATHS -', 'Y 7',
  'M ATTACK 23 8', 'V 8 DAMAGE 1', 'V 8 REBORN 0',
  'M ATTACK 8 20', 'V 20 DAMAGE 1',
  'f TIE 0 0', 'X 6', 'X 8', 'T 2 60',
];
const replay = synthetic(GAME);
const steps = new StepScenes(replay);

function step(kind: string, nth = 0): { tl: Timeline; fx: readonly FxEvent[]; i: number } {
  const i = replay.steps.map((s, k) => (s.frame.kind === kind ? k : -1)).filter((k) => k >= 0)[nth] ?? -1;
  if (i < 0) throw new Error(`no ${kind} ${String(nth)}`);
  const tl = steps.timeline(i);
  return { tl, i, fx: fxEvents(tl, replay.steps[i] as BgReplay['steps'][number], i) };
}
const at = (tl: Timeline, t: number, key: string): Obj => sceneAt(tl, t).objects[key] as Obj;
const of = (tl: Timeline, key: string, prop: string): Track[] => tl.tracks.filter((t) => t.key === key && t.prop === prop);
const named = (fx: readonly FxEvent[], effect: string): FxEvent[] => fx.filter((e) => e.effect === effect);

describe('the tavern', () => {
  it("the old upgrade button is gone at once, the next tier's flips in for a second (29)", () => {
    const { tl } = step('Upgrade');
    expect(at(tl, 0, 'btn:upgrade').cardId).toBe('TB_BaconShopTechUp03_Button');
    expect(Math.max(...of(tl, 'btn:upgrade', 'lift').map((t) => t.start + t.dur))).toBe(1000);
    expect(tl.duration).toBe(1000 + PAUSE);
    const rest = at(tl, tl.duration, 'btn:upgrade');
    expect([rest.lift, rest.tilt, rest.roll]).toEqual([0, 0, 0]);
    // Up to 3 units of its own space, three whole turns.
    expect(at(tl, 600, 'btn:upgrade').lift).toBeCloseTo((3.17 - 0.146) * rest.scale, 2);
    expect(at(tl, 1, 'btn:upgrade').roll - at(tl, 999, 'btn:upgrade').roll).toBeGreaterThan(1070);
  });

  it("the row and the hand rearrange over the client's times, the step waits no longer than before (37, 101)", () => {
    const { tl } = step('Buy');
    const x = of(tl, 'c21', 'x')[0] as Track;
    expect([x.dur, x.ease, x.lane]).toEqual([SLIDE.row, 'outExpo', 'slide']);
    expect(tl.duration).toBe(KIND_MS.Buy + PAUSE);
    // 82 % of the way in the first quarter second; exactly in its place at the step's end, with no jump there.
    const [from, to] = [tl.prev.objects.c21?.x as number, tl.next.objects.c21?.x as number];
    expect((at(tl, 250, 'c21').x - from) / (to - from)).toBeCloseTo(0.82, 1);
    expect(at(tl, tl.duration - 0.01, 'c21').x).toBeCloseTo(to, 3);
  });

  it('a minion from the hand: over its slot, up in 117 ms, down as `AllyInPlaySpawn` (12)', () => {
    const { tl, fx } = step('Play');
    const z = tl.next.objects.c20 as Obj;
    expect(at(tl, PLAY_OUT.at, 'c20').lift).toBe(0);
    expect(at(tl, PLAY_OUT.at + 117, 'c20').lift).toBeCloseTo(2.86 * z.scale, 3);
    expect([at(tl, PLAY_OUT.drop - 1, 'c20').kind, at(tl, PLAY_OUT.drop, 'c20').kind]).toEqual(['hand', 'minion']);
    expect(at(tl, PLAY_OUT.land, 'c20')).toMatchObject({ lift: 0, tilt: 0, roll: 0, x: z.x, z: z.z });
    expect(PLAY_OUT.land - PLAY_OUT.at).toBe(CLIENT.spawn);
    expect(tl.duration).toBe(PLAY_OUT.land + PAUSE);
    expect(named(fx, 'hand.summon.out.tier')).toMatchObject([{ key: 'c20', start: PLAY_OUT.at }]);
    expect(named(fx, 'summon')[0]?.start).toBe(PLAY_OUT.drop);
  });

  it('a tavern spell goes up in its glow and is hidden whole as the rays burst (42, 90)', () => {
    const r = synthetic([...GAME.slice(0, 6), 'E 30 L HAND 1 BG28_603t SPELL', 'E 31 L HAND 2 BG28_603t SPELL', 'M PLAY 30', 'X 30', 'T 2 60']);
    const i = r.steps.findIndex((s) => s.frame.kind === 'Play');
    const tl = new StepScenes(r).timeline(i);
    const from = tl.prev.objects.c30 as Obj;
    expect(at(tl, CAST.rise, 'c30').lift).toBeCloseTo(from.lift + CAST.lift, 6);
    expect([at(tl, CAST.out - 1, 'c30').alpha, sceneAt(tl, CAST.out).objects.c30?.alpha ?? 0]).toEqual([from.alpha, 0]);
    const fx = fxEvents(tl, r.steps[i] as BgReplay['steps'][number], i);
    expect(named(fx, 'std.hand.out.spell')).toMatchObject([{ key: 'c30', start: 0 }]);
    expect(named(fx, 'hand.summon.out.tier')).toEqual([]);
    expect(neededEffects(r).has('std.hand.out.spell')).toBe(true);
    expect(sceneAt(tl, tl.duration)).toEqual(tl.next);
  });

  it('a card that comes into the hand has its lights, a bought one not (92)', () => {
    const { tl, fx } = step('Trigger');
    const shown = of(tl, 'c30', 'alpha')[0] as Track;
    expect(named(fx, 'hand.summon.tier')).toMatchObject([{ key: 'c30', start: shown.start }]);
    expect(named(step('Buy').fx, 'hand.summon.tier')).toEqual([]);
  });

  it('a trigger and a buff light their card and do not make it jump (95)', () => {
    const { tl, fx } = step('Trigger');
    expect(of(tl, 'c20', 'pop')).toEqual([]);
    expect(of(tl, 'c21', 'pop')).toEqual([]);
    expect(of(tl, 'c20', 'flash').length).toBeGreaterThan(0);
    const flash = of(tl, 'c21', 'flash')[0] as Track;
    expect(named(fx, 'buff')).toMatchObject([{ key: 'c21', start: flash.start }]);
  });

  it('the ice breaks where it goes: thawed by the button, or bought (49)', () => {
    const { tl, fx } = step('Freeze', 1);
    const when = of(tl, 'c20', 'frozen')[0]?.start;
    expect(named(fx, 'frozen')).toMatchObject(['c20', 'c21', 'c22'].map((key) => ({ key, run: 'Death', start: when })));
    expect(named(step('Freeze', 0).fx, 'frozen').every((e) => e.run === undefined)).toBe(true);
    // Still frozen as it is bought: out of its ice as it leaves the row.
    expect(named(step('Buy', 2).fx, 'frozen')).toMatchObject([{ key: 'c23', run: 'Death', start: 0 }]);
  });

  it('an arrow over the last card of a triple once we hold two of it (30)', () => {
    expect([...lastOfTriple(step('Buy', 0).tl.next)]).toEqual([]);
    const two = step('Buy', 1);
    expect([...lastOfTriple(two.tl.next)]).toEqual(['c22']);
    expect(named(two.fx, 'triple.last')).toMatchObject([{ key: 'c22' }]);
    // It stays there while the card stands, and comes again where the row moved it.
    expect(named(step('Play', 1).fx, 'triple.last')).toEqual([]);
    expect(named(step('Buy', 2).fx, 'triple.last')).toMatchObject([{ key: 'c22' }]);
    expect(neededEffects(replay).has('triple.last')).toBe(true);
  });
});

describe('the leaderboard', () => {
  it("the next opponent's tile slides out in 250 ms, straight (120)", () => {
    const r = synthetic([...GAME.slice(0, 5), 'L 3 O BG25_HERO_105 3 30 0 1', 'F 1 20', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30', 'f TIE 0 0', 'X 6', 'T 2 60',
      'F 2 80', 'E 9 O PLAY 0 BG25_HERO_105 HERO HEALTH=30', 'f TIE 0 0', 'X 9', 'T 3 99']);
    const all = new StepScenes(r);
    const x = r.steps.flatMap((_, i) => (i === 0 ? [] : all.timeline(i).tracks.filter((t) => t.key.startsWith('lead:') && t.prop === 'x')));
    expect(x.length).toBeGreaterThan(0);
    expect(new Set(x.map((t) => `${String(t.dur)} ${t.ease}`))).toEqual(new Set([`${String(TILE_POP)} linear`]));
  });

  it('a tile is revealed whole, not faded in (121)', () => {
    const r = synthetic(['E 1 L PLAY 0 TB_BaconShop_HERO_01 HERO HEALTH=30', 'L 1 L TB_BaconShop_HERO_01 1 30 0 1', 'C HERO - TB_BaconShop_HERO_01,BG20_HERO_102', 'c TB_BaconShop_HERO_01', 'T 1 10']);
    const all = new StepScenes(r);
    const tl = all.timeline(1);
    const alpha = of(tl, 'lead:1', 'alpha');
    expect(alpha).toMatchObject([{ dur: 0, from: 0, to: 1, ease: 'step' }]);
  });
});

describe('the combat', () => {
  it('the attacker is back in 40 ms as recorded, then falls rolling (93)', () => {
    const { tl } = step('Attack', 0);
    const hit = tl.impact as number;
    const o = tl.prev.objects.c23 as Obj;
    expect(at(tl, hit + VIDEO.attackReturn, 'c23').x).toBeCloseTo(tl.next.objects.c23?.x as number, 6);
    expect(at(tl, hit, 'c23').pop).toBeCloseTo(VIDEO.attackGrow, 6);
    expect(at(tl, hit + 100, 'c23').roll).toBeCloseTo(-31.5, 6);
    expect(at(tl, hit + 50, 'c23').lift).toBeCloseTo(0.945 * o.scale, 6);
    expect(at(tl, hit + CLIENT.finishAttack, 'c23')).toMatchObject({ lift: 0, tilt: 0, roll: 0, rot: 0 });
  });

  it('the windfury curls ride on the second attack in a row, deaths between or not (54)', () => {
    expect(named(step('Attack', 0).fx, 'windfury.burst')).toEqual([]);
    const { tl, fx } = step('Attack', 1);
    const [burst] = named(fx, 'windfury.burst');
    expect(burst).toMatchObject({ key: 'c23', start: 0 });
    const off = new Float64Array(3);
    burst?.meshMotion?.((tl.impact as number) / 1000, off);
    expect(Math.hypot(off[0] as number, off[2] as number)).toBeGreaterThan(0.5);
    expect(named(step('Attack', 2).fx, 'windfury.burst')).toEqual([]);
  });

  it("the reborn's motes fly off as it is lost (118)", () => {
    const { tl, fx } = step('Attack', 1);
    expect(named(fx, 'reborn')).toMatchObject([{ key: 'c8', run: 'Death', start: of(tl, 'c8', 'reborn')[0]?.start }]);
    expect(named(step('Deaths').fx, 'reborn')).toEqual([]);
  });

  it('a row that closes up goes on into the next step, from where it was (37)', () => {
    const r = synthetic([...GAME.slice(0, 5), 'E 20 L PLAY 1 BG26_146 MINION ATK=3 HEALTH=3', 'F 1 30', 'E 6 O PLAY 0 BG20_HERO_102 HERO HEALTH=30',
      ...[7, 8, 9].map((id, k) => `E ${String(id)} O PLAY ${String(k + 1)} BGS_061 MINION ATK=1 HEALTH=2`),
      'M ATTACK 20 7', 'V 7 DAMAGE 2', 'M DEATHS -', 'Y 7', 'M ATTACK 20 8', 'V 8 DAMAGE 1', 'f TIE 0 0']);
    const all = new StepScenes(r);
    const i = r.steps.findIndex((s) => s.frame.kind === 'Deaths');
    const deaths = all.chained(i);
    expect(deaths.duration).toBe(KIND_MS.Deaths + PAUSE);
    const next = all.chained(i + 1);
    const to = next.next.objects.c9?.x as number;
    const end = at(deaths, deaths.duration - 0.01, 'c9').x;
    expect(Math.abs(end - to)).toBeGreaterThan(0.01);
    expect(at(next, 0, 'c9').x).toBeCloseTo(end, 3);
    expect(at(next, SLIDE.row, 'c9').x).toBe(to);
  });
});

describe("the tier's badge (28)", () => {
  it('rings out and ends at rest', () => {
    expect(badgeAt(0)).toEqual({ z: 0, turn: 0, count: 1, glow: 1, colour: [...TIER_BADGE.colour.from] });
    const rest = badgeAt(4000);
    expect(rest).toMatchObject({ z: 0, turn: 0, count: 1, glow: 0 });
    rest.colour.forEach((v, i) => { expect(v).toBeCloseTo(TIER_BADGE.colour.to[i] as number, 6); });
    // iTween's punch peaks a quarter of its period in.
    expect(punch(0.25, 0.075)).toBeCloseTo(0.25 * 2 ** -0.75, 6);
  });
});

describe.skipIf(noPack)("the numbers are the pack's", () => {
  const code = (): PackLayout['code'] => (layout as PackLayout).code;
  const actions = (graph: string, state: string): readonly { action: string; params: Record<string, unknown> }[] =>
    Object.entries((fsm as Fsms).fsms).filter(([k]) => k.startsWith(graph)).flatMap(([, g]) => g.states).filter((s) => s.name === state).flatMap((s) => s.actions);

  it('the times of the rows, the hand and the tiles (37, 101, 120)', () => {
    expect([SLIDE.row, code().playZone.transitionEase]).toEqual([(code().playZone.transitionTime as number) * 1000, 'easeOutExpo']);
    expect(SLIDE.hand).toBe((code().hand.animateTime as number) * 1000);
    for (const state of ['PopOut', 'PopIn']) {
      const move = actions('actor:leaderboard.tile', state).find((a) => a.action === 'iTweenMoveTo');
      expect([(move?.params.time as number) * 1000, move?.params.easeType]).toEqual([TILE_POP, 21]);
    }
  });

  it("the badge's punches (28)", () => {
    const all = Object.entries((fsm as Fsms).fsms).filter(([k]) => k.startsWith('actor:tier.badge')).flatMap(([, g]) => g.states).flatMap((s) => s.actions);
    const of = (action: string): Record<string, unknown> => all.find((a) => a.action.toLowerCase().includes(action))?.params ?? {};
    expect((of('punchposition').time as number) * 1000).toBe(TIER_BADGE.push.ms);
    expect((of('punchrotation').time as number) * 1000).toBeCloseTo(TIER_BADGE.swing.ms, 3);
    expect((of('punchrotation').delay as number) * 1000).toBeCloseTo(TIER_BADGE.swing.delay, 3);
    expect((of('punchscale').time as number) * 1000).toBe(TIER_BADGE.count.ms);
  });

  it('the rows of the clips, and what lies between them (12, 29, 93)', () => {
    const between = (rows: readonly (readonly number[])[], col: number, ms: number): number => {
      const i = Math.max(1, rows.findIndex((r) => (r[0] as number) >= ms));
      const [a, b] = [rows[i - 1] as readonly number[], rows[i] as readonly number[]];
      return (a[col] as number) + ((b[col] as number) - (a[col] as number)) * ((ms - (a[0] as number)) / ((b[0] as number) - (a[0] as number)));
    };
    const finish = { y: curve('AllyInPlay_FinishAttack', 'position'), s: curve('AllyInPlay_FinishAttack', 'scale'), r: curve('AllyInPlay_FinishAttack', 'rotation') };
    for (const [ms, y, s, ...e] of FINISH_ATTACK) {
      expect(finish.y(ms / 1000)[1], `finish ${String(ms)}`).toBeCloseTo(y, 1);
      expect(finish.s(ms / 1000)[0]).toBeCloseTo(s, 1);
      euler(finish.r(ms / 1000)).forEach((v, k) => { expect(turn(v, e[k] as number), `finish ${String(ms)} ${String(k)}`).toBeLessThan(1); });
    }
    const flip = { y: curve('HeroPower_SuperFlip', 'position'), r: curve('HeroPower_SuperFlip', 'rotation') };
    for (let f = 0; f <= 60; f++) {
      const t = f / 60;
      expect(Math.abs((flip.y(t)[1] as number) - between(SUPER_FLIP, 1, t * 1000)), `flip ${String(f)}`).toBeLessThan(0.06);
      const [x, , z] = euler(flip.r(t));
      expect(turn(x, between(SUPER_FLIP, 2, t * 1000)), `flip x ${String(f)}`).toBeLessThan(6);
      expect(turn(z, between(SUPER_FLIP, 3, t * 1000)), `flip z ${String(f)}`).toBeLessThan(6);
    }
    const out = curve('AllyInHandDeathFast', 'position');
    for (const [ms, y] of HAND_OUT) expect(Math.abs((out(ms / 1000)[1] as number) - y)).toBeLessThan(0.02);
  });
});
