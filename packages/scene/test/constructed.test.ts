// P4r: the Constructed table — what stands on it after each step, and that every step's animation ends on that still
// scene (the invariant of AC10 for Constructed), on the synthetic game and the owner's games (HP_OWNER_REPLAYS).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseReplay, type CnReplay } from '@hearthpulse/hpr';
import { describe, expect, it } from 'vitest';
import { sceneAt } from '../src/choreo.ts';
import { ART_MARK, artBox, cdnArtUrl, constructedPack, standardArt, standardBook, standardCardsFile, type StandardCards } from '../src/constructed/looks.ts';
import { CN_KEYS } from '../src/constructed/snapshot.ts';
import { CARD_IMAGE_BASE, reprints } from '../src/pack.ts';
import { constructedArt } from '../src/scene.ts';
import { ConstructedScenes } from '../src/constructed/steps.ts';
import { project } from '../src/layout.ts';
import type { Obj, SceneState } from '../src/model.ts';
import { LAST_MS } from '../src/playback.ts';
import { neededTemplates, sceneSteps } from '../src/scene.ts';
import { PAUSE } from '../src/timings.ts';

function constructed(text: string): CnReplay {
  const r = parseReplay(text);
  if (!r.ok || r.replay.kind !== 'constructed') throw new Error('not a Constructed replay');
  return r.replay;
}

const game = constructed(readFileSync(new URL('../../hpr/test/fixtures/synthetic-constructed.hpr', import.meta.url), 'utf8'));

/** The same objects, positions within 0.5 px of a 1600x900 frame, every other field equal (as choreo.test.ts). */
function sameScene(actual: SceneState, expected: SceneState, where: string): void {
  expect(Object.keys(actual.objects).sort(), where).toEqual(Object.keys(expected.objects).sort());
  const { objects: ao, ...ag } = actual;
  const { objects: eo, ...eg } = expected;
  expect(ag, where).toEqual(eg);
  for (const [key, e] of Object.entries(eo)) {
    const a = ao[key] as Obj;
    const [ax, ay] = project([a.x, a.y + a.lift, a.z], 1600, 900);
    const [ex, ey] = project([e.x, e.y + e.lift, e.z], 1600, 900);
    expect(Math.abs(ax - ex), `${where} ${key} x`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(ay - ey), `${where} ${key} y`).toBeLessThanOrEqual(0.5);
    const { x: _x, y: _y, z: _z, lift: _l, scale: as, ...rest } = a;
    const { x: _ex, y: _ey, z: _ez, lift: _el, scale: es, ...erest } = e;
    expect(Math.abs(as - es), `${where} ${key} scale`).toBeLessThan(1e-6);
    expect(rest, `${where} ${key}`).toEqual(erest);
  }
}

/** Every step's end equals its snapshot; its last drawn moment holds the same objects. Returns the steps checked. */
function invariant(replay: CnReplay, name: string): number {
  const steps = new ConstructedScenes(replay);
  for (let i = 0; i < steps.count; i++) {
    const tl = steps.timeline(i);
    sameScene(sceneAt(tl, tl.duration), steps.snapshot(i), `${name} step ${String(i)} ${tl.kind}`);
    expect(tl.duration, `${name} step ${String(i)}`).toBeGreaterThan(PAUSE);
    expect(Number.isFinite(tl.duration)).toBe(true);
    // Played right on, a step takes over what the one before left running, is as long and ends on the same snapshot.
    const on = steps.chained(i);
    expect(on.duration).toBe(tl.duration);
    sameScene(sceneAt(on, on.duration), steps.snapshot(i), `${name} step ${String(i)} played on`);
    const last = sceneAt(tl, tl.duration - LAST_MS);
    for (const key of Object.keys(steps.snapshot(i).objects)) expect(last.objects[key], `${name} step ${String(i)} ${key}`).toBeDefined();
  }
  return steps.count;
}

describe('the Constructed table', () => {
  const steps = new ConstructedScenes(game);
  const kinds = game.steps.map(s => s.frame.kind);

  it('both heroes, hero powers, decks with their numbers, our mana on the table\'s counter', () => {
    const s = steps.snapshot(kinds.indexOf('TurnStart'));
    expect(s.board).toBe('combat');
    expect(s.objects.c7).toMatchObject({ kind: 'hero', side: 'L', cardId: 'HERO_08', health: 30 });
    expect(s.objects.c9).toMatchObject({ kind: 'hero', side: 'O', cardId: 'HERO_01' });
    expect(s.objects.c8).toMatchObject({ kind: 'heroPower', side: 'L' });
    expect(s.objects[CN_KEYS.deckCount('L')]).toMatchObject({ kind: 'counter', attack: 26, tier: 1 });
    expect(s.objects[CN_KEYS.deck('O')]).toMatchObject({ kind: 'hand', cardId: '', rot: 90 });
    expect(s.objects[CN_KEYS.oppMana]).toMatchObject({ kind: 'counter', attack: 1, health: 1 });
  });

  it('the opponent\'s hand and secrets are card backs: no card id anywhere', () => {
    for (let i = 0; i < steps.count; i++) {
      for (const o of Object.values(steps.snapshot(i).objects)) {
        if (o.side === 'O' && (o.kind === 'hand' || o.kind === 'trinket')) expect(o.cardId, `step ${String(i)} ${o.key}`).toBe('');
      }
    }
    const secret = steps.snapshot(4);
    expect(secret.objects.c14).toMatchObject({ kind: 'trinket', side: 'O', cardId: '' });
  });

  it('the mulligan: the offer in its row (the Coin waits), the chosen dimmed, the new card glowing; then the hand', () => {
    const choose = steps.snapshot(1);
    expect(['c1', 'c2', 'c3'].map(k => choose.objects[k]?.kind)).toEqual(['choice', 'choice', 'choice']);
    expect(choose.objects.c2?.alpha).toBeLessThan(1);
    expect(choose.objects.c11).toBeUndefined();
    const deal = steps.snapshot(2);
    expect(deal.objects.c2).toBeUndefined();
    expect(deal.objects.c12).toMatchObject({ kind: 'choice', used: true });
    const turn = steps.snapshot(3);
    expect(['c1', 'c12', 'c3', 'c11'].map(k => turn.objects[k]?.kind)).toEqual(['hand', 'hand', 'hand', 'hand']);
  });

  it('a play shows the card large while it plays, unseen at rest; ours to its slot', () => {
    const minion = steps.timeline(6);
    expect(minion.prev.objects.c1?.kind).toBe('hand');
    expect(minion.next.objects.c1?.kind).toBe('minion');
    expect(minion.next.objects[CN_KEYS.played]).toBeUndefined();
    const bolt = steps.timeline(8);
    expect(bolt.next.objects[CN_KEYS.played]).toMatchObject({ cardId: 'CS2_024', alpha: 0 });
    const shown = bolt.tracks.filter(t => t.key === CN_KEYS.played && t.prop === 'alpha').map(t => t.to);
    expect(shown).toEqual([1, 0]);
    // The hit on their hero: its number at the impact.
    expect(bolt.tracks.some(t => t.key === 'c9' && t.prop === 'splatValue' && t.to === 3)).toBe(true);
  });

  it('Discover: its cards with the pick; an attack kills our minion, which dissolves', () => {
    const choice = steps.snapshot(9);
    expect(Object.values(choice.objects).filter(o => o.kind === 'choice').map(o => [o.cardId, o.used]))
      .toEqual([['CS2_172', false], ['CS2_120', true], ['CS2_182', false]]);
    const attack = steps.timeline(13);
    expect(attack.impact).toBeGreaterThan(0);
    expect(attack.tracks.some(t => t.key === 'c1' && t.prop === 'dissolve')).toBe(true);
    expect(attack.next.objects.c1).toBeUndefined();
    expect(attack.next.objects.c17).toMatchObject({ kind: 'weapon', attack: 3, health: 1 });
  });

  it('the end: the dead hero\'s socket shows its plate', () => {
    const end = steps.snapshot(steps.count - 1);
    expect(end.phase).toBe('End');
    expect(end.crater).toBe('O');
    expect(end.objects.c9).toBeUndefined();
  });

  it('sceneSteps and neededTemplates take either kind', () => {
    expect(sceneSteps(game)).toBeInstanceOf(ConstructedScenes);
    expect([...neededTemplates(game)]).toEqual(expect.arrayContaining(['minion', 'hero', 'heroPower', 'splat', 'coin']));
  });

  it('every step ends on its snapshot', () => {
    expect(invariant(game, 'synthetic')).toBe(game.steps.length);
  });

  // The owner's games, from copies in a folder of `HP_OWNER_REPLAYS` (never in git); skipped without it.
  const dir = process.env.HP_OWNER_REPLAYS;
  it.skipIf(dir === undefined)('every step of the owner\'s Constructed games ends on its snapshot', () => {
    let checked = 0;
    let games = 0;
    for (const name of readdirSync(dir ?? '.').filter(n => n.endsWith('.hpr'))) {
      const bytes = readFileSync(join(dir ?? '.', name));
      const text = bytes[0] === 0x1f ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
      if (!text.split('\n', 2)[1]?.includes('"kind":"constructed"')) continue;
      checked += invariant(constructed(text), name);
      games++;
    }
    expect(games).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(0);
  }, 60_000);
});

describe('the Constructed cards and the pack (constructed/looks.ts)', () => {
  const pack = {
    base: 'http://localhost/replay-assets/b/', artPattern: 'art/{cardId}.webp', artAlias: { BG_A: 'BG_B' } as Record<string, string>,
    artMissing: new Set<string>(['BG_GONE']),
    renders: { pattern: 'renders/{lang}/{cardId}.webp', missing: { ru: new Set<string>(), en: new Set<string>() }, cdnPlaceholder: new Set<string>(['NO_CDN']) },
  };
  const standard: StandardCards = { CS2_189: { name: { ru: 'Эльфийская лучница', en: 'Elven Archer' }, attack: 1, health: 1, art: 'CS2_189' }, EX1_NOART: { art: null } };
  const bg = new Set(['BG_A']);
  const tex = constructedPack(pack, (id) => bg.has(id), (id) => standardArt(standard, id), (id) => (id === 'CS2_106' ? 'WEAPON' : 'MINION'));

  it('a card of standard/cards.json with a portrait: the pack\'s art; its render: the CDN', () => {
    expect(tex.artOf?.('CS2_189')).toBe('http://localhost/replay-assets/b/art/CS2_189.webp');
    expect(tex.artMissing.has('CS2_189')).toBe(false);
    expect(tex.renders?.missing.ru.has('CS2_189')).toBe(true);
  });

  it('a card the pack has no portrait of: cut out of the CDN render by its type; never the pack', () => {
    expect(tex.artOf?.('EX1_NOART')).toBe(`${CARD_IMAGE_BASE}EX1_NOART/thumb.webp${ART_MARK}MINION`);
    expect(tex.artOf?.('CS2_106')).toBe(`${CARD_IMAGE_BASE}CS2_106/thumb.webp${ART_MARK}WEAPON`);
    // The CDN has only a placeholder: the stand-in, no request.
    expect(tex.artMissing.has('NO_CDN')).toBe(true);
  });

  it('a reprint without a picture of its own takes the art of the card it reprints, by its name', () => {
    expect(reprints('CORE_RLK_506')).toEqual(['RLK_506']);
    expect(reprints('CORE_VAN_EX1_563')).toEqual(['VAN_EX1_563', 'EX1_563']);
    expect(reprints('Core_SW_084')).toEqual(['SW_084']);
    expect([reprints('RLK_506'), reprints('CORE_'), reprints('')]).toEqual([[], [], []]);
    const cards: StandardCards = {
      RLK_506: { name: { en: 'Boneguard Commander' }, art: 'RLK_506' }, CORE_RLK_506: { name: { en: 'Boneguard Commander' }, art: null },
      CORE_OWN: { name: { en: 'Own' }, art: 'CORE_OWN' }, OWN: { name: { en: 'Own' }, art: 'OWN' },
      AB_1: { name: { en: 'One card' }, art: 'AB_1' }, CORE_AB_1: { name: { en: 'Another card' }, art: null },
      EX1_563: { name: { en: 'Malygos' }, art: 'EX1_563' }, VAN_EX1_563: { name: { en: 'Malygos' }, art: null },
    };
    expect(constructedArt(cards, 'CORE_RLK_506')).toBe('RLK_506');
    expect(constructedArt(cards, 'CORE_OWN')).toBe('CORE_OWN');
    expect(constructedArt(cards, 'CORE_AB_1')).toBeNull();
    // A reprint newer than the pack: not among its cards.
    expect(constructedArt(cards, 'CORE_VAN_EX1_563')).toBe('EX1_563');
    expect(constructedArt(cards, 'CORE_toString')).toBeNull();
  });

  it('a Battlegrounds card of the pack keeps its art (alias) and render', () => {
    expect(tex.artOf?.('BG_A')).toBe('http://localhost/replay-assets/b/art/BG_B.webp');
    expect(tex.renders?.missing.ru.has('BG_A')).toBe(false);
    expect(tex.artMissing.has('BG_GONE')).toBe(true);
  });

  it('the portrait\'s square in a CDN render, by type; a square picture whole', () => {
    expect(artBox(`x${ART_MARK}MINION`, 360, 497)).toEqual({ x: 74, y: 34, side: 230 });
    expect(artBox(`x${ART_MARK}HERO_POWER`, 180, 248.5)).toEqual({ x: 54, y: 25, side: 72 });
    expect(artBox(`x${ART_MARK}WEAPON`, 512, 512)).toEqual({ x: 0, y: 0, side: 512 });
    expect(artBox('x', 360, 497)).toBeNull();
    expect(cdnArtUrl('A', 'lower')).toBe(`${CARD_IMAGE_BASE}A/thumb.webp${ART_MARK}MINION`);
  });

  it('standard/cards.json: the manifest names it; its stats colour the numbers', () => {
    expect(standardCardsFile({ standard: { cards: { file: 'standard/cards.json' } } })).toBe('standard/cards.json');
    expect(standardCardsFile({ images: {} })).toBeNull();
    expect(standardBook(standard).CS2_189).toEqual({ attack: 1, health: 1, golden: null, mechanics: [] });
    expect(standardArt({ X: { art: '../evil' } }, 'X')).toBeNull();
  });
});
