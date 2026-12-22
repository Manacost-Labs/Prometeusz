// The secret's sheath and the location's doors by the file's tags (`playDetails`) and by the older rule without them,
// their clips at the step the tag changes in, the same state played and sought, and the pack's clips and meshes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STAT_LOOK } from '../src/render/num-look.ts';
import { sceneAt } from '../src/choreo.ts';
import { clipFloat, LOCATION_CLIPS, locationClipAt, SECRET_FLASH_CLIP, STD_CLIP_INSTANCES, stdActor, stdClipInstances } from '../src/constructed/actors.ts';
import { CN_MS } from '../src/constructed/choreo.ts';
import { AJAR, DOORS_MS, LockFold } from '../src/constructed/locks.ts';
import { GRYPHON_ANIMATOR } from '../src/constructed/gryphon.ts';
import { SIGIL_CLIP_FILE } from '../src/constructed/sigil.ts';
import { stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import type { Obj } from '../src/model.ts';
import type { ActorContext } from '../src/render/actors.ts';
import { Digits, type BmFont } from '../src/render/numbers.ts';
import type { Clip } from '../src/screens/clips.ts';
import { IDS, locksFile } from './locks-game.ts';

function game(playDetails: boolean): CnReplay {
  const r = parseReplay(locksFile(playDetails));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return r.replay;
}

const look = stdLook({ EX1_295: { type: 'SPELL', cardClass: 'MAGE', mechanics: ['SECRET'] }, HERO_08: { type: 'HERO', cardClass: 'MAGE' }, HERO_05: { type: 'HERO', cardClass: 'HUNTER' } });
const scenes = (playDetails: boolean): ConstructedScenes => new ConstructedScenes(game(playDetails), undefined, look);
const obj = (s: ConstructedScenes, i: number, id: number): Obj | undefined => s.snapshot(i).objects[`c${String(id)}`];
/** Steps where the card is shut or sheathed (1), its doors ajar (a), of those where it lies on the table. */
const shut = (s: ConstructedScenes, id: number): string => Array.from({ length: s.count }, (_, i) => {
  const o = obj(s, i, id);
  return !o || o.kind === 'hand' ? '.' : o.used && o.sheath === 1 ? '1' : !o.used && o.sheath === 0 ? '0' : !o.used && o.sheath === AJAR ? 'a' : '?';
}).join('');

describe('the state by the file\'s tags', () => {
  it('a secret by EXHAUSTED, held by SECRET_LOCKED; a location by its cooldown; a card back by its side\'s turn', () => {
    const s = scenes(true);
    expect(s.replay.steps.map((x) => x.frame.kind).join(' ')).toBe('Start TurnStart Play Play Use TurnStart Play Play TurnStart HeroPower TurnStart TurnStart HeroPower End');
    expect(shut(s, IDS.secret)).toBe('..110000100011');
    expect(shut(s, IDS.location)).toBe('...01111a00000');
    expect(shut(s, IDS.theirLocation)).toBe('.......111aaaa');
    expect(shut(s, IDS.theirSecret)).toBe('......11001000');
  });

  it('without `playDetails` the older rule: a secret in its side\'s turn, a location shut, then ajar in that side\'s next', () => {
    const s = scenes(false);
    expect(s.contexts.every((c) => c.sheathed === undefined)).toBe(true);
    expect(shut(s, IDS.secret)).toBe('..111000110111');
    expect(shut(s, IDS.location)).toBe('...01111aaa000');
    expect(shut(s, IDS.theirLocation)).toBe('.......0000000');
    expect(shut(s, IDS.theirSecret)).toBe('......11001000');
  });

  it('a secret shown locked has no sheath; an E line replaces the tags; a card off the table is forgotten', () => {
    const f = new LockFold();
    const show = (id: number, zone: string, type: string, tags: Record<string, number>): Parameters<LockFold['step']>[0][number] =>
      ({ kind: 'show', id, side: 'L', zone, position: 1, cardId: 'X', type, tags });
    expect([...f.step([show(1, 'SECRET', 'SPELL', { EXHAUSTED: 1, SECRET_LOCKED: 1 })]).sheathed]).toEqual([]);
    expect([...f.step([{ kind: 'tag', id: 1, tag: 'SECRET_LOCKED', value: 0 }]).sheathed]).toEqual([1]);
    expect([...f.step([show(1, 'SECRET', 'SPELL', {})]).sheathed]).toEqual([]);
    expect([...f.step([show(2, 'PLAY', 'LOCATION', { LOCATION_ACTION_COOLDOWN: 1 }), show(3, 'PLAY', 'MINION', { LOCATION_ACTION_COOLDOWN: 1 })]).cooling]).toEqual([2]);
    expect([...f.step([show(2, 'HAND', 'LOCATION', { LOCATION_ACTION_COOLDOWN: 1 })]).cooling]).toEqual([]);
    expect([...f.step([{ kind: 'tag', id: 2, tag: 'LOCATION_ACTION_COOLDOWN', value: 1 }]).cooling]).toEqual([]);
  });

  it('asked in any order, each step has the state playing gives it', () => {
    const played = scenes(true), sought = scenes(true);
    const back = Array.from({ length: sought.count }, (_, i) => sought.count - 1 - i).map((i) => sought.snapshot(i)).reverse();
    for (let i = 0; i < played.count; i++) {
      const tl = played.timeline(i);
      const end = sceneAt(tl, tl.duration);
      for (const id of Object.values(IDS)) expect(end.objects[`c${String(id)}`], `step ${String(i)} card ${String(id)}`).toEqual(back[i]?.objects[`c${String(id)}`]);
    }
  });
});

describe('the clips at the change', () => {
  const s = scenes(true);
  const sheath = (i: number, id: number): object | undefined => s.timeline(i).tracks.find((t) => t.key === `c${String(id)}` && t.prop === 'sheath');

  it('doors shut at the use\'s impact, ajar as their side\'s turn comes, open where the cooldown ends', () => {
    expect(sheath(4, IDS.location)).toMatchObject({ start: CN_MS.power, dur: CN_MS.locationClose, from: 0, to: 1 });
    expect(sheath(8, IDS.location)).toMatchObject({ start: 0, from: 1, to: AJAR });
    expect((sheath(8, IDS.location) as { dur: number }).dur).toBeCloseTo(DOORS_MS.ajar, 6);
    expect(sheath(9, IDS.location)).toMatchObject({ dur: DOORS_MS.open, from: AJAR, to: 0 });
    for (const i of [5, 6, 7, 10, 11, 12]) expect(sheath(i, IDS.location), String(i)).toBeUndefined();
  });

  it('a secret sheathed as its turn starts, unsheathed at the end of the turn\'s last step', () => {
    expect(sheath(8, IDS.secret)).toMatchObject({ start: 0, dur: CN_MS.secretSheathOn, from: 0, to: 1 });
    const off = s.timeline(4).tracks.find((t) => t.key === `c${String(IDS.secret)}` && t.prop === 'sheath');
    expect(off).toMatchObject({ dur: CN_MS.secretSheathOff, from: 1, to: 0 });
    expect(off?.start).toBeGreaterThanOrEqual(CN_MS.power + CN_MS.locationClose);
    expect(s.timeline(4).duration).toBeGreaterThanOrEqual((off?.start ?? 0) + CN_MS.secretSheathOff);
  });

  it('nothing moves while the secret is locked', () => {
    for (const i of [10, 11]) expect(sheath(i, IDS.secret), String(i)).toBeUndefined();
    expect(sheath(12, IDS.secret)).toMatchObject({ from: 0, to: 1 });
  });

  it('without the clips a cooling location has nothing to play', () => {
    expect(locationClipAt(undefined, true, 1)).toBeNull();
  });

  it('a new secret\'s rune follows its birth', () => {
    const tracks = s.timeline(2).tracks.filter((t) => t.key === `c${String(IDS.secret)}` && t.prop === 'hurt' && t.dur > 0);
    const birth = s.timeline(2).tracks.find((t) => t.key === `c${String(IDS.secret)}` && t.prop === 'summon' && t.dur > 0);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({ start: (birth?.start ?? 0) + CN_MS.secretBirth, dur: CN_MS.secretRune, from: 1, to: 0 });
  });

  it('the "?" on a secret: at its text once born, none on a template without the text or an atlas without the glyph', () => {
    const tex = new THREE.Texture();
    const at = new THREE.Matrix4().makeTranslation(0.002, 0.1058, -0.01);
    const label = { at, em: 0.3705, box: [0.5, 0.35] as const, fit: false, look: STAT_LOOK };
    const draw = (chars: string, look: 'mage' | 'wanderer', o: Partial<Obj> = {}): THREE.Mesh | undefined => {
      const glyphs: BmFont['glyphs'] = new Map(Array.from(chars, (c) => [c, { x: 0, y: 0, w: 32, h: 48, xo: 0, yo: 0, adv: 32 }]));
      const ctx: ActorContext = {
        kit: {
          boards: { tavern: [], combat: [] }, ensure: () => Promise.resolve(),
          templates: { 'std:secret:mage': { parts: [], anchors: {}, label }, 'std:secret:wanderer': { parts: [], anchors: {} } },
        },
        tex: () => tex, digits: new Digits({ lineHeight: 80, base: 64, scaleW: 64, scaleH: 64, size: 64, glyphs }, tex),
        lang: 'en', partnerWord: '', art: () => tex, render: () => tex, image: () => null, goldenOf: (id) => id,
      };
      const a = stdActor('secret', ctx), secret = obj(s, 3, IDS.secret);
      if (!a || !secret) throw new Error('no secret');
      a.apply({ ...secret, look: `std:secret:${look}`, ...o });
      const found: THREE.Mesh[] = [];
      a.root.traverse((m) => { if (m instanceof THREE.Mesh && m.renderOrder === 4_000_000) found.push(m as THREE.Mesh); });
      return found[0];
    };
    const mark = draw('0?', 'mage');
    expect(mark?.visible).toBe(true);
    expect(mark?.matrix.toArray()).toEqual(at.toArray());
    mark?.geometry.computeBoundingBox();
    expect(mark?.geometry.boundingBox?.max.y).toBeCloseTo(0.3705 * 48 / 64 / 2, 5);
    expect(draw('0?', 'mage', { summon: 0.4 })?.visible).toBe(false);
    expect(draw('0', 'mage')).toBeUndefined();
    expect(draw('0?', 'wanderer')).toBeUndefined();
  });
});

const PACK = process.env.HP_ASSETS_DIR;
describe.skipIf(PACK === undefined || !existsSync(join(PACK, 'current.json')))('the pack\'s doors, flash and rune', () => {
  const root = PACK ?? '.';
  const build = (): string => (JSON.parse(readFileSync(join(root, 'current.json'), 'utf8')) as { build: string }).build;
  const clipsOf = (instance: string): Map<string, Clip> => {
    const doc = JSON.parse(readFileSync(join(root, build(), 'scene', 'clips', `${instance}.json`), 'utf8')) as { clips: Record<string, Clip> };
    return new Map(Object.values(doc.clips).map((c) => [c.name, c]));
  };
  const L = 'RootObject/Card_InPlay_Ally/Location_InPlay';
  const closed = `${L}/SL_DoorClosed_Pivot /SL_DoorClosed_Location_InPlay_Mesh`;
  const open = `${L}/SL_DoorOpen_Pivot /SL_DoorOpen_Location_InPlay_Mesh`;

  it('the doors\' clips: shut at the end of one, gone at the end of the others, in the choreography\'s time', () => {
    const clips = clipsOf('actors.std.location');
    const get = (n: string): Clip | undefined => clips.get(n);
    const len = (n: string): number => clips.get(n)?.length ?? 0;
    expect(len(LOCATION_CLIPS.close) * 1000).toBeCloseTo(CN_MS.locationClose, -1);
    expect((len(LOCATION_CLIPS.ajar) + len(LOCATION_CLIPS.open)) * 1000).toBeCloseTo(CN_MS.locationOpen, -1);
    expect(len(LOCATION_CLIPS.ajar) * 1000).toBeCloseTo(DOORS_MS.ajar, -1);
    // At rest ajar: the open pair at the start of its opening, where it sways.
    expect(locationClipAt(get, false, AJAR)).toEqual({ clip: get(LOCATION_CLIPS.open), t: 0 });
    expect(len(LOCATION_CLIPS.idle)).toBe(6);
    const on = (used: boolean, sheath: number, path: string): boolean => {
      const at = locationClipAt(get, used, sheath);
      return at !== null && (clipFloat(at.clip, path, 'm_Enabled', at.t) ?? 0) >= 0.5;
    };
    expect([on(true, 1, closed), on(true, 1, open)]).toEqual([true, false]);
    expect([on(false, 0, closed), on(false, 0, open)]).toEqual([false, false]);
    // Opening: the shut pair, then the ajar one; closing starts with the open pair.
    expect([on(false, 0.95, closed), on(false, 0.95, open)]).toEqual([true, false]);
    expect([on(false, 0.6, closed), on(false, 0.6, open)]).toEqual([false, true]);
    expect([on(true, 0.1, closed), on(true, 0.1, open)]).toEqual([false, true]);
  });

  it('the flash and both runes are in the instances every replay loads, the doors\' only with a location', () => {
    const names = STD_CLIP_INSTANCES.flatMap((i) => [...clipsOf(i).keys()]);
    expect(names).toEqual(expect.arrayContaining([SECRET_FLASH_CLIP, 'Secret_Runes', 'Secret_Runes_Hunter']));
    for (const n of ['Secret_Runes', 'Secret_Runes_Hunter']) {
      const c = STD_CLIP_INSTANCES.map((i) => clipsOf(i).get(n)).find((x) => x !== undefined);
      expect((c?.length ?? 0) * 1000).toBeCloseTo(CN_MS.secretRune, -1);
    }
    expect(stdClipInstances(game(true))).toContain('actors.std.location');
    expect(stdClipInstances({ steps: game(true).steps.slice(0, 2) })).toEqual([...STD_CLIP_INSTANCES, GRYPHON_ANIMATOR]);
    // A face-up secret may be a sigil: its birth's clip.
    expect(stdClipInstances({ steps: game(true).steps.slice(0, 3) })).toEqual([...STD_CLIP_INSTANCES, GRYPHON_ANIMATOR, SIGIL_CLIP_FILE]);
  });
});
