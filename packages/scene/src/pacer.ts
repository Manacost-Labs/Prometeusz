// Which frames the scene draws (P4g, R6 finding 3: paused, it drew 60 frames a second, about a third of a CPU core and
// a fifth of the GPU, for the idle shaders alone). A playing step draws every frame, as before. A still table runs its
// idle effects (crown flames, glows) at 30 frames a second for `CALM_MS`, then stands on its last frame and draws only
// what changes (hover, preview, resize, a texture that arrived). Their clock stands with them, so they go on from
// where they stopped, without a jump.

/** A still table keeps its idle effects moving this long after the last step or command (ms), then stands still. */
export const CALM_MS = 10_000;
/** The idle effects of a still table: at most this many frames a second. */
export const STILL_FPS = 30;
/**
 * After a step's animation, frames stay at the display's rate this long (ms): the player's dwell between steps that
 * play on (`MIN_STEP_MS` 150 ms) looks as before.
 */
export const PLAY_GRACE_MS = 1000;
/** A frame of a 60 Hz display may come this much early (ms) and still count as the next 30 fps frame. */
const EARLY_MS = 4;

export interface FrameState {
  /** A step animates. */
  animating: boolean;
  /** The picture changed since the last drawn frame. */
  dirty: boolean;
  /** prefers-reduced-motion: the idle effects stand still; only changes draw (as before). */
  reduced: boolean;
}

export class Pacer {
  /** The idle effects' clock (s): runs with the wall clock while they move, stands while the table stands still. */
  time = 0;
  private last: number;
  private moving = false;
  private calmSince: number;
  private playedAt = -Infinity;
  private drawnAt = -Infinity;

  constructor(now: number) {
    this.last = now;
    this.calmSince = now;
  }

  /** A command (a step shown, a resize, the pointer on a new hero): the idle effects move again for `CALM_MS`. */
  stir(now: number): void {
    this.calmSince = now;
  }

  /** The idle effects move at `now`. */
  live(now: number, reduced: boolean): boolean {
    return !reduced && (now - this.playedAt < PLAY_GRACE_MS || now - this.calmSince < CALM_MS);
  }

  /** Whether frame `now` is drawn; advances the idle clock. */
  frame(now: number, s: FrameState): boolean {
    if (s.animating) {
      this.playedAt = now;
      this.calmSince = now;
    }
    const live = this.live(now, s.reduced);
    // The first frame after a stand adds nothing: the effects go on from the frame they stood on.
    if (live && this.moving) this.time += (now - this.last) / 1000;
    this.moving = live;
    this.last = now;
    let draw: boolean;
    if (!s.reduced && now - this.playedAt < PLAY_GRACE_MS) draw = true;
    else if (s.dirty) draw = true;
    else draw = live && now - this.drawnAt >= 1000 / STILL_FPS - EARLY_MS;
    if (draw) this.drawnAt = now;
    return draw;
  }

  /** The canvas left the screen or the page was hidden: on return the effects go on from where they were. */
  pause(): void {
    this.moving = false;
  }
}
