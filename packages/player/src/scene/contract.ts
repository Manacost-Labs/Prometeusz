import type { BgReplay } from '@hearthpulse/hpr';

// The contract «Сцена» of TASK-2026-12-05-web-replay-player (edition 06.12): what @hearthpulse/scene (P4a) gives the
// player. Until the scene lands, `./stub.ts` implements it; `./index.ts` is the one place that switches.

export interface PackRef { baseUrl: string; manifest: unknown /* manifest.json of the pack */ }

export interface SceneOptions {
  pack: PackRef;
  replay: BgReplay;
  lang: 'ru' | 'en';
  reducedMotion: boolean;
  marks: boolean;
  /** The pack's cards.json, already loaded by the player: the scene does not fetch it again. */
  cards?: unknown;
}

export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error';

/** The card under a point and its outline, in CSS px of the canvas. */
export interface CardSpot { cardId: string; left: number; top: number; width: number; height: number }

export interface ReplayScene {
  readonly stepCount: number;
  /** Ms at ×1; 0 for a step without animation. */
  durationOf(step: number): number;
  /** Resolves when the step's animation has ended. */
  show(step: number, o: { animate: boolean; speed: 1 | 2 | 4 }): Promise<void>;
  setMarks(on: boolean): void;
  /** A 16:9 scene with its margins inside. */
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  on(event: SceneEvent, cb: (detail: string) => void): () => void;
  cardAt(cssX: number, cssY: number): CardSpot | null;
  /** prefers-reduced-motion changed while the player runs. */
  setReducedMotion(on: boolean): void;
  dispose(): void;
}

/** `createScene` rejects with it when the pack could not be read. */
export class PackError extends Error {
  override readonly name = 'PackError';
}

export type CreateScene = (canvas: HTMLCanvasElement, o: SceneOptions) => Promise<ReplayScene>;
