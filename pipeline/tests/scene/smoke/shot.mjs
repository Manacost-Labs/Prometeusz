// Smoke render of the pack's `scene` section with three.js in headless Chromium (manual check, not run by pytest).
//
//   node shot.mjs <pack folder hs-assets/<build>> <node_modules with three + playwright-core> <board> <out.png> [w h]
//
// Serves three folders over http: /pack (the asset pack), /smoke (this folder), /node_modules. Prints the page's
// console, page errors and failed requests; exits 1 when the scene did not finish loading.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const [, , pack, modules, board = 'tavern', out = 'scene.png', w = '1600', h = '900'] = process.argv;
const roots = { '/pack/': resolve(pack), '/smoke/': resolve(import.meta.dirname), '/node_modules/': resolve(modules) };
const { chromium } = createRequire(join(resolve(modules), 'x.js'))('playwright-core');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.bin': 'application/octet-stream' };
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  const prefix = Object.keys(roots).find((p) => path.startsWith(p));
  const file = prefix ? resolve(roots[prefix], '.' + path.slice(prefix.length - 1)) : null;
  if (!file || !file.startsWith(roots[prefix])) { res.writeHead(404); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;
const exe = join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`HTTP ${r.status()} ${r.url()}`); });
await page.goto(`http://localhost:${port}/smoke/view.html?board=${board}&w=${w}&h=${h}`);
let ok = true;
await page.waitForFunction('window.__done === true', null, { timeout: 180000 }).catch((e) => {
  ok = false; logs.push('timeout ' + e.message);
});
await page.locator('canvas').screenshot({ path: resolve(out) });
console.log(logs.join('\n'));
console.log(JSON.stringify(await page.evaluate('window.__stats || null')));
await browser.close();
server.close();
process.exit(ok ? 0 : 1);
