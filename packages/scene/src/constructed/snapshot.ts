// The still scene of a Constructed step (P4r): both heroes, hero powers, weapons, rows, secrets, hands and decks, the
// mana, the mulligan's row, a Discover's cards and the card being played. Only what the frame holds: the opponent's hand
// and secrets are card backs (no card id), a deck is its number. The table is the Battlegrounds combat table until P2l
// brings the Constructed one (`looks.ts`); what has no actor of its own yet is drawn by the stand-ins of `FlatActor`.
import { isCoin, type CnCard, type CnFrame, type CnSide } from '@hearthpulse/hpr';
import {
  FRIENDLY_HERO, FRIENDLY_HERO_POWER, FRIENDLY_PLAY, HAND, OPPOSING_HERO, OPPOSING_HERO_POWER, OPPOSING_PLAY, handPlace,
  slotPosition, type Vec3,
} from '../layout.ts';
import type { Obj, SceneState } from '../model.ts';
import { CHOICE_BANNER_AT, DISCOVER, discoverAt, END_TURN_AT, HIDE_AT, unproject } from '../screens/layout.ts';
import { KEYS } from '../screens/objects.ts';
import { blank, cardObj, type CardBook } from '../snapshot.ts';
import {
  cardScale, DECK, DECK_COUNT, DECK_SCALE, MULLIGAN_SCALE, mulliganPlace, OPP_MANA, oppHandPlace, PLAYED, PLAYED_SCALE,
  SECRET_SCALE, secretPlace, WEAPON, WEAPON_SCALE,
} from './layout.ts';
import { manaOf } from './mana.ts';
import { snapshotStandard } from './standard.ts';

/** What the standard game's table reads of a card (P2l's `standard/cards.json`, P4t). */
export interface StdCardInfo {
  type?: string;
  /** The card's own cost (the hand card's cost turns green below it, red above). */
  cost?: number;
  /** A minion's Spell Damage: added to a spell's `$N` in a file without the players' spell tags. */
  spellDamage?: number;
  /** Its class, or the two a card of two classes has, `MAGE+HUNTER`: the left half of its frame first. */
  cardClass?: string;
  rarity?: string;
  mechanics?: readonly string[];
  elite?: boolean;
}

/** P2l's table and actors are drawn (P4t): the cards' data the looks come from. */
export interface StdLook {
  card(cardId: string): StdCardInfo | undefined;
  /** The pack draws the card as a signature (`constructed/signature.ts`); absent: a pack without them, or a replay. */
  signature?: ((cardId: string) => boolean) | undefined;
}

/** What a Constructed frame alone does not say and the steps before it do. */
export interface CnContext {
  cards?: CardBook | undefined;
  /** The share of the 16:9 frame's width on screen, 1 when absent (`SceneSteps.setVisible`). */
  visible?: number | undefined;
  /** The side's hero power was used since its turn started. */
  powerUsed: Readonly<Record<CnSide, boolean>>;
  /** P2l's table (P4t): set, the step is drawn by `snapshotStandard`; absent, by the stand-ins of P4r. */
  std?: StdLook | undefined;
  /** The temporary crystals of each side this turn (TEMP_RESOURCES, from the steps' player tags). */
  temp?: Readonly<Record<CnSide, number>> | undefined;
  /** The step's Fatigue: the side that drew from an empty deck and the damage (its count of them). */
  fatigue?: { side: CnSide; n: number } | undefined;
  /** The health each card (replay id) got back in the step (`healing.ts`). */
  healed?: ReadonlyMap<number, number> | undefined;
  /** Our hero as last seen (the end screen's, after it died). */
  ourHero?: string | undefined;
  /**
   * The locations cooling down (replay ids), and those of them whose doors stand ajar: a file with `playDetails` says it
   * itself (LOCATION_ACTION_COOLDOWN), else the game's rule from the `Use` steps (`locks.ts`).
   */
  cooling?: ReadonlySet<number> | undefined;
  ajar?: ReadonlySet<number> | undefined;
  /** Our turn with nothing left to do: the end turn button is green (`idle.ts`). */
  idle?: boolean | undefined;
  /** The face-up secrets in their sheath by the file's tags (`locks.ts`); undefined in a file without `playDetails`. */
  sheathed?: ReadonlySet<number> | undefined;
  /** Those of the secrets that are locked (SECRET_LOCKED). */
  locked?: ReadonlySet<number> | undefined;
}

/** Keys of the objects that are no card of the file. */
export const CN_KEYS = {
  /** The card being played, large (alpha 0 at rest: it shows only while its step plays). */
  played: 'cn:played',
  deck: (side: CnSide): string => `cn:deck:${side}`,
  deckCount: (side: CnSide): string => `cn:deckn:${side}`,
  oppMana: 'cn:mana:O',
} as const;

/** The scene objects' corners where the Battlegrounds combat table stands: it is the board until P2l's (`looks.ts`). */
const CORNERS_AT: Vec3 = [-7.8, 0, -4.7];

const ZONES: Readonly<Record<CnSide, { hero: Vec3; heroScale: number; power: Vec3; row: typeof FRIENDLY_PLAY }>> = {
  L: { hero: FRIENDLY_HERO.center, heroScale: FRIENDLY_HERO.scale, power: FRIENDLY_HERO_POWER.center, row: FRIENDLY_PLAY },
  O: { hero: OPPOSING_HERO.center, heroScale: OPPOSING_HERO.scale, power: OPPOSING_HERO_POWER.center, row: OPPOSING_PLAY },
};

const byPosition = (a: CnCard, b: CnCard): number => a.position - b.position || a.id - b.id;

/** The mulligan shows our offer in its row; the Coin joins the hand after it (the client deals it at the end). */
function inMulligan(frame: CnFrame): boolean {
  return frame.mulligan && frame.kind === 'Mulligan';
}

export function snapshotConstructed(frame: CnFrame, ctx: CnContext): SceneState {
  if (ctx.std) return snapshotStandard(frame, ctx, ctx.std);
  const { cards } = ctx;
  const objects: Record<string, Obj> = {};
  const put = (o: Obj): void => {
    objects[o.key] = o;
  };
  // A card dying in the step is seen only in its animation.
  const live = frame.cards.filter(c => !c.dying);
  const of = (side: CnSide, zone: string): CnCard[] => live.filter(c => c.side === side && c.zone === zone).sort(byPosition);

  for (const side of ['L', 'O'] as const) {
    const z = ZONES[side];
    const play = of(side, 'PLAY');
    const hero = play.filter(c => c.type === 'HERO').at(-1);
    if (hero) put({ ...cardObj(hero, 'hero', z.hero, z.heroScale, cards), tier: 0 });
    const power = play.filter(c => c.type === 'HERO_POWER').at(-1);
    if (power) put({ ...cardObj(power, 'heroPower', z.power, 1, cards), used: ctx.powerUsed[side] });
    const weapon = play.filter(c => c.type === 'WEAPON').at(-1);
    if (weapon) put(cardObj(weapon, 'weapon', WEAPON[side], WEAPON_SCALE, cards));
    // Minions and locations in their row (a location stands as a minion until P2l's actor).
    const row = play.filter(c => c.type === 'MINION' || c.type === 'LOCATION');
    row.forEach((c, i) => {
      put(cardObj(c, 'minion', slotPosition(z.row, i, row.length), z.row.scale, cards));
    });
    // Secrets and a quest over the hero: ours face up, the opponent's secrets card backs.
    const secrets = of(side, 'SECRET');
    secrets.forEach((c, i) => {
      put(cardObj(c, 'trinket', secretPlace(side, i, secrets.length), SECRET_SCALE, cards));
    });
    // The deck: a card back lying on its side and its number.
    const deck = frame.players[side].deck;
    if (deck > 0) {
      put({ ...blank(CN_KEYS.deck(side), 'hand', DECK[side], DECK_SCALE), side, rot: 90 });
      put({ ...blank(CN_KEYS.deckCount(side), 'counter', DECK_COUNT[side], 1), side, attack: deck, tier: 1 });
    }
  }

  // Our hand: in the mulligan its offer stands large in a row and the Coin waits; then the fan.
  const hand = of('L', 'HAND');
  if (inMulligan(frame)) {
    const row = hand.filter(c => !isCoin(c.cardId));
    const offer = frame.offer;
    const replaced = new Set(offer?.stage === 'choose' ? offer.replaced : []);
    const received = new Set(offer?.stage === 'deal' ? offer.received : []);
    row.forEach((c, i) => {
      const at = mulliganPlace(i, row.length);
      // The chosen to go back are dimmed (the client crosses them out); the new cards glow as they come.
      put({ ...cardObj(c, 'choice', at, MULLIGAN_SCALE, cards), alpha: replaced.has(c.id) ? 0.45 : 1, used: received.has(c.id) });
    });
  } else {
    hand.forEach((c, i) => {
      const { pos, rot } = handPlace(i, hand.length);
      put({ ...cardObj(c, 'hand', pos, HAND.cardScale, cards), rot });
    });
  }

  // The opponent's hand: card backs along the top.
  const theirs = of('O', 'HAND');
  theirs.forEach((c, i) => {
    const { pos, rot, scale } = oppHandPlace(i, theirs.length);
    put({ ...cardObj(c, 'hand', pos, scale, cards), cardId: '', rot });
  });

  // Our choice (Discover and the like): its cards, banner and Hide, as the Battlegrounds Discover (the same screen).
  const choice = frame.choice;
  if (choice && frame.kind === 'Choice') {
    choice.options.forEach((id, i) => {
      const at = discoverAt(i, choice.options.length, ctx.visible);
      put({ ...blank(KEYS.choice(frame.index, i), 'choice', at, cardScale(at, DISCOVER.cardPx / 0.877)), side: 'L', cardId: id, used: choice.picked.includes(id) });
    });
    put(blank(KEYS.choiceBanner(frame.index), 'screen', CHOICE_BANNER_AT, 1));
    put(blank(KEYS.choiceHide(frame.index), 'screen', unproject(HIDE_AT.x, HIDE_AT.y, HIDE_AT.height), 1));
  }

  // The card being played, large: at rest unseen, it shows while its step plays (`constructed/choreo.ts`). The
  // opponent's every card face up; ours only a spell (a minion, weapon or location flies from the hand to its place).
  const actor = frame.actor;
  if (frame.kind === 'Play' && actor && actor.cardId !== '' && actor.type !== 'HERO_POWER' && (frame.by === 'O' || actor.type === 'SPELL')) {
    put({ ...cardObj(actor, 'choice', PLAYED, PLAYED_SCALE, cards), key: CN_KEYS.played, alpha: 0 });
  }

  // The opponent's mana at the top right; ours is the table's counter (`gold`).
  const them = frame.players.O;
  if (them.mana > 0) {
    put({ ...blank(CN_KEYS.oppMana, 'counter', OPP_MANA, 1), side: 'O', attack: manaOf(them).available, health: manaOf(them).total });
  }

  // The table's corners as in a combat, and the end turn plate (its word comes with P2l).
  put({ ...blank(KEYS.corners, 'screen', CORNERS_AT, 1), used: true });
  put({ ...blank(KEYS.endTurn, 'screen', END_TURN_AT, 1), used: false });

  const us = frame.players.L;
  // The end: the losing hero's socket shows its back plate (it died in the step before).
  const lost = frame.kind === 'End' ? (frame.result === 'WON' ? 'O' : frame.result === 'LOST' || frame.result === 'CONCEDED' ? 'L' : '') : '';
  const gone = lost !== '' && !live.some(c => c.side === lost && c.zone === 'PLAY' && c.type === 'HERO');
  return {
    phase: frame.kind === 'End' ? 'End' : frame.mulligan ? 'Start' : 'Combat',
    board: 'combat',
    gold: manaOf(us).available,
    maxGold: manaOf(us).total,
    tier: 0,
    place: 0,
    glow: 0,
    crater: gone ? lost : '',
    objects,
  };
}
