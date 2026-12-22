// What the scene draws of the client's own fields of a replay (`summary.clientFields`, docs/hpr.md).
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { corpseRuns, corpsesKey, CORPSES_ANIMATOR, CORPSES_AT, CORPSES_CLIPS, CORPSES_MS, hasCorpses } from '../src/constructed/corpses.ts';
import { stdClipInstances } from '../src/constructed/actors.ts';
import { stdLook, stdProbes } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import type { Obj } from '../src/model.ts';
import { commonFloat, commonMesh } from '../src/render/common-mesh.ts';
import type { SecScene } from '../src/render/section.ts';
import { packFile } from './pack-data.ts';

const START = [
  'T 0 L 0',
  'E 1 L PLAY 0 HERO_11 HERO HEALTH=30',
  'E 2 L PLAY 0 HERO_11bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_11 HERO HEALTH=30',
  'D L 11',
  'D O 14',
  'E 10 L HAND 1 BE_284 SPELL COST=3',
  'E 14 L HAND 2 CORE_CS2_029 SPELL COST=4',
  'E 20 L PLAY 1 BE_283 MINION ATK=4 HEALTH=4 COST=4',
  'E 30 O PLAY 1 CS2_182 MINION ATK=4 HEALTH=5 COST=4',
  'E 31 O PLAY 2 CS2_120 MINION ATK=2 HEALTH=3 COST=2',
  'V L RESOURCES 10',
];

function game(...lines: string[]): CnReplay {
  const events = [...START, ...lines];
  const header = { kind: 'constructed', summary: { mode: 'Ranked', format: 'FT_STANDARD', gameType: 'GT_RANKED', clientFields: true }, truncated: false, events: events.length };
  const read = parseReplay(['HPR4', JSON.stringify(header), ...events, ''].join('\n'));
  if (!read.ok || read.replay.kind !== 'constructed') throw new Error('unreadable');
  return read.replay;
}

const scenes = (replay: CnReplay): ConstructedScenes => new ConstructedScenes(replay, undefined, stdLook({}));

describe('the corpse counter', () => {
  const replay = game(
    'V L CORPSES 5', 'S MAIN_READY', 'T 1 L 0', 'S MAIN_READY',
    'B', 'V L CORPSES 2', 'E 14 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4', 'P 14 31', 'V 31 DAMAGE 3',
    'E 31 O GRAVEYARD 0 CS2_120 MINION ATK=2 HEALTH=3 COST=2 DAMAGE=3', 'V L CORPSES 3', 'V O CORPSES 1',
    'B', 'E 10 L GRAVEYARD 0 BE_284 SPELL COST=3', 'P 10 30', 'V 30 DAMAGE 3',
    'T 2 O 30', 'V O CORPSES -1', 'S MAIN_READY', 'R WON',
  );
  const s = scenes(replay);
  const steps = replay.steps.map((_, i) => i);
  const play = steps.find((i) => replay.steps[i]?.frame.actor?.id === 14) ?? -1;
  const counter = (i: number, side: 'L' | 'O'): Obj | undefined => s.snapshot(i).objects[corpsesKey(side)];

  it('stands where the client has it only while the file gives a number', () => {
    expect(steps.map((i) => counter(i, 'L')?.attack)).toEqual(replay.steps.map((x) => x.frame.players.L.corpses));
    expect(steps.map((i) => counter(i, 'O')?.attack)).toEqual(replay.steps.map((x) => x.frame.players.O.corpses));
    expect(counter(play - 1, 'O')).toBeUndefined();
    expect(counter(play, 'O')).toMatchObject({ x: CORPSES_AT.O[0], y: CORPSES_AT.O[1], z: CORPSES_AT.O[2], attack: 1 });
    expect(counter(replay.steps.length - 1, 'O')).toBeUndefined();
  });

  it('an older file has none, nor anything of it to load', () => {
    const old = game('S MAIN_READY', 'T 1 L 0', 'S MAIN_READY', 'R WON');
    expect([hasCorpses(old), hasCorpses(replay)]).toEqual([false, true]);
    expect(scenes(old).snapshot(1).objects[corpsesKey('L')]).toBeUndefined();
    expect(stdClipInstances(old)).not.toContain(CORPSES_ANIMATOR);
    expect(stdClipInstances(replay)).toContain(CORPSES_ANIMATOR);
    expect(stdProbes().some((o) => o.kind === 'counter')).toBe(false);
    expect(stdProbes(true).some((o) => o.kind === 'counter')).toBe(true);
  });

  it('what is spent and what comes in one step are two changes', () => {
    const v = (...values: number[]) => ({ changes: values.map((value) => ({ kind: 'player' as const, side: 'L' as const, tag: 'CORPSES', value })) });
    expect(corpseRuns(v(4, 3, 2, 4, 5), 'L', 5)).toEqual([5, 2, 5]);
    expect(corpseRuns(v(5), 'L', 5)).toEqual([5]);
    expect(corpseRuns(v(6), 'O', 5)).toEqual([5]);
  });

  it('goes down at the impact, up as the death dissolves, each with its clip, which runs on over the next step', () => {
    const tl = s.timeline(play);
    const at = (ms: number): Obj | undefined => sceneAt(tl, ms).objects[corpsesKey('L')];
    const impact = tl.impact ?? 0;
    const dies = tl.tracks.find((t) => t.lane === 'death')?.start ?? 0;
    expect(dies).toBeGreaterThan(impact);
    expect(at(impact - 1)).toMatchObject({ attack: 5, usedTurn: 1 });
    expect(at(impact + 30)).toMatchObject({ attack: 2, rank: -1 });
    expect(at(impact + 30)?.usedTurn).toBeCloseTo(30 / CORPSES_MS);
    expect(at(dies + 60)).toMatchObject({ attack: 3, rank: 1 });
    expect(at(dies + 60)?.usedTurn).toBeCloseTo(60 / CORPSES_MS);
    // The clip's 3 s do not hold the step; played on, the next one has it where it was.
    expect(tl.duration).toBeLessThan(dies + CORPSES_MS);
    expect(at(tl.duration)).toEqual(counter(play, 'L'));
    const next = sceneAt(s.continued(play + 1, tl), 40).objects[corpsesKey('L')];
    expect(next).toMatchObject({ attack: 3, rank: 1 });
    expect(next?.usedTurn).toBeCloseTo((tl.duration - dies + 40) / CORPSES_MS);
  });

  it('a clip\'s floats reach the material by their component', () => {
    const def = { id: 'glow', shader: 'FX/CommonFX', tex: {}, floats: {}, colors: { _LastColor: [0, 0, 0, 0] } };
    const m = commonMesh(def, () => null, () => new THREE.Texture());
    commonFloat(m, '_LastColor.b', 0.5);
    commonFloat(m, '_MainTex_ST.z', 2);
    commonFloat(m, '_AlphaMul', 3);
    commonFloat(m, '_Unknown', 3);
    expect([(m.uniforms.cLast?.value as THREE.Vector4).z, (m.uniforms.cST?.value as THREE.Vector4).z, m.uniforms.cAlpha?.value]).toEqual([0.5, 2, 3]);
  });

  const scene = packFile('scene.json') as SecScene | null;
  const board = scene?.boards.standard;
  it.runIf(board !== undefined)('the pack has it in these places, with these clips', () => {
    for (const [side, name] of [['L', 'Friendly'], ['O', 'Opposing']] as const) {
      expect(board?.transforms.find((t) => t.path.endsWith(`/CorpseCounter_${name}`))?.p).toEqual([...CORPSES_AT[side]]);
    }
    const file = packFile('clips/boards.standard_BoardStandardGame_CorpseCounter_Friendly_FX_Root.json') as { clips: Record<string, { name: string; length: number }> };
    expect(Object.values(file.clips).map((c) => [c.name, c.length * 1000]).sort()).toEqual([[CORPSES_CLIPS.down, CORPSES_MS], [CORPSES_CLIPS.up, CORPSES_MS]]);
  });
});
