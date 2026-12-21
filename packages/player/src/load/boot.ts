import { DownloadMeter } from '../shell/meter.ts';
import { readAppQuery } from '../app-query.ts';
import { supportsWebGL2 } from '../scene/index.ts';
import { loadPack } from './pack.ts';
import { loadReplay } from './source.ts';

// The two dependent requests for the build and manifest overlap the player download.
// The start screen and unsupported devices still make no pack requests.
export const meter = new DownloadMeter();
const read = meter.wrap((url, init) => fetch(url, init));
const query = readAppQuery(location.href);
let tasks = query.source && supportsWebGL2(document) ? {
  pack: loadPack(query.assetsBase, read),
  replay: loadReplay(query.source, read),
} : undefined;

/** Never reuse the first response for a retry, a language switch or a dropped file. */
export function takeInitialLoads(): typeof tasks {
  const first = tasks;
  tasks = undefined;
  return first;
}
