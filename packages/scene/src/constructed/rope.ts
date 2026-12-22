// The rope of a Constructed turn: when it lights, burns and goes, and how much of it is left at each moment of a step. The
// file has the turn's clock (`CnFrame.rope` as the step began, a `rope` change where the rope lit and ahead of each next
// step); what is drawn at a moment is a function of the step and the time, so a step played backwards or sought into is the
// same. The sound (`sound/table.ts`), the picture (`rope-view.ts`) and the sparks (`fx/rope.ts`) all go by it.
import { ropeBurns, ROPE_SECONDS, type CnRope, type CnStep } from '@hearthpulse/hpr';
import { PAUSE } from '../timings.ts';

type RopeStep = Pick<CnStep, 'frame' | 'changes'>;

/** Where the sparks stand as the rope lights and as it is burnt (`SparksStartBone`, `SparksFinishBone` of the prefab). */
export const ROPE_RUN = { start: [-14.243834, 0.198362, -4.463869], finish: [-2.425498, 0, -4.46] } as const;

/** The rope at a moment of a step: the share burnt, 0 as it lights to 1 at the turn's limit; null: no rope. */
export interface RopeKey { at: number; burnt: number | null }

/** The share burnt by the turn's clock. A turn shorter than the rope starts with a part of it gone. */
export function ropeBurnt(rope: CnRope): number | null {
  if (!ropeBurns(rope)) return null;
  return Math.min(1, Math.max(0, 1 - (rope.limit - rope.elapsed) / ROPE_SECONDS));
}

/** The turn's clock at each `rope` change of the step. */
const clocks = (step: Pick<CnStep, 'changes'> | undefined): CnRope[] => step?.changes.flatMap((c) => (c.kind === 'rope' ? [c] : [])) ?? [];

/**
 * Where the rope lights in a step: `start`, it burns from the turn's first moment (a turn no longer than the rope); `end`,
 * between this step's action and the next, so as the step has played; null, it does not.
 */
export function ropeLights(step: RopeStep): 'start' | 'end' | null {
  if (step.frame.rope) return null;
  const all = clocks(step), first = all[0], last = all.at(-1);
  if (step.frame.kind === 'TurnStart' && first && first.limit <= ROPE_SECONDS) return 'start';
  return last && ropeBurns(last) ? 'end' : null;
}

/** When a rope that lights as a step has played does so, of the step's `duration` (ms). */
export const ropeLit = (duration: number): number => Math.max(0, duration - PAUSE);

/** The turn that ended with this step ran out of time: its rope burnt to the button. */
export function ropeRanOut(step: RopeStep, before: Pick<CnStep, 'changes'> | undefined): boolean {
  const last = step.frame.kind === 'TurnStart' ? clocks(before).at(-1) : undefined;
  return last !== undefined && last.elapsed >= last.limit;
}

/**
 * The rope's keys over a step of `duration` ms, the first at 0. The file orders the changes and does not time them: a
 * `rope` change under a burning rope stands as far into the step as the share of the step's other changes ahead of it
 * (допущение), so the one ahead of the next step is at the end, where that step's own `rope` goes on from it. One that
 * puts it out holds it: it goes with the next step, as its sound does.
 */
export function ropeKeys(step: RopeStep, duration: number): readonly RopeKey[] {
  const lights = ropeLights(step), all = clocks(step);
  if (lights === 'end') {
    const burning = all.flatMap((c) => ropeBurnt(c) ?? []);
    return [{ at: 0, burnt: null }, { at: ropeLit(duration), burnt: burning[0] ?? 0 }, { at: duration, burnt: burning.at(-1) ?? 0 }];
  }
  const from = lights === 'start' ? all[0] : step.frame.rope;
  if (!from) return [{ at: 0, burnt: null }];
  let burnt = ropeBurnt(from);
  const keys: RopeKey[] = [{ at: 0, burnt }];
  const others = step.changes.length - all.length;
  let gone = 0, n = 0;
  for (const c of step.changes) {
    if (c.kind !== 'rope') {
      gone++;
      continue;
    }
    n++;
    if (c === from) continue;
    // A step with nothing but the rope: its changes lie evenly, the last at the end.
    const share = others > 0 ? gone / others : all.length > 1 ? (n - 1) / (all.length - 1) : 1;
    burnt = ropeBurnt(c) ?? burnt;
    keys.push({ at: share * duration, burnt });
  }
  return keys;
}

/**
 * The share burnt at `t` ms: it burns evenly from one key to the next. A rope that lights or gets time back does so at its
 * key.
 */
export function ropeAt(keys: readonly RopeKey[], t: number): number | null {
  let a = keys[0];
  for (const b of keys) {
    if (b.at <= t) {
      a = b;
      continue;
    }
    if (!a || a.burnt === null || b.burnt === null || b.burnt <= a.burnt) break;
    return a.burnt + ((b.burnt - a.burnt) * (Math.max(t, 0) - a.at)) / (b.at - a.at);
  }
  return a?.burnt ?? null;
}

/** One rope from the moment it lights to the one it goes at. */
export interface RopeRun {
  /** The step it lights in and where; it goes as step `to` starts (the count of the steps: it burns to the file's end). */
  readonly from: number;
  readonly lights: 'start' | 'end';
  readonly to: number;
  /** The turn's time ran out (the client's `Death`), else it was ended before (`Cancel`). */
  readonly ranOut: boolean;
}

/** The ropes of a replay, one after another. */
export function ropeRuns(steps: readonly RopeStep[]): RopeRun[] {
  const out: RopeRun[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as RopeStep;
    const lights = ropeLights(step);
    if (!lights) continue;
    let to = i + 1;
    while (steps[to]?.frame.rope) to++;
    out.push({ from: i, lights, to, ranOut: to < steps.length && ropeRanOut(steps[to] as RopeStep, steps[to - 1]) });
    i = to - 1;
  }
  return out;
}

/** The rope as a frame shows it. */
export interface RopeMoment {
  /** Which rope (its place among the replay's): one play of its sparks. */
  readonly run: number;
  /** Since it lit, s of the game's time; Infinity: rolled out long ago (a still picture without motion). */
  readonly age: number;
  readonly burnt: number;
  /** It is gone, only what its sparks left is still in the air. */
  readonly gone: boolean;
}

/** The steps' clock (`living.ts` `MatchClock`): when a step starts, ms of the game's time. */
export interface RopeClock { start(i: number): number }

/** Longer than any particle of the sparks lives, s. */
const TAIL = 2;

/** The ropes of a replay on the game's time: a moment has one picture, however it was come to. */
export class Ropes {
  readonly runs: readonly RopeRun[];
  private readonly steps: readonly RopeStep[];
  private readonly clock: RopeClock;
  private readonly curves = new Map<number, readonly RopeKey[]>();

  constructor(steps: readonly RopeStep[], clock: RopeClock) {
    this.steps = steps;
    this.clock = clock;
    this.runs = ropeRuns(steps);
  }

  /** The moment `t` ms into step `step` (null: a still step, its end); null without a rope. */
  at(step: number, t: number | null): RopeMoment | null {
    let k = this.runs.length - 1;
    while (k >= 0 && (this.runs[k] as RopeRun).from > step) k--;
    if (k < 0) return null;
    const start = this.clock.start(step), end = this.clock.start(step + 1);
    const now = t === null ? end : Math.min(start + Math.max(t, 0), end);
    // One that lights as this step ends has not yet: the one before it may still be in the air.
    if (now < this.lit(k)) k--;
    if (k < 0) return null;
    const age = (now - this.lit(k)) / 1000, life = this.life(k);
    // As the last moment of a step is the next one's first, a still step shows its own.
    const gone = step >= (this.runs[k] as RopeRun).to;
    if (gone && age > life + TAIL) return null;
    return { run: k, age, burnt: this.burnt(k, age), gone };
  }

  /** The step's rope as a picture without motion: rolled out, burnt as far as the step leaves it. */
  still(step: number): RopeMoment | null {
    const k = this.runOf(step);
    if (k < 0) return null;
    return { run: k, age: Infinity, burnt: ropeAt(ropeKeys(this.steps[step] as RopeStep, 1000), 1000) ?? 0, gone: false };
  }

  /** The rope that lights or burns in the step, -1 without one. */
  runOf(step: number): number {
    return this.runs.findIndex((r) => r.from <= step && step < r.to);
  }

  /** How long the rope `k` is there, s. */
  life(k: number): number {
    const run = this.runs[k] as RopeRun;
    return (this.clock.start(run.to) - this.lit(k)) / 1000;
  }

  /** The share burnt `age` s after the rope `k` lit. */
  burnt(k: number, age: number): number {
    return ropeAt(this.curve(k), age * 1000) ?? 0;
  }

  /** When the rope `k` lights, ms of the game's time. */
  private lit(k: number): number {
    const { from, lights } = this.runs[k] as RopeRun;
    const start = this.clock.start(from);
    return lights === 'start' ? start : start + ropeLit(this.clock.start(from + 1) - start);
  }

  /** The keys of its steps one after another, in ms since it lit. */
  private curve(k: number): readonly RopeKey[] {
    let c = this.curves.get(k);
    if (!c) {
      const { from, to } = this.runs[k] as RopeRun;
      const lit = this.lit(k);
      const list: RopeKey[] = [];
      for (let i = from; i < to; i++) {
        const start = this.clock.start(i);
        for (const key of ropeKeys(this.steps[i] as RopeStep, this.clock.start(i + 1) - start)) {
          if (key.burnt !== null) list.push({ at: start + key.at - lit, burnt: key.burnt });
        }
      }
      this.curves.set(k, (c = list));
    }
    return c;
  }
}

/** The replay has a rope to draw. */
export const hasRope = (replay: { readonly steps: readonly RopeStep[] }): boolean => ropeRuns(replay.steps).length > 0;
