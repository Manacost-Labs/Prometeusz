// What of the standard table never stands still, on the game's time (docs/scene.md "The living table").
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GRYPHON, GRYPHON_ACTS, GryphonActs } from '../src/constructed/gryphon.ts';
import { LiveBoard } from '../src/constructed/live-board.ts';
import { heroSpellDamage, standingEffects, standingFx } from '../src/constructed/standing.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { PERIOD, StandingFx, type TableMoment } from '../src/fx/standing.ts';
import { EffectDef, ParticleWorld, type Playing } from '../src/fx/world.ts';
import type { CurveData, EffectData } from '../src/fx/types.ts';
import { MatchClock, Spare } from '../src/living.ts';
import { stdRecipes, type Helpers, type PlaceOptions } from '../src/constructed/recipes.ts';
import type { SecScene } from '../src/render/section.ts';
import type { Obj } from '../src/model.ts';
import type { Clip } from '../src/screens/clips.ts';
import { CARDS, game } from './cn-game.ts';

describe('the game\'s time', () => {
  const asked: number[] = [];
  const clock = new MatchClock({ count: 3, length: (i) => { asked.push(i); return [1000, 500, 2000][i] ?? 0; } });

  it('is how long the steps before play and the time into this one; a still step stands at its end', () => {
    expect(clock.at(1, 200)).toBe(1.2);
    expect(clock.at(1, null)).toBe(1.5);
    expect(clock.at(2, 0)).toBe(1.5);
    // Held to the step: one played on from another can last a little longer.
    expect(clock.at(1, 900)).toBe(1.5);
    expect(clock.at(2, null)).toBe(3.5);
    expect(clock.at(0, 0)).toBe(0);
  });

  it('asks each step\'s length once, and only as far as it is needed', () => {
    expect(asked).toEqual([0, 1, 2]);
  });

  it('measures a Constructed step as its timeline plays it', () => {
    const { s } = game(['E 10 O PLAY 1 MINION_1 MINION ATK=1 HEALTH=2', 'S MAIN_READY', 'T 2 O 1', 'S MAIN_READY']);
    for (let i = 0; i < s.count; i++) expect(s.duration(i)).toBe(s.timeline(i).duration);
    expect(() => s.duration(s.count)).toThrow(RangeError);
  });
});

describe('a device with no frames to spare', () => {
  const run = (spare: Spare, gap: number, n = 200, playing = true): void => {
    for (let i = 0; i <= n; i++) spare.frame(1000 + i * gap, playing);
  };

  it('goes without the table\'s own motion long before the low quality is offered, and stays without', () => {
    const slow = new Spare();
    run(slow, 1000 / 35);
    expect(slow.slow).toBe(true);
    run(slow, 1000 / 60);
    expect(slow.slow).toBe(true);
    slow.reset();
    expect(slow.slow).toBe(false);
    const fast = new Spare();
    run(fast, 1000 / 60);
    expect(fast.slow).toBe(false);
  });

  it('is told by the frames of a playing step alone, not by a pause or a hidden page', () => {
    const paused = new Spare();
    run(paused, 1000 / 30, 200, false);
    expect(paused.slow).toBe(false);
    const hidden = new Spare();
    run(hidden, 5000);
    expect(hidden.slow).toBe(false);
  });
});

describe('the gryphon', () => {
  it('does one thing after another, the same at the same moment however it was come to', () => {
    const forward = new GryphonActs();
    const seen = new Map<number, { clip: string; t: number }>();
    for (let t = 0; t < 300; t += 0.7) seen.set(t, { ...forward.at(t) });
    const back = new GryphonActs();
    for (const [t, m] of [...seen].reverse()) expect(back.at(t)).toEqual(m);
    for (const m of seen.values()) {
      const act = GRYPHON_ACTS.find((a) => a.clip === m.clip);
      expect(m.t).toBeGreaterThanOrEqual(0);
      expect(m.t).toBeLessThan(act?.s ?? 0);
    }
    expect(new Set([...seen.values()].map((m) => m.clip)).size).toBe(GRYPHON_ACTS.length);
  });

  it('is seen once a clip seats it', () => {
    const inst = {
      transforms: [GRYPHON, `${GRYPHON}/mesh`, `${GRYPHON}/Root`].map((path, i) => ({ path, parent: i === 0 ? -1 : 0, p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] })),
      nodes: [{ path: `${GRYPHON}/mesh`, t: 1, mesh: 'm', mats: [], m: [], visible: false, bones: [2] }],
    };
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array([0, 0, 1]), 3));
    const mesh = new THREE.Mesh(geometry);
    mesh.name = `${GRYPHON}/mesh`;
    const clips = new Map<string, Clip>();
    const skin = { bind: [new THREE.Matrix4().toArray()], joints: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
    const live = new LiveBoard(new THREE.Group().add(mesh), inst, () => skin, (n) => clips.get(n));
    live.update(0);
    expect(mesh.visible).toBe(false);
    const still = { in: [0, 0, 0], out: [0, 0, 0] };
    for (const a of GRYPHON_ACTS) clips.set(a.clip, { name: a.clip, length: a.s, curves: [{ path: 'Root', prop: 'position', keys: [{ t: 0, v: [0, 2, 0], ...still }, { t: 9, v: [0, 2, 0], ...still }] }] });
    // The table stands at the same moment: the clips that came are drawn all the same.
    live.update(0);
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.getAttribute('position').getY(0)).toBe(2);
  });

  it('is left out of the table of a pack without its bones', () => {
    const cut = (bones: boolean): PlaceOptions => {
      let asked: PlaceOptions = {};
      const parts: Helpers['parts'] = (_inst, _loaded, o = {}) => { asked = o; return []; };
      const node = { path: `${GRYPHON}/gryphon_mesh`, t: 0, mesh: 'm', mats: [], m: [], visible: false, ...(bones && { bones: [0] }) };
      const scene = { boards: { standard: { transforms: [], nodes: [node] } } } as unknown as SecScene;
      stdRecipes({ parts } as Helpers)['std:board'](scene, { geometry: () => undefined, material: () => undefined }, null);
      return asked;
    };
    expect(cut(false).skip?.some((s) => GRYPHON.endsWith(s))).toBe(true);
    expect(cut(true).skip?.some((s) => GRYPHON.includes(s))).toBe(false);
    expect(cut(true).show?.has('gryphon_mesh')).toBe(true);
  });
});

const C = (s: number, n = s): CurveData => ({ m: s === n ? 0 : 3, s, n });
const loop = {
  prefab: 'FX', length: 0, runLength: 0, span: 0, hold: true, transforms: [{ p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }],
  systems: [{
    path: 'FX/Motes', xf: { p: [0, 1, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }, space: 0, scaling: 1, seed: null, playAt: 0, stopAt: null, hideAt: null, end: 2,
    main: {
      duration: 5, loop: true, simSpeed: 1, delay: C(0), lifetime: C(3), speed: C(0.1), size: [C(0.1), C(1), C(1)], size3: false,
      rot: [C(0), C(0), C(0)], rot3: false, flip: 0, color: { m: 0, a: [1, 1, 1, 1], b: [1, 1, 1, 1] }, gravity: C(0), max: 1000,
    },
    emission: { rate: C(3), bursts: [] },
    shape: { type: 0, radius: 1, thick: 1, arc: 360, angle: 25, length: 5, donut: 0.2, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], randDir: 0, sphDir: 0, randPos: 0 },
    render: { mode: 0, mat: 0, visible: true, lengthScale: 2, velocityScale: 0, fudge: 0, order: 0, align: 0, minSize: 0, maxSize: 0.5 },
  }],
  materials: [{ id: 'm', name: 'm', shader: 'Hero/Particle/Particle Additive', tint: [1, 1, 1, 1], mul: 1, tex: null, texST: [1, 1, 0, 0], src: 'SrcAlpha', dst: 'One', zWrite: false, zTest: 4, vertexColor: true }],
} as unknown as EffectData;

describe('particles that stand on the table', () => {
  const defs = new Map(['std.board.lightbugs', 'std.hero.spellpower'].map((k) => [k, new EffectDef(k, loop, () => null, false)]));
  const hero = { kind: 'hero', side: 'L', x: 1, y: 0, z: 2, lift: 0.5, scale: 1, alpha: 1 } as Obj;
  const table = (time: number, step = 0): TableMoment => ({ step, time, start: (i) => i * 10_000 });
  const count = (fx: StandingFx, m: TableMoment, objects: Record<string, Obj> = { h: hero }, run: number | null = 0): number => {
    const world = new ParticleWorld({ texture: () => null, geometry: () => null });
    const rows: Playing[] = [];
    world.frame(rows, fx.fill(rows, 0, { objects }, m, run), false);
    return world.stats.particles;
  };

  it('are as many at the seam of a period as within it, and the same at the same moment', () => {
    const fx = new StandingFx([{ effect: 'std.board.lightbugs', seed: 1, hero: null, from: 0, to: null }], defs);
    // Three a second for three seconds each.
    for (const t of [0, 0.5, 7, PERIOD - 0.01, PERIOD, PERIOD + 1, 5 * PERIOD + 2]) {
      expect(count(fx, table(t)), String(t)).toBeGreaterThanOrEqual(8);
      expect(count(fx, table(t)), String(t)).toBeLessThanOrEqual(10);
    }
    expect(count(fx, table(7))).toBe(count(new StandingFx([{ effect: 'std.board.lightbugs', seed: 1, hero: null, from: 0, to: null }], defs), table(7)));
  });

  it('round a hero come one by one with its step and live out after it', () => {
    const fx = new StandingFx([{ effect: 'std.hero.spellpower', seed: 1, hero: 'L', from: 1, to: 2 }], defs);
    expect(count(fx, table(9.9, 0))).toBe(0);
    expect(count(fx, table(10, 1))).toBeLessThanOrEqual(1);
    expect(count(fx, table(11, 1))).toBeGreaterThan(1);
    expect(count(fx, table(19, 1))).toBeGreaterThanOrEqual(8);
    const last = count(fx, table(21, 2));
    expect(last).toBeGreaterThan(0);
    expect(last).toBeLessThan(8);
    expect(count(fx, table(23.5, 2))).toBe(0);
    // Only where the step it stopped in was played: none on a still step, none when the play began after it.
    expect(count(fx, table(21, 2), { h: hero }, 2)).toBe(last);
    expect(count(fx, table(21, 2), { h: hero }, null)).toBe(0);
    expect(count(fx, table(21, 2), { h: hero }, 3)).toBe(0);
    // While it stands a still step has it.
    expect(count(fx, table(19, 1), { h: hero }, null)).toBe(count(fx, table(19, 1)));
    // Without the hero on the table there is nothing round it.
    expect(count(fx, table(19, 1), {})).toBe(0);
  });

  it('on an object go where it goes, by its scale, and are not there without it', () => {
    const fx = new StandingFx([{ effect: 'std.hero.spellpower', seed: 1, hero: null, key: 'team:3', off: [0, 0, 2], from: 0, to: null }], defs);
    const rows: Playing[] = [];
    const at = (o: Partial<Obj>): readonly number[] | undefined => {
      const n = fx.fill(rows, 0, { objects: { 'team:3': { ...hero, kind: 'leader', scale: 0.5, ...o } } }, table(9), 0);
      return n > 0 ? rows[0]?.inst.place.at : undefined;
    };
    expect(at({})).toEqual([1, 0.5, 3]);
    expect(at({ x: 4 })).toEqual([4, 0.5, 3]);
    expect(at({ alpha: 0 })).toBeUndefined();
    expect(count(fx, table(9), { other: hero })).toBe(0);
    // One of a minion is not on the card it has become again.
    const minion = new StandingFx([{ effect: 'std.hero.spellpower', seed: 1, hero: null, key: 'c1', kind: 'minion', scale: 0.92, from: 0, to: null }], defs);
    expect(count(minion, table(9), { c1: { ...hero, kind: 'minion' } })).toBeGreaterThan(0);
    expect(count(minion, table(9), { c1: { ...hero, kind: 'hand' } })).toBe(0);
  });

  it('an effect the pack lacks is left out', () => {
    expect(new StandingFx([{ effect: 'none', seed: 1, hero: null, from: 0, to: null }], defs).empty).toBe(true);
  });
});

describe('the hero\'s own spell damage', () => {
  const std = stdLook({ ...CARDS, MINION_1: { type: 'MINION', spellDamage: 1 } });
  const minion = 'E 10 L PLAY 1 MINION_1 MINION ATK=1 HEALTH=2';
  const live = (lines: string[]): ReturnType<typeof game>['replay'] => {
    const { replay } = game(lines);
    // The file's `liveText` is what gives the tag; the reader is told by the summary, not by the test's header.
    for (const s of replay.steps) for (const side of ['L', 'O'] as const) s.frame.players[side].spell ??= { power: 0, double: 0, healDouble: 0 };
    return replay;
  };

  it('is what its cards in play do not give', () => {
    const { steps } = live([minion, 'S MAIN_READY', 'T 2 O 1', 'S MAIN_READY']);
    const frame = steps.at(-1)?.frame;
    if (!frame?.players.L.spell) throw new Error('no frame');
    frame.players.L.spell.power = 1;
    expect(heroSpellDamage(frame, 'L', std)).toBe(false);
    frame.players.L.spell.power = 2;
    expect(heroSpellDamage(frame, 'L', std)).toBe(true);
    expect(heroSpellDamage(frame, 'O', std)).toBe(false);
  });

  it('stands from the step it comes to the one it goes; an older file has none', () => {
    const replay = live([minion, 'S MAIN_READY', 'T 2 O 1', 'S MAIN_READY', 'T 3 L 2', 'S MAIN_READY']);
    const n = replay.steps.length;
    replay.steps.forEach((s, i) => { if (s.frame.players.O.spell) s.frame.players.O.spell.power = i === n - 2 ? 3 : 0; });
    expect(standingFx(replay, std).filter((s) => s.hero)).toMatchObject([{ effect: 'std.hero.spellpower', hero: 'O', from: n - 2, to: n - 1 }]);
    expect(standingEffects(replay, std)).toContain('std.hero.spellpower');
    const old = game([minion]).replay;
    const none = stdLook({ ...CARDS, MINION_1: { type: 'MINION' } });
    expect(standingFx(old, none)).toMatchObject([{ effect: 'std.board.lightbugs', hero: null, from: 0, to: null }]);
    expect([...standingEffects(old, none)]).toEqual(['std.board.lightbugs']);
  });
});

describe('a minion\'s spell damage', () => {
  const std = stdLook({ ...CARDS, MINION_1: { type: 'MINION', spellDamage: 1 } });
  const motes = (lines: string[]): unknown[] => standingFx(game(lines).replay, std).filter((s) => s.effect === 'std.spellpower').map((s) => [s.key, s.from, s.to]);
  const TURN = ['S MAIN_READY', 'T 2 O 1', 'S MAIN_READY'];

  it('has its motes from the step it comes in to its silence', () => {
    const { replay } = game(['E 10 L PLAY 1 MINION_1 MINION ATK=1 HEALTH=2', 'E 11 L PLAY 2 MINION_1 MINION ATK=1 HEALTH=2 SILENCED=1', ...TURN, 'V 10 SILENCED 1', 'T 3 L 1', 'S MAIN_READY']);
    const gone = replay.steps.findIndex(({ frame }) => frame.cards.find((c) => c.id === 10)?.silenced);
    expect(gone).toBeGreaterThan(0);
    expect(standingFx(replay, std).filter((s) => s.effect === 'std.spellpower')).toMatchObject([{ key: 'c10', kind: 'minion', scale: 0.92, from: 0, to: gone }]);
    expect(standingEffects(replay, std)).toContain('std.spellpower');
  });

  it('is of a minion on the table: not in the hand, not in its glass, not of a card without it', () => {
    expect(motes(['E 10 L HAND 1 MINION_1 MINION ATK=1 HEALTH=2', ...TURN])).toEqual([]);
    expect(motes(['E 10 L PLAY 1 MINION_1 MINION ATK=1 HEALTH=2 DORMANT=1', ...TURN])).toEqual([]);
    expect(motes(['E 10 O PLAY 1 MINION_1 MINION ATK=1 HEALTH=2', ...TURN])).toEqual([['c10', 0, null]]);
  });
});
