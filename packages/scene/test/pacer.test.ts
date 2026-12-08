// The frames the scene draws (P4g, R6 finding 3): every frame while a step plays, the idle effects at 30 frames a
// second on a still table, nothing but changes once it has stood still for CALM_MS, and no jump of their clock.
import { describe, expect, it } from 'vitest';
import { CALM_MS, Pacer, PLAY_GRACE_MS, STILL_FPS } from '../src/pacer.ts';

const FRAME = 1000 / 60;

/** Frames of a 60 Hz display from `from` for `ms`: how many were drawn, and the idle clock after. */
function run(p: Pacer, from: number, ms: number, s: { animating?: boolean; reduced?: boolean; dirtyAt?: number[] } = {}): { drawn: number; end: number } {
  let drawn = 0;
  let now = from;
  for (let k = 0; now < from + ms; k++, now = from + k * FRAME) {
    const dirty = s.dirtyAt?.some((t) => Math.abs(t - now) < FRAME / 2) ?? false;
    if (p.frame(now, { animating: s.animating ?? false, dirty, reduced: s.reduced ?? false })) drawn++;
  }
  return { drawn, end: now };
}

describe('the frames of the scene (P4g)', () => {
  it('a playing step draws every frame, and the idle clock follows the wall clock', () => {
    const p = new Pacer(0);
    const { drawn } = run(p, 0, 1000, { animating: true });
    expect(drawn).toBe(60);
    expect(p.time).toBeCloseTo(1 - FRAME / 1000, 2);
  });

  it('for PLAY_GRACE_MS after a step the frames stay at 60: the dwell between played steps looks as before', () => {
    const p = new Pacer(0);
    const { end } = run(p, 0, 500, { animating: true });
    expect(run(p, end, PLAY_GRACE_MS - 2 * FRAME).drawn).toBe(Math.ceil((PLAY_GRACE_MS - 2 * FRAME) / FRAME));
  });

  it(`a still table: the idle effects at ${STILL_FPS} frames a second, then nothing after CALM_MS; its clock stands`, () => {
    const p = new Pacer(0);
    const early = run(p, PLAY_GRACE_MS, 1000);
    expect(early.drawn).toBe(30);
    const late = run(p, CALM_MS + 100, 2000);
    expect(late.drawn).toBe(0);
    const stood = p.time;
    run(p, CALM_MS + 3000, 1000);
    expect(p.time).toBe(stood);
  });

  it('a change draws at once, on a stood table too, with the clock where it stood', () => {
    const p = new Pacer(0);
    run(p, 0, CALM_MS + 500);
    const stood = p.time;
    const at = CALM_MS + 1000;
    expect(run(p, at, 200, { dirtyAt: [at + 5 * FRAME] }).drawn).toBe(1);
    expect(p.time).toBe(stood);
  });

  it('stirred after a stand, the effects go on from where they stood: no jump of the clock', () => {
    const p = new Pacer(0);
    run(p, 0, CALM_MS + 500);
    const stood = p.time;
    const at = CALM_MS + 60_000;
    p.stir(at);
    p.frame(at, { animating: false, dirty: true, reduced: false });
    expect(p.time).toBe(stood);
    p.frame(at + FRAME, { animating: false, dirty: false, reduced: false });
    expect(p.time).toBeCloseTo(stood + FRAME / 1000, 6);
  });

  it('back on screen after a pause: no jump either', () => {
    const p = new Pacer(0);
    run(p, 0, 1000, { animating: true });
    const before = p.time;
    p.pause();
    p.frame(30_000, { animating: true, dirty: true, reduced: false });
    expect(p.time).toBe(before);
  });

  it('reduced motion: only changes draw and the effects never move (as before)', () => {
    const p = new Pacer(0);
    expect(run(p, 0, 1000, { reduced: true }).drawn).toBe(0);
    expect(run(p, 1000, 1000, { reduced: true, dirtyAt: [1500] }).drawn).toBe(1);
    expect(p.live(1500, true)).toBe(false);
    expect(p.time).toBe(0);
  });
});
