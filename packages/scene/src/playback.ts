import { sceneAt, type Timeline } from './choreo.ts';
import { marks as marksOf, type Mark } from './marks.ts';
import type { SceneState } from './model.ts';
import type { StepScenes } from './scene.ts';
import { emptyState } from './snapshot.ts';
import { PART } from './timings.ts';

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
  /** The step whose animation ran to its end, and its timeline, while its snapshot is not on screen yet. */
  private ended: { step: number; tl: Timeline } | null = null;
  /** A frame was held for `ended`. */
  private held = false;
  private marksSince = 0;
  private reduced: boolean;
  private readonly steps: StepScenes;
  private readonly now: () => number;

  constructor(steps: StepScenes, reduced: boolean, now: () => number) {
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

  get reducedMotion(): boolean {
    return this.reduced;
  }

  /** Opacity of our step marks (they fade in after a step ends; at once under reduced motion). */
  marksAlpha(on: boolean): number {
    if (!on || this.anim) return 0;
    return this.reduced ? 1 : Math.min(1, (this.now() - this.marksSince) / PART.marksIn);
  }

  show(i: number, animate: boolean, speed: number): Promise<void> {
    const before = this.ended;
    this.finish();
    this.ended = null;
    const step = Math.min(Math.max(Math.trunc(i), 0), this.steps.count - 1);
    if (step < 0) return Promise.resolve();
    this.current = step;
    this.marks = this.marksFor(step);
    if (!animate || this.reduced) {
      this.state = this.steps.snapshot(step);
      this.marksSince = this.now() - PART.marksIn;
      this.dirty = true;
      return Promise.resolve();
    }
    // Played right on from the step before, the step takes over what it left running; else it starts from the table
    // on screen, the snapshot (docs/scene.md "Timings").
    const on = before?.step === step - 1;
    const tl = on ? this.steps.continued(step, (before as { tl: Timeline }).tl) : this.steps.timeline(step);
    if (!on) this.runFrom = step;
    return new Promise<void>((resolve) => {
      this.anim = { step, tl, start: this.now(), speed, done: resolve };
    });
  }

  /** Brings a running animation to the snapshot of its step and resolves its `show`. */
  finish(): void {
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
    }
    this.dirty = true;
  }

  /** Time into the animating step at the last tick (ms at x1). */
  private at = 0;

  /** The timeline that animates and the time into it at the last tick (ms at x1); null when no step animates. */
  get playing(): { tl: Timeline; t: number } | null {
    return this.anim ? { tl: this.anim.tl, t: this.at } : null;
  }

  /**
   * Where the particle effects of the frame are (K3b): the animating step, the time into it (ms at x1) and the first
   * step of the run played right on to it; null for a still step (its snapshot has no particles).
   */
  get fxClock(): { step: number; t: number; from: number } | null {
    if (!this.anim) return null;
    const c = this.clock;
    c.step = this.anim.step;
    c.t = this.at;
    c.from = this.runFrom;
    return c;
  }

  /** The row `fxClock` hands out, rewritten every frame. */
  private readonly clock = { step: 0, t: 0, from: 0 };

  /** The speed of the animating step, 1 when none animates. */
  get speed(): number {
    return this.anim?.speed ?? 1;
  }

  /**
   * Advances the animation to `now`; true when the scene changed. `build` false (the frame is not drawn: the canvas is
   * off screen): the step still ends on time, its state is not built.
   */
  tick(now: number, build = true): boolean {
    if (this.anim) {
      const t = (now - this.anim.start) * this.anim.speed;
      this.at = t;
      if (t >= this.anim.tl.duration) {
        const { step, tl } = this.anim;
        this.finish();
        this.ended = { step, tl };
        this.held = false;
      } else if (build) {
        this.state = this.anim.frame = sceneAt(this.anim.tl, t, this.anim.frame);
      }
      this.dirty = true;
    }
    return this.dirty;
  }

  /**
   * Whether the frame loop skips this frame: a step just ran to its end and the next one may follow at once, so its
   * snapshot waits one frame (a carried splat would blink); the frame after draws it and ends the continuation.
   */
  holdFrame(): boolean {
    if (!this.ended) return false;
    if (this.held) {
      this.ended = null;
      this.held = false;
      return false;
    }
    this.held = true;
    return true;
  }

  /** The dev page and the shots: the scene `t` ms into step `i`; `played`: as playing on from its combat's start. */
  seek(i: number, t: number, played = false): void {
    this.finish();
    this.ended = null;
    const tl = played ? this.steps.chained(i) : this.steps.timeline(i);
    this.state = t >= tl.duration ? this.steps.snapshot(i) : sceneAt(tl, t);
    this.marks = this.marksFor(i);
    this.dirty = true;
  }

  private marksFor(i: number): Mark[] {
    const step = this.steps.replay.steps[i];
    return step ? marksOf(step, this.steps.timeline(i)) : [];
  }
}
