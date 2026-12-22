import { mdiAccountMultiple, mdiArrowLeft, mdiArrowRight, mdiClose, mdiMagnifyPlusOutline, mdiSwordCross } from '@mdi/js';
import type { BgCard, BgFrame, BgReplay, DuosBoards, DuosSide } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';
import type { ReplayScene } from '../scene/index.ts';
import type { PlaybackState } from '../player/playback.ts';
import type { NameOf } from './caption.ts';
import { icon } from './icons.ts';
import type { HoverPreview } from './preview.ts';
import './duos.css';

interface Options {
  replay: BgReplay;
  team: NonNullable<ReplayScene['duos']>;
  t: Texts;
  name: NameOf;
  preview: Pick<HoverPreview, 'stats'>;
  inspect(side?: DuosSide): void;
}

/** One fixed-height strip for both the site and the app. No second canvas, no scene recreation on a switch. */
export class DuosStrip {
  readonly element: HTMLElement;
  private readonly badge: HTMLElement;
  private readonly note: HTMLElement;
  private readonly boards: Record<DuosSide, HTMLButtonElement>;
  private readonly transfer: HTMLButtonElement;
  private readonly zoom: HTMLButtonElement;
  private readonly back: HTMLButtonElement;
  private readonly doc: Document;
  private readonly options: Options;
  private readonly recorded: boolean;
  private step = -1;
  private picture: ReturnType<Options['team']['transfer']> = null;

  constructor(frame: HTMLElement, layer: HTMLElement, options: Options) {
    const doc = this.doc = frame.ownerDocument;
    this.options = options;
    const { t, team } = options;
    this.recorded = team.boards.some(Boolean);
    this.element = doc.createElement('div');
    this.element.className = 'hp-duos';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', t.t('Player.Duos.Switch'));
    const title = this.span('name', t.t('Player.Duos.Name'));
    title.prepend(icon(doc, mdiAccountMultiple, 19));
    this.note = this.span('note');
    this.boards = { L: this.board('L'), P: this.board('P') };
    this.transfer = doc.createElement('button');
    this.transfer.type = 'button';
    this.transfer.className = 'hp-duos__transfer';
    this.transfer.setAttribute('aria-expanded', 'false');
    this.transfer.addEventListener('click', () => { this.toggleCard(); });
    this.element.append(title, this.note, this.boards.L, this.boards.P, this.transfer);

    this.badge = this.span('portal');
    this.badge.append(icon(doc, mdiAccountMultiple, 28));
    this.badge.setAttribute('aria-hidden', 'true');
    this.badge.hidden = true;
    this.zoom = doc.createElement('button');
    this.zoom.type = 'button';
    this.zoom.className = 'hp-duos__zoom';
    this.zoom.setAttribute('aria-label', t.t('Player.Duos.CloseCard'));
    this.zoom.hidden = true;
    this.zoom.addEventListener('click', () => { this.closeCard(); });
    // The card covers the player: Tab leaves it for the controls it hides, from the button that opened it.
    this.zoom.addEventListener('keydown', e => { if (e.key === 'Tab') this.closeCard(); });
    this.back = doc.createElement('button');
    this.back.type = 'button';
    this.back.className = 'hp-duos__back';
    this.back.hidden = true;
    this.back.append(icon(doc, mdiArrowLeft, 16), t.t('Player.Duos.Back'));
    this.back.addEventListener('click', () => { this.returnToFight(); });
    frame.append(this.badge, this.back);
    layer.append(this.zoom);
  }

  private span(kind: string, text = ''): HTMLElement {
    const el = this.doc.createElement('span');
    el.className = 'hp-duos__' + kind;
    el.textContent = text;
    return el;
  }

  private board(side: DuosSide): HTMLButtonElement {
    const button = this.doc.createElement('button');
    const { team } = this.options;
    button.type = 'button';
    button.className = 'hp-duos__board';
    button.dataset['side'] = side;
    button.addEventListener('click', () => {
      const current = team.boards[this.step];
      if (current) this.options.inspect(current.focus === side ? undefined : side);
    });
    button.append(icon(this.doc, mdiSwordCross, 16), this.span('label'), this.span('count'), this.span('row'));
    return button;
  }

  private portrait(card: BgCard, current?: HTMLElement): HTMLElement {
    const { team, name, t } = this.options;
    const label = name(card.cardId);
    const image = current?.dataset['id'] === card.cardId ? current : this.span('portrait', label.slice(0, 1));
    image.title = card.type === 'MINION' ? t.t('Match.Bg.Card.Stats', label, card.attack, card.health) : label;
    image.dataset['golden'] = String(card.golden);
    if (image === current) return image;
    image.dataset['id'] = card.cardId;
    image.setAttribute('aria-hidden', 'true');
    const show = (urls: string[]): void => {
      const [src, ...fallback] = urls;
      if (!src) return;
      const img = this.doc.createElement('img');
      img.alt = '';
      img.addEventListener('error', () => {
        const next = fallback.shift();
        if (next) img.src = next;
        else img.remove();
      });
      img.src = src;
      image.append(img);
    };
    if (team.portraits) void team.portraits(card.cardId).then(show);
    else show([team.portrait(card.cardId) ?? '']);
    return image;
  }

  private updateBoard(boards: DuosBoards, side: DuosSide): void {
    const { t } = this.options;
    const button = this.boards[side];
    const before = side === 'L' && boards.beforeCombat;
    const cards = before ? before.cards : boards[side];
    const label = t.t(before ? 'Player.Duos.Tavern' : side === 'P' ? 'Player.Duos.PartnerBoard' : 'Player.Duos.LocalBoard');
    button.disabled = side === 'L' && !before && !boards.localKnown;
    button.setAttribute('aria-label', label);
    const name = button.querySelector('.hp-duos__label');
    if (name) name.textContent = side === 'P' ? t.t('Player.Scene.Partner') : before ? t.t('Player.Duos.Before') : label;
    const active = side === boards.focus;
    button.dataset['active'] = String(active);
    const count = button.querySelector('.hp-duos__count');
    if (count) count.textContent = button.disabled ? '—' : String(cards.length);
    const row = button.querySelector('.hp-duos__row');
    if (!row) return;
    // Keep an unchanged portrait in place as stats change during combat.
    const tip = active ? [t.t('Player.Duos.Active')] : [];
    const hint = t.t(before ? 'Player.Duos.TavernTip' : 'Player.Duos.SwitchTip');
    button.title = button.disabled ? t.t('Player.Duos.NoLocal') : [label, ...tip, hint].join(' · ');
    for (const [i, card] of cards.slice(0, 7).entries()) {
      const current = row.children[i] as HTMLElement | undefined;
      const image = this.portrait(card, current);
      if (!current) row.append(image);
      else if (current !== image) current.replaceWith(image);
      tip.push(image.title);
    }
    while (row.children.length > cards.length) row.lastElementChild?.remove();
    button.setAttribute('aria-description', button.disabled ? button.title : [String(cards.length), ...tip].join(' · '));
  }

  private deal(frame: BgFrame): void {
    const { t, name, team } = this.options;
    const out = frame.kind === 'Pass';
    const from = t.t(out ? 'Player.Duos.Local' : 'Player.Scene.Partner');
    const to = t.t(out ? 'Player.Scene.Partner' : 'Player.Duos.Local');
    const card = frame.actor;
    const label = card ? name(card.cardId) : t.t('Player.Card.Unknown');
    const title = this.span('card', label);
    this.picture = team.transfer(this.step);
    this.transfer.disabled = !this.picture;
    this.transfer.title = this.picture ? t.t('Player.Duos.ShowCard', label) : label;
    this.transfer.setAttribute('aria-label', card
      ? t.t(out ? 'Player.Duos.Pass' : 'Player.Duos.Receive', label)
      : t.t(out ? 'Player.Duos.PassUnknown' : 'Player.Duos.ReceiveUnknown'));
    this.transfer.replaceChildren(this.span('from', from), icon(this.doc, mdiArrowRight, 16),
      ...(card ? [this.portrait(card)] : []), title, icon(this.doc, mdiArrowRight, 16), this.span('to', to));
    if (this.picture) this.transfer.append(icon(this.doc, mdiMagnifyPlusOutline, 16));
  }

  private toggleCard(): void {
    if (this.closeCard() || !this.picture) return;
    this.options.inspect();
    const picture = this.picture;
    const img = this.doc.createElement('img');
    img.alt = this.transfer.title;
    const fallback = [...(picture.fallback ?? [])];
    img.addEventListener('error', () => {
      if (!this.zoom.contains(img)) return;
      const next = fallback.shift();
      if (next) { img.src = next; return; }
      this.closeCard();
      this.transfer.disabled = true;
    });
    img.addEventListener('load', () => {
      if (!picture.stats || !this.zoom.contains(img)) return;
      void this.options.preview.stats(picture, img).then(stats => {
        if (!stats || !this.zoom.contains(img)) return;
        stats.className = 'hp-duos__stats';
        this.zoom.append(stats);
      });
    }, { once: true });
    img.src = picture.src;
    this.zoom.replaceChildren(img, icon(this.doc, mdiClose, 24));
    this.zoom.hidden = false;
    this.zoom.focus({ preventScroll: true });
    this.transfer.setAttribute('aria-expanded', 'true');
  }

  closeCard(): boolean {
    if (this.zoom.hidden) return false;
    const focused = this.doc.activeElement === this.zoom;
    this.zoom.hidden = true;
    this.zoom.replaceChildren();
    this.transfer.setAttribute('aria-expanded', 'false');
    if (focused) this.transfer.focus({ preventScroll: true });
    return true;
  }

  returnToFight(): boolean {
    const current = this.options.team.boards[this.step];
    if (!current || this.back.hidden) return false;
    this.options.inspect();
    this.boards[current.focus].focus({ preventScroll: true });
    return true;
  }

  update(state: PlaybackState): string {
    const { replay, t, team } = this.options;
    const frame = replay.steps[state.step]?.frame;
    if (!frame) return '';
    const boards = team.boards[state.step];
    if (state.playing || this.step !== state.step) this.closeCard();
    if (this.step !== state.step) {
      this.step = state.step;
      const deal = frame.kind === 'Pass' || frame.kind === 'Receive';
      this.boards.L.hidden = this.boards.P.hidden = !boards;
      this.transfer.hidden = this.badge.hidden = !deal;
      this.note.hidden = deal || !!boards;
      if (boards) {
        this.updateBoard(boards, 'L');
        this.updateBoard(boards, 'P');
      } else if (deal) {
        this.deal(frame);
      } else {
        this.note.textContent = t.t(!this.recorded ? 'Player.Duos.NoBoard'
          : frame.phase === 'Combat' ? 'Player.Duos.NoStep' : 'Player.Duos.CombatOnly');
      }
    }

    this.back.hidden = !boards || !state.focus;
    if (!boards) return '';
    const side = state.focus ?? boards.focus;
    this.boards.L.setAttribute('aria-pressed', String(side === 'L'));
    this.boards.P.setAttribute('aria-pressed', String(side === 'P'));
    return this.boards[side].getAttribute('aria-label') ?? '';
  }

  dispose(): void {
    this.element.remove();
    this.badge.remove();
    this.back.remove();
    this.zoom.remove();
  }
}
