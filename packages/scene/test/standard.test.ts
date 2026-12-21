// P4t: a Constructed game on P2l's table — the standard board and actors `std.*` where the client's data put them, the
// hidden information kept, the step's animation ending on its snapshot (AC10's invariant) on the synthetic game and the
// owner's games (HP_OWNER_REPLAYS), the effects of the standard game, the templates and their pieces.
import type { CnFrame } from '@hearthpulse/hpr';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseReplay, type CnReplay, type CnStep } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { deckState, cardTextRuns, costGemPosition, costTone, manaCenter, liveCardText, doorPoseInto, locationDoor, planarUv, premiumOr, SECRET_BIRTH_CLIP, SECRET_SHEATH_CLIPS, secretBirthInto, secretSheathInto, SHEATH_CLIPS, STD_CLIP_INSTANCES, type DoorPose } from '../src/constructed/actors.ts';
import { choreographConstructed, CN_MS, FATIGUE_HIT } from '../src/constructed/choreo.ts';
import type { Clip } from '../src/screens/clips.ts';
import { makeMaterial, MASK_UV2_WORLD, type MatDef, type TexRef } from '../src/render/materials.ts';
import * as THREE from 'three';
import { blank } from '../src/snapshot.ts';
import { cnFxEvents, cnNeededEffects } from '../src/constructed/fx.ts';
import { effectVisual } from '../src/constructed/play-effects.ts';
import { hasStandardBoard, standardTextFile, type StandardCards } from '../src/constructed/looks.ts';
import { handDragon, handTemplate, locationFrame, secretTemplate } from '../src/constructed/recipes.ts';
import { cardLook, readLook, secretLook, sideSpell, STD_KEYS, stdLook, stdProbes, stdTemplatesOf } from '../src/constructed/standard.ts';
import { crystalAt, manaOf } from '../src/constructed/mana.ts';
import { STD, stdHandPlace } from '../src/constructed/layout.ts';
import { ConstructedScenes, constructedContexts } from '../src/constructed/steps.ts';
import { cardPreview, drawnPreview, PREVIEW_KEY } from '../src/constructed/preview.ts';
import type { StdCardInfo, StdLook } from '../src/constructed/snapshot.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { LAST_MS } from '../src/playback.ts';
import { outline } from '../src/hit.ts';
import { neededTemplates } from '../src/scene.ts';
import { PAUSE } from '../src/timings.ts';

function constructed(text: string): CnReplay {
  const r = parseReplay(text);
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return r.replay;
}

const game = constructed(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));

/** The cards of the synthetic game as P2l's standard/cards.json has them. */
const CARDS: StandardCards = {
  HERO_08: { type: 'HERO', cardClass: 'MAGE', name: { ru: 'Джайна', en: 'Jaina' } },
  HERO_01: { type: 'HERO', cardClass: 'WARRIOR', name: { ru: 'Гаррош', en: 'Garrosh' } },
  CS2_024: { type: 'SPELL', cardClass: 'MAGE', rarity: 'FREE', cost: 2, name: { ru: 'Ледяная стрела', en: 'Frostbolt' } },
  CS2_172: { type: 'MINION', cardClass: 'NEUTRAL', rarity: 'FREE', cost: 2, name: { ru: 'Кровавый ящер', en: 'Bloodfen Raptor' } },
  EX1_116: { type: 'MINION', cardClass: 'NEUTRAL', rarity: 'LEGENDARY', elite: true, mechanics: ['CHARGE', 'BATTLECRY'], name: { ru: 'Лирой', en: 'Leeroy' } },
};
const look = stdLook(CARDS);

/** Owner's games: a stand-in of standard/cards.json from the pack when HP_ASSETS_DIR has it, else the cards above. */
function ownerLook(): StdLook {
  const pack = process.env.HP_ASSETS_DIR;
  if (pack) {
    const current = join(pack, 'current.json');
    if (existsSync(current)) {
      const build = (JSON.parse(readFileSync(current, 'utf8')) as { build: string }).build;
      const file = join(pack, build, 'standard', 'cards.json');
      if (existsSync(file)) return stdLook(JSON.parse(readFileSync(file, 'utf8')) as StandardCards);
    }
  }
  return look;
}

/** Every step ends on its snapshot, as AC10 (the fields compared exactly: positions are the same numbers). */
function invariant(replay: CnReplay, name: string, std: StdLook): number {
  const steps = new ConstructedScenes(replay, undefined, std);
  for (let i = 0; i < steps.count; i++) {
    const tl = steps.timeline(i);
    const end = sceneAt(tl, tl.duration);
    const snap = steps.snapshot(i);
    expect(Object.keys(end.objects).sort(), `${name} step ${String(i)}`).toEqual(Object.keys(snap.objects).sort());
    for (const [key, o] of Object.entries(snap.objects)) {
      const a = end.objects[key] as Obj;
      for (const p of ['x', 'y', 'z', 'scale', 'rot', 'roll', 'alpha'] as const) expect(Math.abs(a[p] - o[p]), `${name} step ${String(i)} ${key} ${p}`).toBeLessThan(1e-6);
      expect({ ...a, x: 0, y: 0, z: 0, scale: 0, rot: 0, roll: 0, alpha: 0 }, `${name} step ${String(i)} ${key}`).toEqual({ ...o, x: 0, y: 0, z: 0, scale: 0, rot: 0, roll: 0, alpha: 0 });
    }
    expect(end.board).toBe('standard');
    expect(tl.duration).toBeGreaterThan(PAUSE);
    const last = sceneAt(tl, tl.duration - LAST_MS);
    for (const key of Object.keys(snap.objects)) expect(last.objects[key], `${name} step ${String(i)} ${key}`).toBeDefined();
  }
  return steps.count;
}

describe('a card drawn under the cursor (no render in the language)', () => {
  const info: StdCardInfo = { type: 'MINION', cardClass: 'NEUTRAL', rarity: 'LEGENDARY', cost: 5, elite: true };
  const at = (x: number, z: number, over: Partial<Obj> = {}): Obj => ({ ...blank('c5', 'minion', [x, 0.2, z], 1), side: 'L', cardId: 'EX1_116', attack: 9, health: 1, attackTone: 'buffed', ...over });

  it('is drawn for what is in play and has a hand card, not for the hand, a Discover, a hero power or an unknown card', () => {
    for (const kind of ['minion', 'weapon', 'location', 'hero'] as const) expect(drawnPreview({ kind, cardId: 'A' }, info)).toBe(true);
    for (const kind of ['hand', 'choice', 'heroPower', 'secret'] as const) expect(drawnPreview({ kind, cardId: 'A' }, info)).toBe(false);
    expect(drawnPreview({ kind: 'minion', cardId: '' }, info)).toBe(false);
    expect(drawnPreview({ kind: 'minion', cardId: 'A' }, undefined)).toBe(false);
    // The hero a game starts with has no cost: it is no card of the hand.
    expect(drawnPreview({ kind: 'hero', cardId: 'HERO_01' }, look.card('HERO_01'))).toBe(false);
  });

  it('stands beside its object inside the frame, with the live numbers and its own look', () => {
    for (const [x, z] of [[-12.5, -5], [-7.75, -9], [-3, -1]] as const) {
      const o = at(x, z);
      const card = cardPreview(o, info);
      expect(card).toMatchObject({ kind: 'choice', key: PREVIEW_KEY, cardId: 'EX1_116', attack: 9, attackTone: 'buffed', alpha: 1, used: false });
      expect(readLook(card.look)).toMatchObject({ type: 'MINION', cost: 5, elite: true });
      const [l, t, r, b] = outline(card, 1920, 1080);
      expect(Math.min(l, t)).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1920);
      expect(b).toBeLessThanOrEqual(1080);
      const [ol, , or] = outline(o, 1920, 1080);
      expect(l >= or || r <= ol).toBe(true);
    }
  });

  it('a card of several classes has a frame: the neutral one', () => {
    expect(stdLook({ CATA_190h: { type: 'HERO', cost: 10 } }).card('CATA_190h')?.cardClass).toBe('NEUTRAL');
  });
});

describe('a Constructed game on P2l\'s table', () => {
  const steps = new ConstructedScenes(game, undefined, look);
  const kinds = game.steps.map(s => s.frame.kind);

  it('uses the recorded lethal fatigue damage from a legacy turn and shows zero health before knockout', () => {
    const opening = game.steps[0];
    const hero = opening?.frame.cards.find(c => c.type === 'HERO' && c.side === 'L');
    if (!opening || !hero) throw new Error('fixture has no starting hero');
    const before: CnStep = {
      frame: { ...opening.frame, cards: [{ ...hero, health: 5 }], players: { ...opening.frame.players, L: { ...opening.frame.players.L, deck: 0 } } },
      changes: [{ kind: 'deck', side: 'L', count: 0 }],
    };
    const lethal: CnStep = {
      frame: { ...before.frame, kind: 'TurnStart', active: 'L', playerTurn: 8, cards: [{ ...hero, health: -1, dying: true }] },
      changes: [{ kind: 'tag', id: hero.id, tag: 'DAMAGE', value: 31 }, { kind: 'die', id: hero.id }],
    };
    const scenes = new ConstructedScenes({ ...game, steps: [before, lethal] }, undefined, look);
    const tl = scenes.timeline(1);
    expect(tl.next.objects[STD_KEYS.fatigue]?.tier).toBe(6);
    const key = `c${String(hero.id)}`;
    expect(sceneAt(tl, FATIGUE_HIT - 1).objects[key]?.health).toBe(5);
    expect(sceneAt(tl, FATIGUE_HIT + 1).objects[key]).toMatchObject({ health: 0, splatValue: 6, alpha: 1 });
    expect(sceneAt(tl, tl.duration).objects[key]).toBeUndefined();
    expect(constructedContexts([{ ...before, changes: [] }, lethal], undefined, look)[1]?.fatigue).toBeUndefined();
  });

  it('animates consecutive recorded fatigue draws, including a draw during a card play', () => {
    const start = game.steps[0];
    if (!start) throw new Error('fixture has no start');
    const draw = (value: number): CnStep => ({
      frame: { ...start.frame, kind: 'Play' },
      changes: [{ kind: 'player', side: 'O', tag: 'FATIGUE', value }],
    });
    const scenes = new ConstructedScenes({ ...game, steps: [start, draw(3), draw(4), draw(4)] }, undefined, look);
    for (const [i, value] of [[1, 3], [2, 4]] as const) {
      expect(scenes.contexts[i]?.fatigue).toEqual({ side: 'O', n: value });
      expect(cnFxEvents(scenes.timeline(i), draw(value), i).find(e => e.effect === 'std.fatigue.death')).toBeDefined();
    }
    expect(scenes.contexts[3]?.fatigue).toBeUndefined();
  });

  it('covers the printed cost on a discounted BE_017 and on shorter premium renders', () => {
    const [x, z] = costGemPosition(360, 546);
    expect(x).toBeCloseTo(-0.645);
    expect(z).toBeCloseTo(0.836);
    expect(costGemPosition(512, 725)[1]).toBeCloseTo(1.01);
    expect(costGemPosition(512, 715)[1]).toBeCloseTo(0.873);
  });

  it('centres both halves of a mana lock even with an offset pivot', () => {
    const matrix = new THREE.Matrix4().makeTranslation(0, 0, -0.56);
    const parts = [-0.1, 0.1].map(x => ({
      matrix, geometry: new THREE.BoxGeometry(0.2, 0.1, 0.4).translate(x, 0, 0.2),
    }));
    expect(manaCenter(parts)?.z).toBeCloseTo(-0.36);
    expect(manaCenter(parts)?.x).toBeCloseTo(0);
    expect(manaCenter([])).toBeNull();
  });

  it('separates temporary, spent, locked and next-turn crystals on both sides after rewind', () => {
    const player = { deck: 0, mana: 0, used: 0, locked: 0, owed: 0, spell: null };
    // A recorded Shaman turn starts at 2/4, then spends both remaining crystals on a hero power.
    expect(manaOf({ ...player, mana: 4, used: 2, locked: 2 }).available).toBe(2);
    expect(manaOf({ ...player, mana: 4, used: 4, locked: 2 }).available).toBe(0);
    const rack = manaOf({ ...player, mana: 7, locked: 1, used: 3, owed: 2 }, 1);
    expect(rack).toEqual({ total: 7, available: 4, locked: 1, temp: 1, owed: 2 });
    const gem = (i: number) => crystalAt(i, rack.total, rack.available, rack.locked, rack.temp, rack.owed);
    expect(gem(3)).toEqual({ kind: 'blue', spent: false, locked: false, owed: false });
    expect(gem(4)).toMatchObject({ kind: 'blue', spent: true, owed: false });
    expect(gem(5)).toEqual({ kind: 'temp', spent: true, locked: false, owed: true });
    expect(gem(6)).toEqual({ kind: 'red', spent: false, locked: true, owed: true });
    expect(manaOf({ ...player, mana: 11, used: 2 })).toMatchObject({ total: 10, available: 9 });
    const scene = new ConstructedScenes(game, undefined, look);
    const earlier = scene.snapshot(3);
    expect(scene.snapshot(4).objects[STD_KEYS.mana('O')]).toMatchObject({ attack: 0, health: 1 });
    expect(earlier.objects[STD_KEYS.mana('L')]).toMatchObject({ attack: 0, health: 0 });
    expect(scene.snapshot(3).objects[STD_KEYS.mana('O')]).toMatchObject({ attack: 1, health: 1 });
  });

  it('the standard board; heroes, hero powers with their cost, decks by count, mana; no Battlegrounds coins', () => {
    const s = steps.snapshot(kinds.indexOf('TurnStart'));
    expect(s.board).toBe('standard');
    expect([s.gold, s.maxGold]).toEqual([0, 0]);
    expect(s.objects.c7).toMatchObject({ kind: 'hero', side: 'L', cardId: 'HERO_08' });
    expect(s.objects.c8).toMatchObject({ kind: 'heroPower', side: 'L', roll: 0 });
    expect(s.objects['cn:deck:L']).toMatchObject({ kind: 'deck', attack: 26, x: STD.deck.L[0], z: STD.deck.L[2] });
    expect(s.objects['cn:deck:O']).toMatchObject({ kind: 'deck', side: 'O' });
    expect(s.objects[STD_KEYS.mana('O')]).toMatchObject({ kind: 'mana', side: 'O', attack: 1, health: 1 });
    expect(s.objects[STD_KEYS.endTurn]).toMatchObject({ kind: 'cnScreen' });
    expect(Object.values(s.objects).some(o => o.kind === 'counter' || o.key === 'phase:corners')).toBe(false);
  });

  it('the opponent\'s hand and secrets keep no card id; a secret takes its hero\'s class', () => {
    for (let i = 0; i < steps.count; i++) {
      for (const o of Object.values(steps.snapshot(i).objects)) {
        if (o.side === 'O' && (o.kind === 'hand' || o.kind === 'secret')) expect(o.cardId, `step ${String(i)} ${o.key}`).toBe('');
      }
    }
    expect(steps.snapshot(4).objects.c14).toMatchObject({ kind: 'secret', side: 'O', cardId: '', look: 'std:secret:wanderer' });
    expect(secretTemplate('MAGE')).toBe('std:secret:mage');
    expect(secretTemplate('DRUID')).toBe('std:secret:wanderer');
  });

  it('the mulligan: the banner, the X on a card sent back, the new card glowing', () => {
    const choose = steps.snapshot(1);
    expect(choose.objects[STD_KEYS.banner]).toMatchObject({ kind: 'cnScreen' });
    expect(choose.objects[STD_KEYS.mark(2)]).toMatchObject({ kind: 'cnScreen' });
    expect(choose.objects.c2).toMatchObject({ kind: 'choice', alpha: 1 });
    expect(steps.snapshot(2).objects.c12).toMatchObject({ kind: 'choice', used: true });
    expect(steps.snapshot(3).objects[STD_KEYS.banner]).toBeUndefined();
  });

  it('our turn: Your Turn shown and gone within the step; END TURN on our turn, the other face on theirs', () => {
    const ours = game.steps.findIndex(s => s.frame.kind === 'TurnStart' && s.frame.active === 'L');
    const tl = steps.timeline(ours);
    expect(tl.next.objects[STD_KEYS.yourTurn]).toMatchObject({ alpha: 0 });
    expect(tl.tracks.filter(t => t.key === STD_KEYS.yourTurn && t.prop === 'alpha').map(t => t.to)).toEqual([1, 0]);
    expect(steps.snapshot(ours).objects[STD_KEYS.endTurn]?.used).toBe(false);
    const theirs = game.steps.findIndex(s => s.frame.kind === 'TurnStart' && s.frame.active === 'O');
    expect(steps.snapshot(theirs).objects[STD_KEYS.endTurn]?.used).toBe(true);
    expect(steps.snapshot(theirs).objects[STD_KEYS.yourTurn]).toBeUndefined();
    // The mulligan's row stands over the button: no word on it then, and only then.
    const mulligan = game.steps.findIndex(s => s.frame.kind === 'Mulligan' && s.frame.mulligan);
    expect(mulligan).toBeGreaterThanOrEqual(0);
    expect(steps.snapshot(mulligan).objects[STD_KEYS.endTurn]?.look).toBe('covered');
    expect(steps.snapshot(ours).objects[STD_KEYS.endTurn]?.look).not.toBe('covered');
    const end = game.steps.findIndex(s => s.frame.kind === 'End');
    if (end >= 0 && steps.snapshot(end).objects[STD_KEYS.end]) expect(steps.snapshot(end).objects[STD_KEYS.endTurn]?.look).toBe('covered');
  });

  it('a hand card carries its type, class, rarity and cost; a playable one glows in our turn', () => {
    const s = steps.snapshot(kinds.indexOf('Play'));
    const hand = Object.values(s.objects).filter(o => o.kind === 'hand' && o.side === 'L');
    expect(hand.length).toBeGreaterThan(0);
    for (const o of hand) expect(readLook(o.look).type).not.toBe('');
    expect(cardLook({ cardId: 'EX1_116', type: 'MINION', cost: 2 }, look.card('EX1_116'))).toBe('MINION|NEUTRAL|LEGENDARY|2|1');
    expect(readLook('MINION|NEUTRAL|LEGENDARY|2|1')).toEqual({ type: 'MINION', cardClass: 'NEUTRAL', rarity: 'LEGENDARY', cost: 2, elite: true, baseCost: null, live: { power: 0, double: 0, heal: 0, script: 0 } });
    expect(handTemplate('LOCATION', true)).toBe('std:hand:location:premium');
    expect(handTemplate('HERO_POWER', false)).toBeNull();
  });

  it('a used hero power lies turned over until its side\'s turn', () => {
    const at = kinds.indexOf('HeroPower');
    if (at < 0) return;
    const by = game.steps[at]?.frame.by ?? 'L';
    const power = Object.values(steps.snapshot(at).objects).find(o => o.kind === 'heroPower' && o.side === by);
    expect(power).toMatchObject({ used: true, roll: 180 });
  });

  it('the end: victory or defeat with our hero, the player\'s card left out', () => {
    const end = steps.snapshot(steps.count - 1);
    const result = game.steps.at(-1)?.frame.result;
    expect(end.objects[STD_KEYS.end]).toMatchObject({ kind: 'cnScreen', cardId: 'HERO_08', look: result === 'WON' ? 'victory' : 'defeat' });
  });

  it('every step ends on its snapshot', () => {
    expect(invariant(game, 'synthetic', look)).toBe(game.steps.length);
  });

  it('the templates: the board, its actors and the warm-up\'s, no Battlegrounds table', () => {
    const want = [...neededTemplates(game, look)];
    expect(want).toEqual(expect.arrayContaining(['std:board', 'std:sockets', 'std:endTurn', 'std:hero', 'std:heroPower', 'std:deck:L', 'std:deck:O', 'std:mana', 'std:hidden', 'std:hand:minion', 'std:victory', 'minion']));
    expect(want).not.toContain('coin');
    for (const p of stdProbes()) {
      if (!effectVisual(p)) expect(stdTemplatesOf(p).length, p.key).toBeGreaterThan(0);
    }
  });

  it('the pack says whether it has the standard table and its text', () => {
    expect(hasStandardBoard({ standard: { board: 'standard' } })).toBe(true);
    expect(hasStandardBoard({ cards: 'cards.json' })).toBe(false);
    expect(standardTextFile({ standard: { text: { ru: { file: 'standard/text.ru.json' } } } }, 'ru')).toBe('standard/text.ru.json');
    expect(standardTextFile({ standard: {} }, 'en')).toBeNull();
  });

  const dir = process.env.HP_OWNER_REPLAYS;
  it.skipIf(dir === undefined)('every step of the owner\'s Constructed games on P2l\'s table ends on its snapshot', () => {
    const std = ownerLook();
    let checked = 0;
    let games = 0;
    for (const name of readdirSync(dir ?? '.').filter(n => n.endsWith('.hpr'))) {
      const bytes = readFileSync(join(dir ?? '.', name));
      const text = bytes[0] === 0x1f ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
      if (!text.split('\n', 2)[1]?.includes('"kind":"constructed"')) continue;
      const replay = constructed(text);
      checked += invariant(replay, name, std);
      // The effects of every step are worked out without error.
      const steps = new ConstructedScenes(replay, undefined, std);
      for (let i = 0; i < steps.count; i++) cnFxEvents(steps.timeline(i), replay.steps[i] as CnReplay['steps'][number], i);
      games++;
    }
    expect(games).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(0);
  }, 60_000);
});

describe('the standard game\'s pieces', () => {
  const steps0 = new ConstructedScenes(game, undefined, look);
  it('a deck shows its thickness by its count', () => {
    expect([30, 26, 25, 19, 18, 10, 9, 2, 1, 0].map(deckState)).toEqual([
      '/Deck_Full/', '/Deck_Full/', '/Deck_75/', '/Deck_75/', '/Deck_50/', '/Deck_50/', '/Deck_25/', '/Deck_25/', '_Deck_1/', null,
    ]);
  });

  it('a card\'s text as the client shows it: bold and italic runs, $N and #N as numbers, the first variant', () => {
    expect(cardTextRuns('<b>Battlecry:</b> Deal $3 damage.')).toEqual([[
      { text: 'Battlecry:', bold: true, italic: false }, { text: ' Deal 3 damage.', bold: false, italic: false },
    ]]);
    expect(cardTextRuns('[x]Restore #4 Health\nto a minion.@Restore {0}.')).toEqual([
      [{ text: 'Restore 4 Health', bold: false, italic: false }], [{ text: 'to a minion.', bold: false, italic: false }],
    ]);
    expect(cardTextRuns('<i>Flavor</i>')[0]?.[0]).toEqual({ text: 'Flavor', bold: false, italic: true });
    expect(cardTextRuns('Вы раскапываете заклинание [x]любого класса.')[0]?.map(r => r.text)).toEqual(['Вы раскапываете заклинание любого класса.']);
    expect(cardTextRuns('@[x]Осталось: {0}.')[0]?.map(r => r.text)).toEqual(['Осталось: .']);
    expect(cardTextRuns('<b>Deathrattle:</b>& Summon two.')[0]?.map(r => r.text)).toEqual(['Deathrattle:', ' Summon two.']);
  });

  it('a golden hero power, weapon or location takes the premium actor when the pack has it, else the plain one', () => {
    const has = (t: string): boolean => t !== 'std:location:premium';
    expect(premiumOr('std:heroPower', 'std:heroPower:premium', true, has)).toBe('std:heroPower:premium');
    expect(premiumOr('std:heroPower', 'std:heroPower:premium', false, has)).toBe('std:heroPower');
    expect(premiumOr('std:location', 'std:location:premium', true, has)).toBe('std:location');
    const power = stdProbes().find(o => o.kind === 'heroPower');
    expect(power).toBeDefined();
    if (!power) return;
    expect(stdTemplatesOf({ ...power, golden: true })).toEqual(['std:heroPower:premium', 'std:heroPower']);
    expect(stdTemplatesOf({ ...power, golden: false })).toEqual(['std:heroPower', 'std:heroPower']);
  });

  it('a location\'s doors: the closed ones while it cools down, the open ones while it is ready', () => {
    expect(locationDoor('Location_DoorClosed_mesh')).toBe('closed');
    expect(locationDoor('doorOpen_L')).toBe('open');
    expect(locationDoor('Portrait_mesh')).toBeNull();
  });

  it('a used location cools down until its side\'s next turn', () => {
    const players = { L: { deck: 20 }, O: { deck: 20 } };
    const step = (kind: string, extra: object): CnStep => ({ frame: { kind, players, cards: [], playerTurn: 3, ...extra }, changes: [] }) as unknown as CnStep;
    const steps = [
      step('TurnStart', { active: 'L' }),
      step('Use', { by: 'L', actor: { id: 40, side: 'L', type: 'LOCATION' } }),
      step('Use', { by: 'L', actor: { id: 41, side: 'L', type: 'MINION' } }),
      step('TurnStart', { active: 'O' }),
      step('TurnStart', { active: 'L' }),
    ];
    const cooling = constructedContexts(steps, undefined, look).map(c => [...(c.cooling ?? [])]);
    expect(cooling).toEqual([[], [40], [40], [40], []]);
    expect(constructedContexts(steps).every(c => c.cooling === undefined)).toBe(true);
  });

  it('a weapon equipped plays the pack\'s weapon summon by its side', () => {
    const s = steps0.snapshot(0);
    const weapon = (key: string, side: 'L' | 'O'): Obj => ({ ...(Object.values(s.objects)[0] as Obj), key, kind: 'weapon', side });
    const next = { ...s, objects: { ...s.objects, w1: weapon('w1', 'L'), w2: weapon('w2', 'O') } };
    const tl = { kind: 'Play', prev: s, next, tracks: [], impact: null, duration: 1000, carry: [] } as unknown as Timeline;
    const step = { frame: { kind: 'Play', actor: null, target: null, by: 'L', cards: [] }, changes: [] } as unknown as CnStep;
    const fx = cnFxEvents(tl, step, 0).map(e => `${e.effect}@${e.key}`);
    expect(fx).toEqual(expect.arrayContaining(['std.weapon.summon@w1', 'std.weapon.summon.opponent@w2']));
  });

  it('a minion asleep shows the Zzz from its landing until the turn changes; an older file has none', () => {
    const text = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8')
      .replace('"format":"FT_STANDARD"', '"format":"FT_STANDARD","minionSleep":true')
      .replace('T 3 O 60\n', 'T 3 O 60\nV 1 NUM_TURNS_IN_PLAY 1\n');
    const sleepy = constructed(text);
    const steps = new ConstructedScenes(sleepy, undefined, look);
    const zzz = sleepy.steps.map((s, i) => cnFxEvents(steps.timeline(i), s, i).filter(e => e.effect === 'std.zzz'));
    const played = sleepy.steps.findIndex(s => s.frame.kind === 'Play' && s.frame.actor?.id === 1);
    expect(played).toBeGreaterThan(0);
    expect(steps.snapshot(played).objects.c1).toMatchObject({ kind: 'minion', asleep: true });
    // It lands from the hand, then sleeps on through our turn's steps, each to its end.
    expect(zzz[played]?.map(e => [e.key, e.start])).toEqual([['c1', CN_MS.flight]]);
    expect(zzz[played]?.[0]?.stopAt).toBeCloseTo((steps.timeline(played).duration - CN_MS.flight) / 1000, 9);
    expect(zzz[played + 1]?.map(e => [e.key, e.start])).toEqual([['c1', 0]]);
    // The opponent's turn wakes it: no Zzz from then on.
    const theirs = sleepy.steps.findIndex((s, i) => i > played && s.frame.kind === 'TurnStart' && s.frame.active === 'O');
    expect(theirs).toBeGreaterThan(played + 1);
    expect(zzz.slice(played, theirs).every(list => list.some(e => e.key === 'c1'))).toBe(true);
    expect(steps.snapshot(theirs).objects.c1?.asleep).toBe(false);
    expect(zzz.slice(theirs).flat().filter(e => e.key === 'c1')).toEqual([]);
    expect(cnNeededEffects(sleepy).has('std.zzz')).toBe(true);
    // Without the header's flag nothing sleeps.
    const old = new ConstructedScenes(game, undefined, look);
    expect(game.steps.flatMap((s, i) => cnFxEvents(old.timeline(i), s, i)).some(e => e.effect === 'std.zzz')).toBe(false);
    expect(cnNeededEffects(game).has('std.zzz')).toBe(false);
  });

  it('a quest\'s progress pops up as it grows: shown, up to its size, held, down, gone', () => {
    const text = readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8')
      .replace('E 14 O SECRET 0 - -', 'E 14 O SECRET 0 ULD_326 SPELL COST=1 QUEST_PROGRESS_TOTAL=4')
      .replace('T 3 O 60\n', 'T 3 O 60\nV 14 QUEST_PROGRESS 2\n');
    const quest = constructed(text);
    const std = stdLook({ ...CARDS, ULD_326: { type: 'SPELL', cardClass: 'PALADIN', rarity: 'LEGENDARY', mechanics: ['QUEST'], name: { ru: 'Квест', en: 'Quest' } } });
    const steps = new ConstructedScenes(quest, undefined, std);
    const first = steps.snapshot(4).objects.c14;
    expect(first).toMatchObject({ kind: 'secret', look: 'std:quest', attack: 0, health: 4, splat: 0 });
    const at = quest.steps.findIndex((_, i) => steps.snapshot(i).objects.c14?.attack === 2);
    expect(at).toBeGreaterThan(4);
    const tl = steps.timeline(at);
    const { grow, hold, shrink } = CN_MS.questProgress;
    const start = tl.tracks.find(t => t.key === 'c14' && t.prop === 'splat')?.start ?? -1;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(sceneAt(tl, start + grow).objects.c14).toMatchObject({ attack: 2, health: 4, splat: 1 });
    expect(sceneAt(tl, start + grow).objects.c14?.hurt).toBeCloseTo(0, 9);
    expect(sceneAt(tl, start + grow + hold + shrink / 2).objects.c14?.hurt).toBeCloseTo(-(0.5 ** 3), 9);
    expect(tl.duration).toBeGreaterThanOrEqual(start + grow + hold + shrink);
    // The step ends on its snapshot: the number gone again.
    expect(sceneAt(tl, tl.duration).objects.c14).toMatchObject({ splat: 0, hurt: 0 });
    expect(steps.snapshot(at).objects.c14).toMatchObject({ splat: 0, hurt: 0 });
  });

  it('the effects: cards into and out of the hand, a new crystal, a secret revealed, deaths', () => {
    const steps = new ConstructedScenes(game, undefined, look);
    const all = game.steps.flatMap((s, i) => cnFxEvents(steps.timeline(i), s, i).map(e => e.effect));
    expect(all).toEqual(expect.arrayContaining(['std.hand.summon', 'std.mana.spawn', 'death']));
    expect(all.some(e => e.startsWith('std.hand.out') || e.startsWith('std.hidden.out'))).toBe(true);
    const want = cnNeededEffects(game);
    for (const e of all) expect(want.has(e), e).toBe(true);
  });
});

describe('the weapon\'s sheath doors', () => {
  // The client's clips in short (clips.json 37.2: `HeroWeapon_Sheathe` 0.7 s, `HeroWeapon_UnSheathe` 0.333 s).
  const close: Clip = {
    name: SHEATH_CLIPS.close, length: 0.7, curves: [
      { path: 'WeaponSheatheDoor1_mesh', prop: 'rotation', keys: [{ t: 0, v: [0, 0.7071, 0, 0.7071] }, { t: 0.25, v: [0, 0, 0, 1] }] },
      { path: 'WeaponSheatheDoor1_mesh', prop: 'euler', keys: [{ t: 0, v: [0, 90, 0] }, { t: 0.5, v: [0, 0, 0] }, { t: 0.7, v: [0, 0, 0] }] },
      { path: 'WeaponSheatheDoor1_mesh', prop: 'float', attr: 'm_Enabled', keys: [{ t: 0, v: [1] }, { t: 0.7, v: [1] }] },
    ],
  };
  const open: Clip = {
    name: SHEATH_CLIPS.open, length: 0.333, curves: [
      { path: 'WeaponSheatheDoor1_mesh', prop: 'euler', keys: [{ t: 0, v: [0, 0, 0] }, { t: 0.333, v: [0, 90, 0] }] },
      { path: 'WeaponSheatheDoor1_mesh', prop: 'float', attr: 'm_Enabled', keys: [{ t: 0, v: [1] }, { t: 0.333, v: [0] }] },
    ],
  };
  const pose = (): DoorPose => ({ r: [0, 0, 0, 1], on: false });
  const yaw = (p: DoorPose): number => (2 * Math.atan2(p.r[1] ?? 0, p.r[3] ?? 1) * 180) / Math.PI;

  it('closing plays the client\'s clip from open to shut, its euler angles over the baked turn', () => {
    expect(yaw(doorPoseInto(close, 'WeaponSheatheDoor1_mesh', true, 0, pose()))).toBeCloseTo(90, 3);
    const mid = doorPoseInto(close, 'WeaponSheatheDoor1_mesh', true, 0.25 / 0.7, pose());
    expect(yaw(mid)).toBeGreaterThan(1);
    expect(mid.on).toBe(true);
    expect(doorPoseInto(close, 'WeaponSheatheDoor1_mesh', true, 1, pose())).toEqual({ r: [0, 0, 0, 1], on: true });
  });

  it('opening swings the doors aside and hides them at its end; another door is left shut', () => {
    expect(yaw(doorPoseInto(open, 'WeaponSheatheDoor1_mesh', false, 0.5, pose()))).toBeGreaterThan(30);
    expect(doorPoseInto(open, 'WeaponSheatheDoor1_mesh', false, 0.5, pose()).on).toBe(true);
    expect(doorPoseInto(open, 'WeaponSheatheDoor1_mesh', false, 0, pose()).on).toBe(false);
    expect(doorPoseInto(open, 'Other', false, 0.5, pose()).r).toEqual([0, 0, 0, 1]);
  });

  it('without the clips the doors stand in their end poses', () => {
    expect(doorPoseInto(undefined, 'WeaponSheatheDoor1_mesh', true, 0.3, pose())).toEqual({ r: [0, 0, 0, 1], on: true });
    expect(doorPoseInto(undefined, 'WeaponSheatheDoor1_mesh', false, 0, pose()).on).toBe(false);
  });

  it('the step closes them as the turn passes, in the clip\'s length, and ends on the snapshot', () => {
    const game0 = constructed(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));
    const steps = new ConstructedScenes(game0, undefined, look);
    const at = game0.steps.findIndex(s => s.frame.kind === 'TurnStart');
    const step = game0.steps[at] as CnStep;
    const w: Obj = { ...blank('w', 'weapon', [0, 0, 0], 1), side: 'L' };
    const with_ = (s: SceneState, o: Obj): SceneState => ({ ...s, objects: { ...s.objects, w: o } });
    for (const [a, z, ms] of [
      [{ ...w, used: false, sheath: 0 }, { ...w, used: true, sheath: 1 }, CN_MS.sheathe],
      [{ ...w, used: true, sheath: 1 }, { ...w, used: false, sheath: 0 }, CN_MS.unsheathe],
    ] as const) {
      const tl = choreographConstructed(with_(steps.snapshot(at - 1), a), step, with_(steps.snapshot(at), z));
      const track = tl.tracks.find(t => t.key === 'w' && t.prop === 'sheath');
      expect(track).toMatchObject({ start: 0, dur: ms, from: a.sheath, to: z.sheath, ease: 'linear' });
      const mid = sceneAt(tl, ms / 2).objects.w as Obj;
      expect(mid.used).toBe(z.used);
      expect(mid.sheath).toBeCloseTo(0.5, 2);
      expect(sceneAt(tl, tl.duration).objects.w).toMatchObject({ used: z.used, sheath: z.sheath });
    }
  });

  it('the round mask\'s map at rest: the mesh\'s second UV set when planar, else none', () => {
    const geo = new THREE.BufferGeometry();
    const pos = [0, 0, 0, 1, 0, 0, 0, 0.5, 1, 1, 0, 1];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // The doors' own (37.2): u, v = 0.5 - 0.7378 x, 0.5 - 0.7378 z.
    const uv = [0, 1, 2, 3].flatMap(i => [0.5 - 0.7378 * (pos[i * 3] ?? 0), 0.5 - 0.7378 * (pos[i * 3 + 2] ?? 0)]);
    geo.setAttribute('uv1x', new THREE.Float32BufferAttribute(uv, 2));
    const m = planarUv(geo);
    expect(m).not.toBeNull();
    const p = new THREE.Vector3(0.3, 0, -0.2).applyMatrix4(m ?? new THREE.Matrix4());
    expect(p.x).toBeCloseTo(0.5 - 0.7378 * 0.3, 5);
    expect(p.y).toBeCloseTo(0.5 + 0.7378 * 0.2, 5);
    geo.setAttribute('uv1x', new THREE.Float32BufferAttribute(uv.map((v, i) => (i === 3 ? v + 0.2 : v)), 2));
    expect(planarUv(geo)).toBeNull();
  });

  it('the dome\'s material: its picture by the mesh, its mask by the actor\'s map once set', () => {
    const ref = (url: string): TexRef => ({ url, scale: [1, 1], offset: [0, 0], clamp: [true, true] });
    const def: MatDef = { name: 'Card_Inplay_Weapon_SheatheDome', shader: MASK_UV2_WORLD, queue: -1, floats: {}, colors: {}, tex: { _Diffuse: ref('d'), _Mask: ref('m') } };
    const got: string[] = [];
    const mat = makeMaterial(def, (r) => { got.push(r.url); return new THREE.Texture(); });
    expect(got.sort()).toEqual(['d', 'm']);
    expect(mat.userData.family).toBe('alpha');
    expect(mat.vertexShader).toContain('maskOwn');
    expect(mat.uniforms.maskOwn?.value).toBe(0);
  });

  it('a secret\'s birth: the clip\'s change about its node, none once born or without the clip', () => {
    const clip: Clip = {
      name: SECRET_BIRTH_CLIP, length: 0.5, curves: [
        { path: '', prop: 'position', keys: [{ t: 0, v: [0, 1, 0] }, { t: 0.5, v: [0, 0, 0] }] },
        { path: '', prop: 'scale', keys: [{ t: 0, v: [2, 0.01, 2] }, { t: 0.5, v: [2, 2, 2] }] },
      ],
    };
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    secretBirthInto(clip, 1, new THREE.Matrix4()).decompose(p, q, sc);
    expect(p.y).toBeCloseTo(1, 5);
    expect(sc.y).toBeCloseTo(0.005, 5);
    expect(sc.x).toBeCloseTo(1, 5);
    expect(secretBirthInto(clip, 0, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(true);
    expect(secretBirthInto(undefined, 0.5, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(true);
  });

  it('a secret is born by its clip as it comes: the opponent\'s at the play, seen at once', () => {
    const game0 = constructed(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));
    const steps = new ConstructedScenes(game0, undefined, look);
    const at = game0.steps.findIndex(s => s.frame.kind === 'Play');
    const step = game0.steps[at] as CnStep;
    const sec: Obj = { ...blank('sx', 'secret', [0, 0, 0], 1), side: 'O', look: 'std:secret:mage' };
    const next = { ...steps.snapshot(at), objects: { ...steps.snapshot(at).objects, sx: sec } };
    const tl = choreographConstructed(steps.snapshot(at - 1), step, next);
    const birth = tl.tracks.find(t => t.key === 'sx' && t.prop === 'summon' && t.dur > 0);
    expect(birth).toMatchObject({ dur: CN_MS.secretBirth, from: 1, to: 0, ease: 'linear' });
    const start = birth?.start ?? 0;
    expect((sceneAt(tl, start + 1).objects.sx as Obj).alpha).toBe(1);
    expect((sceneAt(tl, start + CN_MS.secretBirth / 2).objects.sx as Obj).summon).toBeCloseTo(0.5, 2);
    expect(sceneAt(tl, tl.duration).objects.sx).toMatchObject({ summon: 0, alpha: 1 });
    // One already by the hero is not born again.
    const again = choreographConstructed(next, step, next);
    expect(again.tracks.some(t => t.key === 'sx' && t.prop === 'summon')).toBe(false);
  });

  it('a secret\'s sheath: drawn by the clip\'s switch, the node hops between, at rest without the clip', () => {
    const on: Clip = {
      name: SECRET_SHEATH_CLIPS.on, length: 0.5, curves: [
        { path: '', prop: 'scale', keys: [{ t: 0, v: [1, 1, 1] }, { t: 0.25, v: [2, 2, 2] }, { t: 0.5, v: [1, 1, 1] }] },
        { path: 'Card_InPlay_Secret_Sheath', prop: 'float', attr: 'm_IsActive', keys: [{ t: 0, v: [0] }, { t: 0.25, v: [1] }] },
      ],
    };
    const m = new THREE.Matrix4(), sc = new THREE.Vector3();
    expect(secretSheathInto(on, true, 0.2, m)).toBe(false);
    expect(secretSheathInto(on, true, 0.5, m)).toBe(true);
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc);
    expect(sc.x).toBeCloseTo(2, 5);
    expect(secretSheathInto(on, true, 1, m)).toBe(true);
    expect(m.equals(new THREE.Matrix4())).toBe(true);
    expect(secretSheathInto(undefined, false, 0, m)).toBe(false);
    expect(secretSheathInto(undefined, true, 1, m)).toBe(true);
  });

  it('a secret sheathed in its side\'s turn, its sheath going on as the turn starts', () => {
    const game0 = constructed(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));
    const steps = new ConstructedScenes(game0, undefined, look);
    const at = game0.steps.findIndex(s => s.frame.kind === 'TurnStart' && s.frame.active === 'O');
    expect(at).toBeGreaterThan(0);
    const sec = (sheath: number): Obj => ({ ...blank('sx', 'secret', [0, 0, 0], 1), side: 'O', look: 'std:secret:mage', used: sheath === 1, sheath });
    const withSec = (i: number, sheath: number): SceneState => ({ ...steps.snapshot(i), objects: { ...steps.snapshot(i).objects, sx: sec(sheath) } });
    const tl = choreographConstructed(withSec(at - 1, 0), game0.steps[at] as CnStep, withSec(at, 1));
    expect(tl.tracks.find(t => t.key === 'sx' && t.prop === 'sheath')).toMatchObject({ dur: CN_MS.secretSheathOn, from: 0, to: 1 });
  });

  it('a secret\'s look: secrets by class, quests and questline parts, sigils, the opponent\'s by their hero', () => {
    const db: Record<string, StdCardInfo> = {
      EX1_295: { cardClass: 'MAGE', rarity: 'EPIC', mechanics: ['SECRET'] },
      UNG_940: { cardClass: 'PRIEST', rarity: 'LEGENDARY', mechanics: ['QUEST'] },
      SW_039t3: { cardClass: 'DEMONHUNTER', rarity: 'LEGENDARY', elite: true },
      BAR_306: { cardClass: 'DEMONHUNTER', rarity: 'EPIC' },
    };
    const lk: StdLook = { card: id => db[id] };
    expect(secretLook({ cardId: 'EX1_295' }, lk, 'ROGUE')).toBe('std:secret:mage');
    expect(secretLook({ cardId: 'UNG_940' }, lk, 'PRIEST')).toBe('std:quest');
    expect(secretLook({ cardId: 'SW_039t3' }, lk, 'DEMONHUNTER')).toBe('std:quest');
    expect(secretLook({ cardId: 'BAR_306' }, lk, 'DEMONHUNTER')).toBe('std:sigil');
    expect(secretLook({ cardId: '' }, lk, 'HUNTER')).toBe('std:secret:hunter');
    expect(secretLook({ cardId: '' }, lk, 'WARLOCK')).toBe('std:secret:wanderer');
  });

  it('the snapshot: shut outside its side\'s turn, open in it', () => {
    const probe = stdProbes().find(p => p.kind === 'weapon' && p.used);
    expect(probe).toMatchObject({ sheath: 1 });
  });
});

const PACK = process.env.HP_ASSETS_DIR;
describe.skipIf(PACK === undefined)('the pack\'s weapon clips', () => {
  it('the weapon\'s instance lists both clips, on the doors scene.json names', () => {
    const root = PACK ?? '.';
    const build = (JSON.parse(readFileSync(join(root, 'current.json'), 'utf8')) as { build: string }).build;
    const index = JSON.parse(readFileSync(join(root, build, 'scene', 'clips', 'index.json'), 'utf8')) as { instances: Record<string, { file: string }> };
    const clipsOf = (instance: string): Map<string, Clip> => {
      const file = index.instances[instance]?.file;
      expect(file, instance).toBeDefined();
      const doc = JSON.parse(readFileSync(join(root, build, file ?? ''), 'utf8')) as { clips: Record<string, Clip> };
      return new Map(Object.values(doc.clips).map(c => [c.name, c]));
    };
    for (const instance of STD_CLIP_INSTANCES) clipsOf(instance);
    const weapon = clipsOf('actors.std.weapon');
    for (const name of Object.values(SHEATH_CLIPS)) {
      const clip = weapon.get(name);
      expect(clip, name).toBeDefined();
      const doors = new Set(clip?.curves.map(c => c.path));
      expect([...doors].sort()).toEqual(['WeaponSheatheDoor1_mesh', 'WeaponSheatheDoor2_mesh']);
    }
    // The secret's birth: its node from flat to its pose at rest, in the length the choreography gives it.
    const birth = clipsOf('actors.std.secret.wanderer').get(SECRET_BIRTH_CLIP);
    expect(birth?.length).toBeCloseTo(CN_MS.secretBirth / 1000, 3);
    const s3 = new THREE.Vector3();
    secretBirthInto(birth, 1, new THREE.Matrix4()).decompose(new THREE.Vector3(), new THREE.Quaternion(), s3);
    expect(s3.y).toBeLessThan(0.05);
    expect(secretBirthInto(birth, 0.001, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(false);
  });
});

describe('live card numbers (spell damage, cost, progress)', () => {
  const none = { power: 0, double: 0, heal: 0, script: 0 };
  it('adds spell damage to $N and doubles it, between asterisks as the client writes it', () => {
    expect(liveCardText('Deal $6 damage.', none)).toBe('Deal $6 damage.');
    expect(liveCardText('Deal $6 damage.', { ...none, power: 2 })).toBe('Deal *8* damage.');
    expect(liveCardText('Deal $6 damage.', { ...none, power: 1, double: 1 })).toBe('Deal *14* damage.');
    expect(liveCardText('Restore #4 Health.', { ...none, power: 3 })).toBe('Restore #4 Health.');
    expect(liveCardText('Restore #4 Health.', { ...none, heal: 1 })).toBe('Restore *8* Health.');
    expect(cardTextRuns(liveCardText('Deal $6 damage.', { ...none, power: 2 }))[0]?.map(r => r.text)).toEqual(['Deal *8* damage.']);
  });
  it('shows a counting card its progress, and nothing once it is not counting', () => {
    const raw = "If you've cast three spells while holding this, draw 3 cards.@\n<i>({0} left!)</i>@\n<i>(Ready!)</i>";
    expect(liveCardText(raw, { ...none, script: 2 })).toBe("If you've cast three spells while holding this, draw 3 cards.\n<i>(2 left!)</i>");
    expect(liveCardText(raw, none)).toBe("If you've cast three spells while holding this, draw 3 cards.");
    expect(liveCardText('<b>Hero Power</b> Deal $2 damage to the enemy hero.@Deal $2 damage.', none)).toContain('@');
  });
  it('colours the cost against the card\'s own', () => {
    const info = { type: 'SPELL', cardClass: 'MAGE', cost: 4 };
    const look = (cost: number): string => cardLook({ cardId: 'CS2_029', type: 'SPELL', cost }, info, { ...none, power: 1 });
    expect(readLook(look(4))).toMatchObject({ cost: 4, baseCost: 4, live: { power: 1, double: 0, heal: 0, script: 0 } });
    expect([costTone(readLook(look(2))), costTone(readLook(look(4))), costTone(readLook(look(6)))]).toEqual(['buffed', 'plain', 'damaged']);
    // A look without the live fields (a card in play, an older look) keeps a white gem.
    expect(costTone(readLook(cardLook({ cardId: 'X', type: 'SPELL', cost: 1 }, info)))).toBe('plain');
  });
  it('takes the file spell damage, else adds up the minions spell damage from the card data', () => {
    const std = stdLook({ CS2_142: { type: 'MINION', spellDamage: 1 }, CS2_029: { type: 'SPELL', cost: 4 } });
    const minion = (id: number, extra: object = {}): unknown => ({ id, side: 'L', zone: 'PLAY', type: 'MINION', cardId: 'CS2_142', dying: false, silenced: false, ...extra });
    const player = { deck: 0, mana: 0, used: 0, locked: 0, owed: 0, spell: null };
    const frame = (spell: unknown): CnFrame => ({
      cards: [minion(1), minion(2), minion(3, { silenced: true }), minion(4, { side: 'O' })],
      players: { L: { ...player, spell }, O: player },
    }) as unknown as CnFrame;
    expect(sideSpell(frame(null), 'L', std)).toEqual({ power: 2, double: 0, heal: 0 });
    expect(sideSpell(frame({ power: 5, double: 1, healDouble: 1 }), 'L', std)).toEqual({ power: 5, double: 1, heal: 1 });
  });
});

describe('our hand on the table', () => {
  it('fans as the client: a third of a card apart, 8° a card, the outer ones lower; ten cards keep 40° and the zone', () => {
    const six = Array.from({ length: 6 }, (_, i) => stdHandPlace(i, 6));
    expect(six.map(c => Math.round(c.rot))).toEqual([-20, -12, -4, 4, 12, 20]);
    expect((six[1]?.pos[0] ?? 0) - (six[0]?.pos[0] ?? 0)).toBeCloseTo(0.78, 5);
    expect(six[0]?.pos[2]).toBeLessThan(six[2]?.pos[2] ?? 0);
    const ten = Array.from({ length: 10 }, (_, i) => stdHandPlace(i, 10));
    expect((ten[9]?.rot ?? 0) - (ten[0]?.rot ?? 0)).toBeCloseTo(40, 5);
    expect((ten[9]?.pos[0] ?? 0) - (ten[0]?.pos[0] ?? 0)).toBeCloseTo(4.8, 5);
    expect(stdHandPlace(0, 1).rot).toBe(0);
  });

  it("the legendary dragon draws with the name banner's atlas material", () => {
    const geometry = new THREE.BufferGeometry();
    const mat = (id: string): MatDef => ({ id } as unknown as MatDef);
    const part = (name: string, id: string) => ({ name, geometry, matrix: new THREE.Matrix4(), mats: [mat(id)], portrait: null, order: 0 });
    const out = handDragon([part('A/Mesh/NameBanner_mesh', 'atlas'), part('A/Mesh/PortraitFrame_mesh/Unique_Ally_Dragon', 'gold')]);
    expect(out.map(p => (p.mats[0] as unknown as { id: string }).id)).toEqual(['atlas', 'atlas']);
    expect(handDragon([part('A/Unique_Ally_Dragon', 'gold')])[0]?.mats[0]).toEqual(mat('gold'));
  });

  it("the golden location's frame draws with its filigree's atlas material, its portrait stays; the plain one as it is", () => {
    const geometry = new THREE.BufferGeometry();
    const part = (name: string, ...ids: string[]) => ({ name, geometry, matrix: new THREE.Matrix4(), mats: ids.map((id) => ({ id } as unknown as MatDef)), portrait: null, order: 0 });
    const ids = (list: ReturnType<typeof locationFrame>) => list.map((p) => p.mats.map((m) => (m as unknown as { id: string }).id));
    const at = 'A/RootObject/Card_InPlay_Ally/Location_InPlay';
    const frame = part(`${at}/Mesh`, 'portrait', 'minion gold');
    expect(ids(locationFrame([frame, part(`${at}/SL_Filagree_Location_InPlay_Mesh`, 'gold')]))).toEqual([['portrait', 'gold'], ['gold']]);
    expect(ids(locationFrame([frame]))).toEqual([['portrait', 'minion gold']]);
  });
});
