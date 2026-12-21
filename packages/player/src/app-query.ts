import { isLang, type Lang } from './i18n/index.ts';
import type { PackIssue } from './load/pack.ts';
import type { ErrorKind, ReplaySource } from './load/source.ts';

/** What app.html reads from its address (docs/player.md "In the Hearthpulse app"). */
export interface AppQuery {
  source: ReplaySource | null;
  /** The pack's folder, an absolute path of this host ending in a slash. */
  assetsBase: string;
  /** A folder of this host that serves the card pictures, or null for the CDN. */
  cardImageBase: string | null;
  lang: Lang;
  /** `?lang` was given (a page of its own may otherwise take the viewer's choice or the browser's language). */
  langAsked: boolean;
  autoplay: boolean;
  startStep: number;
  /** `?turn=<n>`: open on the first step of that turn (when no `?step` is given); null without one. */
  turn: number | null;
  /** `?share=1` offers the link to the moment, `?share=0` hides it; null: the page decides (`canShare`). */
  share: boolean | null;
  /** `?embed=app`: the player inside the Hearthpulse app's page, its controls in the host's theme. */
  embed: boolean;
  /** `?turnlist=0`: the host shows its own list of turns, so the panel hides its line of the turn and the list. */
  turnList: boolean;
  /** The host's theme from the address (`?bg=…&accent=…`); only the valid tokens. */
  theme: ThemeTokens;
}

/** The host's theme: colours of everything outside the board, and the corner radius in px. */
export interface ThemeTokens {
  bg?: string;
  surface?: string;
  border?: string;
  text?: string;
  muted?: string;
  accent?: string;
  accentText?: string;
  radius?: number;
}

const COLOR_TOKENS = ['bg', 'surface', 'border', 'text', 'muted', 'accent', 'accentText'] as const;

/** `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` of numbers: nothing that could close a CSS value. */
const COLOR = /^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d{1,3}(?:\.\d+)?%?\s*(?:[,\s]\s*\d{1,3}(?:\.\d+)?%?\s*){2}(?:[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%)\s*)?\))$/i;

/** The valid tokens of a theme from the address or a message; the rest are dropped. */
export function themeOf(read: (name: string) => unknown): ThemeTokens {
  const theme: ThemeTokens = {};
  for (const name of COLOR_TOKENS) {
    const value = read(name);
    if (typeof value !== 'string') continue;
    const color = value.trim();
    // `#` in an address is `%23`, already decoded; a bare hex is taken too (`?accent=4c8dff`).
    const full = /^[0-9a-f]{3,8}$/i.test(color) ? `#${color}` : color;
    if (COLOR.test(full)) theme[name] = full;
  }
  const raw = read('radius');
  const radius = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Number(raw) : NaN;
  if (Number.isFinite(radius) && radius >= 0 && radius <= 16) theme.radius = Math.round(radius);
  return theme;
}

/** The CSS variables of a theme (`--hpt-*`), which player.css maps onto the player's own in the embed. */
export function themeVariables(theme: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const name of COLOR_TOKENS) {
    const value = theme[name];
    if (value) vars[`--hpt-${name === 'accentText' ? 'accent-text' : name}`] = value;
  }
  if (theme.radius !== undefined) vars['--hpt-radius'] = `${theme.radius}px`;
  return vars;
}

/** A message from the host: a new theme (the app switched its own) or a step to show. */
export type HostMessage =
  | { type: 'hp-replay-theme'; tokens: ThemeTokens }
  | { type: 'hp-replay-goto'; step: number };

/** Reads a host message: an object or its JSON (WebView2's `PostWebMessageAsString`); anything else is null. */
export function readHostMessage(data: unknown): HostMessage | null {
  let value = data;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || value === null) return null;
  const message = value as { type?: unknown; tokens?: unknown; step?: unknown };
  if (message.type === 'hp-replay-goto') {
    const step = Number(message.step);
    return Number.isInteger(step) && step >= 0 ? { type: 'hp-replay-goto', step } : null;
  }
  if (message.type === 'hp-replay-theme' && typeof message.tokens === 'object' && message.tokens !== null) {
    const tokens = message.tokens as Record<string, unknown>;
    return { type: 'hp-replay-theme', tokens: themeOf(name => tokens[name]) };
  }
  return null;
}

/**
 * Reads the page's address. Every address in it must be of the page's own host: an address of another origin, or a
 * folder with `..`, is ignored, so a link cannot make the page load from elsewhere.
 */
export function readAppQuery(href: string): AppQuery {
  const page = new URL(href);
  const params = page.searchParams;
  const asked = params.get('lang');
  return {
    source: sourceOf(page, params.get('src')) ?? siteOf(params.get('id')),
    assetsBase: folderOf(page, params.get('assets')) ?? new URL('replay-assets/', page).pathname,
    cardImageBase: folderOf(page, params.get('cdn')),
    lang: isLang(asked) ? asked : 'ru',
    langAsked: isLang(asked),
    autoplay: params.get('autoplay') === '1',
    startStep: stepOf(params.get('step')),
    turn: params.has('step') ? null : turnOf(params.get('turn')),
    share: params.get('share') === '1' ? true : params.get('share') === '0' ? false : null,
    embed: params.get('embed') === 'app',
    turnList: params.get('turnlist') !== '0',
    theme: themeOf(name => params.get(name)),
  };
}

function sameOrigin(page: URL, value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value, page);
    return url.origin === page.origin ? url : null;
  } catch {
    return null;
  }
}

function sourceOf(page: URL, value: string | null): ReplaySource | null {
  const url = sameOrigin(page, value);
  return url ? { kind: 'url', url: url.pathname + url.search } : null;
}

function folderOf(page: URL, value: string | null): string | null {
  // `..` is checked on the raw value: URL() resolves it away.
  if (value?.includes('..')) return null;
  const url = sameOrigin(page, value);
  if (!url) return null;
  return url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
}

/** The message app.html posts to the page that frames it on every state change. */
export interface FrameMessage {
  type: 'hearthpulse-replay:state';
  state: string;
  error: string | null;
}

/** The window app.html runs in, as far as telling its frame needs it. */
export interface FramedWindow {
  readonly parent: { postMessage(message: unknown, targetOrigin: string): void } | null;
  readonly location: { readonly origin: string };
}

/**
 * Tells the page that frames app.html (the site's `/replay/<id>`) what the player shows, so it can fall back to its
 * own view on an error card. Only a frame of this page's own origin hears it (`targetOrigin`); a top-level window (the
 * Hearthpulse app's web view, a browser tab) is its own parent and sends nothing.
 */
export function tellFrame(win: FramedWindow, state: string, error?: string): void {
  sendFrame(win, { type: 'hearthpulse-replay:state', state, error: error ?? null });
}

type FrameLayout = { type: 'hearthpulse-replay:layout'; panelHeight: number };

/** Let the site reserve the area below the board, including the Duo strip and the rights notice. */
export function tellFrameLayout(win: FramedWindow, panelHeight: number): void {
  sendFrame(win, { type: 'hearthpulse-replay:layout', panelHeight });
}

function sendFrame(win: FramedWindow, message: FrameMessage | FrameLayout): void {
  const parent = win.parent;
  if (!parent || (parent as unknown) === win) return;
  try {
    parent.postMessage(message, win.location.origin);
  } catch {
    // A detached frame: nobody to tell.
  }
}

/** The message app.html sends its host on every step shown: the step (from 0) and the game's turn (0 before turn 1). */
export interface StepMessage {
  type: 'hp-replay-step';
  step: number;
  turn: number;
}

/** What stopped the player, for the host's own error view (docs/player.md "Embed and the host's theme"). */
export type HostErrorCode = 'pack-missing' | 'pack-broken' | 'pack-version' | 'replay-unsupported' | 'webgl' | 'other';

export interface ErrorMessage {
  type: 'hp-replay-error';
  code: HostErrorCode;
  /** The player's own kind of the stop (`data-error`): `not-found`, `network`, `no-steps`, `webgl-lost`… */
  detail?: string;
}

/** The host's code of a stop: the pack's by its issue (a scene file that fails: broken), the replay's, WebGL's. */
export function hostErrorOf(kind: ErrorKind, pack?: PackIssue): HostErrorCode {
  switch (kind) {
    case 'assets': return pack === 'missing' ? 'pack-missing' : pack === 'version' ? 'pack-version' : 'pack-broken';
    case 'not-replay': case 'unsupported': case 'constructed': case 'no-steps': case 'too-large': case 'no-gzip':
      return 'replay-unsupported';
    case 'webgl': case 'webgl-lost': return 'webgl';
    case 'not-found': case 'network': case 'unknown': return 'other';
  }
}

/** A turn of the replay as the host's own turn scale needs it. */
export interface ReadyTurn {
  turn: number;
  firstStep: number;
  lastStep: number;
  /** `start`: the mulligan or the hero choice; `end`: the game's end. */
  kind: 'start' | 'turn' | 'end';
  /** Constructed: whose turn; Battlegrounds turns are the player's own tavern and combat: null. */
  side: 'friendly' | 'opposing' | null;
  /** First combat step, also for incomplete fights. Absent for turns without a recorded combat. */
  combatStep?: number;
  /** Battlegrounds: the turn's combat result. */
  result?: 'WIN' | 'LOSS' | 'TIE';
}

export interface ReadyMessage {
  type: 'hp-replay-ready';
  mode: 'battlegrounds' | 'constructed';
  steps: number;
  turns: ReadyTurn[];
}

/** The loading: `loaded` of `total` parts (the replay, the pack's manifest, its cards, the cards' text, the table). */
export interface ProgressMessage {
  type: 'hp-replay-progress';
  loaded: number;
  total: number;
}

/** The zone of a card under the pointer. */
export type CardZone = 'hand' | 'play' | 'hero' | 'hero-power' | 'weapon' | 'secret' | 'tavern' | 'choice'
  | 'leaderboard' | 'trinket' | 'other';

/** The side of a card under the pointer: ours, the opponent's, Bob's (the tavern), our Duos partner's. */
export type CardSide = 'friendly' | 'opposing' | 'bob' | 'partner';

export type CardMessage =
  | { type: 'hp-replay-card'; cardId: string; zone: CardZone; side: CardSide | null }
  | { type: 'hp-replay-card'; cardId: null };

/** Everything app.html tells its host. */
export type ToHost = StepMessage | ErrorMessage | ReadyMessage | ProgressMessage | CardMessage;

/** The window app.html runs in, as far as telling the app's web view needs it. */
export interface HostWindow extends FramedWindow {
  /** WebView2 (the WPF app; the Avalonia app on Windows): `CoreWebView2.WebMessageReceived`, the object as JSON. */
  readonly chrome?: { readonly webview?: { postMessage(message: unknown): void } };
  /** Avalonia's `NativeWebView` bridge on every system (WebKit on macOS and Linux): `WebMessageReceived`, a JSON string. */
  readonly external?: { readonly invokeCSharpAction?: (message: string) => void };
}

/**
 * Tells the page's host (docs/player.md "In the Hearthpulse app"): Avalonia's bridge first (it is there only in its web
 * view), then WebView2's, else a frame of this page's own origin. A browser tab has none of them and sends nothing.
 */
export function sendHost(win: HostWindow, message: ToHost): void {
  try {
    const avalonia = win.external?.invokeCSharpAction;
    if (typeof avalonia === 'function') {
      avalonia.call(win.external, JSON.stringify(message));
      return;
    }
    const webview = win.chrome?.webview;
    if (webview && typeof webview.postMessage === 'function') {
      webview.postMessage(message);
      return;
    }
    const parent = win.parent;
    if (parent && (parent as unknown) !== win) parent.postMessage(message, win.location.origin);
  } catch {
    // A host going away: nobody to tell.
  }
}

/** The step on screen, so the app's Replay tab can follow the board. */
export function tellHost(win: HostWindow, step: number, turn: number): void {
  sendHost(win, { type: 'hp-replay-step', step, turn });
}

/** The zone of an object of the scene (`CardSpot.kind`; Bob's offer is the tavern). */
export function zoneOf(kind: string | undefined, side: string | null | undefined): CardZone {
  if (side === 'B') return 'tavern';
  switch (kind) {
    case 'hand': return 'hand';
    case 'minion': case 'location': return 'play';
    case 'hero': case 'bob': return 'hero';
    case 'heroPower': return 'hero-power';
    case 'weapon': return 'weapon';
    case 'secret': return 'secret';
    case 'spell': return 'tavern';
    case 'choice': case 'screen': return 'choice';
    case 'leader': return 'leaderboard';
    case 'trinket': return 'trinket';
    default: return 'other';
  }
}

/** The side of an object of the scene (`L` ours, `O` the opponent's, `B` Bob's, `P` our partner's). */
export function sideOf(side: string | null | undefined): CardSide | null {
  switch (side) {
    case 'L': return 'friendly';
    case 'O': return 'opposing';
    case 'B': return 'bob';
    case 'P': return 'partner';
    default: return null;
  }
}

const SITE_ID = /^[0-9A-Za-z]{10}$/;

/** `?id=`: a replay shared on the site (10 base62 characters), read from `/api/v1/replays/<id>` of this host. */
function siteOf(value: string | null): ReplaySource | null {
  return value && SITE_ID.test(value) ? { kind: 'site', id: value } : null;
}

function stepOf(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function turnOf(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : null;
}

/** The first step of turn `turn` in the turns the player told (`hp-replay-ready`); null for a turn the game lacks. */
export function turnStep(turns: readonly ReadyTurn[], turn: number): number | null {
  const found = turn === 0 ? turns.find(t => t.kind === 'start') : turns.find(t => t.kind === 'turn' && t.turn === turn);
  return found ? found.firstStep : null;
}

/**
 * The page's own address opening this replay at `step` (the link to the moment): the same replay, pack and language;
 * `turn` and `autoplay` go (the step says where), as does the app's `embed`.
 */
export function momentUrl(href: string, step: number): string {
  const url = new URL(href);
  url.hash = '';
  for (const name of ['turn', 'autoplay', 'embed', 'turnlist', 'share']) url.searchParams.delete(name);
  if (step > 0) url.searchParams.set('step', String(Math.floor(step)));
  else url.searchParams.delete('step');
  return url.href;
}

/**
 * app.html in a browser tab of its own: not the app's embed, not a frame of another page (the site), not inside the
 * app's web view (its bridges). Only such a page offers the start screen, files, its language and the address of the
 * step on screen; everywhere else the host keeps all of that.
 */
export function isStandalone(win: HostWindow, embed: boolean): boolean {
  if (embed) return false;
  if (win.parent && (win.parent as unknown) !== win) return false;
  if (typeof win.chrome?.webview?.postMessage === 'function') return false;
  return typeof win.external?.invokeCSharpAction !== 'function';
}

/** A host that only this computer reaches: a link to it is no use to anyone else (the app's own server, a dev page). */
export function isLoopback(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/**
 * The replay a pasted link or code names, for a page of its own: a site code (10 base62 characters), a site page
 * (`…/replay/<code>`) or any address with `?id=<code>` (read from this page's host, as `?id` is), a player's address
 * with `?src=` of this page's own host (a moment's link), or an `.hpr` on this page's own host. Anything else (another
 * host's file, a bare word) is null.
 */
export function linkSource(text: string, page: string): ReplaySource | null {
  const value = text.trim();
  if (SITE_ID.test(value)) return { kind: 'site', id: value };
  let url: URL;
  try {
    url = new URL(value, page);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const id = url.searchParams.get('id') ?? /\/replays?\/([0-9A-Za-z]{10})\/?$/.exec(url.pathname)?.[1] ?? null;
  if (id && SITE_ID.test(id)) return { kind: 'site', id };
  const own = new URL(page);
  if (url.origin !== own.origin) return null;
  const src = url.searchParams.get('src');
  if (src) return sourceOf(url, src);
  return /\.hpr$/i.test(url.pathname) ? { kind: 'url', url: url.pathname + url.search } : null;
}

/** The interface language from the browser's (`navigator.languages`): Russian for ru and its neighbours, else English. */
export function browserLang(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const code = tag.toLowerCase().split(/[-_]/)[0] ?? '';
    if (['ru', 'be', 'uk', 'kk'].includes(code)) return 'ru';
    if (code) return 'en';
  }
  return 'ru';
}
