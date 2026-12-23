// What the scene loads for the signature cards of a replay (docs/scene.md "Signature cards"): the list of the pack, then
// the actors of the listed cards; their pictures come with the steps that show them, their shields' clips after them.
import type * as THREE from 'three';
import type { CnReplay } from '@hearthpulse/hpr';
import type { Obj } from '../model.ts';
import type { ActorContext } from '../render/actors.ts';
import type { Kit } from '../render/kit.ts';
import type { Clip } from '../screens/clips.ts';
import { loadInstanceClips } from '../screens/kit.ts';
import { blank } from '../snapshot.ts';
import type { TextureCache } from '../textures.ts';
import type { StdLook } from './snapshot.ts';
import { readSignature, SIGNATURE, signatureIds, signatureTemplates, signatureUrl, tauntOf, type SignatureBook } from './signature.ts';
import { cardLook } from './standard.ts';

type Fetch = (url: string) => Promise<unknown>;

/** The replay's signature cards and the pack's list of them. */
export interface Signatures { ids: ReadonlySet<string>; book: SignatureBook }

/** The list, asked for only when the pack has one and the replay such a card; null without. */
export async function loadSignatures(manifest: unknown, base: string, replay: Pick<CnReplay, 'steps'>, fetch: Fetch): Promise<Signatures | null> {
  const url = signatureUrl(manifest, base);
  const ids = url ? signatureIds(replay) : null;
  return url && ids && ids.size > 0 ? { ids, book: readSignature(await fetch(url), base) } : null;
}

/** The actors of the replay's listed cards, into the kit. */
export const signatureKit = (kit: Kit, s: Signatures): Promise<void> => kit.ensure(signatureTemplates(s.ids, s.book));

/** The clips the pieces of their taunt shields fly by, into `clips`. */
export function signatureClips(manifest: unknown, base: string, { ids, book }: Signatures, clips: Map<string, Clip>, fetch: Fetch): Promise<void> {
  const files = new Set<string>();
  for (const id of ids) {
    const play = book.of(id)?.play;
    const taunt = play ? tauntOf(play) : null;
    if (taunt) files.add(`spells.${taunt}`);
  }
  return files.size > 0 ? loadInstanceClips(manifest, base, [...files], clips, fetch) : Promise.resolve();
}

/**
 * `ActorContext.signature`: a card's picture from the cache of the card textures, `dark` until it has come, `without` when
 * it cannot; `arrived`: the scene draws again.
 */
export function signaturePictures(
  book: SignatureBook, cache: Pick<TextureCache<THREE.Texture>, 'peek' | 'get' | 'hasFailed'>,
  to: { dark(): THREE.Texture; without(cardId: string): THREE.Texture; arrived(): void },
): NonNullable<ActorContext['signature']> {
  const asked = new Set<string>();
  return {
    of: (id) => book.of(id),
    picture(id) {
      const url = book.of(id)?.url;
      if (url === undefined || cache.hasFailed(url)) return to.without(id);
      const t = cache.peek(url);
      if (t) return t;
      if (!asked.has(url)) {
        asked.add(url);
        void cache.get(url).then(() => { asked.delete(url); to.arrived(); });
      }
      return to.dark();
    },
  };
}

/** One card of each frame the replay has, in the hand and in play, for the warm-up. */
export function signatureProbes({ ids, book }: Signatures, std: StdLook): Obj[] {
  const out: Obj[] = [];
  const seen = new Set<string>();
  const KINDS: Readonly<Record<string, Obj['kind']>> = { MINION: 'minion', WEAPON: 'weapon', LOCATION: 'location', HERO: 'hero' };
  for (const id of ids) {
    const card = book.of(id);
    const info = std.card(id);
    if (!card || !info || seen.has(card.hand)) continue;
    seen.add(card.hand);
    const look = cardLook({ cardId: id, type: info.type ?? '', cost: info.cost ?? 0 }, info);
    const probe = (kind: Obj['kind']): Obj => ({
      ...blank(`probe:sig:${kind}:${card.hand}`, kind, [-7.8, -20, -5], 1), side: 'L', cardId: id, look, premium: SIGNATURE, golden: true,
      attack: 1, health: 1, taunt: true,
    });
    out.push({ ...probe('hand'), used: true });
    const kind = card.play && KINDS[info.type ?? ''];
    if (kind) out.push(probe(kind));
  }
  return out;
}
