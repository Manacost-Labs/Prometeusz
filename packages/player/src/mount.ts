import './player.css';
import './ui/mobile.css';
import { texts } from './i18n/index.ts';
import type { Source } from './load/source.ts';
import { createPlayer, type PlayerHandle } from './player/player.ts';
import { createScene } from './scene/index.ts';
import { DownloadMeter } from './shell/meter.ts';
import { ViewerSettings } from './shell/settings.ts';

// The contract «mountReplayPlayer» (P4 → P6): the player in an element. Opens on the first step, paused. The gear
// holds the viewer's picture quality and animation (kept in the browser, src/shell/settings.ts).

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
  const lang = options.lang ?? 'ru';
  const viewer = new ViewerSettings(element.ownerDocument.defaultView);
  viewer.mark(element);
  const meter = new DownloadMeter();
  const handle = createPlayer(element, {
    source: options.source,
    assetsBase: options.assetsBase ?? DEFAULT_ASSETS_BASE,
    cardImageBase: options.cardImageBase ?? DEFAULT_CARD_IMAGE_BASE,
    lang,
    autoplay: options.autoplay ?? false,
    createScene,
    fetch: meter.wrap((url, init) => fetch(url, init)),
    onState: state => { if (state === 'loading') meter.reset(); },
    shell: { ...viewer.shell(), loading: card => { meter.show(card, texts(lang)); } },
  });
  return {
    ...handle,
    destroy: () => {
      handle.destroy();
      viewer.dispose();
    },
  };
}
