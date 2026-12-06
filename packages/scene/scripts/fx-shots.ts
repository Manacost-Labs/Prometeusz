// The particle effects of the scene (K3b) on the dev page: frames of chosen steps at chosen moments for the pairs
// "game | player", and the frame times of a combat at x4 with the particles' own numbers (live particles, CPU of the
// particle frame, programs linked while it plays), optionally with the CPU slowed down (DevTools throttling).
// Only through `scripts/run-locked.ps1` (the shared-PC mutex Hearthpulse.LocalCheck, Hearthstone.exe closed): the
// script checks the game itself too and stops, removing what it wrote, when the game starts.
//   node scripts/fx-shots.ts <jobs.json>
// jobs.json: { "out": dir, "replay": "/local-replays/x.hpr" | "/fixtures/...", "shots": [{ "name", "step" | "find":
//   { "effect", "nth" }, "t" (ms into the step, or "start+<ms>" from the effect's start), "played": bool, "hover": [x, y] }],
//   "list": bool (write every step's effects), "trace": { "throttle": [1, 4], "runs": 1 } }
// HP_ASSETS_DIR / HP_REPLAY_DIR as for the dev server, CHROME as for shots.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

function gameRunning(): boolean {
  try {
    return /hearthstone\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' }));
  } catch {
    return true;
  }
}

if (process.env.HP_LOCKED !== '1') {
  console.error('fx-shots: run through scripts/run-locked.ps1 (it holds Hearthpulse.LocalCheck)');
  process.exit(2);
}
if (gameRunning()) {
  console.error('fx-shots: Hearthstone.exe is running; nothing was started');
  process.exit(3);
}

interface Shot {
  name: string; step?: number; find?: { effect: string; nth?: number }; t: number | string; played?: boolean;
  /** More moments: ms after `t`, one picture each (`<name>_<ms>.png`). */
  series?: number[];
  /** Only this part of the 1920x1080 frame: x, y, w, h. */
  clip?: [number, number, number, number];
  /** The moment falls in the next step: shot there, as played right on (a shield breaking after its attack). */
  carry?: boolean;
  /** The cursor over this point of the 1920x1080 frame: the hero card the scene pops out there (P4f). */
  hover?: [number, number];
}
interface Jobs {
  out: string; replay: string; shots?: Shot[]; list?: boolean;
  /** Device pixels per CSS pixel of the shots (2: close-ups at twice the frame's resolution); 1 by default. */
  dpr?: number;
  /** `withoutFx`: each measure once more with the particles off (the baseline). */
  trace?: { throttle?: number[]; runs?: number; from?: number; to?: number; withoutFx?: boolean };
}

const jobs = JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8')) as Jobs;
const out = resolve(jobs.out);
mkdirSync(out, { recursive: true });
const written: string[] = [];
let server: ViteDevServer | null = null;
let browser: Browser | null = null;
let stopping = false;

async function guard(where: string): Promise<void> {
  if (stopping) return new Promise<never>(() => undefined);
  if (!gameRunning()) return;
  stopping = true;
  console.error(`fx-shots: Hearthstone.exe started (${where}); stopped, ${written.length} files removed`);
  for (const f of written) rmSync(f, { force: true });
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
  process.exit(3);
}
const watch = setInterval(() => { void guard('watch'); }, 5000);

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const chrome = process.env.CHROME ?? join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe');
server = await createServer({ configFile: join(root, 'vite.config.ts'), root, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const address = server.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5174;
const base = `http://localhost:${port}/dev.html`;
const problems: string[] = [];

async function open(vsync: boolean, dpr = 1): Promise<Page> {
  await guard('before a page');
  browser ??= await chromium.launch({
    executablePath: chrome, headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(vsync ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: dpr });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(`${base}?shot=1&w=1920&h=1080&dpr=${String(dpr)}&src=${encodeURIComponent(jobs.replay)}`);
  await page.waitForFunction('window.__ready === true || window.__error !== undefined', null, { timeout: 90_000 });
  const err = await page.evaluate('window.__error');
  if (typeof err === 'string') throw new Error(`dev page: ${err}`);
  return page;
}

interface Ev { effect: string; key: string; start: number; run: string }
const report: Record<string, unknown> = {};
const page = await open(false, jobs.dpr);
const count = await page.evaluate<number>('window.__scene.stepCount');
const kinds = await page.evaluate<string[]>(`Array.from({ length: ${count} }, (_, i) => window.__scene.debug.timeline(i).kind)`);
const events: Ev[][] = await page.evaluate<Ev[][]>(`Array.from({ length: ${count} }, (_, i) => window.__scene.debug.fxEvents(i))`);
if (jobs.list) {
  const f = join(out, 'events.json');
  written.push(f);
  writeFileSync(f, JSON.stringify(events.map((e, i) => ({ i, kind: kinds[i], fx: e })).filter((r) => r.fx.length > 0), null, 1) + '\n');
}

for (const shot of jobs.shots ?? []) {
  let step = shot.step;
  let start = 0;
  if (shot.find) {
    const hits = events.flatMap((list, i) => list.filter((e) => e.effect === shot.find?.effect).map((e) => ({ i, e })));
    const hit = hits[Math.min(shot.find.nth ?? 0, hits.length - 1)];
    if (!hit) { problems.push(`no ${shot.find.effect} for ${shot.name}`); continue; }
    step = hit.i;
    start = hit.e.start;
  }
  if (step === undefined) continue;
  let t = typeof shot.t === 'number' ? shot.t : start + Number(shot.t.replace('start+', ''));
  if (shot.carry) {
    t -= await page.evaluate<number>(`window.__scene.durationOf(${step})`);
    step += 1;
  }
  await page.evaluate(`(async () => { const s = window.__scene; await s.show(${step}, { animate: false, speed: 1 });
    await s.debug.load(s.debug.textureUrls(${step})); })()`);
  await page.waitForTimeout(300);
  const hover = shot.hover ? `{ x: ${String(shot.hover[0])}, y: ${String(shot.hover[1])} }` : 'null';
  for (const dt of shot.series ?? [0]) {
    await page.evaluate(`window.__scene.debug.seek(${step}, ${t + dt}, ${shot.played ? 'true' : 'false'}, true);
      window.__scene.previewHero(${hover}); window.__scene.debug.draw()`);
    await page.waitForTimeout(60);
    await page.evaluate('window.__scene.debug.draw()');
    await guard(`before ${shot.name}.png`);
    const file = join(out, shot.series ? `${shot.name}_${String(dt).padStart(4, '0')}.png` : `${shot.name}.png`);
    written.push(file);
    const box = (await page.locator('#stage').boundingBox()) ?? { x: 0, y: 0, width: 1920, height: 1080 };
    const c = shot.clip ?? [0, 0, box.width, box.height];
    await page.screenshot({ path: file, clip: { x: box.x + c[0], y: box.y + c[1], width: c[2], height: c[3] } });
  }
  const key = shot.find ? events[step]?.find((e) => e.effect === shot.find?.effect)?.key ?? '' : '';
  const at = key ? await page.evaluate<[number, number] | null>(`(() => { const s = window.__scene; const o = s.debug.state().objects[${JSON.stringify(key)}];
    return o ? s.debug.screenOf(o) : null; })()`) : null;
  report[shot.name] = { step, kind: kinds[step], t, start, key, at, fx: await page.evaluate('window.__scene.debug.fx()') };
}
await page.close();

async function measure(throttle: number, from: number, to: number, fx = true): Promise<Record<string, unknown>> {
  const p = await open(false);
  await p.evaluate(`window.__scene.debug.fxOff(${fx ? 'false' : 'true'})`);
  const cdp = await p.context().newCDPSession(p);
  await p.evaluate(`(async () => { const s = window.__scene; await s.show(${from - 1}, { animate: false, speed: 4 });
    for (let i = ${from}; i <= ${to}; i++) await s.debug.load(s.debug.textureUrls(i)); })()`);
  await p.waitForTimeout(800);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await guard('before the x4 measure');
  const programs = await p.evaluate<number>('window.__scene.debug.programs()');
  const r = await p.evaluate<{ frames: number[]; particles: number[]; cpu: number[]; at: number[] }>(`(async () => {
    const s = window.__scene; const frames = []; const particles = []; const cpu = []; const at = []; let last = performance.now(); let run = true; let step = ${from};
    const tick = (now) => { frames.push(now - last); at.push(step); last = now; const f = s.debug.fx(); if (f) { particles.push(f.particles); cpu.push(f.cpu); } if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    for (let i = ${from}; i <= ${to}; i++) { step = i; await s.show(i, { animate: true, speed: 4 }); }
    run = false; return { frames: frames.slice(1), particles, cpu, at: at.slice(1) };
  })()`);
  const linked = (await p.evaluate<number>('window.__scene.debug.programs()')) - programs;
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await p.close();
  const pct = (list: number[], x: number): number => {
    const sorted = [...list].sort((a, b) => a - b);
    return +(sorted[Math.min(sorted.length - 1, Math.floor(x * sorted.length))] ?? 0).toFixed(2);
  };
  return {
    throttle, fx, steps: [from, to], frames: r.frames.length, p50: pct(r.frames, 0.5), p95: pct(r.frames, 0.95),
    max: +Math.max(0, ...r.frames).toFixed(2), over50: r.frames.filter((f) => f > 50).length,
    programsLinkedWhilePlaying: linked, particlesMax: Math.max(0, ...r.particles),
    fxCpuP95: pct(r.cpu, 0.95), fxCpuMax: +Math.max(0, ...r.cpu).toFixed(2),
    // The board turn: the frames of the combat's first step (CombatStart).
    boardTurnMax: +Math.max(0, ...r.frames.filter((_, k) => r.at[k] === from)).toFixed(2),
    worst: r.frames.map((f, k) => [+f.toFixed(1), r.at[k] ?? 0, kinds[r.at[k] ?? 0] ?? '']).sort((a, b) => (b[0] as number) - (a[0] as number)).slice(0, 5),
  };
}

if (jobs.trace) {
  // The combat with the most effects, or the steps given.
  let from = jobs.trace.from ?? 0;
  let to = jobs.trace.to ?? 0;
  if (!jobs.trace.from) {
    let best = -1;
    kinds.forEach((k, i) => {
      if (k !== 'CombatStart') return;
      const end = kinds.indexOf('CombatEnd', i);
      if (end <= i) return;
      const n = events.slice(i, end + 1).reduce((m, l) => m + l.length, 0);
      if (n > best) { best = n; from = i; to = end; }
    });
  }
  const runs: unknown[] = [];
  for (const throttle of jobs.trace.throttle ?? [1]) {
    for (let k = 0; k < (jobs.trace.runs ?? 1); k++) {
      runs.push(await measure(throttle, from, to));
      if (jobs.trace.withoutFx) runs.push(await measure(throttle, from, to, false));
    }
  }
  report.trace = runs;
}

await guard('before the report');
const rf = join(out, 'report.json');
written.push(rf);
writeFileSync(rf, JSON.stringify({ report, problems: problems.slice(0, 50) }, null, 1) + '\n');
console.log(JSON.stringify({ out, report, problems: problems.slice(0, 20) }, null, 1));
clearInterval(watch);
await (browser as Browser | null)?.close();
await server.close();
