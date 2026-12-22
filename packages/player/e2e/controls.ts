// Exercise the real replay parser, controls, playback and resizing without shipping any game artwork to CI.
// The canvas is a calibration target. The optional pack-backed shots exercise the WebGL renderer separately.
import '../src/player.css';
import '../src/ui/mobile.css';
import { duosBoards, isDuos } from '@hearthpulse/hpr';
import { tellFrameLayout } from '../src/app-query.ts';
import { createPlayer } from '../src/player/player.ts';
import type { CreateScene } from '../src/scene/index.ts';

// This fixture always renders a 2D target, including on headless Firefox without a GL device.
// Stub only the capability probe in this page. dist.spec.ts separately checks the actual fallback.
const canvasApi = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, ...a: unknown[]) => unknown };
const getContext = canvasApi.getContext;
canvasApi.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
  if (args[0] === 'webgl2') return { getExtension: () => null };
  return getContext.apply(this, args);
};

const createScene: CreateScene = (canvas, { replay }) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D missing');
  const duos = replay.kind !== 'constructed' && isDuos(replay)
    ? { boards: duosBoards(replay.steps), portrait: () => null, transfer: () => null }
    : undefined;
  return Promise.resolve({
    stepCount: replay.steps.length,
    ...(duos && { duos }),
    ...(replay.kind !== 'constructed' && {
      appearance: {
        boards: [{ id: 'plain', name: 'Test' }], bartenders: [],
        board: 'plain', bartender: '', lighting: 'auto' as const,
        selectBoard: () => Promise.resolve(true), selectBartender: () => Promise.resolve(true), setLighting() {},
      },
    }),
    durationOf: () => 400, cardAt: () => null, previewHero: () => false,
    setReducedMotion() {}, setSound() {}, setMarks() {}, on: () => () => {}, dispose() {},
    show(step, options) {
      canvas.dataset['shown'] = String(step);
      canvas.dataset['focus'] = options.focus ?? '';
      return Promise.resolve();
    },
    resize(w, h) {
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#184b52';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#e3b84d';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    },
  });
};

const host = document.getElementById('app');
if (!host) throw new Error('Missing host');
const query = new URLSearchParams(location.search);
const constructed = query.has('constructed');
const embed = query.has('embed');
// `longnames`: every card of the Duos game has a name of several lines.
const longNames = query.has('longnames');
const longName = 'Громадный Скользящий Повелитель Наковальни Преобразования и Погружения в Голакка '.repeat(4).trim();
document.documentElement.lang = query.has('en') ? 'en' : 'ru';
if (embed) {
  document.documentElement.dataset['hpThemed'] = 'true';
  document.documentElement.dataset['hpEmbed'] = 'app';
}

createPlayer(host, {
  source: { kind: 'url', url: constructed ? '/fixtures/synthetic-constructed.hpr' : '/fixtures/synthetic-duos.hpr' },
  assetsBase: '/synthetic/', cardImageBase: '/cards/', lang: query.has('en') ? 'en' : 'ru',
  autoplay: false, startStep: constructed ? 3 : 6, embed, createScene,
  onPanelHeight: height => { if (!embed) tellFrameLayout(window, height); },
  fetch: (url, init) => {
    if (url === '/synthetic/current.json') return Promise.resolve(Response.json({ build: '1.0' }));
    if (url === '/synthetic/1.0/manifest.json') {
      return Promise.resolve(Response.json({ schema: 1, images: {}, sounds: { file: 'silent' }, ...(longNames && { cards: 'cards.json' }) }));
    }
    if (url === '/synthetic/1.0/cards.json') {
      return Promise.resolve(Response.json(Object.fromEntries(['BGS_004', 'BGS_061'].map(id => [id, { name: { ru: longName, en: longName } }]))));
    }
    return fetch(url, init);
  },
});
