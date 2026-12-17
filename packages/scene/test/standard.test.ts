// P4t: a Constructed game on P2l's table — the standard board and actors `std.*` where the client's data put them, the
// hidden information kept, the step's animation ending on its snapshot (AC10's invariant) on the synthetic game and the
// owner's games (HP_OWNER_REPLAYS), the effects of the standard game, the templates and their pieces.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseReplay, type CnReplay, type CnStep } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt, type Timeline } from '../src/choreo.ts';
import { deckState, cardTextRuns, locationDoor, premiumOr } from '../src/constructed/actors.ts';
import { cnFxEvents, cnNeededEffects } from '../src/constructed/fx.ts';
import { hasStandardBoard, standardTextFile, type StandardCards } from '../src/constructed/looks.ts';
import { handTemplate, secretTemplate } from '../src/constructed/recipes.ts';
import { cardLook, readLook, STD_KEYS, stdLook, stdProbes, stdTemplatesOf } from '../src/constructed/standard.ts';
import { STD } from '../src/constructed/layout.ts';
import { ConstructedScenes, constructedContexts } from '../src/constructed/steps.ts';
import type { StdLook } from '../src/constructed/snapshot.ts';
import type { Obj } from '../src/model.ts';
import { LAST_MS } from '../src/playback.ts';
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

describe('a Constructed game on P2l\'s table', () => {
  const steps = new ConstructedScenes(game, undefined, look);
  const kinds = game.steps.map(s => s.frame.kind);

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
    expect(readLook('MINION|NEUTRAL|LEGENDARY|2|1')).toEqual({ type: 'MINION', cardClass: 'NEUTRAL', rarity: 'LEGENDARY', cost: 2, elite: true });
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
    for (const p of stdProbes()) expect(stdTemplatesOf(p).length, p.key).toBeGreaterThan(0);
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
  });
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

  it('the effects: cards into and out of the hand, a new crystal, a secret revealed, deaths', () => {
    const steps = new ConstructedScenes(game, undefined, look);
    const all = game.steps.flatMap((s, i) => cnFxEvents(steps.timeline(i), s, i).map(e => e.effect));
    expect(all).toEqual(expect.arrayContaining(['std.hand.summon', 'std.mana.spawn', 'death']));
    expect(all.some(e => e.startsWith('std.hand.out') || e.startsWith('std.hidden.out'))).toBe(true);
    const want = cnNeededEffects(game);
    for (const e of all) expect(want.has(e), e).toBe(true);
  });
});
