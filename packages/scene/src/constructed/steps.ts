// The steps of a Constructed replay as scenes (P4r): contexts, snapshots and timelines, built once per step and kept,
// behind the same interface as the Battlegrounds `StepScenes` (`SceneSteps`).
import type { CnReplay, CnSide, CnStep } from '@hearthpulse/hpr';
import type { Timeline } from '../choreo.ts';
import { aimSource, aimTarget } from './aim.ts';
import { marks, type Mark } from '../marks.ts';
import type { SceneState } from '../model.ts';
import { emptyState, type CardBook } from '../snapshot.ts';
import { choreographConstructed } from './choreo.ts';
import { fatigueChange, legacyFatigue } from './fatigue.ts';
import { HealFold } from './healing.ts';
import { History, historyEvents, historyTimeline, isHistory, type HistoryLayout } from './history.ts';
import { IdleFold } from './idle.ts';
import { CooldownFold, LockFold } from './locks.ts';
import { snapshotConstructed, type CnContext, type StdLook } from './snapshot.ts';

/**
 * Per step: the hero power used by each side since its turn started (the client shows it turned over); on P2l's table
 * (`std`, P4t) also each side's temporary crystals (TEMP_RESOURCES of the steps' player tags), the step's Fatigue: its last
 * failed draw (the recorded counter or a legacy inference), the locations cooling down and whether we have nothing left
 * to do; `playDetails` (the file's summary): these and the sheathed secrets by the file's tags, nothing inferred.
 */
export function constructedContexts(steps: readonly CnStep[], cards?: CardBook, std?: StdLook, playDetails = false): CnContext[] {
  const locks = std && playDetails ? new LockFold() : null;
  const heals = new HealFold();
  const used: Record<CnSide, boolean> = { L: false, O: false };
  const temp: Record<CnSide, number> = { L: 0, O: 0 };
  const tired: Partial<Record<CnSide, number>> = {};
  const recordedDeck = new Set<CnSide>();
  let ourHero = '';
  const cooling = new CooldownFold();
  const idle = new IdleFold();
  return steps.map((step, i) => {
    const { frame, changes } = step;
    const healed = heals.step(changes);
    if (frame.kind === 'TurnStart' && frame.active) used[frame.active] = false;
    if (frame.kind === 'HeroPower' && frame.by) used[frame.by] = true;
    if (!std) return { cards, powerUsed: { ...used }, healed };
    let fatigue: CnContext['fatigue'];
    for (const ch of changes) {
      if (ch.kind === 'deck') recordedDeck.add(ch.side);
      if (ch.kind === 'player' && ch.tag === 'TEMP_RESOURCES') temp[ch.side] = Math.max(0, ch.value);
      if (!fatigueChange(ch) || ch.value < 0) continue;
      // A recording that starts later in the game gives the counter as it stands: no draw of this step.
      if (ch.value > (tired[ch.side] ?? 0) && frame.kind !== 'Start') fatigue = { side: ch.side, n: ch.value };
      tired[ch.side] = ch.value;
    }
    if (!playDetails && !fatigue && frame.active && tired[frame.active] === undefined) fatigue = legacyFatigue(step, steps[i - 1]?.frame, recordedDeck);
    ourHero = frame.cards.filter((c) => c.side === 'L' && c.type === 'HERO' && c.cardId !== '').at(-1)?.cardId ?? ourHero;
    const locked = locks?.step(changes, frame.kind === 'TurnStart' ? frame.active : null) ?? { ...cooling.step(frame), sheathed: undefined };
    const spent = idle.step(step, { std, powerUsed: used.L, cooling: locked.cooling, temp: temp.L });
    return { cards, powerUsed: { ...used }, healed, std, temp: { ...temp }, fatigue, ourHero, ...locked, idle: spent };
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
  private visible = 1;

  private readonly cries: (cardId: string) => boolean;
  /** The column of played cards, with the pack that has its places. */
  private readonly history: History | null;
  /** The scenes without the column: what a step's own animation is made of. */
  private readonly tables = new Map<number, SceneState>();

  constructor(replay: CnReplay, cards?: CardBook, std?: StdLook, history?: HistoryLayout | null) {
    this.cries = (cardId) => cards?.[cardId]?.mechanics.includes('BATTLECRY') ?? false;
    this.replay = replay;
    this.contexts = constructedContexts(replay.steps, cards, std, replay.header.summary?.playDetails === true);
    this.history = std && history
      ? new History(historyEvents({ steps: replay.steps, std, fatigue: this.contexts.map((c) => c.fatigue), triggers: replay.header.summary?.clientFields === true }), history)
      : null;
  }

  get count(): number {
    return this.replay.steps.length;
  }

  setVisible(visible: number): boolean {
    if (visible === this.visible) return false;
    this.visible = visible;
    for (const ctx of this.contexts) ctx.visible = visible;
    this.snaps.clear();
    this.tables.clear();
    this.timelines.clear();
    return true;
  }

  snapshot(i: number): SceneState {
    if (!this.history || i < 0) return this.table(i);
    let s = this.snaps.get(i);
    if (!s) this.snaps.set(i, (s = this.history.scene(i, this.table(i), this.visible)));
    return s;
  }

  private table(i: number): SceneState {
    if (i < 0) return emptyState();
    let s = this.tables.get(i);
    if (!s) {
      const step = this.replay.steps[i];
      const ctx = this.contexts[i];
      s = step && ctx ? snapshotConstructed(step.frame, ctx) : emptyState();
      this.tables.set(i, s);
    }
    return s;
  }

  timeline(i: number): Timeline {
    let tl = this.timelines.get(i);
    if (!tl) {
      const step = this.replay.steps[i];
      if (!step) throw new RangeError(`step ${String(i)}`);
      tl = this.choreograph(i, step);
      this.timelines.set(i, tl);
      if (this.timelines.size > 64) this.timelines.delete(this.timelines.keys().next().value as number);
      this.durations.set(i, tl.duration);
    }
    return tl;
  }

  private readonly continuations = new WeakMap<Timeline, Map<number, Timeline>>();

  /** Step `i` played right on from `prev`: what `prev` left running (a card landing, a row closing up) runs on in it. */
  continued(i: number, prev: Timeline): Timeline {
    const base = this.timeline(i);
    const step = this.replay.steps[i];
    if (!step || prev.carry.length === 0) return base;
    let byStep = this.continuations.get(prev);
    if (!byStep) this.continuations.set(prev, (byStep = new Map<number, Timeline>()));
    let tl = byStep.get(i);
    if (!tl) byStep.set(i, (tl = this.choreograph(i, step, prev.carry)));
    return tl;
  }

  /** Step `i` as playing on to it from the last step that took nothing over makes it. */
  chained(i: number): Timeline {
    let from = i;
    while (from > 0 && this.timeline(from - 1).carry.length > 0) from--;
    let tl = this.timeline(from);
    for (let k = from + 1; k <= i; k++) tl = this.continued(k, tl);
    return tl;
  }

  private choreograph(i: number, step: CnStep, carry?: Timeline['carry']): Timeline {
    const after = this.replay.steps[i + 1]?.frame;
    const tl = choreographConstructed(this.table(i - 1), step, this.table(i), {
      healed: this.contexts[i]?.healed, carry, cries: this.cries, strikesNext: after?.kind === 'Attack' && after.actor?.type === 'HERO' ? after.actor.side : undefined,
    });
    const history = this.history;
    return history ? historyTimeline(tl, this.snapshot(i - 1), this.snapshot(i), history.layout, carry?.filter((t) => isHistory(t.key))) : tl;
  }

  /** Milliseconds at x1. The game's clock asks for every step (`MatchClock`): one not built yet is measured, not kept. */
  duration(i: number): number {
    let d = this.durations.get(i);
    if (d === undefined) {
      const step = this.replay.steps[i];
      if (!step) throw new RangeError(`step ${String(i)}`);
      d = this.choreograph(i, step).duration;
      this.durations.set(i, d);
    }
    return d;
  }

  marks(i: number): Mark[] {
    const step = this.replay.steps[i];
    if (!step) return [];
    const tl = this.timeline(i);
    return marks(step, tl, aimTarget(step.frame, tl.prev, tl.next) === null ? null : aimSource(step.frame, tl.prev, tl.next));
  }
}
