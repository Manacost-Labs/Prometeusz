import type { Lang } from '../i18n/index.ts';
import { readMotion, readQuality, writeMotion, writeQuality, type KeyValue, type MotionChoice, type Quality } from '../storage.ts';

// The viewer's own settings, kept in the browser and shared by every player of the page (a language switch makes the
// player again): how sharp the board is drawn and whether it animates. The player reads them through `PlayerShell`.

/** What the player asks of `prefers-reduced-motion`: the system's query, or the viewer's choice over it. */
export interface MotionQuery {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: (e: { matches: boolean }) => void): void;
  removeEventListener(type: 'change', listener: (e: { matches: boolean }) => void): void;
}

/** The gear of the panel: the viewer's settings and what the page around the player allows. */
export interface PanelSettings {
  readonly viewer: ViewerSettings;
  /** The language and its switch; absent where the host decides it (the app's embed). */
  readonly lang?: { readonly value: Lang; set(lang: Lang): void };
  /** The address that opens this replay at `step`; absent where the replay has none to share (a file, the app). */
  readonly share?: (step: number) => string;
  /** Another replay (a page of its own): the file picker. */
  readonly open?: () => void;
}

/** What a page gives its player (`PlayerConfig.shell`). Every part is optional: without it the player is as before. */
export interface PlayerShell {
  readonly motion?: MotionQuery;
  /** The scene's quality tier (`auto`, `high`, `low`). */
  quality?(): Quality;
  /** The scene's pixel ratio from the device's (`scene.resize`). */
  pixelRatio?(device: number): number;
  /** Calls `listener` when `pixelRatio` or `quality` answers otherwise; returns its removal. */
  onDisplay?(listener: () => void): () => void;
  readonly panel?: PanelSettings;
  /** The loading card as it appears: the page may add a line of its own to it (the bytes received so far). */
  loading?(card: HTMLElement): void;
}

/** The scene's pixel ratio: the device's up to 2; high draws at least 1.5 (sharper names and stats); low at 1. */
export function pixelRatioOf(quality: Quality, device: number): number {
  const ratio = Number.isFinite(device) && device > 0 ? device : 1;
  switch (quality) {
    case 'auto': return Math.min(2, ratio);
    case 'high': return Math.min(2, Math.max(1.5, ratio));
    case 'low': return 1;
  }
}

/** Reduced motion: the system's answer unless the viewer chose. */
export function reducedOf(choice: MotionChoice, system: boolean): boolean {
  return choice === 'auto' ? system : choice === 'reduce';
}

type MotionListener = (e: { matches: boolean }) => void;

export class ViewerSettings {
  private qualityNow: Quality;
  private motionNow: MotionChoice;
  private readonly system: MediaQueryList | undefined;
  private readonly kv: KeyValue | undefined;
  private readonly motionListeners = new Set<MotionListener>();
  private readonly displayListeners = new Set<() => void>();
  private readonly marked = new Set<HTMLElement>();
  /** `prefers-reduced-motion` as the player asks it: the system's, with the viewer's choice over it. */
  readonly motionQuery: MotionQuery;

  /** `kv`: the store (tests pass a fake); default the page's localStorage. */
  constructor(win: Pick<Window, 'matchMedia'> | null | undefined, kv?: KeyValue) {
    this.kv = kv;
    this.qualityNow = kv ? readQuality(kv) : readQuality();
    this.motionNow = kv ? readMotion(kv) : readMotion();
    this.system = typeof win?.matchMedia === 'function' ? win.matchMedia('(prefers-reduced-motion: reduce)') : undefined;
    this.system?.addEventListener('change', this.onSystem);
    const listeners = this.motionListeners;
    const reduced = (): boolean => this.reduced;
    this.motionQuery = {
      get matches() { return reduced(); },
      addEventListener: (_type, listener) => { listeners.add(listener); },
      removeEventListener: (_type, listener) => { listeners.delete(listener); },
    };
  }

  get quality(): Quality {
    return this.qualityNow;
  }

  get motion(): MotionChoice {
    return this.motionNow;
  }

  /** Whether the board animates less now. */
  get reduced(): boolean {
    return reducedOf(this.motionNow, this.system?.matches ?? false);
  }

  pixelRatio(device: number): number {
    return pixelRatioOf(this.qualityNow, device);
  }

  setQuality(quality: Quality): void {
    if (quality === this.qualityNow) return;
    this.qualityNow = quality;
    if (this.kv) writeQuality(quality, this.kv);
    else writeQuality(quality);
    for (const listener of [...this.displayListeners]) listener();
  }

  setMotion(motion: MotionChoice): void {
    if (motion === this.motionNow) return;
    const before = this.reduced;
    this.motionNow = motion;
    if (this.kv) writeMotion(motion, this.kv);
    else writeMotion(motion);
    for (const element of this.marked) element.dataset['hpMotion'] = motion;
    if (this.reduced !== before) this.tellMotion();
  }

  onDisplay(listener: () => void): () => void {
    this.displayListeners.add(listener);
    return () => { this.displayListeners.delete(listener); };
  }

  /** `data-hp-motion` on `element` (the player's host): the shell's CSS calms its own animations under "reduce". */
  mark(element: HTMLElement): void {
    this.marked.add(element);
    element.dataset['hpMotion'] = this.motionNow;
  }

  /** The player's part of these settings, with the page's own (`lang`, `share`, `open`). */
  shell(page: Omit<PanelSettings, 'viewer'> = {}): PlayerShell {
    return {
      motion: this.motionQuery,
      quality: () => this.qualityNow,
      pixelRatio: device => this.pixelRatio(device),
      onDisplay: listener => this.onDisplay(listener),
      panel: { viewer: this, ...page },
    };
  }

  dispose(): void {
    this.system?.removeEventListener('change', this.onSystem);
    this.motionListeners.clear();
    this.displayListeners.clear();
    this.marked.clear();
  }

  private tellMotion(): void {
    const event = { matches: this.reduced };
    for (const listener of [...this.motionListeners]) listener(event);
  }

  /** The system's preference matters only while the viewer leaves it to the system. */
  private readonly onSystem = (): void => {
    if (this.motionNow === 'auto') this.tellMotion();
  };
}
