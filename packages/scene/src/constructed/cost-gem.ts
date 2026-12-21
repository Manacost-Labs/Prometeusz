// The mana gem of a card whose cost has changed: where a render prints it (every kind and finish of a card has its own
// frame), and the client's gem laid over it with the live cost, in the hand and in the full-card preview.
import * as THREE from 'three';
import { CARD_W, Num, partMeshes, type ActorContext, type RenderGem } from '../render/actors.ts';
import type { Part, Template } from '../render/kit.ts';
import type { ActorFx, SceneMaterial } from '../render/materials.ts';
import type { TONES } from '../render/numbers.ts';

/** A mana gem's mesh by its part's path: `ManaGem` of a hero power, a hand card, a crystal. */
export const isManaGem = (path: string): boolean => path.endsWith('/Gem_Mana');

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

/**
 * The gem seen from above as a picture: the texture of its material and the outline of its mesh there (uv, v up), for
 * the preview, which draws on a flat canvas. The mesh maps the texture straight down.
 */
export function gemPicture(part: Part): { url: string; outline: [number, number][] } | null {
  const url = part.mats[0]?.tex._MainTex?.url;
  const uv = part.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!url || !uv) return null;
  const points: [number, number][] = [];
  for (let i = 0; i < uv.count; i++) points.push([uv.getX(i), uv.getY(i)]);
  return { url, outline: hull(points) };
}

/** The convex hull, anticlockwise (Andrew's monotone chain). */
function hull(points: [number, number][]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]): [number, number][] => {
    const out: [number, number][] = [];
    for (const p of list) {
      for (;;) {
        const a = out.at(-2), b = out.at(-1);
        if (!a || !b || (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** How high the gem stands over the card (actor units); its number lies above it. */
const TALL = 0.06;

/** The client's mana gem with the live cost over a hand card's render. */
export class CostGem {
  readonly group = new THREE.Group();
  private readonly mats: SceneMaterial[] = [];
  private readonly fx: ActorFx;
  private readonly mesh: THREE.Object3D;
  private readonly num: Num;
  /** Holds the number, whose unit is a digit's height. */
  private readonly digits = new THREE.Group();
  /** From the mesh to a gem 1 wide, its middle at the origin. */
  private readonly unit: THREE.Matrix4;

  constructor(part: Part, ctx: ActorContext, fx: ActorFx) {
    this.fx = fx;
    this.mesh = partMeshes([part], ctx, fx, this.mats, [])[0] as THREE.Object3D;
    this.mesh.renderOrder = 3_600_001;
    part.geometry.computeBoundingBox();
    const box = part.geometry.boundingBox ?? new THREE.Box3();
    const size = box.getSize(new THREE.Vector3());
    const mid = box.getCenter(new THREE.Vector3());
    this.unit = new THREE.Matrix4().makeScale(1 / size.x, size.y > 0 ? TALL / size.y : 1, 1 / size.x)
      .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z));
    // A digit of the atlas is 51 px high on a line of `lineHeight`.
    this.num = new Num(ctx.digits, fx.fade, ctx.digits.font.lineHeight / 51, new THREE.Matrix4().makeTranslation(0, 0.1, 0), { fit: 0.96 / DIGIT });
    this.num.mesh.renderOrder = 3_600_002;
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
    // Fades with its card, as the actor's own opaque materials do.
    for (const m of this.mats) if (m.userData.family === 'opaque') m.transparent = this.fx.fade.value < 0.999;
    this.num.set(String(cost), tone, true);
    this.digits.scale.set(at.digit * k, 1, at.digit * k);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.mats) m.dispose();
    this.num.dispose();
  }
}
