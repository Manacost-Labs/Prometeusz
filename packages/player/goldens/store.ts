// The folder of the goldens (HP_GOLDENS_DIR): a picture a scene and goldens.json, which says what they were taken with.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What a picture depends on beside the code: pictures of two machines are not compared. */
export interface Machine {
  /** The GPU as WebGL names it. */
  renderer: string;
  browser: string;
  /** The build of the asset pack. */
  pack: string;
}

export interface Goldens extends Machine {
  /** The commit of the last `update`, `+` after it when the tree had changes. */
  commit: string;
  date: string;
  /** Scene name -> digest of its description and its replay. */
  scenes: Record<string, string>;
}

const INDEX = 'goldens.json';

export function readGoldens(dir: string): Goldens | null {
  let text: string;
  try {
    text = readFileSync(join(dir, INDEX), 'utf8');
  } catch {
    return null;
  }
  return JSON.parse(text) as Goldens;
}

export const readGolden = (dir: string, scene: string): Buffer => readFileSync(join(dir, `${scene}.png`));

/** Puts the new pictures in place, the index last; pictures of scenes that are no more go away. */
export function writeGoldens(dir: string, goldens: Goldens, pictures: ReadonlyMap<string, Buffer>): void {
  mkdirSync(dir, { recursive: true });
  const put = (name: string, body: Buffer | string): void => {
    writeFileSync(join(dir, `${name}.tmp`), body);
    renameSync(join(dir, `${name}.tmp`), join(dir, name));
  };
  for (const [scene, png] of pictures) put(`${scene}.png`, png);
  put(INDEX, `${JSON.stringify(goldens, null, 2)}\n`);
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.png') && !(file.slice(0, -4) in goldens.scenes)) rmSync(join(dir, file));
  }
}

const NAMES: Record<keyof Machine, string> = { renderer: 'рендерер', browser: 'браузер', pack: 'пакет графики' };

/** Why pictures of `now` cannot be compared with the goldens; empty when they can. */
export function mismatch(goldens: Machine, now: Machine): string[] {
  return (Object.keys(NAMES) as (keyof Machine)[])
    .filter(key => goldens[key] !== now[key])
    .map(key => `${NAMES[key]}: эталон «${goldens[key]}», сейчас «${now[key]}»`);
}
