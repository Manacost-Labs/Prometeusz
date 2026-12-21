import './player.css';
import './ui/mobile.css';
import './shell/shell.css';
import {
  browserLang, hostErrorOf, isLoopback, isStandalone, linkSource, momentUrl, readAppQuery, readHostMessage, sendHost, tellFrame,
  tellFrameLayout, tellHost, themeVariables, turnStep, type CardSide, type CardZone, type HostWindow, type ThemeTokens,
} from './app-query.ts';
import { texts, type Lang } from './i18n/index.ts';
import type { ReplaySource } from './load/source.ts';
import { DEFAULT_CARD_IMAGE_BASE } from './mount.ts';
import { createPlayer, type PlayerHandle } from './player/player.ts';
import { createScene } from './scene/index.ts';
import { CardTables } from './load/pack.ts';
import { meter, takeInitialLoads } from './load/boot.ts';
import { filePicker, watchFileDrops } from './shell/files.ts';
import { ViewerSettings, type PanelSettings } from './shell/settings.ts';
import { StartScreen } from './shell/start.ts';
import { readLang, writeLang } from './storage.ts';
import { icon, mdiFileDownloadOutline } from './ui/icons.ts';

// The page the Hearthpulse app opens (its own window with a web view, or the system browser), served by the app's
// local server next to the pack and the replay (docs/player.md "In the Hearthpulse app"). The whole window is the
// player. Every address is of this host and relative to the page, so the same build works under any path prefix:
//   ?src=<path>      the replay (.hpr, text or gzip)
//   ?id=<10 base62>  or a replay shared on the site (/api/v1/replays/<id> of this host); src wins
//   ?assets=<path/>  the pack's folder (current.json), default `replay-assets/` beside the page
//   ?lang=ru|en      default ru (a tab of its own: the viewer's last choice, else the browser's language)
//   ?step=<n>        the step to open on, from 0
//   ?turn=<n>        or the first step of turn n (0: the start), when no ?step is given
//   ?autoplay=1      play at once
//   ?cdn=<path/>     a host path that serves the card pictures itself (else the CDN)
//   ?share=1|0       offer the link to the moment on screen, or not; default: only in a tab of its own, not on a
//                    loopback host

//   ?embed=app       inside the app's page: compact controls in the host's theme (Graphite by default)
//   ?turnlist=0      the host lists the turns itself: no line of the turn and no list of turns in the panel
//                    (the turn's arrows and keys stay); default 1
//   ?bg= &surface= &border= &text= &muted= &accent= &accentText= &radius=
//                    the host's theme: colours (#hex or rgb()), radius in px 0..16; everything but the board
// The host may send (WebView2 `PostWebMessageAsJson`/`AsString`, a same-origin parent's postMessage, or
// `window.hpReplay.message(...)` from a script):
//   {type:'hp-replay-theme', tokens:{bg, surface, border, text, muted, accent, accentText, radius}}
//   {type:'hp-replay-goto', step}
// and hears (docs/player.md "Embed and the host's theme"):
//   {type:'hp-replay-progress', loaded, total}       while loading, parts done of `total`
//   {type:'hp-replay-ready', mode, steps, turns:[{turn, firstStep, lastStep, kind, side, result?}]}
//   {type:'hp-replay-step', step, turn}               every step shown
//   {type:'hp-replay-card', cardId, zone, side}       the card under the pointer or tapped; {cardId:null} as it leaves
//   {type:'hp-replay-error', code, detail}            code: pack-missing|pack-broken|pack-version|replay-unsupported|webgl|other
// Opened on its own in a browser tab (no app, no frame around it), the page is a player of its own: a start screen
// without a replay, files dropped on the window or picked, a link of the site, the language in the gear, the step on
// screen kept in the address (docs/player.md "A page of its own").

const query = readAppQuery(location.href);
const html = document.documentElement;
const hostWindow = window as unknown as HostWindow;
const standalone = isStandalone(hostWindow, query.embed);
let lang: Lang = query.langAsked || !standalone ? query.lang : (readLang() ?? browserLang(navigator.languages));
if (query.embed) html.dataset['hpEmbed'] = 'app';
if (!query.turnList) html.dataset['hpTurnlist'] = 'off';
const applied = new Set<string>();
const applyTheme = (theme: ThemeTokens): void => {
  const vars = themeVariables(theme);
  // A new theme replaces the old one whole: a token it leaves out goes back to the default.
  for (const name of applied) if (!(name in vars)) html.style.removeProperty(name);
  applied.clear();
  for (const [name, value] of Object.entries(vars)) {
    html.style.setProperty(name, value);
    applied.add(name);
  }
  if (query.embed || applied.size > 0) html.dataset['hpThemed'] = 'true';
};
applyTheme(query.theme);

const app = document.getElementById('app');
if (!app) throw new Error('#app is missing');
const host: HTMLElement = app;

const tables = new CardTables();
const viewer = new ViewerSettings(window);
viewer.mark(html);
let source: ReplaySource | null = query.source;
/** The replay is the address's own (`?src`, `?id`): the address keeps it as it was written. */
let sourceFromAddress = true;
let handle: PlayerHandle | undefined;
/** The step on screen: a language switch opens the replay there again, the address and the link say it. */
let shown = query.startStep;
let wantTurn = query.turn;
let autoplay = query.autoplay;
let langInAddress = query.langAsked;
let addressTimer: ReturnType<typeof setTimeout> | undefined;
const shareAllowed = query.share ?? (standalone && !isLoopback(location.hostname));

// A tab of its own: the start screen, files from the computer, the way back from the start screen to the replay.
const picker = standalone ? filePicker(document, openFile) : undefined;
const start = standalone ? new StartScreen(document, {
  pick: () => { picker?.click(); },
  link: openLink,
  lang: switchLang,
  back: closeStart,
}) : undefined;
const dropOverlay = document.createElement('div');
const dropText = document.createElement('p');
if (start && picker) {
  dropOverlay.className = 'hp-shell hp-drop';
  dropOverlay.hidden = true;
  dropOverlay.append(icon(document, mdiFileDownloadOutline, 48), dropText);
  document.body.append(start.element, dropOverlay, picker);
  watchFileDrops(window, dropOverlay, openFile);
  // Over a replay the start screen has the keys: the player under it hears none.
  window.addEventListener('keydown', e => {
    if (!start.open || !handle) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeStart();
    }
  }, true);
}

renderPage();
mount(query.startStep);

function renderPage(): void {
  html.lang = lang;
  document.title = lang === 'en' ? 'Hearthpulse — replay' : 'Hearthpulse — повтор';
  const t = texts(lang);
  dropText.textContent = t.t('Player.Dev.Drop');
  start?.render(t);
}

/** The player for `source` from `startStep`, paused unless the address asked to play; none: the start screen. */
function mount(startStep: number): void {
  handle?.destroy();
  handle = undefined;
  shown = startStep;
  if (start && !source) {
    showStart(false);
    return;
  }

  const panel: Omit<PanelSettings, 'viewer'> = {
    ...(standalone && { lang: { value: lang, set: switchLang } }),
    ...(shareAllowed && source?.kind !== 'file' && { share: (step: number) => momentUrl(address(step), step) }),
    ...(standalone && { open: () => { showStart(true); } }),
  };
  const t = texts(lang);
  const initialLoads = takeInitialLoads();
  let started = !!initialLoads;
  handle = createPlayer(host, {
    source,
    assetsBase: query.assetsBase,
    cardImageBase: query.cardImageBase ?? DEFAULT_CARD_IMAGE_BASE,
    lang,
    autoplay,
    startStep,
    embed: query.embed,
    ...(picker && { pickFile: () => { picker.click(); } }),
    createScene,
    initialLoads,
    tables,
    fetch: meter.wrap((url, init) => fetch(url, init)),
    onState: (state, error) => {
      if (state === 'loading') {
        if (!started) meter.reset();
        started = false;
      }
      tellFrame(window, state, error);
    },
    onPanelHeight: height => { if (!query.embed) tellFrameLayout(window, height); },
    onStep: (step, turn) => {
      tellHost(hostWindow, step, turn);
      shown = step;
      if (standalone) scheduleAddress();
    },
    onProgress: (loaded, total) => { sendHost(hostWindow, { type: 'hp-replay-progress', loaded, total }); },
    onReady: ({ mode, steps, turns }) => {
      sendHost(hostWindow, { type: 'hp-replay-ready', mode, steps, turns });
      // `?turn`: before the first step is shown, so the replay opens there.
      const turn = wantTurn;
      wantTurn = null;
      const step = turn === null ? null : turnStep(turns, turn);
      if (step !== null) handle?.seek(step);
    },
    onError: (kind, pack) => {
      const detail = pack ? `${kind}:${pack.detail}` : kind;
      sendHost(hostWindow, { type: 'hp-replay-error', code: hostErrorOf(kind, pack?.issue), detail });
    },
    onCard: card => {
      sendHost(hostWindow, card ? { type: 'hp-replay-card', cardId: card.cardId, zone: card.zone as CardZone, side: card.side as CardSide | null }
        : { type: 'hp-replay-card', cardId: null });
    },
    shell: { ...viewer.shell(panel), loading: card => { meter.show(card, t); } },
  });
  // Only the replay of the address plays at once.
  autoplay = false;
  host.focus();
}

function showStart(over: boolean): void {
  if (!start) return;
  start.render(texts(lang));
  start.show(true, over && handle !== undefined);
  if (handle) {
    handle.pause();
    // The replay under the screen takes no focus and no pointer until the way back.
    host.inert = true;
    // Opened from the gear: the focus moves into the screen (on its own the page starts unfocused, as any page).
    start.focus();
  }
}

function closeStart(): void {
  if (!start?.open || !handle) return;
  start.show(false);
  host.inert = false;
  host.querySelector<HTMLElement>('.hp-player')?.focus({ preventScroll: true });
}

function leaveStart(): void {
  start?.show(false);
  host.inert = false;
}

function openFile(file: File): void {
  source = { kind: 'file', file };
  sourceFromAddress = false;
  wantTurn = null;
  leaveStart();
  mount(0);
  writeAddress();
}

/** A pasted link or code of a replay; a moment's link opens on its step or turn. False: no replay in it. */
function openLink(text: string): boolean {
  const found = linkSource(text, location.href);
  if (!found) return false;
  let asked: { step: number; turn: number | null } = { step: 0, turn: null };
  try {
    const link = readAppQuery(new URL(text.trim(), location.href).href);
    asked = { step: link.startStep, turn: link.turn };
  } catch {
    // A bare code: from the start.
  }
  source = found;
  sourceFromAddress = false;
  wantTurn = asked.turn;
  leaveStart();
  mount(asked.step);
  writeAddress();
  return true;
}

function switchLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  writeLang(lang);
  langInAddress = true;
  renderPage();
  writeAddress();
  if (handle) mount(shown);
}

/** This page's address for the replay open at `step` (a file: none to keep, the address forgets the last one). */
function address(step: number): string {
  const url = new URL(location.href);
  const params = url.searchParams;
  if (!source || source.kind === 'file') {
    params.delete('src');
    params.delete('id');
  } else if (!sourceFromAddress) {
    if (source.kind === 'site') {
      params.set('id', source.id);
      params.delete('src');
    } else if (source.kind === 'url') {
      params.set('src', source.url);
      params.delete('id');
    }
  }
  if (source && source.kind !== 'file' && step > 0) params.set('step', String(step));
  else params.delete('step');
  params.delete('turn');
  if (langInAddress) params.set('lang', lang);
  return url.href;
}

/** The address follows the step on screen a moment after it settles (a reload opens there; no history entries). */
function scheduleAddress(): void {
  clearTimeout(addressTimer);
  addressTimer = setTimeout(writeAddress, 600);
}

function writeAddress(): void {
  if (!standalone) return;
  clearTimeout(addressTimer);
  const next = address(shown);
  if (next === location.href) return;
  try {
    history.replaceState(history.state, '', next);
  } catch {
    // A browser that limits address changes: the address stays as it was.
  }
}

const onHost = (data: unknown): void => {
  const message = readHostMessage(data);
  if (message?.type === 'hp-replay-theme') applyTheme(message.tokens);
  else if (message?.type === 'hp-replay-goto') handle?.seek(message.step);
};
// A frame's parent of this page's own origin (the site); another origin is not heard.
window.addEventListener('message', e => {
  if (e.source === window.parent && e.source !== window && e.origin === location.origin) onHost(e.data);
});
// The app's web view: WebView2 (WPF; Avalonia on Windows) and, for any host that runs a script, a global.
const webview = (window as unknown as { chrome?: { webview?: Partial<EventTarget> } }).chrome?.webview;
if (typeof webview?.addEventListener === 'function') {
  webview.addEventListener('message', e => { onHost((e as MessageEvent).data); });
}
(window as unknown as { hpReplay: { message(data: unknown): void } }).hpReplay = { message: onHost };
