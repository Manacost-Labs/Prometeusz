// The signature cards of a pack (docs/assets.md "Signature cards"): which frame, picture and shadow a card of premium 3
// has (`scene/signature.json`). The file is read beside the kit, only for a replay that has such a card and a pack that
// lists the file; its pictures are asked for by the cards the replay shows. Kept apart from the kit's own files.
import type { CnReplay } from '@hearthpulse/hpr';
import type { Obj } from '../model.ts';
import { inPack, PackError } from '../pack.ts';
import type { ActorContext } from '../render/actors.ts';

/** The PREMIUM of a signature card. */
export const SIGNATURE = 3;

/** The actors of the signature frames (`frames` of the file): their templates are `sig:<actor>`. */
export const SIGNATURE_ACTORS = [
  'std.hand.minion.signature', 'std.hand.minion.signature.25', 'std.hand.minion.signature.26', 'std.hand.spell.signature',
  'std.hand.weapon.signature', 'std.hand.location.signature', 'std.hand.hero.signature', 'std.hand.hero.signature.deathwing',
  'std.minion.signature', 'std.minion.signature.25', 'std.minion.signature.26', 'std.weapon.signature', 'std.location.signature',
  'std.hero.signature',
] as const;
export type SignatureActor = (typeof SIGNATURE_ACTORS)[number];

/** The taunt shields of the minions' three frames, each with its stealthed version; `:fx` its gleam and its pieces. */
export const SIGNATURE_TAUNTS = [
  'taunt.signature', 'taunt.signature.25', 'taunt.signature.26', 'taunt.signature.stealth', 'taunt.signature.25.stealth',
  'taunt.signature.26.stealth',
] as const;
export type SignatureTaunt = (typeof SIGNATURE_TAUNTS)[number];

export type SignatureTemplate = `sig:${SignatureActor}` | `sig:${SignatureTaunt}` | `sig:${SignatureTaunt}:fx`;

/** A signature card as the file has it. */
export interface SignatureCard {
  hand: SignatureActor;
  /** None for a spell. */
  play: SignatureActor | null;
  /** Its picture. */
  url: string;
  /** The picture's scale and offset on its mesh. */
  st: readonly [number, number, number, number];
  shader: string;
  /** The texture of the scene's pool that darkens the picture under the frame; null: none. */
  shadow: string | null;
  /** `_SecondTint` and `_BlendIntensity` of the oldest frame's shader. */
  tint?: readonly number[];
  blend?: number;
}

/** The signature cards by id; undefined for a card the file does not list. */
export interface SignatureBook { of(cardId: string): SignatureCard | undefined }

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const numbers = (v: unknown, n: number): number[] | null =>
  (Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]) : null);
const actor = (v: unknown): SignatureActor | null => SIGNATURE_ACTORS.find((a) => a === v) ?? null;

/** The file's URL by the manifest, null in a pack without it. */
export function signatureUrl(manifest: unknown, base: string): string | null {
  const scene = isRec(manifest) ? manifest.scene : undefined;
  const entry = isRec(scene) ? scene.signature : undefined;
  const file = isRec(entry) ? text(entry.file) : null;
  return file ? inPack(file, base) : null;
}

/** Reads the file; a card whose frame it does not know, or knows without a hand, is not listed. */
export function readSignature(doc: unknown, base: string): SignatureBook {
  if (!isRec(doc) || doc.version !== 1 || !isRec(doc.frames) || !isRec(doc.cards)) throw new PackError('pack: signature.json of an unknown form');
  const { frames, cards } = doc;
  const pattern = text(doc.pattern);
  if (!pattern?.includes('{cardId}')) throw new PackError('pack: signature.json without the pictures\' pattern');
  const made = new Map<string, SignatureCard | undefined>();
  const make = (id: string): SignatureCard | undefined => {
    const c = Object.hasOwn(cards, id) ? cards[id] : undefined;
    if (!isRec(c)) return undefined;
    const f = frames[String(c.frame)];
    const hand = isRec(f) ? actor(f.hand) : null;
    const shader = isRec(f) ? text(f.shader) : null;
    if (!isRec(f) || !hand || !shader) return undefined;
    const tint = numbers(f.tint, 4);
    return {
      hand, play: actor(f.play), shader, url: inPack(pattern.replace('{cardId}', text(c.art) ?? id), base),
      st: (numbers(c.st, 4) as [number, number, number, number] | null) ?? [1, 1, 0, 0],
      shadow: c.shadow === null ? null : text(f.shadow),
      ...(tint && { tint }), ...(typeof f.blend === 'number' && { blend: f.blend }),
    };
  };
  return {
    of(id) {
      if (!made.has(id)) made.set(id, make(id));
      return made.get(id);
    },
  };
}

/** The cards of the replay with the signature's PREMIUM. */
export function signatureIds(replay: Pick<CnReplay, 'steps'>): Set<string> {
  const ids = new Set<string>();
  for (const { frame } of replay.steps) {
    for (const c of [...frame.cards, frame.actor, frame.target]) if (c?.cardId && c.premium === SIGNATURE) ids.add(c.cardId);
  }
  return ids;
}

/** The templates of the listed cards of `ids`: both actors and, for a minion, its taunts. */
export function signatureTemplates(ids: Iterable<string>, book: SignatureBook): SignatureTemplate[] {
  const want = new Set<SignatureTemplate>();
  for (const id of ids) {
    const c = book.of(id);
    if (!c) continue;
    want.add(`sig:${c.hand}`);
    if (!c.play) continue;
    want.add(`sig:${c.play}`);
    const shield = tauntOf(c.play);
    if (shield) for (const t of [shield, `${shield}.stealth`] as SignatureTaunt[]) want.add(`sig:${t}`).add(`sig:${t}:fx`);
  }
  return [...want];
}

/** A frame's taunt, without its stealthed version. */
export type TauntName = 'taunt.signature' | 'taunt.signature.25' | 'taunt.signature.26';

/** The taunt of a minion's frame in play (`spellTables`), null for another actor. */
export function tauntOf(play: SignatureActor): TauntName | null {
  switch (play) {
    case 'std.minion.signature': return 'taunt.signature';
    case 'std.minion.signature.25': return 'taunt.signature.25';
    case 'std.minion.signature.26': return 'taunt.signature.26';
    default: return null;
  }
}

/** The signature card `o` is drawn as in the hand or in play: null for another finish, an unlisted card or a kit without its actor. */
export function signatureOf(ctx: Pick<ActorContext, 'signature' | 'kit'>, o: Pick<Obj, 'premium' | 'cardId'>, where: 'hand' | 'play'): SignatureCard | null {
  const card = o.premium === SIGNATURE ? ctx.signature?.of(o.cardId) : undefined;
  const actor = card?.[where];
  return card && actor && ctx.kit.templates[`sig:${actor}`] ? card : null;
}
