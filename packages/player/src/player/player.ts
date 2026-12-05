import type { BgFrame } from '@hearthpulse/hpr';
import { texts, type Lang, type TextKey, type Texts } from '../i18n/index.ts';
import { loadCardNames, loadPack } from '../load/pack.ts';
import { loadReplay, type ErrorKind, type Fetch, type Loaded, type LoadedReplay, type ReplaySource } from '../load/source.ts';
import { canPick, type CreateScene, type PackRef, type ReplayScene } from '../scene/contract.ts';
import { readSpeed, writeSpeed } from '../storage.ts';
import { captionOf, nameResolver, type Caption, type NameOf } from '../ui/caption.ts';
import { Panel, type LayoutMode } from '../ui/controls.ts';
import { icon, mdiAlertOutline, mdiClose, mdiFileUploadOutline } from '../ui/icons.ts';
import { commandOf, isTextField, type Command } from '../ui/keys.ts';
import { HoverPreview } from '../ui/preview.ts';
import { segmentsOf, segmentTarget, type Segment } from '../ui/segments.ts';
import { errorCard, errorView, stateCard, type ErrorAction } from '../ui/states.ts';
import { Playback, realClock, type PlaybackState } from './playback.ts';
import { faster, slower, type Speed } from './speed.ts';

// One player in one element: loads the replay and the pack, shows the loading, error and empty states (AC13), and
// once the scene is up drives it with the panel, the timeline and the keyboard (AC12).

export interface PlayerConfig {
  /** Null on the dev page before a file is chosen: the empty state. */
  source: ReplaySource | null;
  assetsBase: string;
  cardImageBase: string;
  lang: Lang;
  autoplay: boolean;
  /** The step to open on (the dev page keeps it across a language switch); 0 by default. */
  startStep?: number;
  /** The dev page's file picker: file errors offer another file, the empty state picks one. */
  pickFile?: () => void;
  createScene: CreateScene;
  fetch: Fetch;
}

export interface PlayerHandle {
  play(): void;
  pause(): void;
  seek(step: number): void;
  setSpeed(speed: Speed): void;
  destroy(): void;
}

type State = 'empty' | 'loading' | 'ready' | 'error';

/** Before this the loading card stays hidden, so a fast load does not flash it. */
const LOADING_DELAY_MS = 160;

export function createPlayer(element: HTMLElement, config: PlayerConfig): PlayerHandle {
  const player = new Player(element, config);
  return {
    play: () => { player.playback?.play(); },
    pause: () => { player.playback?.pause(); },
    seek: step => { player.playback?.seek(step); },
    setSpeed: speed => { player.playback?.setSpeed(speed); },
    destroy: () => { player.destroy(); },
  };
}

class Player {
  playback: Playback | undefined;
  private readonly doc: Document;
  private readonly t: Texts;
  private readonly root: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly frameBox: HTMLElement;
  private canvas: HTMLCanvasElement;
  private readonly banner: HTMLElement;
  private readonly cover: HTMLElement;
  private readonly alert: HTMLElement;
  private readonly panelHost: HTMLElement;
  private readonly live: HTMLElement;
  private readonly flow: boolean;
  private readonly motion: MediaQueryList | undefined;
  private readonly observer: ResizeObserver;
  private state: State = 'loading';
  private mode: LayoutMode = 'wide';
  private replayTask: Promise<Loaded<LoadedReplay>> | undefined;
  private packTask: Promise<Loaded<PackRef>> | undefined;
  private namesTask: Promise<Record<string, string>> | undefined;
  private loadRun = 0;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private scene: ReplayScene | undefined;
  private panel: Panel | undefined;
  private preview: HoverPreview | undefined;
  private unsubscribe: (() => void)[] = [];
  private frames: BgFrame[] = [];
  private segments: Segment[] = [];
  private names: NameOf;
  private reduced: boolean;
  private marks: boolean;
  private marksChosen = false;
  private shownStep = -1;
  private announced = '';
  private scrub: { resume: boolean; step: number; frame: number } | undefined;
  private spaceDown = false;
  private readonly config: PlayerConfig;

  constructor(element: HTMLElement, config: PlayerConfig) {
    this.config = config;
    this.doc = element.ownerDocument;
    this.t = texts(config.lang);
    this.names = nameResolver(this.t, {}, {});
    this.motion = this.doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.motion?.matches ?? false;
    // Step marks: off by default to keep the board as in the game, on under reduced motion (coordinator, 05.12).
    this.marks = this.reduced;
    // Without a height of its own the element gets a 16:9 board at its width; with one the board fits inside.
    this.flow = element.clientHeight === 0;

    const doc = this.doc;
    this.root = doc.createElement('div');
    this.root.className = 'hp-player';
    this.root.lang = config.lang;
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', this.t.t('Player.Name'));
    this.root.dataset['flow'] = String(this.flow);

    this.stage = doc.createElement('div');
    this.stage.className = 'hp-stage';
    this.frameBox = doc.createElement('div');
    this.frameBox.className = 'hp-frame';
    this.canvas = newCanvas(doc);
    this.banner = doc.createElement('div');
    this.banner.className = 'hp-banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');
    this.cover = doc.createElement('div');
    this.cover.className = 'hp-cover';
    this.alert = doc.createElement('div');
    this.alert.className = 'hp-alert';
    this.alert.setAttribute('role', 'alert');
    this.frameBox.append(this.canvas, this.banner);
    this.stage.append(this.frameBox, this.cover, this.alert);

    this.panelHost = doc.createElement('div');
    this.panelHost.className = 'hp-panel-host';
    const footer = doc.createElement('footer');
    footer.className = 'hp-footer';
    footer.textContent = this.t.t('Player.Attribution');
    this.live = doc.createElement('p');
    this.live.className = 'hp-live';
    this.live.setAttribute('aria-live', 'polite');
    this.root.append(this.stage, this.panelHost, footer, this.live);
    element.append(this.root);

    // A click on the board only brings the keys to the player (in an iframe they go nowhere otherwise).
    this.stage.addEventListener('pointerdown', this.onStagePointer);
    doc.addEventListener('keydown', this.onKeyDown, true);
    doc.addEventListener('keyup', this.onKeyUp, true);
    this.motion?.addEventListener('change', this.onMotion);
    this.observer = new ResizeObserver(() => { this.layout(); });
    this.observer.observe(this.root);
    this.observer.observe(this.stage);
    this.layout();

    if (config.source) void this.load(config.source);
    else this.showEmpty();
  }

  destroy(): void {
    this.loadRun++;
    clearTimeout(this.loadingTimer);
    this.teardownScene();
    this.observer.disconnect();
    this.stage.removeEventListener('pointerdown', this.onStagePointer);
    this.doc.removeEventListener('keydown', this.onKeyDown, true);
    this.doc.removeEventListener('keyup', this.onKeyUp, true);
    this.motion?.removeEventListener('change', this.onMotion);
    this.root.remove();
  }

  private setState(state: State, error?: ErrorKind): void {
    this.state = state;
    this.root.dataset['state'] = state;
    if (error) this.root.dataset['error'] = error;
    else delete this.root.dataset['error'];
  }

  private showEmpty(): void {
    this.setState('empty');
    const pick = this.config.pickFile;
    this.cover.replaceChildren(stateCard(this.doc, {
      icon: mdiFileUploadOutline,
      title: this.t.t('Player.Dev.Empty.Title'),
      body: this.t.t('Player.Dev.Empty.Body'),
      ...(pick && { actions: [{ text: this.t.t('Player.Action.PickFile'), run: pick }] }),
    }));
  }

  /** Replay and pack load side by side; Try again repeats only what failed. */
  private async load(source: ReplaySource): Promise<void> {
    const run = ++this.loadRun;
    this.setState('loading');
    this.alert.replaceChildren();
    this.cover.replaceChildren();
    clearTimeout(this.loadingTimer);
    this.loadingTimer = setTimeout(() => { this.showLoading('Player.State.Loading', 0.15); }, LOADING_DELAY_MS);
    const { fetch } = this.config;
    this.replayTask ??= loadReplay(source, fetch);
    this.packTask ??= loadPack(this.config.assetsBase, fetch);

    const replay = await this.replayTask;
    if (run !== this.loadRun) return;
    if (!replay.ok) {
      this.replayTask = undefined;
      this.fail(replay.error);
      return;
    }

    this.updateLoading('Player.State.LoadingAssets', 0.45);
    const pack = await this.packTask;
    if (run !== this.loadRun) return;
    if (!pack.ok) {
      this.packTask = undefined;
      this.fail('assets');
      return;
    }

    if (!hasWebGl(this.doc)) {
      this.fail('webgl');
      return;
    }

    this.updateLoading('Player.State.LoadingAssets', 0.7);
    this.namesTask ??= loadCardNames(pack.value, this.config.lang, fetch);
    let scene: ReplayScene;
    try {
      scene = await this.config.createScene(this.canvas, {
        pack: pack.value, replay: replay.value.replay, lang: this.config.lang, reducedMotion: this.reduced,
        marks: this.effectiveMarks(false),
      });
    } catch (error) {
      if (run !== this.loadRun) return;
      // A pack the scene could not read: an Error named PackError (proposed to the coordinator, handover P4b).
      const packError = error instanceof Error && error.name === 'PackError';
      if (packError) this.packTask = undefined;
      this.fail(packError ? 'assets' : 'unknown');
      return;
    }

    const names = await this.namesTask;
    if (run !== this.loadRun) {
      scene.dispose();
      return;
    }

    this.ready(scene, replay.value, names);
  }

  private ready(scene: ReplayScene, loaded: LoadedReplay, packNames: Record<string, string>): void {
    clearTimeout(this.loadingTimer);
    this.scene = scene;
    this.frames = loaded.replay.steps.map(s => s.frame);
    this.names = nameResolver(this.t, packNames, loaded.siteNames);
    this.segments = segmentsOf(this.frames, this.t, this.names);
    this.panel = new Panel(this.doc, this.segments, this.frames.length, this.t, {
      toggle: () => { this.run('toggle', false); },
      back: () => { this.run('back', false); },
      forward: () => { this.run('forward', false); },
      segmentBack: () => { this.run('segment-back', false); },
      segmentForward: () => { this.run('segment-forward', false); },
      speed: speed => { this.playback?.setSpeed(speed); },
      marks: on => {
        this.marks = on;
        this.marksChosen = true;
        this.applyMarks();
        this.render();
      },
      scrub: step => { this.onScrub(step); },
      commit: (step, dragged) => { this.onCommit(step, dragged); },
    });
    this.panelHost.replaceChildren(this.panel.element);
    this.unsubscribe.push(
      scene.on('pack-error', () => {
        this.packTask = undefined;
        this.fail('assets');
      }),
      scene.on('webgl-lost', () => { this.fail('webgl'); }),
    );
    if (canPick(scene)) this.preview = new HoverPreview(this.doc, this.root, this.canvas, scene, this.config.cardImageBase);
    if (loaded.replay.truncated) this.showBanner();

    this.cover.replaceChildren();
    this.setState('ready');
    this.playback = new Playback(scene, realClock, readSpeed(), this.reduced, state => { this.onPlayback(state); });
    this.layout();
    this.playback.seek(this.config.startStep ?? 0);
    if (this.config.autoplay) this.playback.play();
  }

  private fail(error: ErrorKind): void {
    clearTimeout(this.loadingTimer);
    this.teardownScene();
    this.setState('error', error);
    this.cover.replaceChildren();
    this.alert.replaceChildren(errorCard(this.doc, errorView(error, this.config.pickFile !== undefined), this.t,
      action => { this.onErrorAction(action); }));
    this.layout();
  }

  private onErrorAction(action: ErrorAction): void {
    switch (action) {
      case 'retry':
        if (this.config.source) void this.load(this.config.source);
        break;
      case 'reload':
        this.doc.defaultView?.location.reload();
        break;
      case 'pick-other':
        this.config.pickFile?.();
        break;
    }
  }

  private teardownScene(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.playback?.dispose();
    this.playback = undefined;
    this.preview?.dispose();
    this.preview = undefined;
    this.panel?.dispose();
    this.panel = undefined;
    this.panelHost.replaceChildren();
    if (this.scene) {
      this.scene.dispose();
      // A disposed scene may leave its WebGL context lost: the next scene gets a canvas of its own.
      const canvas = newCanvas(this.doc);
      canvas.style.cssText = this.canvas.style.cssText;
      this.canvas.replaceWith(canvas);
      this.canvas = canvas;
    }

    this.scene = undefined;
    this.banner.hidden = true;
    this.shownStep = -1;
  }

  private showLoading(key: TextKey, progress: number): void {
    const card = stateCard(this.doc, { title: this.t.t(key) });
    card.classList.add('hp-card--loading');
    const bar = this.doc.createElement('div');
    bar.className = 'hp-progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', this.t.t(key));
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const fill = this.doc.createElement('div');
    fill.className = 'hp-progress__fill';
    bar.append(fill);
    card.append(bar);
    this.cover.replaceChildren(card);
    this.setProgress(progress);
  }

  private updateLoading(key: TextKey, progress: number): void {
    const title = this.cover.querySelector('.hp-card__title');
    if (!title) return;
    title.textContent = this.t.t(key);
    this.cover.querySelector('.hp-progress')?.setAttribute('aria-label', this.t.t(key));
    this.setProgress(progress);
  }

  private setProgress(progress: number): void {
    const bar = this.cover.querySelector<HTMLElement>('.hp-progress');
    bar?.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    const fill = bar?.querySelector<HTMLElement>('.hp-progress__fill');
    if (fill) fill.style.width = `${progress * 100}%`;
  }

  private showBanner(): void {
    const text = this.doc.createElement('span');
    text.textContent = this.t.t('Player.Banner.Truncated');
    const close = this.doc.createElement('button');
    close.type = 'button';
    close.className = 'hp-banner__close';
    close.setAttribute('aria-label', this.t.t('Player.Banner.Close'));
    close.title = this.t.t('Player.Banner.Close');
    close.append(icon(this.doc, mdiClose, 16));
    close.addEventListener('click', () => {
      this.banner.hidden = true;
      this.root.focus({ preventScroll: true });
    });
    this.banner.replaceChildren(icon(this.doc, mdiAlertOutline, 16, 'hp-banner__icon'), text, close);
    this.banner.hidden = false;
  }

  /** The layout mode by the player's own width, and the largest 16:9 board that fits (design.md §Р3). */
  private layout(): void {
    const width = this.root.clientWidth;
    const mode: LayoutMode = width >= 1024 ? 'wide' : width >= 640 ? 'compact' : 'narrow';
    if (mode !== this.mode || this.root.dataset['mode'] !== mode) {
      this.mode = mode;
      this.root.dataset['mode'] = mode;
      this.render();
    }

    const stageWidth = this.stage.clientWidth;
    if (this.flow) this.stage.style.height = `${Math.round((stageWidth * 9) / 16)}px`;
    const stageHeight = this.flow ? Math.round((stageWidth * 9) / 16) : this.stage.clientHeight;
    const w = Math.floor(Math.min(stageWidth, (stageHeight * 16) / 9));
    const h = Math.floor((w * 9) / 16);
    this.frameBox.style.width = `${w}px`;
    this.frameBox.style.height = `${h}px`;
    this.frameBox.style.left = `${Math.floor((stageWidth - w) / 2)}px`;
    this.frameBox.style.top = `${Math.floor((stageHeight - h) / 2)}px`;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (w > 0 && h > 0) this.scene?.resize(w, h, Math.min(2, this.doc.defaultView?.devicePixelRatio ?? 1));
    this.panel?.timeline.layout(this.panel.timeline.element.clientWidth);
  }

  private onPlayback(state: PlaybackState): void {
    const root = this.root.dataset;
    root['step'] = String(state.step);
    root['playing'] = String(state.playing);
    root['animating'] = String(state.animating);
    if (root['speed'] !== String(state.speed)) {
      root['speed'] = String(state.speed);
      writeSpeed(state.speed);
    }

    this.applyMarks();
    if (state.step !== this.shownStep) {
      this.shownStep = state.step;
      this.preview?.refresh();
    }

    this.render();
  }

  /** Marks while paused, or always under reduced motion: while playing the animation itself shows who acts. */
  private effectiveMarks(playing: boolean): boolean {
    return this.marks && (!playing || this.reduced);
  }

  private applyMarks(): void {
    this.scene?.setMarks(this.effectiveMarks(this.playback?.state.playing ?? false));
  }

  private render(): void {
    const playback = this.playback;
    const panel = this.panel;
    if (!playback || !panel) return;
    const state = playback.state;
    const frame = this.frames[state.step];
    if (!frame) return;
    const caption: Caption = captionOf(frame, this.frames.length, this.t, this.names);
    panel.update({
      step: state.step, count: this.frames.length, playing: state.playing, atEnd: playback.atEnd, speed: state.speed,
      marks: this.marks, caption, mode: this.mode,
    });
    this.canvas.setAttribute('aria-label', this.t.t('Player.Scene.Name', caption.line));

    // The screen reader hears each step on pause, not one a second while playing.
    this.live.setAttribute('aria-live', state.playing ? 'off' : 'polite');
    const announce = state.playing ? '' : caption.spoken;
    if (announce !== this.announced) {
      this.announced = announce;
      this.live.textContent = announce;
    }
  }

  private run(command: Command, repeat: boolean): void {
    const playback = this.playback;
    if (!playback) return;
    const step = playback.state.step;
    switch (command) {
      case 'toggle': playback.toggle(); break;
      case 'back': playback.back(); break;
      case 'forward': playback.forward(!repeat); break;
      case 'segment-back': playback.seek(segmentTarget(this.segments, step, -1, playback.lastStep)); break;
      case 'segment-forward': playback.seek(segmentTarget(this.segments, step, 1, playback.lastStep)); break;
      case 'first': playback.seek(0); break;
      case 'last': playback.seek(playback.lastStep); break;
      case 'faster': playback.setSpeed(faster(playback.state.speed)); break;
      case 'slower': playback.setSpeed(slower(playback.state.speed)); break;
      case 'close-help': this.panel?.closeHelp(); break;
    }
  }

  private onScrub(step: number): void {
    const playback = this.playback;
    if (!playback) return;
    if (!this.scrub) {
      this.scrub = { resume: playback.state.playing, step, frame: 0 };
      playback.pause();
    }

    this.scrub.step = step;
    // One snapshot a frame, however fast the pointer moves.
    if (this.scrub.frame === 0) {
      this.scrub.frame = requestAnimationFrame(() => {
        if (!this.scrub) return;
        this.scrub.frame = 0;
        this.playback?.seek(this.scrub.step);
      });
    }
  }

  private onCommit(step: number, dragged: boolean): void {
    const playback = this.playback;
    const scrub = this.scrub;
    this.scrub = undefined;
    if (scrub?.frame) cancelAnimationFrame(scrub.frame);
    if (!playback) return;
    playback.seek(step);
    if (dragged && scrub?.resume && step < playback.lastStep) playback.play();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || isTextField(e.target)) return;
    const command = commandOf(e);
    if (!command) return;
    if (command === 'close-help') {
      if (this.panel?.helpOpen) {
        e.preventDefault();
        this.panel.closeHelp();
      }

      return;
    }

    if (this.state !== 'ready') return;
    // Space stays with a button of the page around the player (the dev page's header), the shortcuts list and the
    // banner; on the player's own controls it is play/pause.
    if (command === 'toggle' && e.target instanceof Element && e.target.closest('button, a, [role="button"]')
      && (!this.root.contains(e.target) || e.target.closest('.hp-popover, .hp-banner'))) return;
    e.preventDefault();
    if (command === 'toggle') {
      this.spaceDown = true;
      if (e.repeat) return;
    }

    this.run(command, e.repeat);
  };

  /** Space presses a focused button on keyup: the keydown already toggled. */
  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (this.spaceDown && (e.key === ' ' || e.key === 'Spacebar')) {
      this.spaceDown = false;
      e.preventDefault();
    }
  };

  private readonly onStagePointer = (e: PointerEvent): void => {
    if (e.target === this.canvas) this.root.focus({ preventScroll: true });
  };

  private readonly onMotion = (e: MediaQueryListEvent): void => {
    this.reduced = e.matches;
    if (!this.marksChosen) this.marks = e.matches;
    this.playback?.setReducedMotion(e.matches);
    this.applyMarks();
    this.render();
  };
}

function newCanvas(doc: Document): HTMLCanvasElement {
  const canvas = doc.createElement('canvas');
  canvas.className = 'hp-canvas';
  canvas.setAttribute('role', 'img');
  return canvas;
}

/** WebGL can draw here: probed on a canvas of its own, whose context is released at once. */
function hasWebGl(doc: Document): boolean {
  try {
    const probe = doc.createElement('canvas');
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
