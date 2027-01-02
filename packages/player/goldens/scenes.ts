// The scenes of the goldens: which replay, which step, which moment of it, on which screen (docs/goldens.md).
import type { ReplayName } from './replays.ts';

/** `wide` 1600×1000, `laptop` 1280×720, `retina` the same at two pixels a point, `upright` and `side` a phone (shoot.ts). */
export type Screen = 'wide' | 'laptop' | 'retina' | 'upright' | 'side';

export interface GoldenScene {
  /** Its file's name; starts with the mode. */
  name: string;
  replay: ReplayName;
  step: number;
  /** What the step is (`kind` of its frame): a replay that moved its steps fails the test, not the eye. */
  kind: string;
  /** ms into the step's play; without it the step as it stands after it. */
  t?: number;
  /** The steps from this one on are played one after another: what they leave running goes on in `step`. */
  from?: number;
  screen: Screen;
  quality?: 'low';
  reducedMotion?: true;
  lang?: 'en';
  /** The card site answers with pictures of its sizes (card-stand-in.ts); without it the cards are the pack's. */
  cardPictures?: true;
  /** Ends the Battlegrounds game on this place. */
  place?: number;
}

const PLACES = [1, 2, 3, 4, 5, 6, 7, 8];

export const SCENES: readonly GoldenScene[] = [
  // Battlegrounds
  { name: 'bg-hero-choice', replay: 'battlegrounds', step: 0, kind: 'Choice', screen: 'wide' },
  { name: 'bg-tavern-keywords', replay: 'battlegrounds', step: 1, kind: 'TurnStart', screen: 'wide' },
  { name: 'bg-triple', replay: 'battlegrounds', step: 2, kind: 'Buy', t: 450, screen: 'wide' },
  { name: 'bg-golden-played', replay: 'battlegrounds', step: 3, kind: 'Play', t: 250, screen: 'wide' },
  { name: 'bg-discover', replay: 'battlegrounds', step: 4, kind: 'Choice', t: 500, screen: 'wide' },
  { name: 'bg-upgrade', replay: 'battlegrounds', step: 5, kind: 'Upgrade', t: 300, screen: 'laptop' },
  { name: 'bg-frozen', replay: 'battlegrounds', step: 6, kind: 'Freeze', screen: 'wide' },
  { name: 'bg-combat-start', replay: 'battlegrounds', step: 7, kind: 'CombatStart', t: 500, screen: 'wide' },
  { name: 'bg-shield-break', replay: 'battlegrounds', step: 8, kind: 'Attack', t: 750, screen: 'wide' },
  { name: 'bg-reborn', replay: 'battlegrounds', step: 10, kind: 'Deaths', t: 1200, screen: 'wide' },
  { name: 'bg-deathrattle', replay: 'battlegrounds', step: 12, kind: 'Deaths', t: 700, screen: 'laptop' },
  { name: 'bg-hero-hit', replay: 'battlegrounds', step: 14, kind: 'Attack', t: 400, screen: 'wide' },
  { name: 'bg-late-turn', replay: 'battlegrounds-late', step: 1, kind: 'TurnStart', screen: 'retina' },
  { name: 'bg-late-turn-upright', replay: 'battlegrounds-late', step: 1, kind: 'TurnStart', screen: 'upright' },
  { name: 'bg-hero-choice-upright', replay: 'battlegrounds', step: 0, kind: 'Choice', screen: 'upright' },
  { name: 'bg-discover-pictures', replay: 'battlegrounds-late', step: 2, kind: 'Choice', screen: 'retina', cardPictures: true },
  { name: 'bg-discover-pictures-upright', replay: 'battlegrounds-late', step: 2, kind: 'Choice', screen: 'upright', cardPictures: true },
  { name: 'bg-discover-english', replay: 'battlegrounds-late', step: 2, kind: 'Choice', screen: 'laptop', lang: 'en', cardPictures: true },
  { name: 'bg-spell', replay: 'battlegrounds-steps', step: 29, kind: 'Play', t: 400, screen: 'laptop' },
  { name: 'bg-low-quality', replay: 'battlegrounds', step: 8, kind: 'Attack', t: 750, screen: 'laptop', quality: 'low' },
  { name: 'bg-reduced-motion', replay: 'battlegrounds', step: 12, kind: 'Deaths', screen: 'laptop', reducedMotion: true },
  { name: 'bg-phone-upright', replay: 'battlegrounds', step: 1, kind: 'TurnStart', screen: 'upright' },
  { name: 'bg-phone-side', replay: 'battlegrounds', step: 7, kind: 'CombatStart', screen: 'side' },
  ...PLACES.map((place): GoldenScene => ({ name: `bg-place-${place}`, replay: 'battlegrounds', step: 17, kind: 'End', screen: 'laptop', place })),
  // Its finishers (docs/finishers.md): the start at the winner, the blow, what is left of it under the damage.
  { name: 'bg-cataclysm-start', replay: 'battlegrounds-finishers', step: 3, kind: 'CombatEnd', t: 2600, screen: 'wide' },
  { name: 'bg-cataclysm-hit', replay: 'battlegrounds-finishers', step: 3, kind: 'CombatEnd', t: 3700, screen: 'wide' },
  { name: 'bg-cataclysm-end', replay: 'battlegrounds-finishers', step: 3, kind: 'CombatEnd', t: 5200, screen: 'wide' },
  { name: 'bg-violet-hold-start', replay: 'battlegrounds-finishers', step: 6, kind: 'CombatEnd', t: 2600, screen: 'wide' },
  { name: 'bg-violet-hold-hit', replay: 'battlegrounds-finishers', step: 6, kind: 'CombatEnd', t: 4200, screen: 'wide' },
  { name: 'bg-violet-hold-end', replay: 'battlegrounds-finishers', step: 6, kind: 'CombatEnd', t: 5200, screen: 'wide' },
  { name: 'bg-silvermoon-start', replay: 'battlegrounds-finishers', step: 9, kind: 'CombatEnd', t: 2600, screen: 'wide' },
  { name: 'bg-silvermoon-hit', replay: 'battlegrounds-finishers', step: 9, kind: 'CombatEnd', t: 3280, screen: 'wide' },
  { name: 'bg-silvermoon-end', replay: 'battlegrounds-finishers', step: 9, kind: 'CombatEnd', t: 3700, screen: 'wide' },
  // Changes of a look half-way. The last is played on to: the taunt and the shield of step 4 are still coming in it.
  { name: 'bg-card-from-hand', replay: 'battlegrounds-changes', step: 2, kind: 'Play', t: 330, screen: 'wide' },
  { name: 'bg-hero-power-turns', replay: 'battlegrounds-changes', step: 3, kind: 'HeroPower', t: 420, screen: 'wide' },
  { name: 'bg-golden-power', replay: 'battlegrounds-golden-power', step: 1, kind: 'TurnStart', screen: 'wide' },
  { name: 'bg-golden-power-used', replay: 'battlegrounds-golden-power', step: 3, kind: 'HeroPower', screen: 'wide' },
  { name: 'bg-taunt-breaks', replay: 'battlegrounds-changes', step: 4, kind: 'Trigger', t: 360, screen: 'wide' },
  { name: 'bg-ice-breaks', replay: 'battlegrounds-changes', step: 6, kind: 'Freeze', from: 4, t: 250, screen: 'wide' },
  // What goes on past its event in a tavern: the badge of the new tier swings, the hero power turns back
  // as the next tavern opens. The tiles after the hero choice are there without a light.
  { name: 'bg-tier-badge-swings', replay: 'battlegrounds', step: 5, kind: 'Upgrade', t: 430, screen: 'wide' },
  { name: 'bg-tiles-come', replay: 'battlegrounds', step: 1, kind: 'TurnStart', t: 1800, screen: 'wide' },
  // The turn's new coin: its comets and shards come together, the flash it falls out of.
  { name: 'bg-coin-birth', replay: 'battlegrounds-steps', step: 13, kind: 'TurnStart', t: 1000, screen: 'wide' },
  { name: 'bg-hero-power-back', replay: 'battlegrounds-changes', step: 7, kind: 'TurnStart', t: 110, screen: 'wide' },
  // Avenge's bolt and Rally's badge, ours and Bob's; one of Rally with venom has the venom's.
  { name: 'bg-marks', replay: 'battlegrounds-marks', step: 1, kind: 'TurnStart', screen: 'laptop' },
  // An Avenge and a Rally that trigger as well.
  { name: 'bg-marks-two', replay: 'battlegrounds-marks', step: 3, kind: 'TurnStart', screen: 'laptop' },
  { name: 'bg-legendary-spell', replay: 'battlegrounds-rest', step: 1, kind: 'TurnStart', screen: 'wide' },
  // Battlegrounds Duos
  { name: 'duos-tavern', replay: 'duos', step: 1, kind: 'TurnStart', screen: 'wide', lang: 'en' },
  { name: 'duos-teams-come', replay: 'duos', step: 1, kind: 'TurnStart', t: 1700, screen: 'wide', lang: 'en' },
  { name: 'duos-pass', replay: 'duos', step: 2, kind: 'Pass', t: 400, screen: 'laptop' },
  { name: 'duos-receive', replay: 'duos', step: 3, kind: 'Receive', t: 350, screen: 'laptop' },
  { name: 'duos-partner-combat', replay: 'duos', step: 5, kind: 'Attack', t: 750, screen: 'laptop' },
  ...PLACES.slice(0, 4).map((place): GoldenScene => ({ name: `duos-place-${place}`, replay: 'duos', step: 10, kind: 'End', screen: 'laptop', place })),
  // Standard
  { name: 'std-mulligan', replay: 'standard-win', step: 1, kind: 'Mulligan', screen: 'wide' },
  { name: 'std-quest', replay: 'standard', step: 4, kind: 'Play', t: 700, screen: 'laptop' },
  { name: 'std-weapon-attack', replay: 'standard', step: 6, kind: 'Attack', t: 300, screen: 'laptop' },
  { name: 'std-golden-dormant', replay: 'standard', step: 12, kind: 'Play', screen: 'wide' },
  { name: 'std-secret-goes-off', replay: 'standard', step: 14, kind: 'Attack', t: 500, screen: 'laptop' },
  { name: 'std-frozen-immune', replay: 'standard', step: 16, kind: 'HeroPower', screen: 'wide' },
  { name: 'std-fatigue', replay: 'standard', step: 18, kind: 'TurnStart', t: 1000, screen: 'laptop' },
  { name: 'std-fatigue-twice', replay: 'standard-fatigue', step: 18, kind: 'TurnStart', t: 2300, screen: 'laptop' },
  { name: 'std-fatigue-smoke', replay: 'standard', step: 18, kind: 'TurnStart', t: 1750, screen: 'wide' },
  { name: 'std-aim-spell', replay: 'standard', step: 13, kind: 'Play', t: 600, screen: 'laptop' },
  { name: 'std-spell-bursts', replay: 'standard', step: 13, kind: 'Play', t: 1600, screen: 'laptop' },
  { name: 'std-hero-freezes', replay: 'standard', step: 16, kind: 'HeroPower', t: 600, screen: 'laptop' },
  { name: 'std-aim-hero-power', replay: 'standard', step: 16, kind: 'HeroPower', t: 250, screen: 'laptop' },
  { name: 'std-full-hand', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'retina', cardPictures: true },
  { name: 'std-full-hand-upright', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'upright', cardPictures: true },
  { name: 'std-full-hand-english', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'laptop', lang: 'en', cardPictures: true },
  // The same hand with the pack's own cards: ten stand around the middle of the client's hand zone.
  { name: 'std-ten-cards', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'wide' },
  { name: 'std-ten-cards-upright', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'upright' },
  { name: 'std-ten-cards-side', replay: 'standard-hand', step: 1, kind: 'TurnStart', screen: 'side' },
  { name: 'std-discover', replay: 'standard', step: 19, kind: 'Choice', screen: 'laptop', lang: 'en' },
  { name: 'std-defeat', replay: 'standard', step: 22, kind: 'End', screen: 'laptop' },
  { name: 'std-victory', replay: 'standard-win', step: 16, kind: 'End', screen: 'wide' },
  { name: 'std-heal-minion', replay: 'standard-events', step: 13, kind: 'HeroPower', t: 750, screen: 'laptop' },
  { name: 'std-heal-hero', replay: 'standard-events', step: 14, kind: 'Play', t: 950, screen: 'laptop' },
  { name: 'std-buff', replay: 'standard-events', step: 14, kind: 'Play', t: 1150, screen: 'laptop' },
  // Our secret at the opponent's spell: the card and its arrow are there first, then the banner.
  { name: 'std-secret-waits', replay: 'standard-events', step: 21, kind: 'Play', t: 1000, screen: 'laptop' },
  { name: 'std-secret-banner-mage', replay: 'standard-events', step: 21, kind: 'Play', t: 1650, screen: 'laptop' },
  { name: 'std-mana-birth', replay: 'standard-events', step: 12, kind: 'TurnStart', t: 800, screen: 'laptop' },
  { name: 'std-weapon-glow', replay: 'standard-events', step: 7, kind: 'Play', t: 1650, screen: 'laptop' },
  { name: 'std-hand-out', replay: 'standard-events', step: 2, kind: 'Play', t: 600, screen: 'laptop' },
  { name: 'std-hidden-out', replay: 'standard-events', step: 6, kind: 'Play', t: 520, screen: 'laptop' },
  { name: 'std-location-drop', replay: 'standard-events', step: 8, kind: 'Play', t: 1700, screen: 'laptop' },
  { name: 'std-hand-in', replay: 'standard-events', step: 12, kind: 'TurnStart', t: 600, screen: 'laptop' },
  { name: 'std-hand-in-weapon', replay: 'standard-events', step: 22, kind: 'TurnStart', t: 850, screen: 'laptop' },
  { name: 'std-hidden-in', replay: 'standard-events', step: 5, kind: 'TurnStart', t: 780, screen: 'laptop' },
  { name: 'std-power-flip', replay: 'standard-events', step: 13, kind: 'HeroPower', t: 800, screen: 'laptop' },
  { name: 'std-taunt-windfury', replay: 'standard-events', step: 17, kind: 'Use', t: 1250, screen: 'laptop' },
  { name: 'std-keywords-lost', replay: 'standard-events', step: 18, kind: 'Use', t: 1450, screen: 'laptop' },
  { name: 'std-minion-death', replay: 'standard-events', step: 19, kind: 'Attack', t: 1590, screen: 'laptop' },
  { name: 'std-location-death', replay: 'standard-events', step: 18, kind: 'Use', t: 1250, screen: 'laptop' },
  { name: 'std-weapon-breaks', replay: 'standard-events', step: 10, kind: 'Attack', t: 1300, screen: 'laptop' },
  // Their minion and hero stand in their mist a step later; the ice breaks into shards.
  { name: 'std-ice-stands', replay: 'standard-ice', step: 4, kind: 'TurnStart', screen: 'laptop' },
  { name: 'std-ice-breaks', replay: 'standard-ice', step: 5, kind: 'HeroPower', t: 500, screen: 'laptop' },
  { name: 'std-power-swap', replay: 'standard-events', step: 23, kind: 'Play', t: 1000, screen: 'laptop' },
  { name: 'std-heroes-fall', replay: 'standard-events', step: 0, kind: 'Start', t: 200, screen: 'laptop' },
  // The table's own objects half-way through a change and as they rest.
  { name: 'std-two-classes', replay: 'standard-objects', step: 1, kind: 'TurnStart', screen: 'retina' },
  { name: 'std-crystals-go-out', replay: 'standard-objects', step: 2, kind: 'Play', t: 350, screen: 'wide' },
  { name: 'std-button-green', replay: 'standard-objects', step: 4, kind: 'HeroPower', screen: 'wide' },
  { name: 'std-button-turns', replay: 'standard-objects', step: 5, kind: 'TurnStart', t: 250, screen: 'wide' },
  { name: 'std-crystal-lock', replay: 'standard-objects', step: 6, kind: 'TurnStart', t: 1100, screen: 'wide' },
  { name: 'std-lock-shuts', replay: 'standard-objects', step: 7, kind: 'TurnStart', from: 6, t: 350, screen: 'wide' },
  { name: 'std-location-ajar', replay: 'standard-objects', step: 6, kind: 'TurnStart', screen: 'wide' },
  { name: 'std-empty-deck', replay: 'standard-objects', step: 8, kind: 'TurnStart', t: 250, screen: 'wide' },
  // What the fidelity list left for last: the bolt of a minion that triggers, a secret set off by a hero power, a blow of 6 by the
  // standard game's thresholds, the minions thrown up by one of 12.
  { name: 'std-trigger-bolt', replay: 'standard-rest', step: 1, kind: 'TurnStart', screen: 'laptop' },
  { name: 'std-secret-by-power', replay: 'standard-rest', step: 2, kind: 'HeroPower', t: 700, screen: 'laptop' },
  { name: 'std-blow-large', replay: 'standard-rest', step: 4, kind: 'Attack', t: 700, screen: 'laptop' },
  { name: 'std-minions-hop', replay: 'standard-rest', step: 5, kind: 'Attack', t: 1550, screen: 'laptop' },
  // Theirs is silenced by the blow: its motes are gone, ours stay.
  // A taunt in stealth of either side, the golden one theirs, beside a plain one.
  { name: 'std-taunt-stealth', replay: 'standard-marks', step: 1, kind: 'TurnStart', screen: 'laptop' },
  // Theirs: an Inspire's badge, the flash of an aura.
  { name: 'std-marks-aura', replay: 'standard-marks', step: 3, kind: 'Attack', t: 1500, screen: 'laptop' },
  { name: 'std-spell-damage', replay: 'standard-marks', step: 4, kind: 'Attack', screen: 'laptop' },
  // The rope at the end of a turn: a quarter of it burnt; the time is out, the smoke at the button.
  { name: 'std-rope-quarter', replay: 'standard-rope', step: 4, kind: 'Attack', t: 700, screen: 'wide' },
  { name: 'std-rope-out', replay: 'standard-rope', step: 6, kind: 'TurnStart', t: 400, screen: 'wide' },
  // Signature cards: every frame in the hand and on the table; one out of the hand; a taunt gone; theirs shown large as it
  // comes, as it stands and as it goes.
  { name: 'std-signature', replay: 'standard-signature', step: 1, kind: 'TurnStart', screen: 'wide' },
  { name: 'std-signature-phone', replay: 'standard-signature', step: 1, kind: 'TurnStart', screen: 'side' },
  { name: 'std-signature-played', replay: 'standard-signature', step: 2, kind: 'Play', t: 200, screen: 'laptop' },
  { name: 'std-signature-taunts', replay: 'standard-signature', step: 4, kind: 'Attack', screen: 'laptop' },
  { name: 'std-signature-large-comes', replay: 'standard-signature', step: 6, kind: 'Play', t: 560, screen: 'laptop' },
  { name: 'std-signature-large', replay: 'standard-signature', step: 6, kind: 'Play', t: 1000, screen: 'laptop' },
  // The badges at one place: Inspire alone, over a lifesteal, under poison; a bolt over a lifesteal; a weapon's, a power's.
  { name: 'std-badges', replay: 'standard-badges', step: 1, kind: 'TurnStart', screen: 'wide' },
  { name: 'std-badges-star', replay: 'standard-badges', step: 5, kind: 'HeroPower', t: 1200, screen: 'laptop' },
  { name: 'std-badges-weapon', replay: 'standard-badges', step: 3, kind: 'Attack', t: 350, screen: 'laptop' },
  // Golden hero powers: ours half-way over, face down in the opponent's turn; theirs face down in ours.
  { name: 'std-golden-power-turns', replay: 'standard-golden', step: 4, kind: 'HeroPower', t: 760, screen: 'laptop' },
  { name: 'std-golden-power-used', replay: 'standard-golden', step: 5, kind: 'TurnStart', screen: 'wide' },
  { name: 'std-golden-power-theirs', replay: 'standard-golden', step: 7, kind: 'TurnStart', screen: 'wide' },
  // The column of played cards: a secret before and after it goes off, a new tile on its way, a phone.
  { name: 'std-history-secret', replay: 'standard-history', step: 6, kind: 'Play', screen: 'wide' },
  { name: 'std-history-half', replay: 'standard-history', step: 9, kind: 'Attack', screen: 'retina' },
  { name: 'std-history-full', replay: 'standard-history', step: 14, kind: 'Attack', screen: 'wide' },
  { name: 'std-history-phone-upright', replay: 'standard-history', step: 14, kind: 'Attack', screen: 'upright' },
  { name: 'std-history-phone-side', replay: 'standard-history', step: 14, kind: 'Attack', screen: 'side' },
  // A hero's armor: on its way, beside a weapon and an attack gem on two screens, breaking.
  { name: 'std-armor-comes', replay: 'standard-armor', step: 2, kind: 'HeroPower', t: 550, screen: 'laptop' },
  { name: 'std-armor', replay: 'standard-armor', step: 3, kind: 'Attack', screen: 'wide' },
  { name: 'std-armor-phone', replay: 'standard-armor', step: 3, kind: 'Attack', screen: 'side' },
  { name: 'std-armor-breaks', replay: 'standard-armor', step: 4, kind: 'Attack', t: 850, screen: 'laptop' },
  { name: 'std-phone-upright', replay: 'standard', step: 16, kind: 'HeroPower', screen: 'upright' },
  // Wild
  { name: 'wild-secret-sheathed', replay: 'wild', step: 2, kind: 'Play', screen: 'laptop' },
  { name: 'wild-location-played', replay: 'wild', step: 3, kind: 'Play', t: 300, screen: 'laptop' },
  { name: 'wild-location-doors', replay: 'wild', step: 4, kind: 'Use', t: 500, screen: 'wide' },
  { name: 'wild-both-sides', replay: 'wild', step: 8, kind: 'TurnStart', screen: 'wide' },
  { name: 'wild-secret-locked', replay: 'wild', step: 10, kind: 'TurnStart', screen: 'laptop' },
  { name: 'wild-secrets', replay: 'wild', step: 7, kind: 'Play', screen: 'retina' },
  { name: 'wild-golden-location-open', replay: 'wild-golden', step: 3, kind: 'Play', screen: 'laptop' },
  { name: 'wild-golden-location-closed', replay: 'wild-golden', step: 8, kind: 'TurnStart', screen: 'laptop' },
  // Arena
  { name: 'arena-spell', replay: 'arena', step: 2, kind: 'Play', t: 900, screen: 'laptop' },
  { name: 'arena-victory', replay: 'arena', step: 3, kind: 'End', screen: 'wide' },
  { name: 'arena-defeat', replay: 'arena-lost', step: 3, kind: 'End', screen: 'laptop' },
  { name: 'arena-phone-upright', replay: 'arena', step: 3, kind: 'End', screen: 'upright' },
];
