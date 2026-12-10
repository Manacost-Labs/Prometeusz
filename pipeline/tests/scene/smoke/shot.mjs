// Smoke render of a pack's `scene` section with three.js in headless Chromium.
//
//   node shot.mjs <pack folder> <node_modules with three + playwright-core> <tavern|combat|herochoice|place|standard|stdcards|stdvictory|stddefeat> <out.png> [w h]
//
// Serves /pack (the pack), /smoke (this folder) and /node_modules over http. Exit 0 only when the scene loaded with no
// page error, no failed request, no console error and no matrix or texture error of view.js; otherwise 1 with the
// reasons. Chromium: PLAYWRIGHT_CHROMIUM, else the newest %LOCALAPPDATA%\ms-playwright\chromium-*.
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const [, , pack, modules, board, out, w = '1600', h = '900'] = process.argv;
if (!pack || !modules || !board || !out) {
  console.error('usage: node shot.mjs <pack> <node_modules> <tavern|combat|herochoice|place|standard|stdcards|stdvictory|stddefeat> <out.png> [w h]');
  process.exit(2);
}
const roots = { '/pack/': resolve(pack), '/smoke/': resolve(import.meta.dirname), '/node_modules/': resolve(modules) };
const { chromium } = createRequire(join(resolve(modules), 'x.js'))('playwright-core');

async function chromiumPath() {
  if (process.env.PLAYWRIGHT_CHROMIUM) return process.env.PLAYWRIGHT_CHROMIUM;
  const base = join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const builds = (await readdir(base).catch(() => [])).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
  const found = builds.map((d) => join(base, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p));
  if (!found) throw new Error('no Chromium: set PLAYWRIGHT_CHROMIUM');
  return found;
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.bin': 'application/octet-stream' };
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  const prefix = Object.keys(roots).find((p) => path.startsWith(p));
  const file = prefix ? resolve(roots[prefix], '.' + path.slice(prefix.length - 1)) : null;
  const inside = file && relative(roots[prefix], file);
  // only files under the root: `..` or another drive would leave it (a sibling folder with the same prefix too)
  if (!file || inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside)) {
    res.writeHead(404); res.end(); return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready)); // the pack holds client files: this machine only
const port = server.address().port;
const browser = await chromium.launch({ executablePath: await chromiumPath(), headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const failures = [];
page.on('console', (m) => { if (m.type() === 'error') failures.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => failures.push(`pageerror: ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) failures.push(`HTTP ${r.status()} ${r.url()}`); });
const crashed = new Promise((done) => page.on('pageerror', done)); // a page error ends the wait at once
await page.goto(`http://127.0.0.1:${port}/smoke/view.html?board=${board}&w=${w}&h=${h}`);
await Promise.race([page.waitForFunction('window.__done === true', null, { timeout: 180000 }), crashed])
  .catch((e) => failures.push(`timeout ${e.message}`));
await page.locator('canvas').screenshot({ path: resolve(out) });
const stats = await page.evaluate('window.__stats || null');
failures.push(...((stats && stats.errors) || []));
if (stats && stats.gl) failures.push(`WebGL error ${stats.gl}`);
console.log(JSON.stringify(stats));
for (const failure of failures) console.error(failure);
await browser.close();
server.close();
process.exit(failures.length ? 1 : 0);
