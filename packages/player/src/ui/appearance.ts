import type { AppearanceOption, Lighting, ReplayAppearance } from '@hearthpulse/scene';
import { mdiPaletteOutline } from '@mdi/js';
import type { Texts } from '../i18n/index.ts';
import { icon } from './icons.ts';

/** Local to an open replay. No storage, network catalog or extra player instance. */
export class AppearancePicker {
  readonly button: HTMLButtonElement;
  readonly element: HTMLElement;
  private readonly refresh: (() => void)[] = [];

  constructor(doc: Document, id: string, t: Texts, look: ReplayAppearance, toggle: () => void) {
    const title = t.t('Player.Appearance.Title');
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'hp-round hp-appearance-button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-controls', id);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-haspopup', 'dialog');
    button.append(icon(doc, mdiPaletteOutline, 24));
    button.addEventListener('click', toggle);
    this.button = button;

    const dialog = doc.createElement('div');
    dialog.className = 'hp-popover hp-appearance';
    dialog.id = id;
    dialog.hidden = true;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', title);
    const heading = doc.createElement('h2');
    heading.className = 'hp-popover__title';
    heading.textContent = title;
    dialog.append(heading);
    const field = (key: string, label: string, list: readonly AppearanceOption[], value: () => string,
      change: (id: string) => Promise<boolean>): void => {
      const row = doc.createElement('label');
      row.textContent = label;
      const select = doc.createElement('select');
      select.name = key;
      select.setAttribute('aria-label', label);
      for (const { id, name } of list) {
        const option = doc.createElement('option');
        option.value = id;
        option.textContent = name;
        select.append(option);
      }
      select.value = value();
      this.refresh.push(() => { if (!select.hasAttribute('aria-busy')) select.value = value(); });
      const status = doc.createElement('span');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      let revision = 0;
      select.addEventListener('change', () => {
        const current = ++revision;
        status.textContent = t.t('Player.Appearance.Loading');
        select.setAttribute('aria-busy', 'true');
        void change(select.value).catch(() => false).then((ok) => {
          if (current !== revision) return;
          select.removeAttribute('aria-busy');
          select.value = value();
          status.textContent = ok ? '' : t.t('Player.Appearance.Failed');
        });
      });
      row.append(select, status);
      dialog.append(row);
    };
    field('board', t.t('Player.Appearance.Board'), look.boards, () => look.board, (v) => look.selectBoard(v));
    if (look.bartenders.length > 2) {
      field('bartender', t.t('Player.Appearance.Bartender'), look.bartenders, () => look.bartender, (v) => look.selectBartender(v));
    }
    const modes: readonly Lighting[] = ['auto', 'full', 'low', 'off'];
    field('lighting', t.t('Player.Appearance.Light'), modes.map((id) => ({ id, name: t.t(`Player.Appearance.${id}`) })),
      () => look.lighting, (id) => {
        const mode = modes.find((m) => m === id);
        if (mode) look.setLighting(mode);
        return Promise.resolve(!!mode);
      });
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'hp-button';
    close.textContent = t.t('Player.Help.Close');
    close.addEventListener('click', toggle);
    dialog.addEventListener('keydown', (event) => {
      // Selects keep their own keyboard navigation and do not trigger player shortcuts.
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        toggle();
      }
    });
    dialog.append(close);
    this.element = dialog;
  }

  get open(): boolean { return !this.element.hidden; }

  show(open: boolean): void {
    this.element.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    if (open) {
      for (const refresh of this.refresh) refresh();
      this.element.querySelector('select')?.focus();
    }
  }
}
