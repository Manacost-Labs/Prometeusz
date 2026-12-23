// The mana gem of a card whose cost has changed: where a render prints it (every kind and finish of a card has its own
// frame), and the client's gem laid over it with the live cost, in the hand and in the full-card preview.
import * as THREE from 'three';
import { CARD_W, Num, partMeshes, type ActorContext, type RenderGem } from '../render/actors.ts';
import type { Part, Template } from '../render/kit.ts';
import { actorFx, seeThrough, type ActorFx, type SceneMaterial } from '../render/materials.ts';
import { LAYER } from '../render/order.ts';
import { numLook } from '../render/num-look.ts';
import type { TONES } from '../render/numbers.ts';
import type { SceneView } from '../render/view.ts';
import type { CardCost } from '../hit.ts';
import type { Obj, Tone } from '../model.ts';
import { readLook, type CardLook } from './standard.ts';

/** A mana gem's mesh by its part's path: `ManaGem` of a hero power, a hand card, a crystal. */
export const isManaGem = (path: string): boolean => path.endsWith('/Gem_Mana');

/** The colour of a hand card's cost: green below the card's own cost, red above (the client's). */
export function costTone(look: CardLook): Tone {
  if (look.baseCost === null || look.cost === look.baseCost) return 'plain';
  return look.cost < look.baseCost ? 'buffed' : 'damaged';
}

/** The live cost the preview lays over a hand card's render; undefined for a card back and a cost as printed. */
export function handCost(o: Pick<Obj, 'kind' | 'cardId' | 'look' | 'premium'>): CardCost | undefined {
  if (o.kind !== 'hand' || o.cardId === '') return undefined;
  const look = readLook(o.look);
  const tone = costTone(look);
  return tone === 'plain' ? undefined : { value: look.cost, tone, type: look.type, premium: o.premium };
}

/** What tells one frame of a render from another besides its height: the card's type and PREMIUM. */
export interface CostFrame { type?: string; premium?: number }

const [ANY, GOLDEN, DIAMOND, SIGNATURE] = [-1, 1, 2, 3];
/**
 * The printed gem of the renders 512 px wide: the picture's height, the card's type ('' any), its finish, the gem's
 * centre and width. Measured on two renders or more of each frame (22.12.2026); 707 is the CDN's (404 x 558).
 */
const FRAMES: readonly (readonly [h: number, type: string, premium: number, x: number, y: number, w: number])[] = [
  [776, 'MINION', ANY, 88, 176, 106], [776, 'HERO', ANY, 88, 176, 106], [776, 'SPELL', ANY, 91, 175, 106],
  [776, 'WEAPON', ANY, 90, 175, 106], [776, 'LOCATION', ANY, 88, 181, 106], [707, '', ANY, 81, 108, 106],
  [725, 'MINION', GOLDEN, 79, 102, 118], [715, 'MINION', GOLDEN, 73, 134, 108], [703, 'MINION', GOLDEN, 74, 133, 108],
  [682, 'SPELL', GOLDEN, 68, 69, 117], [653, 'SPELL', GOLDEN, 64, 70, 112], [754, 'HERO', GOLDEN, 69, 127, 118],
  [701, 'WEAPON', GOLDEN, 69, 71, 119], [676, 'WEAPON', GOLDEN, 86, 68, 116], [734, 'WEAPON', GOLDEN, 69, 103, 119],
  [686, 'LOCATION', GOLDEN, 83, 125, 107], [702, 'LOCATION', GOLDEN, 83, 141, 106],
  [769, 'MINION', DIAMOND, 67, 151, 115],
  [710, 'MINION', SIGNATURE, 78, 89, 109], [716, 'MINION', SIGNATURE, 80, 89, 109], [767, 'SPELL', SIGNATURE, 69, 100, 118],
  [756, 'HERO', SIGNATURE, 68, 97, 117], [720, 'WEAPON', SIGNATURE, 73, 88, 113],
  [717, 'LOCATION', SIGNATURE, 66, 78, 115], [729, 'LOCATION', SIGNATURE, 67, 90, 115], [732, 'LOCATION', SIGNATURE, 66, 93, 115],
];

/** The gem covers the printed one with this much to spare. */
const COVER = 1.09;
/** Height of the client's `ManaGem` to its width, seen from above. */
const GEM_RATIO = 0.372 / 0.362;
/** A printed cost's digit to its gem's width. */
const DIGIT = 0.68;

/**
 * The gem to lay over the printed one, in px of the render at 512 wide, with its digit's height and the widest its
 * number may be: by the picture's height (a decoder may round it), then by the card's type and finish.
 */
export function costGem(width: number, height: number, card: CostFrame = {}): RenderGem & { digit: number; fit: number } {
  const h = width && height ? (512 * height) / width : 776;
  let best = FRAMES[0] as (typeof FRAMES)[number];
  let least = Infinity;
  for (const f of FRAMES) {
    const off = Math.max(0, Math.abs(h - f[0]) - 1.5) * 10
      + (f[1] === '' || f[1] === card.type ? 0 : 2) + (f[2] === ANY || f[2] === (card.premium ?? 0) ? 0 : 1);
    if (off < least) [best, least] = [f, off];
  }
  const [, , , x, y, w] = best;
  return { x, y, w: w * COVER, h: w * COVER * GEM_RATIO, nx: x, ny: y, digit: w * DIGIT, fit: w * 0.96 };
}

/** The client's gem in the template of a hand card; undefined in a pack without it. */
export const gemOf = (t: Template | undefined): Part | undefined => t?.parts.find((p) => isManaGem(p.name));

/** How high the gem stands over the card (actor units); its number lies above it. */
const TALL = 0.06;

/** From the gem's mesh to a gem 1 wide lying at the origin, its middle there. */
export function unitGem(part: Part): THREE.Matrix4 {
  part.geometry.computeBoundingBox();
  const box = part.geometry.boundingBox ?? new THREE.Box3();
  const size = box.getSize(new THREE.Vector3());
  const mid = box.getCenter(new THREE.Vector3());
  return new THREE.Matrix4().makeScale(1 / size.x, size.y > 0 ? TALL / size.y : 1, 1 / size.x)
    .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z));
}

/** Pixels of the gem's picture for the preview: over a preview 300 px wide on a screen of 2 px a point. */
const PICTURE = { w: 144, h: Math.round(144 * GEM_RATIO) } as const;

/**
 * The gem seen from above as a picture of its own, for the preview, which draws on a flat canvas: the same mesh and
 * material as in the hand. (The texture alone will not do: its alpha is the mask of the light running over the gem.)
 * Null while its textures load.
 */
export function gemPicture(part: Part, ctx: ActorContext, pixels: SceneView['pixels']): HTMLCanvasElement | null {
  const refs = part.mats.flatMap((m) => Object.values(m.tex));
  if (refs.some((ref) => ref && !ctx.tex(ref).image)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE.w;
  canvas.height = PICTURE.h;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const { w, h } = PICTURE;
  const mats: SceneMaterial[] = [];
  const mesh = partMeshes([part], ctx, actorFx(), mats, [])[0] as THREE.Object3D;
  mesh.matrix.copy(unitGem(part));
  // Unity's z turned, as the root of the table's scene.
  const root = new THREE.Group();
  root.scale.set(1, 1, -1);
  root.add(mesh);
  const scene = new THREE.Scene();
  scene.add(root);
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, GEM_RATIO / 2, -GEM_RATIO / 2, 0.1, 10);
  camera.position.set(0, 5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const px = pixels(scene, camera, w, h);
  for (const m of mats) m.dispose();
  g.putImageData(upright(px, g.createImageData(w, h)), 0, 0);
  return canvas;
}

/** GPU rows (bottom up, colours mixed with the clear's black at a smoothed edge) as an image's. */
export function upright<T extends { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }>(px: Uint8Array, out: T): T {
  const row = out.width * 4;
  for (let i = 0; i < px.length; i += 4) {
    const to = (out.height - 1 - Math.floor(i / row)) * row + (i % row);
    const a = px[i + 3] ?? 0;
    for (let c = 0; c < 3; c++) out.data[to + c] = a > 0 ? ((px[i + c] ?? 0) * 255) / a : 0;
    out.data[to + 3] = a;
  }
  return out;
}

/** The client's mana gem with the live cost over a hand card's render. */
export class CostGem {
  readonly group = new THREE.Group();
  private readonly mats: SceneMaterial[] = [];
  private readonly mesh: THREE.Object3D;
  private readonly num: Num;
  /** Holds the number, whose unit is a digit's height. */
  private readonly digits = new THREE.Group();
  private readonly unit: THREE.Matrix4;

  constructor(part: Part, ctx: ActorContext, fx: ActorFx) {
    this.mesh = partMeshes([part], ctx, fx, this.mats, [])[0] as THREE.Object3D;
    // With the flat cards, after the hand's glows: in the opaque pass a neighbour's glow would add over it.
    for (const m of this.mats) if (!m.transparent) seeThrough(m, true);
    this.mesh.renderOrder = LAYER.handGem;
    this.unit = unitGem(part);
    // A digit of the atlas is 51 px high on a line of `lineHeight`.
    this.num = new Num(ctx.digits, fx.fade, ctx.digits.font.lineHeight / 51, new THREE.Matrix4().makeTranslation(0, TALL, 0), 
      { fit: 0.96 / DIGIT, look: numLook(ctx.kit.section, 'std.hand.minion', '/CostUberText') });
    this.num.mesh.renderOrder = LAYER.handNumber;
    this.digits.add(this.num.mesh);
    this.group.add(this.mesh, this.digits);
  }

  /** Over the gem a render of `size` prints for `card`. */
  set(cost: number, tone: (typeof TONES)[keyof typeof TONES], size: { width: number; height: number } | undefined, card: CostFrame): void {
    const at = costGem(size?.width ?? 0, size?.height ?? 0, card);
    const k = CARD_W / 512;
    const h = size?.width && size.height ? (512 * size.height) / size.width : 776;
    this.group.position.set((at.x - 256) * k, 0.03, (h / 2 - at.y) * k);
    this.mesh.matrix.makeScale(at.w * k, 1, at.w * k).multiply(this.unit);
    this.mesh.matrixWorldNeedsUpdate = true;
    this.num.set(String(cost), tone, true);
    this.digits.scale.set(at.digit * k, 1, at.digit * k);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.mats) m.dispose();
    this.num.dispose();
  }
}
