// The steps of a Constructed replay as scenes (P4r): contexts, snapshots and timelines, built once per step and kept,
// behind the same interface as the Battlegrounds `StepScenes` (`SceneSteps`).
import type { CnReplay, CnSide, CnStep } from '@hearthpulse/hpr';
import type { Timeline } from '../choreo.ts';
import { marks, type Mark } from '../marks.ts';
import type { SceneState } from '../model.ts';
import { emptyState, type CardBook } from '../snapshot.ts';
import { choreographConstructed } from './choreo.ts';
import { snapshotConstructed, type CnContext } from './snapshot.ts';

/** Per step: the hero power used by each side since its turn started (the client shows it turned over). */
export function constructedContexts(steps: readonly CnStep[], cards?: CardBook): CnContext[] {
  const used: Record<CnSide, boolean> = { L: false, O: false };
  return steps.map(({ frame }) => {
    if (frame.kind === 'TurnStart' && frame.active) used[frame.active] = false;
    if (frame.kind === 'HeroPower' && frame.by) used[frame.by] = true;
    return { cards, powerUsed: { ...used } };
  });
}

export class ConstructedScenes {
  readonly contexts: CnContext[];
  readonly replay: CnReplay;
  /** No end-of-round stars in Constructed (the Battlegrounds `StepScenes` field). */
  stars = false;
  private readonly snaps = new Map<number, SceneState>();
  private readonly timelines = new Map<number, Timeline>();
  private readonly durations = new Map<number, number>();

  constructor(replay: CnReplay, cards?: CardBook) {
    this.replay = replay;
    this.contexts = constructedContexts(replay.steps, cards);
  }

  get count(): number {
    return this.replay.steps.length;
  }

  snapshot(i: number): SceneState {
    if (i < 0) return emptyState();
    let s = this.snaps.get(i);
    if (!s) {
      const step = this.replay.steps[i];
      const ctx = this.contexts[i];
      s = step && ctx ? snapshotConstructed(step.frame, ctx) : emptyState();
      this.snaps.set(i, s);
    }
    return s;
  }

  timeline(i: number): Timeline {
    let tl = this.timelines.get(i);
    if (!tl) {
      const step = this.replay.steps[i];
      if (!step) throw new RangeError(`step ${String(i)}`);
      tl = choreographConstructed(this.snapshot(i - 1), step, this.snapshot(i));
      this.timelines.set(i, tl);
      if (this.timelines.size > 64) this.timelines.delete(this.timelines.keys().next().value as number);
      this.durations.set(i, tl.duration);
    }
    return tl;
  }

  /** Nothing is carried from one Constructed step to the next: a step played on is the step itself. */
  continued(i: number): Timeline {
    return this.timeline(i);
  }

  chained(i: number): Timeline {
    return this.timeline(i);
  }

  duration(i: number): number {
    return this.durations.get(i) ?? this.timeline(i).duration;
  }

  marks(i: number): Mark[] {
    const step = this.replay.steps[i];
    return step ? marks(step, this.timeline(i)) : [];
  }
}
