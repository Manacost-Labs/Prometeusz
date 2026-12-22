import type { AppearanceOption, Lighting, ReplayAppearance } from '@hearthpulse/scene';
import type { Lang, TextKey, Texts } from '../i18n/index.ts';
import type { PanelSettings } from '../shell/settings.ts';
import { MOTIONS, QUALITIES } from '../storage.ts';
import { icon, mdiClose, mdiCogOutline, mdiFolderOpenOutline, mdiHelpCircleOutline, mdiKeyboardOutline, mdiLinkVariant } from './icons.ts';
import { isTouch } from './pointer.ts';

// The panel's gear: the viewer's settings (picture quality, animation, language), the table's look where the scene
// has one (Battlegrounds: board, bartender, lighting; docs/board-appearance.md), a link to the moment on screen and
// another replay. Its button and dialog keep the classes of the palette they took over (`hp-appearance-button`,
// `hp-appearance`): a page or a test that knew the palette finds the gear.

interface Choice {
  id: string;
  name: string;
}

const LANGS: readonly { id: Lang; key: TextKey }[] = [
  { id: 'ru', key: 'Player.Dev.LanguageRu' },
  { id: 'en', key: 'Player.Dev.LanguageEn' },
];

const LIGHTING: readonly Lighting[] = ['auto', 'full', 'low', 'off'];

export class SettingsMenu {
  readonly button: HTMLButtonElement;
  readonly element: HTMLElement;
  private readonly refresh: (() => void)[] = [];
  private readonly note: HTMLElement;
  private readonly manual: HTMLInputElement;
  private readonly doc: Document;
  private readonly t: Texts;
  private step = 0;

  constructor(doc: Document, id: string, t: Texts, look: ReplayAppearance | undefined, settings: PanelSettings | undefined,
    toggle: () => void, autoLow?: () => boolean, openHelp?: () => void) {
    this.doc = doc;
    this.t = t;
    const title = t.t('Player.Settings.Title');
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'hp-round hp-appearance-button hp-settings-button';
    button.title = t.t('Player.Settings.Tip');
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-controls', id);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-haspopup', 'dialog');
    button.append(icon(doc, mdiCogOutline, 24));
    button.addEventListener('click', toggle);
    this.button = button;

    const dialog = doc.createElement('div');
    dialog.className = 'hp-popover hp-appearance hp-settings';
    dialog.id = id;
    dialog.hidden = true;
    dialog.setAttribute('role', 'dialog');
    const head = doc.createElement('div');
    head.className = 'hp-settings__head';
    const heading = doc.createElement('h2');
    heading.className = 'hp-popover__title';
    heading.id = `${id}-title`;
    heading.textContent = title;
    dialog.setAttribute('aria-labelledby', heading.id);
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'hp-settings__close';
    close.setAttribute('aria-label', t.t('Player.Help.Close'));
    close.title = t.t('Player.Help.Close');
    close.append(icon(doc, mdiClose, 18));
    close.addEventListener('click', toggle);
    head.append(heading, close);
    dialog.append(head);

    if (settings) {
      const viewer = settings.viewer;
      const qualityHint = (): string => (viewer.quality === 'auto' && autoLow?.() ? t.t('Player.Settings.QualityAutoLow') : '');
      dialog.append(this.field('quality', t.t('Player.Settings.Quality'),
        QUALITIES.map(q => ({ id: q, name: t.t(`Player.Settings.Quality.${q}`) })), () => viewer.quality,
        v => { const q = QUALITIES.find(x => x === v); if (q) viewer.setQuality(q); return !!q; }, qualityHint));
      dialog.append(this.field('motion', t.t('Player.Settings.Motion'),
        MOTIONS.map(m => ({ id: m, name: t.t(`Player.Settings.Motion.${m}`) })), () => viewer.motion,
        v => { const m = MOTIONS.find(x => x === v); if (m) viewer.setMotion(m); return !!m; }));
      const lang = settings.lang;
      if (lang) {
        dialog.append(this.field('lang', t.t('Player.Settings.Language'), LANGS.map(l => ({ id: l.id, name: t.t(l.key) })),
          () => lang.value, v => { const l = LANGS.find(x => x.id === v); if (l && l.id !== lang.value) lang.set(l.id); return !!l; }));
      }
    }

    if (look) {
      const group = doc.createElement('h3');
      group.className = 'hp-settings__group';
      group.textContent = t.t('Player.Settings.Look');
      dialog.append(group,
        this.field('board', t.t('Player.Appearance.Board'), look.boards, () => look.board, v => look.selectBoard(v)));
      if (look.bartenders.length > 2) {
        dialog.append(this.field('bartender', t.t('Player.Appearance.Bartender'), look.bartenders, () => look.bartender,
          v => look.selectBartender(v)));
      }
      dialog.append(this.field('lighting', t.t('Player.Appearance.Light'),
        LIGHTING.map(id => ({ id, name: t.t(`Player.Appearance.${id}`) })), () => look.lighting, v => {
          const mode = LIGHTING.find(m => m === v);
          if (mode) look.setLighting(mode);
          return !!mode;
        }));
    }

    const actions = doc.createElement('div');
    actions.className = 'hp-settings__actions';
    const share = settings?.share;
    if (share) {
      const copy = this.action(mdiLinkVariant, t.t('Player.Settings.Share'), () => { void this.copy(share(this.step)); });
      copy.title = t.t('Player.Settings.ShareTip');
      copy.classList.add('hp-settings__share');
      actions.append(copy);
    }
    const open = settings?.open;
    if (open) {
      actions.append(this.action(mdiFolderOpenOutline, t.t('Player.Settings.Open'), () => {
        toggle();
        open();
      }));
    }
    if (openHelp) {
      const touch = isTouch(doc);
      actions.append(this.action(touch ? mdiHelpCircleOutline : mdiKeyboardOutline, t.t(touch ? 'Player.Help.TitleTouch' : 'Player.Settings.Help'), () => {
        openHelp();
      }));
    }
    this.note = doc.createElement('p');
    this.note.className = 'hp-settings__note';
    this.note.setAttribute('role', 'status');
    this.manual = doc.createElement('input');
    this.manual.className = 'hp-settings__link';
    this.manual.type = 'text';
    this.manual.readOnly = true;
    this.manual.hidden = true;
    this.manual.setAttribute('aria-label', t.t('Player.Settings.Share'));
    if (actions.childElementCount > 0) dialog.append(actions, this.note, this.manual);
    dialog.addEventListener('keydown', event => {
      // Selects keep their own keys; Esc closes the dialog (the player's own Esc does it first when it hears it).
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        toggle();
      }
    });
    this.element = dialog;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  /** The step a copied link opens on. */
  setStep(step: number): void {
    this.step = step;
  }

  show(open: boolean): void {
    this.element.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    if (!open) return;
    this.note.textContent = '';
    this.manual.hidden = true;
    for (const refresh of this.refresh) refresh();
    this.element.querySelector<HTMLElement>('select, .hp-settings__actions button')?.focus();
  }

  /** The link to the clipboard; where the page may not write there, the link selected for the viewer to copy. */
  private async copy(url: string): Promise<void> {
    this.manual.hidden = true;
    const step = this.step + 1;
    try {
      const clipboard = this.doc.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('no clipboard');
      await clipboard.writeText(url);
      this.note.textContent = this.t.t('Player.Settings.Copied', step);
    } catch {
      this.note.textContent = this.t.t('Player.Settings.CopyManual');
      this.manual.value = url;
      this.manual.hidden = false;
      this.manual.focus();
      this.manual.select();
    }
  }

  private action(path: string, text: string, run: () => void): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'hp-button hp-settings__action';
    const label = this.doc.createElement('span');
    label.textContent = text;
    b.append(icon(this.doc, path, 18), label);
    b.addEventListener('click', run);
    return b;
  }

  /**
   * A labelled select; `change` answers whether the choice took (a board may fail to load): while it works the select
   * is busy, after it shows what is in use, and a failure says so.
   */
  private field(key: string, label: string, list: readonly (Choice | AppearanceOption)[], value: () => string,
    change: (id: string) => Promise<boolean> | boolean, hint?: () => string): HTMLElement {
    const doc = this.doc;
    const row = doc.createElement('label');
    row.className = 'hp-field';
    const text = doc.createElement('span');
    text.className = 'hp-field__label';
    text.textContent = label;
    const select = doc.createElement('select');
    select.name = key;
    for (const { id, name } of list) {
      const option = doc.createElement('option');
      option.value = id;
      option.textContent = name;
      select.append(option);
    }
    select.value = value();
    const status = doc.createElement('span');
    status.className = 'hp-field__status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const syncHint = (): void => { if (hint) status.textContent = hint(); };
    syncHint();
    this.refresh.push(() => {
      if (!select.hasAttribute('aria-busy')) {
        select.value = value();
        syncHint();
      }
    });
    let revision = 0;
    select.addEventListener('change', () => {
      const current = ++revision;
      const answer = change(select.value);
      if (typeof answer === 'boolean') {
        select.value = value();
        syncHint();
        return;
      }
      status.textContent = this.t.t('Player.Appearance.Loading');
      select.setAttribute('aria-busy', 'true');
      void answer.catch(() => false).then(ok => {
        if (current !== revision) return;
        select.removeAttribute('aria-busy');
        select.value = value();
        status.textContent = ok ? '' : this.t.t('Player.Appearance.Failed');
      });
    });
    row.append(text, select, status);
    return row;
  }
}
