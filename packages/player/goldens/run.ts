// `npm run -w @hearthpulse/player goldens -- update|check [--only <part of a scene's name>]` (docs/goldens.md).
// Exit code: 0 no changes (or skipped: no asset pack here), 1 a changed or broken scene, 2 nothing was compared.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { createServer } from 'vite';
import noGame from '../e2e/no-game.ts';
import { difference } from './compare.ts';
import { replayText } from './replays.ts';
import { errors, outcome, summary, writeReport, type Finding } from './report.ts';
import { SCENES, type GoldenScene } from './scenes.ts';
import { shoot, type Shot } from './shoot.ts';
import { mismatch, readGolden, readGoldens, writeGoldens, type Goldens, type Machine } from './store.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY = resolve(ROOT, '../..');
const REPORT = join(ROOT, 'shots', 'goldens');

/** Scenes shot side by side. Each has its own context and clock, so the pictures are the same as one by one. */
const AT_ONCE = 2;

/** Nothing could be compared; the message says what to do. */
class Refusal extends Error {}

function readArguments(args: string[]): { command: 'update' | 'check'; scenes: readonly GoldenScene[] } {
  const usage = 'Команда: goldens -- update | check [--only <часть имени сцены>]';
  const [command, flag, part, ...rest] = args;
  if ((command !== 'update' && command !== 'check') || rest.length > 0) throw new Refusal(usage);
  if (flag === undefined) return { command, scenes: SCENES };
  if (flag !== '--only' || !part) throw new Refusal(usage);
  const scenes = SCENES.filter(s => s.name.includes(part));
  if (scenes.length === 0) throw new Refusal(`Нет сцены с «${part}» в имени. Есть: ${SCENES.map(s => s.name).join(', ')}`);
  return { command, scenes };
}

/** The build of the pack; null when this machine has none (CI): the run is skipped. */
function findPack(): string | null {
  const given = process.env['HP_ASSETS_DIR'];
  // The default of vite.config.ts.
  const current = join(resolve(given ?? 'D:\\Hearthpulse\\hs-assets'), 'current.json');
  if (existsSync(current)) return (JSON.parse(readFileSync(current, 'utf8')) as { build: string }).build;
  if (given) throw new Refusal(`В HP_ASSETS_DIR нет пакета графики: не найден ${current}`);
  return null;
}

function goldensDir(): string {
  const given = process.env['HP_GOLDENS_DIR'];
  if (!given) throw new Refusal('Задайте HP_GOLDENS_DIR: папку эталонов вне репозитория (в них графика игры, в git им нельзя).');
  const dir = resolve(given);
  const inside = relative(REPOSITORY, dir);
  if (!inside.startsWith('..') && !isAbsolute(inside)) throw new Refusal(`HP_GOLDENS_DIR указывает внутрь репозитория: ${dir}. Эталоны содержат графику игры, выберите папку вне его.`);
  return dir;
}

const digest = (scene: GoldenScene): string => createHash('sha256').update(JSON.stringify(scene)).update(replayText(scene)).digest('hex').slice(0, 16);

function commit(): string {
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPOSITORY, encoding: 'utf8' }).trim();
  return git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain') ? '+' : '');
}

const REFUSED = 'Кадры с разных машин, браузеров и пакетов не сравниваются. Снимите эталоны здесь (update) или возьмите папку, снятую здесь.';

async function run(): Promise<number> {
  const { command, scenes } = readArguments(process.argv.slice(2));
  const pack = findPack();
  if (pack === null) {
    console.log('Эталоны пропущены: на этой машине нет пакета графики (HP_ASSETS_DIR), рисовать нечем.');
    return 0;
  }
  const dir = goldensDir();
  const goldens = readGoldens(dir);
  if (command === 'check' && !goldens) throw new Refusal(`В ${dir} нет эталонов. Снимите их командой update на том коммите, с которым сравниваете.`);
  noGame();

  const started = Date.now();
  const server = await createServer({
    root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error',
    // Other sessions edit files beside this run: a scene must not reload in the middle.
    server: { port: 0, host: '127.0.0.1', hmr: false, watch: null, forwardConsole: false },
  });
  await server.listen();
  const browser = await chromium.launch({
    args: process.platform === 'win32' ? ['--use-angle=d3d11'] : process.platform === 'darwin' ? ['--use-angle=metal'] : [],
  });
  try {
    const base = `http://127.0.0.1:${(server.httpServer?.address() as AddressInfo).port}`;
    const machine: Machine = { renderer: '', browser: browser.version(), pack };
    const partial = scenes.length < SCENES.length;
    const pictures = new Map<string, Buffer>();
    const findings: Finding[] = [];
    for await (const { scene, shot } of shots(browser, base, scenes)) {
      if (!machine.renderer && shot.renderer) {
        machine.renderer = shot.renderer;
        if (/swiftshader|llvmpipe/i.test(shot.renderer)) throw new Refusal(`Браузер рисует без видеокарты (${shot.renderer}): частиц и теней на таких кадрах нет, эталоны по ним не снимают и не сверяют.`);
        const differs = goldens && (command === 'check' || partial) ? mismatch(goldens, machine) : [];
        if (differs.length > 0) throw new Refusal([REFUSED, ...differs].join('\n  '));
      }
      pictures.set(scene.name, shot.png);
      const finding: Finding = { scene, problems: shot.problems, now: shot.png };
      if (command === 'check' && goldens) compare(finding, goldens, dir);
      const said = [
        ...(shot.problems.length > 0 ? ['ошибки, см. ниже'] : []), ...(finding.missing ? [finding.missing] : []),
        ...(finding.difference ? [`изменилась: ${summary(finding.difference)}`] : []),
      ];
      if (said.length > 0) findings.push(finding);
      console.log(`${said.length > 0 ? '✗' : '✓'} ${scene.name}${said.length > 0 ? `: ${said.join('; ')}` : ''}`);
    }
    for (const [problem, where] of errors(findings)) {
      console.error(`\n${problem.split('\n').slice(0, 8).join('\n')}\n  сцен: ${where.length} (${where.slice(0, 4).join(', ')}${where.length > 4 ? ', …' : ''})`);
    }
    const took = `${Math.round((Date.now() - started) / 1000)} с`;

    if (command === 'update') {
      if (findings.length > 0) {
        console.error(`\nЭталоны не тронуты: ошибки в ${findings.length} из ${scenes.length} сцен (${took}).`);
        return 1;
      }
      const digests = Object.fromEntries(scenes.map(s => [s.name, digest(s)]));
      const known = new Set(SCENES.map(s => s.name));
      const kept = partial ? Object.fromEntries(Object.entries(goldens?.scenes ?? {}).filter(([name]) => known.has(name))) : {};
      const next: Goldens = { ...machine, commit: commit(), date: new Date().toISOString(), scenes: { ...kept, ...digests } };
      writeGoldens(dir, next, pictures);
      console.log(`\nСнято эталонов: ${scenes.length} за ${took}, ${dir}\n${machine.renderer}`);
      return 0;
    }
    if (findings.length === 0 || !goldens) {
      console.log(`\nИзменений нет: ${scenes.length} сцен за ${took}, эталон ${goldens?.commit ?? ''}.`);
      return 0;
    }
    console.error(`\n${outcome(findings, scenes.length)} (${took}), эталон ${goldens.commit}.\n${writeReport(REPORT, findings, goldens, scenes.length)}`);
    return 1;
  } finally {
    await browser.close();
    await server.close();
  }
}

/** The scenes' shots in the order of the list. */
async function* shots(browser: Browser, base: string, scenes: readonly GoldenScene[]): AsyncGenerator<{ scene: GoldenScene; shot: Shot }> {
  const started: Promise<Shot>[] = [];
  const start = (): void => {
    const scene = scenes[started.length];
    if (!scene) return;
    const shot = shoot(browser, base, scene, replayText(scene));
    // A failure is reported when its turn comes, or not at all once an earlier one has ended the run.
    shot.catch(() => undefined);
    started.push(shot);
  };
  // The first alone: its renderer decides whether the rest are worth shooting.
  start();
  for (const [i, scene] of scenes.entries()) {
    const shot = await (started[i] as Promise<Shot>);
    yield { scene, shot };
    while (started.length < i + 1 + AT_ONCE && started.length < scenes.length) start();
  }
}

function compare(finding: Finding, goldens: Goldens, dir: string): void {
  const { scene, now } = finding;
  const known = goldens.scenes[scene.name];
  if (!known) {
    finding.missing = 'эталона нет: сцена новая, снимите её командой update --only';
    return;
  }
  finding.was = readGolden(dir, scene.name);
  if (known !== digest(scene)) finding.missing = 'описание сцены или её реплей изменились после съёмки эталона';
  const found = difference(finding.was, now);
  if (found) finding.difference = found;
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error(error instanceof Refusal ? error.message : error);
  process.exitCode = 2;
}
