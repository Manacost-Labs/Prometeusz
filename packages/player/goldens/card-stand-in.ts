// Pictures in place of the Manacost API's card renders, of the sizes they really have. The renders themselves cannot be
// in the repository, and a run must not depend on a site. Without `cardPictures` a scene draws from the pack alone.
import { encodePng } from './png.ts';

interface Shape { height: number; box: readonly [left: number, top: number, right: number, bottom: number] }

const WIDTH = 512;
/** A Constructed render; Battlegrounds ones have another height each: a minion, a golden minion, a spell (measured 2026-12-22). */
const CONSTRUCTED: Shape = { height: 776, box: [27, 110, 469, 727] };
const MINION: Shape = { height: 705, box: [11, 10, 502, 695] };
const GOLDEN: Shape = { height: 725, box: [9, 9, 502, 715] };
const SPELL: Shape = { height: 675, box: [47, 17, 502, 665] };
const SPELLS = new Set(['BG28_810', 'BG28_897', 'BG33_101']);

const made = new Map<string, Buffer>();

/** A flat card with a clear margin, its colour by the card's id: a card in another's place shows. */
export function cardStandIn(url: string): Buffer {
  const [, id = '', kind = ''] = /renders\/([^/]+)\/([a-z]+)/.exec(url) ?? [];
  const key = `${id}/${kind}`;
  const known = made.get(key);
  if (known) return known;
  const { height, box: [left, top, right, bottom] } = !/^(BG|TB_)/.test(id) ? CONSTRUCTED : SPELLS.has(id) ? SPELL : kind === 'golden' ? GOLDEN : MINION;
  let hash = 7;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const colour = [60 + hash % 120, 60 + (hash >>> 8) % 120, 60 + (hash >>> 16) % 120, 255];
  const data = new Uint8Array(WIDTH * height * 4);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const edge = Math.min(x - left, right - x, y - top, bottom - y) < 14;
      data.set(edge ? [230, 225, 210, 255] : colour, (y * WIDTH + x) * 4);
    }
  }
  const png = encodePng({ width: WIDTH, height, data });
  made.set(key, png);
  return png;
}
