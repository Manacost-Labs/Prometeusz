// Our gold coins (`Resource_Coin`), one per gold of the turn: bright or spent, and the client's clips between the two.
import * as THREE from 'three';
import { COINS } from '../layout.ts';
import type { ActorContext } from './actors.ts';
import { actorFx, makeMaterial, type SceneMaterial } from './materials.ts';
import { changesOf, type Moment } from './moment.ts';

/**
 * The coin rack (`MyManaRack`: 4.71 wide from x -5.05) holds ten coins from the bone `ManaCrystalMgr` (1330-1630 px);
 * with 16/19 the recording shows them all bright.
 */
const MAX_COINS = 10;
/** The light of a coin the code sets: a bright coin, and a spent one as a share of it (recording: 0.44). */
const COIN_BRIGHT = 1;
const COIN_SPENT = 0.44;
/** `ManaGemUsed` and `ManaGem_Restore`: a coin goes dull, and bright again, evenly over 0.5 s (their `_Fade` 1 <-> 0.463). */
export const COIN_FADE_MS = 500;

type Key<T> = readonly [t: number, v: T];
/** `ManaGemBirth` (1.983 s) of a turn's new coin: its renderer off for the first second, then it drops into the rack. */
export const COIN_BIRTH = {
  shown: 1016.667, end: 1550,
  position: [
    [1016.667, [-0.296815, 1.127985, 0.322403]], [1133.333, [-0.240522, 1.132641, 0.255874]], [1233.333, [-0.009115, 0.154259, 0.048578]],
    [1350, [0.037954, 0.206999, -0.055567]], [1450, [-0.007248, 0.079071, -0.00062]],
  ] as readonly Key<readonly [number, number, number]>[],
  rotation: [
    [1016.667, [-0.381799, 0, 0, 0.924245]], [1150, [-0.43024, -0.00055, -0.001155, 0.902713]], [1233.333, [-0.256117, 0, 0, 0.966646]],
    [1283.333, [-0.035785, 0.006029, 0.06167, 0.997437]], [1333.333, [0.177221, -0.018441, 0.121774, 0.976434]],
    [1383.333, [0.169118, -0.03668, 0.096997, 0.980125]], [1416.666, [0.064372, -0.050527, 0.036278, 0.995985]],
    [1450, [-0.013267, -0.062455, -0.012553, 0.997881]], [1533.333, [-0.005046, -0.011852, -0.003774, 0.99991]], [1550, [0, 0, 0, 1]],
  ] as readonly Key<readonly [number, number, number, number]>[],
} as const;

/** The keys around `t` and how far between them it is. */
function between<T>(keys: readonly Key<T>[], t: number): [T, T, number] {
  const next = keys.findIndex(([at]) => at > t);
  if (next === 0) return [(keys[0] as Key<T>)[1], (keys[0] as Key<T>)[1], 0];
  const b = keys[next];
  const a = keys[next < 0 ? keys.length - 1 : next - 1] as Key<T>;
  return b ? [a[1], b[1], (t - a[0]) / (b[0] - a[0])] : [a[1], a[1], 0];
}

/**
 * The brightness of each coin of the row: one per gold of the turn, ten at most (the rack), the first `gold` bright
 * and the rest spent (recording: a spent coin is 0.44 of a bright one).
 */
export function coinLevels(gold: number, max: number): number[] {
  const n = Math.min(Math.max(max, 0), MAX_COINS);
  return Array.from({ length: n }, (_, i) => (i < gold ? COIN_BRIGHT : COIN_BRIGHT * COIN_SPENT));
}

export interface CoinLook {
  level: number;
  /** ms into its birth; null for a coin that lies in the rack. */
  born: number | null;
}

/** The row at a moment: a coin the gold has just reached or left is on its way between the two levels. */
export function coinsAt(gold: number, max: number, moment: Pick<Moment, 'clock' | 'steps'> | null): CoinLook[] {
  const spent = changesOf<number>(moment, 'gold', COIN_FADE_MS);
  const grown = changesOf<number>(moment, 'maxGold', COIN_BIRTH.end);
  return coinLevels(gold, max).map((level, i) => {
    const birth = grown.find((c) => i >= c.from && i < c.to);
    if (birth) return { level, born: birth.since };
    const turned = spent.find((c) => i < c.from !== i < c.to);
    const was = level === COIN_BRIGHT ? COIN_BRIGHT * COIN_SPENT : COIN_BRIGHT;
    return { level: turned ? was + (level - was) * (turned.since / COIN_FADE_MS) : level, born: null };
  });
}

export class CoinRow {
  readonly group = new THREE.Group();
  private readonly mats: SceneMaterial[][] = [];
  private readonly ctx: ActorContext;
  /** The gold and max gold last drawn, and whether they were still changing. */
  private shown = NaN;
  private moving = false;

  constructor(ctx: ActorContext) {
    this.ctx = ctx;
  }

  /** Coin `i` of the row, made when first needed. */
  private coin(i: number): SceneMaterial[] | null {
    const t = this.ctx.kit.templates.coin;
    if (!t) return null;
    while (this.mats.length <= i) {
      const mats: SceneMaterial[] = [];
      const g = new THREE.Group();
      g.position.set(COINS.first[0] + this.mats.length * COINS.step, COINS.first[1], COINS.first[2]);
      g.scale.setScalar(COINS.scale);
      const gem = new THREE.Group();
      g.add(gem);
      for (const p of t.parts) {
        const ms = p.mats.map((def) => {
          const m = makeMaterial(def, this.ctx.tex, actorFx());
          mats.push(m);
          return m;
        });
        const mesh = new THREE.Mesh(p.geometry, ms.length === 1 ? ms[0] : ms);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(p.matrix);
        mesh.renderOrder = (ms[0]?.userData.queue ?? 2000) * 1000 + p.order;
        gem.add(mesh);
      }
      this.group.add(g);
      this.mats.push(mats);
    }
    return this.mats[i] ?? null;
  }

  draw(gold: number, max: number, moment: Moment | null): void {
    const key = gold * 1000 + max * 10_000_000;
    const moving = changesOf(moment, 'gold', COIN_FADE_MS).length > 0 || changesOf(moment, 'maxGold', COIN_BIRTH.end).length > 0;
    if (key === this.shown && !moving && !this.moving) return;
    this.shown = key;
    this.moving = moving;
    const looks = coinsAt(gold, max, moment);
    for (const [i, { level: k, born }] of looks.entries()) {
      const mats = this.coin(i);
      if (!mats) return;
      for (const m of mats) {
        // `_Fade`; a pack without the formula: `_tint`, which its program multiplies the whole by.
        ((m.uniforms.fade ?? m.uniforms.tintFx)?.value as THREE.Vector4 | undefined)?.set(k, k, k, 1);
        // The coin's cyan `_Color` is the code's to set: the recording's coins are gold (207, 141, 53).
        (m.uniforms.tint?.value as THREE.Vector4 | undefined)?.set(1, 1, 1, 1);
      }
      const gem = (this.group.children[i] as THREE.Object3D).children[0] as THREE.Object3D;
      gem.visible = born === null || born >= COIN_BIRTH.shown;
      if (born === null || born >= COIN_BIRTH.end) {
        gem.position.set(0, 0, 0);
        gem.quaternion.identity();
      } else {
        const [p, p2, pk] = between(COIN_BIRTH.position, born);
        gem.position.fromArray(p).lerp(to.fromArray(p2), pk);
        const [r, r2, rk] = between(COIN_BIRTH.rotation, born);
        gem.quaternion.fromArray(r).slerp(turned.fromArray(r2), rk);
      }
    }
    this.group.children.forEach((c, i) => { c.visible = i < looks.length; });
  }
}
const to = new THREE.Vector3();
const turned = new THREE.Quaternion();
