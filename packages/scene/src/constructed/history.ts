// The column of played cards at the left of the standard table (docs/assets.md "The history column"): which tiles a
// step adds, the column after every step and the tiles' way to their places. Logic alone, no picture and no number of its
// own: the places, lengths and times are the pack's (`HistoryLayout`, `history-data.ts`). A step's column is part of its
// snapshot, so a seek shows it as it stands; the way there plays over the step's end and on into the next one.
import type { CnCard, CnChange, CnFrame, CnSide, CnStep } from '@hearthpulse/hpr';
import { evaluate, type Timeline, type Track } from '../choreo.ts';
import type { Ease } from '../easing.ts';
import { project } from '../layout.ts';
import type { Obj, SceneState } from '../model.ts';
import { blank } from '../snapshot.ts';
import { fatigueChange, fatigueStrikes, type Fatigue } from './fatigue.ts';
import { tileLook, type TileKind, type TilePicture } from './history-look.ts';
import type { StdLook } from './snapshot.ts';

export interface Tile {
  /** Its number in the game, from 0. */
  readonly n: number;
  readonly kind: TileKind;
  readonly side: CnSide;
  /** The card whose portrait it shows; '' with a `picture`. */
  readonly cardId: string;
  readonly premium: number;
  readonly picture?: TilePicture;
}
type Told = Omit<Tile, 'n'>;

/** The pack's numbers of the column, in world units and ms. */
export interface HistoryLayout {
  /** The newest tile's place (a whole one's centre), the tiles' scale. */
  readonly top: readonly [number, number, number];
  readonly scale: number;
  /** A tile's width. */
  readonly width: number;
  /** How long the column may be, each tile's length in it, the space between two. */
  readonly length: number;
  readonly tiles: Readonly<Record<TileKind, { readonly actor: string; readonly length: number; readonly half: boolean }>>;
  readonly gap: number;
  /** Where a new tile starts, from the top place along x; the way to the places. */
  readonly enterX: number;
  readonly move: number;
  readonly ease: Ease;
  /** The frame's colour by side, the board's own multiplied in, and the colour of a tile's other meshes. */
  readonly frame: Readonly<Record<CnSide, readonly number[]>>;
  readonly tint: readonly number[];
}

export const historyKey = (n: number): string => `cn:history:${String(n)}`;
export const isHistory = (key: string): boolean => key.startsWith('cn:history:');

/**
 * The keywords whose trigger has a tile. The server says which triggers belong in the history (`ShowInHistory`) and the
 * recording does not have it: a guess (docs/fidelity.md, row 22). A keyword that is an effect of its own, worked once,
 * and the "whenever" bolt show; one that only goes with a blow (Lifesteal, Poisonous) and an unknown one do not.
 */
const SHOWN_TRIGGERS: ReadonlySet<string> = new Set([
  'SECRET', 'DEATHRATTLE', 'TRIGGER_VISUAL', 'SPELLBURST', 'FRENZY', 'INSPIRE', 'AVENGE', 'RALLY',
]);
/** A full hand: a card drawn into it burns. */
const HAND_LIMIT = 10;
/** The steps whose block goes on while a choice of it is open (`Choice` steps). */
const FULL_BLOCKS: ReadonlySet<string> = new Set(['Play', 'HeroPower', 'Use', 'Attack', 'TurnStart']);

export interface HistoryInput {
  steps: readonly CnStep[];
  std: Pick<StdLook, 'card'>;
  /** Per step the failed draws' context (`CnContext.fatigue`). */
  fatigue: readonly (Fatigue | undefined)[];
  /** The file writes what triggers (`clientFields`): else a secret that goes off is told by its going. */
  triggers: boolean;
}

/** The tiles each step adds, oldest first. */
export function historyEvents(input: HistoryInput): Tile[][] {
  const reader = new Reader(input);
  const told = input.steps.map((step, i) => reader.step(step, i));
  // A play that opens a choice ends with it: its tiles come as the last choice of it is made.
  let held: Told[] = [];
  let n = 0;
  return input.steps.map(({ frame }, i) => {
    const next = input.steps[i + 1]?.frame.kind;
    held.push(...(told[i] ?? []));
    if (next === 'Choice' && (frame.kind === 'Choice' || FULL_BLOCKS.has(frame.kind))) return [];
    const out = held.map((t) => ({ ...t, n: n++ }));
    held = [];
    return out;
  });
}

const cardOf = (frame: CnFrame | undefined, id: number): CnCard | undefined => frame?.cards.find((c) => c.id === id);
const handOf = (frame: CnFrame | undefined, side: CnSide): CnCard[] => frame?.cards.filter((c) => c.side === side && c.zone === 'HAND') ?? [];

class Reader {
  private readonly input: HistoryInput;
  /** Our hand's Corrupt cards by id as they were first seen. */
  private readonly first = new Map<number, string>();
  private spent = 0;

  constructor(input: HistoryInput) {
    this.input = input;
  }

  private has(cardId: string, mechanic: string): boolean {
    return cardId !== '' && (this.input.std.card(cardId)?.mechanics?.includes(mechanic) ?? false);
  }

  step(step: CnStep, i: number): Told[] {
    const { frame, changes } = step;
    const before = this.input.steps[i - 1]?.frame;
    for (const c of frame.cards) if (c.side === 'L' && c.zone === 'HAND' && c.cardId !== '' && !this.first.has(c.id)) this.first.set(c.id, c.cardId);
    if (frame.kind === 'Start' || frame.kind === 'Mulligan') {
      this.pay(changes);
      return [];
    }
    return [...this.own(step, before), ...this.effects(step, before, i)];
  }

  /** The tile of the step's own action: a card played, a power, a location, an attack. */
  private own({ frame, changes }: CnStep, before: CnFrame | undefined): Told[] {
    const { actor, kind } = frame;
    if (!actor || (kind !== 'Play' && kind !== 'HeroPower' && kind !== 'Use' && kind !== 'Attack')) return [];
    const side = frame.by ?? actor.side;
    const tile = (cardId: string): Told => ({ kind: kind === 'Attack' ? 'attack' : 'played', side, cardId, premium: actor.premium ?? 0 });
    // The card as it was played: its effect may have made another of it by the step's end.
    const was = cardOf(before, actor.id)?.cardId;
    const came = changes.find((c) => c.kind === 'show' && c.id === actor.id && c.cardId !== '');
    const cardId = was || (came?.kind === 'show' ? came.cardId : '') || actor.cardId;
    if (kind !== 'Play') return cardId === '' ? [] : [tile(cardId)];
    if (side === 'O' && this.hiddenSecret(actor, cardId, changes)) return [{ ...tile(''), premium: 0, picture: this.secretPicture(frame, side) }];
    // Played and still a card back in the hand: forged there. Any other hidden card has no tile.
    if (cardId === '') return side === 'O' && actor.zone === 'HAND' ? [{ ...tile(''), premium: 0, picture: 'forge' }] : [];
    // A corrupted card shows what it was, then what it is.
    const old = this.first.get(actor.id);
    return old !== undefined && old !== cardId && this.has(old, 'CORRUPT') ? [tile(old), tile(cardId)] : [tile(cardId)];
  }

  /** An opponent's secret as it is played: never its card, whatever the file tells of it later. */
  private hiddenSecret(actor: CnCard, cardId: string, changes: readonly CnChange[]): boolean {
    if (this.has(cardId, 'SECRET')) return true;
    if (cardId === '' && actor.zone === 'SECRET') return true;
    return changes.some((c) => c.kind === 'show' && c.id === actor.id && c.zone === 'SECRET' && c.cardId === '');
  }

  private secretPicture(frame: CnFrame, side: CnSide): TilePicture {
    const hero = frame.cards.findLast((c) => c.side === side && c.type === 'HERO');
    const cls = this.input.std.card(hero?.cardId ?? '')?.cardClass?.toLowerCase();
    return `secret:${cls === 'hunter' || cls === 'paladin' || cls === 'rogue' ? cls : 'mage'}`;
  }

  /** The crystals our side has spent, by the file; whether the step paid exactly `n` at once for something. */
  private pay(changes: readonly CnChange[], n = 0): boolean {
    let paid = false;
    for (const c of changes) {
      if (c.kind !== 'player' || c.side !== 'L' || c.tag !== 'RESOURCES_USED') continue;
      if (n > 0 && c.value - this.spent === n) paid = true;
      this.spent = c.value;
    }
    return paid;
  }

  /** What went off in the step, in the file's order: triggers, secrets, failed draws, trades, forged and burnt cards. */
  private effects(step: CnStep, before: CnFrame | undefined, i: number): Told[] {
    const { frame, changes } = step;
    const out: Told[] = [];
    const add = (kind: TileKind, side: CnSide, cardId: string, premium = 0, picture?: TilePicture): void => {
      out.push({ kind, side, cardId, premium, ...(picture && { picture }) });
    };
    const spent = this.spent;
    const paid = (n: number): boolean => {
      this.spent = spent;
      return this.pay(changes, n);
    };
    const traded = paid(1), forged = paid(2);
    const tired = this.input.fatigue[i];
    const draws = tired ? fatigueStrikes(changes, tired) : [];
    const premiumOf = (id: number): number => (cardOf(before, id) ?? cardOf(frame, id))?.premium ?? 0;
    /** Each secret's card, once the file turned it up. */
    const open = new Map<number, string>();
    let strike = 0;
    for (const c of changes) {
      switch (c.kind) {
        case 'trigger':
          if (SHOWN_TRIGGERS.has(c.keyword)) add('trigger', c.side, c.cardId, premiumOf(c.id));
          break;
        case 'player': {
          const s = draws[strike];
          if (!fatigueChange(c) || !s || s.side !== c.side || s.n !== c.value) break;
          add('fatigue', s.side, '', 0, 'fatigue');
          strike++;
          break;
        }
        case 'show': {
          if (c.zone === 'SECRET' && c.cardId !== '') open.set(c.id, c.cardId);
          const was = cardOf(before, c.id);
          if (c.side === 'L' && c.zone === 'HAND' && was?.zone === 'HAND' && c.id !== frame.actor?.id && was.cardId !== c.cardId
            && forged && this.has(was.cardId, 'FORGE')) add('played', 'L', was.cardId, was.premium ?? 0);
          break;
        }
        case 'leave':
        case 'gone': {
          const was = cardOf(before, c.id);
          if (!was || c.id === frame.actor?.id) break;
          // Traded: back to the deck (`X`) for one crystal.
          if (c.kind === 'leave' && was.side === 'L' && was.zone === 'HAND' && traded && this.has(was.cardId, 'TRADEABLE')) add('played', 'L', was.cardId, was.premium ?? 0);
          // An older file does not write what triggers: a secret goes off as it goes. One never turned up stays unknown.
          const secret = open.get(c.id) ?? was.cardId;
          if (!this.input.triggers && was.zone === 'SECRET' && this.has(secret, 'SECRET')) add('trigger', was.side, secret, was.premium ?? 0);
          break;
        }
        default: break;
      }
    }
    // A file without the counter has one inferred draw.
    for (const s of draws.slice(strike)) add('fatigue', s.side, '', 0, 'fatigue');
    if (before) for (const side of ['L', 'O'] as const) if (this.burnt(step, before, side)) add('burned', side, '', 0, 'burned');
    return out;
  }

  /**
   * Whether cards of the side burnt: the file says only that its deck lost more than came to its hand and table (a card
   * that goes straight to the graveyard was never shown), and its hand is full.
   */
  private burnt({ frame, changes }: CnStep, before: CnFrame, side: CnSide): boolean {
    const lost = before.players[side].deck - frame.players[side].deck;
    if (lost <= 0) return false;
    const actor = frame.actor?.id;
    const full = handOf(frame, side).length >= HAND_LIMIT || handOf(before, side).filter((c) => c.id !== actor).length >= HAND_LIMIT;
    if (!full) return false;
    const came = new Set<number>();
    for (const c of changes) if (c.kind === 'show' && c.side === side && c.id !== actor && !cardOf(before, c.id)) came.add(c.id);
    return lost > came.size;
  }
}

/** The column after a step: newest first, the oldest let go while it is too long for its place. */
export function historyColumn(column: readonly Tile[], added: readonly Tile[], layout: HistoryLayout): Tile[] {
  const out = [...added].reverse().concat(column);
  const length = (): number => out.reduce((sum, t) => sum + layout.tiles[t.kind].length, (out.length - 1) * layout.gap);
  while (out.length > 0 && length() > layout.length) out.pop();
  return out;
}

/** The tiles of a column as objects of the scene at their places. */
export function historyObjects(column: readonly Tile[], layout: HistoryLayout): Record<string, Obj> {
  const out: Record<string, Obj> = {};
  let d = 0;
  for (const t of column) {
    const { length, half } = layout.tiles[t.kind];
    const z = layout.top[2] - d + (half ? length / 2 : 0);
    d += length + layout.gap;
    out[historyKey(t.n)] = {
      ...blank(historyKey(t.n), 'history', [layout.top[0], layout.top[1], z], layout.scale), side: t.side, cardId: t.cardId,
      golden: t.premium > 0, premium: t.premium, look: tileLook(t.kind, t.picture),
    };
  }
  return out;
}

/** The numbers of a hit, a heal and the glows that fade on after a block is over: a tile does not wait for them. */
const FADING: ReadonlySet<Track['prop']> = new Set(['splat', 'splatValue', 'flash', 'pop', 'hurt']);
/** The lanes that run on past a step. */
const LATE: ReadonlySet<Track['lane']> = new Set(['damage', 'shield', 'tail', 'carry', 'slide', 'look', 'pulse']);

/** When a step's block has ended, ms: its blows, deaths, summons and draws are over. */
export function blockEnd(tl: Timeline): number {
  let end = tl.impact ?? 0;
  for (const t of tl.tracks) if (!LATE.has(t.lane) && !FADING.has(t.prop)) end = Math.max(end, t.start + t.dur);
  return Math.min(end, tl.duration);
}

const PLACE = ['x', 'z'] as const;

/**
 * The column's part of a step: `tl` is the step without it, `prev` and `next` its scenes with it. As the block ends the
 * oldest tiles are gone, the new ones start from the left and all go to their places together, each from where it is;
 * `carried`: the tiles' tracks the step before left running.
 */
export function historyTimeline(tl: Timeline, prev: SceneState, next: SceneState, layout: HistoryLayout, carried: readonly Track[] = []): Timeline {
  const tracks: Track[] = [], carry: Track[] = [];
  const at = blockEnd(tl);
  const fresh = Object.keys(next.objects).some((key) => isHistory(key) && !(key in prev.objects));
  const keys = new Set([...Object.keys(prev.objects), ...Object.keys(next.objects)].filter(isHistory));
  for (const key of keys) {
    const a = prev.objects[key], z = next.objects[key];
    if (!z) {
      tracks.push({ key, prop: 'alpha', start: at, dur: 0, from: 1, to: 0, ease: 'step', lane: 'main' });
      continue;
    }
    for (const prop of PLACE) {
      const running = carried.filter((t) => t.key === key && t.prop === prop).sort((s, t) => s.start - t.start);
      const list = fresh ? running.filter((t) => t.start < at) : running;
      const start = a ? a[prop] : prop === 'x' ? layout.top[0] + layout.enterX : layout.top[2];
      if (!a) list.push({ key, prop, start: 0, dur: 0, from: start, to: start, ease: 'step', lane: 'tail' });
      if (fresh) {
        const from = list.length > 0 ? Number(evaluate(list, at)) : start;
        if (list.length > 0 || from !== z[prop]) list.push({ key, prop, start: at, dur: layout.move, from, to: z[prop], ease: layout.ease, lane: 'tail' });
      }
      const last = list.at(-1);
      if (!last) continue;
      tracks.push(...list.filter((t) => t.start < tl.duration));
      if (last.start + last.dur <= tl.duration) continue;
      // Played right on, the next step takes the rest over; stopped here, the scene is the snapshot.
      tracks.push({ key, prop, start: tl.duration, dur: 0, from: evaluate(list, tl.duration), to: z[prop], ease: 'step', lane: 'tail' });
      carry.push({ ...last, start: last.start - tl.duration, lane: 'carry' });
    }
  }
  return { ...tl, prev, next, tracks: [...tl.tracks, ...tracks], carry: [...tl.carry, ...carry] };
}

/** The columns of a replay: every step's tiles and what stands after it, made once. */
export class History {
  private readonly columns: Tile[][] = [];
  readonly layout: HistoryLayout;

  constructor(events: readonly (readonly Tile[])[], layout: HistoryLayout) {
    this.layout = layout;
    let column: Tile[] = [];
    for (const added of events) this.columns.push((column = added.length > 0 ? historyColumn(column, added, layout) : column));
  }

  column(i: number): readonly Tile[] {
    return this.columns[i] ?? [];
  }

  /** Whether the whole column is in a frame of this share of the 16:9 one's width: cut in two it is left out. */
  private fits(visible: number): boolean {
    const { top, width, length } = this.layout;
    const left = (z: number): number => project([top[0] - width / 2, top[1], z], 16, 9)[0] / 16;
    return Math.min(left(top[2]), left(top[2] - length)) >= (1 - visible) / 2;
  }

  /** The step's scene with its column; the scene itself while there is none to show. `visible`: `CnContext.visible`. */
  scene(i: number, state: SceneState, visible = 1): SceneState {
    const column = this.fits(visible) ? this.column(i) : [];
    return column.length === 0 ? state : { ...state, objects: { ...state.objects, ...historyObjects(column, this.layout) } };
  }
}
