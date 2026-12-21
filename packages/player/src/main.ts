import './player.css';
import './ui/mobile.css';
import { isLang, texts, type Lang } from './i18n/index.ts';
import type { ReplaySource } from './load/source.ts';
import { DEFAULT_ASSETS_BASE, DEFAULT_CARD_IMAGE_BASE } from './mount.ts';
import { createPlayer, type PlayerHandle } from './player/player.ts';
import { createScene } from './scene/index.ts';
import { DownloadMeter } from './shell/meter.ts';
import { ViewerSettings } from './shell/settings.ts';
import { readLang, writeLang } from './storage.ts';
import { icon, mdiFileDownloadOutline, mdiFolderOpenOutline } from './ui/icons.ts';

// The local dev page (design.md §Р5): open a file, drop one on the window, or ?src=<same-origin path>, ?id=<site id>;
// ?lang=en; ?cdn=<same-origin path/> the card pictures of a host that serves them itself (mountReplayPlayer's
// cardImageBase). Never published: the site gets only embed.html (P6).

const params = new URLSearchParams(location.search);
let lang: Lang = ((): Lang => {
  const asked = params.get('lang');
  return isLang(asked) ? asked : readLang() ?? 'ru';
})();
let source = sourceOf(params);
let fileName = '';
let handle: PlayerHandle | undefined;
const viewer = new ViewerSettings(window);
viewer.mark(document.documentElement);
const meter = new DownloadMeter();

const app = document.getElementById('app');
if (!app) throw new Error('#app is missing');

const header = document.createElement('header');
header.className = 'hp-dev__header';
const logo = document.createElement('img');
logo.src = '/ui/logo.svg';
logo.alt = '';
logo.width = 24;
logo.height = 24;
const title = document.createElement('h1');
title.className = 'hp-dev__title';
const opened = document.createElement('span');
opened.className = 'hp-dev__file';
const openButton = document.createElement('button');
openButton.type = 'button';
openButton.className = 'hp-button';
const openText = document.createElement('span');
openButton.append(icon(document, mdiFolderOpenOutline, 20), openText);
const langGroup = document.createElement('div');
langGroup.className = 'hp-dev__lang';
langGroup.setAttribute('role', 'group');
const langButtons = (['ru', 'en'] as const).map(code => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hp-button hp-button--toggle';
  b.textContent = code.toUpperCase();
  b.addEventListener('click', () => { switchLang(code); });
  langGroup.append(b);
  return b;
});
header.append(logo, title, opened, openButton, langGroup);

const main = document.createElement('main');
main.className = 'hp-dev__main';
const host = document.createElement('div');
host.className = 'hp-dev__player';
main.append(host);

const picker = document.createElement('input');
picker.type = 'file';
picker.accept = '.hpr';
picker.hidden = true;
picker.addEventListener('change', () => {
  const file = picker.files?.[0];
  picker.value = '';
  if (file) openFile(file);
});
openButton.addEventListener('click', () => { picker.click(); });

const drop = document.createElement('div');
drop.className = 'hp-drop';
drop.hidden = true;
const dropText = document.createElement('p');
drop.append(icon(document, mdiFileDownloadOutline, 48), dropText);

app.append(header, main, drop, picker);
renderTexts();
mount(0);

let dragDepth = 0;
const carriesFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
window.addEventListener('dragenter', e => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  drop.hidden = false;
});
window.addEventListener('dragover', e => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', e => {
  if (!carriesFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) drop.hidden = true;
});
window.addEventListener('drop', e => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  drop.hidden = true;
  const files = [...(e.dataTransfer?.files ?? [])];
  const file = files.find(f => f.name.toLowerCase().endsWith('.hpr')) ?? files[0];
  if (file) openFile(file);
});

/** `?cdn=`: a path of this host ending in a slash; any other value (another host, a scheme) keeps the CDN. */
function cardImageBaseOf(query: URLSearchParams): string {
  const asked = query.get('cdn');
  return asked !== null && /^\/(?!\/)[\w./-]*\/$/.test(asked) && !asked.includes('..') ? asked : DEFAULT_CARD_IMAGE_BASE;
}

/** ?src only on this host (no request leaves for another), ?id as the site's id. */
function sourceOf(query: URLSearchParams): ReplaySource | null {
  const src = query.get('src');
  if (src) {
    let url: URL;
    try {
      url = new URL(src, location.href);
    } catch {
      // A broken address (`?src=http://[`) is treated as another host's: the empty state.
      return null;
    }

    return url.origin === location.origin ? { kind: 'url', url: url.pathname + url.search } : null;
  }

  const id = query.get('id');
  return id ? { kind: 'site', id } : null;
}

/** The player reads the file: its size first (too large is said before it is read), then the text. */
function openFile(file: File): void {
  source = { kind: 'file', file };
  fileName = file.name;
  const url = new URL(location.href);
  url.searchParams.delete('src');
  url.searchParams.delete('id');
  history.replaceState(null, '', url);
  renderTexts();
  mount(0);
}

function switchLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  writeLang(lang);
  const url = new URL(location.href);
  url.searchParams.set('lang', lang);
  history.replaceState(null, '', url);
  const step = Number(host.querySelector<HTMLElement>('.hp-player')?.dataset['step'] ?? 0);
  renderTexts();
  mount(step);
}

/** A new file or language replaces the player: stopped, on the step it was or the first, paused. */
function mount(startStep: number): void {
  handle?.destroy();
  handle = createPlayer(host, {
    source,
    assetsBase: DEFAULT_ASSETS_BASE,
    cardImageBase: cardImageBaseOf(params),
    lang,
    autoplay: false,
    startStep,
    pickFile: () => { picker.click(); },
    createScene,
    fetch: meter.wrap((url, init) => fetch(url, init)),
    onState: state => { if (state === 'loading') meter.reset(); },
    shell: {
      ...viewer.shell({ lang: { value: lang, set: switchLang }, open: () => { picker.click(); } }),
      loading: card => { meter.show(card, texts(lang)); },
    },
  });
}

function renderTexts(): void {
  const t = texts(lang);
  document.documentElement.lang = lang;
  document.title = t.t('Player.Dev.Title');
  title.textContent = t.t('Player.Dev.Title');
  opened.textContent = fileName ? t.t('Player.Dev.Opened', fileName) : '';
  opened.title = opened.textContent;
  openText.textContent = t.t('Player.Dev.Open');
  openButton.title = t.t('Player.Dev.OpenTip');
  langGroup.setAttribute('aria-label', t.t('Player.Dev.Language'));
  langButtons.forEach((b, i) => {
    const code = i === 0 ? 'ru' : 'en';
    b.setAttribute('aria-pressed', String(code === lang));
    b.setAttribute('aria-label', t.t(code === 'ru' ? 'Player.Dev.LanguageRu' : 'Player.Dev.LanguageEn'));
    b.lang = code;
  });
  dropText.textContent = t.t('Player.Dev.Drop');
}
