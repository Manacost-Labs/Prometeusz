// AC12: what play, pause, steps and jumps ask of the scene; reduced motion never animates.
import { describe, expect, it } from 'vitest';
import { Playback, REDUCED_STEP_MS, type Clock, type PlaybackState, type Stage } from '../src/player/playback.ts';
import type { Speed } from '../src/player/speed.ts';

interface Shown { step: number; animate: boolean; speed: Speed }

/** A scene whose animations end when the test says so (`hold`) or at once. */
class FakeStage implements Stage {
  readonly shown: Shown[] = [];
  /** Whether each shown step was played on (its sounds play), in order. */
  readonly played: boolean[] = [];
  private held: (() => void)[] = [];
  readonly stepCount: number;
  private readonly hold: boolean;
  constructor(stepCount: number, hold = false) {
    this.stepCount = stepCount;
    this.hold = hold;
  }

  durationOf(): number {
    return 400;
  }

  show(step: number, o: { animate: boolean; speed: Speed; played?: boolean }): Promise<void> {
    this.shown.push({ step, animate: o.animate, speed: o.speed });
    this.played.push(o.played === true);
    if (!this.hold) return Promise.resolve();
    // The scene finishes a running step as its snapshot when asked for another.
    this.release();
    return new Promise(resolve => { this.held.push(resolve); });
  }

  release(): void {
    const held = this.held;
    this.held = [];
    for (const r of held) r();
  }
}

/** Time that only moves when a delay is asked: every delay ends at once and is recorded. */
class FakeClock implements Clock {
  readonly delays: number[] = [];
  private t = 0;
  now(): number {
    return this.t;
  }

  delay(ms: number): Promise<void> {
    this.delays.push(ms);
    this.t += ms;
    return Promise.resolve();
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

function make(count: number, o: { reduced?: boolean; speed?: Speed; hold?: boolean } = {}) {
  const stage = new FakeStage(count, o.hold);
  const clock = new FakeClock();
  const states: PlaybackState[] = [];
  const errors: unknown[] = [];
  const playback = new Playback(stage, clock, o.speed ?? 1, o.reduced ?? false, s => states.push(s), e => errors.push(e));
  return { stage, clock, states, errors, playback };
}

describe('playing', () => {
  it('opens paused and plays every next step animated, to the end, then stops', async () => {
    const { stage, playback } = make(5);
    playback.seek(0);
    await settle();
    expect(playback.state).toMatchObject({ step: 0, playing: false });

    playback.play();
    for (let i = 0; i < 20; i++) await settle();

    expect(stage.shown).toEqual([
      { step: 0, animate: false, speed: 1 },
      { step: 1, animate: true, speed: 1 },
      { step: 2, animate: true, speed: 1 },
      { step: 3, animate: true, speed: 1 },
      { step: 4, animate: true, speed: 1 },
    ]);
    expect(playback.state).toMatchObject({ step: 4, playing: false });
    expect(playback.atEnd).toBe(true);
  });

  it('at the end Play starts over from the first step', async () => {
    const { stage, playback } = make(3);
    playback.seek(2);
    await settle();
    playback.play();
    for (let i = 0; i < 20; i++) await settle();

    expect(stage.shown.map(s => [s.step, s.animate])).toEqual([[2, false], [0, false], [1, true], [2, true]]);
  });

  it('a game with an opening plays its first step too, from the start and over again', async () => {
    const { stage, playback } = make(2);
    playback.opening = true;
    playback.seek(0);
    await settle();
    for (let n = 0; n < 2; n++) {
      playback.play();
      for (let i = 0; i < 20; i++) await settle();
    }
    expect(stage.shown.map(s => [s.step, s.animate])).toEqual([[0, false], [0, true], [1, true], [0, true], [1, true]]);
  });

  it('waits each step\'s length at the speed asked', async () => {
    const { clock, playback } = make(3, { speed: 2 });
    playback.play();
    for (let i = 0; i < 20; i++) await settle();

    expect(clock.delays).toEqual([200, 200]);
  });

  it('under reduced motion nothing animates and a step lasts 1 s ÷ speed', async () => {
    const { stage, clock, playback } = make(4, { reduced: true, speed: 4 });
    playback.play();
    for (let i = 0; i < 20; i++) await settle();

    expect(stage.shown.every(s => !s.animate)).toBe(true);
    // Still played on: the scene plays the steps' sounds (reduced motion does not mute).
    expect(stage.played).toEqual([true, true, true]);
    expect(clock.delays).toEqual([REDUCED_STEP_MS / 4, REDUCED_STEP_MS / 4, REDUCED_STEP_MS / 4]);
  });

  it('pause stops before the next step', async () => {
    const { stage, playback } = make(10, { hold: true });
    playback.play();
    await settle();
    playback.pause();
    stage.release();
    for (let i = 0; i < 20; i++) await settle();

    expect(stage.shown.map(s => s.step)).toEqual([1]);
    expect(playback.state.playing).toBe(false);
  });
});

describe('a scene that fails', () => {
  it('a step the scene cannot show stops playing and reports the error once', async () => {
    const { stage, playback, errors } = make(10);
    let calls = 0;
    stage.show = (step, o) => {
      stage.shown.push({ step, animate: o.animate, speed: o.speed });
      return ++calls === 2 ? Promise.reject(new Error('lost')) : Promise.resolve();
    };
    playback.play();
    for (let i = 0; i < 20; i++) await settle();

    expect(errors).toHaveLength(1);
    expect(playback.state).toMatchObject({ playing: false, animating: false });
    expect(stage.shown.map(s => s.step)).toEqual([1, 2]);
  });
});

describe('a scene broken everywhere', () => {
  it('a failed step reports the error even when the change notice after it would throw', async () => {
    const errors: unknown[] = [];
    let broken = false;
    const stage: Stage = {
      stepCount: 5,
      durationOf: () => 400,
      show: () => {
        broken = true;
        return Promise.reject(new Error('lost'));
      },
    };
    const playback = new Playback(stage, new FakeClock(), 1, false, () => { if (broken) throw new Error('setMarks'); },
      e => errors.push(e));
    playback.forward(true);
    for (let i = 0; i < 10; i++) await settle();

    expect(errors).toHaveLength(1);
    expect(playback.state.playing).toBe(false);
  });
});

describe('commands', () => {
  it('→ animates the next step, a repeated → does not; ← and jumps show snapshots', async () => {
    const { stage, playback } = make(10);
    playback.forward(true);
    await settle();
    playback.forward(false);
    await settle();
    playback.back();
    await settle();
    playback.seek(7);
    await settle();

    expect(stage.shown).toEqual([
      { step: 1, animate: true, speed: 1 },
      { step: 2, animate: false, speed: 1 },
      { step: 1, animate: false, speed: 1 },
      { step: 7, animate: false, speed: 1 },
    ]);
    // Only → plays a step on (its sounds); a held →, ← and a jump do not.
    expect(stage.played).toEqual([true, false, false, false]);
  });

  it('nothing before the first step or past the last', async () => {
    const { stage, playback } = make(3);
    playback.back();
    playback.seek(-5);
    await settle();
    playback.seek(99);
    await settle();
    playback.forward(true);
    await settle();

    expect(stage.shown.map(s => s.step)).toEqual([0, 2]);
  });

  it('a command during an animation takes over: the step it interrupted ends as its snapshot', async () => {
    const { stage, playback, states } = make(10, { hold: true });
    playback.forward(true);
    await settle();
    expect(playback.state.animating).toBe(true);

    playback.seek(5);
    await settle();
    stage.release();
    await settle();

    expect(stage.shown.map(s => [s.step, s.animate])).toEqual([[1, true], [5, false]]);
    expect(playback.state).toMatchObject({ step: 5, animating: false });
    expect(states.at(-1)).toMatchObject({ step: 5 });
  });

  it('a jump while playing goes on playing from there', async () => {
    const { stage, playback } = make(10, { hold: true });
    playback.play();
    await settle();
    playback.seek(7);
    await settle();
    stage.release();
    for (let i = 0; i < 5; i++) {
      await settle();
      stage.release();
    }

    expect(stage.shown.map(s => s.step).slice(0, 3)).toEqual([1, 7, 8]);
  });

  it('the speed goes to the scene from the next step', async () => {
    const { stage, playback } = make(5);
    playback.setSpeed(4);
    playback.forward(true);
    await settle();

    expect(stage.shown).toEqual([{ step: 1, animate: true, speed: 4 }]);
  });
});
