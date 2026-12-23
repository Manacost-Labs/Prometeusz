// The Death Knight's corpse counter (`CorpseCounter_Friendly`, `CorpseCounter_Opposing` of `BoardStandardGame`): the skull's
// panel with the number, by a side's mana; its eyes and edge light up as corpses come (`GenFX_CorpseCounter_Increase`) or
// are spent (`GenFX_CorpseCounter_Decrease`). The file says when a side has one (`CnPlayer.corpses`).
import type { CnFrame, CnReplay, CnSide, CnStep } from '@hearthpulse/hpr';
import * as THREE from 'three';
import type { Obj } from '../model.ts';
import { Actor, Num, partMeshes, type ActorContext } from '../render/actors.ts';
import { COMMON_FX } from '../render/commonfx.ts';
import { commonFloat, commonMesh } from '../render/common-mesh.ts';
import type { Part } from '../render/kit.ts';
import type { SceneMaterial } from '../render/materials.ts';
import { TONES } from '../render/numbers.ts';
import { clipFloats } from '../render/rig.ts';
import { blank } from '../snapshot.ts';
import type { Tracks } from './objects.ts';

export const corpsesKey = (side: CnSide): string => `cn:corpses:${side}`;

/** The counters' roots (world). */
export const CORPSES_AT = { L: [-4.342, 0.249, -10.473], O: [-4.607, 0.279, 1.068] } as const;

/** The clips on `FX_Root` and their length, ms. */
export const CORPSES_CLIPS = { up: 'GenFX_CorpseCounter_Increase', down: 'GenFX_CorpseCounter_Decrease' } as const;
export const CORPSES_MS = 3000;
/** The Animator whose own file has them (the opponent's plays the same two). */
export const CORPSES_ANIMATOR = 'boards.standard|BoardStandardGame/CorpseCounter_Friendly/FX_Root';

/** A side's counter, null when the file has none: `attack` the corpses; on a change `rank` which clip, `usedTurn` its time. */
export function corpsesObj(frame: CnFrame, side: CnSide): Obj | null {
  const n = frame.players[side].corpses;
  return n === undefined ? null : { ...blank(corpsesKey(side), 'counter', CORPSES_AT[side], 1), side, attack: n };
}

/** Whether a side of the replay ever has a counter. */
export const hasCorpses = (replay: Pick<CnReplay, 'steps'>): boolean =>
  replay.steps.some(({ frame: { players: p } }) => p.L.corpses !== undefined || p.O.corpses !== undefined);

/** The counts a side's counter goes through in a step: several changes the same way in a row are one. */
export function corpseRuns(step: Pick<CnStep, 'changes'>, side: CnSide, from: number): number[] {
  const out = [from];
  for (const c of step.changes) {
    if (c.kind !== 'player' || c.side !== side || c.tag !== 'CORPSES' || c.value < 0) continue;
    const now = out.at(-1) ?? from, was = out.at(-2);
    if (c.value === now) continue;
    if (was !== undefined && c.value > now === now > was) out.pop();
    out.push(c.value);
  }
  return out;
}

/**
 * The counter's changes: corpses are spent as the step's action lands and come as its first death dissolves; each change
 * starts its clip anew. The clip runs on over the next steps (`tail`).
 */
export function corpseTracks(t: Tracks, step: CnStep): void {
  for (const side of ['L', 'O'] as const) {
    const key = corpsesKey(side);
    const a = t.b.before(key), z = t.b.after(key);
    const runs = a && z ? corpseRuns(step, side, a.attack) : [];
    if (!a || !z || runs.length < 2 || runs.at(-1) !== z.attack) continue;
    const known = t.of(key, 'attack')[0]?.start ?? Infinity;
    const first = (lane: string): number => t.b.tracks.reduce((m, x) => (x.lane === lane && !t.b.carried.has(x) ? Math.min(m, x.start) : m), known);
    const spent = first('impact'), gained = first('death');
    t.drop(key, 'attack');
    let at = 0;
    const starts = runs.slice(1).map((n, i) => {
      const when = n > (runs[i] ?? 0) ? gained : spent;
      at = Math.max(Number.isFinite(when) ? when : 0, i === 0 ? 0 : at + CORPSES_GAP);
      return at;
    });
    starts.forEach((start, i) => {
      const from = runs[i] ?? 0, to = runs[i + 1] ?? 0;
      t.step(key, 'attack', start, from, to);
      const next = starts[i + 1];
      const share = next === undefined ? 1 : Math.min((next - start) / CORPSES_MS, 1);
      t.add(key, 'rank', start, 0, i === 0 ? 0 : from > (runs[i - 1] ?? 0) ? 1 : -1, to > from ? 1 : -1, 'step', 'tail');
      t.add(key, 'usedTurn', start, 0, 1, 0, 'step', 'tail');
      t.add(key, 'usedTurn', start, share * CORPSES_MS, 0, share, 'linear', 'tail');
    });
    const last = (starts.at(-1) ?? 0) + CORPSES_MS;
    t.add(key, 'rank', last, 0, z.attack > (runs.at(-2) ?? 0) ? 1 : -1, 0, 'step', 'tail');
  }
}
/** Two changes of one step are at least this far apart (калибровка: the first's flash is seen). */
const CORPSES_GAP = 400;

/** The counter's glows: their materials by the node a clip names. */
interface Glow { mesh: THREE.Object3D; material: SceneMaterial }

export class CorpsesActor extends Actor {
  private readonly glows = new Map<string, Glow>();
  private num: Num | null = null;
  private made = false;

  constructor(ctx: ActorContext) {
    super('counter', ctx);
  }

  private make(side: CnSide): void {
    this.made = true;
    const t = this.template(`std:corpses:${side}`);
    if (!t) return;
    const lit = (p: Part): boolean => p.mats[0]?.shader === COMMON_FX;
    this.add(partMeshes(t.parts.filter((p) => !lit(p)), this.ctx, this.fx, this.mats, []));
    for (const p of t.parts.filter(lit)) {
      const def = this.ctx.kit.section?.materials.find((m) => m.name === p.mats[0]?.name && m.shader === COMMON_FX);
      if (!def) continue;
      const material = commonMesh(def, (id) => this.ctx.kit.poolTexture?.(id) ?? null, this.ctx.tex, this.fx.fade);
      const mesh = new THREE.Mesh(p.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(p.matrix);
      mesh.renderOrder = material.userData.queue * 1000 + p.order;
      mesh.name = p.name;
      mesh.visible = false;
      this.mats.push(material);
      this.body.add(mesh);
      this.glows.set(p.name.slice(p.name.lastIndexOf('/') + 1), { mesh, material });
    }
    if (t.label) {
      this.num = new Num(this.ctx.digits, this.fx.fade, t.label.em, t.label.at, { pose: true, fit: t.label.box[0], look: t.label.look });
      this.body.add(this.num.mesh);
      this.owned.push(this.num);
    }
  }

  protected update(o: Obj): void {
    if (!this.made) this.make(o.side === 'O' ? 'O' : 'L');
    this.num?.set(String(o.attack), TONES.plain, true);
    const clip = o.usedTurn < 1 && o.rank !== 0 ? this.ctx.clip?.(o.rank > 0 ? CORPSES_CLIPS.up : CORPSES_CLIPS.down) : undefined;
    for (const g of this.glows.values()) g.mesh.visible = this.ctx.probe === true;
    if (!clip) return;
    const t = (o.usedTurn * CORPSES_MS) / 1000;
    clipFloats(clip, t, (path, attr, value) => {
      const g = this.glows.get(path);
      if (!g) return;
      if (attr === 'm_Enabled') g.mesh.visible = value > 0.5;
      else commonFloat(g.material, attr, value);
    });
    for (const { material } of this.glows.values()) (material.uniforms.cTime as { value: number }).value = t;
  }
}
