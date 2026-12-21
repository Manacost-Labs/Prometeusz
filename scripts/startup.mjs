// Run from the repository root after building the player. Keep all traffic on loopback.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createSecureServer } from 'node:http2';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import noGame, { watchNoGame } from '../packages/player/e2e/no-game.ts';

const assets = process.env.HP_ASSETS_DIR;
if (!assets || !existsSync(join(assets, 'current.json'))) throw Error('Set HP_ASSETS_DIR');
const dir = mkdtempSync(join(tmpdir(), 'player-tls-'));
function certificate() {
  try {
    execFileSync(process.env.OPENSSL || 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', 'key.pem', '-out', 'cert.pem', '-days', '1', '-subj', '/CN=localhost'], { cwd: dir, stdio: 'ignore' });
    return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  } finally { rmSync(dir, { recursive: true }); }
}
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
// Alternate builds on one connection. app.html is revalidated and Vite assets are content-hashed.
const builds = process.env.PLAYER_DISTS?.split(';').map(pair => {
  const at = pair.indexOf('=');
  const label = pair.slice(0, at), dist = pair.slice(at + 1);
  if (at < 1 || !/^[\w.-]+$/.test(label) || !existsSync(join(dist, 'app.html'))) throw Error('Invalid build: ' + pair);
  return { label, dist };
}) ?? [{ label: '', dist: process.env.PLAYER_DIST ?? 'packages/player/dist' }];
if (process.env.SOAK && builds.length > 1) throw Error('Use one build for the file-drop test');
let active = builds[0];
const files = new Map();
const server = createSecureServer(certificate(), (req, res) => {
  res.on('error', () => {});
  const path = req.url.split('?')[0];
  if (!/^\/[\w./-]+$/.test(path) || path.includes('..')) return res.writeHead(400).end();
  const file = path.startsWith('/replay-assets/') ? join(assets, path.slice(15))
    : /^\/synthetic-(duos|constructed)\.hpr$/.test(path) ? join('packages/hpr/test/fixtures', path)
    : join(active.dist, path);
  if (!files.has(file)) {
    const type = types[extname(file)];
    try {
      const body = !type ? readFileSync(file) : existsSync(file + '.br') ? readFileSync(file + '.br')
        : brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
      files.set(file, { body, headers: {
        'content-type': type || 'application/octet-stream', ...(type && { 'content-encoding': 'br' }),
        'cache-control': /current\.json$|\.html$|\.hpr$/.test(path) ? 'no-cache' : 'max-age=3600',
      } });
    } catch { return res.writeHead(404).end(); }
  }
  const { headers, body } = files.get(file);
  res.writeHead(200, headers).end(body);
});
noGame();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'https://127.0.0.1:' + server.address().port;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: process.env.FULL_MOTION ? 'no-preference' : 'reduce', ignoreHTTPSErrors: true });
  // Exercise an explicit quality tier separately from the default GPU timings.
  const quality = process.env.PLAYER_QUALITY;
  if (quality) await page.addInitScript(value => localStorage.setItem('hp-replay:quality', value), quality);
  const stop = watchNoGame(page);
  page.once('close', stop);
  page.on('pageerror', e => console.error(e));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(2000);
    window.progress = [];
    if (!location.search.includes('embed=app')) return;
    window.external.invokeCSharpAction = raw => {
      const msg = JSON.parse(raw);
      if (msg.type === 'hp-replay-error') window.failure = msg;
      if (msg.type === 'hp-replay-step') window.step = msg.step;
      if (msg.type === 'hp-replay-progress') window.progress.push(Math.round(performance.now()));
      if (msg.type === 'hp-replay-ready') {
        window.target = Math.floor(msg.steps * 0.8);
        requestAnimationFrame(() => requestAnimationFrame(() => { window.first = Math.round(performance.now()); }));
      }
    };
  });
  if (process.env.PROFILE) {
    await cdp.send('Performance.enable');
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      window.cost = { contexts: 0, contextMs: 0, rendererMs: 0, firstDraw: 0, bufferWrites: 0, bufferMs: 0 };
      for (const key of ['width', 'height']) {
        const proto = HTMLCanvasElement.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, key);
        Object.defineProperty(proto, key, { ...desc, set(value) {
          if (!this.classList.contains('hp-canvas')) return desc.set.call(this, value);
          const t = performance.now();
          desc.set.call(this, value);
          window.cost.bufferWrites++;
          window.cost.bufferMs += performance.now() - t;
        } });
      }
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        if (args[0] !== 'webgl2') return get.apply(this, args);
        const t = performance.now();
        const result = get.apply(this, args);
        window.cost.contextMs += performance.now() - t;
        window.cost.contexts++;
        return result;
      };
      const param = gl.getParameter;
      gl.getParameter = function (key) {
        if (key !== 0x9246 && key !== this.RENDERER) return param.call(this, key);
        const t = performance.now();
        const result = param.call(this, key);
        window.cost.rendererMs += performance.now() - t;
        return result;
      };
      for (const name of ['drawElements', 'drawArrays']) {
        const draw = gl[name];
        gl[name] = function (...args) {
          window.cost.firstDraw ||= performance.now();
          gl[name] = draw;
          return draw.apply(this, args);
        };
      }
    });
  }
  const modes = ['duos', 'constructed'];
  for (const [phase, count] of [['cold', Number(process.env.COLD ?? 4)], ['warm', Number(process.env.WARM ?? 4)]]) {
    if (!count) continue;
    const cold = phase === 'cold';
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: cold ? 40 : 0,
      downloadThroughput: cold ? 6250000 : -1, uploadThroughput: -1 });
    const samples = new Map(builds.map(build => [build, { duos: [], constructed: [] }]));
    // Prime the browser, server compression and GPU for all variants before measuring.
    for (let i = cold && builds.length === 1 ? 0 : -1; i < count; i++) for (const mode of modes) for (const build of builds) {
      active = build;
      if (cold) await cdp.send('Network.clearBrowserCache');
      await page.goto(origin + '/app.html?embed=app&lang=ru&cdn=/local/&src=/synthetic-' + mode + '.hpr' + (build.label ? '&build=' + build.label : ''));
      await page.waitForFunction(() => window.first || window.failure);
      if (process.env.PROFILE && i >= 0) {
        const { metrics } = await cdp.send('Performance.getMetrics');
        const costs = await page.evaluate(() => window.cost);
        for (const m of metrics) if (['LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration'].includes(m.name)) {
          costs[m.name] = m.value * 1000;
        }
        console.log('profile', phase, mode, build.label, JSON.stringify(costs));
      }
      const result = await page.evaluate(() => {
        if (window.failure) throw Error(JSON.stringify(window.failure));
        const gl = document.querySelector('canvas').getContext('webgl2');
        const renderer = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
        return { renderer, first: window.first, progress: window.progress, quality: document.querySelector('.hp-player').dataset.quality };
      });
      if (quality && result.quality !== quality) throw Error('Unexpected quality: ' + result.quality);
      if (i === 0 && mode === 'duos') console.log(browser.version(), result.renderer, result.quality);
      if (process.env.SHOTS_DIR && i === 0) await page.screenshot({ path: join(process.env.SHOTS_DIR, build.label, phase + '-' + mode + '.png') });
      await page.evaluate(() => window.hpReplay.message({ type: 'hp-replay-goto', step: window.target }));
      await page.waitForFunction(() => window.step === window.target);
      // A seek triggers more downloads. Do not time a new document against the previous seek's decode jobs.
      await page.waitForLoadState('networkidle');
      if (process.env.TRACE && i === 0) console.log(await page.evaluate(() => performance.getEntriesByType('resource')
        .map(r => [Math.round(r.startTime), Math.round(r.responseEnd), r.encodedBodySize, r.name.slice(location.origin.length)].join(' ')).join('\n')));
      if (i < 0) continue;
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6);
      console.log(phase, mode, i, result.first, result.progress.join(','), heap, 'MB', build.label);
      samples.get(build)[mode].push(result.first);
    }
    for (const [build, runs] of samples) for (const mode of modes) {
      const sorted = runs[mode].sort((a, b) => a - b);
      const median = (sorted[Math.floor(count / 2)] + sorted[Math.ceil(count / 2) - 1]) / 2;
      console.log(phase, mode, 'median ms', median, 'range', sorted[0], sorted.at(-1), build.label);
    }
  }
  // Keep the same document, listeners and JS realm alive while replacing the entire player.
  if (process.env.SOAK) {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.goto(origin + '/app.html?lang=ru&cdn=/local/');
    const drops = { duos: [], constructed: [] };
    for (let i = 1; i <= 60; i++) {
      const mode = modes[i % 2];
      const elapsed = await page.evaluate(async mode => {
        const name = 'synthetic-' + mode + '.hpr';
        const file = new File([await (await fetch('/' + name)).blob()], name);
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        const start = performance.now();
        window.dispatchEvent(new DragEvent('drop', { dataTransfer }));
        const deadline = performance.now() + 15000;
        const root = document.querySelector('.hp-player');
        while (root.dataset.state !== 'ready') {
          if (root.dataset.state === 'error' || performance.now() > deadline) throw Error(root.dataset.error || 'timeout');
          await new Promise(requestAnimationFrame);
        }
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return Math.round(performance.now() - start);
      }, mode);
      if (i > 2) drops[mode].push(elapsed);
      if (i % 10 === 0) {
        // The load event belongs to the shell. Let pending idle callbacks and uploads settle.
        await page.waitForTimeout(1000);
        await cdp.send('HeapProfiler.collectGarbage');
        console.log('soak', i, Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6), 'MB',
          await cdp.send('Memory.getDOMCounters'), 'canvases', await page.evaluate(() => document.getElementsByTagName('canvas').length), 'workers', page.workers().length);
      }
    }
    for (const mode of modes) console.log('soak', mode, 'median ms', drops[mode].sort((a, b) => a - b)[14]);
    // Query once, at the end: inspecting detached nodes can itself keep their subtrees alive.
    await cdp.send('DOM.enable');
    const { detachedNodes } = await cdp.send('DOM.getDetachedDomNodes');
    const stale = detachedNodes.filter(({ treeNode }) => treeNode.attributes?.includes('hp-canvas'));
    console.log('soak detached player canvases', stale.length);
    if (stale.length || page.workers().length > 1 || await page.evaluate(() => document.querySelectorAll('.hp-canvas').length !== 1)) {
      throw Error('Player resources retained after repeated opens');
    }
  }
} finally {
  await browser.close();
  server.close();
}
