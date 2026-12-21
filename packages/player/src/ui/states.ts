import type { TextKey, Texts } from '../i18n/index.ts';
import type { PackIssue } from '../load/pack.ts';
import type { ErrorKind } from '../load/source.ts';
import {
  icon, mdiAlertCircleOutline, mdiCardsOutline, mdiFileAlertOutline, mdiFileCancelOutline, mdiFileQuestionOutline,
  mdiFolderZipOutline, mdiHistory, mdiImageOffOutline, mdiLinkVariantOff, mdiMonitorOff, mdiWifiOff,
} from './icons.ts';

// The cards of AC13 (design.md, «Состояния»): what each stop says and what it offers.

export type ErrorAction = 'retry' | 'reload' | 'pick-other';

export interface ErrorView {
  icon: string;
  title: TextKey;
  body: TextKey;
  /** One more line on the dev page. */
  devLine?: TextKey;
  actions: ErrorAction[];
}

/**
 * `dev`: a page with a file picker (the dev page, app.html opened on its own), where a wrong or missing replay is
 * replaced by another; the dev server's own line on the pack only in a dev build. `pack`: why the pack did not load;
 * `local`: the app's own page (`?embed=app`), whose pack is on the computer, so no "check the connection".
 */
export function errorView(kind: ErrorKind, dev: boolean, pack?: PackIssue, local = false): ErrorView {
  const pick: ErrorAction[] = dev ? ['pick-other'] : [];
  switch (kind) {
    case 'not-replay':
      return { icon: mdiFileQuestionOutline, title: 'Player.Error.NotReplay.Title', body: 'Player.Error.NotReplay.Body', actions: pick };
    case 'unsupported':
      return { icon: mdiFileAlertOutline, title: 'Player.Error.Unsupported.Title', body: 'Player.Error.Unsupported.Body', actions: pick };
    case 'constructed':
      return { icon: mdiCardsOutline, title: 'Player.Error.Constructed.Title', body: 'Player.Error.Constructed.Body', actions: pick };
    case 'no-steps':
      return { icon: mdiHistory, title: 'Player.Error.NoSteps.Title', body: 'Player.Error.NoSteps.Body', actions: pick };
    case 'too-large':
      return { icon: mdiFileCancelOutline, title: 'Player.Error.TooLarge.Title', body: 'Player.Error.TooLarge.Body', actions: pick };
    case 'no-gzip':
      return { icon: mdiFolderZipOutline, title: 'Player.Error.NoGzip.Title', body: 'Player.Error.NoGzip.Body', actions: pick };
    case 'not-found':
      return { icon: mdiLinkVariantOff, title: 'Player.Error.NotFound.Title', body: 'Player.Error.NotFound.Body', actions: pick };
    case 'network':
      return { icon: mdiWifiOff, title: 'Player.Error.Network.Title', body: 'Player.Error.Network.Body', actions: ['retry'] };
    case 'assets':
      if (pack === 'broken') return { icon: mdiImageOffOutline, title: 'Player.Error.PackBroken.Title', body: 'Player.Error.PackBroken.Body', actions: ['retry'] };
      if (pack === 'version') return { icon: mdiImageOffOutline, title: 'Player.Error.PackVersion.Title', body: 'Player.Error.PackVersion.Body', actions: ['retry'] };
      if (pack === 'missing' && local) return { icon: mdiImageOffOutline, title: 'Player.Error.PackMissing.Title', body: 'Player.Error.PackMissing.Body', actions: ['retry'] };
      return {
        icon: mdiImageOffOutline, title: 'Player.Error.Assets.Title', body: 'Player.Error.Assets.Body',
        ...(dev && import.meta.env.DEV && { devLine: 'Player.Error.AssetsDev' as const }), actions: ['retry'],
      };
    case 'webgl':
      return { icon: mdiMonitorOff, title: 'Player.Error.WebGl.Title', body: 'Player.Error.WebGl.Body', actions: [] };
    case 'webgl-lost':
      return { icon: mdiMonitorOff, title: 'Player.Error.WebGlLost.Title', body: 'Player.Error.WebGlLost.Body', actions: ['retry'] };
    case 'unknown':
      return { icon: mdiAlertCircleOutline, title: 'Player.Error.Unknown.Title', body: 'Player.Error.Unknown.Body', actions: ['reload'] };
  }
}

const actionText: Record<ErrorAction, TextKey> = {
  'retry': 'Player.Action.Retry',
  'reload': 'Player.Action.Reload',
  'pick-other': 'Player.Action.PickOther',
};

export interface CardContent {
  icon?: string;
  title: string;
  body?: string;
  lines?: string[];
  actions?: { text: string; run: () => void }[];
}

/** The state card: glyph, title, text, buttons. The first button is the primary one. */
export function stateCard(doc: Document, content: CardContent): HTMLElement {
  const card = doc.createElement('div');
  card.className = 'hp-card';
  if (content.icon) card.append(icon(doc, content.icon, 32, 'hp-card__icon'));
  const title = doc.createElement('h2');
  title.className = 'hp-card__title';
  title.textContent = content.title;
  card.append(title);
  for (const text of [...(content.body ? [content.body] : []), ...(content.lines ?? [])]) {
    const p = doc.createElement('p');
    p.className = 'hp-card__text';
    p.textContent = text;
    card.append(p);
  }

  if (content.actions && content.actions.length > 0) {
    const row = doc.createElement('div');
    row.className = 'hp-card__actions';
    content.actions.forEach((action, i) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = i === 0 ? 'hp-button hp-button--primary' : 'hp-button';
      button.textContent = action.text;
      button.addEventListener('click', action.run);
      row.append(button);
    });
    card.append(row);
  }

  return card;
}

export function errorCard(doc: Document, view: ErrorView, t: Texts, run: (action: ErrorAction) => void): HTMLElement {
  return stateCard(doc, {
    icon: view.icon,
    title: t.t(view.title),
    body: t.t(view.body),
    ...(view.devLine && { lines: [t.t(view.devLine)] }),
    actions: view.actions.map(action => ({ text: t.t(actionText[action]), run: () => { run(action); } })),
  });
}
