// A replay file from the viewer's computer, for a page of its own (app.html opened in a browser tab): a file dropped
// anywhere on the window, or one picked in the system's dialog. The file is read in the page: nothing is uploaded.

/** The replay among dropped files: the first `.hpr`, else the first file (the player says what is wrong with it). */
export function replayFile(files: readonly File[]): File | undefined {
  return files.find(file => file.name.toLowerCase().endsWith('.hpr')) ?? files[0];
}

/** A hidden file input for `.hpr`; `click()` opens the system's dialog. Put it in the page. */
export function filePicker(doc: Document, open: (file: File) => void): HTMLInputElement {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = '.hpr';
  input.hidden = true;
  input.tabIndex = -1;
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    // Cleared, so the same file picked again opens again.
    input.value = '';
    if (file) open(file);
  });
  return input;
}

/**
 * Files dragged over the window show `overlay` ("drop the file to open the replay"); a drop opens the replay. Only a
 * drag that carries files counts: a dragged selection or link passes. Returns the removal of the listeners.
 */
export function watchFileDrops(win: Window, overlay: HTMLElement, open: (file: File) => void): () => void {
  let depth = 0;
  const carriesFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
  const show = (on: boolean): void => { overlay.hidden = !on; };
  const enter = (e: DragEvent): void => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    depth++;
    show(true);
  };
  const over = (e: DragEvent): void => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };
  const leave = (e: DragEvent): void => {
    if (!carriesFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) show(false);
  };
  const drop = (e: DragEvent): void => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    depth = 0;
    show(false);
    const file = replayFile([...(e.dataTransfer?.files ?? [])]);
    if (file) open(file);
  };
  win.addEventListener('dragenter', enter);
  win.addEventListener('dragover', over);
  win.addEventListener('dragleave', leave);
  win.addEventListener('drop', drop);
  return () => {
    win.removeEventListener('dragenter', enter);
    win.removeEventListener('dragover', over);
    win.removeEventListener('dragleave', leave);
    win.removeEventListener('drop', drop);
  };
}
