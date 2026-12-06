// Snapshots of the scene's dev page on the real pack and a frame-time trace of a combat at x4.
// Only through `npm run -w @hearthpulse/scene shots`: run-locked.ps1 takes the shared-PC mutex Hearthpulse.LocalCheck
// and waits while Hearthstone.exe runs. The script checks the game itself too (review M1, m11): every 5 s while it
// runs, and before each page, snapshot and trace; when the game appears it stops, removes the files it wrote and exits
// with 3. It also checks that a createScene rejected after its renderer was made leaves the canvas usable (review M5).
// SHOTS_DIR (default packages/scene/shots/, git-ignored), HP_ASSETS_DIR / HP_SCENE_DIR as for the dev server,
// CHROME (default Playwright's chromium-1255), GL=swiftshader for software rendering.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

/** Hearthstone.exe is running (or the process list cannot be read: then it counts as running). */
function gameRunning(): boolean {
  try {
    if (process.platform === 'win32') {
      return /hearthstone\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' }));
    }
    return /hearthstone/i.test(execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8' }));
  } catch {
    return true;
  }
}

if (process.env.HP_LOCKED !== '1') {
  console.error('shots: run through `npm run -w @hearthpulse/scene shots` (scripts/run-locked.ps1 holds Hearthpulse.LocalCheck)');
  process.exit(2);
}
if (gameRunning()) {
  console.error('shots: Hearthstone.exe is running; nothing was started');
  process.exit(3);
}

let server: ViteDevServer | null = null;
let browser: Browser | null = null;
const written: string[] = [];

let stopping = false;

/** Stops the run when the game has started: browser and server closed, this run's files removed. */
async function guard(where: string): Promise<void> {
  // Once stopping, no checkpoint lets the run go on (no second browser, no PNG after the cleanup; review N13).
  if (stopping) return new Promise<never>(() => undefined);
  if (!gameRunning()) return;
  stopping = true;
  console.error(`shots: Hearthstone.exe started (${where}); stopped, ${written.length} files of this run removed`);
  for (const f of written) rmSync(f, { force: true });
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
  process.exit(3);
}

// Between the checkpoints too: a game started during a long wait (textures, the x4 combat) stops the run within 5 s.
const watch = setInterval(() => { void guard('watch'); }, 5000);

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..');
const out = resolve(process.env.SHOTS_DIR ?? join(root, 'shots'));
mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME
  ?? join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe');
const gl = process.env.GL === 'swiftshader'
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const fixture = process.env.REPLAY ?? '/fixtures/battlegrounds-steps.web.hpr';

interface Tl { duration: number; impact: number | null; kind: string }
interface Shot { name: string; kind: string; nth?: number; at: (tl: Tl) => number; query?: string; src?: string }

// design.md §П1: "mid" shots are fractions of the step so they survive calibration.
const SHOTS: Shot[] = [
  { name: 'tavern', kind: 'TurnStart', nth: 1, at: (tl) => tl.duration },
  { name: 'buy-mid', kind: 'Buy', nth: 2, at: () => 350 * 0.5 },
  { name: 'play-mid', kind: 'Play', nth: 1, at: () => 350 * 0.5 },
  { name: 'combat-start', kind: 'CombatStart', nth: 0, at: (tl) => tl.duration * 0.65 },
  { name: 'attack-mid', kind: 'Attack', nth: 0, at: (tl) => (tl.impact ?? 0) + 50 },
  { name: 'deaths-mid', kind: 'Deaths', nth: 0, at: (tl) => tl.duration * 0.4 },
  { name: 'combat-end', kind: 'CombatEnd', nth: 1, at: (tl) => (tl.impact ?? 0) + 150 },
  { name: 'hero-choice', kind: 'Choice', nth: 0, at: (tl) => tl.duration },
  { name: 'discover', kind: 'Choice', nth: 1, at: (tl) => tl.duration },
  { name: 'marks', kind: 'Attack', nth: 0, at: (tl) => tl.duration, query: '&marks=1' },
  { name: 'duos-partner', kind: 'Attack', nth: 0, at: (tl) => tl.duration, src: '/fixtures/duos-partner.web.hpr' },
];

server = await createServer({ configFile: join(root, 'vite.config.ts'), root, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const address = server.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5174;
const base = `http://localhost:${port}/dev.html`;

await guard('before the browser');
browser = await chromium.launch({ executablePath: chrome, headless: true, args: [...gl, '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const hosts = new Map<string, number>();
const problems: string[] = [];

async function open(query: string, src = fixture): Promise<Page> {
  await guard('before a page');
  const page = await (browser as Browser).newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  page.on('request', (r) => {
    const host = new URL(r.url()).host;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(`${base}?shot=1&src=${encodeURIComponent(src)}${query}`);
  await page.waitForFunction('window.__ready === true || window.__error !== undefined', null, { timeout: 60_000 });
  const err = await page.evaluate('window.__error');
  if (typeof err === 'string') throw new Error(`dev page: ${err}`);
  return page;
}

/** Waits until every texture of the shown step is loaded or failed. */
async function settle(page: Page, step: number): Promise<void> {
  await page.waitForFunction(`(() => { const s = window.__scene; const want = s.debug.textureUrls(${step});
    const have = new Set(s.debug.cachedUrls()); return want.every((u) => have.has(u)); })()`, null, { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}

const first = await open('');
const KINDS = 'Array.from({ length: window.__scene.stepCount }, (_, i) => window.__scene.debug.timeline(i).kind)';
const kinds = await first.evaluate<string[]>(KINDS);
await first.close();

const report: Record<string, unknown> = {};

// Review M5: every table texture answers 404, createScene rejects with PackError; then the same canvas, the same
// page, the textures back: createScene must resolve and draw. The expected errors stay out of `problems`.
async function retryCheck(): Promise<Record<string, unknown>> {
  await guard('before the retry check');
  const page = await (browser as Browser).newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  const tables = /\/tex\/[^/?]+(\?.*)?$/;
  let refused = 0;
  await page.route(tables, (r) => { refused++; void r.fulfill({ status: 404, body: '' }); });
  await page.goto(`${base}?shot=1&src=${encodeURIComponent(fixture)}`);
  await page.waitForFunction('window.__ready === true || window.__error !== undefined', null, { timeout: 60_000 });
  const firstTry = await page.evaluate<string>('window.__ready === true ? "resolved" : `${window.__errorName}: ${window.__error}`');
  await page.unroute(tables);
  await page.evaluate('window.__retry()');
  await page.waitForFunction('window.__ready === true || window.__error !== undefined', null, { timeout: 60_000 });
  const secondTry = await page.evaluate<string>('window.__ready === true ? "resolved" : `${window.__errorName}: ${window.__error}`');
  let drawn = 0;
  if (secondTry === 'resolved') {
    await page.evaluate('window.__scene.debug.draw()');
    drawn = await page.evaluate<number>('window.__scene.debug.programs()');
    await guard('before retry.png');
    written.push(join(out, 'retry.png'));
    await page.locator('#stage').screenshot({ path: join(out, 'retry.png') });
  }
  await page.close();
  if (!firstTry.startsWith('PackError') || secondTry !== 'resolved') problems.push(`retry check: ${firstTry} -> ${secondTry}`);
  return { refusedTableTextures: refused, firstTry, secondTry, programsAfterRetry: drawn };
}
report.retry = await retryCheck();
const positions: Record<string, unknown> = {};
const cardAt: Record<string, unknown> = {};
for (const shot of SHOTS) {
  const page = await open(shot.query ?? '', shot.src);
  const own = shot.src ? await page.evaluate<string[]>(KINDS) : kinds;
  const idx = own.map((k, i) => [k, i] as const).filter(([k]) => k === shot.kind).map(([, i]) => i);
  const step = idx[Math.min(shot.nth ?? 0, idx.length - 1)];
  if (step === undefined) {
    problems.push(`no ${shot.kind} step for ${shot.name}`);
    await page.close();
    continue;
  }
  await page.evaluate(`window.__scene.show(${step}, { animate: false, speed: 1 })`);
  const tl = await page.evaluate<Tl>(`window.__scene.debug.timeline(${step})`);
  await settle(page, step);
  const t = shot.at(tl);
  await page.evaluate(`window.__scene.debug.seek(${step}, ${t}); window.__scene.debug.draw()`);
  await page.waitForTimeout(150);
  await guard(`before ${shot.name}.png`);
  written.push(join(out, `${shot.name}.png`));
  await page.locator('#stage').screenshot({ path: join(out, `${shot.name}.png`) });
  report[shot.name] = { step, kind: shot.kind, t: Math.round(t), duration: tl.duration };
  // Object centers in the 1600x900 frame: the player's side of the AC25 table (game | player).
  // cardAt (contract «Сцена») at each object's center: how many answer their own card.
  cardAt[shot.name] = await page.evaluate(`(() => { const s = window.__scene; const objs = Object.values(s.debug.state().objects).filter((o) => o.kind !== 'button' && o.alpha > 0.5);
    let hit = 0; for (const o of objs) { const [x, y] = s.debug.screenOf(o); const spot = s.cardAt(x, y); if (spot && (spot.cardId === o.cardId || o.golden)) hit++; } return { objects: objs.length, hit }; })()`);
  positions[shot.name] = await page.evaluate(`Object.values(window.__scene.debug.state().objects).map((o) => {
    const [x, y] = window.__scene.debug.screenOf(o); return { key: o.key, kind: o.kind, cardId: o.cardId, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }; })`);
  await page.close();
}

// Frame times of the longest combat played at x4 after its textures loaded (AC14): once with the frame rate
// unlimited (each interval is the frame's own work, with a Chrome trace), once at the display's rate (vsync).
let from = 0;
let to = 0;
kinds.forEach((k, i) => {
  if (k !== 'CombatStart') return;
  const end = kinds.indexOf('CombatEnd', i);
  if (end > i && end - i > to - from) { from = i; to = end; }
});

async function measure(page: Page, trace: string | null): Promise<Record<string, number>> {
  await page.evaluate(`(async () => { const s = window.__scene; await s.show(${from - 1}, { animate: false, speed: 4 });
    for (let i = ${from}; i <= ${to}; i++) await s.debug.load(s.debug.textureUrls(i)); })()`);
  await page.waitForTimeout(500);
  await guard('before the x4 measure');
  const programs = await page.evaluate<number>('window.__scene.debug.programs()');
  if (trace) written.push(trace);
  if (trace) await (browser as Browser).startTracing(page, { path: trace, screenshots: false, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink', 'gpu'] });
  const frames = await page.evaluate<number[]>(`(async () => {
    const s = window.__scene; const times = []; let last = performance.now(); let run = true;
    const tick = (now) => { times.push(now - last); last = now; if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    for (let i = ${from}; i <= ${to}; i++) await s.show(i, { animate: true, speed: 4 });
    run = false; return times.slice(1);
  })()`);
  if (trace) await (browser as Browser).stopTracing();
  await guard('after the x4 measure');
  const sorted = [...frames].sort((a, b) => a - b);
  const p = (q: number): number => +(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0).toFixed(2);
  const linked = (await page.evaluate<number>('window.__scene.debug.programs()')) - programs;
  return { programsLinkedWhilePlaying: linked, frames: frames.length, p50: p(0.5), p95: p(0.95), max: +(sorted.at(-1) ?? 0).toFixed(2), over50: frames.filter((f) => f > 50).length, over16_7: frames.filter((f) => f > 16.7).length };
}

const unlimited = await open('');
const work = await measure(unlimited, join(out, 'trace-x4.json'));
await unlimited.close();
await (browser).close();
// The same combat at the display's frame rate.
await guard('before the second browser');
browser = await chromium.launch({ executablePath: chrome, headless: true, args: gl });
const paced = await open('');
const vsync = await measure(paced, null);
await paced.close();
report.perf = { steps: [from, to], gl: process.env.GL ?? 'd3d11', unlimited: work, vsync };

await guard('before the reports');
writeFileSync(join(out, 'positions.json'), JSON.stringify(positions, null, 1) + '\n');
writeFileSync(join(out, 'network.json'), JSON.stringify(Object.fromEntries(hosts), null, 2) + '\n');
writeFileSync(join(out, 'report.json'), JSON.stringify({ shots: report, cardAt, problems }, null, 2) + '\n');
console.log(JSON.stringify({ out, report, hosts: Object.fromEntries(hosts), problems: problems.slice(0, 20) }, null, 2));
clearInterval(watch);
await browser.close();
await (server).close();
