import { describe, expect, it } from 'vitest';
import { FPS_MIN_FRAMES, FpsMonitor } from '../src/ui/fps-monitor.ts';

class FakeClock {
  private nextId = 1;
  private cb: ((now: number) => void) | null = null;
  cancelled = 0;

  requestFrame(cb: (now: number) => void): number {
    this.cb = cb;
    return this.nextId++;
  }

  cancelFrame(): void {
    this.cb = null;
    this.cancelled++;
  }

  step(now: number): void {
    const fn = this.cb;
    this.cb = null;
    fn?.(now);
  }

  get scheduled(): boolean {
    return this.cb !== null;
  }
}

describe('FpsMonitor', () => {
  it('fires once when sustained playback FPS stays below threshold', () => {
    const clock = new FakeClock();
    const calls: number[] = [];
    const monitor = new FpsMonitor(fps => { calls.push(fps); }, clock);
    monitor.setActive(true);

    // 100 ms per frame (~10 FPS) over 25 frames = 2500 ms.
    let now = 1000;
    for (let i = 0; i <= FPS_MIN_FRAMES + 2; i++) {
      clock.step(now);
      now += 100;
    }

    expect(calls).toHaveLength(1);
    expect(calls[0]).toBeLessThan(15);
    expect(clock.scheduled).toBe(false);
  });

  it('does not trigger at healthy frame rates (60 FPS)', () => {
    const clock = new FakeClock();
    const calls: number[] = [];
    const monitor = new FpsMonitor(fps => { calls.push(fps); }, clock);
    monitor.setActive(true);

    let now = 1000;
    for (let i = 0; i < 200; i++) {
      clock.step(now);
      now += 16.67;
    }

    expect(calls).toHaveLength(0);
    expect(clock.scheduled).toBe(true);
    monitor.dispose();
    expect(clock.scheduled).toBe(false);
  });

  it('ignores long tab-switch gaps and resets on pause', () => {
    const clock = new FakeClock();
    const calls: number[] = [];
    const monitor = new FpsMonitor(fps => { calls.push(fps); }, clock);
    monitor.setActive(true);

    // 10 slow frames, then a pause resets the counter.
    let now = 1000;
    for (let i = 0; i < 10; i++) {
      clock.step(now);
      now += 100;
    }
    monitor.setActive(false);
    expect(clock.cancelled).toBeGreaterThan(0);

    // Resume with healthy frames and one 2000ms tab-switch gap (must be ignored).
    monitor.setActive(true);
    clock.step(now);
    now += 2000;
    for (let i = 0; i < 140; i++) {
      clock.step(now);
      now += 16.67;
    }
    expect(calls).toHaveLength(0);
    monitor.dispose();
  });
});
