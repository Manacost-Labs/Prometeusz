import './player.css';
import {
  hostErrorOf, readAppQuery, readHostMessage, sendHost, tellFrame, tellFrameLayout, tellHost, themeVariables, type CardSide, type CardZone, type HostWindow, type ThemeTokens,
} from './app-query.ts';
import { DEFAULT_CARD_IMAGE_BASE } from './mount.ts';
import { createPlayer } from './player/player.ts';
import { createScene } from './scene/index.ts';

// The page the Hearthpulse app opens (its own window with a web view, or the system browser), served by the app's
// local server next to the pack and the replay (docs/player.md "In the Hearthpulse app"). The whole window is the
// player. Every address is of this host and relative to the page, so the same build works under any path prefix:
//   ?src=<path>      the replay (.hpr, text or gzip)
//   ?id=<10 base62>  or a replay shared on the site (/api/v1/replays/<id> of this host); src wins
//   ?assets=<path/>  the pack's folder (current.json), default `replay-assets/` beside the page
//   ?lang=ru|en      default ru
//   ?step=<n>        the step to open on, from 0
//   ?autoplay=1      play at once
//   ?cdn=<path/>     a host path that serves the card pictures itself (else the CDN)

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

const query = readAppQuery(location.href);
const html = document.documentElement;
html.lang = query.lang;
document.title = query.lang === 'en' ? 'Hearthpulse — replay' : 'Hearthpulse — повтор';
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

const hostWindow = window as unknown as HostWindow;
const host = document.getElementById('app');
if (!host) throw new Error('#app is missing');

const player = createPlayer(host, {
  source: query.source,
  assetsBase: query.assetsBase,
  cardImageBase: query.cardImageBase ?? DEFAULT_CARD_IMAGE_BASE,
  lang: query.lang,
  autoplay: query.autoplay,
  startStep: query.startStep,
  embed: query.embed,
  createScene,
  fetch: (url, init) => fetch(url, init),
  onState: (state, error) => { tellFrame(window, state, error); },
  onPanelHeight: height => { if (!query.embed) tellFrameLayout(window, height); },
  onStep: (step, turn) => { tellHost(hostWindow, step, turn); },
  onProgress: (loaded, total) => { sendHost(hostWindow, { type: 'hp-replay-progress', loaded, total }); },
  onReady: ({ mode, steps, turns }) => { sendHost(hostWindow, { type: 'hp-replay-ready', mode, steps, turns }); },
  onError: (kind, pack) => {
    const detail = pack ? `${kind}:${pack.detail}` : kind;
    sendHost(hostWindow, { type: 'hp-replay-error', code: hostErrorOf(kind, pack?.issue), detail });
  },
  onCard: card => {
    sendHost(hostWindow, card ? { type: 'hp-replay-card', cardId: card.cardId, zone: card.zone as CardZone, side: card.side as CardSide | null }
      : { type: 'hp-replay-card', cardId: null });
  },
});
host.focus();

const onHost = (data: unknown): void => {
  const message = readHostMessage(data);
  if (message?.type === 'hp-replay-theme') applyTheme(message.tokens);
  else if (message?.type === 'hp-replay-goto') player.seek(message.step);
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
