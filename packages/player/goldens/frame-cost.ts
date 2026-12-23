// `npm run -w @hearthpulse/player frame-cost -- <label>=<checkout>[@<pack>] ...` (docs/frame-cost.md): what a frame costs in
// each of the builds. All are open in one browser and draw in turn, a few frames each, so whatever else the machine does
// falls on all of them alike; every timed frame is a drawn one. The first build is there twice: how far it is from itself is
// the noise.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import noGame from '../e2e/no-game.ts';
import { against, alwaysDrawing, isClear, median, readBuild, type Build, type Difference } from './frame-stats.ts';
import { installGoldenPage } from './page.ts';
import { replayText, type ReplayName } from './replays.ts';
import { SCREENS } from './shoot.ts';

const MOMENTS: readonly { mode: string; replay: ReplayName; step: number }[] = [
  { mode: 'Стандарт', replay: 'standard-hand', step: 1 },
  { mode: 'Стандарт', replay: 'standard-events', step: 12 },
  { mode: 'Стандарт', replay: 'standard', step: 11 },
  // The column of played cards, full.
  { mode: 'Стандарт', replay: 'standard-history', step: 14 },
  { mode: 'Поля', replay: 'battlegrounds-late', step: 1 },
  { mode: 'Поля', replay: 'battlegrounds', step: 5 },
  { mode: 'Поля', replay: 'battlegrounds', step: 8 },
  // The tavern with the partner at its portal; the partner's combat.
  { mode: 'Дуо', replay: 'duos', step: 1 },
  { mode: 'Дуо', replay: 'duos', step: 5 },
];
const REPEATS = 6;
/** Turns of each build in a repeat, and the frames of a turn: the first ones, after another build's, are not counted. */
const TURNS = 8;
const FRAMES = 24;
const SKIPPED = 4;
/** A new page draws the looks its steps will need ahead, a few a frame (docs/scene.md "First draws"): it is let finish (ms). */
const AHEAD_MS = 5000;

/** Runs in the checkout, so each build is served by its own vite and its own config; ends with this process. */
const SERVE = `
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null, forwardConsole: false } });
  await server.listen();
  console.log('PORT ' + server.httpServer.address().port);
  process.stdin.on('end', () => process.exit(0)).resume();`;

interface FrameTimer {
  /** Draws `n` frames, one after another: the time of each in ms and its draw calls. */
  run(n: number): { ms: number[]; calls: number[] };
}
declare global {
  interface Window { hpFrames: FrameTimer }
}

/** Self-contained: Playwright sends its source to the page. After `installGoldenPage`, whose clock it takes over. */
function installFrameTimer(): void {
  let now = 1000;
  let nextId = 1;
  let frames = new Map<number, FrameRequestCallback>();
  performance.now = () => now;
  window.requestAnimationFrame = callback => {
    frames.set(nextId, callback);
    return nextId++;
  };
  window.cancelAnimationFrame = id => { frames.delete(id); };
  const runFrame = (): void => {
    const due = frames;
    frames = new Map();
    for (const callback of due.values()) callback(now);
  };
  // Until the first timed frame the clock stands, and what the scene loads is drawn as it comes.
  const idle = setInterval(runFrame, 30);

  /** The contexts the frame drew with, and how many times. */
  const drew = new Set<WebGL2RenderingContext>();
  let count = 0;
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (this: WebGL2RenderingContext, ...args: unknown[]) => void>;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const own = proto[name];
    if (!own) continue;
    proto[name] = function (...args) {
      drew.add(this);
      count++;
      own.apply(this, args);
    };
  }
  // The page's clock is ours, the time of an event is still the browser's.
  const real = (): number => new Event('time').timeStamp;
  const pixel = new Uint8Array(4);
  window.hpFrames = {
    run(n) {
      clearInterval(idle);
      const ms: number[] = [];
      const calls: number[] = [];
      for (let i = 0; i < n; i++) {
        drew.clear();
        count = 0;
        const from = real();
        now += 1000 / 60;
        runFrame();
        // Waits for the GPU: without it only the calls would be timed.
        for (const gl of drew) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        ms.push(real() - from);
        calls.push(count);
      }
      return { ms, calls };
    },
  };
}

function serve({ root, pack }: Build): Promise<{ base: string; server: ChildProcess }> {
  const server = spawn(process.execPath, ['--input-type=module', '-e', SERVE], {
    cwd: join(root, 'packages', 'player'), env: { ...process.env, ...(pack && { HP_ASSETS_DIR: pack }) }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  return new Promise((done, failed) => {
    server.stdout.on('data', (data: Buffer) => {
      const port = /PORT (\d+)/.exec(String(data))?.[1];
      if (port) done({ base: `http://127.0.0.1:${port}`, server });
    });
    server.on('exit', code => { failed(new Error(`Сервер сборки ${root} не запустился (код ${code ?? '—'})`)); });
  });
}

async function open(browser: Browser, base: string, replay: ReplayName, step: number): Promise<Page> {
  const context = await browser.newContext({ ...SCREENS.wide, locale: 'ru-RU', serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.addInitScript(installGoldenPage);
  await page.addInitScript(installFrameTimer);
  await page.route(url => url.origin !== base, route => route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route(`${base}/goldens/replay.hpr`, route => route.fulfill({ body: replayText({ replay }), contentType: 'text/plain; charset=utf-8' }));
  const pacer = { changed: false };
  await page.route(/\/scene\/src\/pacer\.ts/, async route => {
    const response = await route.fetch();
    const body = alwaysDrawing(await response.text());
    pacer.changed = body !== null;
    await route.fulfill(body === null ? { response } : { response, body });
  });
  await page.goto(`${base}/app.html?src=/goldens/replay.hpr&lang=ru&step=${step}`);
  await page.locator('.hp-player[data-state="ready"]').waitFor({ timeout: 60_000 });
  if (!pacer.changed) throw new Error('В packages/scene/src/pacer.ts нет CALM_MS или STILL_FPS: поправьте alwaysDrawing в goldens/frame-stats.ts.');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  return page;
}

async function time(page: Page, frames: number): Promise<{ ms: number[]; calls: number[] }> {
  const { ms, calls } = await page.evaluate(n => window.hpFrames.run(n), frames);
  if (calls.includes(0)) throw new Error('Сцена пропустила кадр: замеру нельзя верить.');
  return { ms: ms.slice(SKIPPED), calls: calls.slice(SKIPPED) };
}

const say = (ms: number): string => ms.toFixed(2);
const signed = (ms: number): string => (ms > 0 ? '+' : '') + say(ms);

async function run(): Promise<void> {
  const given = process.argv.slice(2).map(text => readBuild(text, process.env['HP_ASSETS_DIR']));
  const named = given.filter(b => b !== null);
  const [first] = named;
  if (!first || named.length < given.length) throw new Error('Команда: frame-cost -- <имя>=<папка сборки>[@<пакет>] ... (первая — та, с которой сравнивают)');
  const builds: Build[] = [first, { ...first, label: `${first.label} ещё раз` }, ...named.slice(1)];
  for (const { root, pack } of builds) {
    if (!existsSync(join(root, 'packages', 'player', 'vite.config.ts'))) throw new Error(`${root}: это не корень репозитория`);
    if (!pack || !existsSync(join(pack, 'current.json'))) throw new Error(`Нет пакета графики: ${pack ?? 'задайте HP_ASSETS_DIR'}`);
  }
  noGame();

  const servers: { base: string; server: ChildProcess }[] = [];
  let browser: Browser | undefined;
  try {
    for (const build of builds) servers.push(await serve(build));
    browser = await chromium.launch({
      args: ['--mute-audio', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
    });
    /** mode → build → repeat → frames. */
    const all = new Map<string, number[][][]>();
    for (const { mode, replay, step } of MOMENTS) {
      const times = all.get(mode) ?? builds.map(() => Array.from({ length: REPEATS }, () => []));
      all.set(mode, times);
      const here: number[][] = builds.map(() => []);
      const drawn: number[][] = builds.map(() => []);
      for (let repeat = 0; repeat < REPEATS; repeat++) {
        // New pages for each repeat: a page keeps its own small bias as long as it is open.
        const pages: Page[] = [];
        for (let k = 0; k < builds.length; k++) {
          const i = (k + repeat) % builds.length;
          pages[i] = await open(browser, (servers[i] as { base: string }).base, replay, step);
        }
        await new Promise(done => setTimeout(done, AHEAD_MS));
        for (const page of pages) await time(page, 60);
        for (let turn = 0; turn < TURNS; turn++) {
          for (let k = 0; k < builds.length; k++) {
            // Another build starts each turn: none is always the one after the pause.
            const i = (k + turn) % builds.length;
            const { ms, calls } = await time(pages[i] as Page, FRAMES);
            times[i]?.[repeat]?.push(...ms);
            here[i]?.push(...ms);
            drawn[i]?.push(...calls);
          }
        }
        for (const page of pages) await page.context().close();
      }
      console.log(`${replay}, шаг ${step}: ${builds.map(({ label }, i) => `${label} ${say(median(here[i] ?? []))} мс, вызовов ${String(median(drawn[i] ?? []))}`).join('; ')}`);
    }
    for (const [mode, times] of all) {
      console.log(`\n${mode}, мс на кадр (медиана ${REPEATS} повторов)`);
      const repeats = times.map(t => t.map(median));
      const differences = repeats.map(r => against(repeats[0] ?? [], r));
      const control = differences[1] as Difference;
      builds.forEach(({ label }, i) => {
        const { by, from, to } = differences[i] as Difference;
        const verdict = i < 2 ? '' : isClear({ by, from, to }, control) ? ', разница есть' : ', в пределах шума';
        console.log(`  ${label}: ${say(median(repeats[i] ?? []))}${i === 0 ? '' : `  ${signed(by)} (от ${signed(from)} до ${signed(to)})${verdict}`}`);
      });
    }
  } finally {
    await browser?.close();
    for (const { server } of servers) server.kill();
  }
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
