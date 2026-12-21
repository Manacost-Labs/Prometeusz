// Watches frame timing during active playback to detect sustained low FPS on weak devices (no GPU, slow phone)
// and offer switching to low quality without interrupting playback or firing on pauses/tab switches.

/** Sustained average FPS below this triggers a low-quality suggestion. */
export const LOW_FPS_THRESHOLD = 20;
/** Minimum animating frames sampled before judging FPS. */
export const FPS_MIN_FRAMES = 24;
/** Minimum active window (ms) before judging FPS. */
export const FPS_WINDOW_MS = 1800;
/** Ignore gaps larger than this (tab switch, pause, breakpoint). */
const MAX_FRAME_GAP_MS = 500;

export interface FpsClock {
  requestFrame(cb: (now: number) => void): number;
  cancelFrame(id: number): void;
}

const browserClock: FpsClock = {
  requestFrame: cb => requestAnimationFrame(cb),
  cancelFrame: id => { cancelAnimationFrame(id); },
};

export class FpsMonitor {
  private readonly onLowFps: (fps: number) => void;
  private readonly clock: FpsClock;
  private raf = 0;
  private active = false;
  private triggered = false;
  private last = 0;
  private frames = 0;
  private elapsed = 0;

  constructor(onLowFps: (fps: number) => void, clock: FpsClock = browserClock) {
    this.onLowFps = onLowFps;
    this.clock = clock;
  }

  /** Start or stop measuring; call with `true` only while steps are actively playing and animating. */
  setActive(on: boolean): void {
    if (this.triggered || on === this.active) return;
    this.active = on;
    if (!on) {
      this.stopRaf();
      this.reset();
      return;
    }
    this.reset();
    this.raf = this.clock.requestFrame(this.tick);
  }

  /** Permanently stop monitoring for this player instance. */
  dispose(): void {
    this.triggered = true;
    this.active = false;
    this.stopRaf();
  }

  private reset(): void {
    this.last = 0;
    this.frames = 0;
    this.elapsed = 0;
  }

  private stopRaf(): void {
    if (this.raf !== 0) {
      this.clock.cancelFrame(this.raf);
      this.raf = 0;
    }
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    if (!this.active || this.triggered) return;
    if (this.last > 0) {
      const dt = now - this.last;
      if (dt > 0 && dt <= MAX_FRAME_GAP_MS) {
        this.frames++;
        this.elapsed += dt;
        if (this.frames >= FPS_MIN_FRAMES && this.elapsed >= FPS_WINDOW_MS) {
          const fps = (this.frames * 1000) / this.elapsed;
          if (fps < LOW_FPS_THRESHOLD) {
            this.triggered = true;
            this.active = false;
            this.onLowFps(fps);
            return;
          }
          // Healthy window: roll forward cleanly.
          this.frames = 0;
          this.elapsed = 0;
        }
      }
    }
    this.last = now;
    this.raf = this.clock.requestFrame(this.tick);
  };
}
