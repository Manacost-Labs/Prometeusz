// The scene's pictures as ImageBitmaps, decoded in a worker (P4g, R6 finding 2): on the main thread createImageBitmap's
// flip, un-premultiply and resize took 1.5-14 ms a picture at CPU x4, frames of 50-87 ms at step 374. The picture is
// fetched here, on the page (its HTTP cache, the test routes and DevTools throttling see it), and only decoded there.
// Without a worker, or once it fails (a policy refused it), the main thread decodes, as three's ImageBitmapLoader did.
import { fetchBlob } from './fetch.ts';

/** Rows bottom-up as three.js uploads a flipY image, alpha as stored, colours as stored (the client's gamma space). */
export const BITMAP_OPTIONS: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

interface Job { blob: Blob; options: ImageBitmapOptions; resolve: (b: ImageBitmap) => void; reject: (e: unknown) => void }
interface Reply { id: number; bitmap?: ImageBitmap; error?: string }

/** The worker's side of `Bitmaps`: what the scene's own file `decode.worker.ts` is, made by the bundler. */
export function decodeWorker(): Worker | null {
  if (typeof Worker !== 'function') return null;
  try {
    return new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export class Bitmaps {
  private worker: Worker | null;
  private next = 1;
  private readonly jobs = new Map<number, Job>();
  private closed = false;
  private readonly local: (blob: Blob, options: ImageBitmapOptions) => Promise<ImageBitmap>;

  constructor(worker: Worker | null, local = (blob: Blob, options: ImageBitmapOptions) => createImageBitmap(blob, options)) {
    this.worker = worker;
    this.local = local;
    worker?.addEventListener('message', (e: MessageEvent<Reply>) => {
      const job = this.jobs.get(e.data.id);
      if (!job) return;
      this.jobs.delete(e.data.id);
      if (e.data.bitmap) job.resolve(e.data.bitmap);
      else job.reject(new Error(e.data.error ?? 'decode failed'));
    });
    worker?.addEventListener('error', () => { this.fallBack(); });
    // A reply that cannot be read names no job: every waiting picture is decoded here instead.
    worker?.addEventListener('messageerror', () => { this.fallBack(); });
  }

  /** Whether pictures are decoded off the main thread now. */
  get offThread(): boolean {
    return this.worker !== null;
  }

  /** The picture at `url`; `width`: scaled to that width (the card renders, review P2c m8). */
  /** The picture at `url` (the scene's deadlines and queue, `fetchBlob`); `width`: scaled to that width (review P2c m8). */
  async load(url: string, width?: number): Promise<ImageBitmap> {
    const blob = await fetchBlob(url);
    return this.decode(blob, width ? { ...BITMAP_OPTIONS, resizeWidth: width, resizeQuality: 'high' } : BITMAP_OPTIONS);
  }

  decode(blob: Blob, options: ImageBitmapOptions): Promise<ImageBitmap> {
    if (this.closed) return Promise.reject(new Error('disposed'));
    const worker = this.worker;
    if (!worker) return this.local(blob, options);
    return new Promise<ImageBitmap>((resolve, reject) => {
      const id = this.next++;
      this.jobs.set(id, { blob, options, resolve, reject });
      worker.postMessage({ id, blob, options });
    });
  }

  /** The worker did not start or broke: its pictures and all after them are decoded here. */
  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const j of jobs) this.local(j.blob, j.options).then(j.resolve, j.reject);
  }

  dispose(): void {
    this.closed = true;
    this.worker?.terminate();
    this.worker = null;
    for (const j of this.jobs.values()) j.reject(new Error('disposed'));
    this.jobs.clear();
  }
}
