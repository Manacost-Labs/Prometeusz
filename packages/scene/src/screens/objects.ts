// What the screens put into a step's still scene (`snapshot`): the hero choice of the first step, the offered cards of
// a Discover, the end screen of the last step, and the combat table's corners in every combat step. Only what the
// file holds: the options as offered and the pick, the armor of the hero the file shows, our place.
import type { BgFrame } from '@hearthpulse/hpr';
import type { Vec3 } from '../layout.ts';
import type { Obj, ObjKind } from '../model.ts';
import type { Placement } from './kit.ts';
import { bannerAt, BANNER, CARD, CONFIRM_AT, DISCOVER, discoverAt, HERO_ROW, heroOptionAt, PLACE_ROOT, pxWidth, unproject } from './layout.ts';

/** A blank object of the scene (`snapshot.ts`), passed in so its fields stay defined in one place. */
export type Blank = (key: string, kind: ObjKind, at: Vec3, scale: number) => Obj;

export const KEYS = {
  dim: 'screen:dim',
  banner: 'screen:banner',
  confirm: 'screen:confirm',
  grey: 'screen:grey',
  hero: (i: number): string => `screen:hero:${i}`,
  place: (group: string): string => `screen:place:${group}`,
  corners: 'phase:corners',
  /** Offered cards: the step's own keys, so a choice right after another one is new cards, not the old ones changed. */
  choice: (step: number, i: number): string => `choice:${step}:${i}`,
} as const;

export type Role = 'dim' | 'grey' | 'hero' | 'banner' | 'confirm' | 'place' | 'corners';

/** The role of a screen object by its key (a shader probe's key is `probe:` + the key). */
export function roleOf(key: string): Role | null {
  const k = key.startsWith('probe:') ? key.slice(6) : key;
  if (k === KEYS.corners) return 'corners';
  const m = /^screen:(dim|grey|hero|banner|confirm|place)\b/.exec(k);
  return m ? (m[1] as Role) : null;
}

/** The end screen's piece of a key `screen:place:<piece>` (a probe's key may say more after it). */
export function groupOf(key: string): string {
  const k = key.startsWith('probe:') ? key.slice(6) : key;
  return k.split(':')[2] ?? '';
}

/** The frame of a final place: the crown frame for 1st, the posts for 2nd-4th, the banners for 5th-8th. */
export function placementOf(place: number): Placement {
  return place <= 1 ? 'first' : place <= 4 ? 'win' : 'lost';
}

/** Pieces of each end frame in the order they come in (kit.ts `PIECES`). */
export const PLACE_PIECES: Readonly<Record<Placement, readonly string[]>> = {
  first: ['frame', 'swords', 'wings', 'crown'],
  win: ['frame', 'posts', 'banners', 'crown'],
  lost: ['frame', 'posts', 'banners', 'crown'],
};

/**
 * Where the darkening lies: under the hero choice (its lowest part, the banner, is at 2.27) and over the table with its
 * hand (2.9), under the end screen (8.2).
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

/** The screens' objects of a frame, put with `put`. */
export function screenObjects(frame: BgFrame, blank: Blank, put: (o: Obj) => void): void {
  const choice = frame.choice;
  if (choice?.kind === 'HERO') {
    // The armor of the hero the file shows (the picked one); the other heroes' armor is not in the file.
    const shown = frame.cards.find((c) => c.side === 'L' && c.zone === 'PLAY' && c.type === 'HERO');
    put(blank(KEYS.dim, 'screen', DIM_AT, 1));
    choice.options.forEach((id, i) => {
      put({
        ...blank(KEYS.hero(i), 'screen', heroOptionAt(i, choice.options.length), HERO_ROW.scale),
        cardId: id,
        armor: shown?.cardId === id ? shown.armor : -1,
        used: choice.picked.includes(id),
      });
    });
    put({ ...blank(KEYS.banner, 'screen', bannerAt(), BANNER.scale) });
    put({ ...blank(KEYS.confirm, 'screen', unproject(CONFIRM_AT.x, CONFIRM_AT.y, CONFIRM_AT.height), 1), used: choice.picked.length > 0 });
  } else if (choice) {
    choice.options.forEach((id, i) => {
      const at = discoverAt(i, choice.options.length);
      put({ ...blank(KEYS.choice(frame.index, i), 'choice', at, choiceScale(at)), cardId: id, used: choice.picked.includes(id) });
    });
  }
  if (frame.phase === 'Combat') put(blank(KEYS.corners, 'screen', [-7.8, 0, -4.7], 1));
  if (frame.kind === 'End' && frame.place > 0) {
    put(blank(KEYS.grey, 'screen', GREY_AT, 1));
    const hero = ourHero(frame);
    for (const piece of PLACE_PIECES[placementOf(frame.place)]) {
      put({ ...blank(KEYS.place(piece), 'screen', PLACE_ROOT, 1), tier: frame.place, cardId: piece === 'frame' ? hero : '' });
    }
  }
}

/** One object of each screen look, for the scene's shader warm-up (`probes`). */
export function screenProbes(blank: Blank, at: Vec3): Obj[] {
  const probe = (key: string, extra: Partial<Obj> = {}): Obj => ({ ...blank(`probe:${key}`, 'screen', at, 1), ...extra });
  return [
    probe(KEYS.dim),
    probe(KEYS.grey),
    probe(KEYS.hero(0), { armor: 12, used: true }),
    probe(KEYS.banner),
    probe(`${KEYS.confirm}:on`, { used: true }),
    probe(`${KEYS.confirm}:off`),
    probe(KEYS.corners, { pop: 0.5 }),
    ...(['first', 'win', 'lost'] as const).flatMap((p, i) => PLACE_PIECES[p].map((piece) => probe(`${KEYS.place(piece)}:${p}`, { tier: [1, 2, 5][i] ?? 1 }))),
  ];
}
