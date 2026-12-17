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
