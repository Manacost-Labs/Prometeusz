import * as THREE from 'three';
import type { CnFrame } from '@hearthpulse/hpr';
import { blank } from '../snapshot.ts';
import type { Builder } from '../choreo.ts';
import type { Obj } from '../model.ts';
import { LAYER } from '../render/order.ts';

type SpellVisual = 'torch' | 'strike' | 'burn';
type Visual = SpellVisual | 'secret';

const SPELLS: ReadonlyMap<string, SpellVisual> = new Map([
  ['CATA_585', 'torch'],
  ['TIME_750', 'strike'],
  ['BT_753', 'burn'],
]);
const COLORS: Record<Visual, number> = { torch: 0xff761c, strike: 0xffe6a1, burn: 0xaaf446, secret: 0xbe95ff };
const PREFIX = 'cn:effect:';

function spellOf(frame: CnFrame): SpellVisual | undefined {
  return frame.kind === 'Play' && frame.actor?.type === 'SPELL' ? SPELLS.get(frame.actor.cardId) : undefined;
}

export function spellEffect(frame: CnFrame): Obj | null {
  const visual = spellOf(frame);
  if (!visual) return null;
  return { ...blank(PREFIX + visual, 'cnScreen', [0, 0, 0], 1), alpha: 0, look: visual };
}

export function animateSpellEffect(builder: Builder, frame: CnFrame, start: number): void {
  const visual = spellOf(frame);
  if (!visual) return;
  const key = PREFIX + visual;
  const effect = builder.after(key);
  if (!effect) return;
  const targetKey = visual === 'burn' && frame.by ? `cn:mana:${frame.by === 'L' ? 'O' : 'L'}`
    : frame.target ? `c${String(frame.target.id)}` : '';
  // Where the target stands at the impact: the row closes up only after it.
  const target = builder.before(targetKey) ?? builder.after(targetKey);
  // No target, or an older recording that does not name it (no `playDetails`): the middle of the board.
  const [x, y, z] = target ? [target.x, target.y, target.z] : [-7.76, 1.5, -4.7];
  const scale = target?.scale ?? 1;
  const end = start + 410;
  const position = { x: x + (visual === 'burn' && target ? 0.35 : 0), y: y + 0.72, z };

  for (const axis of ['x', 'y', 'z'] as const) {
    builder.add(key, axis, start, 0, effect[axis], position[axis], 'step', 'main');
    builder.add(key, axis, end, 0, position[axis], effect[axis], 'step', 'main');
  }
  builder.add(key, 'scale', start, 410, 0.48 * scale, 1.28 * scale, 'outQuad', 'main');
  builder.add(key, 'scale', end, 0, 1.28 * scale, effect.scale, 'step', 'main');
  builder.add(key, 'alpha', start, 55, 0, 0.96, 'linear', 'main');
  builder.add(key, 'alpha', start + 55, 355, 0.96, 0, 'outQuad', 'main');
}

export function effectVisual(o: Obj): SpellVisual | undefined {
  const visual = o.look;
  return o.key.startsWith(PREFIX) && (visual === 'torch' || visual === 'strike' || visual === 'burn') ? visual : undefined;
}

export const spellProbes = (): Obj[] => Array.from(SPELLS.values(), visual => ({
  ...blank(PREFIX + visual, 'cnScreen', [0, 0, 0], 1), look: visual,
}));

/** Original graphic accents drawn in the table plane, with no asset downloads. */
export class PlayEffect {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(visual: Visual) {
    this.material = new THREE.MeshBasicMaterial({
      color: COLORS[visual], transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
    });
    const root = this.group;
    root.rotation.x = -Math.PI / 2;
    if (visual === 'strike') {
      for (let i = 0; i < 3; i++) {
        const mesh = this.mesh(new THREE.CircleGeometry(1, 4));
        mesh.scale.set(1.02 - i * 0.24, 0.095, 1);
        const streak = new THREE.Group();
        streak.rotation.z = Math.PI / 3.8;
        streak.position.set(i * 0.26 - 0.23, -i * 0.08, 0);
        streak.add(mesh);
        root.add(streak);
      }
    } else {
      root.add(this.mesh(new THREE.RingGeometry(0.58, 0.64, 32)));
      const count = visual === 'secret' ? 6 : 8;
      const aspect = visual === 'burn' ? 1.9 : 1;
      root.scale.x = aspect;
      root.scale.y = visual === 'burn' ? 0.65 : 1;
      for (let i = 0; i < count; i++) {
        const theta = i / count * Math.PI * 2;
        const spark = this.mesh(new THREE.CircleGeometry(i % 2 === 0 ? 0.09 : 0.055, 4));
        spark.position.set(Math.cos(theta) * 0.85, Math.sin(theta) * 0.85, 0);
        spark.rotation.z = theta;
        spark.scale.x = visual === 'torch' ? 2 : 1;
        root.add(spark);
      }
    }
  }

  private mesh(geometry: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.material);
    this.geometries.push(geometry);
    mesh.renderOrder = LAYER.accents;
    return mesh;
  }

  set(alpha: number): void {
    this.group.visible = alpha > 0;
    this.material.opacity = alpha;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.material.dispose();
  }
}
