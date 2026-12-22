import type { DuosSide } from '@hearthpulse/hpr';
import type { Speed } from './speed.ts';

// Which step the scene shows and when it moves on (AC12, design.md §П1, §П2). The scene animates a step and settles
// it in its snapshot; this decides what to show next. Every command interrupts the one before it: the scene finishes a
// running step as its snapshot when asked for another.

/** The part of the scene that playback drives. */
export interface Stage {
  readonly stepCount: number;
  durationOf(step: number): number;
  /** `played`: moved on to by Play or the next step's key, also under reduced motion (the scene's sounds play). */
  show(step: number, o: { animate: boolean; speed: Speed; played: boolean; focus?: DuosSide }): Promise<void>;
}

export interface Clock {
  now(): number;
  delay(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => performance.now(),
  delay: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

export interface PlaybackState {
  step: number;
  playing: boolean;
  speed: Speed;
  /** The scene is animating a step (never under reduced motion). */
  animating: boolean;
  /** The step is on the table; false while its textures are awaited or it plays in. */
  shown: boolean;
  /** One paused view of the other Duos board. Every ordinary navigation takes the recorded focus again. */
  focus?: DuosSide;
}

/** A step without animation still stays this long while playing (the pause between steps). */
export const MIN_STEP_MS = 150;
/** Under prefers-reduced-motion playing shows a step a second at ×1. */
export const REDUCED_STEP_MS = 1000;

export class Playback {
  /** The first step has an animation of its own (a Constructed game: the heroes fall into their sockets): Play plays it. */
  opening = false;
  private step = 0;
  private playing = false;
  private animating = false;
  private focus: DuosSide | undefined;
  private settled = false;
  /** Bumped by every show: a show that finds it changed was interrupted. */
  private shown = 0;
  /** Bumped by every command: a play loop that finds it changed stops. */
  private session = 0;

  private readonly stage: Stage;
  private readonly clock: Clock;
  private speed: Speed;
  private reducedMotion: boolean;
  private readonly onChange: (state: PlaybackState) => void;
  private readonly onError: (error: unknown) => void;

  /** `onError`: the scene failed to show a step; playback has stopped. */
  constructor(stage: Stage, clock: Clock, speed: Speed, reducedMotion: boolean, onChange: (state: PlaybackState) => void,
    onError: (error: unknown) => void) {
    this.stage = stage;
    this.clock = clock;
    this.speed = speed;
    this.reducedMotion = reducedMotion;
    this.onChange = onChange;
    this.onError = onError;
  }

  get state(): PlaybackState {
    return { step: this.step, playing: this.playing, speed: this.speed, animating: this.animating, shown: this.settled, ...(this.focus && { focus: this.focus }) };
  }

  get lastStep(): number {
    return Math.max(0, this.stage.stepCount - 1);
  }

  /** At the last step and paused: the play button reads "Watch from the start". */
  get atEnd(): boolean {
    return !this.playing && this.step >= this.lastStep;
  }

  play(): void {
    if (this.playing) return;
    this.playing = true;
    this.emit();
    if (this.step >= this.lastStep || (this.opening && this.step === 0)) {
      this.jump(0, this.opening);
      return;
    }

    void this.loop();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.session++;
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** A step as its snapshot: the timeline, Home/End, segments, step back. Playing goes on from there. */
  seek(step: number): void {
    this.jump(Math.min(Math.max(0, Math.trunc(step)), this.lastStep), false);
  }

  /** Interrupt an animation or a wait for textures on this very step. No sound and no extra replay step. */
  inspect(focus?: DuosSide): void {
    this.pause();
    this.jump(this.step, false, focus);
  }

  /** The next step, animated unless the key repeats. */
  forward(animate: boolean): void {
    if (this.step < this.lastStep) this.jump(this.step + 1, animate);
  }

  back(): void {
    if (this.step > 0) this.jump(this.step - 1, false);
  }

  setSpeed(speed: Speed): void {
    if (speed === this.speed) return;
    this.speed = speed;
    this.emit();
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
  }

  dispose(): void {
    this.playing = false;
    this.session++;
    this.shown++;
  }

  private jump(step: number, animate: boolean, focus?: DuosSide): void {
    const session = ++this.session;
    void this.show(step, animate, focus).then(done => {
      if (done && this.playing && session === this.session) void this.loop();
    });
  }

  private async loop(): Promise<void> {
    const session = ++this.session;
    while (this.playing && session === this.session) {
      if (this.step >= this.lastStep) {
        this.playing = false;
        this.emit();
        return;
      }

      const started = this.clock.now();
      const next = this.step + 1;
      if (!(await this.show(next, true)) || session !== this.session) return;
      const dwell = (this.reducedMotion ? REDUCED_STEP_MS : Math.max(this.stage.durationOf(next), MIN_STEP_MS)) / this.speed;
      const left = dwell - (this.clock.now() - started);
      if (left > 0) await this.clock.delay(left);
    }
  }

  /** Shows a step; false when another show took over before it ended. */
  private async show(step: number, animate: boolean, focus?: DuosSide): Promise<boolean> {
    const shown = ++this.shown;
    this.step = step;
    this.focus = focus;
    this.animating = animate && !this.reducedMotion;
    this.settled = false;
    this.emit();
    try {
      await this.stage.show(step, { animate: this.animating, speed: this.speed, played: animate, ...(focus && { focus }) });
    } catch (error) {
      if (shown !== this.shown) return false;
      this.playing = false;
      this.animating = false;
      this.session++;
      this.shown++;
      // The owner shows the error first: a change notice into a broken scene must not swallow it.
      this.onError(error);
      return false;
    }

    if (shown !== this.shown) return false;
    this.animating = false;
    this.settled = true;
    this.emit();
    return true;
  }

  private emit(): void {
    this.onChange(this.state);
  }
}
