// Snapshots of the scene's dev page on the real pack and a frame-time trace of a combat at x4.
// Run under the shared-PC mutex and never while Hearthstone.exe runs:
//   powershell -File packages/scene/scripts/run-locked.ps1 node packages/scene/scripts/shots.ts
// SHOTS_DIR (default packages/scene/shots/, git-ignored), HP_ASSETS_DIR / HP_SCENE_DIR as for the dev server,
// CHROME (default Playwright's chromium-1255), GL=swiftshader for software rendering.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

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
interface Shot { name: string; kind: string; nth?: number; at: (tl: Tl) => number; query?: string }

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
];

const server = await createServer({ configFile: join(root, 'vite.config.ts'), root, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const address = server.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5174;
const base = `http://localhost:${port}/dev.html`;

const browser = await chromium.launch({ executablePath: chrome, headless: true, args: [...gl, '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const hosts = new Map<string, number>();
const problems: string[] = [];

async function open(query: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  page.on('request', (r) => {
    const host = new URL(r.url()).host;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(`${base}?shot=1&src=${encodeURIComponent(fixture)}${query}`);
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
const kinds = await first.evaluate<string[]>('Array.from({ length: window.__scene.stepCount }, (_, i) => window.__scene.debug.timeline(i).kind)');
await first.close();

const report: Record<string, unknown> = {};
for (const shot of SHOTS) {
  const idx = kinds.map((k, i) => [k, i] as const).filter(([k]) => k === shot.kind).map(([, i]) => i);
  const step = idx[Math.min(shot.nth ?? 0, idx.length - 1)];
  if (step === undefined) {
    problems.push(`no ${shot.kind} step for ${shot.name}`);
    continue;
  }
  const page = await open(`&step=${step}${shot.query ?? ''}`);
  const tl = await page.evaluate<Tl>(`window.__scene.debug.timeline(${step})`);
  await settle(page, step);
  const t = shot.at(tl);
  await page.evaluate(`window.__scene.debug.seek(${step}, ${t}); window.__scene.debug.draw()`);
  await page.waitForTimeout(150);
  await page.locator('#stage').screenshot({ path: join(out, `${shot.name}.png`) });
  report[shot.name] = { step, kind: shot.kind, t: Math.round(t), duration: tl.duration };
  await page.close();
}

// Frame times of a whole combat played at x4 after its textures loaded (AC14), with a Chrome trace.
const perf = await open('');
// The longest combat of the replay: CombatStart up to its CombatEnd.
let from = 0;
let to = 0;
kinds.forEach((k, i) => {
  if (k !== 'CombatStart') return;
  const end = kinds.indexOf('CombatEnd', i);
  if (end > i && end - i > to - from) { from = i; to = end; }
});
await perf.evaluate(`window.__scene.show(${from - 1}, { animate: false, speed: 4 })`);
for (let i = from; i <= Math.min(to + 3, kinds.length - 1); i++) await settle(perf, i);
await browser.startTracing(perf, { path: join(out, 'trace-x4.json'), screenshots: false, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink', 'gpu'] });
const frames = await perf.evaluate<number[]>(`(async () => {
  const s = window.__scene; const times = []; let last = performance.now(); let run = true;
  const tick = (now) => { times.push(now - last); last = now; if (run) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  for (let i = ${from}; i <= ${to}; i++) await s.show(i, { animate: true, speed: 4 });
  run = false; return times.slice(1);
})()`);
await browser.stopTracing();
await perf.close();
const sorted = [...frames].sort((a, b) => a - b);
const p = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
report.perf = {
  steps: [from, to], frames: frames.length, p50: +p(0.5).toFixed(2), p95: +p(0.95).toFixed(2), max: +(sorted.at(-1) ?? 0).toFixed(2),
  over50: frames.filter((f) => f > 50).length, gl: process.env.GL ?? 'd3d11',
};

writeFileSync(join(out, 'network.json'), JSON.stringify(Object.fromEntries(hosts), null, 2) + '\n');
writeFileSync(join(out, 'report.json'), JSON.stringify({ shots: report, problems }, null, 2) + '\n');
console.log(JSON.stringify({ out, report, hosts: Object.fromEntries(hosts), problems: problems.slice(0, 20) }, null, 2));
await browser.close();
await server.close();
