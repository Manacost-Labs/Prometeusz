import type { Lang } from '../i18n/index.ts';
import { CARD_IMAGE_BASE, isCardPicture, renderUrls, type CardSpot, type PackRenders, type ReplayScene } from '../scene/index.ts';
import { costMark, paintStats, statMarks } from './preview-stats.ts';

// The full card on hover (design.md §П5): a DOM <img> of the card's render next to the object, mouse only. The render
// comes from the asset pack (P2c), else from cdn.hearthpulse.net; a picture that does not decode within 1 s, or the
// CDN's bare art, is not shown, without a message. A hero's card (a leaderboard tile, our hero, the opponent's) is the
// scene's own `Bacon_Leaderboard_Hero` beside it, as the game pops it out (P4f): never a render.

const DELAY_MS = 150;
const DECODE_MS = 1000;
/** A source that has not answered for this long is no longer waited for alone (ms). */
const NEXT_SOURCE_MS = 300;
const FADE_MS = 120;
const GAP = 12;
const MARGIN = 8;
/** Proportions of a render until the picture tells its own (the site's 404×558; the pack's are 512×776). */
const RATIO = 558 / 404;
const CARD_ID = /^[A-Za-z0-9_]{1,64}$/;

/** Match the face on the table, including its recorded finish. */
export function previewSources(cardId: string, pack: { baseUrl: string; renders: PackRenders | null }, lang: Lang,
  cardImageBase: string, premium = 0): string[] {
  return renderUrls({ base: pack.baseUrl, renders: pack.renders, cardImageBase }, cardId, lang, premium, true);
}

/** What the preview needs of an `<img>`. */
export interface Picture {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  decode(): Promise<void>;
}

/**
 * The first source that decodes into a card within one budget for all of them. The next source is asked once the one
 * before it fails, or beside it after `NEXT_SOURCE_MS`: a site that does not answer must not keep the pack's own
 * picture away. The CDN's bare art is skipped. Null when no source has a card, or when `wanted` turns false; 'late' when
 * the budget ran out with a source still on its way.
 */
export function firstPicture<P extends Picture>(sources: readonly string[], make: (src: string) => P,
  isCard: (src: string, picture: P) => boolean, budgetMs: number, wanted: () => boolean): Promise<P | 'late' | null> {
  return new Promise(resolve => {
    let next = 0;
    let open = 0;
    let done = false;
    let ahead: ReturnType<typeof setTimeout> | undefined;
    const finish = (picture: P | 'late' | null): void => {
      if (done) return;
      done = true;
      clearTimeout(ahead);
      clearTimeout(end);
      resolve(picture);
    };
    const end = setTimeout(() => { finish('late'); }, budgetMs);
    const ask = (): void => {
      clearTimeout(ahead);
      if (done) return;
      const src = sources[next];
      if (src === undefined) {
        if (open === 0) finish(null);
        return;
      }
      next++;
      open++;
      const picture = make(src);
      if (next < sources.length) ahead = setTimeout(ask, NEXT_SOURCE_MS);
      void picture.decode().then(() => isCard(src, picture), () => false).then(card => {
        open--;
        if (!wanted()) finish(null);
        else if (card) finish(picture);
        else ask();
      });
    };
    ask();
  });
}

/** What the scene answered, if it names a card id and a finite outline; anything else gives no preview. */
export function validSpot(spot: unknown): CardSpot | null {
  if (typeof spot !== 'object' || spot === null) return null;
  const { cardId, left, top, width, height } = spot as Record<string, unknown>;
  if (typeof cardId !== 'string' || !CARD_ID.test(cardId)) return null;
  const box = [left, top, width, height];
  if (!box.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
  return spot as CardSpot;
}

/** What a preview shows: the card, and its live stats and cost when they are not as printed (two copies differ by them). */
export function previewKey(spot: CardSpot): string {
  const id = spot.premium ? `${spot.cardId}|${String(spot.premium)}` : spot.cardId;
  const s = spot.stats;
  const stats = s ? `|${String(s.attack)}:${s.attackTone}|${String(s.health)}:${s.healthTone}` : '';
  return `${id}${stats}${spot.cost ? `|cost${String(spot.cost.value)}:${spot.cost.tone}` : ''}`;
}

/**
 * Where the preview goes, in px of the layer (design.md §П5): right of the object with a gap of 12, left of it at the
 * right edge; centred on its height, kept 8 px inside the layer; 20 % of the board's width, 180 to 300 px.
 */
export function previewBox(spot: CardSpot, canvas: { left: number; top: number; width: number },
  layer: { left: number; top: number; width: number; height: number }, ratio = RATIO): { left: number; top: number; width: number } {
  const width = Math.min(300, Math.max(180, canvas.width * 0.2));
  const height = width * ratio;
  const left = canvas.left - layer.left + spot.left;
  const top = canvas.top - layer.top + spot.top;
  let x = left + spot.width + GAP;
  if (x + width > layer.width - MARGIN) x = left - GAP - width;
  const y = Math.min(Math.max(top + spot.height / 2 - height / 2, MARGIN), Math.max(MARGIN, layer.height - MARGIN - height));
  return { left: Math.max(MARGIN, x), top: y, width };
}

export class HoverPreview {
  private pointer: { x: number; y: number } | undefined;
  private current: { cardId: string; img: HTMLImageElement; stats: HTMLCanvasElement | null } | undefined;
  /** The pack's gem pictures by URL, loaded on the first preview with live stats. */
  private readonly gems = new Map<string, Promise<HTMLImageElement | null>>();
  /** The interface language: how a number of thousands is written. */
  private readonly lang: 'ru' | 'en';
  /** The hero whose card the scene draws (`ReplayScene.previewHero`), '' for none. */
  private hero = '';
  private pending: ReturnType<typeof setTimeout> | undefined;
  private wanted = '';
  /** The step is on the table (`PlaybackState.shown`). */
  private shown = true;
  /** The pointer moved over a step that was not on the table yet: it is looked at again once it is. */
  private moved = false;
  private readonly doc: Document;
  /** Where previews are laid: the player's root, so one may cover the panel but never leaves the player. */
  private readonly layer: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene: ReplayScene;
  /** The picture's URLs for a card id, tried in order (`previewSources`). */
  private readonly sources: (cardId: string, premium?: number) => string[];
  /** The CDN's base as the host configured it: its bare art is told apart by it (QA P2c Q4). */
  private readonly cardImageBase: string;

  constructor(doc: Document, layer: HTMLElement, canvas: HTMLCanvasElement, scene: ReplayScene,
    sources: (cardId: string, premium?: number) => string[], cardImageBase: string = CARD_IMAGE_BASE, lang: 'ru' | 'en' = 'ru') {
    this.doc = doc;
    this.lang = lang;
    this.layer = layer;
    this.canvas = canvas;
    this.scene = scene;
    this.sources = sources;
    this.cardImageBase = cardImageBase;
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.leave);
    doc.defaultView?.addEventListener('blur', this.leave);
  }

  /** The table moved: another card (or none) under the pointer takes the preview away; its own card it follows. */
  refresh(): void {
    if (!this.pointer || (!this.current && !this.hero)) return;
    const spot = validSpot(this.scene.cardAt(this.pointer.x, this.pointer.y));
    if (this.hero) {
      // The scene draws the hero's card beside the hero wherever it goes; asked again, it binds to the hero under the
      // pointer now (a tile and the hero on the table share their card).
      if (spot?.cardId !== this.hero || !spot.hero) this.hide();
      else this.showHero(spot);
      return;
    }
    if (!this.current) return;
    if (!spot || previewKey(spot) !== this.current.cardId) this.hide();
    else this.place(this.current, spot);
  }

  /**
   * Whether the step is on the table. The step's number comes before its table, which waits for textures: a pointer
   * that moved in between met the table before it, so once the step is shown it is looked at again. A pointer that
   * rested all along is not, or previews would pop up by themselves during playback.
   */
  setShown(shown: boolean): void {
    if (shown === this.shown) return;
    this.shown = shown;
    if (!shown) return;
    this.refresh();
    if (!this.moved) return;
    this.moved = false;
    this.look();
  }

  dispose(): void {
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerleave', this.leave);
    this.doc.defaultView?.removeEventListener('blur', this.leave);
    this.leave();
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    const box = this.canvas.getBoundingClientRect();
    this.pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    this.moved = !this.shown;
    this.look();
  };

  /** The card under the pointer gets its preview, none takes it away. */
  private look(): void {
    if (!this.pointer) return;
    const pick = validSpot(this.scene.cardAt(this.pointer.x, this.pointer.y));
    if (!pick) {
      this.hide();
      return;
    }

    // A hero's card already up follows the pointer from hero to hero at once, the same card or not.
    if (pick.hero && this.hero) {
      this.wanted = `hero:${pick.cardId}`;
      this.showHero(pick);
      return;
    }
    const wanted = pick.hero ? `hero:${pick.cardId}` : previewKey(pick);
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    clearTimeout(this.pending);
    // A preview already on screen switches at once; the first one waits a moment.
    const delay = this.current || this.hero ? 0 : DELAY_MS;
    this.pending = setTimeout(() => { if (pick.hero) this.showHero(pick); else void this.show(pick); }, delay);
  }

  /**
   * A hero's card is the scene's own (`Bacon_Leaderboard_Hero`, owner's bug P4f): never a card render, which for a
   * Battlegrounds hero is its Constructed card or nothing.
   */
  private showHero(pick: CardSpot): void {
    this.fadeOut();
    // The pointer as it is now: the hero may have moved from where it was a moment ago.
    this.hero = this.pointer && this.scene.previewHero(this.pointer) ? pick.cardId : '';
  }

  private async show(pick: CardSpot): Promise<void> {
    const key = previewKey(pick);
    const found = await firstPicture(this.sources(pick.cardId, pick.premium), src => this.image(src),
      (src, picture) => isCardPicture(src, picture.naturalWidth, picture.naturalHeight, this.cardImageBase),
      DECODE_MS, () => this.wanted === key);
    const img = found === 'late' ? null : found;
    const stats = img ? await this.stats(pick, img) : null;
    if (this.wanted !== key) return;
    // A card without a picture still takes a hero's card away (review P4f m5).
    this.hideHero();
    // A picture that was only late is asked for again when the pointer moves on the card.
    if (found === 'late') this.wanted = '';
    if (!img) return;

    // The table may have moved while the picture came: beside the card as it is now, or not at all.
    const now = this.pointer ? validSpot(this.scene.cardAt(this.pointer.x, this.pointer.y)) : null;
    if (!now || previewKey(now) !== key) {
      this.hide();
      return;
    }
    this.fadeOut();
    const current = { cardId: key, img, stats };
    this.place(current, now);
    this.layer.append(img);
    if (stats) this.layer.append(stats);
    this.current = current;
  }

  /**
   * The live stats and cost over the render (`paintStats`), or null: as printed, another render's shape, no gems in the
   * pack.
   */
  async stats(pick: Pick<CardSpot, 'stats' | 'cost'>, img: HTMLImageElement): Promise<HTMLCanvasElement | null> {
    const { naturalWidth: w, naturalHeight: h } = img;
    const price = pick.cost ? costMark(pick.cost, w, h) : null;
    const marks = [...(pick.stats ? statMarks(pick.stats, this.lang, w, h) : []), ...(price ? [price] : [])];
    const art = marks.length > 0 ? this.scene.statArt?.() ?? null : null;
    if (!art) return null;
    const load = (gem: 'attack' | 'health', url: string): Promise<HTMLImageElement | null> | null => (marks.some(m => m.gem === gem) ? this.gem(url) : null);
    const [attack, health] = await Promise.all([load('attack', art.attack), load('health', art.health)]);
    const canvas = this.doc.createElement('canvas');
    canvas.className = 'hp-preview hp-preview__stats';
    canvas.setAttribute('aria-hidden', 'true');
    paintStats(canvas, marks, art, { attack, health, cost: art.cost ?? null }, Math.round(512 * img.naturalHeight / img.naturalWidth));
    return canvas;
  }

  private gem(url: string): Promise<HTMLImageElement | null> {
    let entry = this.gems.get(url);
    if (!entry) {
      const img = this.doc.createElement('img');
      img.decoding = 'async';
      img.src = url;
      entry = img.decode().then(() => img, () => null);
      this.gems.set(url, entry);
    }
    return entry;
  }

  private image(src: string): HTMLImageElement {
    const img = this.doc.createElement('img');
    img.className = 'hp-preview';
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.decoding = 'async';
    img.src = src;
    return img;
  }

  private place(at: { img: HTMLImageElement; stats: HTMLCanvasElement | null }, pick: CardSpot): void {
    const { img } = at;
    const ratio = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalHeight / img.naturalWidth : RATIO;
    const box = previewBox(pick, this.canvas.getBoundingClientRect(), this.layer.getBoundingClientRect(), ratio);
    for (const el of at.stats ? [img, at.stats] : [img]) {
      el.style.width = `${box.width}px`;
      el.style.left = `${box.left}px`;
      el.style.top = `${box.top}px`;
    }
  }

  private fadeOut(): void {
    const old = this.current;
    this.current = undefined;
    if (!old) return;
    old.img.classList.add('hp-preview--out');
    old.stats?.classList.add('hp-preview--out');
    setTimeout(() => { old.img.remove(); old.stats?.remove(); }, FADE_MS);
  }

  private hideHero(): void {
    if (!this.hero) return;
    this.hero = '';
    this.scene.previewHero(null);
  }

  private readonly leave = (): void => {
    this.moved = false;
    this.hide();
  };

  private readonly hide = (): void => {
    clearTimeout(this.pending);
    this.wanted = '';
    this.fadeOut();
    this.hideHero();
  };
}
