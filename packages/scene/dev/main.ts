// The package's dev page: one replay on a 1600x900 canvas, step controls, and hooks for the shots script.
// Query: src (replay URL, default the battlegrounds-steps fixture), step, t (ms into the step), w, h, marks=1,
// reduced=1, lang=en, shot=1 (no controls).
import { decodeHpr, parseReplay } from '@hearthpulse/hpr';
import { createScene, standardCardsFile, standardTextFile, type ReplayScene, type StandardCards, type StandardText } from '../src/index.ts';

interface Debug {
  seek(i: number, t: number): void;
  timeline(i: number): { duration: number; impact: number | null; kind: string };
  state(): unknown;
  draw(): void;
  cachedUrls(): string[];
  textureUrls(i: number): string[];
  programs(): number;
}

declare global {
  interface Window {
    __scene?: ReplayScene & { debug: Debug };
    __ready?: boolean;
    __error?: string;
    __errorName?: string;
    __retry?: () => Promise<void>;
    __events?: string[];
  }
}

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const w = Number(q.get('w') ?? 1600);
const h = Number(q.get('h') ?? 900);
canvas.style.width = `${w}px`;
canvas.style.height = `${h}px`;
if (q.get('shot') === '1') document.body.classList.add('shot');

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

async function main(): Promise<void> {
  const src = q.get('src') ?? '/fixtures/battlegrounds-steps.web.hpr';
  const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
  const parsed = parseReplay(await decodeHpr(bytes));
  if (!parsed.ok) throw new Error(parsed.error);
  const current = (await (await fetch('/replay-assets/current.json')).json()) as { build: string };
  const baseUrl = `/replay-assets/${current.build}/`;
  const manifest: unknown = await (await fetch(`${baseUrl}manifest.json`)).json();
  const lang = q.get('lang') === 'en' ? 'en' : 'ru';
  // A Constructed replay on P2l's table: the pack's standard cards and text, as the player passes them.
  const packJson = async <T>(file: string | null): Promise<T | undefined> => (file ? (await (await fetch(`${baseUrl}${file}`)).json()) as T : undefined);
  const standardCards = parsed.replay.kind === 'constructed' ? await packJson<StandardCards>(standardCardsFile(manifest)) : undefined;
  const standardText = standardCards ? await packJson<StandardText>(standardTextFile(manifest, lang)) : undefined;
  const events: string[] = [];
  window.__events = events;
  const scene = (await createScene(canvas, {
    pack: { baseUrl, manifest },
    replay: parsed.replay,
    lang,
    reducedMotion: q.get('reduced') === '1',
    marks: q.get('marks') === '1',
    ...(standardCards && { standardCards }),
    ...(standardText && { standardText }),
  })) as ReplayScene & { debug: Debug };
  scene.on('missing-art', (d) => events.push(`missing-art ${d}`));
  scene.on('pack-error', (d) => events.push(`pack-error ${d}`));
  scene.on('webgl-lost', (d) => events.push(`webgl-lost ${d}`));
  scene.resize(w, h, Number(q.get('dpr') ?? 1));
  window.__scene = scene;

  const seek = el('seek') as HTMLInputElement;
  seek.max = String(scene.stepCount - 1);
  const caption = el('caption');
  let step = Number(q.get('step') ?? 0);
  let playing = false;
  const speed = (): 1 | 2 | 4 => (Number((el('speed') as HTMLSelectElement).value) as 1 | 2 | 4);
  const label = (): void => {
    const f = parsed.replay.steps[step]?.frame;
    caption.textContent = `${step + 1}/${scene.stepCount} · ${f && 'phase' in f ? f.phase : ''} · ${f?.kind ?? ''} · ${scene.durationOf(step)} мс`;
    seek.value = String(step);
  };
  const go = async (i: number, animate: boolean): Promise<void> => {
    step = Math.min(Math.max(i, 0), scene.stepCount - 1);
    label();
    await scene.show(step, { animate, speed: speed() });
  };
  el('prev').addEventListener('click', () => void go(step - 1, false));
  el('next').addEventListener('click', () => void go(step + 1, true));
  seek.addEventListener('input', () => void go(Number(seek.value), false));
  el('marks').addEventListener('change', (e) => { scene.setMarks((e.target as HTMLInputElement).checked); });
  el('play').addEventListener('click', () => {
    playing = !playing;
    void (async () => {
      while (playing && step < scene.stepCount - 1) await go(step + 1, true);
      playing = false;
    })();
  });

  await scene.show(step, { animate: false, speed: 1 });
  const t = q.get('t');
  if (t !== null) scene.debug.seek(step, Number(t));
  label();
  window.__ready = true;
}

// A failed start can be tried again on the same canvas, as the player's "Повторить" (the shots check it, review M5).
function failed(e: unknown): void {
  window.__error = e instanceof Error ? e.message : String(e);
  window.__errorName = e instanceof Error ? e.name : 'Error';
  window.__retry = () => {
    delete window.__error;
    delete window.__errorName;
    return main().catch(failed);
  };
  console.error(e);
}

main().catch(failed);
