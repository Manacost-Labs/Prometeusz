// The standard table's objects as the client's prefabs and clips have them (S2 of docs/fidelity.md).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { DECK_CLIPS, deckGlowAt } from '../src/constructed/actors.ts';
import { overrideShift } from '../src/render/section.ts';
import { BUTTON_CLIPS, buttonPose, greenGlow } from '../src/constructed/button.ts';
import { crystalOf, OBJECT_MS, packRack, unpackRack } from '../src/constructed/objects.ts';
import { BOARD_LOOPS, LiveBoard } from '../src/constructed/live-board.ts';
import { gemLight, RACK_CLIPS } from '../src/constructed/rack.ts';
import { eliteNode } from '../src/constructed/recipes.ts';
import { cardLook, readLook, STD_KEYS, stdLook } from '../src/constructed/standard.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { CN_MS } from '../src/constructed/times.ts';
import type { Obj } from '../src/model.ts';
import { DUAL_CLASS, makeMaterial, type MatDef } from '../src/render/materials.ts';
import type { Clip } from '../src/screens/clips.ts';
import type { SecInstance, SecScene } from '../src/render/section.ts';

describe('a card\'s own parts', () => {
  it('the dragon of a legendary, by its node in every prefab; nothing else', () => {
    for (const path of [
      'Card_Play_Weapon/RootObject/Unique_Weapon_Dragon', 'Card_Play_Location/RootObject/Unique_Ally_Dragon/Mesh',
      'Card_Hand_Ability/RootObject/InHand_Ability_Unique_Dragon', 'Card_Hand_Ability/RootObject/InHand_Ability_Unique_Dragon_Premium',
      'Card_Hand_Hero/RootObject/HeroCard_InHand_EliteDragon (1)',
    ]) expect(eliteNode(path), path).toBe(true);
    for (const path of ['Card_Play_Weapon/RootObject/Mesh', 'Card_Play_Weapon/RootObject/AttackObject/Weapon_Attack_mesh', 'Card/Unique_Ally_Dragonfly']) {
      expect(eliteNode(path), path).toBe(false);
    }
  });

  it('a node goes from the prefab\'s place to its override for the screen, with what is under it', () => {
    const at = (path: string, parent: number, p: number[], s: number[]) => ({ path, parent, p, r: [0, 0, 0, 1], s, active: true });
    const xyz = (x: number, y: number, z: number) => ({ x, y, z });
    const weapon = {
      transforms: [at('W', -1, [0, 0, 0], [2, 2, 2]), at('W/AttackObject', 0, [-0.6, 0.4, -0.45], [1.5, 1.5, 1.5]), at('W/AttackObject/Text', 1, [1, 0, 0], [1, 1, 1])],
      nodes: [],
      behaviours: [{
        class: 'TransformOverride', path: 'W/AttackObject',
        fields: {
          m_screenCategory: [4, 1], m_localPosition: [xyz(-0.538, 0.202, -0.385), xyz(-0.6, 0.4, -0.45)],
          m_localScale: [xyz(1, 1, 1), xyz(1.5, 1.5, 1.5)], m_localRotation: [{ ...xyz(0, 0, 0), w: 1 }, { ...xyz(0, 0, 0), w: 1 }],
        },
      }],
    } as unknown as SecInstance;
    const section = { actors: { 'std.weapon': weapon } } as unknown as SecScene;
    // The section leaves the root out: the word one unit to the right of the prefab's sword.
    const word = new THREE.Vector3(-0.6 + 1.5, 0.4, -0.45);
    const pc = overrideShift(section, 'std.weapon', '/AttackObject', false);
    const moved = word.clone().applyMatrix4(pc ?? new THREE.Matrix4());
    expect(moved.toArray().map((v) => Number(v.toFixed(3)))).toEqual([0.462, 0.202, -0.385]);
    const phone = overrideShift(section, 'std.weapon', '/AttackObject', true);
    expect(word.clone().applyMatrix4(phone ?? new THREE.Matrix4()).distanceTo(word)).toBeLessThan(1e-6);
    expect(overrideShift(section, 'std.weapon', '/HealthObject', false)).toBeNull();
    expect(overrideShift(null, 'std.weapon', '/AttackObject', false)).toBeNull();
  });
});

// A made-up game: our turn spends its crystals until nothing is left to do, owes two, uses a location; the next one
// draws the deck's last card with two crystals locked; the one after it unlocks them, draws from the empty deck.
const EVENTS = [
  'T 0 L 0',
  'E 1 L PLAY 0 HERO_01 HERO HEALTH=30',
  'E 2 L PLAY 0 HERO_01bp HERO_POWER COST=2',
  'E 3 O PLAY 0 HERO_09 HERO HEALTH=30',
  'E 4 O PLAY 0 HERO_09bp HERO_POWER COST=2',
  'D L 1',
  'D O 14',
  'E 10 L HAND 1 BE_250 SPELL COST=5',
  'E 14 L HAND 2 CORE_CS2_029 SPELL COST=4',
  'E 22 L PLAY 1 REV_990 LOCATION COST=3 HEALTH=3',
  'V L RESOURCES 10',
  'V O RESOURCES 10',
  'S MAIN_READY',
  'T 1 L 0',
  'S MAIN_READY',
  'B',
  'V L RESOURCES_USED 4',
  'E 14 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4',
  'P 14 3',
  'V 3 DAMAGE 6',
  'V L OVERLOAD_OWED 2',
  'B',
  'U 22 3',
  'V 22 LOCATION_ACTION_COOLDOWN 1',
  'B',
  'V L RESOURCES_USED 6',
  'U 2 -',
  'V 1 ARMOR 2',
  'T 2 O 30',
  'S MAIN_READY',
  'T 3 L 60',
  'D L 0',
  'E 15 L HAND 2 CORE_CS2_029 SPELL COST=4',
  'V L OVERLOAD_OWED 0',
  'V L OVERLOAD_LOCKED 2',
  'V L RESOURCES_USED 2',
  'S MAIN_READY',
  'B',
  'V L RESOURCES_USED 6',
  'E 15 L GRAVEYARD 0 CORE_CS2_029 SPELL COST=4',
  'P 15 3',
  'V 3 DAMAGE 12',
  'T 4 O 90',
  'S MAIN_READY',
  'T 5 L 120',
  'V L OVERLOAD_LOCKED 0',
  'V L RESOURCES_USED 0',
  'V 22 LOCATION_ACTION_COOLDOWN 0',
  'V L FATIGUE 1',
  'V 1 ARMOR 1',
  'S MAIN_READY',
  'T 6 O 150',
  'S MAIN_READY',
  'R WON',
];

const CARDS = stdLook({
  HERO_01bp: { type: 'HERO_POWER', cost: 2 }, CORE_CS2_029: { type: 'SPELL', cost: 4 }, BE_250: { type: 'SPELL', cost: 5 },
  EX_RUSH: { type: 'MINION', mechanics: ['RUSH'] }, EX_TRADE: { type: 'SPELL', cost: 9, mechanics: ['TRADEABLE'] },
});

function gameOf(events: readonly string[]): CnReplay {
  const head = `{"kind":"constructed","summary":{"mode":"Ranked","format":"FT_STANDARD","playDetails":true,"minionSleep":true},"truncated":false,"events":${String(events.length)}}`;
  const r = parseReplay(['HPR4', head, ...events, ''].join('\n'));
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return r.replay;
}

/** The step of a kind, the `nth` of the game. */
const stepOf = (s: ConstructedScenes, kind: string, nth = 0): number => s.replay.steps.map((x, i) => [x.frame.kind, i] as const).filter(([k]) => k === kind)[nth]?.[1] ?? -1;

describe('a card of two classes', () => {
  const book = stdLook({
    A: { type: 'MINION', cardClass: 'MAGE', classes: ['HUNTER', 'MAGE'] }, B: { type: 'SPELL', classes: ['DRUID', 'PALADIN'] },
    C: { type: 'MINION', cardClass: 'NEUTRAL', classes: ['HUNTER', 'PALADIN', 'WARRIOR'] }, D: { type: 'SPELL', cardClass: 'MAGE' },
  });
  const classes = (id: string): string[] => {
    const { cardClass, second } = readLook(cardLook({ cardId: id, type: '', cost: 1 }, book.card(id)));
    return [cardClass, second];
  };

  it('has the first of its classes on the left of its frame, whatever its own is; three classes are neutral', () => {
    expect(['A', 'B', 'C', 'D'].map(classes)).toEqual([['HUNTER', 'MAGE'], ['DRUID', 'PALADIN'], ['NEUTRAL', ''], ['MAGE', '']]);
  });

  it('is drawn with both frames, parted at `_MiddleValue`; one of one class with its own alone', () => {
    const ref = (url: string): NonNullable<MatDef['tex'][string]> => ({ url, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
    const def = (tex: MatDef['tex']): MatDef => ({ name: 'frame', shader: DUAL_CLASS, queue: -1, tex, floats: { _MiddleValue: 0.325 }, colors: {} });
    const get = (r: { url: string }): THREE.Texture => Object.assign(new THREE.Texture(), { name: r.url });
    const two = makeMaterial(def({ _MainTex: ref('a'), _SecondTex: ref('b') }), get);
    expect([two.uniforms.map?.value, two.uniforms.map2?.value].map((t) => (t as THREE.Texture).name)).toEqual(['a', 'b']);
    expect(two.uniforms.mid?.value).toBe(0.325);
    expect(two.fragmentShader).toContain('vUv.x > mid');
    expect(makeMaterial(def({ _MainTex: ref('a') }), get).fragmentShader).not.toContain('vUv.x > mid');
  });
});

describe("a Death Knight card's runes", () => {
  it('keep the shape of their picture: its alpha blends, the default program would draw a black square', () => {
    const rune = makeMaterial({
      name: 'Rune_Blood', shader: 'Hero/Unlit_Transparent', queue: -1, floats: { _Cutoff: 0.9, _LightingBlend: 0 }, colors: { _Color: [1, 1, 1, 1] },
      tex: { _MainTex: { url: 'runes', scale: [0.5, 0.5], offset: [0, 0.5], clamp: [false, false] } },
    }, () => new THREE.Texture());
    expect(rune.transparent).toBe(true);
    expect(rune.depthWrite).toBe(false);
    expect(rune.fragmentShader).toContain('t.a * uFade');
  });
});

describe('the objects over a step', () => {
  const s = new ConstructedScenes(gameOf(EVENTS), undefined, CARDS);
  const at = (i: number, t: number, key: string): Obj => sceneAt(s.timeline(i), t).objects[key] as Obj;
  const mana = STD_KEYS.mana('L');
  const power = stepOf(s, 'HeroPower');
  const turns = s.replay.steps.map((x, i) => (x.frame.kind === 'TurnStart' && !x.frame.mulligan ? i : -1)).filter((i) => i >= 0).slice(-5);
  const [theirs = -1, ours = -1, , after = -1] = turns;

  it('every step starts at the look before it and ends on its snapshot, asked in any order', () => {
    for (let i = s.count - 1; i > 0; i--) {
      const tl = s.timeline(i);
      const end = sceneAt(tl, tl.duration).objects;
      for (const key of [mana, STD_KEYS.mana('O'), STD_KEYS.endTurn, 'cn:deck:L', 'cn:deck:O', 'c22']) expect(end[key], `${String(i)} ${key}`).toEqual(s.snapshot(i).objects[key]);
      // A change of a minion's look (`looks.ts`) goes on in the step after, as do the button's flare and a lock.
      for (const t of tl.tracks) if (t.lane !== 'look' && t.lane !== 'tail') expect(t.start + t.dur, `${String(i)} ${t.key}.${t.prop}`).toBeLessThanOrEqual(tl.duration);
      // The same step played on from the one before, which may leave its crystals on their way.
      const on = s.chained(i);
      expect(sceneAt(on, on.duration).objects[mana], `${String(i)} on`).toEqual(s.snapshot(i).objects[mana]);
    }
  });

  it('the button is green once there is nothing to do, turns over pressed, and comes back yellow', () => {
    expect(s.contexts.map((c, i) => (c.idle ? i : -1)).filter((i) => i >= 0)).toEqual([power]);
    // With the power's own turn: what is left to do is known then.
    const known = s.timeline(power).tracks.find((t) => t.key === STD_KEYS.endTurn && t.prop === 'rank')?.start ?? -1;
    expect(known).toBe(CN_MS.power);
    expect(at(power, known - 1, STD_KEYS.endTurn)).toMatchObject({ rank: 0, hurt: 0 });
    expect(at(power, known, STD_KEYS.endTurn)).toMatchObject({ rank: 1, used: false, hurt: 1 });
    expect(at(power, known + 300, STD_KEYS.endTurn).hurt).toBeCloseTo(0.7, 6);
    expect(at(theirs, 0, STD_KEYS.endTurn)).toMatchObject({ rank: 1, used: true, usedTurn: 0 });
    expect(at(theirs, 350, STD_KEYS.endTurn)).toMatchObject({ rank: 1, usedTurn: 0.5 });
    expect(at(theirs, OBJECT_MS.press + OBJECT_MS.away, STD_KEYS.endTurn)).toMatchObject({ rank: 0, usedTurn: 1 });
    expect(at(ours, 250, STD_KEYS.endTurn)).toMatchObject({ used: false, usedTurn: 0.5, rank: 0 });
  });

  it('what is left to do: a card to trade, a rushing minion with a target, a hero with a weapon', () => {
    const idle = (extra: readonly string[]): boolean | undefined => {
      const list = EVENTS.slice(0, EVENTS.indexOf('S MAIN_READY'));
      const made = new ConstructedScenes(gameOf([...list, ...extra, ...EVENTS.slice(list.length)]), undefined, CARDS);
      return made.contexts[stepOf(made, 'HeroPower')]?.idle;
    };
    expect(idle([])).toBe(true);
    expect(idle(['E 40 L HAND 5 EX_TRADE SPELL COST=9'])).toBe(false);
    expect(idle(['E 41 L PLAY 0 EX_W WEAPON ATK=3 HEALTH=2'])).toBe(false);
    expect(idle(['E 42 L PLAY 2 EX_RUSH MINION ATK=0 HEALTH=2'])).toBe(true);
    expect(idle(['E 42 L PLAY 2 EX_M MINION ATK=2 HEALTH=2 NUM_TURNS_IN_PLAY=1'])).toBe(false);
    expect(idle(['E 42 L PLAY 2 EX_M MINION ATK=2 HEALTH=2 NUM_TURNS_IN_PLAY=1 FROZEN=1'])).toBe(true);
  });

  it('a card\'s mana is gone as it is played; the rack keeps its old look while it turns', () => {
    const play = stepOf(s, 'Play');
    const o = at(play, 100, mana);
    expect(o).toMatchObject({ attack: 6, health: 10, tier: 2 });
    expect(unpackRack(o.rank)).toEqual({ total: 10, available: 10, locked: 0, owed: 0 });
    expect(o.usedTurn).toBeCloseTo(100 / OBJECT_MS.rack, 6);
    expect(unpackRack(at(ours, 0, mana).rank)).toEqual({ total: 10, available: 4, locked: 0, owed: 2 });
    expect(unpackRack(at(after, 0, mana).rank)).toMatchObject({ locked: 2 });
    expect(unpackRack(packRack({ total: 7, available: 10, locked: 3, owed: 5 }))).toEqual({ total: 7, available: 10, locked: 3, owed: 5 });
    expect(crystalOf({ total: 10, available: 6, locked: 2, owed: 1 }, 0, 9)).toEqual({ on: true, kind: 'red', spent: false, locked: true, owed: true });
    expect(crystalOf({ total: 4, available: 4, locked: 0, owed: 0 }, 0, 4)).toMatchObject({ on: false, spent: false, locked: false });
  });

  it('a deck glows once empty and flares at a failed draw', () => {
    const drawn = s.timeline(ours).tracks.find((t) => t.key === 'cn:deck:L' && t.prop === 'attack')?.start ?? -1;
    expect(at(ours, drawn - 1, 'cn:deck:L').usedTurn).toBe(1);
    expect(at(ours, drawn + OBJECT_MS.glow / 2, 'cn:deck:L')).toMatchObject({ attack: 0, usedTurn: 0.5 });
    expect(at(after, 0, 'cn:deck:L').hurt).toBe(1);
    expect(deckGlowAt(false, 1, 0)).toBeNull();
    expect(deckGlowAt(true, 0.5, 0)).toEqual({ clip: DECK_CLIPS.birth, t: 0.5415 });
    expect(deckGlowAt(false, 0, 0)).toEqual({ clip: DECK_CLIPS.death, t: 0 });
    expect(deckGlowAt(true, 1, 0.25)).toEqual({ clip: DECK_CLIPS.flare, t: 0.375 });
    expect(deckGlowAt(true, 1, 0)).toMatchObject({ clip: DECK_CLIPS.idle });
  });

  it('without the clips the button and the crystals stand in their end poses', () => {
    const up = (used: boolean, turn: number): number => buttonPose(undefined, used, turn, new THREE.Matrix4()).elements[5];
    expect([up(false, 0.2), up(true, 0.2)]).toEqual([1, -1]);
    expect(gemLight(undefined, 0.2)).toBeNull();
    expect(greenGlow(undefined, 0.5)).toBe(1);
  });
});

describe('the table\'s bent meshes', () => {
  const [flag = ''] = Object.keys(BOARD_LOOPS).filter((n) => n.endsWith('STW_Flag'));
  const t = (path: string, parent: number, p: number[]): { path: string; parent: number; p: number[]; r: number[]; s: number[] } => ({ path, parent, p, r: [0, 0, 0, 1], s: [1, 1, 1] });
  const turned: Clip = { name: 'STW_FlagIdleWind', length: 2, curves: [{ path: 'a/b', prop: 'rotation', keys: [
    { t: 0, v: [0, 0, 0, 1], in: [0, 0, 0, 0], out: [0, 0, 0, 0] }, { t: 1, v: [0, 0, Math.SQRT1_2, Math.SQRT1_2], in: [0, 0, 0, 0], out: [0, 0, 0, 0] },
    { t: 2, v: [0, 0, 0, 1], in: [0, 0, 0, 0], out: [0, 0, 0, 0] }] }] };
  // Bone `a` at (10, 0, 0), bone `b` one below it; the vertices hang at 0, -1 and -2 of `a`: on `a`, halfway, on `b`.
  const inst = {
    // Things that stand still lie among them in the pack: the frame leaves them out, the bones keep their places.
    transforms: [t('STW/Rock', -1, [5, 5, 5]), t(flag, -1, [10, 0, 0]), t(`${flag}/a`, 1, [0, 0, 0]), t('STW/Rock/Moss', 0, [1, 0, 0]), t(`${flag}/a/b`, 2, [0, -1, 0])],
    nodes: [{ path: `${flag}/a`, t: 2, mesh: 'm', mats: [], m: [], visible: true, bones: [2, 4] }],
  };
  const skin = {
    bind: [new THREE.Matrix4().toArray(), new THREE.Matrix4().makeTranslation(0, 1, 0).toArray()],
    joints: [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], weights: [1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0],
  };
  const made = (bones: boolean): { mesh: THREE.Mesh; live: LiveBoard } => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, -1, 0, 0, -2, 0]), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 0]), 3));
    const mesh = new THREE.Mesh(geometry);
    mesh.name = `${flag}/a`;
    const group = new THREE.Group().add(mesh);
    return { mesh, live: new LiveBoard(group, inst, () => (bones ? skin : undefined), () => turned) };
  };
  const at = (mesh: THREE.Mesh, name = 'position'): number[] => Array.from(mesh.geometry.getAttribute(name).array, (v) => Math.round(v * 1000) / 1000 + 0);

  it('hang from their bones and go with the clip, round and round', () => {
    const { mesh, live } = made(true);
    live.update(0);
    expect(at(mesh)).toEqual([10, 0, 0, 10, -1, 0, 10, -2, 0]);
    live.update(1);
    expect(at(mesh)).toEqual([10, 0, 0, 10, -1, 0, 11, -1, 0]);
    expect(at(mesh, 'normal').slice(6)).toEqual([0, 1, 0]);
    live.update(4);
    expect(at(mesh)).toEqual([10, 0, 0, 10, -1, 0, 10, -2, 0]);
  });

  it('without the bones in the pack they are left alone', () => {
    const { mesh, live } = made(false);
    live.update(1);
    expect(at(mesh)).toEqual([0, 0, 0, 0, -1, 0, 0, -2, 0]);
  });
});

const PACK = process.env.HP_ASSETS_DIR;
describe.skipIf(PACK === undefined || !existsSync(join(PACK, 'current.json')))('the pack\'s clips of the objects', () => {
  const root = PACK ?? '.';
  const clipsOf = (instance: string): Map<string, Clip> => {
    const { build } = JSON.parse(readFileSync(join(root, 'current.json'), 'utf8')) as { build: string };
    const doc = JSON.parse(readFileSync(join(root, build, 'scene', 'clips', `${instance}.json`), 'utf8')) as { clips: Record<string, Clip> };
    return new Map(Object.values(doc.clips).map((c) => [c.name, c]));
  };
  const ms = (clips: Map<string, Clip>, name: string): number => (clips.get(name)?.length ?? 0) * 1000;

  it('are as long as their tracks', () => {
    const button = clipsOf('actors.end.turn.button'), lock = clipsOf('actors.std.mana.lock'), board = clipsOf('boards.standard');
    expect([ms(button, BUTTON_CLIPS.press), ms(button, BUTTON_CLIPS.away), ms(button, BUTTON_CLIPS.back), ms(button, BUTTON_CLIPS.green)].map(Math.round))
      .toEqual([OBJECT_MS.press, OBJECT_MS.away, OBJECT_MS.back, OBJECT_MS.green]);
    expect(Math.max(ms(lock, RACK_CLIPS.close), ms(lock, RACK_CLIPS.echo), ms(lock, RACK_CLIPS.open) + 400)).toBeCloseTo(OBJECT_MS.rack, -1);
    for (const n of [DECK_CLIPS.birth, DECK_CLIPS.death]) expect(ms(board, n)).toBeCloseTo(OBJECT_MS.glow, -1);
    expect(ms(board, DECK_CLIPS.flare)).toBeCloseTo(OBJECT_MS.flare, -1);
  });

  it('the button lies on its grey face as the turn away ends, on ours as the other does; the glow settles', () => {
    const clips = clipsOf('actors.end.turn.button');
    const get = (n: string): Clip | undefined => clips.get(n);
    const pose = (used: boolean, turn: number): THREE.Matrix4 => buttonPose(get, used, turn, new THREE.Matrix4());
    for (const used of [true, false]) pose(used, 1).elements.forEach((v, i) => { expect(pose(used, 1 - 1e-9).elements[i]).toBeCloseTo(v, 2); });
    expect(pose(true, 0.12).elements[13]).toBeLessThan(-0.15);
    expect(greenGlow(get(BUTTON_CLIPS.green), 2 / 3)).toBeCloseTo(2.4 / 1.7, 2);
    expect(greenGlow(get(BUTTON_CLIPS.green), 1)).toBe(0);
  });

  it('a spent crystal keeps its picture dark and loses its glow; a filled one takes them back', () => {
    const clips = clipsOf('actors.std.mana');
    expect(gemLight(clips.get(RACK_CLIPS.used), 0)).toEqual({ fade: 1, glow: 1 });
    expect(gemLight(clips.get(RACK_CLIPS.used), 0.5)?.fade).toBeCloseTo(0.462745, 4);
    expect(gemLight(clips.get(RACK_CLIPS.used), 0.5)?.glow).toBe(0);
    expect(gemLight(clips.get(RACK_CLIPS.restore), 0.5)).toEqual({ fade: 1, glow: 1 });
  });
});
