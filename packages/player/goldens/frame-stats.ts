// The parts of the frame cost (frame-cost.ts) that need neither the pack nor the browser.
import { isAbsolute, resolve } from 'node:path';

/** One side of the comparison: a checkout with its `node_modules`, and the pack it is drawn with. */
export interface Build { label: string; root: string; pack: string | undefined }

/** `label=checkout` or `label=checkout@pack`; without a pack of its own it takes HP_ASSETS_DIR. */
export function readBuild(text: string, pack: string | undefined): Build | null {
  const [, label, root, own] = /^([^=@]+)=([^@]+)(?:@(.+))?$/.exec(text) ?? [];
  if (!label || !root) return null;
  const given = own ?? pack;
  return { label, root: resolve(root), pack: given === undefined || isAbsolute(given) ? given : resolve(given) };
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[half] ?? NaN : ((sorted[half - 1] ?? NaN) + (sorted[half] ?? NaN)) / 2;
}

export interface Difference { by: number; from: number; to: number }

/** A build against the first one, repeat by repeat: the median of the differences, the smallest and the largest. */
export function against(first: readonly number[], other: readonly number[]): Difference {
  const by = other.map((v, i) => v - (first[i] ?? NaN));
  return { by: median(by), from: Math.min(...by), to: Math.max(...by) };
}

/** Every repeat has the same sign, and it is more than the first build ever differed from itself. */
export const isClear = ({ by, from, to }: Difference, control: Difference): boolean =>
  (from > 0 || to < 0) && Math.abs(by) > Math.max(Math.abs(control.from), Math.abs(control.to));

/**
 * `packages/scene/src/pacer.ts` as the page gets it, with a table at rest that draws every frame. By itself it draws 30 a
 * second and stops after 10 s: a run that times each frame then times the empty ones as well. null: the file has changed.
 */
export function alwaysDrawing(source: string): string | null {
  let found = 0;
  const set = (name: string, value: string): void => {
    source = source.replace(new RegExp(`\\b${name} = [\\d_.e]+`), () => {
      found++;
      return `${name} = ${value}`;
    });
  };
  set('CALM_MS', '1e12');
  set('STILL_FPS', '1e6');
  return found === 2 ? source : null;
}
