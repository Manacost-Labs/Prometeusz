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
  /** An animation ended in the last `tick`: its snapshot is drawn a frame later, so that a step played right after it
   * takes over without that frame (a splat carried into the next step would blink). */
  ended = false;
  private anim: { step: number; tl: Timeline; start: number; speed: number; done: () => void; frame?: SceneState } | null = null;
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

  get reducedMotion(): boolean {
    return this.reduced;
  }

  /** Opacity of our step marks (they fade in after a step ends; at once under reduced motion). */
  marksAlpha(on: boolean): number {
    if (!on || this.anim) return 0;
    return this.reduced ? 1 : Math.min(1, (this.now() - this.marksSince) / PART.marksIn);
  }

  show(i: number, animate: boolean, speed: number): Promise<void> {
    this.finish();
    const step = Math.min(Math.max(Math.trunc(i), 0), this.steps.count - 1);
    if (step < 0) return Promise.resolve();
    this.marks = this.marksFor(step);
    if (!animate || this.reduced) {
      this.state = this.steps.snapshot(step);
      this.marksSince = this.now() - PART.marksIn;
      this.dirty = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.anim = { step, tl: this.steps.timeline(step), start: this.now(), speed, done: resolve };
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
    if (on) this.finish();
    this.dirty = true;
  }

  /** Advances the animation to `now`; true when the scene changed. */
  tick(now: number): boolean {
    if (this.anim) {
      const t = (now - this.anim.start) * this.anim.speed;
      if (t >= this.anim.tl.duration) {
        this.finish();
        this.ended = true;
      } else {
        this.state = this.anim.frame = sceneAt(this.anim.tl, t, this.anim.frame);
      }
      this.dirty = true;
    }
    return this.dirty;
  }

  /** The dev page and the shots: the scene `t` ms into step `i`. */
  seek(i: number, t: number): void {
    this.finish();
    const tl = this.steps.timeline(i);
    this.state = t >= tl.duration ? this.steps.snapshot(i) : sceneAt(tl, t);
    this.marks = this.marksFor(i);
    this.dirty = true;
  }

  private marksFor(i: number): Mark[] {
    const step = this.steps.replay.steps[i];
    return step ? marksOf(step, this.steps.timeline(i)) : [];
  }
}
