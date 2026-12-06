import { project, type Vec3 } from './layout.ts';
import type { Obj, ObjKind } from './model.ts';

// Which card is under a point of the frame: for the player's full-card preview (design.md §П5, contract «Сцена»
// `cardAt`). Each object's outline is its footprint on the table (world units at scale 1, measured on the client's
// meshes in R3D: minion 1.505 x 1.99, hero 1.38 x 1.51, Bob 1.58 x 1.8) projected by the game camera.

const FOOTPRINT: Readonly<Record<ObjKind, readonly [number, number]>> = {
  minion: [1.5, 2.0],
  spell: [2.0, 3.03],
  hero: [1.38, 1.51],
  bob: [1.58, 1.8],
  heroPower: [1.2, 1.2],
  button: [1.0, 1.3],
  hand: [2.0, 3.03],
  choice: [2.0, 3.03],
  trinket: [0.95, 0.95],
  leader: [0.95, 0.95],
};

/** The outline of an object in a `width` x `height` frame: left, top, right, bottom (px). */
export function outline(o: Obj, width: number, height: number): [number, number, number, number] {
  const [w, h] = FOOTPRINT[o.kind];
  const s = o.scale * (1 + 0.14 * o.pop);
  const y = o.y + o.lift;
  const corners: Vec3[] = [
    [o.x - (w * s) / 2, y, o.z - (h * s) / 2], [o.x + (w * s) / 2, y, o.z - (h * s) / 2],
    [o.x - (w * s) / 2, y, o.z + (h * s) / 2], [o.x + (w * s) / 2, y, o.z + (h * s) / 2],
  ];
  const px = corners.map((c) => project(c, width, height));
  const xs = px.map((p) => p[0]);
  const ys = px.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The visible object under (x, y) of a `width` x `height` frame, the one nearest the camera first; null for none. */
export function objectAt(objects: Iterable<Obj>, x: number, y: number, width: number, height: number): Obj | null {
  let best: Obj | null = null;
  for (const o of objects) {
    if (o.alpha < 0.5 || !o.cardId) continue;
    const [l, t, r, b] = outline(o, width, height);
    if (x < l || x > r || y < t || y > b) continue;
    if (!best || o.y + o.lift > best.y + best.lift) best = o;
  }
  return best;
}
