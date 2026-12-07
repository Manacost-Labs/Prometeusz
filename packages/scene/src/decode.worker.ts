// Decodes the scene's pictures into ImageBitmaps (bitmaps.ts): createImageBitmap flips, un-premultiplies and resizes
// on the thread that calls it, so here and not on the page's main thread (R6 finding 2). The bitmap is handed back
// without a copy.
interface Job { id: number; blob: Blob; options: ImageBitmapOptions }

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  const { id, blob, options } = e.data;
  createImageBitmap(blob, options).then(
    (bitmap) => { scope.postMessage({ id, bitmap }, [bitmap]); },
    (error: unknown) => { scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }); },
  );
};
