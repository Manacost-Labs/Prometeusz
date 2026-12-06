import './player.css';
import type { Source } from './load/source.ts';
import { createPlayer, type PlayerHandle } from './player/player.ts';
import { createScene } from './scene/index.ts';

// The contract «mountReplayPlayer» (P4 → P6): the player in an element. Opens on the first step, paused.

export interface PlayerOptions {
  source: Source;
  /** Default '/replay-assets/'. */
  assetsBase?: string;
  /** Default 'https://cdn.hearthpulse.net/api/card-image/'. */
  cardImageBase?: string;
  /** Default 'ru'. */
  lang?: 'ru' | 'en';
  /** Default false: the player waits for Play. */
  autoplay?: boolean;
}

export type { PlayerHandle, Source };

export const DEFAULT_ASSETS_BASE = '/replay-assets/';
export const DEFAULT_CARD_IMAGE_BASE = 'https://cdn.hearthpulse.net/api/card-image/';

/** `seek` takes a step index from 0, as `frame.index`. */
export function mountReplayPlayer(element: HTMLElement, options: PlayerOptions): PlayerHandle {
  return createPlayer(element, {
    source: options.source,
    assetsBase: options.assetsBase ?? DEFAULT_ASSETS_BASE,
    cardImageBase: options.cardImageBase ?? DEFAULT_CARD_IMAGE_BASE,
    lang: options.lang ?? 'ru',
    autoplay: options.autoplay ?? false,
    createScene,
    fetch: (url, init) => fetch(url, init),
  });
}
