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
  /**
   * The pack's cards.json as the player loaded it: the scene does not fetch it again. `null`: the player could not
   * load it; the scene does not try either and draws without card names. The player always passes one of the two.
   */
  cards?: CardsJson | null;
  /** Words the scene draws, from the player's i18n: the Duos partner's mark (`Player.Scene.Partner`). */
  strings?: { partner?: string };
}

interface CardEntry { attack: number; health: number; golden: string | null; mechanics: string[]; name?: { ru?: string; en?: string } }

/** The pack's cards.json: card data by card id (docs/assets.md). */
export type CardsJson = Readonly<Record<string, CardEntry | undefined>>;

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
