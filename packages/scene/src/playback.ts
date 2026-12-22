import type { DuosSide } from '@hearthpulse/hpr';
import { sceneAt, type Timeline } from './choreo.ts';
import { aimAlpha } from './constructed/aim.ts';
import type { Mark } from './marks.ts';
import type { SceneState } from './model.ts';
import type { SceneSteps } from './scene.ts';
import { emptyState } from './snapshot.ts';
import { PART } from './timings.ts';

/**
 * How long before its end the last frame of a step is drawn (ms): at `duration` its lingering lanes (splats, shields)
 * switch to the snapshot, and what is carried on to the next step would blink for a frame.
 */
export const LAST_MS = 0.01;

/**
 * Which step is on the table and how far its animation is, on an injected clock (ms). A new command first brings
 * a running animation to its snapshot (design.md §П1); under reduced motion every step shows its snapshot at once.
 */
export class Playback {
  state: SceneState;
  marks: Mark[] = [];
  /** Something changed since the last frame was drawn. */
  dirty = true;

  private anim: { step: number; tl: Timeline; start: number; speed: number; done: () => void; frame?: SceneState } | null = null;
  /** The first step of the run of steps played right on, one after another, up to the animating one (its effects carry). */
  private runFrom = 0;
  /** The step whose animation ran to its end, its timeline and speed, while its snapshot is not on screen yet. */
  private ended: { step: number; tl: Timeline; speed: number } | null = null;
  /** The last tick drew `ended` at its timeline's end (its last frame), not its snapshot. */
  private closing = false;
  private marksSince = 0;
  private reduced: boolean;
  /** The moment of a step `seek` shows (the dev page, the shots). */
  private sought: { tl: Timeline; t: number } | null = null;
  private readonly steps: SceneSteps;
  private readonly now: () => number;

  constructor(steps: SceneSteps, reduced: boolean, now: () => number) {
    this.steps = steps;
    this.reduced = reduced;
    this.now = now;
    this.state = steps.count > 0 ? steps.snapshot(0) : emptyState();
    this.marks = this.marksFor(0);
  }

  get animating(): boolean {
    return this.anim !== null;
  }

  /** The step on screen: the one animating, else the last one shown. */
  get step(): number {
    return this.anim?.step ?? this.current;
  }

  private current = 0;
  /** The board asked for with the still step on screen (Duos). */
  private focus: DuosSide | undefined;

  get reducedMotion(): boolean {
    return this.reduced;
  }

  /** Opacity of our step marks (they fade in after a step ends; at once under reduced motion). */
  marksAlpha(on: boolean): number {
    if (!on || this.anim) return 0;
    return this.reduced ? 1 : Math.min(1, (this.now() - this.marksSince) / PART.marksIn);
  }

  /** The marks of the frame: what a targeted play aims at while its step plays, else our step marks when they are `on`. */
  overlay(on: boolean): { marks: readonly Mark[]; alpha: number } {
    const at = this.playing ?? this.sought;
    const alpha = at ? aimAlpha(at.tl.aim, at.t) : 0;
    const o = this.over;
    o.marks = alpha > 0 && at?.tl.aim ? at.tl.aim.marks : this.marks;
    o.alpha = alpha > 0 ? alpha : this.marksAlpha(on);
    return o;
  }

  /** The row `overlay` hands out, rewritten every frame. */
  private readonly over: { marks: readonly Mark[]; alpha: number } = { marks: [], alpha: 0 };

  show(i: number, animate: boolean, speed: number, focus?: DuosSide): Promise<void> {
    const before = this.ended;
    this.finish();
    this.ended = null;
    this.closing = false;
    const step = Math.min(Math.max(Math.trunc(i), 0), this.steps.count - 1);
    if (step < 0) return Promise.resolve();
    this.current = step;
    this.focus = !animate || this.reduced ? focus : undefined;
    this.marks = this.marksFor(step);
    if (!animate || this.reduced) {
      this.state = this.steps.snapshot(step, focus);
      if (focus) this.marks = [];
      this.marksSince = this.now() - PART.marksIn;
      this.dirty = true;
      return Promise.resolve();
    }
    // Played right on from the step before, the step takes over what it left running; else it starts from the table
    // on screen, the snapshot (docs/scene.md "Timings").
    const on = before?.step === step - 1;
    const tl = on ? this.steps.continued(step, (before as { tl: Timeline }).tl) : this.steps.timeline(step);
    if (!on) this.runFrom = step;
    this.at = 0;
    return new Promise<void>((resolve) => {
      this.anim = { step, tl, start: this.now(), speed, done: resolve };
    });
  }

  /** The steps' snapshots were built anew (`SceneSteps.setVisible`): a still table shows its own again. */
  relayout(): void {
    // An animating step runs on as it began and ends on the new snapshot.
    if (!this.anim && !this.ended && this.steps.count > 0) this.state = this.steps.snapshot(this.current, this.focus);
    this.dirty = true;
  }

  /** Brings a running animation to the snapshot of its step and resolves its `show`. */
  finish(): void {
    this.sought = null;
    if (!this.anim) return;
    const { done, step } = this.anim;
    this.state = this.steps.snapshot(step);
    this.anim = null;
    this.marksSince = this.now();
    this.dirty = true;
    done();
  }

  /** prefers-reduced-motion changed: turning it on ends a running animation at its snapshot. */
  setReducedMotion(on: boolean): void {
    this.reduced = on;
    if (on) {
      this.finish();
      this.ended = null;
      this.closing = false;
    }
    this.dirty = true;
  }

  /** Time into the animating step at the last tick (ms at x1). */
  private at = 0;

  /**
   * The timeline that animates and the time into it at the last tick (ms at x1), in the frame a step ends its last
   * moment; null when no step animates.
   */
  get playing(): { tl: Timeline; t: number } | null {
    const tl = this.anim?.tl ?? (this.closing ? this.ended?.tl : undefined);
    if (!tl) return null;
    const r = (this.row ??= { tl, t: 0 });
    r.tl = tl;
    r.t = this.at;
    return r;
  }

  /** The row `playing` hands out, rewritten every frame. */
  private row: { tl: Timeline; t: number } | undefined;

  /**
   * Where the particle effects of the frame are (K3b): the animating step, the time into it (ms at x1) and the first
   * step of the run played right on to it (in the frame a step ends, its last moment); null for a still step (its
   * snapshot has no particles).
   */
  get fxClock(): { step: number; t: number; from: number } | null {
    const step = this.anim?.step ?? (this.closing ? this.ended?.step : undefined);
    if (step === undefined) return null;
    const c = this.clock;
    c.step = step;
    c.t = this.at;
    c.from = this.runFrom;
    return c;
  }

  /** The row `fxClock` hands out, rewritten every frame. */
  private readonly clock = { step: 0, t: 0, from: 0 };

  /** The moment on screen: its step and the time into it (ms at x1); null, the step's end (its snapshot). */
  get moment(): { step: number; t: number | null } {
    const m = this.instant;
    m.step = this.step;
    m.t = this.anim || this.closing ? this.at : this.sought?.t ?? null;
    return m;
  }

  /** The row `moment` hands out, rewritten every frame. */
  private readonly instant: { step: number; t: number | null } = { step: 0, t: null };

  /** The speed of the animating step, 1 when none animates. */
  get speed(): number {
    return this.anim?.speed ?? (this.closing ? this.ended?.speed : undefined) ?? 1;
  }

  /**
   * Advances the animation to `now`; true when the scene changed. `build` false (the frame is not drawn: the canvas is
   * off screen): the step still ends on time, its state is not built.
   *
   * The frame a step reaches its end in draws the last moment of its timeline (`LAST_MS` before its end): the
   * snapshot's table with what the step hands on still running (splats, a breaking shield, particles). Its `show`
   * resolves in that frame, so a step played right on starts before the next frame and takes them over. A frame after
   * it without a new step draws the snapshot. Until P4o that frame drew nothing (the snapshot waited a frame), and one
   * picture stood two frames at every step's boundary (QA P4n).
   */
  tick(now: number, build = true): boolean {
    this.closing = false;
    if (this.anim) {
      const t = (now - this.anim.start) * this.anim.speed;
      if (t >= this.anim.tl.duration) {
        const { step, tl, speed, frame } = this.anim;
        this.finish();
        this.ended = { step, tl, speed };
        this.at = tl.duration > LAST_MS ? tl.duration - LAST_MS : tl.duration;
        if (build) {
          this.state = sceneAt(tl, this.at, frame);
          this.closing = true;
        }
      } else {
        this.at = t;
        if (build) this.state = this.anim.frame = sceneAt(this.anim.tl, t, this.anim.frame);
      }
      this.dirty = true;
    } else if (this.ended) {
      // No step was played right on: the snapshot, and a step after it starts from the table on screen.
      this.state = this.steps.snapshot(this.ended.step);
      this.ended = null;
      this.dirty = true;
    }
    return this.dirty;
  }

  /** The dev page and the shots: the scene `t` ms into step `i`; `played`: as playing on from its combat's start. */
  seek(i: number, t: number, played = false): void {
    this.finish();
    this.ended = null;
    this.closing = false;
    this.current = i;
    const tl = played ? this.steps.chained(i) : this.steps.timeline(i);
    this.state = t >= tl.duration ? this.steps.snapshot(i) : sceneAt(tl, t);
    this.sought = t < tl.duration ? { tl, t } : null;
    this.marks = this.marksFor(i);
    this.dirty = true;
  }

  private marksFor(i: number): Mark[] {
    return this.steps.marks(i);
  }
}
