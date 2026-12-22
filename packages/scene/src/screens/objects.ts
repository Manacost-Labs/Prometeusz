// What the screens put into a step's still scene (`snapshot`): the hero choice of the first step, the offered cards of
// a Discover with its banner and Hide, the end screen of the last step, and in every step the tables' corners, the end
// turn plate and the Recruit sign (hidden: it only shows while the first tavern turn starts). Only what the file and
// the pack hold: the options as offered and the pick, the heroes' armor (cards.json, the shown hero's from the file),
// our place.
import type { BgFrame, BgHeroSlot, BgSigil } from '@hearthpulse/hpr';
import { outline } from '../hit.ts';
import type { Vec3 } from '../layout.ts';
import type { HeroLook, Obj, ObjKind } from '../model.ts';
import type { CardBook } from '../snapshot.ts';
import { TEXT } from './text.ts';
import { DEITY_FLIP } from './timings.ts';
import type { Placement } from './kit.ts';
import {
  bannerAt, BANNER, CARD, CHOICE_BANNER_AT, CONFIRM_AT, DISCOVER, discoverAt, END_TURN_AT, HERO_ROW, heroOptionAt, HIDE_AT,
  PLACE_ROOT, PREVIEW, pxWidth, SECRET_ZONE, SIGN_AT, trinketAt, unproject, VIDEO_H, VIDEO_W,
} from './layout.ts';

/** A blank object of the scene (`snapshot.ts`), passed in so its fields stay defined in one place. */
export type Blank = (key: string, kind: ObjKind, at: Vec3, scale: number) => Obj;

export const KEYS = {
  dim: 'screen:dim',
  banner: 'screen:banner',
  confirm: 'screen:confirm',
  grey: 'screen:grey',
  hero: (i: number): string => `screen:hero:${i}`,
  /** A piece of the end frame; the key names the frame and, for the frame itself, our hero (no card under the cursor). */
  place: (piece: string, placement: Placement, hero = ''): string => `screen:place:${piece}:${placement}${hero ? `:${hero}` : ''}`,
  corners: 'phase:corners',
  /** The end turn plate: `used` in a combat (its word Combat). */
  endTurn: 'phase:endturn',
  /** The Recruit sign over the table. */
  turnSign: 'phase:sign',
  /** Offered cards: the step's own keys, so a choice right after another one is new cards, not the old ones changed. */
  choice: (step: number, i: number): string => `choice:${step}:${i}`,
  /** A Discover's banner and Hide, keyed by the step as its cards are. */
  choiceBanner: (step: number): string => `screen:cbanner:${step}`,
  choiceHide: (step: number): string => `screen:chide:${step}`,
  /** The hero card under the cursor (`previewObject`): drawn over the table, never part of a step's scene. */
  preview: 'screen:preview',
  /** The lobby's Deity's medallion over our hero (`L`) or the combat opponent's (`O`). */
  deity: (side: 'L' | 'O'): string => `screen:deity:${side}`,
} as const;

export type Role = 'dim' | 'grey' | 'hero' | 'banner' | 'confirm' | 'place' | 'corners' | 'endturn' | 'sign' | 'cbanner' | 'chide' | 'preview' | 'deity';

const own = (key: string): string => (key.startsWith('probe:') ? key.slice(6) : key);

/** The role of a screen object by its key (a shader probe's key is `probe:` + the key). */
export function roleOf(key: string): Role | null {
  const k = own(key);
  if (k === KEYS.corners) return 'corners';
  if (k === KEYS.endTurn) return 'endturn';
  if (k === KEYS.turnSign) return 'sign';
  const m = /^screen:(dim|grey|hero|banner|confirm|place|cbanner|chide|preview|deity)\b/.exec(k);
  return m ? (m[1] as Role) : null;
}

/** The end screen's piece, frame and hero of a key `screen:place:<piece>:<placement>[:<hero>]`. */
export function placeOf(key: string): { piece: string; placement: Placement; hero: string } {
  const [, , piece = '', placement = 'first', hero = ''] = own(key).split(':');
  return { piece, placement: placement as Placement, hero };
}

/** The frame of a final place: the crown for 1st, the posts for the other winners (2nd-4th; Duos 2nd), else banners. */
export function placementOf(place: number, duos = false): Placement {
  return place <= 1 ? 'first' : place <= (duos ? 2 : 4) ? 'win' : 'lost';
}

/** Pieces of each end frame in the order they come in (kit.ts `PIECES`). */
export const PLACE_PIECES: Readonly<Record<Placement, readonly string[]>> = {
  first: ['frame', 'swords', 'wings', 'crown'],
  win: ['frame', 'posts', 'banners', 'crown'],
  lost: ['frame', 'posts', 'banners', 'crown'],
};

/**
 * Where the darkening lies: under the hero choice (its lowest part, the banner, is at 2.27). Behind the end screen
 * (`grey`) nothing is drawn there: the table itself goes out of focus (`render/behind.ts`).
 */
const DIM_AT: Vec3 = [-7.8, 2.0, -5];
const GREY_AT: Vec3 = [-7.8, 3.5, -5];

/** Our hero at the end: the hero of our leaderboard row, else the one on the table. */
function ourHero(frame: BgFrame): string {
  return frame.leaderboard.find((l) => l.local)?.heroCardId
    ?? frame.cards.find((c) => c.side === 'L' && c.zone === 'PLAY' && c.type === 'HERO')?.cardId ?? '';
}

/** Scale of a card render so that its card is as wide as the recording's (the card is 87.7 % of a 512-px render). */
function choiceScale(at: Vec3): number {
  return pxWidth(at, DISCOVER.cardPx / 0.877) / CARD.w;
}

/** Where the corners' object stands (their meshes stand in the world; this point is only the object's). */
const CORNERS_AT: Vec3 = [-7.8, 0, -4.7];

/** A slot of the hero choice by the file's `H` lines, without its armor. */
type SlotLook = Omit<HeroLook, 'armor'>;

/** The hero choice's slots by the file's `H` lines (P1b): as offered, before each reroll, at the pick. */
export interface HeroRerolls {
  /** Per option, how its slot looked before each reroll (`[k]`: before the k-th; the first is as offered). */
  before: SlotLook[][];
  /** Per option, at the pick: the `C HERO`'s options. */
  last: SlotLook[];
}

/**
 * Rerolls of one hero choice at most (review P4k m1): each lowers its slot's rerolls left (a lobby has one a hero,
 * `BACON_NUM_MAX_REROLL_PER_HERO` 1), and the step waits for each (`heroPickAt`).
 */
export const MAX_REROLLS = 16;

/**
 * The hero choice's slots of `lines` (`H`, in file order) for the options of its `C HERO`, null when the lines do not
 * describe them (none, a slot missing from the offer, ending on other heroes than the options, a reroll that does not
 * lower its slot's rerolls left, more than `MAX_REROLLS`: the step is drawn as without them). The first line of each
 * slot is the offer; after it, a line that turns a slot into another hero is a reroll, and the lines that change only
 * the number or the rerolls left (every slot's token shows the same number, so a reroll rewrites them all) go with the
 * reroll they come with.
 */
export function heroRerolls(options: readonly string[], lines: readonly BgHeroSlot[]): HeroRerolls | null {
  const n = options.length;
  const own = lines.filter((l) => l.slot <= n);
  // The offer, every reroll rewriting every slot and the pick: more lines than that describe no choice of the game.
  if (own.length === 0 || own.length > n * (MAX_REROLLS + 2)) return null;
  const look = (l: BgHeroSlot): SlotLook => ({ cardId: l.cardId, price: l.price, left: l.left, locked: l.locked });
  const state: (SlotLook | undefined)[] = new Array<SlotLook | undefined>(n).fill(undefined);
  let at = 0;
  for (; at < own.length; at++) {
    const l = own[at] as BgHeroSlot;
    if (state[l.slot - 1]) break;
    state[l.slot - 1] = look(l);
  }
  if (state.some((s) => s === undefined)) return null;
  const now = state as SlotLook[];
  const before: SlotLook[][] = now.map(() => []);
  // A group of lines: one reroll and the lines that change no hero around it; the next reroll, or a slot written a
  // second time, starts the next group.
  let seen = new Set<number>();
  let rerolled = false;
  let rerolls = 0;
  let snapshot = now.map((s) => ({ ...s }));
  const close = (): void => {
    if (rerolled) snapshot.forEach((s, i) => before[i]?.push(s));
    snapshot = now.map((s) => ({ ...s }));
    seen = new Set<number>();
    rerolled = false;
  };
  for (; at < own.length; at++) {
    const l = own[at] as BgHeroSlot;
    const i = l.slot - 1;
    const was = now[i] as SlotLook;
    const turns = was.cardId !== l.cardId;
    if (turns && (l.left >= was.left || ++rerolls > MAX_REROLLS)) return null;
    if (seen.has(i) || (turns && rerolled)) close();
    seen.add(i);
    if (turns) rerolled = true;
    now[i] = look(l);
  }
  close();
  if (now.some((s, i) => s.cardId !== options[i])) return null;
  return { before, last: now };
}

/** What the sigil's medallion shows of a number (its progress and total): the file's value within 0-99. */
const shown = (n: number): number => Math.min(Math.max(n, 0), 99);

/**
 * The Deity's medallion of a sigil (P1c) at its side's secret zone: `used` dark (the Deity awoke), then turned over
 * about Z and `DEITY_FLIP.lift` higher, as `HeroPower_Used` leaves it; `attack` / `health` its progress and total (the
 * number it pops up as the progress rises).
 */
function medallion(blank: Blank, side: 'L' | 'O', s: BgSigil): Obj {
  const [x, y, z] = SECRET_ZONE[side];
  const dark = s.exhausted;
  return {
    ...blank(KEYS.deity(side), 'screen', [x, dark ? y + DEITY_FLIP.lift : y, z], 1),
    used: dark, roll: dark ? 180 : 0, attack: shown(s.progress), health: shown(s.total),
  };
}

/**
 * The screens' objects of a frame, put with `put`. For an offered hero `used` is the pick (its glow), `armor` its
 * number (0: no shield), `tier` 1 once the choice is made (Reroll empty), `attack` the number on its reroll token,
 * `health` the rerolls its slot has left (0: the plate empty), `rank` 1 for a hero offered locked, `history` its slot
 * before each reroll (the file's `H` lines; without them the free reroll's 0 on every token and no lock, as before);
 * the corners' `used` is the combat face up. The Deity's medallions go by the step's sigils (`sigils`, P1c) when the
 * file has them, else by the header's Deity (`deity`, a file before P1c): always light, with no number. The end
 * screen's frame in Duos has the partner's hero (`partner`) in `look` (a `cardId` would put its card under the cursor);
 * absent in a file that does not name it. `visible`: the share of the frame's width on screen (`discoverAt`).
 */
export function screenObjects(
  frame: BgFrame, blank: Blank, put: (o: Obj) => void, duos = false, cards?: CardBook, minionTypes: readonly string[] = [],
  heroSlots: readonly BgHeroSlot[] = [], deity = false, sigils?: readonly BgSigil[], visible = 1, partner = '',
): void {
  const choice = frame.choice;
  // The Deity's medallion over our hero from the first turn on, over the opponent's in a combat, never over Bob
  // (recording 9.3-900 s, 858 s, 880.6 s; one sigil for every Deity: P2i). With the file's sigils only where it has one
  // (P1c: 5 of 15 lobbies with a Deity have none); the first of each side.
  if (sigils) {
    const ours = sigils.find((s) => s.side === 'L');
    const theirs = sigils.find((s) => s.side === 'O');
    if (ours && choice?.kind !== 'HERO') put(medallion(blank, 'L', ours));
    if (theirs && frame.phase === 'Combat') put(medallion(blank, 'O', theirs));
  } else if (deity && choice?.kind !== 'HERO') {
    put(blank(KEYS.deity('L'), 'screen', SECRET_ZONE.L, 1));
    if (frame.phase === 'Combat') put(blank(KEYS.deity('O'), 'screen', SECRET_ZONE.O, 1));
  }
  if (choice?.kind === 'HERO') {
    // Every offered hero shows its armor from the start (recording 0:02: 12, 20, 15, 18): the hero the file shows has
    // its own, the others theirs from the pack's cards.json (P2h `armor`); unknown, no shield, as at 0 in the game.
    const shown = frame.cards.find((c) => c.side === 'L' && c.zone === 'PLAY' && c.type === 'HERO');
    const armorOf = (id: string): number => (shown?.cardId === id ? shown.armor : cards?.[id]?.armor ?? 0);
    const made = choice.picked.length > 0 ? 1 : 0;
    const plan = heroRerolls(choice.options, heroSlots);
    put(blank(KEYS.dim, 'screen', DIM_AT, 1));
    choice.options.forEach((id, i) => {
      const slot = plan?.last[i];
      const before = plan?.before[i] ?? [];
      put({
        ...blank(KEYS.hero(i), 'screen', heroOptionAt(i, choice.options.length), HERO_ROW.scale),
        cardId: id,
        armor: armorOf(id),
        used: choice.picked.includes(id),
        tier: made,
        attack: slot?.price ?? 0,
        health: slot ? slot.left : 1,
        rank: slot?.locked ? 1 : 0,
        ...(before.length > 0 && { history: before.map((s) => ({ ...s, armor: armorOf(s.cardId) })) }),
      });
    });
    // The banner writes the lobby's minion types under its title (0:02): no card of the file (`cardAt` none, review P4i m3).
    put({ ...blank(KEYS.banner, 'screen', bannerAt(), BANNER.scale), words: TEXT.minionTypes(minionTypes) });
    put({ ...blank(KEYS.confirm, 'screen', unproject(CONFIRM_AT.x, CONFIRM_AT.y, CONFIRM_AT.height), 1), used: choice.picked.length > 0 });
  } else if (choice) {
    choice.options.forEach((id, i) => {
      const card = discoverAt(i, choice.options.length, visible);
      const { at, share } = choice.kind === 'TRINKET' ? trinketAt(i, choice.options.length, visible) : { at: card, share: 1 };
      put({ ...blank(KEYS.choice(frame.index, i), 'choice', at, choiceScale(card) * share), cardId: id, used: choice.picked.includes(id) });
    });
    put(blank(KEYS.choiceBanner(frame.index), 'screen', CHOICE_BANNER_AT, 1));
    put(blank(KEYS.choiceHide(frame.index), 'screen', unproject(HIDE_AT.x, HIDE_AT.y, HIDE_AT.height), 1));
  }
  put({ ...blank(KEYS.corners, 'screen', CORNERS_AT, 1), used: frame.phase === 'Combat' });
  put({ ...blank(KEYS.endTurn, 'screen', END_TURN_AT, 1), used: frame.phase === 'Combat' });
  put({ ...blank(KEYS.turnSign, 'screen', SIGN_AT, 1), alpha: 0 });
  if (frame.kind === 'End' && frame.place > 0) {
    put(blank(KEYS.grey, 'screen', GREY_AT, 1));
    const placement = placementOf(frame.place, duos);
    for (const piece of PLACE_PIECES[placement]) {
      const frameOfHeroes = piece === 'frame';
      put({
        ...blank(KEYS.place(piece, placement, frameOfHeroes ? ourHero(frame) : ''), 'screen', PLACE_ROOT, 1), tier: frame.place, used: duos,
        ...(frameOfHeroes && duos && partner && { look: partner }),
      });
    }
  }
}

/**
 * The hero card of `o` (a leaderboard tile, our hero, the opponent's) as the game pops it out under the cursor
 * (recording 9:54, `PREVIEW`): right of the object, or left of it where the card would leave the frame, a little above
 * its middle and kept inside the frame. Card, health and armor are the object's.
 */
export function previewObject(o: Obj, into?: Obj): Obj {
  const [l, t, r, b] = outline(o, VIDEO_W, VIDEO_H);
  const gap = o.kind === 'hero' ? PREVIEW.heroGap : PREVIEW.gap;
  // The card's half width at its height: the arch is 245 px wide.
  const right = r + gap + 245 / 2 > VIDEO_W - PREVIEW.margin ? l - gap : r + gap;
  const y = Math.min(Math.max((t + b) / 2 + PREVIEW.dy, PREVIEW.top + PREVIEW.margin), VIDEO_H - PREVIEW.bottom - PREVIEW.margin);
  const [x, h, z] = unproject(right, y, PREVIEW.height);
  return Object.assign(into ?? { ...o }, o, {
    key: KEYS.preview, kind: 'screen', x, y: h, z, scale: PREVIEW.scale, rot: 0, tilt: 0, roll: 0, alpha: 1, lift: 0, pop: 0,
    flash: 0, dissolve: 0, summon: 0, hurt: 0, outline: 0, sheath: 0, splat: 0, splatValue: 0,
  } satisfies Partial<Obj>);
}

/** One object of each screen look, for the scene's shader warm-up (`probes`). */
export function screenProbes(blank: Blank, at: Vec3): Obj[] {
  const probe = (key: string, extra: Partial<Obj> = {}): Obj => ({ ...blank(`probe:${key}`, 'screen', at, 1), ...extra });
  return [
    probe(KEYS.dim),
    probe(KEYS.grey),
    // With its token and price (a 1: the white number) and locked: every part of an offered hero compiles.
    probe(KEYS.hero(0), { armor: 12, used: true, attack: 1, health: 1, rank: 1 }),
    probe(KEYS.preview, { armor: 12, health: 30 }),
    // Dark, with its number shown: the progress's digits compile too.
    probe(KEYS.deity('L'), { used: true, attack: 2, health: 3, splat: 1 }),
    probe(KEYS.banner),
    probe(`${KEYS.confirm}:on`, { used: true }),
    probe(`${KEYS.confirm}:off`),
    probe(KEYS.corners, { pop: 0.5, used: true }),
    probe(KEYS.endTurn, { used: true }),
    probe(KEYS.turnSign),
    probe(KEYS.choiceBanner(0)),
    probe(KEYS.choiceHide(0)),
    ...(['first', 'win', 'lost'] as const).flatMap((p, i) => PLACE_PIECES[p].map((piece) => probe(KEYS.place(piece, p), { tier: [1, 2, 5][i] ?? 1 }))),
  ];
}
