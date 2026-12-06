import type { BgCard, BgFrame, BgStep } from '@hearthpulse/hpr';
import {
  BUTTONS, FRIENDLY_HERO, FRIENDLY_HERO_POWER, FRIENDLY_PLAY, HAND, LEADERBOARD, OPPOSING_HERO, OPPOSING_HERO_POWER,
  OPPOSING_PLAY, SPELL_TOKEN, handPlace, leaderPlace, slotPosition, type Vec3,
} from './layout.ts';
import type { Obj, ObjKind, SceneState, Tone } from './model.ts';
import { screenObjects, screenProbes } from './screens/objects.ts';

/** What the scene needs of a card from the pack's `cards.json`. */
export interface CardInfo {
  attack: number;
  health: number;
  golden: string | null;
  mechanics: readonly string[];
}
export type CardBook = Readonly<Record<string, CardInfo | undefined>>;

/** What a frame alone does not say and the steps before it do (design.md §Р1). */
export interface FrameContext {
  cards?: CardBook | undefined;
  /** Our hero power was used since the last `TurnStart`. */
  heroPowerUsed: boolean;
  /** In the tavern: the hero of the coming combat, whose tile the game moves out there too (recording 9:23). */
  nextOpponent?: string | undefined;
  /** A Duos game (the header's mode): the end screen's frames go by the team's place. */
  duos?: boolean | undefined;
}

/** The opponent's hero in a frame of a combat. */
function opponentOf(frame: BgFrame): string | undefined {
  return frame.cards.find((c) => c.side === 'O' && c.zone === 'PLAY' && c.type === 'HERO' && !c.dying)?.cardId;
}

/** Per step: the context its frame is drawn with. */
export function frameContexts(steps: readonly BgStep[], cards?: CardBook, duos = false): FrameContext[] {
  const coming: (string | undefined)[] = [];
  let next: string | undefined;
  for (let i = steps.length - 1; i >= 0; i--) {
    const frame = (steps[i] as BgStep).frame;
    if (frame.phase === 'Combat') next = opponentOf(frame) ?? next;
    coming[i] = frame.phase === 'Shop' ? next : undefined;
  }
  let used = false;
  return steps.map(({ frame }, i) => {
    if (frame.kind === 'TurnStart' || frame.kind === 'Start' || frame.phase !== 'Shop') used = false;
    if (frame.kind === 'HeroPower') used = true;
    return { cards, heroPowerUsed: used, nextOpponent: coming[i], duos };
  });
}

function blank(key: string, kind: ObjKind, at: Vec3, scale: number): Obj {
  return {
    key, kind, id: 0, side: null, cardId: '', x: at[0], y: at[1], z: at[2], scale, rot: 0, tilt: 0, alpha: 1,
    attack: 0, health: 0, armor: 0, attackTone: 'plain', healthTone: 'plain', tier: 0, golden: false, taunt: false,
    shield: 0, reborn: false, poisonous: false, venomous: false, windfury: false, stealth: false, frozen: false,
    deathrattle: false, partner: false, opponent: false, used: false, lift: 0, pop: 0, flash: 0, dissolve: 0, shake: 0, splat: 0,
    splatValue: 0,
  };
}

/** The base stats a card is compared with: the golden card's own when it is golden. */
function baseOf(card: BgCard, cards: CardBook | undefined): CardInfo | undefined {
  const info = cards?.[card.cardId];
  if (!info) return undefined;
  if (card.golden && info.golden) return cards[info.golden] ?? info;
  return info;
}

function tones(card: BgCard, cards: CardBook | undefined): { attackTone: Tone; healthTone: Tone } {
  const base = baseOf(card, cards);
  const attackTone: Tone = base && card.attack > base.attack ? 'buffed' : 'plain';
  let healthTone: Tone = 'plain';
  if (card.damaged) healthTone = 'damaged';
  else if (base && card.health > base.health) healthTone = 'buffed';
  return { attackTone, healthTone };
}

/** The scene object of a card of the frame at `at`. */
export function cardObj(card: BgCard, kind: ObjKind, at: Vec3, scale: number, cards: CardBook | undefined): Obj {
  const o = blank(`c${card.id}`, kind, at, scale);
  const info = cards?.[card.cardId];
  return {
    ...o,
    id: card.id,
    side: card.side,
    cardId: card.cardId,
    attack: card.attack,
    health: card.health,
    armor: card.armor,
    ...tones(card, cards),
    tier: card.tier,
    golden: card.golden,
    taunt: card.taunt,
    shield: card.divineShield ? 1 : 0,
    reborn: card.reborn,
    poisonous: card.poisonous,
    venomous: card.venomous && !card.poisonous,
    windfury: card.windfury,
    stealth: card.stealth,
    frozen: card.frozen,
    deathrattle: info?.mechanics.includes('DEATHRATTLE') ?? false,
    partner: card.side === 'P',
  };
}

function row(cards: readonly BgCard[]): BgCard[] {
  return [...cards].sort((a, b) => (a.side === b.side ? a.position - b.position || a.id - b.id : a.side === 'L' ? -1 : 1));
}

/**
 * The still scene of a frame: exactly its cards (dying ones left out: they are only seen in their animation),
 * Bob's side only in the tavern, the opponent's only in combat, our partner's in our row (AC15).
 */
export function snapshot(frame: BgFrame, ctx: FrameContext): SceneState {
  const { cards } = ctx;
  const shop = frame.phase === 'Shop';
  const combat = frame.phase === 'Combat';
  const objects: Record<string, Obj> = {};
  const put = (o: Obj): void => {
    objects[o.key] = o;
  };
  const live = frame.cards.filter((c) => !c.dying);
  const inPlay = (side: string): BgCard[] => live.filter((c) => c.side === side && c.zone === 'PLAY');

  // Heroes and hero powers.
  for (const c of live) {
    if (c.zone !== 'PLAY') continue;
    if (c.type === 'HERO') {
      if (c.side === 'L') put(cardObj(c, 'hero', FRIENDLY_HERO.center, FRIENDLY_HERO.scale, cards));
      // The game shows no tavern tier on the opponent's hero in combat (recording 0:14, 8:10.9, 14:39).
      else if (c.side === 'O' && combat) put({ ...cardObj(c, 'hero', OPPOSING_HERO.center, OPPOSING_HERO.scale, cards), tier: 0 });
    } else if (c.type === 'HERO_POWER') {
      if (c.side === 'L') {
        put({ ...cardObj(c, 'heroPower', FRIENDLY_HERO_POWER.center, FRIENDLY_HERO_POWER.scale, cards), used: ctx.heroPowerUsed });
      } else if (c.side === 'O' && combat) {
        put(cardObj(c, 'heroPower', OPPOSING_HERO_POWER.center, OPPOSING_HERO_POWER.scale, cards));
      }
    }
  }

  // Our row (with the partner's cards in Duos), Bob's offer, the opponent's row.
  const ours = row([...inPlay('L'), ...inPlay('P')].filter((c) => c.type === 'MINION'));
  ours.forEach((c, i) => {
    put(cardObj(c, 'minion', slotPosition(FRIENDLY_PLAY, i, ours.length), FRIENDLY_PLAY.scale, cards));
  });
  if (shop) {
    const offer = row(inPlay('B').filter((c) => c.type !== 'HERO' && c.type !== 'HERO_POWER'));
    offer.forEach((c, i) => {
      const kind: ObjKind = c.type === 'MINION' ? 'minion' : 'spell';
      const [x, y, z] = slotPosition(OPPOSING_PLAY, i, offer.length);
      // A tavern spell's token stands a little above the slot center (recording 0:21).
      put(cardObj(c, kind, [x, y, kind === 'spell' ? z + SPELL_TOKEN.dz : z], OPPOSING_PLAY.scale, cards));
    });
  }
  if (combat) {
    const theirs = row(inPlay('O').filter((c) => c.type === 'MINION'));
    theirs.forEach((c, i) => {
      put(cardObj(c, 'minion', slotPosition(OPPOSING_PLAY, i, theirs.length), OPPOSING_PLAY.scale, cards));
    });
  }

  // Our trinkets, quest and its reward: their own sockets (BG_Trinket1/2, then beside them).
  const extras = live.filter(
    (c) => c.side === 'L' && (c.zone === 'SECRET' || (c.zone === 'PLAY' && c.type !== 'MINION'
      && c.type !== 'HERO' && c.type !== 'HERO_POWER')),
  );
  const sockets: Vec3[] = [[-9.35, 0.1524, -8.62], [-10.22, 0.1524, -7.83], [-9.8, 0.3124, -8.07], [-10.9, 0.15, -8.9]];
  extras.sort((a, b) => a.position - b.position || a.id - b.id).forEach((c, i) => {
    const at = sockets[Math.min(i, sockets.length - 1)] ?? FRIENDLY_HERO.center;
    put(cardObj(c, 'trinket', at, 0.7, cards));
  });

  // Our hand: in every phase, as in the game.
  const hand = live.filter((c) => c.side === 'L' && c.zone === 'HAND').sort((a, b) => a.position - b.position || a.id - b.id);
  hand.forEach((c, i) => {
    const { pos, rot } = handPlace(i, hand.length);
    put({ ...cardObj(c, 'hand', pos, HAND.cardScale, cards), rot });
  });

  // Bob and the tavern buttons.
  if (shop) {
    put({ ...blank('bob', 'bob', OPPOSING_HERO.center, OPPOSING_HERO.scale), cardId: 'TB_BaconShopBob', tier: frame.tier });
    const frozen = live.some((c) => c.side === 'B' && c.frozen);
    if (frame.tier < 6) {
      put({ ...blank('btn:upgrade', 'button', BUTTONS.upgrade.center, BUTTONS.upgrade.scale), cardId: `TB_BaconShopTechUp0${Math.min(Math.max(frame.tier + 1, 2), 7)}_Button` });
    }
    put({ ...blank('btn:refresh', 'button', BUTTONS.refresh.center, BUTTONS.refresh.scale), cardId: 'TB_BaconShop_8p_Reroll_Button' });
    put({ ...blank('btn:freeze', 'button', BUTTONS.freeze.center, BUTTONS.freeze.scale), cardId: 'TB_BaconShopLockAll_Button', used: frozen });
  }

  // The hero choice, the offered cards, the end screen, the combat table's corners (screens/).
  screenObjects(frame, blank, put, ctx.duos === true);

  // Leaderboard tiles by place; the opponent's tile is marked in its combat and in the tavern before it.
  const against = combat ? opponentOf(frame) : shop ? ctx.nextOpponent : undefined;
  [...frame.leaderboard].sort((a, b) => a.place - b.place || a.slot - b.slot).forEach((l, i) => {
    const opponent = against !== undefined && !l.local && l.heroCardId === against;
    const [x, y, z] = leaderPlace(i);
    put({
      // The opponent's tile stands out to the right, as in the game.
      ...blank(`lead:${l.slot}`, 'leader', [opponent ? x + LEADERBOARD.opponent : x, y, z], LEADERBOARD.scale),
      cardId: l.heroCardId,
      health: l.health,
      armor: l.armor,
      tier: l.tier,
      used: l.dead,
      opponent,
    });
  });

  return {
    phase: frame.phase,
    board: combat ? 'combat' : 'tavern',
    gold: Math.max(frame.gold, 0),
    maxGold: frame.maxGold,
    tier: frame.tier,
    place: frame.kind === 'End' ? frame.place : 0,
    objects,
  };
}

/**
 * One object of every kind and look (both frames, every keyword, a splat), built once so their shaders compile
 * before the first step plays instead of in the middle of a combat.
 */
export function probes(): Obj[] {
  const at: Vec3 = [-7.8, -20, -5];
  // Bob's offers (side B) with a tier: their tier flags compile too.
  const minion = (key: string, golden: boolean): Obj => ({
    ...blank(key, 'minion', at, 1), side: 'B', tier: 1, cardId: '', golden, taunt: true, shield: 1, reborn: true, poisonous: !golden,
    venomous: golden, windfury: true, stealth: true, frozen: true, deathrattle: true, splat: 1, splatValue: 1,
  });
  return [
    minion('probe:minion', false),
    minion('probe:golden', true),
    { ...blank('probe:hero', 'hero', at, 1), cardId: '', armor: 1, splat: 1, splatValue: 1 },
    { ...blank('probe:bob', 'bob', at, 1), cardId: '', tier: 1 },
    { ...blank('probe:power', 'heroPower', at, 1), cardId: '' },
    { ...blank('btn:upgrade', 'button', at, 1), cardId: '' },
    { ...blank('btn:refresh', 'button', at, 1), cardId: '' },
    { ...blank('btn:freeze', 'button', at, 1), cardId: '' },
    ...(['spell', 'hand', 'choice', 'trinket', 'leader'] as const).map((k) => ({ ...blank(`probe:${k}`, k, at, 1), cardId: '', side: 'B' as const, tier: 1 })),
    ...screenProbes(blank, at),
  ];
}

/** The state the game shows before the first step: an empty tavern table. */
export function emptyState(): SceneState {
  return { phase: 'Start', board: 'tavern', gold: 0, maxGold: 0, tier: 0, place: 0, objects: {} };
}
