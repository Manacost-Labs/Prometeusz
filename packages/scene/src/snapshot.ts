import type { BgCard, BgFrame, BgHeroSlot, BgPrices, BgSigil, BgStep, DuosSide } from '@hearthpulse/hpr';
import { teamTiles, type Team } from './duo-teams.ts';
import { badgeOf } from './minion-marks.ts';
import {
  BUTTONS, DUO_PORTAL, FRIENDLY_HERO, FRIENDLY_PLAY, HAND, LEADERBOARD, OPPOSING_HERO,
  OPPOSING_PLAY, extraZones, handPlace, leaderPlace, powerZone, slotPosition, type Vec3, type Zone,
} from './layout.ts';
import { DETAILS_AT_REST, type Obj, type ObjKind, type SceneState, type Tone } from './model.ts';
import { screenObjects, screenProbes } from './screens/objects.ts';

/** What the scene needs of a card from the pack's `cards.json`. */
export interface CardInfo {
  attack: number;
  health: number;
  golden: string | null;
  mechanics: readonly string[];
  techLevel?: number;
  normal?: string | null;
  /** A hero's starting armor (P2h). */
  armor?: number;
  /** A legendary minion or tavern spell (its dragon); absent otherwise and in an older pack. */
  elite?: boolean;
}
export type CardBook = Readonly<Record<string, CardInfo | undefined>>;

/** What a frame alone does not say and the steps before it do (design.md §Р1). */
export interface FrameContext {
  cards?: CardBook | undefined;
  /** Our hero power was used since the last `TurnStart`. */
  heroPowerUsed: boolean;
  usedPowers?: readonly number[];
  /** In the tavern: the hero of the coming combat, whose tile the game moves out there too (recording 9:23). */
  nextOpponent?: string | undefined;
  /**
   * In the tavern: the hero of the last combat, whose tile the game outlines red (recording 20.5, 32.5, 47.5, 9:08: the
   * last opponent outlined, the next one moved out; QA P4h (a)).
   */
  lastOpponent?: string | undefined;
  /** The share of the 16:9 frame's width on screen, 1 when absent (`SceneSteps.setVisible`). */
  visible?: number | undefined;
  /** A Duos game (the header's mode): the end screen's frames go by the team's place. */
  duos?: boolean | undefined;
  /** The teams of a Duos leaderboard, when the file tells them and the pack has their tile (`duo-teams.ts`). */
  teams?: readonly Team[] | null | undefined;
  /** The Duos partner's hero (the header's `partnerHeroCardId`): beside ours on the end screen; absent in an older file. */
  partnerHero?: string | undefined;
  /** The pack has the Duos portal. */
  portal?: boolean | undefined;
  /** Which team's minions occupy the friendly slots. Our hero, hand and trinkets always remain ours. */
  focus?: DuosSide | undefined;
  /**
   * The leaderboard frame glows: from the first combat on (recording 0:13.5; it stays until the player points at the
   * leaderboard, 9:08, which the file does not say).
   */
  glow?: boolean;
  /**
   * The id of a hero the combat's end knocked out (`knockedOutIn`): gone from the table until it turns (video 880.183
   * -> 881.15); our own stays gone on the end screen.
   */
  knockedOut?: number | undefined;
  /** The side of `knockedOut`: its socket shows its back plate (`SceneState.crater`). */
  knockedSide?: 'L' | 'O' | undefined;
  /**
   * A hero the fight killed before its end in the log (`knockedOutBefore`): drawn as it was before the deadly damage,
   * alive, until the combat end knocks it out. Of a combat's end that knocks nobody out, the hero hit, with the health
   * and armor the hit leaves it (`hurtAt`).
   */
  held?: BgCard | undefined;
  /** The lobby's minion types (the header's `summary.tribes`): the hero choice's banner writes them. */
  minionTypes?: readonly string[] | undefined;
  /** The hero choice's slots (the step's `H` lines, P1b): its reroll tokens, rerolls and locked heroes. */
  heroSlots?: readonly BgHeroSlot[] | undefined;
  /**
   * The lobby has a Deity (the header's `deityDbfId`, P1b): its medallion over the heroes, in an older file without
   * sigils (no `deitySigils` in its header).
   */
  deity?: boolean | undefined;
  /**
   * The Deity's sigils shown after the step (`sigilsOf`, P1c), in a file that has any or whose header says it writes
   * them (`deitySigils`): the medallions go by them, none without one (and not by `deity`), and their cards are no
   * trinkets.
   */
  sigils?: readonly BgSigil[] | undefined;
  /** The tavern's prices after the step (`drawnPrices`); absent in an older file: no coins. */
  prices?: BgPrices | undefined;
}

/** The `H` lines of a step of the hero choice. */
export function heroSlotsOf(step: BgStep): BgHeroSlot[] {
  return step.frame.choice?.kind === 'HERO' ? step.changes.filter((c): c is BgHeroSlot => c.kind === 'heroSlot') : [];
}

/** A knock-out of the combat end `i`: the hero and, when its death came before `f`, the steps that hold it alive. */
interface KnockOut {
  id: number;
  side: 'L' | 'O';
  held?: { card: BgCard; from: number } | undefined;
}

/**
 * The hero a combat end (step `i`) knocks out, by the fight's end in the log (review P4h M1): dead in its frame, right
 * after `f` or before it (`knockedOutBefore`), and alive when the combat started (a ghost at 0 still fights).
 */
function knockedOutIn(steps: readonly BgStep[], i: number): KnockOut | undefined {
  const frame = (steps[i] as BgStep).frame;
  const amount = frame.result === 'WIN' ? frame.dealt : frame.result === 'LOSS' ? frame.taken : 0;
  if (amount <= 0) return undefined;
  const side = frame.result === 'WIN' ? 'O' : 'L';
  let start = i;
  while (start > 0 && (steps[start] as BgStep).frame.kind !== 'CombatStart') start--;
  const hero = frame.cards.find((c) => c.side === side && c.zone === 'PLAY' && c.type === 'HERO');
  if (!hero) return knockedOutBefore(steps, start, i, side);
  const before = (steps[start] as BgStep).frame.cards.find((c) => c.id === hero.id) ?? hero;
  if (before.health + before.armor <= 0) return undefined;
  const after = hero.health + hero.armor <= 0 || hero.dying;
  const diesNext = steps[i + 1]?.changes.some((c) => c.kind === 'die' && c.id === hero.id) ?? false;
  return after || diesNext ? { id: hero.id, side } : undefined;
}

const alive = (c: BgCard): boolean => c.health + c.armor > 0 && !c.dying;

/**
 * The losing hero whose `V DAMAGE` and `Y` came in `M DEATHS` steps before `f` (7 of the owner's 13 hero deaths, P4i):
 * held as it last was alive from the first frame that shows it dead until the combat end, which knocks it out.
 */
function knockedOutBefore(steps: readonly BgStep[], start: number, i: number, side: 'L' | 'O'): KnockOut | undefined {
  for (let j = start + 1; j < i; j++) {
    const step = steps[j] as BgStep;
    const dead = step.frame.cards.find((c) => c.side === side && c.zone === 'PLAY' && c.type === 'HERO' && c.dying
      && step.changes.some((ch) => ch.kind === 'die' && ch.id === c.id));
    if (!dead) continue;
    const first = (steps[start] as BgStep).frame.cards.find((c) => c.id === dead.id);
    if (!first || !alive(first)) return undefined;
    let card = first;
    let from = start + 1;
    for (let k = start + 1; k <= j; k++) {
      const c = (steps[k] as BgStep).frame.cards.find((x) => x.id === dead.id);
      if (!c || !alive(c)) break;
      card = c;
      from = k + 1;
    }
    return { id: dead.id, side, held: { card, from } };
  }
  return undefined;
}

/** A tag of the card `id` after step `i`: its last `V` line, or the `E` line that showed it (without the tag: 0). */
function tagAfter(steps: readonly BgStep[], i: number, id: number, tag: string): number {
  for (let j = i; j >= 0; j--) {
    const c = (steps[j] as BgStep).changes.findLast((x) => (x.kind === 'tag' && x.id === id && x.tag === tag) || (x.kind === 'show' && x.id === id));
    if (c) return c.kind === 'tag' ? c.value : c.kind === 'show' ? c.tags[tag] ?? 0 : 0;
  }
  return 0;
}

/**
 * The hero hit at the combat end `i` as the hit leaves it. The file writes its `V DAMAGE` and `V ARMOR` after the
 * result (docs/hpr.md), so they are among the next step's changes and its number fell only as the table turned; in the
 * game it falls with the blow. Null when they are not there, or are more than the combat's damage: another loss.
 */
function hurtAt(steps: readonly BgStep[], i: number): BgCard | null {
  const frame = (steps[i] as BgStep).frame;
  const amount = frame.result === 'WIN' ? frame.dealt : frame.result === 'LOSS' ? frame.taken : 0;
  const side = frame.result === 'WIN' ? 'O' : 'L';
  const hero = frame.cards.find((c) => c.side === side && c.zone === 'PLAY' && c.type === 'HERO' && !c.dying);
  const after = steps[i + 1]?.changes ?? [];
  if (amount <= 0 || !hero) return null;
  const gone = after.findIndex((c) => (c.kind === 'leave' || c.kind === 'show') && c.id === hero.id);
  const lines = gone < 0 ? after : after.slice(0, gone);
  const first = (tag: string, now: number, sign: 1 | -1): number => {
    const c = lines.find((x) => x.kind === 'tag' && x.id === hero.id && x.tag === tag && (x.value - now) * sign > 0);
    return c?.kind === 'tag' ? (c.value - now) * sign : 0;
  };
  const armor = first('ARMOR', hero.armor, -1);
  const health = first('DAMAGE', tagAfter(steps, i, hero.id, 'DAMAGE'), 1);
  if (armor + health <= 0 || armor + health > amount) return null;
  return { ...hero, armor: hero.armor - armor, health: hero.health - health, damaged: hero.damaged || health > 0 };
}

/** The opponent's hero in a frame of a combat. */
function opponentOf(frame: BgFrame): string | undefined {
  return frame.cards.find((c) => c.side === 'O' && c.zone === 'PLAY' && c.type === 'HERO' && !c.dying)?.cardId;
}

/** Whose tile stands out: the opponent of a combat, in the tavern the next one. */
export function nextOpponent(frame: BgFrame, ctx: Pick<FrameContext, 'nextOpponent'>): string | undefined {
  return frame.phase === 'Combat' ? opponentOf(frame) : frame.phase === 'Shop' ? ctx.nextOpponent : undefined;
}

/**
 * Attacks by a windfury minion right after its own attack of the same combat (deaths, summons and triggers may stand
 * between): the client's windfury reminder plays there (`fx/track.ts`). A mark on the replay's own steps, made with the
 * contexts, because a step's effects see that step alone.
 */
const secondAttacks = new WeakSet<BgStep>();
export function secondAttack(step: BgStep): boolean {
  return secondAttacks.has(step);
}

function markSecondAttacks(steps: readonly BgStep[]): void {
  let before: number | undefined;
  for (const step of steps) {
    const { frame } = step;
    if (frame.kind === 'CombatStart' || frame.phase !== 'Combat') before = undefined;
    if (frame.kind !== 'Attack') continue;
    const id = frame.actor?.id;
    if (id !== undefined && id === before && frame.actor?.windfury && frame.actor.type === 'MINION') {
      secondAttacks.add(step);
      // The pair is done: a third attack (the row came round to it again) is a first one.
      before = undefined;
    } else before = id;
  }
}

/** Per step: the context its frame is drawn with. */
export function frameContexts(
  steps: readonly BgStep[], cards?: CardBook, duos = false, minionTypes: readonly string[] = [], deity = false,
  sigils: readonly (readonly BgSigil[])[] = [], sigilsWritten = false, prices: readonly BgPrices[] = [],
): FrameContext[] {
  // A file with the Deity's sigil (P1c) draws the medallions by it, and so does a file that says it writes them (the
  // header's `deitySigils`, review P4l m1): there a lobby whose Deity has no sigil shows no medallion. An older file
  // without sigil lines cannot tell and goes by the header's Deity, as before.
  markSecondAttacks(steps);
  const bySigil = sigilsWritten || sigils.some((list) => list.length > 0);
  const coming: (string | undefined)[] = [];
  let next: string | undefined;
  for (let i = steps.length - 1; i >= 0; i--) {
    const frame = (steps[i] as BgStep).frame;
    if (frame.phase === 'Combat') next = opponentOf(frame) ?? next;
    coming[i] = frame.phase === 'Shop' ? next : undefined;
  }
  let used: number[] = [];
  let glow = false;
  let knocked: KnockOut | undefined;
  let last: string | undefined;
  const outs = new Map<number, KnockOut>();
  const held = new Map<number, BgCard>();
  steps.forEach(({ frame }, i) => {
    if (frame.kind !== 'CombatEnd') return;
    const ko = knockedOutIn(steps, i);
    if (!ko) {
      const hurt = hurtAt(steps, i);
      if (hurt) held.set(i, hurt);
      return;
    }
    outs.set(i, ko);
    if (ko.held) for (let k = ko.held.from; k < i; k++) held.set(k, ko.held.card);
  });
  return steps.map((step, i) => {
    const frame = step.frame;
    if (frame.phase === 'Combat') last = opponentOf(frame) ?? last;
    if (frame.kind === 'TurnStart' || frame.kind === 'Start') used = [];
    if (frame.kind === 'HeroPower') used = [...used, frame.actor?.id ?? 0];
    if (frame.kind === 'CombatStart') glow = true;
    if (frame.kind === 'TurnStart' || frame.kind === 'CombatStart') knocked = undefined;
    if (frame.kind === 'CombatEnd') knocked = outs.get(i) ?? knocked;
    return {
      cards, heroPowerUsed: used.length > 0, usedPowers: used, nextOpponent: coming[i], lastOpponent: frame.phase === 'Shop' ? last : undefined, glow, duos,
      knockedOut: knocked?.id, knockedSide: knocked?.side, held: held.get(i), minionTypes,
      ...(frame.choice?.kind === 'HERO' && { heroSlots: heroSlotsOf(step) }),
      ...(bySigil ? { sigils: sigils[i] ?? [] } : deity && { deity }),
      ...(prices[i] && { prices: prices[i] }),
    };
  });
}

export function blank(key: string, kind: ObjKind, at: Vec3, scale: number): Obj {
  return {
    key, kind, id: 0, side: null, cardId: '', x: at[0], y: at[1], z: at[2], scale, rot: 0, tilt: 0, roll: 0, alpha: 1,
    attack: 0, health: 0, armor: 0, attackTone: 'plain', healthTone: 'plain', tier: 0, price: -1, golden: false, premium: 0, taunt: false,
    shield: 0, reborn: false, poisonous: false, venomous: false, windfury: false, stealth: false, frozen: false, immune: false, silenced: false, dormant: false, lifesteal: false, elusive: false, enraged: false, asleep: false,
    deathrattle: false, trigger: false, badge: '', partner: false, opponent: false, used: false, rank: 0, team: 0, ours: false, fighting: false, maxHealth: 0,
    lift: 0, pop: 0, flash: 0, dissolve: 0, summon: 0, hurt: 0, outline: 0, sheath: 0, splat: 0, splatValue: 0,
    ...DETAILS_AT_REST,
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

/** Older BG uploads sometimes have only the premium card id, without PREMIUM. */
export function goldenCard(card: BgCard, info?: CardInfo): boolean {
  return card.golden || (card.type === 'MINION' && (!!info?.normal || /_G$|^TB_BaconUps_/.test(card.cardId)));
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
    tier: card.tier || (card.side === 'B' ? info?.techLevel ?? 0 : 0),
    golden: goldenCard(card, info),
    premium: 'premium' in card && typeof card.premium === 'number' ? card.premium : 0,
    taunt: card.taunt,
    shield: card.divineShield ? 1 : 0,
    reborn: card.reborn,
    poisonous: card.poisonous,
    venomous: card.venomous && !card.poisonous,
    windfury: card.windfury,
    stealth: card.stealth,
    frozen: card.frozen,
    deathrattle: info?.mechanics.includes('DEATHRATTLE') ?? false,
    trigger: info?.mechanics.includes('TRIGGER_VISUAL') ?? false,
    badge: badgeOf(info?.mechanics),
    elite: (kind === 'minion' || kind === 'spell') && info?.elite === true,
    partner: card.side === 'P',
  };
}

function row(cards: readonly BgCard[]): BgCard[] {
  return [...cards].sort((a, b) => (a.side === b.side ? a.position - b.position || a.id - b.id : a.side === 'L' ? -1 : 1));
}

/**
 * The still scene of a frame: exactly its cards (dying ones left out: they are only seen in their animation),
 * Bob's side only in the tavern, the opponent's only in combat, one friendly board at a time (AC15).
 */
export function snapshot(frame: BgFrame, ctx: FrameContext): SceneState {
  const { cards } = ctx;
  const shop = frame.phase === 'Shop';
  const combat = frame.phase === 'Combat';
  const objects: Record<string, Obj> = {};
  const put = (o: Obj): void => {
    objects[o.key] = o;
  };
  // A hero the fight killed before `f` stands as it last was until the combat end knocks it out (`held`).
  const held = ctx.held;
  const live = frame.cards.flatMap((c) => (held && c.id === held.id ? [held] : c.dying ? [] : [c]));
  // A step after its `Y` has no card of it left (review P4i m2): it stands there too.
  if (held && !frame.cards.some((c) => c.id === held.id)) live.push(held);
  const inPlay = (side: string): BgCard[] => live.filter((c) => c.side === side && c.zone === 'PLAY');

  // On the hero choice the game shows neither our hero and its power nor the leaderboard (recording 0:02): the
  // screen of the choice stands over the table.
  const heroChoice = frame.choice?.kind === 'HERO';

  const prices = ctx.prices;
  const coin = (id: number): number => prices?.cards.get(id) ?? -1;

  // Multiple hero powers can coexist. Keep each target distinct during combat and on seek.
  const powers = { L: inPlay('L').filter(c => c.type === 'HERO_POWER'), O: inPlay('O').filter(c => c.type === 'HERO_POWER') };
  // Heroes and hero powers.
  for (const c of live) {
    if (c.zone !== 'PLAY') continue;
    if (heroChoice && c.side === 'L') continue;
    if (c.type === 'HERO' && c.id === ctx.knockedOut) continue;
    if (c.type === 'HERO') {
      if (c.side === 'L') put(cardObj(c, 'hero', FRIENDLY_HERO.center, FRIENDLY_HERO.scale, cards));
      // The game shows no tavern tier on the opponent's hero in combat (recording 0:14, 8:10.9, 14:39).
      else if (c.side === 'O' && combat) put({ ...cardObj(c, 'hero', OPPOSING_HERO.center, OPPOSING_HERO.scale, cards), tier: 0 });
    } else if (c.type === 'HERO_POWER') {
      if (c.side !== 'L' && !(c.side === 'O' && combat)) continue;
      const group = powers[c.side];
      const zone = powerZone(c.side, group.indexOf(c));
      put({ ...cardObj(c, 'heroPower', zone.center, zone.scale, cards), price: c.side === 'L' ? coin(c.id) : -1,
        used: c.side === 'L' && ctx.heroPowerUsed && (group.length === 1 || !ctx.usedPowers || ctx.usedPowers.includes(c.id)) });
    }
  }

  // P and L both number slots from one. Concatenating the two would put up to fourteen minions on one board.
  const partner = combat && frame.cards.some(c => c.side === 'P' && c.type === 'MINION' && c.zone === 'PLAY');
  const ours = row(inPlay(partner && ctx.focus !== 'L' ? 'P' : 'L').filter((c) => c.type === 'MINION'));
  ours.forEach((c, i) => {
    put(cardObj(c, 'minion', slotPosition(FRIENDLY_PLAY, i, ours.length), FRIENDLY_PLAY.scale, cards));
  });
  if (shop) {
    const offer = row(inPlay('B').filter((c) => c.type !== 'HERO' && c.type !== 'HERO_POWER'));
    offer.forEach((c, i) => {
      const kind: ObjKind = c.type === 'MINION' ? 'minion' : 'spell';
      put({ ...cardObj(c, kind, slotPosition(OPPOSING_PLAY, i, offer.length), OPPOSING_PLAY.scale, cards), price: kind === 'spell' ? coin(c.id) : -1 });
    });
  }
  if (combat) {
    const theirs = row(inPlay('O').filter((c) => c.type === 'MINION'));
    theirs.forEach((c, i) => {
      put(cardObj(c, 'minion', slotPosition(OPPOSING_PLAY, i, theirs.length), OPPOSING_PLAY.scale, cards));
    });
  }

  // Our trinkets in the zones of the client, in the order they came (the first is the lesser one), then the quest
  // reward and what else stands beside the hero. The Deity's sigil (a secret of ours too) is its medallion, no trinket.
  const sigil = new Set(ctx.sigils?.map((s) => s.id));
  const extras = live.filter(
    (c) => c.side === 'L' && !sigil.has(c.id) && (c.zone === 'SECRET' || (c.zone === 'PLAY' && c.type !== 'MINION'
      && c.type !== 'HERO' && c.type !== 'HERO_POWER')),
  ).sort((a, b) => a.position - b.position || a.id - b.id);
  const trinkets = extras.filter((c) => c.type === 'BATTLEGROUND_TRINKET');
  const others = extras.filter((c) => c.type !== 'BATTLEGROUND_TRINKET');
  const beside = (side: 'L' | 'O', first: readonly BgCard[], rest: readonly BgCard[]): void => {
    const zones = extraZones(side, first.length, rest.length);
    [...first, ...rest].forEach((c, i) => {
      const z = zones[i] as Zone;
      put(cardObj(c, 'trinket', z.center, z.scale, cards));
    });
  };
  beside('L', trinkets, others);

  // Some opponents have a reward or trinket instead of a power. Only show public combat entities.
  if (combat) {
    const theirs = inPlay('O');
    beside('O', theirs.filter((c) => c.type === 'BATTLEGROUND_TRINKET'), theirs.filter((c) => c.type === 'BATTLEGROUND_QUEST_REWARD'));
  }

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
    // A file with prices says whether the button is there: its price goes with it.
    if (prices && prices.refresh !== null ? prices.upgrade !== null : frame.tier < 6) {
      put({ ...blank('btn:upgrade', 'button', BUTTONS.upgrade.center, BUTTONS.upgrade.scale), cardId: `TB_BaconShopTechUp0${Math.min(Math.max(frame.tier + 1, 2), 7)}_Button`, price: prices?.upgrade ?? -1 });
    }
    put({ ...blank('btn:refresh', 'button', BUTTONS.refresh.center, BUTTONS.refresh.scale), cardId: 'TB_BaconShop_8p_Reroll_Button', price: prices?.refresh ?? -1 });
    put({ ...blank('btn:freeze', 'button', BUTTONS.freeze.center, BUTTONS.freeze.scale), cardId: 'TB_BaconShopLockAll_Button', used: frozen, price: prices?.freeze ?? -1 });
  }

  // The hero choice, the offered cards, the end screen, the combat table's corners (screens/).
  screenObjects(frame, blank, put, ctx.duos === true, cards, ctx.minionTypes, ctx.heroSlots, ctx.deity === true, ctx.sigils, ctx.visible, ctx.partnerHero);

  // The Duos portal, in the tavern, where cards go through it (whether it stands in a combat too is not known).
  if (ctx.portal && shop && !heroChoice) put({ ...blank('portal', 'portal', DUO_PORTAL.center, DUO_PORTAL.scale), cardId: ctx.partnerHero ?? '' });

  // Leaderboard tiles by place. In a combat its opponent's tile stands out to the right and is outlined red; in the
  // tavern the next opponent's stands out and the last one's is outlined (recording 20.5, 32.5, 47.5, 9:08; QA P4h (a)).
  // The first four places carry their icon (the crown, then 2-4), the two heroes of a combat their swords (0:14).
  const next = nextOpponent(frame, ctx);
  const outlined = combat ? next : shop ? ctx.lastOpponent : undefined;
  const rows = heroChoice ? [] : frame.leaderboard;
  if (ctx.teams) teamTiles(rows, ctx.teams, { next, outlined, combat }, (id) => cards?.[id]?.health ?? 0, blank).forEach(put);
  else [...rows].sort((a, b) => a.place - b.place || a.slot - b.slot).forEach((l, i) => {
    const out = next !== undefined && !l.local && l.heroCardId === next;
    const opponent = outlined !== undefined && !l.local && l.heroCardId === outlined;
    const [x, y, z] = leaderPlace(i);
    put({
      ...blank(`lead:${l.slot}`, 'leader', [out ? x + LEADERBOARD.opponent : x, y, z], LEADERBOARD.scale),
      cardId: l.heroCardId,
      health: l.health,
      armor: l.armor,
      tier: l.tier,
      used: l.dead,
      opponent,
      rank: l.place >= 1 && l.place <= 4 ? l.place : 0,
      ours: l.local,
      fighting: combat && (out || l.local),
      maxHealth: Math.max(cards?.[l.heroCardId]?.health ?? 0, l.health, 1),
    });
  });

  return {
    phase: frame.phase,
    board: combat ? 'combat' : 'tavern',
    gold: Math.max(frame.gold, 0),
    maxGold: frame.maxGold,
    tier: frame.tier,
    place: frame.kind === 'End' ? frame.place : 0,
    glow: ctx.glow === true ? 1 : 0,
    // Until the table turns to a new turn (the board says whether it is drawn).
    crater: ctx.knockedOut !== undefined ? (ctx.knockedSide ?? '') : '',
    objects,
  };
}

/**
 * One object of every kind and look (both frames, every keyword, a splat), built once so their shaders compile
 * before the first step plays instead of in the middle of a combat. `prices`: the replay's file has them, its coins too.
 */
export function probes(prices = false): Obj[] {
  const price = prices ? 0 : -1;
  const at: Vec3 = [-7.8, -20, -5];
  // Bob's offers (side B) with a tier: their tier flags compile too. A long attack: the pill under it.
  const minion = (key: string, golden: boolean): Obj => ({
    ...blank(key, 'minion', at, 1), side: 'B', tier: 1, cardId: '', golden, taunt: true, shield: 1, reborn: true, poisonous: !golden,
    venomous: golden, windfury: true, stealth: true, frozen: true, deathrattle: true, splat: 1, splatValue: 1, summon: 1,
    outline: 1, attack: 100,
  });
  return [
    minion('probe:minion', false),
    minion('probe:golden', true),
    // With attack: its gem (template `heroAttack`) is shown, so the compile does not skip it (review P4f m6).
    { ...blank('probe:hero', 'hero', at, 1), cardId: '', attack: 1, armor: 1, splat: 1, splatValue: 1 },
    { ...blank('probe:bob', 'bob', at, 1), cardId: '', tier: 1 },
    { ...blank('probe:power', 'heroPower', at, 1), cardId: '', price },
    { ...blank('btn:upgrade', 'button', at, 1), cardId: '', price },
    { ...blank('btn:refresh', 'button', at, 1), cardId: '', price },
    { ...blank('btn:freeze', 'button', at, 1), cardId: '', price },
    // The live tile with armor: its armor bar compiles too (P4h).
    ...(['spell', 'hand', 'choice', 'trinket', 'leader'] as const).map((k) => ({
      ...blank(`probe:${k}`, k, at, 1), cardId: '', side: 'B' as const, tier: 1, frozen: true, rank: 1, fighting: true, opponent: true, armor: 1, price: k === 'spell' ? price : -1,
    })),
    // The Constructed stand-ins (P4r): a weapon with its numbers, a counter.
    { ...blank('probe:weapon', 'weapon', at, 1), cardId: '', attack: 1, health: 1 },
    { ...blank('probe:counter', 'counter', at, 1), cardId: '', attack: 1, health: 1 },
    // A dead hero's tile: the skull (the live one above shows the bar, the crown, the swords and the glow).
    { ...blank('probe:leaderDead', 'leader', at, 1), cardId: '', used: true, rank: 2 },
    { ...blank('probe:portal', 'portal', at, 1), cardId: '' },
    // A Duos team's tile, where the pack has it.
    { ...blank('probe:team', 'leader', at, 1), cardId: '', team: 1, armor: 1, rank: 1, opponent: true, fighting: true },
    ...screenProbes(blank, at),
  ];
}

/** The state the game shows before the first step: an empty tavern table. */
export function emptyState(): SceneState {
  return { phase: 'Start', board: 'tavern', gold: 0, maxGold: 0, tier: 0, place: 0, glow: 0, crater: '', objects: {} };
}
