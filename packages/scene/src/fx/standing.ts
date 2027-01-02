// Particles that never stop: an effect that loops as long as something stands on the table (the fireflies over it, the
// motes round a hero or a minion with spell damage, the glow of an aura, the one round the next opponent's tile). Their emitters
// run one period over and over on the game's time (`living.ts`), so a moment of the game has the same particles whenever it is drawn, and none of its frames is asked for here.
import type { Obj, ObjKind, SceneState } from '../model.ts';
import { EffectInstance } from './instance.ts';
import type { EffectDef } from './def.ts';
import type { Playing } from './world.ts';

/** One period of the emitters, s: longer than any of their particles lives, long enough that nobody sees it come back. */
export const PERIOD = 30;

/** An effect that stands on the table from the start of step `from` to the start of step `to` (null: to the end). */
export interface Standing {
  readonly effect: string;
  readonly seed: number;
  /** The hero it stands on; null: the table, or the object `key`. */
  readonly hero: 'L' | 'O' | null;
  /** The object of the scene it stands on. */
  readonly key?: string;
  /** What that object is while it has the effect: a minion back in the hand has none. */
  readonly kind?: ObjKind;
  /** The size it is drawn at, for an object whose own moves (a minion as it lands); else the object's. */
  readonly scale?: number;
  /** From that object's place to the effect's. */
  readonly off?: readonly [number, number, number];
  /** The period of its emitters, s, for one that must be a whole number of their loops; else `PERIOD`. */
  readonly period?: number;
  readonly from: number;
  readonly to: number | null;
  /** How far into step `from` it comes and into step `to` it goes, ms; without it with their start. */
  readonly late?: (step: number) => number;
}

/** The moment of the game a frame shows. */
export interface TableMoment {
  readonly step: number;
  /** The game's time, s. */
  readonly time: number;
  /** When a step starts, ms. */
  start(step: number): number;
}

const AT_IT = [0, 0, 0] as const;

function heroOf(state: Pick<SceneState, 'objects'>, side: Standing['hero']): Obj | null {
  let hero: Obj | null = null;
  for (const key in state.objects) {
    const o = state.objects[key];
    if (o?.kind === 'hero' && o.side === side && o.alpha > 0.5) hero = o;
  }
  return hero;
}

interface Row { readonly s: Standing; readonly inst: EffectInstance; readonly at: [number, number, number] }

export class StandingFx {
  private readonly list: readonly Standing[];
  private readonly defs: ReadonlyMap<string, EffectDef>;
  private readonly rows = new Map<Standing, Row>();

  constructor(list: readonly Standing[], defs: ReadonlyMap<string, EffectDef>) {
    this.list = list.filter((s) => defs.has(s.effect));
    this.defs = defs;
  }

  get empty(): boolean {
    return this.list.length === 0;
  }

  /**
   * Writes the moment's rows into `out` from `n` on; how many there are then. `run`: the first step of the run played
   * right on to the moment, null for a still step (`Playback.fxClock`). An effect that has stopped lives out only in the run it stopped
   * in, as the steps' own effects do: the game's time stands with a still step, and its last particles would with it.
   */
  fill(out: Playing[], n: number, state: Pick<SceneState, 'objects'>, m: TableMoment, run: number | null): number {
    for (const s of this.list) {
      if (s.from > m.step) continue;
      // It stood before the game as well: at its start the table is no emptier than later.
      const from = s.from <= 0 ? -Infinity : (m.start(s.from) + (s.late?.(s.from) ?? 0)) / 1000;
      const to = s.to === null || s.to > m.step ? Infinity : (m.start(s.to) + (s.late?.(s.to) ?? 0)) / 1000;
      const period = s.period ?? PERIOD;
      if (m.time - to > period) continue;
      if (s.to !== null && m.time >= to && (run === null || s.to < run)) continue;
      const row = this.row(s, state);
      if (!row) continue;
      const into = ((m.time % period) + period) % period;
      // The period under way, then the ones before it whose last particles still live.
      for (let t = into; t <= row.inst.until; t += period) {
        const p = (out[n] ??= { inst: row.inst, t });
        p.inst = row.inst;
        p.t = t;
        p.from = from - m.time + t;
        p.to = to - m.time + t;
        n++;
      }
    }
    return n;
  }

  /** The effect where its hero or its object is; null while that is not on the table. */
  private row(s: Standing, state: Pick<SceneState, 'objects'>): Row | null {
    let r = this.rows.get(s);
    let x = 0, y = 0, z = 0, scale = 1;
    if (s.hero !== null || s.key !== undefined) {
      const on = s.key === undefined ? heroOf(state, s.hero) : state.objects[s.key];
      if (!on || on.alpha <= 0.5 || (s.kind !== undefined && on.kind !== s.kind)) return null;
      const [dx, dy, dz] = s.off ?? AT_IT;
      scale = s.scale ?? on.scale;
      x = on.x + dx * scale;
      y = on.y + on.lift + dy * scale;
      z = on.z + dz * scale;
    }
    if (!r) {
      const at: [number, number, number] = [x, y, z];
      const inst = new EffectInstance(this.defs.get(s.effect) as EffectDef, { seed: s.seed, place: { at, yaw: 0, scale }, stopAt: s.period ?? PERIOD });
      this.rows.set(s, (r = { s, inst, at }));
    }
    r.at[0] = x;
    r.at[1] = y;
    r.at[2] = z;
    return r;
  }
}
