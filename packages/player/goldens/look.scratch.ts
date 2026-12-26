// scratch, never committed: node look.scratch.ts <out dir> <scenes.json> [at once]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { replayText } from './replays.ts';
import { shoot } from './shoot.ts';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [out, list, atOnce = '1'] = process.argv.slice(2) as [string, string, string?];
mkdirSync(out, { recursive: true });
const scenes = JSON.parse(readFileSync(list, 'utf8')) as any[];
const expose = { name: 'expose', enforce: 'pre' as const, transform(code: string, id: string) { return id.replaceAll('\\', '/').includes('/src/player/player.ts') ? code.replace('this.scene = scene;', 'this.scene = scene; (window as any).hpScene = scene;') : null; } };
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), plugins: [expose], logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--mute-audio'] });
const base = `http://127.0.0.1:${(server.httpServer?.address() as AddressInfo).port}`;
const longer = (t: string, add: string[]): string => { const l = t.split('\n'); const i = l.findIndex((x) => /^R /.test(x)); l.splice(i, 0, ...add); return l.join('\n').replace(/"events":(\d+)/, (_, n) => `"events":${Number(n) + add.length}`); };
let n = 0;
await Promise.all(Array.from({ length: Number(atOnce) }, async () => {
  while (n < scenes.length) {
    const s = scenes[n++];
    const b = new Proxy(browser, { get(o: any, k) { if (k !== 'newContext') return typeof o[k] === 'function' ? o[k].bind(o) : o[k]; return async (opt: any) => {
      const c = await o.newContext(opt);
      if (s.speed) await c.addInitScript((v: string) => { localStorage.setItem('hp-replay:speed', v); }, String(s.speed));
      const make = c.newPage.bind(c);
      c.newPage = async () => {
        const p = await make();
        const press = p.keyboard.press.bind(p.keyboard);
        p.keyboard.press = async (key: string) => { if (s.idle) await p.evaluate((ms: number) => (window as any).hpGolden.advance(ms), s.idle); return press(key); };
        const snap = p.screenshot.bind(p);
        let done = false;
        p.screenshot = async (a: any) => {
          if (s.seek && !done) {
            done = true;
            await p.evaluate(async ([i, t, from]: number[]) => { (window as any).hpScene.debug.seek(i, t, true, from); await (window as any).hpGolden.advance(17); }, s.seek);
            await p.waitForTimeout(1200);
          }
          return snap(a);
        };
        return p;
      };
      return c;
    }; } });
    try {
      const shot = await shoot(b as any, base, s, s.add ? longer(replayText(s), s.add) : replayText(s));
      writeFileSync(join(out, `${s.name}.png`), shot.png);
      console.log(s.name, shot.problems.join('; '));
    } catch (e) { console.log(s.name, 'FAILED', String(e).slice(0, 300)); }
  }
}));
await browser.close(); await server.close();
