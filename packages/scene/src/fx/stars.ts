// The stars of the end-of-round effect (`Bacon_EndRound_BuffHeroAttack_Impact_Variable`): mesh renderers of the
// prefab (`StarsRoot/Missile_Root/Star0K/mesh_Star0K`, the quad `WeldSparkQuad` with `FX_Star_TransAdd`), not particle
// systems. Each becomes one particle of a system of its own, so it rides the star's path (`starMotion`) and is drawn
// with the particles: a flat star, grown in by its clip, gone when it reaches the hero (the run's `move` ends).
import type { EffectData, MaterialData, OpData, Pose, SystemData } from './types.ts';

/** A pool material as the scene section has it (the fields the stars read). */
export interface PoolMaterial {
  readonly id: string;
  readonly shader: string;
  readonly tex: Readonly<Record<string, { readonly tex: string } | undefined>>;
  readonly floats: Readonly<Record<string, number>>;
  readonly colors: Readonly<Record<string, readonly number[]>>;
}

interface NodeData { readonly path: string; readonly mesh: string; readonly mats: readonly string[] }

/** `WeldSparkQuad` is 0.137 wide; the node's scale makes it 7.6 times that (scale 30 x 0.2 x 1.2-1.3). */
const STAR_SIZE = 1.04;
/** Clips `Bacon_BuffHeroAttack_Star0N`: a star grows to 1.2 in 0.37 s and settles at 1 by 0.5 s. */
const GROW: readonly (readonly [number, number])[] = [[0, 0], [0.367, 1.2], [0.5, 1]];
/** A star lives at most this long in its system (it is hidden when it reaches the hero). */
const LIFE = 3;

const C = (s: number): { m: number; s: number; n: number } => ({ m: 0, s, n: s });

function starSystem(path: string, xf: Pose, mat: number): SystemData {
  const keys = GROW.map(([t, v]) => [t / LIFE, v, 0, 0]);
  return {
    path, xf, space: 0, scaling: 1, seed: 1, playAt: null, stopAt: null, hideAt: null, end: LIFE,
    main: {
      duration: LIFE, loop: false, simSpeed: 1, delay: C(0), lifetime: C(LIFE), speed: C(0), size: [C(STAR_SIZE), C(1), C(1)],
      size3: false, rot: [C(0), C(0), C(0)], rot3: false, flip: 0, color: { m: 0, a: [1, 1, 1, 1], b: [1, 1, 1, 1] },
      gravity: C(0), max: 1,
    },
    emission: { rate: C(0), bursts: [{ t: 0, count: C(1), cycles: 1, interval: 0.01, p: 1 }] },
    shape: null,
    sizeol: { x: { m: 1, s: 1, n: 1, c: keys }, sep: false },
    render: { mode: 2, mat, visible: true, lengthScale: 1, velocityScale: 0, fudge: 0, order: 1, align: 0, minSize: 0, maxSize: 2 },
  };
}

/** The star material: its additive glow over the star's shape, coloured by `_AddColor` x `_AdditiveIntensity`. */
function starMaterial(m: PoolMaterial | undefined): MaterialData | null {
  const tex = m?.tex._MainTex?.tex ?? m?.tex._AddTex?.tex;
  if (!m || !tex) return null;
  const c = m.colors._AddColor ?? [1, 0.9, 0.43, 1];
  return {
    id: m.id, name: 'FX_Star_TransAdd', shader: m.shader, tint: [c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, 1], mul: (m.floats._AdditiveIntensity ?? 0.7) * 2,
    tex, texST: [1, 1, 0, 0], src: 'SrcAlpha', dst: 'One', zWrite: false, zTest: 4, vertexColor: true,
  };
}

/** When star K of a run plays and hides: from the start until its `move` to the hero ends; null when it is not in the run. */
function starTiming(k: string, ops: readonly OpData[]): { playAt: number | null; hideAt: number | null; end: number | null } {
  const move = ops.find((o) => o.op === 'move' && (o.node ?? '').endsWith(`mesh_Star0${k}`));
  const gone = move ? move.t + (move.time ?? 0.4) : null;
  return { playAt: move ? 0 : null, hideAt: gone, end: gone };
}

/** The effect with a system for each star node (and its material), timed in every run. Other effects unchanged. */
export function withStars(e: EffectData & { nodes?: readonly NodeData[] | null }, materials: ReadonlyMap<string, PoolMaterial>): EffectData {
  const nodes = (e.nodes ?? []).filter((n) => /\/mesh_Star0\d$/.test(n.path));
  const first = nodes[0];
  const mat = starMaterial(first ? materials.get(first.mats[0] ?? '') : undefined);
  if (!first || !mat) return e;
  const matIndex = e.materials.length;
  const stars = nodes.map((n) => {
    // The trail motes under the star stand at its node: the star takes their pose.
    const motes = e.systems.find((s) => s.path.startsWith(`${n.path}/`));
    return { node: n, k: /Star0(\d)$/.exec(n.path)?.[1] ?? '', xf: { p: motes?.xf.p ?? [0, 0.25, 0], q: [0, 0, 0, 1], s: [1, 1, 1] } };
  });
  const systems = [...e.systems, ...stars.map((s) => ({ ...starSystem(`${s.node.path}/star`, s.xf, matIndex), ...starTiming(s.k, e.ops ?? []) }))];
  const variants = Object.fromEntries(Object.entries(e.variants ?? {}).map(([name, v]) => [name, {
    ...v, systems: [...v.systems, ...stars.map((s) => starTiming(s.k, v.ops ?? []))],
  }]));
  return { ...e, systems, materials: [...e.materials, mat], variants };
}
