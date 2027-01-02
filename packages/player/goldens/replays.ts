// The replays of the goldens: the synthetic ones of replays/, and those the tests of the other packages already have.
import { readFileSync } from 'node:fs';
import { locksFile } from '../../scene/test/locks-game.ts';
import * as arena from './replays/arena.ts';
import * as battlegrounds from './replays/battlegrounds.ts';
import * as battlegroundsChanges from './replays/battlegrounds-changes.ts';
import * as battlegroundsFinishers from './replays/battlegrounds-finishers.ts';
import * as battlegroundsLate from './replays/battlegrounds-late.ts';
import * as battlegroundsMarks from './replays/battlegrounds-marks.ts';
import * as battlegroundsRest from './replays/battlegrounds-rest.ts';
import * as duos from './replays/duos.ts';
import * as standard from './replays/standard.ts';
import * as standardEvents from './replays/standard-events.ts';
import * as standardArmor from './replays/standard-armor.ts';
import * as standardBadges from './replays/standard-badges.ts';
import * as standardGolden from './replays/standard-golden.ts';
import * as standardHand from './replays/standard-hand.ts';
import * as standardHistory from './replays/standard-history.ts';
import * as standardIce from './replays/standard-ice.ts';
import * as standardMarks from './replays/standard-marks.ts';
import * as standardObjects from './replays/standard-objects.ts';
import * as standardRest from './replays/standard-rest.ts';
import * as standardRope from './replays/standard-rope.ts';
import * as standardSignature from './replays/standard-signature.ts';

interface Game { summary: object; events: readonly string[] }

/** HPR5 is Duos alone (docs/duos.md); every other game is HPR4. */
const file = (kind: 'battlegrounds' | 'constructed', { summary, events }: Game, version: 'HPR4' | 'HPR5' = 'HPR4'): string =>
  [version, JSON.stringify({ kind, summary, truncated: false, events: events.length }), ...events, ''].join('\n');
const fixture = (name: string): string => readFileSync(new URL(`../../hpr/test/fixtures/${name}.hpr`, import.meta.url), 'utf8');

/** Standard's Fatigue struck twice in one turn. */
const fatigueTwice: Game = {
  summary: standard.summary,
  events: standard.events.flatMap(line => (line === 'V 1 DAMAGE 5' ? [line, 'V L FATIGUE 2', 'V 1 DAMAGE 7'] : [line])),
};

export const REPLAYS = {
  battlegrounds: () => file('battlegrounds', battlegrounds),
  /** Battlegrounds: another shop, its spells and buffs (packages/hpr's fixture). */
  'battlegrounds-steps': () => fixture('battlegrounds-steps.web'),
  'battlegrounds-late': () => file('battlegrounds', battlegroundsLate),
  'battlegrounds-changes': () => file('battlegrounds', battlegroundsChanges),
  /** Avenge, Rally, an aura: what a keyword leaves on its minion. */
  'battlegrounds-marks': () => file('battlegrounds', battlegroundsMarks),
  /** The same with a golden hero power and a second golden one, which nobody uses. */
  'battlegrounds-golden-power': () => file('battlegrounds', { ...battlegroundsChanges, events: battlegroundsChanges.events.flatMap((e) => (
    e.startsWith('E 2 L ') ? [`${e} PREMIUM=1`, 'E 3 L PLAY 0 TB_BaconShop_HP_046 HERO_POWER PREMIUM=1'] : [e])) }),
  /** A legendary tavern spell beside a plain one. */
  'battlegrounds-rest': () => file('battlegrounds', battlegroundsRest),
  'battlegrounds-finishers': () => file('battlegrounds', battlegroundsFinishers),
  duos: () => file('battlegrounds', duos, 'HPR5'),
  standard: () => file('constructed', standard),
  /** Standard, the ordinary events: cards, weapons, locations, keywords and powers coming and going. */
  'standard-events': () => file('constructed', standardEvents),
  /** Golden hero powers of both sides face up and face down, a golden weapon and location. */
  'standard-golden': () => file('constructed', standardGolden),
  'standard-hand': () => file('constructed', standardHand),
  /** The table's own objects: crystals and locks, the end turn button, a resting location, an empty deck. */
  'standard-objects': () => file('constructed', standardObjects),
  /** Ice: a minion and a hero freeze, stand frozen, thaw. */
  'standard-ice': () => file('constructed', standardIce),
  /** Marks a minion keeps: spell damage, a taunt in stealth. */
  'standard-marks': () => file('constructed', standardMarks),
  /** A secret set off by a hero power, blows on a hero by the standard game's thresholds. */
  'standard-rest': () => file('constructed', standardRest),
  /** The rope of a turn: lit, burning, out of time. */
  'standard-rope': () => file('constructed', standardRope),
  /** The column of played cards: every kind of its tiles. */
  'standard-history': () => file('constructed', standardHistory),
  /** Signature cards of every frame. */
  'standard-signature': () => file('constructed', standardSignature),
  /** The badges under a minion, a weapon and a hero power, two keywords of one card. */
  'standard-badges': () => file('constructed', standardBadges),
  /** A hero's armor: it comes, stands, is chipped, breaks. */
  'standard-armor': () => file('constructed', standardArmor),
  'standard-fatigue': () => file('constructed', fatigueTwice),
  /** Standard, ours to win: the mulligan with the Coin, overkill of a hero (packages/hpr's fixture). */
  'standard-win': () => fixture('synthetic-constructed'),
  /** Wild: secrets with their sheaths and locks, locations with their doors (packages/scene's game). */
  wild: () => locksFile(true),
  'wild-golden': () => locksFile(true).replaceAll('REV_990 LOCATION', 'REV_990 LOCATION PREMIUM=1'),
  arena: () => file('constructed', arena),
  'arena-lost': () => file('constructed', arena.lost),
} satisfies Record<string, () => string>;

export type ReplayName = keyof typeof REPLAYS;

/** The replay of a scene; `place` ends a Battlegrounds game on that place. */
export function replayText({ replay, place }: { replay: ReplayName; place?: number }): string {
  const text = REPLAYS[replay]();
  if (place === undefined) return text;
  const row = new RegExp(`^(L \\d+ L \\S+) \\d+`, 'gm');
  return text.replace(/^R \d+$/m, `R ${place}`).replace(/"placement":\d+/, `"placement":${place}`).replace(row, `$1 ${place}`);
}
