import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Difference } from './compare.ts';
import type { GoldenScene } from './scenes.ts';
import type { Goldens } from './store.ts';

export interface Finding {
  scene: GoldenScene;
  /** Errors of the console, the network and the shaders. */
  problems: string[];
  now: Buffer;
  was?: Buffer;
  difference?: Difference;
  /** Set when there is no golden to compare with, and why. */
  missing?: string;
}

const text = (s: string): string => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

export function describe(scene: GoldenScene): string {
  return [
    scene.replay + (scene.place ? `, место ${scene.place}` : ''), `шаг ${scene.step}${scene.t === undefined ? '' : ` + ${scene.t} мс`}`, scene.screen,
    ...(scene.quality ? [`качество ${scene.quality}`] : []), ...(scene.reducedMotion ? ['меньше движения'] : []), ...(scene.lang ? [scene.lang] : []),
  ].join(' · ');
}

export function summary(d: Difference): string {
  const [x, y, w, h] = d.box;
  return `${d.pixels} пикс. (${(d.share * 100).toFixed(d.share < 0.001 ? 4 : 2)} %), до ${d.most} из 255, область ${w}×${h} от ${x},${y}`;
}

/** The errors of a run, each with the scenes it was in: one broken shader is one line, not a line a scene. */
export function errors(findings: readonly Finding[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { scene, problems } of findings) for (const p of problems) out.set(p, [...out.get(p) ?? [], scene.name]);
  return out;
}

/** A picture to look at: another than its golden, or without one. */
const changed = (f: Finding): boolean => f.difference !== undefined || f.missing !== undefined;

/** What the run came to, in one line. */
export function outcome(findings: readonly Finding[], total: number): string {
  const broken = findings.filter(f => f.problems.length > 0).length;
  return `Изменилось картинок: ${findings.filter(changed).length} из ${total}, сцен с ошибками: ${broken}`;
}

/** Writes the page: the errors, then the changed scenes with their pictures beside it. Returns its path. */
export function writeReport(dir: string, findings: readonly Finding[], goldens: Goldens, total: number): string {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const figure = (name: string, caption: string, body: Buffer): string => {
    writeFileSync(join(dir, name), body);
    return `<figure><figcaption>${caption}</figcaption><a href="${name}"><img src="${name}" alt="${caption}"></a></figure>`;
  };
  const broken = [...errors(findings)].map(([problem, scenes]) => `<li><pre>${text(problem)}</pre><p>${scenes.length}: ${text(scenes.join(', '))}</p></li>`);
  const sections = findings.filter(changed).map(({ scene, was, now, difference, missing }) => `<section>
<h2>${text(scene.name)}</h2>
<p>${text(describe(scene))}${difference ? `<br>${text(summary(difference))}` : ''}${missing ? `<br>${text(missing)}` : ''}</p>
<div>${was ? figure(`${scene.name}-was.png`, 'было', was) : ''}${figure(`${scene.name}-now.png`, 'стало', now)}${difference ? figure(`${scene.name}-diff.png`, 'разница', difference.marked) : ''}</div>
</section>`);
  const page = join(dir, 'index.html');
  writeFileSync(page, `<!doctype html>
<html lang="ru"><meta charset="utf-8"><title>Эталоны плеера</title>
<style>
body { margin: 24px; background: #17181c; color: #e6e6e6; font: 15px/1.5 system-ui, sans-serif }
h1 { font-size: 22px } h2 { font-size: 18px; margin: 32px 0 0 } p { margin: 4px 0 12px; color: #a9adb8 }
div { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px }
figure { margin: 0 } img { width: 100%; display: block; background: #000 }
pre { color: #ff9a8a; margin: 0; white-space: pre-wrap; max-height: 16em; overflow: auto }
</style>
<h1>${outcome(findings, total)}</h1>
<p>Эталон: ${text(goldens.commit)}, ${text(goldens.date)}<br>${text(goldens.renderer)}, Chromium ${text(goldens.browser)}, пакет ${text(goldens.pack)}</p>
${broken.length > 0 ? `<h2>Ошибки</h2>\n<ul>${broken.join('\n')}</ul>` : ''}
${sections.join('\n')}
</html>
`);
  return page;
}
