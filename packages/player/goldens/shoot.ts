import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { cardStandIn } from './card-stand-in.ts';
import { installGoldenPage, installSteadyDraws } from './page.ts';
import type { GoldenScene, Screen } from './scenes.ts';

export interface Shot {
  png: Buffer;
  /** Why the scene fails whatever its picture: errors of the console, the network, the shaders. */
  problems: string[];
  renderer: string;
}

const phone = { deviceScaleFactor: 3, isMobile: true, hasTouch: true };
export const SCREENS: Record<Screen, BrowserContextOptions> = {
  wide: { viewport: { width: 1600, height: 1000 } },
  laptop: { viewport: { width: 1280, height: 720 } },
  retina: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 },
  upright: { viewport: { width: 393, height: 659 }, ...phone },
  side: { viewport: { width: 734, height: 343 }, ...phone },
};

/** The card CDN is never asked: the scene refuses this 3×3 picture (as in e2e/) and draws from the pack; the card API knows nothing. */
const STAND_IN = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAAFElEQVR4nGOMspH7zwAFTDAGBgcAPbkBuT+5YqgAAAAASUVORK5CYII=', 'base64');
/** The browser's own remarks that are no fault of the page. */
const HARMLESS = /GPU stall due to ReadPixels/;
/** A warning of the browser or of three.js about WebGL is a failure as much as an error is. */
const GL_WARNING = /webgl|shader|glsl|THREE\.|GL_[A-Z]/i;

const LOAD_MS = 30_000;
/** Nothing on the way for this long: the scene has what it asked for. */
const QUIET_MS = 150;

/** One scene in a page of its own, so that no scene's picture depends on another's or on their order. */
export async function shoot(browser: Browser, base: string, scene: GoldenScene, replay: string): Promise<Shot> {
  const context = await browser.newContext({
    ...SCREENS[scene.screen], locale: 'ru-RU', timezoneId: 'UTC', colorScheme: 'dark', serviceWorkers: 'block',
    reducedMotion: scene.reducedMotion ? 'reduce' : 'no-preference',
  });
  try {
    const page = await context.newPage();
    const problems = watch(page, base);
    const network = watchNetwork(page);
    await page.addInitScript(installGoldenPage);
    await page.addInitScript(installSteadyDraws);
    if (scene.quality) await page.addInitScript(q => { localStorage.setItem('hp-replay:quality', q); }, scene.quality);
    await page.route(url => url.origin !== base, route => route.request().url().startsWith('https://api.hs-manacost.ru/')
      ? route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } })
      : route.fulfill({ body: STAND_IN, contentType: 'image/png' }));
    if (scene.cardPictures) {
      await page.route('https://api.hs-manacost.ru/v1/renders/**', route => route.fulfill({
        body: cardStandIn(route.request().url()), contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' },
      }));
    }
    await page.route(`${base}/goldens/replay.hpr`, route => route.fulfill({ body: replay, contentType: 'text/plain; charset=utf-8' }));

    const played = scene.t !== undefined;
    const open = played ? Math.max((scene.from ?? scene.step) - 1, 0) : scene.step;
    await page.goto(`${base}/app.html?src=/goldens/replay.hpr&lang=${scene.lang ?? 'ru'}&step=${open}`);
    const player = page.locator('.hp-player');
    await page.locator('.hp-player:is([data-state="ready"], [data-state="error"])').waitFor({ timeout: LOAD_MS });
    if (await player.getAttribute('data-state') === 'error') {
      problems.push(`плеер показал ошибку «${await player.getAttribute('data-error') ?? ''}»`);
    } else {
      await settle(page, network);
      if (scene.t !== undefined) {
        // The first step only plays as Play starts the game, and a scene that plays on to its step by itself.
        await page.keyboard.press(scene.from === undefined && scene.step > 0 ? 'ArrowRight' : 'Space');
        // The clock stands: however long the step waited for its pictures, it starts at the same moment.
        await settle(page, network);
        // Playing goes on by itself: frame by frame up to the first one of the scene's step.
        for (let left = 3600; left > 0 && Number(await player.getAttribute('data-step')) < scene.step; left--) {
          await page.evaluate(() => window.hpGolden.advance(1000 / 60));
        }
        await settle(page, network);
        await page.evaluate(ms => window.hpGolden.advance(ms), scene.t);
        if (await player.getAttribute('data-animating') !== 'true') problems.push(`шаг ${scene.step} кончился раньше ${scene.t} мс`);
      }
      const step = await player.getAttribute('data-step');
      if (step !== String(scene.step)) problems.push(`на экране шаг ${step ?? '—'}, а не ${scene.step}`);
    }

    const png = await still(page, network, problems);
    problems.push(...await page.evaluate(() => window.hpGolden.glProblems()));
    const renderer = await page.evaluate(() => window.hpGolden.renderer());
    return { png, problems: [...new Set(problems)], renderer };
  } finally {
    await context.close();
  }
}

function watch(page: Page, base: string): string[] {
  const problems: string[] = [];
  page.on('console', message => {
    const text = message.text();
    if (HARMLESS.test(text)) return;
    if (message.type() === 'error' || (message.type() === 'warning' && GL_WARNING.test(text))) problems.push(`консоль: ${text}`);
  });
  page.on('pageerror', error => { problems.push(`исключение: ${error.message}`); });
  page.on('response', response => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url().replace(base, '')}`);
  });
  return problems;
}

/** When the network last had anything on the way. */
function watchNetwork(page: Page): { quietFor(): number } {
  let open = 0;
  let since = Date.now();
  page.on('request', () => { open++; });
  const done = (): void => { open--; since = Date.now(); };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return { quietFor: () => (open > 0 ? 0 : Date.now() - since) };
}

async function settle(page: Page, network: { quietFor(): number }): Promise<void> {
  const until = Date.now() + LOAD_MS;
  for (let calm = 0; calm < 2;) {
    if (Date.now() > until) throw new Error('страница не успокоилась за 30 с');
    await page.waitForTimeout(50);
    calm = network.quietFor() >= QUIET_MS && await page.evaluate(() => window.hpGolden.busy()) === 0 ? calm + 1 : 0;
  }
}

/** The picture once two in a row are the same: everything that was to be drawn at this moment is. */
async function still(page: Page, network: { quietFor(): number }, problems: string[]): Promise<Buffer> {
  await settle(page, network);
  let last = await page.screenshot({ animations: 'disabled' });
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(50);
    const next = await page.screenshot({ animations: 'disabled' });
    if (next.equals(last)) return next;
    last = next;
  }
  problems.push('картинка не остановилась при стоящих часах');
  return last;
}
