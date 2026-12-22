// The sparks of the turn's rope (`effects."turn.timer"`): they burn at the end of the wick for as long as the rope is
// there and go with it along the table, over any number of steps. One play a rope, a pure function of the time since it
// lit (`constructed/rope.ts`), as every effect here.
import { ROPE_RUN, type RopeMoment, type Ropes } from '../constructed/rope.ts';
import type { EffectDef } from './def.ts';
import { hashOf } from './emit.ts';
import { EffectInstance, type MotionOf } from './instance.ts';
import type { Playing } from './world.ts';

export const ROPE_FX = 'turn.timer';
/** What the code moves along the table (`TurnTimer.m_SparksObject`); the smoke stands at the button. */
const MOVED = '/Sparks/';

export class RopeSparks {
  private readonly ropes: Ropes;
  private readonly def: EffectDef;
  /** The last ropes drawn or made ready, the newest at the end. */
  private readonly runs = new Map<number, EffectInstance>();

  constructor(ropes: Ropes, def: EffectDef) {
    this.ropes = ropes;
    this.def = def;
  }

  /** The sparks of the rope `run`, its births worked out once. */
  instance(run: number): EffectInstance {
    let inst = this.runs.get(run);
    if (!inst) {
      const path = (t: number, out: Float64Array): boolean => {
        const burnt = this.ropes.burnt(run, t);
        for (let k = 0; k < 3; k++) out[k] = ((ROPE_RUN.finish[k] ?? 0) - (ROPE_RUN.start[k] ?? 0)) * burnt;
        return true;
      };
      const motion: MotionOf = (_, sys) => (sys.path.includes(MOVED) ? path : null);
      inst = new EffectInstance(this.def, { seed: hashOf(ROPE_FX, run), place: { at: [0, 0, 0], yaw: 0, scale: 1 }, motion, stopAt: this.ropes.life(run) });
      this.runs.set(run, inst);
      const [oldest] = this.runs.keys();
      if (this.runs.size > 2 && oldest !== undefined) this.runs.delete(oldest);
    }
    return inst;
  }

  /** Writes the moment's row into `out` at `n`; how many rows there are then. */
  fill(out: Playing[], n: number, m: RopeMoment | null): number {
    if (!m) return n;
    const inst = this.instance(m.run);
    if (m.age > inst.until) return n;
    const p = (out[n] ??= { inst, t: m.age });
    p.inst = inst;
    p.t = m.age;
    p.from = -Infinity;
    p.to = Infinity;
    return n + 1;
  }

  /** The sparks of a rope step `i` shows, worked out before its frames; null without one. */
  ready(i: number): EffectInstance | null {
    const run = this.ropes.runOf(i);
    return run < 0 ? null : this.instance(run);
  }
}
