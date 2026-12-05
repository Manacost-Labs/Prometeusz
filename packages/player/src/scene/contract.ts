import type { BgReplay } from '@hearthpulse/hpr';

// The contract «Сцена» of TASK-2026-12-05-web-replay-player: what @hearthpulse/scene (P4a) gives the player. Changed only
// through the coordinator. Until the scene lands, `./stub.ts` implements it (see `./index.ts`).

export interface PackRef { baseUrl: string; manifest: unknown /* manifest.json of the pack */ }

export interface SceneOptions { pack: PackRef; replay: BgReplay; lang: 'ru' | 'en'; reducedMotion: boolean; marks: boolean }

export type SceneEvent = 'missing-art' | 'webgl-lost' | 'pack-error';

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
  dispose(): void;
}

export type CreateScene = (canvas: HTMLCanvasElement, o: SceneOptions) => Promise<ReplayScene>;

/**
 * Not in the contract yet, proposed to the coordinator (handover P4b): the card under a point of the canvas (CSS px),
 * with its outline on screen, for the hover preview. The player looks for it and shows no preview without it.
 */
export interface ScenePick { cardId: string; left: number; top: number; width: number; height: number }

export interface PickableScene extends ReplayScene {
  cardAt(x: number, y: number): ScenePick | null;
}

export function canPick(scene: ReplayScene): scene is PickableScene {
  return typeof (scene as Partial<PickableScene>).cardAt === 'function';
}
