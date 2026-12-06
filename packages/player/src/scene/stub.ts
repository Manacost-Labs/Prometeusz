import type { BgCard, BgFrame, BgReplay, StepKind } from '@hearthpulse/hpr';
import { PackError, type CardSpot, type CreateScene, type ReplayScene, type SceneEvent, type SceneOptions } from './contract.ts';

export { PackError };

// A stand-in for @hearthpulse/scene (P4a) by the contract «Сцена»: a flat 2D board with the pack's art, so the whole
// player runs and is tested before the 3D scene lands. Not the game's look; `./index.ts` swaps it out. As the real
// scene does, it reports a lost WebGL context (`webglcontextlost` on the canvas) as 'webgl-lost'.

const W = 1600;
const H = 900;
const CARD_W = 120;
const CARD_H = 150;
const PAUSE_MS = 150;

/** Starting timings of the contract «Тайминги» at ×1 (the real scene owns the table). */
const DURATION: Record<StepKind, number> = {
  Start: 300, TurnStart: 500, Play: 550, HeroPower: 500, Use: 500, Attack: 700, Choice: 700, End: 1000, Buy: 500,
  Sell: 450, Upgrade: 500, Refresh: 600, Freeze: 400, Move: 300, CombatStart: 700, Deaths: 750, Trigger: 300,
  CombatEnd: 1100,
};

interface Placed { card: BgCard; x: number; y: number; w: number; h: number }

export const createScene: CreateScene = (canvas, options) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('2D canvas unavailable'));
  const manifest = options.pack.manifest as { images?: unknown };
  if (typeof manifest.images !== 'object' || manifest.images === null) return Promise.reject(new PackError('no images'));
  return Promise.resolve(new StubScene(canvas, ctx, options));
};

class StubScene implements ReplayScene {
  readonly stepCount: number;
  private readonly replay: BgReplay;
  private readonly art = new Map<string, HTMLImageElement | 'missing'>();
  private readonly listeners = new Map<SceneEvent, Set<(detail: string) => void>>();
  private readonly board: HTMLImageElement | undefined;
  private readonly artPattern: string;
  /** `art.alias` (a golden card shows its normal card's portrait) and the cards the pack has no picture for. */
  private readonly artAlias: Record<string, string>;
  private readonly noArt: Set<string>;
  private step = 0;
  private marks: boolean;
  private scale = 1;
  /** CSS px per logical px. */
  private cssScale = 1;
  private placed: Placed[] = [];
  private running: { frame: number; done: () => void } | undefined;
  private disposed = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly options: SceneOptions;
  private reducedMotion: boolean;

  constructor(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, options: SceneOptions) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.options = options;
    this.reducedMotion = options.reducedMotion;
    canvas.addEventListener('webglcontextlost', this.onLost);
    this.replay = options.replay;
    this.stepCount = options.replay.steps.length;
    this.marks = options.marks;
    const manifest = options.pack.manifest as {
      images?: Record<string, { file?: unknown }>;
      art?: { pattern?: unknown; alias?: Record<string, string>; missing?: string[] };
    };
    const boardFile = manifest.images?.['board.tavern']?.file;
    this.artPattern = typeof manifest.art?.pattern === 'string' ? manifest.art.pattern : 'art/{cardId}.webp';
    this.artAlias = manifest.art?.alias ?? {};
    this.noArt = new Set(manifest.art?.missing ?? []);
    if (typeof boardFile === 'string') this.board = this.image(`${options.pack.baseUrl}${boardFile}`, () => {}, () => {});
  }

  durationOf(step: number): number {
    const frame = this.frame(step);
    if (!frame) return 0;
    const base = frame.kind === 'CombatEnd' && frame.result === 'TIE' ? 400 : DURATION[frame.kind];
    return base + PAUSE_MS;
  }

  show(step: number, o: { animate: boolean; speed: 1 | 2 | 4 }): Promise<void> {
    this.finish();
    this.step = Math.min(Math.max(0, step), this.stepCount - 1);
    this.prefetch(this.step);
    const length = (this.durationOf(this.step) - PAUSE_MS) / o.speed;
    if (!o.animate || this.reducedMotion || length <= 0) {
      this.draw(1);
      return Promise.resolve();
    }

    return new Promise(resolve => {
      const started = performance.now();
      const tick = (now: number): void => {
        const p = Math.min(1, (now - started) / length);
        this.draw(p);
        if (p >= 1) {
          this.running = undefined;
          resolve();
          return;
        }

        if (this.running) this.running.frame = requestAnimationFrame(tick);
      };
      this.running = { frame: requestAnimationFrame(tick), done: resolve };
    });
  }

  setMarks(on: boolean): void {
    this.marks = on;
    if (!this.running) this.draw(1);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.scale = this.canvas.width / W;
    this.cssScale = cssWidth / W;
    this.draw(this.running ? 0 : 1);
  }

  on(event: SceneEvent, cb: (detail: string) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, set = new Set());
    set.add(cb);
    return () => { set.delete(cb); };
  }

  /** As the real scene: turned on, a running animation ends on its snapshot. */
  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on && this.running) {
      this.finish();
      this.draw(1);
    }
  }

  cardAt(x: number, y: number): CardSpot | null {
    const k = this.cssScale;
    const lx = x / k;
    const ly = y / k;
    const hit = this.placed.findLast(p => lx >= p.x && lx <= p.x + p.w && ly >= p.y && ly <= p.y + p.h);
    return hit ? { cardId: hit.card.cardId, left: hit.x * k, top: hit.y * k, width: hit.w * k, height: hit.h * k } : null;
  }

  dispose(): void {
    this.disposed = true;
    this.finish();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.listeners.clear();
  }

  private readonly onLost = (): void => {
    for (const cb of this.listeners.get('webgl-lost') ?? []) cb('context lost');
  };

  private finish(): void {
    const running = this.running;
    if (!running) return;
    this.running = undefined;
    cancelAnimationFrame(running.frame);
    running.done();
  }

  private frame(step: number): BgFrame | undefined {
    return this.replay.steps[step]?.frame;
  }

  /** Art of the next three steps is asked for ahead (AC14). */
  private prefetch(step: number): void {
    for (let i = step; i <= step + 3; i++) {
      for (const card of this.frame(i)?.cards ?? []) this.artOf(card.cardId);
    }
  }

  private artOf(cardId: string): HTMLImageElement | undefined {
    const known = this.art.get(cardId);
    if (known === 'missing') return undefined;
    if (known) return known.complete && known.naturalWidth > 0 ? known : undefined;
    if (this.noArt.has(cardId)) {
      this.markMissing(cardId);
      return undefined;
    }

    const file = this.artPattern.replace('{cardId}', this.artAlias[cardId] ?? cardId);
    const url = `${this.options.pack.baseUrl}${file}`;
    this.art.set(cardId, this.image(url, () => { if (!this.running) this.draw(1); }, () => {
      this.markMissing(cardId);
      if (!this.running) this.draw(1);
    }));
    return undefined;
  }

  private markMissing(cardId: string): void {
    this.art.set(cardId, 'missing');
    for (const cb of this.listeners.get('missing-art') ?? []) cb(cardId);
  }

  private image(url: string, loaded: () => void, failed: () => void): HTMLImageElement {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { if (!this.disposed) loaded(); };
    img.onerror = () => { if (!this.disposed) failed(); };
    img.src = url;
    return img;
  }

  private draw(progress: number): void {
    const { ctx } = this;
    const frame = this.frame(this.step);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.fillStyle = '#2b1d12';
    ctx.fillRect(0, 0, W, H);
    if (this.board?.complete && this.board.naturalWidth > 0) {
      ctx.globalAlpha = 0.55;
      ctx.drawImage(this.board, 0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    this.placed = [];
    if (!frame) return;
    const of = (side: string, zone: string, ...types: string[]): BgCard[] =>
      frame.cards.filter(c => c.side === side && c.zone === zone && (types.length === 0 || types.includes(c.type)))
        .sort((a, b) => a.position - b.position);

    const combat = frame.phase === 'Combat';
    this.row(combat ? of('O', 'PLAY', 'MINION') : of('B', 'PLAY'), 200, frame, progress);
    this.row([...of('L', 'PLAY', 'MINION'), ...of('P', 'PLAY', 'MINION')], 450, frame, progress);
    this.row(of('L', 'HAND'), 760, frame, progress, 0.7);
    const top = of(combat ? 'O' : 'B', 'PLAY', 'HERO')[0];
    if (top) this.card(top, W / 2 - CARD_W / 2, 20, CARD_W, CARD_H, frame, progress);
    const hero = of('L', 'PLAY', 'HERO')[0];
    if (hero) this.card(hero, W / 2 - CARD_W / 2, 620, CARD_W, CARD_H * 0.85, frame, progress);

    frame.leaderboard.forEach((leader, i) => {
      ctx.fillStyle = leader.local ? '#d9ab49' : leader.dead ? '#3a2a20' : '#5b4331';
      ctx.fillRect(16, 60 + i * 64, 150, 56);
      ctx.fillStyle = '#f5e7c6';
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.fillText(`${leader.place} · ${leader.health}`, 28, 96 + i * 64);
    });

    if (frame.choice) this.choice(frame);

    ctx.fillStyle = '#f5e7c6';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(`STUB · ${frame.index + 1}/${this.stepCount} · ${frame.kind} · ${frame.phase} ${frame.turn}`, 200, 40);
    if (!combat) ctx.fillText(`${frame.gold}/${frame.maxGold} · ${frame.tier}`, W - 220, 40);
    if (progress < 1) {
      ctx.fillStyle = '#f1d27e';
      ctx.fillRect(0, H - 6, W * progress, 6);
    }

    if (this.marks && progress >= 1) this.drawMarks(frame);
  }

  private row(cards: readonly BgCard[], y: number, frame: BgFrame, progress: number, size = 1): void {
    const w = CARD_W * size;
    const gap = 16 * size;
    const start = W / 2 - (cards.length * (w + gap) - gap) / 2;
    cards.forEach((card, i) => { this.card(card, start + i * (w + gap), y, w, CARD_H * size, frame, progress); });
  }

  private card(card: BgCard, x: number, y: number, w: number, h: number, frame: BgFrame, progress: number): void {
    const { ctx } = this;
    let dx = 0;
    let dy = 0;
    if (progress < 1 && frame.kind === 'Attack' && frame.actor?.id === card.id && frame.target) {
      // A lunge towards the target's row and back.
      dy = (frame.target.side === card.side ? 0 : card.side === 'L' || card.side === 'P' ? -1 : 1) * 160 * Math.sin(progress * Math.PI);
    } else if (progress < 1 && frame.actor?.id === card.id) {
      dx = 6 * Math.sin(progress * Math.PI * 6);
    }

    const px = x + dx;
    const py = y + dy;
    ctx.globalAlpha = card.dying ? Math.max(0.25, 1 - progress * 0.75) : 1;
    ctx.fillStyle = '#21160e';
    ctx.fillRect(px, py, w, h);
    const art = this.artOf(card.cardId);
    if (art) ctx.drawImage(art, px + 4, py + 4, w - 8, h - 8);
    else {
      ctx.fillStyle = '#f5e7c6';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(card.cardId, px + 6, py + h / 2, w - 12);
    }

    ctx.lineWidth = card.taunt ? 8 : 4;
    ctx.strokeStyle = card.golden ? '#f1d27e' : card.divineShield ? '#fff6a8' : '#8a6a4a';
    ctx.strokeRect(px, py, w, h);
    if (card.type === 'MINION' || card.type === 'HERO') {
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillStyle = '#000000';
      if (card.type === 'MINION') {
        ctx.fillRect(px - 6, py + h - 30, 34, 30);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(card.attack), px, py + h - 8);
      }

      ctx.fillStyle = '#000000';
      ctx.fillRect(px + w - 28, py + h - 30, 34, 30);
      ctx.fillStyle = card.damaged ? '#ff5a4c' : '#ffffff';
      ctx.fillText(String(card.health), px + w - 22, py + h - 8);
    }

    if (card.side === 'P') {
      ctx.fillStyle = '#6fb8f2';
      ctx.fillRect(px, py, 24, 24);
    }

    ctx.globalAlpha = 1;
    this.placed.push({ card, x: px, y: py, w, h });
  }

  private choice(frame: BgFrame): void {
    const { ctx } = this;
    const options = frame.choice?.options ?? [];
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, W, H);
    const w = 200;
    const start = W / 2 - (options.length * (w + 24) - 24) / 2;
    options.forEach((cardId, i) => {
      const x = start + i * (w + 24);
      ctx.fillStyle = '#21160e';
      ctx.fillRect(x, 300, w, 280);
      const art = this.artOf(cardId);
      if (art) ctx.drawImage(art, x + 6, 306, w - 12, w - 12);
      ctx.lineWidth = 4;
      ctx.strokeStyle = frame.choice?.picked.includes(cardId) ? '#f1d27e' : '#8a6a4a';
      ctx.strokeRect(x, 300, w, 280);
      this.placed.push({ card: { ...emptyCard, cardId }, x, y: 300, w, h: 280 });
    });
  }

  private drawMarks(frame: BgFrame): void {
    const { ctx } = this;
    const at = (id: number | undefined): Placed | undefined => (id === undefined ? undefined : this.placed.find(p => p.card.id === id));
    const actor = at(frame.actor?.id);
    const target = at(frame.target?.id);
    ctx.lineWidth = 6;
    if (actor) {
      ctx.strokeStyle = '#f1d27e';
      ctx.strokeRect(actor.x - 6, actor.y - 6, actor.w + 12, actor.h + 12);
    }

    if (target) {
      ctx.strokeStyle = '#ff5a4c';
      ctx.strokeRect(target.x - 6, target.y - 6, target.w + 12, target.h + 12);
    }

    if (actor && target && actor !== target) {
      ctx.beginPath();
      ctx.moveTo(actor.x + actor.w / 2, actor.y + actor.h / 2);
      ctx.lineTo(target.x + target.w / 2, target.y + target.h / 2);
      ctx.stroke();
    }
  }
}

const emptyCard: BgCard = {
  id: 0, side: 'L', zone: 'CHOICE', position: 0, cardId: '', type: 'CHOICE', attack: 0, health: 0, damaged: false,
  armor: 0, golden: false, taunt: false, divineShield: false, reborn: false, venomous: false, poisonous: false,
  windfury: false, megaWindfury: false, stealth: false, frozen: false, tier: 0, dying: false,
};
