// The hover preview keeps up with the table while a step plays (gaps.md B5, QA P4c Q2): cards move under a resting
// pointer, so the preview is checked when a step starts, every `FOLLOW_MS` of its animation, and when it ends.

/** How often the preview is checked while a step animates, ms. */
export const FOLLOW_MS = 100;

export class PreviewFollow {
  private at = '';
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly check: () => void;

  constructor(check: () => void) {
    this.check = check;
  }

  /** A playback state: a step or animation that changed is checked at once; while it animates, every `FOLLOW_MS`. */
  update(step: number, animating: boolean): void {
    const at = `${String(step)}:${String(animating)}`;
    if (at === this.at) return;
    this.at = at;
    this.check();
    if (!animating) this.stop();
    else this.timer ??= setInterval(this.check, FOLLOW_MS);
  }

  /** A new scene or none: no timer, and the next state is checked. */
  reset(): void {
    this.at = '';
    this.stop();
  }

  private stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
