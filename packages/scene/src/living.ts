// What of the table never stands still: the flag, the sign, the gryphon, the fireflies (docs/scene.md "The living
// table"). Its time is the game's, not the clock's: a moment of a step has one picture, however it was come to. So it
// stands while the player is paused and asks for no frame of its own, and it is the first thing a slow device goes
// without.

/** The steps as the clock needs them. */
export interface Lengths {
  readonly count: number;
  /** How long step `i` plays (ms at x1). */
  length(i: number): number;
}

/** The game's time: how long the steps before a moment play, one after another. */
export class MatchClock {
  private readonly steps: Lengths;
  /** When each step starts (ms), as far as it was asked. */
  private readonly starts = [0];

  constructor(steps: Lengths) {
    this.steps = steps;
  }

  /** When step `i` starts (ms). */
  start(i: number): number {
    const to = Math.min(Math.max(i, 0), this.steps.count);
    for (let k = this.starts.length; k <= to; k++) this.starts.push((this.starts[k - 1] as number) + this.steps.length(k - 1));
    return this.starts[to] as number;
  }

  /** The time (s) `t` ms into step `i`; null, a still step: its end, where the next one starts. */
  at(i: number, t: number | null): number {
    const end = this.start(i + 1);
    return (t === null ? end : Math.min(this.start(i) + Math.max(t, 0), end)) / 1000;
  }
}

/** Frames looked back on. */
const FRAMES = 90;
/** Slower than this on average (ms a frame, 40 a second), the table goes without its own motion. */
const SLOW_MS = 25;
/** A longer gap is no slow frame: the page was hidden, a picture came late. */
const GAP_MS = 250;

/**
 * Watches the frames of the steps that play and tells when the device has none to spare. It is asked before the player
 * offers the low quality (`FpsMonitor`: below 20 a second), and does not change its mind until `reset`: motion that comes
 * and goes is worse than none.
 */
export class Spare {
  slow = false;
  private last: number | null = null;
  private sum = 0;
  private n = 0;

  /** A frame at `now`; `playing`, a step plays in it. */
  frame(now: number, playing: boolean): void {
    const gap = this.last === null ? null : now - this.last;
    this.last = playing ? now : null;
    if (!playing || gap === null || gap > GAP_MS || this.slow) return;
    this.sum += gap;
    if (++this.n < FRAMES) return;
    this.slow = this.sum / this.n > SLOW_MS;
    this.sum = this.n = 0;
  }

  reset(): void {
    this.slow = false;
    this.sum = this.n = 0;
  }
}
