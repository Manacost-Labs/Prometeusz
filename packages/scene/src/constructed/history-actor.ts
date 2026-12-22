// A tile of the history column (`HistoryTile_Card`, `_Attack`, `_Trigger`): the frame in its side's colour, the portrait
// cut out of the card's art by the pack (`history.json`), the sword or the lightning of a half one.
import type * as THREE from 'three';
import type { Obj } from '../model.ts';
import { Actor, partMeshes, type ActorContext } from '../render/actors.ts';
import type { StdTemplate } from '../render/kit.ts';
import { setMainTexture, type SceneMaterial } from '../render/materials.ts';
import type { HistoryBook } from './history-data.ts';
import { readTile } from './history-look.ts';

/** The template of a tile's actor (`std.history.card` → `std:history:card`). */
export const historyTemplate = (actor: string): StdTemplate => actor.replaceAll('.', ':') as StdTemplate;

const PORTRAIT = 'Custom/HistoryTilePortrait';

const paint = (m: SceneMaterial, c: readonly number[]): void => {
  (m.uniforms.tint?.value as THREE.Vector4 | undefined)?.set(c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, c[3] ?? 1);
};

export class HistoryActor extends Actor {
  private portrait: SceneMaterial | null = null;
  /** The card whose art the portrait shows, or the picture's texture. */
  private art = '';
  private picture: THREE.Texture | null = null;
  private made = false;

  constructor(ctx: ActorContext) {
    super('history', ctx);
  }

  /** A tile never changes: its key is its number in the game. */
  private make(o: Obj, book: HistoryBook): void {
    this.made = true;
    const { kind, picture } = readTile(o.look);
    const tile = book.layout.tiles[kind];
    const t = this.template(historyTemplate(tile.actor));
    if (!t) return;
    const own = picture === null;
    // A card's portrait is drawn by its CardDef's material, a picture by the prefab's.
    const parts = own ? t.parts.map((p) => (p.portrait === null ? p : { ...p, mats: p.mats.map((m, i) => (i === p.portrait ? { ...m, shader: PORTRAIT } : m)) })) : t.parts;
    const portraits: SceneMaterial[] = [];
    this.add(partMeshes(parts, this.ctx, this.fx, this.mats, portraits));
    let k = 0;
    for (const p of t.parts) for (let i = 0; i < p.mats.length; i++) {
      const m = this.mats[k++];
      if (!m || p.name.endsWith('_Shadow')) continue;
      paint(m, p.portrait !== null && i === 0 ? book.layout.frame[o.side === 'O' ? 'O' : 'L'] : book.layout.tint);
    }
    this.portrait = portraits[0] ?? null;
    const [a, b, c, d] = book.crop(own ? o.cardId : null, tile.half);
    (this.portrait?.uniforms.st0?.value as THREE.Vector4 | undefined)?.set(a, b, c, d);
    this.art = own ? book.art(o.cardId) : '';
    const of = (id: string | undefined): THREE.Texture | null => {
      const ref = id === undefined ? null : this.ctx.kit.poolTexture?.(id);
      return ref ? this.ctx.tex(ref) : null;
    };
    if (picture) this.picture = of(book.pictures[picture]);
    // The warm-up names every picture a tile may have: they come with the column.
    if (this.ctx.probe) for (const id of Object.values(book.pictures)) of(id);
  }

  protected update(o: Obj): void {
    const book = this.ctx.kit.history;
    if (!this.made && book) this.make(o, book);
    // The card's art may still be on its way: asked for every frame, as the other portraits.
    if (this.portrait) setMainTexture(this.portrait, this.art === '' ? this.picture : this.ctx.art(this.art));
  }
}
