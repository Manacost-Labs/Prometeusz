import { texts, type Lang, type TextKey, type Texts } from '../i18n/index.ts';
import { sideOf, zoneOf, type ReadyTurn } from '../app-query.ts';
import { CardTables, loadPack, cardName, prefetchScene, type PackIssue, type PackLoaded } from '../load/pack.ts';
import { loadReplay, type ErrorKind, type Fetch, type Loaded, type LoadedReplay, type ReplaySource } from '../load/source.ts';
import { packRenders, PackError, supportsWebGL2, soundsFile, type CardsJson, type CreateScene, type PackRef, type ReplayScene } from '../scene/index.ts';
import { readSound, readSpeed, writeSound, writeSpeed, type SoundSetting } from '../storage.ts';
import { nameResolver, type NameOf } from '../ui/caption.ts';
import { Panel, type LayoutMode } from '../ui/controls.ts';
import { DuosStrip } from '../ui/duos.ts';
import { FpsMonitor } from '../ui/fps-monitor.ts';
import { icon, mdiAlertOutline, mdiClose, mdiFileUploadOutline } from '../ui/icons.ts';
import { commandOf, isTextField, type Command } from '../ui/keys.ts';
import { HoverPreview, previewSources } from '../ui/preview.ts';
import { CardTeller, type HostCard } from '../ui/host-card.ts';
import { readyTurnsOf, segmentAt, segmentTarget, timelineValueText, turnTarget, whereOf, whereTinyOf, type Segment, type Turn } from '../ui/segments.ts';
import { errorCard, errorView, stateCard, type ErrorAction } from '../ui/states.ts';
import { runScore } from '../ui/run-score.ts';
import { PreviewFollow } from '../ui/preview-follow.ts';
import type { MotionQuery, PlayerShell } from '../shell/settings.ts';
import { boardSize } from './board-size.ts';
import { Playback, realClock, type PlaybackState } from './playback.ts';
import { faster, slower, type Speed } from './speed.ts';
import { replayView, type ReplayView } from './view.ts';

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
  /** The app's embed (app.html `?embed=app`): the compact transport, turn by turn. */
  embed?: boolean;
  /** The dev page's file picker: file errors offer another file, the empty state picks one. */
  pickFile?: () => void;
  createScene: CreateScene;
  fetch: Fetch;
  tables?: CardTables;
  /** Only the first mount of app.html can take the requests made by the small entry module. */
  initialLoads?: { pack: Promise<PackLoaded>; replay: Promise<Loaded<LoadedReplay>> } | undefined;
  /** Every state change, with the error card's kind (`data-error`) in the error state; app.html tells its frame. */
  onState?: (state: PlayerState, error?: ErrorKind) => void;
  /** Height below the board at this width, in CSS pixels. Only changes outside full screen. */
  onPanelHeight?: (height: number) => void;
  /** Each new step shown (from 0), with the game's turn (0 before turn 1); app.html tells the app's web view. */
  onStep?: (step: number, turn: number) => void;
  /** The stop of the error state: its kind and, for the pack, why (app.html tells the host `hp-replay-error`). */
  onError?: (error: ErrorKind, pack?: PackFailure) => void;
  /** The loading: `loaded` of `total` parts done (`hp-replay-progress`). */
  onProgress?: (loaded: number, total: number) => void;
  /** The replay is on screen: its steps and turns (`hp-replay-ready`). */
  onReady?: (ready: { mode: 'battlegrounds' | 'constructed'; steps: number; turns: ReadyTurn[] }) => void;
  /** The card under the pointer or tapped, null when it leaves (`hp-replay-card`); settled, at most 4 a second. */
  onCard?: (card: HostCard | null) => void;
  /** The viewer's settings (src/shell/settings.ts): motion and sharpness as chosen, the panel's gear. */
  shell?: PlayerShell;
}

/** Why the pack did not load, and which file or error said so. */
export interface PackFailure {
  issue: PackIssue;
  detail: string;
}

/** The parts of loading `onProgress` counts: the replay, the pack's manifest, cards.json, the cards' text, the table. */
export const LOAD_PARTS = 5;

export type PlayerState = 'empty' | 'loading' | 'ready' | 'error';

export interface PlayerHandle {
  play(): void;
  pause(): void;
  seek(step: number): void;
  setSpeed(speed: Speed): void;
  destroy(): void;
}

type State = PlayerState;

/** Before this the loading card stays hidden, so a fast load does not flash it. */
const LOADING_DELAY_MS = 160;
/** A step that waits for its textures this long (ms) shows the loading card (QA P4g Q2, decision of the coordinator). */
export const WAITING_CARD_MS = 300;
/** In full screen, while playing, the pointer over the board hides after this long without moving (ms). */
const IDLE_MS = 2500;

export function createPlayer(element: HTMLElement, config: PlayerConfig): PlayerHandle {
  const player = new Player(element, config);
  return {
    play: () => { player.playback?.play(); },
    pause: () => { player.playback?.pause(); },
    // Before the replay is shown, a step asked for (the host's hp-replay-goto) becomes the one to open on.
    seek: step => { player.openOn(step); },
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
  /** Low-FPS suggestion banner: offers switching to low quality on weak hardware. */
  private readonly perfBanner: HTMLElement;
  /** A Constructed game's mode and format over the board's corner (P4r). */
  private readonly matchBadge: HTMLElement;
  /** A Constructed game's end: "Победа" / "Поражение" over the board until P2l's end screen (P4r). */
  private readonly endCard: HTMLElement;
  /** The Arena run's score on the end screen, the scene's or the card (absent without it in the file). */
  private runPlate: HTMLElement | undefined;
  private readonly cover: HTMLElement;
  private readonly alert: HTMLElement;
  private readonly panelHost: HTMLElement;
  private readonly live: HTMLElement;
  private readonly flow: boolean;
  private readonly motion: MotionQuery | undefined;
  private readonly offDisplay: (() => void) | undefined;
  private readonly observer: ResizeObserver;
  private state: State = 'loading';
  private mode: LayoutMode = 'wide';
  private reportedPanelHeight = 0;
  private replayTask: Promise<Loaded<LoadedReplay>> | undefined;
  private packTask: Promise<PackLoaded> | undefined;
  private cardsTask: Promise<CardsJson | undefined> | undefined;
  private loadRun = 0;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private waitingTimer: ReturnType<typeof setTimeout> | undefined;
  /** What the loading card says when it shows: the stage loading is at. */
  private loading: { key: TextKey; progress: number } = { key: 'Player.State.Loading', progress: 0.15 };
  private scene: ReplayScene | undefined;
  private panel: Panel | undefined;
  private duos: DuosStrip | undefined;
  private preview: HoverPreview | undefined;
  private unsubscribe: (() => void)[] = [];
  private view: ReplayView | undefined;
  private segments: Segment[] = [];
  private turns: Turn[] = [];
  private readonly canFullscreen: boolean;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private lastMove = 0;
  private names: NameOf;
  private reduced: boolean;
  private marks: boolean;
  private marksChosen = false;
  /** The sound as the browser keeps it: muted on the first visit. */
  private sound: SoundSetting = readSound();
  /** The scene's sound is turned on only from a gesture (Play, a key, the toggle): a page's audio wants one. */
  private soundGesture = false;
  private readonly follow = new PreviewFollow(() => { this.preview?.refresh(); });
  private announced = '';
  /** The step `onStep` last told (-1: none yet; a new replay tells its first step again). */
  private toldStep = -1;
  /** The card under the pointer for the host (`onCard`); the pointer's last place over the canvas. */
  private readonly cards: CardTeller | undefined;
  private cardPointer: { x: number; y: number } | undefined;
  private scrub: { resume: boolean; step: number; frame: number } | undefined;
  private fpsMonitor: FpsMonitor | undefined;
  private lowFpsDismissed = false;
  private spaceDown = false;
  private readonly config: PlayerConfig;

  constructor(element: HTMLElement, config: PlayerConfig) {
    this.config = config;
    this.doc = element.ownerDocument;
    const onCard = config.onCard;
    if (onCard) this.cards = new CardTeller(card => { onCard(card); });
    this.t = texts(config.lang);
    this.names = nameResolver(this.t, {}, {});
    this.motion = config.shell?.motion ?? this.doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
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
    this.canFullscreen = doc.fullscreenEnabled && typeof this.root.requestFullscreen === 'function';

    this.stage = doc.createElement('div');
    this.stage.className = 'hp-stage';
    this.frameBox = doc.createElement('div');
    this.frameBox.className = 'hp-frame';
    this.canvas = newCanvas(doc);
    this.banner = doc.createElement('div');
    this.banner.className = 'hp-banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');
    this.perfBanner = doc.createElement('div');
    this.perfBanner.className = 'hp-banner hp-banner--perf';
    this.perfBanner.hidden = true;
    this.perfBanner.setAttribute('role', 'status');
    this.matchBadge = doc.createElement('div');
    this.matchBadge.className = 'hp-match';
    this.matchBadge.hidden = true;
    this.endCard = doc.createElement('div');
    this.endCard.className = 'hp-end';
    this.endCard.hidden = true;
    this.endCard.setAttribute('aria-hidden', 'true');
    this.cover = doc.createElement('div');
    this.cover.className = 'hp-cover';
    this.alert = doc.createElement('div');
    this.alert.className = 'hp-alert';
    this.alert.setAttribute('role', 'alert');
    this.frameBox.append(this.canvas, this.matchBadge, this.endCard, this.banner, this.perfBanner);
    this.stage.append(this.frameBox, this.cover, this.alert);

    this.panelHost = doc.createElement('div');
    this.panelHost.className = 'hp-panel-host';
    const footer = doc.createElement('footer');
    footer.className = 'hp-footer';
    footer.textContent = this.t.t('Player.Attribution');
    // One line where the page is short (the app's embed): the whole notice stays a hover away.
    footer.title = footer.textContent;
    this.live = doc.createElement('p');
    this.live.className = 'hp-live';
    this.live.setAttribute('aria-live', 'polite');
    this.root.append(this.stage, this.panelHost, footer, this.live);
    element.append(this.root);

    // A click on the board only brings the keys to the player (in an iframe they go nowhere otherwise).
    this.stage.addEventListener('pointerdown', this.onStagePointer);
    doc.addEventListener('keydown', this.onKeyDown, true);
    doc.addEventListener('keyup', this.onKeyUp, true);
    doc.addEventListener('fullscreenchange', this.onFullscreen);
    this.root.addEventListener('pointermove', this.onPointerMove);
    if (this.cards) {
      this.frameBox.addEventListener('pointermove', this.onCardPointer);
      this.frameBox.addEventListener('pointerdown', this.onCardPointer);
      this.frameBox.addEventListener('pointerleave', this.onCardLeave);
    }
    this.motion?.addEventListener('change', this.onMotion);
    this.observer = new ResizeObserver(() => { this.layout(); });
    this.observer.observe(this.root);
    this.observer.observe(this.stage);
    this.offDisplay = config.shell?.onDisplay?.(() => { this.applyQuality(); });
    this.layout();

    if (config.source) this.load(config.source);
    else this.showEmpty();
  }

  /** The step to open on when the replay is shown (a seek asked before it is). */
  openOn(step: number): void {
    if (this.playback) {
      this.duos?.closeCard();
      this.playback.seek(step);
    } else this.config.startStep = step;
  }

  destroy(): void {
    this.loadRun++;
    clearTimeout(this.loadingTimer);
    clearTimeout(this.idleTimer);
    if (this.isFullscreen()) void this.doc.exitFullscreen().catch(() => undefined);
    this.teardownScene();
    this.observer.disconnect();
    this.stage.removeEventListener('pointerdown', this.onStagePointer);
    this.doc.removeEventListener('keydown', this.onKeyDown, true);
    this.doc.removeEventListener('keyup', this.onKeyUp, true);
    this.doc.removeEventListener('fullscreenchange', this.onFullscreen);
    this.root.removeEventListener('pointermove', this.onPointerMove);
    this.frameBox.removeEventListener('pointermove', this.onCardPointer);
    this.frameBox.removeEventListener('pointerdown', this.onCardPointer);
    this.frameBox.removeEventListener('pointerleave', this.onCardLeave);
    this.cards?.dispose();
    this.motion?.removeEventListener('change', this.onMotion);
    this.offDisplay?.();
    this.root.remove();
  }

  private setState(state: State, error?: ErrorKind): void {
    this.state = state;
    this.root.dataset['state'] = state;
    if (error) this.root.dataset['error'] = error;
    else delete this.root.dataset['error'];
    try {
      this.config.onState?.(state, error);
    } catch {
      // The embedder's listener must not break the player.
    }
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

  /** Any exception of loading or of the scene is the unforeseen error, never an endless loading card. */
  private load(source: ReplaySource): void {
    const run = ++this.loadRun;
    this.toldStep = -1;
    this.loadSteps(source, run).catch(() => {
      if (run === this.loadRun) this.fail('unknown');
    });
  }

  /**
   * Replay, pack and cards.json load side by side. A part that failed forgets itself, so Try again asks for exactly
   * the parts that failed and keeps the ones that came.
   */
  private async loadSteps(source: ReplaySource, run: number): Promise<void> {
    this.setState('loading');
    this.alert.replaceChildren();
    this.cover.replaceChildren();
    this.loading = { key: 'Player.State.Loading', progress: 0.15 };
    clearTimeout(this.loadingTimer);
    this.loadingTimer = setTimeout(() => { this.showLoading(); }, LOADING_DELAY_MS);
    // Unsupported devices should reach the table fallback without downloading a replay or its pack.
    if (!supportsWebGL2(this.doc)) {
      this.fail('webgl');
      return;
    }

    const { fetch } = this.config;
    let loaded = 0;
    const tick = (): void => {
      if (run !== this.loadRun || this.state !== 'loading') return;
      loaded = Math.min(LOAD_PARTS, loaded + 1);
      this.tellProgress(loaded);
    };
    this.tellProgress(0);
    // Each task is held here: a failed one empties its field before this awaits it.
    const early = this.config.initialLoads;
    this.config.initialLoads = undefined;
    const replayTask = this.replayTask ??= forgetting(early?.replay ?? loadReplay(source, fetch), r => !r.ok,
      task => { if (this.replayTask === task) this.replayTask = undefined; });
    const packTask = this.packTask ??= forgetting(early?.pack ?? loadPack(this.config.assetsBase, fetch), r => !r.ok,
      task => { if (this.packTask === task) this.packTask = undefined; });
    const tables = this.config.tables ?? new CardTables();
    // cards.json follows the manifest at once, while the replay is still read.
    const cardsTask = this.cardsTask ??= forgetting(packTask.then(pack => (pack.ok ? tables.read(pack.value, fetch) : undefined)),
      cards => !cards, task => { if (this.cardsTask === task) this.cardsTask = undefined; });
    void replayTask.then(tick);
    void packTask.then(tick);
    void cardsTask.then(tick);

    const replay = await replayTask;
    if (run !== this.loadRun) return;
    if (!replay.ok) {
      this.fail(replay.error);
      return;
    }

    this.setLoading('Player.State.LoadingAssets', 0.45);
    const pack = await packTask;
    if (run !== this.loadRun) return;
    if (!pack.ok) {
      this.fail('assets', { issue: pack.issue, detail: pack.detail });
      return;
    }

    // The scene's first files beside cards.json, now that the scene will be made.
    const sectionReads = prefetchScene(pack.value, fetch, this.doc.baseURI);

    // A Constructed game's cards: P2l's standard/cards.json when the pack has it (names, portraits, stats; P4r), and the
    // cards' text in the player's language (the hand cards on P2l's table, P4t), side by side and beside cards.json (they
    // waited for it before: a round trip more on the site's CDN).
    const constructed = replay.value.replay.kind === 'constructed';
    const standardTask = constructed
      ? tables.readStandard(pack.value, this.config.lang, fetch)
      : Promise.resolve([undefined, undefined] as const);
    void standardTask.then(tick);
    const [cards, [standard, standardText]] = await Promise.all([cardsTask, standardTask]);
    if (run !== this.loadRun) return;
    this.setLoading('Player.State.LoadingAssets', 0.7);
    let scene: ReplayScene;
    try {
      const quality = this.config.shell?.quality?.();
      scene = await this.config.createScene(this.canvas, {
        cardImageBase: this.config.cardImageBase,
        pack: pack.value, sectionReads, replay: replay.value.replay, lang: this.config.lang, reducedMotion: this.reduced,
        marks: this.effectiveMarks(false), cards: cards ?? null, strings: { partner: this.t.t('Player.Scene.Partner') },
        ...(quality && { quality }),
        ...(standard && { standardCards: standard }),
        ...(standard && standardText && { standardText }),
      });
    } catch (error) {
      if (run !== this.loadRun) return;
      if (error instanceof PackError) {
        this.config.tables?.clear();
        this.packTask = undefined;
        this.cardsTask = undefined;
      }

      // The scene says Error('webgl-unavailable') when it cannot make a renderer (docs/scene.md).
      const noWebGl = error instanceof Error && error.message === 'webgl-unavailable';
      if (error instanceof PackError) this.fail('assets', SCENE_FILE);
      else this.fail(noWebGl ? 'webgl' : 'unknown');
      return;
    } finally {
      // The scene retains its options. Drop all raw section bytes after the kit has been built.
      sectionReads.clear();
    }

    if (run !== this.loadRun) {
      scene.dispose();
      return;
    }

    tick();

    // Renders: only the Battlegrounds cards are in the pack (P2l: a standard card's render is the CDN's).
    const rendered = cards ?? {};
    // Resolve only the IDs the captions actually use. A Standard pack contains 16,000+ entries.
    const fallback = nameResolver(this.t, {}, replay.value.siteNames);
    const lang = this.config.lang;
    this.ready(scene, replay.value, id => cardName(standard, id, lang) ?? cardName(cards, id, lang) ?? fallback(id), pack.value,
      cardId => Object.hasOwn(rendered, cardId));
  }

  private ready(scene: ReplayScene, loaded: LoadedReplay, names: NameOf, pack: PackRef,
    rendered: (cardId: string) => boolean): void {
    clearTimeout(this.loadingTimer);
    this.scene = scene;
    this.names = names;
    const view = replayView(loaded.replay, this.t, this.names);
    this.view = view;
    this.segments = view.segments;
    this.turns = view.turns;
    this.root.dataset['kind'] = view.constructed ? 'constructed' : 'battlegrounds';
    this.matchBadge.textContent = view.match;
    this.matchBadge.hidden = view.match === '';
    // The end's result is laid out and painted now, unseen, on a layer of its own: showing it at the end only changes
    // its opacity (its first paint there was a 50 ms frame, P4r).
    const result = view.end(view.count - 1);
    // The scene's own end screen (P2l's victory and defeat, P4t) stands for the result card.
    this.endCard.hidden = result === null || scene.endScreen === true;
    this.endCard.dataset['shown'] = 'false';
    if (result) {
      this.endCard.textContent = result.text;
      this.endCard.dataset['won'] = String(result.won);
    }
    this.runPlate?.remove();
    this.runPlate = result && view.run ? runScore(this.doc, view.run, result.won, this.t) : undefined;
    if (this.runPlate) this.endCard.after(this.runPlate);
    const setup = {
      ...(scene.appearance && { appearance: scene.appearance }),
      segments: this.segments, turns: this.turns, eliminations: view.eliminations,
      count: view.count, canFullscreen: this.canFullscreen, constructed: view.constructed,
      sound: soundsFile(pack.manifest) !== null && typeof scene.setSound === 'function',
      embed: this.config.embed === true,
      caption: (step: number) => view.caption(step),
      ...(this.config.shell?.panel && { settings: this.config.shell.panel }),
      autoLowQuality: () => scene.lowQuality === true,
    };
    this.panel = new Panel(this.doc, setup, this.t, {
      toggle: () => { this.run('toggle', false); },
      back: () => { this.run('back', false); },
      forward: () => { this.run('forward', false); },
      segmentBack: () => { this.run('segment-back', false); },
      segmentForward: () => { this.run('segment-forward', false); },
      turnBack: () => { this.run('turn-back', false); },
      turnForward: () => { this.run('turn-forward', false); },
      speed: speed => { this.playback?.setSpeed(speed); },
      fullscreen: () => { this.toggleFullscreen(); },
      seek: step => { this.playback?.seek(step); },
      marks: on => {
        this.marks = on;
        this.marksChosen = true;
        this.applyMarks();
        this.render();
      },
      sound: (muted, volume) => {
        this.sound = { muted, volume };
        writeSound(this.sound);
        this.applySound(true);
        this.render();
      },
      scrub: step => { this.onScrub(step); },
      commit: (step, dragged) => { this.onCommit(step, dragged); },
    });
    this.panelHost.replaceChildren(this.panel.element);
    this.unsubscribe.push(
      scene.on('pack-error', () => {
        this.config.tables?.clear();
        this.packTask = undefined;
        this.cardsTask = undefined;
        this.fail('assets', SCENE_FILE);
      }),
      // A lost context can come back (a driver reset, a phone in the background): Try again builds a new scene.
      scene.on('webgl-lost', () => { this.fail('webgl-lost'); }),
      scene.on('waiting', detail => { this.onWaiting(detail === 'start'); }),
    );
    const renders = { baseUrl: pack.baseUrl, renders: packRenders(pack.manifest) };
    // A Constructed card the pack does not know (until P2l) is not asked of it: the CDN's card at once (P4r).
    const unknown = { baseUrl: pack.baseUrl, renders: null };
    const known = (cardId: string): boolean => !view.constructed || rendered(cardId);
    this.preview = new HoverPreview(this.doc, this.root, this.canvas, scene,
      (cardId, premium) => previewSources(cardId, known(cardId) ? renders : unknown, this.config.lang, this.config.cardImageBase, premium),
      this.config.cardImageBase, this.config.lang);
    if (loaded.replay.kind !== 'constructed' && scene.duos) {
      this.duos = new DuosStrip(this.frameBox, this.root, {
        replay: loaded.replay, team: scene.duos, t: this.t, name: this.names, preview: this.preview,
        inspect: side => { this.playback?.inspect(side); },
      });
      this.panelHost.prepend(this.duos.element);
    }
    if (loaded.replay.truncated) this.showBanner();
    this.syncQualityDataset();
    if (this.config.shell?.panel?.viewer && typeof scene.setQuality === 'function') {
      this.fpsMonitor = new FpsMonitor(() => { this.showPerfBanner(); });
    }

    this.cover.replaceChildren();
    this.setState('ready');
    // Before the first step: the host has the turns when it hears where the replay is.
    try {
      this.config.onReady?.({
        mode: view.constructed ? 'constructed' : 'battlegrounds', steps: view.count,
        turns: readyTurnsOf(this.turns, view.constructed),
      });
    } catch {
      // The host's trouble, not the board's.
    }
    const speed = readSpeed();
    this.root.dataset['speed'] = String(speed);
    this.playback = new Playback(scene, realClock, speed, this.reduced, state => { this.onPlayback(state); },
      () => { this.fail('unknown'); });
    this.playback.opening = loaded.replay.kind === 'constructed';
    // A scene made again (Try again) after a gesture has its sound at once.
    this.applySound(false);
    this.layout();
    this.playback.seek(this.config.startStep ?? 0);
    if (this.config.autoplay) this.playback.play();
  }

  private tellProgress(loaded: number): void {
    try {
      this.config.onProgress?.(loaded, LOAD_PARTS);
    } catch {
      // The host's trouble, not the board's.
    }
  }

  private fail(error: ErrorKind, pack?: PackFailure): void {
    clearTimeout(this.loadingTimer);
    // Try again opens on the step that was on screen: a phone may take the context of a page in the background.
    if (this.playback) this.config.startStep = this.playback.state.step;
    this.teardownScene();
    this.setState('error', error);
    this.cover.replaceChildren();
    // A scene file that fails is a broken pack in the app (its pack is on the computer); on the site it may be the link.
    const local = this.config.embed === true;
    const issue = pack && (pack.detail !== SCENE_FILE.detail || local) ? pack.issue : undefined;
    this.alert.replaceChildren(errorCard(this.doc, errorView(error, this.config.pickFile !== undefined, issue, local), this.t,
      action => { this.onErrorAction(action); }));
    if (pack) this.root.dataset['pack'] = pack.issue;
    else delete this.root.dataset['pack'];
    this.layout();
    try {
      this.config.onError?.(error, pack);
    } catch {
      // The host's trouble, not the board's.
    }
  }

  private onErrorAction(action: ErrorAction): void {
    switch (action) {
      case 'retry':
        if (this.config.source) this.load(this.config.source);
        break;
      case 'reload':
        this.doc.defaultView?.location.reload();
        break;
      case 'pick-other':
        this.config.pickFile?.();
        break;
    }
  }

  /**
   * The scene waits for a step's textures (a slow link right after the start): past `WAITING_CARD_MS` the loading card,
   * small, over the frame on screen without dimming it and without catching the pointer; gone once the step goes on.
   */
  private onWaiting(on: boolean): void {
    clearTimeout(this.waitingTimer);
    this.cover.querySelector('.hp-card--waiting')?.remove();
    if (!on) return;
    this.waitingTimer = setTimeout(() => {
      if (this.state !== 'ready' || this.cover.childElementCount > 0) return;
      const card = stateCard(this.doc, { title: this.t.t('Player.State.LoadingAssets') });
      card.classList.add('hp-card--loading', 'hp-card--waiting');
      card.setAttribute('role', 'status');
      this.cover.append(card);
    }, WAITING_CARD_MS);
  }

  private teardownScene(): void {
    clearTimeout(this.waitingTimer);
    // The card the host shows goes with the board.
    this.cards?.set(null);
    this.cover.querySelector('.hp-card--waiting')?.remove();
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.playback?.dispose();
    this.playback = undefined;
    this.preview?.dispose();
    this.preview = undefined;
    this.follow.reset();
    this.duos?.dispose();
    this.duos = undefined;
    this.panel?.dispose();
    this.panel = undefined;
    this.panelHost.replaceChildren();
    const scene = this.scene;
    this.scene = undefined;
    if (scene) {
      try {
        scene.dispose();
      } catch {
        // A broken scene goes all the same.
      }

      // A disposed scene may leave its WebGL context lost: the next scene gets a canvas of its own.
      const canvas = newCanvas(this.doc);
      canvas.style.cssText = this.canvas.style.cssText;
      this.canvas.replaceWith(canvas);
      this.canvas = canvas;
    }

    this.fpsMonitor?.dispose();
    this.fpsMonitor = undefined;
    this.perfBanner.hidden = true;
    this.banner.hidden = true;
    this.matchBadge.hidden = true;
    this.endCard.hidden = true;
    this.runPlate?.remove();
    this.runPlate = undefined;
    delete this.root.dataset['kind'];
    delete this.root.dataset['quality'];
    this.view = undefined;
  }

  /** A call into the scene outside `show`: a scene that throws there gives the unforeseen card, not a page error. */
  private safely(call: () => void): void {
    try {
      call();
    } catch {
      if (this.state !== 'error') this.fail('unknown');
    }
  }

  private showLoading(): void {
    const { key, progress } = this.loading;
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
    this.config.shell?.loading?.(card);
  }

  /** The stage of loading; the card shows it now or when it appears. */
  private setLoading(key: TextKey, progress: number): void {
    this.loading = { key, progress };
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

  private showPerfBanner(): void {
    const viewer = this.config.shell?.panel?.viewer;
    if (!viewer || this.lowFpsDismissed || this.scene?.lowQuality || viewer.quality !== 'auto') return;
    const text = this.doc.createElement('span');
    text.textContent = this.t.t('Player.Banner.LowFps');
    const enable = this.doc.createElement('button');
    enable.type = 'button';
    enable.className = 'hp-button hp-button--primary hp-banner__action';
    enable.textContent = this.t.t('Player.Banner.EnableLow');
    enable.addEventListener('click', () => {
      this.perfBanner.hidden = true;
      viewer.setQuality('low');
      this.root.focus({ preventScroll: true });
    });
    const close = this.doc.createElement('button');
    close.type = 'button';
    close.className = 'hp-banner__close';
    close.setAttribute('aria-label', this.t.t('Player.Banner.Close'));
    close.title = this.t.t('Player.Banner.Close');
    close.append(icon(this.doc, mdiClose, 16));
    close.addEventListener('click', () => {
      this.lowFpsDismissed = true;
      this.perfBanner.hidden = true;
      this.root.focus({ preventScroll: true });
    });
    this.perfBanner.replaceChildren(icon(this.doc, mdiAlertOutline, 16, 'hp-banner__icon'), text, enable, close);
    this.perfBanner.hidden = false;
  }

  private syncQualityDataset(): void {
    const chosen = this.config.shell?.quality?.() ?? 'auto';
    this.root.dataset['quality'] = this.scene?.lowQuality ? 'low' : chosen;
  }

  private applyQuality(): void {
    const scene = this.scene;
    const quality = this.config.shell?.quality?.();
    if (scene?.setQuality && quality) this.safely(() => { scene.setQuality?.(quality); });
    this.syncQualityDataset();
    if (scene?.lowQuality || quality !== 'auto') {
      this.perfBanner.hidden = true;
      this.fpsMonitor?.setActive(false);
    }
    this.layout();
  }

  /** The layout mode by the player's own width, and the largest board that fits (design.md §Р3, `boardSize`). */
  private layout(): void {
    const width = this.root.clientWidth;
    // The full-size toolbar needs room for a turn, an action and the board controls beside transport.
    const wide = this.config.embed === true ? 1024 : 1280;
    const mode: LayoutMode = width >= wide ? 'wide' : width >= 640 ? 'compact' : 'narrow';
    if (mode !== this.mode || this.root.dataset['mode'] !== mode) {
      this.mode = mode;
      this.root.dataset['mode'] = mode;
      this.render();
    }

    // In full screen the root has the screen's height, a flowing one too.
    const flow = this.flow && !this.isFullscreen();
    const style = this.doc.defaultView?.getComputedStyle(this.stage);
    const padL = Number.parseFloat(style?.paddingLeft ?? '0') || 0;
    const padR = Number.parseFloat(style?.paddingRight ?? '0') || 0;
    const padT = Number.parseFloat(style?.paddingTop ?? '0') || 0;
    const padB = Number.parseFloat(style?.paddingBottom ?? '0') || 0;
    const stageWidth = Math.max(0, this.stage.clientWidth - padL - padR);
    if (this.flow) this.stage.style.height = flow ? `${Math.round((stageWidth * 9) / 16) + padT + padB}px` : '';
    const stageHeight = flow ? Math.round((stageWidth * 9) / 16) : Math.max(0, this.stage.clientHeight - padT - padB);
    // The lists of the panel open over the board and scroll within its height.
    this.root.style.setProperty('--hp-room', `${stageHeight}px`);
    // A phone held upright: a taller canvas with the table larger in it. A computer's narrow window and the app's embed
    // keep the whole 16:9 frame.
    const portrait = mode === 'narrow' && this.config.embed !== true
      && this.doc.defaultView?.matchMedia('(pointer: coarse)').matches === true;
    const { w, h, visible } = boardSize(stageWidth, stageHeight, portrait);
    this.frameBox.style.width = `${w}px`;
    this.frameBox.style.height = `${h}px`;
    this.frameBox.style.left = `${Math.floor(padL + (stageWidth - w) / 2)}px`;
    this.frameBox.style.top = `${Math.floor(padT + (stageHeight - h) / 2)}px`;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const scene = this.scene;
    const device = this.doc.defaultView?.devicePixelRatio ?? 1;
    const ratio = typeof scene?.setQuality === 'function'
      ? device
      : this.config.shell?.pixelRatio?.(device) ?? Math.min(2, device);
    if (scene && w > 0 && h > 0) this.safely(() => { scene.resize(w, h, ratio, visible); });
    this.panel?.timeline.layout(this.panel.timeline.element.clientWidth);
    if (this.config.onPanelHeight && this.state === 'ready' && !this.isFullscreen()) {
      // The stage always takes the remainder. Changing the iframe height therefore does not cause a resize loop.
      const panelHeight = this.root.clientHeight - stageHeight;
      if (panelHeight > 0 && panelHeight !== this.reportedPanelHeight) {
        this.reportedPanelHeight = panelHeight;
        try {
          this.config.onPanelHeight(panelHeight);
        } catch {
          // A detached host cannot resize the frame. The board still fits the available space.
        }
      }
    }
  }

  private onPlayback(state: PlaybackState): void {
    const root = this.root.dataset;
    root['step'] = String(state.step);
    root['playing'] = String(state.playing);
    root['animating'] = String(state.animating);
    if (!state.playing) delete root['idle'];
    if (root['speed'] !== String(state.speed)) {
      root['speed'] = String(state.speed);
      writeSpeed(state.speed);
    }

    this.applyMarks();
    this.follow.update(state.step, state.animating);
    this.preview?.setShown(state.shown);
    if (this.cardPointer) this.tellCard(this.cardPointer);
    const chosen = this.config.shell?.quality?.() ?? 'auto';
    this.fpsMonitor?.setActive(state.playing && state.animating && !this.reduced && !this.scene?.lowQuality
      && chosen === 'auto' && !this.lowFpsDismissed);

    this.render();
  }

  /** Marks while paused, or always under reduced motion: while playing the animation itself shows who acts. */
  private effectiveMarks(playing: boolean): boolean {
    return this.marks && (!playing || this.reduced);
  }

  /** The scene's volume (0: muted); before the first gesture nothing is made (no AudioContext without one). */
  private applySound(gesture: boolean): void {
    if (gesture) this.soundGesture = true;
    const scene = this.scene;
    if (!scene?.setSound || !this.soundGesture || (this.sound.muted && !gesture)) return;
    const volume = this.sound.muted ? 0 : this.sound.volume;
    this.safely(() => { scene.setSound?.(volume); });
  }

  private applyMarks(): void {
    const scene = this.scene;
    if (scene) this.safely(() => { scene.setMarks(this.effectiveMarks(this.playback?.state.playing ?? false)); });
  }

  private render(): void {
    const playback = this.playback;
    const panel = this.panel;
    if (!playback || !panel) return;
    const state = playback.state;
    const view = this.view;
    const caption = view?.caption(state.step);
    if (!view || !caption) return;
    const board = this.duos?.update(state);
    // The paused inspection can even be an earlier tavern. Don't attribute the ongoing fight to that table.
    const inspection = state.focus && board;
    const spoken = inspection ? inspection + ' · ' + caption.position : board ? board + ' · ' + caption.spoken : caption.spoken;
    const segment = this.segments[segmentAt(this.segments, state.step)];
    // A Constructed game's end shows its result once the step is on the table (not while it plays in).
    const shown = String(!state.animating && view.end(state.step) !== null);
    if (this.endCard.dataset['shown'] !== shown) this.endCard.dataset['shown'] = shown;
    if (this.runPlate && this.runPlate.dataset['shown'] !== shown) this.runPlate.dataset['shown'] = shown;

    panel.update({
      step: state.step, count: view.count, playing: state.playing, atEnd: playback.atEnd, speed: state.speed,
      marks: this.marks, muted: this.sound.muted, volume: this.sound.volume,
      caption: inspection ? { ...caption, action: inspection, actionNarrow: inspection, line: inspection } : caption,
      valueText: timelineValueText(spoken, this.segments, state.step), mode: this.mode,
      where: whereOf(segment, this.t, false), whereShort: whereOf(segment, this.t, true),
      whereTiny: whereTinyOf(segment, this.t), fullscreen: this.isFullscreen(),
    });
    const line = inspection || (board ? board + ' · ' + caption.line : caption.line);
    this.canvas.setAttribute('aria-label', this.t.t('Player.Scene.Name', line));
    if (state.step !== this.toldStep) {
      this.toldStep = state.step;
      const turn = segment?.turn ?? 0;
      try {
        this.config.onStep?.(state.step, turn);
      } catch {
        // The host's trouble, not the board's: the player plays on.
      }
    }

    // The screen reader hears each step on pause, not one a second while playing.
    this.live.setAttribute('aria-live', state.playing ? 'off' : 'polite');
    const announce = state.playing ? '' : spoken;
    if (announce !== this.announced) {
      this.announced = announce;
      this.live.textContent = announce;
    }
  }

  private run(command: Command, repeat: boolean): void {
    const playback = this.playback;
    if (!playback) return;
    // A command is the page's gesture: the sound, if on, starts (or resumes) under it, before the step it plays.
    if (!this.sound.muted) this.applySound(true);
    const step = playback.state.step;
    switch (command) {
      case 'toggle': playback.toggle(); break;
      case 'back': playback.back(); break;
      case 'forward': playback.forward(!repeat); break;
      case 'segment-back': playback.seek(segmentTarget(this.segments, step, -1, playback.lastStep)); break;
      case 'segment-forward': playback.seek(segmentTarget(this.segments, step, 1, playback.lastStep)); break;
      case 'turn-back': playback.seek(turnTarget(this.turns, step, -1, playback.lastStep)); break;
      case 'turn-forward': playback.seek(turnTarget(this.turns, step, 1, playback.lastStep)); break;
      case 'first': playback.seek(0); break;
      case 'last': playback.seek(playback.lastStep); break;
      case 'faster': playback.setSpeed(faster(playback.state.speed)); break;
      case 'slower': playback.setSpeed(slower(playback.state.speed)); break;
      case 'speed-1': playback.setSpeed(1); break;
      case 'speed-2': playback.setSpeed(2); break;
      case 'speed-4': playback.setSpeed(4); break;
      case 'fullscreen': this.toggleFullscreen(); break;
      case 'help': this.panel?.toggleHelp(); break;
      case 'close-help': this.panel?.closePopover(); break;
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
    // The volume's arrows, Home, End and pages move the volume, not the replay.
    if (e.target instanceof Element && e.target.closest('.hp-volume') && /^(Arrow|Home|End|Page)/.test(e.key)) return;
    // ↑/↓ in an open list (the turns) move in the list.
    if (e.target instanceof Element && e.target.closest('.hp-popover') && /^Arrow(Up|Down)$/.test(e.key)) return;
    if (command === 'close-help') {
      if (this.panel?.popoverOpen) {
        e.preventDefault();
        this.panel.closePopover();
      } else if (this.duos?.closeCard() || this.duos?.returnToFight()) e.preventDefault();

      return;
    }

    if (this.state !== 'ready') return;
    this.wake();
    // Space stays with a button of the page around the player (the dev page's header), the shortcuts list and the
    // banner; on the player's own controls it is play/pause.
    if (command === 'toggle' && e.target instanceof Element && e.target.closest('button, a, [role="button"]')
      && (!this.root.contains(e.target) || e.target.closest('.hp-popover, .hp-banner, .hp-duos, .hp-duos__zoom, .hp-duos__back'))) return;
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

  private isFullscreen(): boolean {
    return this.doc.fullscreenElement === this.root;
  }

  /** F and the button: the player alone on the screen, the panel under the board as on the page. */
  private toggleFullscreen(): void {
    if (!this.canFullscreen) return;
    if (this.isFullscreen()) void this.doc.exitFullscreen().catch(() => undefined);
    else void this.root.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
  }

  private readonly onFullscreen = (): void => {
    const on = this.isFullscreen();
    this.root.dataset['fullscreen'] = String(on);
    if (!on) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
      delete this.root.dataset['idle'];
    }

    this.layout();
    this.render();
    this.wake();
  };

  /**
   * The pointer moved or a key went down: the pointer shows; in full screen, while playing, it hides again after
   * `IDLE_MS` still. One timer, re-armed on expiry rather than on every move.
   */
  private wake(): void {
    if (this.root.dataset['idle'] === 'true') delete this.root.dataset['idle'];
    this.lastMove = performance.now();
    if (this.idleTimer === undefined && this.isFullscreen()) this.idleTimer = setTimeout(this.checkIdle, IDLE_MS);
  }

  private readonly checkIdle = (): void => {
    this.idleTimer = undefined;
    if (!this.isFullscreen()) return;
    const left = IDLE_MS - (performance.now() - this.lastMove);
    if (left > 0) {
      this.idleTimer = setTimeout(this.checkIdle, left);
      return;
    }

    if (this.playback?.state.playing && !this.panel?.popoverOpen) this.root.dataset['idle'] = 'true';
  };

  private readonly onPointerMove = (): void => { this.wake(); };

  /** The card under a point of the canvas (CSS px) for the host, or none. */
  private tellCard(point: { x: number; y: number }): void {
    const scene = this.scene;
    if (!this.cards || !scene || this.state !== 'ready') return;
    let spot: ReturnType<ReplayScene['cardAt']>;
    try {
      spot = scene.cardAt(point.x, point.y);
    } catch {
      spot = null;
    }
    this.cards.set(spot && spot.cardId !== '' ? { cardId: spot.cardId, zone: zoneOf(spot.kind, spot.side), side: sideOf(spot.side) } : null);
  }

  private readonly onCardPointer = (e: PointerEvent): void => {
    if (e.target instanceof Element && e.target.closest('.hp-duos__back')) {
      this.onCardLeave();
      return;
    }
    const box = this.canvas.getBoundingClientRect();
    this.cardPointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    this.tellCard(this.cardPointer);
  };

  private readonly onCardLeave = (): void => {
    this.cardPointer = undefined;
    this.cards?.set(null);
  };

  private readonly onStagePointer = (e: PointerEvent): void => {
    if (e.target === this.canvas) this.root.focus({ preventScroll: true });
  };

  private readonly onMotion = (e: { matches: boolean }): void => {
    this.reduced = e.matches;
    if (!this.marksChosen) this.marks = e.matches;
    this.playback?.setReducedMotion(e.matches);
    const scene = this.scene;
    if (scene) this.safely(() => { scene.setReducedMotion(e.matches); });
    this.applyMarks();
    this.render();
  };
}

/** A file of the scene that did not come or does not read (`PackError`, the scene's `pack-error`). */
const SCENE_FILE: PackFailure = { issue: 'broken', detail: 'scene' };

/** The task of `work`; a result that `failed` calls `forget`, so Try again asks for it again. */
function forgetting<T>(work: Promise<T>, failed: (result: T) => boolean, forget: (task: Promise<T>) => void): Promise<T> {
  const task: Promise<T> = work.then(result => {
    if (failed(result)) forget(task);
    return result;
  });
  return task;
}

function newCanvas(doc: Document): HTMLCanvasElement {
  const canvas = doc.createElement('canvas');
  canvas.className = 'hp-canvas';
  canvas.setAttribute('role', 'img');
  return canvas;
}
