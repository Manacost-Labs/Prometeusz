import type { PickableScene, ScenePick } from '../scene/contract.ts';

// The full card on hover (design.md §П5): a DOM <img> of the site's render next to the object, mouse only. The render
// comes from cdn.hearthpulse.net; a picture that does not decode within 1 s is not shown, without a message.

const DELAY_MS = 150;
const DECODE_MS = 1000;
const FADE_MS = 120;
const GAP = 12;
const MARGIN = 8;
/** The render's proportions (404×558). */
const RATIO = 558 / 404;
const CARD_ID = /^[A-Za-z0-9_]{1,64}$/;

export class HoverPreview {
  private pointer: { x: number; y: number } | undefined;
  private current: { cardId: string; img: HTMLImageElement } | undefined;
  private pending: ReturnType<typeof setTimeout> | undefined;
  private wanted = '';
  private readonly doc: Document;
  /** Where previews are laid: the player's root, so one may cover the panel but never leaves the player. */
  private readonly layer: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene: PickableScene;
  private readonly cardImageBase: string;

  constructor(doc: Document, layer: HTMLElement, canvas: HTMLCanvasElement, scene: PickableScene, cardImageBase: string) {
    this.doc = doc;
    this.layer = layer;
    this.canvas = canvas;
    this.scene = scene;
    this.cardImageBase = cardImageBase;
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.hide);
    doc.defaultView?.addEventListener('blur', this.hide);
  }

  /** After a step: the object under the pointer is gone or another one: the preview goes. */
  refresh(): void {
    if (!this.pointer || !this.current) return;
    const pick = this.scene.cardAt(this.pointer.x, this.pointer.y);
    if (pick?.cardId !== this.current.cardId) this.hide();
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
    const pick = this.scene.cardAt(this.pointer.x, this.pointer.y);
    if (!pick || !CARD_ID.test(pick.cardId)) {
      this.hide();
      return;
    }

    if (pick.cardId === this.wanted) return;
    this.wanted = pick.cardId;
    clearTimeout(this.pending);
    // A preview already on screen switches at once; the first one waits a moment.
    this.pending = setTimeout(() => { void this.show(pick); }, this.current ? 0 : DELAY_MS);
  };

  private async show(pick: ScenePick): Promise<void> {
    const img = this.doc.createElement('img');
    img.className = 'hp-preview';
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.decoding = 'async';
    img.src = `${this.cardImageBase}${pick.cardId}/full.webp`;
    const decoded = await Promise.race([
      img.decode().then(() => true, () => false),
      new Promise<boolean>(resolve => setTimeout(() => { resolve(false); }, DECODE_MS)),
    ]);
    if (!decoded || this.wanted !== pick.cardId) return;

    this.fadeOut();
    this.place(img, pick);
    this.layer.append(img);
    this.current = { cardId: pick.cardId, img };
  }

  private place(img: HTMLImageElement, pick: ScenePick): void {
    const layer = this.layer.getBoundingClientRect();
    const canvas = this.canvas.getBoundingClientRect();
    const width = Math.min(300, Math.max(180, canvas.width * 0.2));
    const height = width * RATIO;
    const left = canvas.left - layer.left + pick.left;
    const top = canvas.top - layer.top + pick.top;
    let x = left + pick.width + GAP;
    if (x + width > layer.width - MARGIN) x = left - GAP - width;
    const y = Math.min(Math.max(top + pick.height / 2 - height / 2, MARGIN), Math.max(MARGIN, layer.height - MARGIN - height));
    img.style.width = `${width}px`;
    img.style.left = `${Math.max(MARGIN, x)}px`;
    img.style.top = `${y}px`;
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
