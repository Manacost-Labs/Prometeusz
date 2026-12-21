import type { Texts } from '../i18n/index.ts';

// What the loading card says beside its stage: the bytes of the replay and the pack received so far, counted as they
// arrive through the player's `fetch` ("12,4 MB downloaded"), so a slow link shows that it moves.

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** "512 KB", "12.4 MB" in the language of `t`. */
export function sizeText(t: Texts, bytes: number): string {
  if (bytes < 1024 * 1024) return t.t('Player.Load.Kb', Math.max(1, Math.round(bytes / 1024)));
  const mb = new Intl.NumberFormat(t.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytes / (1024 * 1024));
  return t.t('Player.Load.Mb', mb);
}

/** The card's line is redrawn at most this often (ms). */
const REDRAW_MS = 150;

export class DownloadMeter {
  private received = 0;
  private readonly listeners = new Set<() => void>();

  /** Bytes received since the last `reset`. */
  get loaded(): number {
    return this.received;
  }

  /** A new load begins (the player's state `loading`). */
  reset(): void {
    this.received = 0;
    this.tell();
  }

  /**
   * `fetcher`, its responses' bodies counted as they are read. The response keeps its status and headers, and a
   * reader that cancels its body still cancels the download. A response without a body to read is as it came.
   */
  wrap(fetcher: Fetcher): Fetcher {
    return async (url, init) => {
      const response = await fetcher(url, init);
      if (!response.ok || response.status === 204 || !response.body || typeof TransformStream !== 'function') return response;
      const counting = new TransformStream<Uint8Array, Uint8Array>({
        transform: (chunk, controller) => {
          this.received += chunk.byteLength;
          this.tell();
          controller.enqueue(chunk);
        },
      });
      return new Response(response.body.pipeThrough(counting), {
        status: response.status, statusText: response.statusText, headers: response.headers,
      });
    };
  }

  /** The bytes so far as a line of the loading `card`, while the card is on the page. */
  show(card: HTMLElement, t: Texts): void {
    const line = card.ownerDocument.createElement('p');
    line.className = 'hp-card__detail';
    // The progress bar speaks for the loading; the count changes too often to be read out.
    line.setAttribute('aria-hidden', 'true');
    card.append(line);
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const draw = (): void => {
      timer = undefined;
      last = performance.now();
      line.textContent = this.received > 0 ? t.t('Player.Load.Done', sizeText(t, this.received)) : '';
    };
    const listener = (): void => {
      if (!card.isConnected) {
        clearTimeout(timer);
        this.listeners.delete(listener);
        return;
      }
      if (timer !== undefined) return;
      timer = setTimeout(draw, Math.max(0, REDRAW_MS - (performance.now() - last)));
    };
    this.listeners.add(listener);
    draw();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
