import type { Lang } from '../i18n/index.ts';
import { isCardPicture, renderFile, type CardSpot, type PackRenders, type ReplayScene } from '../scene/index.ts';

// The full card on hover (design.md §П5): a DOM <img> of the card's render next to the object, mouse only. The render
// comes from the asset pack (P2c), else from cdn.hearthpulse.net; a picture that does not decode within 1 s, or the
// CDN's bare art, is not shown, without a message.

const DELAY_MS = 150;
const DECODE_MS = 1000;
const FADE_MS = 120;
const GAP = 12;
const MARGIN = 8;
/** Proportions of a render until the picture tells its own (the site's 404×558; the pack's are 512×776). */
const RATIO = 558 / 404;
const CARD_ID = /^[A-Za-z0-9_]{1,64}$/;

/** Where the preview's picture comes from, in order: the pack's render in the interface language, then the CDN. */
export function previewSources(cardId: string, pack: { baseUrl: string; renders: PackRenders | null }, lang: Lang,
  cardImageBase: string): string[] {
  const file = pack.renders ? renderFile(pack.renders, cardId, lang) : null;
  const cdn = `${cardImageBase}${cardId}/full.webp`;
  return file ? [`${pack.baseUrl}${file}`, cdn] : [cdn];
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
  private current: { cardId: string; img: HTMLImageElement } | undefined;
  private pending: ReturnType<typeof setTimeout> | undefined;
  private wanted = '';
  private readonly doc: Document;
  /** Where previews are laid: the player's root, so one may cover the panel but never leaves the player. */
  private readonly layer: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene: ReplayScene;
  /** The picture's URLs for a card id, tried in order (`previewSources`). */
  private readonly sources: (cardId: string) => string[];

  constructor(doc: Document, layer: HTMLElement, canvas: HTMLCanvasElement, scene: ReplayScene,
    sources: (cardId: string) => string[]) {
    this.doc = doc;
    this.layer = layer;
    this.canvas = canvas;
    this.scene = scene;
    this.sources = sources;
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.hide);
    doc.defaultView?.addEventListener('blur', this.hide);
  }

  /** After a step: the object under the pointer is gone or another one: the preview goes. */
  refresh(): void {
    if (!this.pointer || !this.current) return;
    if (validSpot(this.scene.cardAt(this.pointer.x, this.pointer.y))?.cardId !== this.current.cardId) this.hide();
  }

  dispose(): void {
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerleave', this.hide);
    this.doc.defaultView?.removeEventListener('blur', this.hide);
    this.hide();
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    const box = this.canvas.getBoundingClientRect();
    this.pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    const pick = validSpot(this.scene.cardAt(this.pointer.x, this.pointer.y));
    if (!pick) {
      this.hide();
      return;
    }

    if (pick.cardId === this.wanted) return;
    this.wanted = pick.cardId;
    clearTimeout(this.pending);
    // A preview already on screen switches at once; the first one waits a moment.
    this.pending = setTimeout(() => { void this.show(pick); }, this.current ? 0 : DELAY_MS);
  };

  private async show(pick: CardSpot): Promise<void> {
    // One budget for all sources: a pack file that fails at once leaves the CDN almost the whole second.
    const deadline = performance.now() + DECODE_MS;
    for (const src of this.sources(pick.cardId)) {
      const left = deadline - performance.now();
      if (left <= 0) return;
      const img = this.doc.createElement('img');
      img.className = 'hp-preview';
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      img.decoding = 'async';
      img.src = src;
      const decoded = await Promise.race([
        img.decode().then(() => true, () => false),
        new Promise<boolean>(resolve => setTimeout(() => { resolve(false); }, left)),
      ]);
      if (this.wanted !== pick.cardId) return;
      if (!decoded || !isCardPicture(src, img.naturalWidth, img.naturalHeight)) continue;

      this.fadeOut();
      this.place(img, pick);
      this.layer.append(img);
      this.current = { cardId: pick.cardId, img };
      return;
    }
  }

  private place(img: HTMLImageElement, pick: CardSpot): void {
    const ratio = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalHeight / img.naturalWidth : RATIO;
    const box = previewBox(pick, this.canvas.getBoundingClientRect(), this.layer.getBoundingClientRect(), ratio);
    img.style.width = `${box.width}px`;
    img.style.left = `${box.left}px`;
    img.style.top = `${box.top}px`;
  }

  private fadeOut(): void {
    const old = this.current;
    this.current = undefined;
    if (!old) return;
    old.img.classList.add('hp-preview--out');
    setTimeout(() => { old.img.remove(); }, FADE_MS);
  }

  private readonly hide = (): void => {
    clearTimeout(this.pending);
    this.wanted = '';
    this.fadeOut();
  };
}
