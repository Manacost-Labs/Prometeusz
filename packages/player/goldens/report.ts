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

/** Writes the page of the changed scenes with their pictures beside it; returns its path. */
export function writeReport(dir: string, findings: readonly Finding[], goldens: Goldens, total: number): string {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const figure = (name: string, caption: string, body: Buffer): string => {
    writeFileSync(join(dir, name), body);
    return `<figure><figcaption>${caption}</figcaption><a href="${name}"><img src="${name}" alt="${caption}"></a></figure>`;
  };
  const sections = findings.map(({ scene, problems, was, now, difference, missing }) => `<section>
<h2>${text(scene.name)}</h2>
<p>${text(describe(scene))}${difference ? `<br>${text(summary(difference))}` : ''}${missing ? `<br>${text(missing)}` : ''}</p>
${problems.length > 0 ? `<ul>${problems.map(p => `<li><pre>${text(p)}</pre></li>`).join('')}</ul>` : ''}
<div>${was ? figure(`${scene.name}-was.png`, 'было', was) : ''}${figure(`${scene.name}-now.png`, 'стало', now)}${difference ? figure(`${scene.name}-diff.png`, 'разница', difference.marked) : ''}</div>
</section>`);
  const page = join(dir, 'index.html');
  writeFileSync(page, `<!doctype html>
<html lang="ru"><meta charset="utf-8"><title>Эталоны: ${findings.length} из ${total}</title>
<style>
body { margin: 24px; background: #17181c; color: #e6e6e6; font: 15px/1.5 system-ui, sans-serif }
h1 { font-size: 22px } h2 { font-size: 18px; margin: 32px 0 0 } p { margin: 4px 0 12px; color: #a9adb8 }
div { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px }
figure { margin: 0 } img { width: 100%; display: block; background: #000 }
li, pre { color: #ff9a8a } pre { margin: 0; white-space: pre-wrap; max-height: 16em; overflow: auto }
</style>
<h1>Изменилось сцен: ${findings.length} из ${total}</h1>
<p>Эталон: ${text(goldens.commit)}, ${text(goldens.date)}<br>${text(goldens.renderer)}, Chromium ${text(goldens.browser)}, пакет ${text(goldens.pack)}</p>
${sections.join('\n')}
</html>
`);
  return page;
}
