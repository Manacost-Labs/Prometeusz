// An effect of particles.json prepared for play: its runs, the systems drawn, the ones the LOD leaves out, and what the
// recording shows otherwise than the data (`NOT_SEEN`, `SEEN_AS`).
import { maxOf, num } from './curves.ts';
import { prepareSystem, timingOf, type EmitterMesh, type Sys, type Timing } from './emit.ts';
import type { Place } from './instance.ts';
import { windowed } from './offscreen.ts';
import type { CurveData, EffectData, MaterialData, SystemData } from './types.ts';

/** A looping system nothing stops (a held effect) emits at most this long (s of the effect). */
export const HOLD_HORIZON = 6;

/** One run of an effect: the default, or a variant of its FSM. */
export interface Run {
  readonly name: string;
  readonly length: number;
  readonly timings: readonly Timing[];
}

/** What the pack writes of an effect's stop: its FSM's event, the states of it, and the systems the event plays. */
interface Stopping {
  readonly stopEvent?: string | null;
  readonly stopStates?: readonly (readonly [string, number])[] | null;
}
interface PlayedOn {
  readonly playOn?: { readonly event: string; readonly t: number } | null;
}

/**
 * The run of an effect's stop event (`Death`: the ice breaks, the reborn's motes fly off), named as the event: the
 * systems its `stopOps` play, at their time; null for an effect whose stop plays none.
 */
function stopRun(data: EffectData): Run | null {
  const { stopEvent, stopStates } = data as Stopping;
  if (!stopEvent) return null;
  const at = data.systems.map((s) => {
    const on = (s as PlayedOn).playOn;
    return on?.event === stopEvent ? on.t : null;
  });
  if (at.every((t) => t === null)) return null;
  return {
    name: stopEvent, length: Math.max(0, ...(stopStates ?? []).map(([, t]) => t)),
    timings: data.systems.map((s, i) => ({ ...timingOf(s, undefined), playAt: at[i] ?? null, stopAt: null, hideAt: null })),
  };
}

/** Systems the LOD leaves out: dust born of other particles, and the pebbles and dust of impacts. */
function lodSystem(key: string, sys: Sys): boolean {
  const name = sys.data.path.slice(sys.data.path.lastIndexOf('/') + 1);
  if (sys.data.subOnly === true) return true;
  return key.includes('impact') && /Debris|Rock|Pebble|Dust|Dirt/i.test(name);
}

/**
 * Systems the recording does not show: a knocked-out hero (879.73-881.15) has its flare, a few sparks and the debris
 * of its frame and portrait, none of the dust wave, the glowing debris or the smoke left on the crater. A
 * hero's hit of 5-14 has its flare, spike and streaks, but none of the big soft orange motes that fall under the socket
 * for 2 s (`FX_Sparks2_new`: the table is clean from +300 at 231.95, 545.57 and 879.75; ours showed them +100..+765, QA
 * P4i "yellow haze"; P4k).
 */
const NOT_SEEN: Readonly<Record<string, RegExp>> = {
  'hero.death': /\/(FX_DustWave1_new|FX_Rubble1|FX_GlowDebris|FX_SmokeStay)$/,
  'hero.impact': /\/FX_Sparks2_new$/,
  // A deathrattle's death is a pink-red cloud of smoke: no skull (15.6-16.8: none in any frame; QA P4k: ours a big
  // white skull for about 1.6 s).
  deathrattle: /\/FX_Skull$/,
  // The frost nova's final wipe multiplies the wipe's render texture (it eats the frost ground there), not the table:
  // drawn on the table it left dark blots over Bob's row from +850 (61.75-61.85 show none; P4m, the freeze now holds
  // its wipe to 1 s). The surface's colour stands for it (`fx/offscreen.ts`, `RenderPlaneAlpha`).
  freeze: /\/Root\/Offscreen\/ParticleFinalWipe$/,
  // The Fatigue smoke's soul spiral multiplies the texture its window shows (`SNEAKY_SMOKE`): there it darkens the smoke,
  // here it blackened the table itself and left it bare black once the puffs were gone.
  'std.fatigue.death': /\/SneakySmokeStart2$/,
};

/** A system drawn as the recording shows it rather than as its data: its bursts' count, its size, its colour. */
interface Seen {
  readonly count?: number;
  readonly size?: number;
  readonly tint?: readonly [number, number, number, number];
  /** Its colour multiplier times this (the program's own, which the data leaves out). */
  readonly mul?: number;
  /** Drawn by this shader instead of its own (`fx/materials.ts` `blendOf`). */
  readonly shader?: string;
}

/**
 * The Fatigue card's smoke (`Card_Hand_Fatigue_Death`): the client draws its systems only into a texture
 * (`Render2Texture`: `m_ObjectToRender` SmokeParticles, `m_HideRenderObject`, a 6.58 x 5.96 window) that the plane
 * `SmokeRenderPlane` shows through `Custom/FX/FX_SneakySmoke` in its dark `_Color` (0.18, 0.16, 0.18, `_Intensity` 1).
 * A pack with that shader's formula is drawn so (`EffectDef.window`). In one without it the two additive puffs are drawn
 * straight as that shader's dark smoke: the light they would add is how much of the colour covers the table (`blendOf`'s
 * rule 8, допущение). The third system, the soul spiral, is not drawn then (`NOT_SEEN`). Drawn as their data, additive
 * white, they filled the board.
 */
const SNEAKY_SMOKE: Seen = { tint: [0.176, 0.157, 0.176, 1], shader: 'Custom/FX/FX_SneakySmoke' };

/**
 * Systems the recording shows otherwise than their data (calibrated by the video; the cause is not found): a
 * knock-out's sparks are about a dozen pale dots (880.3-881.0, P4i). A hero's hit of 5-14, deadly or not, shows a
 * white core of ≈250-400 x 270-400 px of 1080p for three frames, 16-26 thousand white px at its peak (231.95, 545.57,
 * 879.75; P4j). 1.3 gives 17 and 31 thousand on hits of 10 and 13 (1.2: 15 / 26, 1.4: 20 / 35); P4i's 2.3 (by the
 * width alone) gave 100-118 thousand, the flash over our hero too (QA P4i Q2). The heroes not picked: white stars
 * (калибровка по видео, QA P4k Q5).
 */
const SEEN_AS: Readonly<Record<string, Readonly<Record<string, Seen>>>> = {
  'hero.death': { FX_Sparks2_new: { count: 0.2, tint: [1, 0.93, 0.72, 1] } },
  'hero.impact': { FX_Flare1_new: { size: 1.3 } },
  // At the meeting point these additive bursts overlap the outline and each other. Keep both
  // trajectories but leave the numbers in the two neighbouring rows readable during the flash.
  'triple.merge': { FX_Condensation: { mul: 0.25, size: 0.75 }, fx_motes_edge: { mul: 0.5 } },
  'triple.spawn': { FX_Condensation: { mul: 0.25, size: 0.75 }, fx_motes_edge: { mul: 0.5 } },
  // The stars of the heroes not picked are white (7.85-8.0), not the yellow of their material's `_Color` (QA P4k Q5).
  // Both sparks at their program's `_ColorMul` 2 (`Particle Additive + 1`, P2j; particles.json writes 1): the blue
  // sparks under the white stars show as 7.9-8.2 has them (P4m, QA P4l Q3). Not for every system of that program: a
  // minion's impact is already brighter and wider than the game's at 1 (14.7: 882-889), 2 only widens it (P4m).
  'hero.choice.out': {
    FX_Sparks1: { tint: [1, 1, 1, 1], mul: 2 }, FX_Sparks2: { mul: 2 },
    // Keep the glass meshes and their trajectories, in the white and blue of the choice (7.85-8.0).
    FX_Debris_Glass1: { count: 0.6, size: 0.8, tint: [0.9, 0.96, 1, 1] },
    FX_Debris_Glass2: { count: 0.6, size: 0.8, tint: [0.55, 0.82, 1, 1] },
  },
  'std.fatigue.death': { SneakySmokeStart: SNEAKY_SMOKE, SneakySmokeBurst: SNEAKY_SMOKE },
};

function scaled(c: CurveData, k: number): CurveData {
  return { ...c, s: num(c.s) * k, n: num(c.n) * k };
}

/** `data` with the systems of `SEEN_AS[key]` changed (a copy; the document is shared). */
function seenAs(key: string, data: EffectData, rubble: boolean): EffectData {
  // Twelve small fragments around the BG socket. The full 80-piece burst obscures the portrait debris.
  const seen: Readonly<Record<string, Seen>> | undefined = rubble
    ? { ...SEEN_AS[key], FX_Rubble1: { count: 0.15, size: 0.55 } } : SEEN_AS[key];
  if (!seen) return data;
  const materials = [...data.materials];
  const systems = data.systems.map((s) => {
    const k = seen[s.path.slice(s.path.lastIndexOf('/') + 1)];
    if (!k) return s;
    let out: SystemData = s;
    if (k.count !== undefined && s.emission) {
      const share = k.count;
      out = { ...out, emission: { ...s.emission, bursts: s.emission.bursts.map((b) => ({ ...b, count: scaled(b.count, share) })) } };
    }
    if (k.size !== undefined) {
      const size = k.size;
      out = { ...out, main: { ...out.main, size: out.main.size.map((c) => scaled(c, size)) } };
    }
    const mat = materials[s.render.mat];
    if ((k.tint || k.mul !== undefined || k.shader) && mat) {
      materials.push({
        ...mat, ...(k.tint && { tint: k.tint }), ...(k.mul !== undefined && { mul: num(mat.mul) * k.mul }),
        ...(k.shader && { shader: k.shader }),
      });
      out = { ...out, render: { ...out.render, mat: materials.length - 1 } };
    }
    return out;
  });
  return { ...data, systems, materials };
}

/**
 * Effects whose prefab hangs on an actor by its root's own place: the root's saved offset is a part of the look (the
 * stars burst at the badge under the portrait), so their place moves by it (`EffectDef.placeOn`). The other roots off
 * zero are not such: they keep the place on the table they were saved at (`impact`, `freeze`, `sell`…). The sparks of
 * a taunt gained, a buff's and the broken poison bottle hang on their minion too and stand as they were tuned, at its centre.
 */
const ON_ACTOR: ReadonlySet<string> = new Set([
  'trigger', 'poisonous', 'std.inspire', 'std.lifesteal', 'std.location.trigger', 'std.weapon.poisonous', 'std.hero.taunt',
]);

/** An effect of particles.json prepared for play. */
export class EffectDef {
  readonly key: string;
  readonly data: EffectData;
  readonly systems: readonly Sys[];
  readonly runs: ReadonlyMap<string, Run>;
  readonly lod: readonly boolean[];
  /** Systems drawn: a renderer that is not "none", visible, with a material. */
  readonly drawn: readonly boolean[];
  /** Its particles are drawn into a texture that a surface of it shows (`fx/offscreen.ts` `windowed`). */
  readonly window: boolean;
  /** Systems that are only born of other particles (sub-emitters). */
  readonly subOnly: readonly boolean[];
  /** Where each system is drawn among the effect's meshes (`fx/index.ts` `drawOrder`), null by the systems' own order. */
  order: readonly number[] | null = null;

  constructor(key: string, source: EffectData, mesh: (id: string) => EmitterMesh | null, battlegrounds = false) {
    this.key = key;
    const rubble = battlegrounds && key === 'hero.death';
    this.window = windowed(key);
    const data = this.window ? source : seenAs(key, source, rubble);
    this.data = data;
    this.systems = data.systems.map((s, i) => prepareSystem(s, i, mesh, data.transforms[s.t ?? -1]?.s));
    const subOnly = data.systems.map((s) => s.subOnly === true);
    for (const s of this.systems) for (const sub of s.subs) if (sub.type === 0 || sub.type === 2) subOnly[sub.sys] = true;
    this.subOnly = subOnly;
    const runs = new Map<string, Run>();
    runs.set('', { name: '', length: data.runLength, timings: data.systems.map((s) => timingOf(s, undefined)) });
    for (const [name, v] of Object.entries(data.variants ?? {})) {
      runs.set(name, { name, length: v.length, timings: data.systems.map((s, i) => timingOf(s, v.systems[i])) });
    }
    const stop = stopRun(data);
    if (stop && !runs.has(stop.name)) runs.set(stop.name, stop);
    this.runs = runs;
    this.lod = this.systems.map((s) => lodSystem(key, s));
    const unseen = this.window ? undefined : NOT_SEEN[key];
    this.drawn = data.systems.map((s) => {
      const mat = data.materials[s.render.mat];
      const skip = unseen?.test(s.path) && !(rubble && s.path.endsWith('/FX_Rubble1'));
      return s.render.mode !== 5 && s.render.visible && mat !== undefined && mat !== null && !skip;
    });
  }

  /** Where the effect's root is for an actor at `place` (`ON_ACTOR`), the same place for any other effect. */
  placeOn(place: Place): Place {
    const p = ON_ACTOR.has(this.key) ? this.data.transforms[0]?.p : undefined;
    if (!p) return place;
    const [x = 0, y = 0, z = 0] = p;
    const k = place.scale * (place.fit ?? 1), a = (place.yaw * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    return { ...place, at: [place.at[0] + (x * cos + z * sin) * k, place.at[1] + y * k, place.at[2] + (z * cos - x * sin) * k] };
  }

  /** The latest any particle of any run can live (s): how far back the frame looks for its tails. */
  get horizon(): number {
    let h = 0;
    for (const run of this.runs.values()) {
      this.systems.forEach((sys, si) => {
        const tm = run.timings[si] as Timing;
        if (tm.playAt === null && !this.subOnly[si]) return;
        const start = tm.playAt ?? run.length;
        const life = maxOf(sys.lifetime) / sys.speed;
        const emitted = tm.stopAt ?? (sys.loop ? start + Math.max(run.length, HOLD_HORIZON) : start + (maxOf(sys.delay) + sys.duration) / sys.speed);
        const end = tm.hideAt ?? emitted + life;
        h = Math.max(h, end);
        // The particles it sheds along its way (`subs` of type 0, birth) can be born up to its own last moment.
        for (const sub of tm.hideAt === null ? sys.data.subs ?? [] : []) {
          const child = this.systems[sub.sys];
          if (sub.type === 0 && child) h = Math.max(h, end + maxOf(child.lifetime) / child.speed);
        }
      });
    }
    return h;
  }

  run(name: string | undefined): Run {
    return this.runs.get(name ?? '') ?? (this.runs.get('') as Run);
  }

  material(si: number): MaterialData | null {
    const s = this.data.systems[si];
    return s ? this.data.materials[s.render.mat] ?? null : null;
  }
}
