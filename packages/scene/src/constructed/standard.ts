// The still scene of a Constructed step on P2l's table (P4t): the standard game's board and actors `std.*` where the
// client's data put them (`STD` of `layout.ts`). Only what the frame holds, as P4r's snapshot: the opponent's hand and
// secrets have no card id (their looks come from the opponent's hero: a secret's class), a deck is its count.
import { badgeOf } from '../minion-marks.ts';
import { isCoin, type CnCard, type CnFrame, type CnSide } from '@hearthpulse/hpr';
import {
  FRIENDLY_HERO, FRIENDLY_HERO_POWER, FRIENDLY_PLAY, OPPOSING_HERO, OPPOSING_HERO_POWER, OPPOSING_PLAY,
  slotPosition, type Vec3,
} from '../layout.ts';
import type { Obj, SceneState } from '../model.ts';
import { DISCOVER, discoverAt, HIDE_AT, unproject } from '../screens/layout.ts';
import { KEYS } from '../screens/objects.ts';
import { DEITY_FLIP } from '../screens/timings.ts';
import { blank, cardObj } from '../snapshot.ts';
import { cardScale, STD, STD_BANNER, STD_CARD_W, STD_MULLIGAN_SCALE, STD_TURN_SCALE, stdHandPlace, stdMulligan, stdOppHand, stdSecret } from './layout.ts';
import { corpsesObj } from './corpses.ts';
import { handTemplate, secretTemplate } from './recipes.ts';
import type { CnContext, StdCardInfo, StdLook } from './snapshot.ts';
import type { StdTemplate, TemplateName } from '../render/kit.ts';
import type { StandardCards } from './looks.ts';
import { HISTORY_TEMPLATES, tileLook } from './history-look.ts';
import { AJAR } from './locks.ts';
import { manaOf } from './mana.ts';
import { spellEffect, spellProbes } from './play-effects.ts';
import { templatesOf } from '../render/needs.ts';
import { SIGIL_SPAWN } from './sigil.ts';
import { SIGNATURE } from './signature.ts';

/** Keys of the standard table's objects that are no card of the file. */
export const STD_KEYS = {
  mana: (side: CnSide): string => `cn:mana:${side}`,
  endTurn: 'cn:endturn',
  yourTurn: 'cn:yourturn',
  banner: 'cn:banner',
  marks: 'cn:mx:',
  mark: (id: number): string => `cn:mx:${String(id)}`,
  fatigue: 'cn:fatigue',
  end: 'cn:end',
} as const;

const ZONES: Readonly<Record<CnSide, { hero: Vec3; heroScale: number; power: Vec3; row: typeof FRIENDLY_PLAY }>> = {
  L: { hero: FRIENDLY_HERO.center, heroScale: FRIENDLY_HERO.scale, power: FRIENDLY_HERO_POWER.center, row: FRIENDLY_PLAY },
  O: { hero: OPPOSING_HERO.center, heroScale: OPPOSING_HERO.scale, power: OPPOSING_HERO_POWER.center, row: OPPOSING_PLAY },
};

const byPosition = (a: CnCard, b: CnCard): number => a.position - b.position || a.id - b.id;

/**
 * A card's look on P2l's table (`Obj.look`): `type|class|rarity|cost|elite` from the frame and `standard/cards.json`
 * (the frame's own cost: what the card costs now). Read back by `readLook`.
 */
export function cardLook(card: Pick<CnCard, 'cardId' | 'type' | 'cost'>, info: StdCardInfo | undefined, live?: LiveText): string {
  const look = [card.type || info?.type || '', info?.cardClass ?? '', info?.rarity ?? '', String(card.cost), info?.elite === true ? '1' : ''];
  // A card in our hand or offered: what its text and cost gem show changes with the game (P4: live numbers).
  if (live) look.push(typeof info?.cost === 'number' ? String(info.cost) : '', String(live.power), String(live.double), String(live.heal), String(live.script));
  return look.join('|');
}

/**
 * What changes a face-up card's text as the client shows it: the spell damage its `$N` gets (`power`, doubled
 * `double` times), how often its healing `#N` is doubled (`heal`) and the progress number (`script`) of its
 * "@ <i>({0} left!)</i>" part (TAG_SCRIPT_DATA_NUM_1; 0 hides the part).
 */
export interface LiveText { power: number; double: number; heal: number; script: number }

export interface CardLook {
  type: string; cardClass: string;
  /** The other class of a card of two, '' else. */
  second: string;
  rarity: string; cost: number; elite: boolean;
  /** The card's own cost, null when not known (the gem stays white). */
  baseCost: number | null;
  live: LiveText;
}

export function readLook(look: string | undefined): CardLook {
  const [type = '', classes = '', rarity = '', cost = '0', elite = '', base = '', power = '0', double = '0', heal = '0', script = '0'] = (look ?? '').split('|');
  const [cardClass = '', second = ''] = classes.split('+');
  const int = (v: string): number => Number(v) || 0;
  return {
    type, cardClass, second, rarity, cost: int(cost), elite: elite === '1', baseCost: base === '' ? null : int(base),
    live: { power: int(power), double: int(double), heal: int(heal), script: int(script) },
  };
}

/**
 * A side's spell damage tags: the file's (`CnPlayer.spell`, a file with `liveText`), else the Spell Damage of its
 * minions in play that are not silenced, from the card data (no doubling: older files do not say).
 */
export function sideSpell(frame: CnFrame, side: CnSide, std: StdLook): Omit<LiveText, 'script'> {
  const tags = frame.players[side].spell;
  if (tags) return { power: tags.power, double: tags.double, heal: tags.healDouble };
  let power = 0;
  for (const c of frame.cards) {
    if (c.side !== side || c.zone !== 'PLAY' || c.dying || c.silenced || c.type !== 'MINION') continue;
    power += std.card(c.cardId)?.spellDamage ?? 0;
  }
  return { power, double: 0, heal: 0 };
}

/**
 * The look of a secret, quest or sigil: its template (`std:secret:<class>`, `std:quest`, `std:sigil`). The card data
 * marks secrets (SECRET) and quests (QUEST) but not a questline's parts nor sigils: a known card that is no secret is a
 * quest when legendary (every quest and questline part is), a sigil when a Demon Hunter's (that class has no secrets).
 * The opponent's hidden ones are secrets of their hero's class.
 */
export function secretLook(card: Pick<CnCard, 'cardId'>, std: StdLook, heroClass: string): string {
  const info = card.cardId ? std.card(card.cardId) : undefined;
  const m = info?.mechanics ?? [];
  if (m.includes('QUEST') || m.includes('QUESTLINE_PART') || m.includes('QUESTLINE')) return 'std:quest';
  if (m.includes('SIGIL')) return 'std:sigil';
  if (info && !m.includes('SECRET')) {
    if (info.rarity === 'LEGENDARY') return 'std:quest';
    if (info.cardClass === 'DEMONHUNTER') return 'std:sigil';
  }
  const cls = info?.cardClass;
  return secretTemplate(cls && cls !== 'NEUTRAL' ? cls : heroClass);
}

export function snapshotStandard(frame: CnFrame, ctx: CnContext, std: StdLook): SceneState {
  const { cards } = ctx;
  const objects: Record<string, Obj> = {};
  const put = (o: Obj): void => {
    // A signature card the pack does not list is golden, as in the client.
    if (o.premium === SIGNATURE && std.signature && !std.signature(o.cardId)) o.premium = 1;
    objects[o.key] = o;
  };
  const live = frame.cards.filter(c => !c.dying);
  const of = (side: CnSide, zone: string): CnCard[] => live.filter(c => c.side === side && c.zone === zone).sort(byPosition);
  const looked = (c: CnCard): string => cardLook(c, c.cardId ? std.card(c.cardId) : undefined);
  const heroClass: Record<CnSide, string> = { L: '', O: '' };

  // The game over: the loser's hero is knocked out (the client explodes it on a concession or a timeout too, where the
  // file still has it in play; a tie knocks out both).
  const lost = (side: CnSide): boolean => frame.kind === 'End' && frame.result !== undefined
    && (frame.result === 'TIED' || (frame.result === 'WON') === (side === 'O'));
  // The bolt, the skull and the like are not in the replay's tags: the card's own mechanic.
  const has = (c: CnCard, mechanic: string): boolean => std.card(c.cardId)?.mechanics?.includes(mechanic) ?? false;
  for (const side of ['L', 'O'] as const) {
    const z = ZONES[side];
    const play = of(side, 'PLAY');
    const hero = play.filter(c => c.type === 'HERO').at(-1);
    if (hero) heroClass[side] = std.card(hero.cardId)?.cardClass ?? '';
    if (hero && !lost(side)) put({ ...cardObj(hero, 'hero', z.hero, z.heroScale, cards), tier: 0, immune: hero.immune, look: looked(hero) });
    // A used hero power lies turned over until its side's next turn, as high as the client's flip (`HeroPower_Used`)
    // leaves it: at its place the back of a golden one is under the table. Its cost on its gem.
    const power = play.filter(c => c.type === 'HERO_POWER').at(-1);
    if (power) {
      const used = ctx.powerUsed[side];
      put({ ...cardObj(power, 'heroPower', z.power, 1, cards), used, roll: used ? 180 : 0, lift: used ? DEITY_FLIP.lift : 0, look: looked(power), trigger: has(power, 'TRIGGER_VISUAL') });
    }
    // The weapon in its socket, sheathed outside its side's turn (the client's doors).
    const weapon = play.filter(c => c.type === 'WEAPON').at(-1);
    if (weapon) {
      const used = frame.active !== side;
      put({ ...cardObj(weapon, 'weapon', STD.weapon[side], 1, cards), used, sheath: used ? 1 : 0, look: looked(weapon), immune: weapon.immune, lifesteal: weapon.lifesteal, trigger: has(weapon, 'TRIGGER_VISUAL') });
    }
    // A location cools down behind its closed doors (`used`, `sheath`: `CnContext.cooling`, the file's tag or the rule).
    const row = play.filter(c => c.type === 'MINION' || c.type === 'LOCATION');
    row.forEach((c, i) => {
      const at = slotPosition(z.row, i, row.length);
      if (c.type === 'LOCATION') {
        // Ajar in the turn it rests (`CnContext.ajar`): on its way from shut to open.
        const ajar = ctx.ajar?.has(c.id) ?? false;
        const used = !ajar && (ctx.cooling?.has(c.id) ?? false);
        put({ ...cardObj(c, 'location', at, z.row.scale, cards), used, sheath: used ? 1 : ajar ? AJAR : 0, look: looked(c), trigger: has(c, 'TRIGGER_VISUAL') });
      } else {
        // Lost when silenced.
        const m = c.silenced ? [] : std.card(c.cardId)?.mechanics ?? [];
        put({
          ...cardObj(c, 'minion', at, z.row.scale, cards), immune: c.immune, silenced: c.silenced, dormant: c.dormant, lifesteal: c.lifesteal,
          deathrattle: m.includes('DEATHRATTLE'), trigger: m.includes('TRIGGER_VISUAL'), badge: badgeOf(m), elusive: m.includes('ELUSIVE'), enraged: c.damaged && m.includes('ENRAGED'), asleep: c.asleep, look: looked(c),
        });
      }
    });
    const deck = frame.players[side].deck;
    put({ ...blank(`cn:deck:${side}`, 'deck', STD.deck[side], 1), side, attack: deck });
  }
  // Secrets round the portrait: ours face up, the opponent's by their hero's class (no card id). Sheathed by the file's
  // tags (`CnContext.sheathed`); a card back and an older file have none: in their side's turn, when they cannot go off
  // (the client's Idle and Death states, `used` the way it goes).
  for (const side of ['L', 'O'] as const) {
    const secrets = of(side, 'SECRET');
    secrets.forEach((c, i) => {
      const sheathed = ctx.sheathed && c.cardId !== '' ? ctx.sheathed.has(c.id) : frame.active === side;
      const look = secretLook(c, std, heroClass[side]);
      // A quest's progress "x/y" (QUEST_PROGRESS / QUEST_PROGRESS_TOTAL): `attack` / `health`, as the Deity's sigil.
      const quest = look === 'std:quest' && c.questTotal > 0;
      put({
        ...cardObj(c, 'secret', stdSecret(side, i, secrets.length), 1, cards), look,
        attack: quest ? c.questProgress : 0, health: quest ? c.questTotal : 0, used: sheathed, sheath: sheathed ? 1 : 0,
        locked: ctx.locked?.has(c.id) ?? false,
      });
    });
  }

  // Our hand; in the mulligan its offer stands large in a row, the cards sent back crossed out.
  const hand = of('L', 'HAND');
  const us = frame.players.L;
  const spell = sideSpell(frame, 'L', std);
  const handLook = (c: CnCard): string => cardLook(c, c.cardId ? std.card(c.cardId) : undefined, { ...spell, script: c.script1 });
  const { available } = manaOf(us);
  if (frame.mulligan && frame.kind === 'Mulligan') {
    const row = hand.filter(c => !isCoin(c.cardId));
    const offer = frame.offer;
    const replaced = new Set(offer?.stage === 'choose' ? offer.replaced : []);
    const received = new Set(offer?.stage === 'deal' ? offer.received : []);
    row.forEach((c, i) => {
      const at = stdMulligan(i, row.length);
      put({ ...cardObj(c, 'choice', at, STD_MULLIGAN_SCALE, cards), used: received.has(c.id), look: handLook(c) });
      if (replaced.has(c.id)) put({ ...blank(STD_KEYS.mark(c.id), 'cnScreen', [at[0] + 0.5 * STD_MULLIGAN_SCALE, at[1] + 0.3, at[2] + STD_MULLIGAN_SCALE], STD_MULLIGAN_SCALE * 0.27), side: 'L' });
    });
    put({ ...blank(STD_KEYS.banner, 'cnScreen', STD_BANNER.at, STD_BANNER.scale), side: 'L' });
  } else {
    // A card we can pay for glows in our turn (the client's green outline).
    const ours = frame.active === 'L' && !frame.mulligan && frame.kind !== 'End';
    hand.forEach((c, i) => {
      const { pos, rot } = stdHandPlace(i, hand.length);
      put({ ...cardObj(c, 'hand', pos, STD.handScale, cards), rot, used: ours && c.cost <= available, look: handLook(c) });
    });
  }

  // The opponent's hand: card backs (`std.card.hidden`).
  const theirs = of('O', 'HAND');
  theirs.forEach((c, i) => {
    const { pos, rot } = stdOppHand(i, theirs.length);
    put({ ...cardObj(c, 'hand', pos, STD.oppHand.scale, cards), cardId: '', rot });
  });

  // Our choice (Discover): the cards as hand cards, the banner and Hide of the screens.
  const choice = frame.choice;
  if (choice && frame.kind === 'Choice') {
    choice.options.forEach((id, i) => {
      const at = discoverAt(i, choice.options.length, ctx.visible);
      const info = std.card(id);
      put({
        ...blank(KEYS.choice(frame.index, i), 'choice', at, cardScale(at, DISCOVER.cardPx) * 2 / STD_CARD_W), side: 'L', cardId: id,
        // An offered card is not in the file: its own cost, our spell damage.
        attack: cards?.[id]?.attack ?? 0, health: cards?.[id]?.health ?? 0,
        used: choice.picked.includes(id), look: cardLook({ cardId: id, type: info?.type ?? '', cost: info?.cost ?? 0 }, info, { ...spell, script: 0 }),
      });
    });
    put(blank(KEYS.choiceBanner(frame.index), 'screen', [-7.755752, 4.371788, -1.8], 1));
    put(blank(KEYS.choiceHide(frame.index), 'screen', unproject(HIDE_AT.x, HIDE_AT.y, HIDE_AT.height), 1));
  }

  // The card being played, large at `BigCardPosition`: unseen at rest, shown while its step plays.
  const actor = frame.actor;
  const effect = spellEffect(frame);
  if (effect) put(effect);
  if (frame.kind === 'Play' && actor && actor.cardId !== '' && actor.type !== 'HERO_POWER' && (frame.by === 'O' || actor.type === 'SPELL')) {
    put({ ...cardObj(actor, 'choice', STD.big.at, STD.big.scale, cards), key: 'cn:played', alpha: 0, look: looked(actor) });
  }

  // Our rack with its counter and the opponent's counter alone, from this snapshot.
  for (const side of ['L', 'O'] as const) {
    const mana = manaOf(frame.players[side], ctx.temp?.[side]);
    if (!mana.total && !mana.owed && frame.mulligan) continue;
    put({
      ...blank(STD_KEYS.mana(side), 'mana', side === 'L' ? STD.mana.first : STD.manaCounter.O, STD.mana.scale),
      side, attack: mana.available, health: mana.total, armor: mana.locked, tier: mana.owed,
      look: String(mana.temp),
    });
  }

  for (const side of ['L', 'O'] as const) {
    const corpses = corpsesObj(frame, side);
    if (corpses) put(corpses);
  }

  // The end turn button: END TURN in our turn, green (`rank` 1) with nothing left to do; the other face in the opponent's
  // and before the first turn.
  put({ ...blank(STD_KEYS.endTurn, 'cnScreen', STD.endTurn, 1), used: frame.active !== 'L' || frame.mulligan, rank: ctx.idle ? 1 : 0 });
  // Your Turn as our turn starts (unseen at rest: the step shows it).
  if (frame.kind === 'TurnStart' && frame.active === 'L') put({ ...blank(STD_KEYS.yourTurn, 'cnScreen', STD.turn, STD_TURN_SCALE), alpha: 0 });
  // Fatigue: the card of the damage taken, as the turn starts (unseen at rest).
  if (ctx.fatigue) put({ ...blank(STD_KEYS.fatigue, 'cnScreen', STD.fatigue, 1), side: ctx.fatigue.side, alpha: 0, tier: ctx.fatigue.n });

  // The end: victory or defeat with our hero (the player's own card stays for a tie).
  if (frame.kind === 'End' && frame.result !== undefined && frame.result !== 'TIED') {
    const won = frame.result === 'WON';
    put({ ...blank(STD_KEYS.end, 'cnScreen', [0, 0, 0], 1), side: 'L', cardId: ctx.ourHero ?? '', look: won ? 'victory' : 'defeat' });
  }

  return {
    phase: frame.kind === 'End' ? 'End' : frame.mulligan ? 'Start' : 'Combat',
    board: 'standard',
    gold: 0,
    maxGold: 0,
    tier: 0,
    place: 0,
    glow: 0,
    crater: '',
    objects,
  };
}

/**
 * A card's class as `StdCardInfo.cardClass` has it. Of two classes the first of `classes` is the frame's left half: the
 * client reads them off the bits of MULTIPLE_CLASSES, lowest first (the pack's order), whatever the CLASS tag
 * (`cardClass`) says. Three and more wear the neutral frame.
 */
function classOf(c: NonNullable<StandardCards[string]>): string {
  const own = typeof c.cardClass === 'string' ? c.cardClass : '';
  const [left, right] = Array.isArray(c.classes) && c.classes.length === 2 ? c.classes : [];
  return left !== undefined && right !== undefined ? `${left}+${right}` : own || 'NEUTRAL';
}

/** What P2l's table reads of `standard/cards.json` (P4t). */
export function stdLook(cards: StandardCards): StdLook {
  return {
    card: (id) => {
      const c = cards[id];
      if (!c) return undefined;
      return {
        ...(typeof c.type === 'string' && { type: c.type }),
        ...(typeof c.cost === 'number' && { cost: c.cost }),
        ...(typeof c.spellDamage === 'number' && c.spellDamage > 0 && { spellDamage: c.spellDamage }),
        cardClass: classOf(c),
        ...(typeof c.rarity === 'string' && { rarity: c.rarity }),
        ...(Array.isArray(c.mechanics) && { mechanics: c.mechanics }),
        ...(c.elite === true && { elite: true }),
      };
    },
  };
}

/** The templates an object of P2l's table is drawn with (the download set, as `templatesOf` for the others). */
export function stdTemplatesOf(o: Obj): TemplateName[] {
  const out: TemplateName[] = [];
  if (o.splat > 0) out.push(...(o.kind === 'hero' ? ['heroSplat', 'splat'] as const : ['splat'] as const));
  switch (o.kind) {
    case 'hero': out.push('std:hero', 'std:heroAttack', 'armor', 'heroSplat', 'splat', ...(o.frozen ? ['heroFrozen'] as const : []), ...(o.immune ? ['heroImmune'] as const : []),
      ...(o.taunt ? ['heroTaunt'] as const : []), ...(o.stealth ? ['heroStealth'] as const : []), ...(o.windfury ? ['heroWindfury'] as const : [])); break;
    case 'heroPower': out.push(o.golden ? 'std:heroPower:premium' : 'std:heroPower', 'std:heroPower', ...(o.trigger ? ['powerTrigger'] as const : [])); break;
    case 'weapon': out.push(o.golden ? 'std:weapon:premium' : 'std:weapon', 'std:weapon', ...(o.deathrattle ? ['weaponDeathrattle'] as const : []),
      ...(o.poisonous ? ['weaponPoison'] as const : o.trigger ? ['weaponTrigger'] as const : o.lifesteal ? ['weaponLifesteal'] as const : []), ...(o.immune ? ['weaponImmune'] as const : [])); break;
    case 'location': out.push(o.golden ? 'std:location:premium' : 'std:location', 'std:location', ...(o.trigger ? ['locationTrigger'] as const : [])); break;
    case 'secret': out.push((o.look ?? 'std:secret:wanderer') as StdTemplate, 'std:secret:wanderer', ...(o.look === 'std:sigil' ? [SIGIL_SPAWN] as const : []), ...(o.locked ? ['secretLocked'] as const : [])); break;
    case 'deck': out.push(o.side === 'O' ? 'std:deck:O' : 'std:deck:L'); break;
    case 'counter': out.push(o.side === 'O' ? 'std:corpses:O' : 'std:corpses:L'); break;
    case 'mana': out.push('std:mana', 'std:manaLock'); break;
    case 'history': out.push(...HISTORY_TEMPLATES); break;
    case 'hand':
    case 'choice': {
      if (o.cardId === '') {
        out.push('std:hidden');
        break;
      }
      const type = readLook(o.look).type;
      for (const t of [handTemplate(type, o.golden), handTemplate(type, false)]) if (t) out.push(t);
      break;
    }
    case 'cnScreen': {
      const k = o.key;
      if (k === STD_KEYS.endTurn) out.push('std:endTurn');
      else if (k === STD_KEYS.yourTurn) out.push('std:turn');
      else if (k === STD_KEYS.banner) out.push('std:banner');
      else if (k.startsWith('cn:mx:')) out.push('std:mulliganX');
      else if (k === STD_KEYS.fatigue) out.push('std:fatigue');
      else if (k.startsWith(STD_KEYS.end)) out.push(o.look === 'victory' ? 'std:victory' : 'std:defeat', 'std:hero');
      break;
    }
    // Minions and the screens of a Discover: the Battlegrounds templates.
    default: out.push(...templatesOf(o)); break;
  }
  return out;
}

/**
 * One of each standard object and look, for the shader warm-up (as `probes()` of the Battlegrounds table); `corpses`: the
 * replay has a corpse counter (`hasCorpses`).
 */
export function stdProbes(corpses = false): Obj[] {
  const at: Vec3 = [-7.8, -20, -5];
  const card = (key: string, kind: 'hand' | 'choice', type: string, golden: boolean): Obj => ({
    ...blank(key, kind, at, 1), side: 'L', golden, used: true, attack: 1, health: 1, look: `${type}|MAGE|LEGENDARY|1|1`,
  });
  return [
    { ...blank('probe:std:hero', 'hero', at, 1), attack: 1, armor: 1, splat: 1, splatValue: 1, frozen: true, immune: true },
    { ...blank('probe:std:status', 'minion', at, 1), immune: true, silenced: true, dormant: true },
    { ...blank('probe:std:lifesteal', 'minion', at, 1), lifesteal: true },
    { ...blank('probe:std:elusive', 'minion', at, 1), elusive: true, enraged: true, badge: 'inspire' },
    { ...blank('probe:std:power', 'heroPower', at, 1), look: 'HERO_POWER||||' },
    { ...blank('probe:std:weapon', 'weapon', at, 1), attack: 1, health: 1, used: true, sheath: 1 },
    { ...blank('probe:std:weaponGolden', 'weapon', at, 1), attack: 1, health: 1, golden: true },
    { ...blank('probe:std:location', 'location', at, 1), health: 1 },
    { ...blank('probe:std:secret', 'secret', at, 1), look: 'std:secret:mage', summon: 0.3 },
    { ...blank('probe:std:sigil', 'secret', at, 1), look: 'std:sigil' },
    { ...blank('probe:std:quest', 'secret', at, 1), look: 'std:quest', attack: 1, health: 4, splat: 1 },
    { ...blank('probe:std:deck', 'deck', at, 1), side: 'L', attack: 30 },
    { ...blank('probe:std:deck:empty', 'deck', at, 1), side: 'O' },
    { ...blank('probe:std:mana', 'mana', at, 1), side: 'L', attack: 1, health: 4, armor: 1, tier: 1, look: '1' },
    ...([tileLook('played'), tileLook('attack'), tileLook('trigger'), tileLook('fatigue', 'fatigue')]).map((look): Obj => ({ ...blank(`probe:std:history:${look}`, 'history', at, 1), side: 'L', look })),
    ...(corpses ? [{ ...blank('probe:std:corpses', 'counter', at, 1), side: 'L' as const, attack: 1 }] : []),
    ...(['MINION', 'SPELL', 'WEAPON', 'LOCATION', 'HERO'] as const).flatMap((t) => [card(`probe:std:${t}`, 'hand', t, false), card(`probe:std:${t}:g`, 'choice', t, true)]),
    { ...blank('probe:std:back', 'hand', at, 1), side: 'O' },
    { ...blank(STD_KEYS.endTurn, 'cnScreen', at, 1), rank: 1 },
    { ...blank(STD_KEYS.yourTurn, 'cnScreen', at, 1) },
    { ...blank(STD_KEYS.banner, 'cnScreen', at, 1) },
    { ...blank(STD_KEYS.mark(0), 'cnScreen', at, 1) },
    { ...blank(STD_KEYS.fatigue, 'cnScreen', at, 1), tier: 1 },
    { ...blank(STD_KEYS.end, 'cnScreen', at, 1), look: 'victory' },
    { ...blank(`${STD_KEYS.end}:defeat`, 'cnScreen', at, 1), look: 'defeat' },
    ...spellProbes(),
  ];
}
