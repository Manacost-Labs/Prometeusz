import type { Page } from '@playwright/test';

/**
 * WebKit reports every `fetch` its page still waits for when the page is left as a page error of access control, a
 * caught one too, whatever the address and its headers.
 */
const ABORTED = /Fetch API cannot load https?: ?\/{1,2}\S+ due to access control checks\.$/;
/** Such an error may come this much before the request of the page that takes over (ms). */
const BEFORE_MS = 200;

/**
 * Takes those errors out of a test's list, only while its page is left for another: from the request of the new
 * document to its `DOMContentLoaded`. The same words at any other time stay, a true refusal. Call it after the test's
 * own listeners.
 */
export function forgetLeaving(page: Page, errors: () => string[]): void {
  let leaving = false;
  let recent: { text: string; at: number }[] = [];
  const drop = (text: string): void => {
    const list = errors();
    // A list of messages alone lacks the start: Playwright takes the words before the first `: ` for the error's name.
    const at = list.findLastIndex(one => one.endsWith(text) || text.endsWith(one));
    if (at >= 0) list.splice(at, 1);
  };
  const seen = (text: string): void => {
    if (!ABORTED.test(text)) return;
    if (leaving) drop(text);
    else recent.push({ text, at: Date.now() });
  };
  page.on('pageerror', error => { seen(String(error)); });
  page.on('console', message => { if (message.type() === 'error') seen(message.text()); });
  page.on('request', request => {
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
    leaving = true;
    for (const { text, at } of recent) if (Date.now() - at <= BEFORE_MS) drop(text);
    recent = [];
  });
  page.on('domcontentloaded', () => { leaving = false; });
}
