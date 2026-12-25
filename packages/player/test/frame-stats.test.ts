import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { against, alwaysDrawing, isClear, median, readBuild } from '../goldens/frame-stats.ts';

// The frame cost without the pack and the browser: what CI can check (docs/frame-cost.md).

describe('the frame cost', () => {
  it('finds in the pacer what makes a table at rest skip frames', () => {
    const source = readFileSync(new URL('../../scene/src/pacer.ts', import.meta.url), 'utf8');
    const changed = alwaysDrawing(source);
    expect(changed).toContain('CALM_MS = 1e12;');
    expect(changed).toContain('STILL_FPS = 1e6;');
    // As vite serves it.
    expect(alwaysDrawing('export const CALM_MS = 1e4;\nexport const STILL_FPS = 30;')).toBe('export const CALM_MS = 1e12;\nexport const STILL_FPS = 1e6;');
    expect(alwaysDrawing('export const CALM_MS = 1e4;')).toBeNull();
  });

  it('compares repeat by repeat, and calls a difference clear only past the noise', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    // The machine slowed down half-way: the second build is dearer by 1 all the same.
    expect(against([10, 10, 30], [11, 11, 31])).toEqual({ by: 1, from: 1, to: 1 });
    const control = { by: 0.1, from: -0.3, to: 0.2 };
    expect(isClear({ by: 1, from: 0.4, to: 1.2 }, control)).toBe(true);
    expect(isClear({ by: -1, from: -1.2, to: -0.4 }, control)).toBe(true);
    // The repeats do not agree; they agree on less than the first build differs from itself.
    expect(isClear({ by: 1, from: -0.1, to: 1.2 }, control)).toBe(false);
    expect(isClear({ by: 0.25, from: 0.1, to: 0.7 }, control)).toBe(false);
  });

  it('reads a build with a pack of its own or the common one', () => {
    expect(readBuild('main=/a/b', '/pack')).toEqual({ label: 'main', root: resolve('/a/b'), pack: '/pack' });
    expect(readBuild('new=/a/b@/other', '/pack')).toEqual({ label: 'new', root: resolve('/a/b'), pack: '/other' });
    expect(readBuild('/a/b', '/pack')).toBeNull();
  });
});
