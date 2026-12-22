import type { Lang, Texts } from '../i18n/index.ts';
import { icon, mdiArrowLeft, mdiFileUploadOutline, mdiFolderOpenOutline } from '../ui/icons.ts';
import { isTouch } from '../ui/pointer.ts';

// The start of app.html opened on its own (a browser tab, no replay in its address): open a replay from a file (drop
// it on the window or pick it) or by a link of the site, in the viewer's language. Over a replay already open (the
// gear's "Open another replay") it has a way back.

export interface StartEvents {
  /** The system's file dialog. */
  pick(): void;
  /** A pasted link or code; false: no replay of Hearthpulse, the field says so. */
  link(text: string): boolean;
  lang(lang: Lang): void;
  /** Back to the replay under the screen (shown only over one). */
  back(): void;
}

const LOGO_HEART = 'M12 21.4 10.6 20.1C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 '
  + '19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.6L12 21.4Z';
const LOGO_PULSE = 'M4.5 11h3.2l1.6-3.2 2.6 6 1.8-3.8h5.8';
const SVG = 'http://www.w3.org/2000/svg';

export class StartScreen {
  readonly element: HTMLElement;
  private readonly doc: Document;
  private readonly brand: HTMLElement;
  private readonly langGroup: HTMLElement;
  private readonly langButtons: HTMLButtonElement[];
  private readonly title: HTMLElement;
  private readonly dropText: HTMLElement;
  private readonly pickButton: HTMLButtonElement;
  private readonly pickText: HTMLElement;
  private readonly where: HTMLElement;
  private readonly or: HTMLElement;
  private readonly linkLabel: HTMLLabelElement;
  private readonly linkInput: HTMLInputElement;
  private readonly linkButton: HTMLButtonElement;
  private readonly linkError: HTMLElement;
  private readonly linkHint: HTMLElement;
  private readonly privacy: HTMLElement;
  private readonly keys: HTMLElement;
  private readonly legal: HTMLElement;
  private readonly backButton: HTMLButtonElement;
  private readonly backText: HTMLElement;
  private t: Texts | undefined;

  constructor(doc: Document, events: StartEvents) {
    this.doc = doc;
    const root = doc.createElement('main');
    root.className = 'hp-shell hp-start';
    root.hidden = true;
    const id = `hp-start-${Math.random().toString(36).slice(2)}`;

    const inner = doc.createElement('div');
    inner.className = 'hp-start__inner';

    const top = doc.createElement('div');
    top.className = 'hp-start__top';
    this.backButton = doc.createElement('button');
    this.backButton.type = 'button';
    this.backButton.className = 'hp-button hp-start__back';
    this.backText = doc.createElement('span');
    this.backButton.append(icon(doc, mdiArrowLeft, 18), this.backText);
    this.backButton.addEventListener('click', () => { events.back(); });
    this.backButton.hidden = true;
    this.brand = doc.createElement('div');
    this.brand.className = 'hp-start__brand';
    this.langGroup = doc.createElement('div');
    this.langGroup.className = 'hp-start__lang';
    this.langGroup.setAttribute('role', 'group');
    this.langButtons = (['ru', 'en'] as const).map(code => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'hp-button hp-button--toggle';
      b.textContent = code.toUpperCase();
      b.lang = code;
      b.addEventListener('click', () => { events.lang(code); });
      this.langGroup.append(b);
      return b;
    });
    top.append(this.backButton, this.brand, this.langGroup);

    const drop = doc.createElement('section');
    drop.className = 'hp-start__drop';
    drop.setAttribute('aria-labelledby', `${id}-title`);
    this.title = doc.createElement('h1');
    this.title.className = 'hp-start__title';
    this.title.id = `${id}-title`;
    this.dropText = doc.createElement('p');
    this.dropText.className = 'hp-start__text';
    this.pickButton = doc.createElement('button');
    this.pickButton.type = 'button';
    this.pickButton.className = 'hp-button hp-button--primary hp-start__pick';
    this.pickText = doc.createElement('span');
    this.pickButton.append(icon(doc, mdiFolderOpenOutline, 20), this.pickText);
    this.pickButton.addEventListener('click', () => { events.pick(); });
    this.where = doc.createElement('p');
    this.where.className = 'hp-start__hint';
    const art = icon(doc, mdiFileUploadOutline, 48);
    art.classList.add('hp-start__art');
    drop.append(art, this.title, this.dropText, this.pickButton, this.where);

    const form = doc.createElement('form');
    form.className = 'hp-start__link';
    form.noValidate = true;
    this.or = doc.createElement('p');
    this.or.className = 'hp-start__or';
    this.or.setAttribute('aria-hidden', 'true');
    this.linkLabel = doc.createElement('label');
    this.linkLabel.className = 'hp-start__label';
    this.linkLabel.htmlFor = `${id}-link`;
    const row = doc.createElement('div');
    row.className = 'hp-start__row';
    this.linkInput = doc.createElement('input');
    this.linkInput.id = `${id}-link`;
    this.linkInput.className = 'hp-start__input';
    this.linkInput.type = 'text';
    this.linkInput.inputMode = 'url';
    this.linkInput.autocomplete = 'off';
    this.linkInput.spellcheck = false;
    this.linkInput.setAttribute('autocapitalize', 'off');
    this.linkInput.setAttribute('aria-describedby', `${id}-hint ${id}-error`);
    this.linkInput.placeholder = 'https://hearthpulse.net/replay/…';
    this.linkButton = doc.createElement('button');
    this.linkButton.type = 'submit';
    this.linkButton.className = 'hp-button';
    row.append(this.linkInput, this.linkButton);
    this.linkError = doc.createElement('p');
    this.linkError.className = 'hp-start__error';
    this.linkError.id = `${id}-error`;
    this.linkError.setAttribute('role', 'alert');
    this.linkHint = doc.createElement('p');
    this.linkHint.className = 'hp-start__hint';
    this.linkHint.id = `${id}-hint`;
    form.append(this.or, this.linkLabel, row, this.linkError, this.linkHint);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const text = this.linkInput.value.trim();
      if (text === '') {
        this.linkInput.focus();
        return;
      }
      const ok = events.link(text);
      this.showLinkError(!ok);
      if (!ok) this.linkInput.focus();
    });
    this.linkInput.addEventListener('input', () => { this.showLinkError(false); });

    this.privacy = doc.createElement('p');
    this.privacy.className = 'hp-start__note';
    this.keys = doc.createElement('p');
    this.keys.className = 'hp-start__note hp-start__keys';
    inner.append(top, drop, form, this.privacy, this.keys);

    this.legal = doc.createElement('footer');
    this.legal.className = 'hp-start__legal';
    root.append(inner, this.legal);
    this.element = root;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** The texts of `t`'s language; the language's button pressed. */
  render(t: Texts): void {
    this.t = t;
    this.brand.replaceChildren(logo(this.doc), text(this.doc, 'hp-start__name', 'Hearthpulse'),
      text(this.doc, 'hp-start__product', t.t('Player.Start.Product')));
    this.langGroup.setAttribute('aria-label', t.t('Player.Dev.Language'));
    this.langButtons.forEach((b, i) => {
      const code = i === 0 ? 'ru' : 'en';
      b.setAttribute('aria-pressed', String(code === t.lang));
      b.setAttribute('aria-label', t.t(code === 'ru' ? 'Player.Dev.LanguageRu' : 'Player.Dev.LanguageEn'));
    });
    this.backText.textContent = t.t('Player.Start.Back');
    this.title.textContent = t.t('Player.Start.Title');
    this.dropText.textContent = t.t(isTouch(this.doc) ? 'Player.Start.DropTouch' : 'Player.Start.Drop');
    this.pickText.textContent = t.t('Player.Action.PickFile');
    this.where.textContent = t.t('Player.Start.Where');
    this.or.textContent = t.t('Player.Start.Or');
    this.linkLabel.textContent = t.t('Player.Start.Link');
    this.linkButton.textContent = t.t('Player.Start.LinkOpen');
    this.linkHint.textContent = t.t('Player.Start.LinkHint');
    if (this.linkError.textContent) this.linkError.textContent = t.t('Player.Start.LinkBad');
    this.privacy.textContent = t.t('Player.Start.Private');
    this.keys.textContent = t.t('Player.Start.Keys');
    this.legal.textContent = t.t('Player.Attribution');
  }

  /** Shown on its own, or `over` a replay (with the way back). */
  show(on: boolean, over = false): void {
    this.element.hidden = !on;
    this.element.dataset['over'] = String(on && over);
    this.backButton.hidden = !(on && over);
    if (!on) return;
    this.showLinkError(false);
    this.linkInput.value = '';
  }

  focus(): void {
    this.pickButton.focus({ preventScroll: true });
  }

  private showLinkError(on: boolean): void {
    this.linkError.textContent = on && this.t ? this.t.t('Player.Start.LinkBad') : '';
    this.linkInput.setAttribute('aria-invalid', String(on));
  }
}

function text(doc: Document, className: string, value: string): HTMLElement {
  const span = doc.createElement('span');
  span.className = className;
  span.textContent = value;
  return span;
}

/** The Hearthpulse heart (public/ui/logo.svg), inline: the page asks nothing more of its host. */
function logo(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('hp-start__logo');
  const heart = doc.createElementNS(SVG, 'path');
  heart.setAttribute('fill', '#d9ab49');
  heart.setAttribute('d', LOGO_HEART);
  const pulse = doc.createElementNS(SVG, 'path');
  pulse.setAttribute('fill', 'none');
  pulse.setAttribute('stroke', '#2e160b');
  pulse.setAttribute('stroke-width', '1.8');
  pulse.setAttribute('stroke-linecap', 'round');
  pulse.setAttribute('stroke-linejoin', 'round');
  pulse.setAttribute('d', LOGO_PULSE);
  svg.append(heart, pulse);
  return svg;
}
