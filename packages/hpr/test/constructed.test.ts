// P4r: a Constructed game (Standard, Wild, Arena) folded into steps as the player saw it during the game.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseHpr, parseReplay } from '../src/index.ts';
import type { AnyReplay, CnCard, CnFrame, CnReplay, CnStep, ReplayResult } from '../src/index.ts';
import { fixture } from './fixtures.ts';

function constructed(result: ReplayResult): CnReplay {
  if (!result.ok) throw new Error(`not read: ${result.error}`);
  if (result.replay.kind !== 'constructed') throw new Error('not constructed');
  return result.replay;
}

const header = (events: number, more = ''): string =>
  `{"kind":"constructed","summary":{"mode":"Ranked","format":"FT_STANDARD"${more}},"truncated":false,"events":${String(events)}}`;

/** A file of these event lines (and the post-game lines after them). */
function file(events: readonly string[], post: readonly string[] = [], magic = 'HPR4'): string {
  return [magic, header(events.length), ...events, ...post, ''].join('\n');
}

/**
 * A short game: we go second; the mulligan sends one card back; the opponent draws, plays a card back secret and
 * passes; we play a minion, our Coin, a spell at their hero, use our hero power; then they attack with a weapon, our
 * minion dies to a spell, we Discover a card and win.
 */
const game = [
  'T 1 O 0',
  'E 1 L HAND 1 CS2_189 MINION ATK=1 COST=1 HEALTH=1',
  'E 2 L HAND 2 CS2_029 SPELL COST=4',
  'E 3 L HAND 3 CS2_024 SPELL COST=2',
  'E 4 O HAND 1 - - ORIGIN=start',
  'E 5 O HAND 2 - - ORIGIN=start',
  'E 6 O HAND 3 - - ORIGIN=start',
  'E 7 L PLAY 0 HERO_08 HERO HEALTH=30',
  'E 8 L PLAY 0 HERO_08bp HERO_POWER COST=2',
  'E 9 O PLAY 0 HERO_01 HERO HEALTH=30',
  'E 10 O PLAY 0 HERO_01bp HERO_POWER COST=2',
  'E 11 L HAND 4 GAME_005 SPELL COST=0',
  'D L 26',
  'D O 27',
  'S BEGIN_MULLIGAN',
  'V L MULLIGAN_STATE INPUT',
  'C MULLIGAN - CS2_189,CS2_029,CS2_024,GAME_005',
  'c CS2_189',
  'c CS2_024',
  'V L MULLIGAN_STATE DEALING',
  'D L 25',
  'E 12 L HAND 0 CS2_122 MINION ATK=2 COST=3 HEALTH=2',
  'Z 12 2',
  'X 2',
  'D L 26',
  'V L MULLIGAN_STATE DONE',
  'S MAIN_READY',
  'V O RESOURCES 1',
  'D O 26',
  'E 13 O HAND 4 - - ORIGIN=drawn',
  'B',
  'V O RESOURCES_USED 1',
  'X 4',
  'E 14 O SECRET 0 - -',
  'P 14 -',
  'T 2 L 30',
  'S MAIN_READY',
  'V L RESOURCES 1',
  'D L 25',
  'E 15 L HAND 5 EX1_066 WEAPON ATK=3 COST=2 HEALTH=2',
  'B',
  'V L RESOURCES_USED 1',
  'E 1 L PLAY 1 CS2_189 MINION ATK=1 COST=1 HEALTH=1',
  'P 1 -',
  'B',
  'E 11 L PLAY 0 GAME_005 SPELL COST=0',
  'P 11 -',
  'V L TEMP_RESOURCES 1',
  'E 11 L GRAVEYARD 0 GAME_005 SPELL COST=0',
  'B',
  'V L RESOURCES_USED 2',
  'V L TEMP_RESOURCES 0',
  'E 3 L PLAY 0 CS2_024 SPELL COST=2',
  'P 3 9',
  'V 9 DAMAGE 3',
  'E 3 L GRAVEYARD 0 CS2_024 SPELL COST=2',
  'C GENERAL CS2_024 CS2_172,CS2_120,CS2_182',
  'c CS2_120',
  'E 16 L HAND 5 CS2_120 MINION ATK=2 COST=2 HEALTH=3',
  'T 3 O 60',
  'S MAIN_READY',
  'V O RESOURCES 2',
  'V O RESOURCES_USED 0',
  'B',
  'U 10 -',
  'V O RESOURCES_USED 2',
  'V 9 ARMOR 2',
  'B',
  'X 5',
  'E 17 O PLAY 0 CS2_106 WEAPON ATK=3 COST=2 HEALTH=2',
  'P 17 -',
  'V 9 ATK 3',
  'A 9 1',
  'V 1 DAMAGE 3',
  'V 9 DAMAGE 4',
  'V 17 DAMAGE 1',
  'E 1 L GRAVEYARD 0 CS2_189 MINION ATK=1 COST=1 DAMAGE=3 HEALTH=1',
  'V 1 DAMAGE 0',
  'T 4 L 90',
  'S MAIN_READY',
  'V L RESOURCES 2',
  'V L RESOURCES_USED 0',
  'B',
  'U 8 9',
  'V L RESOURCES_USED 2',
  'V 9 ARMOR 0',
  'V 9 DAMAGE 30',
  'E 9 O GRAVEYARD 0 HERO_01 HERO DAMAGE=30 HEALTH=30',
  'V L PLAYSTATE WON',
  'S FINAL_GAMEOVER',
  'R WON',
];

/** What the log revealed after the game: never shown. */
const post = ['N 4 48', 'N 14 57', 'K 48 CS2_106 3 played 0', 'K 57 EX1_610 3 shown 0'];

const cardsOf = (f: CnFrame, side: string, zone: string): CnCard[] => f.cards.filter(c => c.side === side && c.zone === zone);

describe('a Constructed game', () => {
  const replay = constructed(parseReplay(file(game, post)));
  const frames = replay.steps.map(s => s.frame);

  it('reads as Constructed with every step of the game', () => {
    expect(replay).toMatchObject({ kind: 'constructed', version: 4, truncated: false, header: { kind: 'constructed' } });
    expect(frames.map(f => f.kind)).toEqual([
      'Start', 'Mulligan', 'Mulligan', 'TurnStart', 'Play', 'TurnStart', 'Play', 'Play', 'Play', 'Choice', 'TurnStart',
      'HeroPower', 'Play', 'Attack', 'TurnStart', 'HeroPower', 'End',
    ]);
    expect(frames.map(f => f.index)).toEqual(frames.map((_, i) => i));
  });

  it('turns: the mulligan is turn 0, then each side\'s turn with the seconds of its T line', () => {
    expect(frames.slice(0, 3).map(f => [f.mulligan, f.playerTurn])).toEqual([[true, 0], [true, 0], [true, 0]]);
    const turns = frames.filter(f => f.kind === 'TurnStart').map(f => [f.turn, f.playerTurn, f.active, f.seconds]);
    expect(turns).toEqual([[1, 1, 'O', 0], [2, 1, 'L', 30], [3, 2, 'O', 60], [4, 2, 'L', 90]]);
    expect(frames[4]).toMatchObject({ kind: 'Play', by: 'O', turn: 1, active: 'O' });
  });

  it('the mulligan: the offer as chosen (the Coin left out), then the new card', () => {
    const [choose, deal] = [frames[1], frames[2]] as [CnFrame, CnFrame];
    expect(choose.offer).toEqual({ stage: 'choose', offered: [1, 2, 3], replaced: [2], received: [] });
    expect(cardsOf(choose, 'L', 'HAND').map(c => c.cardId)).toEqual(['CS2_189', 'CS2_029', 'CS2_024', 'GAME_005']);
    expect(deal.offer).toEqual({ stage: 'deal', offered: [1, 2, 3], replaced: [2], received: [12] });
    expect(cardsOf(deal, 'L', 'HAND').map(c => c.id)).toEqual([1, 12, 3, 11]);
  });

  it('the opponent\'s hand and secrets are card backs; the post-game part names nothing', () => {
    for (const f of frames) {
      for (const c of f.cards.filter(x => x.side === 'O' && (x.zone === 'HAND' || x.zone === 'SECRET'))) {
        expect(c.cardId).toBe('');
        expect(c.type).toBe('');
      }
    }
    const secret = frames[4] as CnFrame;
    expect(secret.actor).toMatchObject({ id: 14, side: 'O', zone: 'SECRET', cardId: '' });
    expect(cardsOf(secret, 'O', 'HAND').map(c => [c.id, c.origin])).toEqual([[5, 'start'], [6, 'start'], [13, 'drawn']]);
    // The same file without its post-game part gives the same steps.
    expect(constructed(parseReplay(file(game))).steps).toStrictEqual(replay.steps);
  });

  it('a play: the card from the hand in play, a spell with its target, the Coin\'s mana', () => {
    const minion = frames[6] as CnFrame;
    expect(minion).toMatchObject({ kind: 'Play', by: 'L', actor: { id: 1, cardId: 'CS2_189', zone: 'PLAY' } });
    expect(cardsOf(minion, 'L', 'PLAY').map(c => c.cardId)).toEqual(['HERO_08', 'HERO_08bp', 'CS2_189']);
    const coin = frames[7] as CnFrame;
    expect(coin.actor).toMatchObject({ id: 11, cardId: 'GAME_005', zone: 'GRAVEYARD' });
    expect(coin.players.L).toMatchObject({ mana: 2, used: 1 });
    const bolt = frames[8] as CnFrame;
    expect(bolt).toMatchObject({ kind: 'Play', actor: { cardId: 'CS2_024' }, target: { id: 9, cardId: 'HERO_01', health: 27 } });
    expect(bolt.players.L).toMatchObject({ mana: 1, used: 2 });
  });

  it('our choice with its pick', () => {
    expect(frames[9]).toMatchObject({
      kind: 'Choice', by: 'L', choice: { kind: 'GENERAL', sourceCardId: 'CS2_024', options: ['CS2_172', 'CS2_120', 'CS2_182'], picked: ['CS2_120'] },
    });
    expect(cardsOf(frames[9] as CnFrame, 'L', 'HAND').map(c => c.cardId)).toContain('CS2_120');
  });

  it('hero power, weapon, an attack whose defender dies in it and is gone after', () => {
    expect(frames[11]).toMatchObject({ kind: 'HeroPower', by: 'O', actor: { id: 10, type: 'HERO_POWER' } });
    const weapon = frames[12] as CnFrame;
    expect(cardsOf(weapon, 'O', 'PLAY').find(c => c.type === 'WEAPON')).toMatchObject({ id: 17, attack: 3, health: 2 });
    const attack = frames[13] as CnFrame;
    expect(attack).toMatchObject({ kind: 'Attack', by: 'O', actor: { id: 9, attack: 3 }, target: { id: 1 } });
    // The defender stands dying with the damage it died of; the weapon lost durability.
    expect(attack.cards.find(c => c.id === 1)).toMatchObject({ zone: 'PLAY', dying: true, health: -2, damaged: true });
    expect(attack.cards.find(c => c.id === 17)).toMatchObject({ health: 1 });
    expect(replay.steps[13]?.changes).toContainEqual({ kind: 'die', id: 1 });
    expect((frames[14] as CnFrame).cards.some(c => c.id === 1)).toBe(false);
  });

  it('decks, mana and the end', () => {
    expect((frames[3] as CnFrame).players).toMatchObject({ L: { deck: 26 }, O: { deck: 26, mana: 1 } });
    const lethal = frames[15] as CnFrame;
    expect(lethal).toMatchObject({ kind: 'HeroPower', by: 'L', target: { id: 9 } });
    expect(lethal.cards.find(c => c.id === 9)).toMatchObject({ dying: true, type: 'HERO' });
    const end = frames[16] as CnFrame;
    expect(end).toMatchObject({ kind: 'End', result: 'WON', by: 'L' });
    expect(end.cards.some(c => c.id === 9)).toBe(false);
  });

  it('format 3 and 2 read the same events', () => {
    expect(constructed(parseReplay(file(game, post, 'HPR3'))).steps).toStrictEqual(replay.steps);
    expect(constructed(parseReplay(file(game, [], 'HPR2')))).toMatchObject({ version: 2, steps: replay.steps });
  });

  it('a damaged line is skipped, the rest reads', () => {
    const damaged = [...game.slice(0, 40), 'V x ATK y', 'E 99 L', 'P', ...game.slice(40)];
    expect(constructed(parseReplay(file(damaged))).steps).toStrictEqual(replay.steps);
  });
});

describe('parseReplay and parseHpr', () => {
  it('parseHpr still refuses Constructed (AC3); parseReplay reads Battlegrounds as parseHpr does', () => {
    expect(parseHpr(file(game))).toStrictEqual({ ok: false, error: 'NOT_BATTLEGROUNDS' });
    const bg = fixture('battlegrounds-5th.web.hpr');
    const both = parseReplay(bg);
    const old = parseHpr(bg);
    if (!both.ok || !old.ok) throw new Error('not read');
    expect(both.replay).toStrictEqual({ kind: 'battlegrounds', ...old.replay });
  });

  it('the golden constructed-win of Hearthpulse', () => {
    const won = constructed(parseReplay(fixture('constructed-win.web.hpr')));
    expect(won.steps.map(s => s.frame.kind)).toEqual(['Start', 'TurnStart', 'End']);
    expect(won.steps.at(-1)?.frame).toMatchObject({ result: 'WON', playerTurn: 3 });
    expect(won.header.summary).toMatchObject({ mode: 'Ranked', format: 'FT_STANDARD' });
  });

  it('a Constructed file without a card is NO_STEPS; HPR5 Constructed is not a format', () => {
    expect(parseReplay(file(['T 1 L 0']))).toStrictEqual({ ok: false, error: 'NO_STEPS' });
    expect(parseReplay(file(game, [], 'HPR5'))).toStrictEqual({ ok: false, error: 'UNSUPPORTED_FORMAT' });
    expect(parseReplay('HPR4\n{"kind":"arena","events":1}\nT 1 L 0\n')).toStrictEqual({ ok: false, error: 'NOT_A_REPLAY' });
  });
});

/** The cards of the frame after `step`'s changes, built from the frame before (the contract's rule of changes). */
function replayChanges(prev: CnFrame | undefined, step: CnStep): Map<number, { zone: string; position: number; cardId: string; side: string }> {
  const out = new Map<number, { zone: string; position: number; cardId: string; side: string }>();
  for (const c of prev?.cards ?? []) if (!c.dying) out.set(c.id, { zone: c.zone, position: c.position, cardId: c.cardId, side: c.side });
  for (const ch of step.changes) {
    switch (ch.kind) {
      case 'show': out.set(ch.id, { zone: ch.zone, position: ch.position, cardId: ch.cardId, side: ch.side }); break;
      case 'leave':
      case 'gone': out.delete(ch.id); break;
      case 'move': { const c = out.get(ch.id); if (c) c.position = ch.position; break; }
      case 'die':
      case 'tag':
      case 'player':
      case 'deck':
        break;
    }
  }
  return out;
}

/** The step's changes take the frame before to this one; nothing hidden is face up (the invariant of every file). */
function checkInvariants(replay: AnyReplay): number {
  if (replay.kind !== 'constructed') throw new Error('not constructed');
  let checked = 0;
  replay.steps.forEach((step, i) => {
    const built = replayChanges(replay.steps[i - 1]?.frame, step);
    const frame = step.frame;
    expect([...built.keys()].sort((a, b) => a - b)).toEqual(frame.cards.map(c => c.id).sort((a, b) => a - b));
    for (const c of frame.cards) {
      const b = built.get(c.id);
      expect(b && { zone: b.zone, position: b.position, cardId: b.cardId }).toEqual({ zone: c.zone, position: c.position, cardId: c.cardId });
      if (c.side === 'O' && (c.zone === 'HAND' || c.zone === 'SECRET') && c.cardId !== '') {
        // An opponent's quest is face up (docs/match-replay.md); a secret never is before it went off.
        expect(c.zone).toBe('SECRET');
      }
      if (c.side === 'O' && c.zone === 'HAND') expect(c.cardId).toBe('');
      checked++;
    }
  });
  return checked;
}

describe('the invariant of the changes', () => {
  it('on the synthetic game', () => {
    expect(checkInvariants(constructed(parseReplay(file(game, post))))).toBeGreaterThan(100);
  });

  // The owner's games, from copies in a folder of `HP_OWNER_REPLAYS` (never in git); skipped without it.
  const dir = process.env['HP_OWNER_REPLAYS'];
  it.skipIf(dir === undefined)('on the owner\'s Constructed games', () => {
    let games = 0;
    let cards = 0;
    for (const name of readdirSync(dir ?? '.').filter(n => n.endsWith('.hpr'))) {
      const bytes = readFileSync(join(dir ?? '.', name));
      const text = bytes[0] === 0x1f ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
      if (!text.split('\n', 2)[1]?.includes('"kind":"constructed"')) continue;
      const replay = constructed(parseReplay(text));
      expect(replay.steps.at(-1)?.frame.kind, name).toBe('End');
      cards += checkInvariants(replay);
      games++;
    }
    expect(games).toBeGreaterThan(0);
    expect(cards).toBeGreaterThan(0);
  });
});
