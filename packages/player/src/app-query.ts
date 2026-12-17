import { isLang, type Lang } from './i18n/index.ts';
import type { ReplaySource } from './load/source.ts';

/** What app.html reads from its address (docs/player.md "In the Hearthpulse app"). */
export interface AppQuery {
  source: ReplaySource | null;
  /** The pack's folder, an absolute path of this host ending in a slash. */
  assetsBase: string;
  /** A folder of this host that serves the card pictures, or null for the CDN. */
  cardImageBase: string | null;
  lang: Lang;
  autoplay: boolean;
  startStep: number;
  /** `?embed=app`: the player inside the Hearthpulse app's page, its controls in the host's theme. */
  embed: boolean;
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
    autoplay: params.get('autoplay') === '1',
    startStep: stepOf(params.get('step')),
    embed: params.get('embed') === 'app',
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
  const parent = win.parent;
  if (!parent || (parent as unknown) === win) return;
  const message: FrameMessage = { type: 'hearthpulse-replay:state', state, error: error ?? null };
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

/** The window app.html runs in, as far as telling the app's web view needs it. */
export interface HostWindow extends FramedWindow {
  /** WebView2 (the WPF app; the Avalonia app on Windows): `CoreWebView2.WebMessageReceived`, the object as JSON. */
  readonly chrome?: { readonly webview?: { postMessage(message: unknown): void } };
  /** Avalonia's `NativeWebView` bridge on every system (WebKit on macOS and Linux): `WebMessageReceived`, a JSON string. */
  readonly external?: { readonly invokeCSharpAction?: (message: string) => void };
}

/**
 * Tells the page's host the step on screen (docs/player.md "In the Hearthpulse app"), so the app's Replay tab can follow
 * the board. Avalonia's bridge first (it is there only in its web view), then WebView2's, else a frame of this page's own
 * origin. A browser tab has none of them and sends nothing.
 */
export function tellHost(win: HostWindow, step: number, turn: number): void {
  const message: StepMessage = { type: 'hp-replay-step', step, turn };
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

/** `?id=`: a replay shared on the site (10 base62 characters), read from `/api/v1/replays/<id>` of this host. */
function siteOf(value: string | null): ReplaySource | null {
  return value && /^[0-9A-Za-z]{10}$/.test(value) ? { kind: 'site', id: value } : null;
}

function stepOf(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}
