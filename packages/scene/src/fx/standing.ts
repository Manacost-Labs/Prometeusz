// Particles that never stop: an effect that loops as long as something stands on the table (the fireflies over it, the
// motes round a hero with spell damage). Their emitters run one period over and over on the game's time (`living.ts`),
// so a moment of the game has the same particles whenever it is drawn, and none of its frames is asked for here.
import type { SceneState } from '../model.ts';
import { EffectInstance } from './instance.ts';
import type { EffectDef } from './def.ts';
import type { Playing } from './world.ts';

/** One period of the emitters, s: longer than any of their particles lives, long enough that nobody sees it come back. */
export const PERIOD = 30;

/** An effect that stands on the table from the start of step `from` to the start of step `to` (null: to the end). */
export interface Standing {
  readonly effect: string;
  readonly seed: number;
  /** The hero it stands on; null: the table. */
  readonly hero: 'L' | 'O' | null;
  readonly from: number;
  readonly to: number | null;
}

/** The moment of the game a frame shows. */
export interface TableMoment {
  readonly step: number;
  /** The game's time, s. */
  readonly time: number;
  /** When a step starts, ms. */
  start(step: number): number;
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

  /** Writes the moment's rows into `out` from `n` on; how many there are then. */
  fill(out: Playing[], n: number, state: Pick<SceneState, 'objects'>, m: TableMoment): number {
    for (const s of this.list) {
      if (s.from > m.step) continue;
      // It stood before the game as well: at its start the table is no emptier than later.
      const from = s.from <= 0 ? -Infinity : m.start(s.from) / 1000;
      const to = s.to === null || s.to > m.step ? Infinity : m.start(s.to) / 1000;
      if (m.time - to > PERIOD) continue;
      const row = this.row(s, state);
      if (!row) continue;
      const into = ((m.time % PERIOD) + PERIOD) % PERIOD;
      // The period under way, then the ones before it whose last particles still live.
      for (let t = into; t <= row.inst.until; t += PERIOD) {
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

  /** The effect where its hero is; null while the hero is not on the table. */
  private row(s: Standing, state: Pick<SceneState, 'objects'>): Row | null {
    let r = this.rows.get(s);
    let x = 0, y = 0, z = 0, scale = 1;
    if (s.hero) {
      let hero = null;
      for (const key in state.objects) {
        const o = state.objects[key];
        if (o?.kind === 'hero' && o.side === s.hero && o.alpha > 0.5) hero = o;
      }
      if (!hero) return null;
      ({ x, z, scale } = hero);
      y = hero.y + hero.lift;
    }
    if (!r) {
      const at: [number, number, number] = [x, y, z];
      const inst = new EffectInstance(this.defs.get(s.effect) as EffectDef, { seed: s.seed, place: { at, yaw: 0, scale }, stopAt: PERIOD });
      this.rows.set(s, (r = { s, inst, at }));
    }
    r.at[0] = x;
    r.at[1] = y;
    r.at[2] = z;
    return r;
  }
}
