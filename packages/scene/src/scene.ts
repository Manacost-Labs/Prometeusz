// `createScene` of the contract "Сцена" (TASK-2026-12-05-web-replay-player): loads the pack's objects, keeps the
// steps' snapshots and timelines, and plays a step on the animation clock. The scene at any moment is
// `sceneAt(timeline(step), t)`; without animation it is `snapshot(step)`.
import * as THREE from 'three';
import { supportsWebGL2 } from './webgl.ts';
import { duosBoards, isConstructed, isDuos, sigilsOf, type AnyReplay, type BgReplay, type BgStep, type CnStep, type DuosBoards, type DuosSide } from '@hearthpulse/hpr';
import { Appearance, bartenderOptions, boardOptions, BOB, combatBoards, recordedBartender, recordedBoard, type ReplayAppearance } from './appearance.ts';
import { loadBoard } from './render/board-skins.ts';
import { boardTurnAt, choreograph, crossfadeAlpha, receives, sceneAt, taken, type StepContext, type Strike, type Timeline } from './choreo.ts';
import { cardStats, hasHeroCard, pointedAt, spotOf, type CardSpot, type CardStats } from './hit.ts';
import { marks as marksOf, type Mark } from './marks.ts';
import { ConstructedScenes } from './constructed/steps.ts';
import { ART_MARK, artBox, cardTypes, constructedPack, hasStandardBoard, retiredOut, runeList, standardArt, standardBook, type StandardCards, type StandardText, type TexturePack } from './constructed/looks.ts';
import { blankPixels, CARD_DATA, firstPortrait, portraitBox, Portraits } from './manacost.ts';
import { hasCorpses } from './constructed/corpses.ts';
import { readLook, stdLook, stdProbes, stdTemplatesOf } from './constructed/standard.ts';
import type { StdLook } from './constructed/snapshot.ts';
import type { HistoryLayout } from './constructed/history.ts';
import { stdActor, stdClipInstances } from './constructed/actors.ts';
import type { Clip } from './screens/clips.ts';
import { cnFxEvents, cnNeededEffects } from './constructed/fx.ts';
import { standingEffects, standingFx } from './constructed/standing.ts';
import { gemOf, gemPicture, handCost } from './constructed/cost-gem.ts';
import { HandHover, handPose, hoverableHand } from './constructed/hover.ts';
import { cardPreview, drawnPreview } from './constructed/preview.ts';
import { SIGNATURE, signatureOf } from './constructed/signature.ts';
import { loadSignatures, signatureClips, signatureKit, signaturePictures, signatureProbes } from './constructed/signature-scene.ts';
import { LOOK_MAX } from './looks.ts';
import type { Obj, SceneState } from './model.ts';
import { artUrl, CARD_IMAGE_BASE, inPack, isRenderUrl, PackError, readPack, RENDER_TEXTURE_WIDTH, renderUrls, reprints, wordsUrl, type Lang, type PackInfo } from './pack.ts';
import { fillMasks, type ActorContext } from './render/actors.ts';
import { disposeKit, loadKit, type SectionReads, type TemplateName } from './render/kit.ts';
import type { SecScene } from './render/section.ts';
import { boardGroup, ROPE_GROUP, stateGroups, templatesOf, textureGroup } from './render/needs.ts';
import { detailClipFiles } from './render/details.ts';
import { HOP_CLIPS, HOPS } from './render/hops.ts';
import { drawnPrices } from './render/price.ts';
import type { TexRef } from './render/materials.ts';
import { canvasDigits, Digits, parseFnt, type BmFont } from './render/numbers.ts';
import { Playback } from './playback.ts';
import { MatchClock, Spare } from './living.ts';
import { Pacer } from './pacer.ts';
import { SceneView } from './render/view.ts';
import { anisotropy, phoneScreen, type RenderQuality } from './render/quality.ts';
import { emptyState, frameContexts, probes, snapshot, type CardBook, type FrameContext } from './snapshot.ts';
import { TextureCache } from './textures.ts';
import { CardTextures, FixedTextures, imageBitmapsWork, refusingBareArt, validCardId } from './assets.ts';
import { SceneEvents, type SceneEvent } from './events.ts';
import { Bitmaps, decodeWorker, isWebKit, PictureElements, type Pictures } from './bitmaps.ts';
import { fetchBuffer, fetchJson, fetchText, HEADERS_MS, STALL_MS, Timeout } from './fetch.ts';
import { stepCues, type Cue } from './sound/cues.ts';
import { SceneSound, webAudioOut } from './sound/mixer.ts';
import { readSoundIndex, soundsFile } from './sound/plan.ts';
import { tableCues } from './sound/table.ts';
import { PART } from './timings.ts';
import { PALETTE } from './palette.ts';
import { teamsOf } from './duo-teams.ts';
import { AURA, bgAuras } from './minion-marks.ts';
import { StandingFx } from './fx/standing.ts';
import { portalStanding, tileEffects, tileStanding } from './tile-standing.ts';
import { ROPE_FX, RopeSparks } from './fx/rope.ts';
import { hasRope, Ropes } from './constructed/rope.ts';
import { finishersUrl, loadFinishers } from './fx/finishers.ts';
import { fetchParticles, fxEvents, loadFx, neededEffects, particlesUrl, type SceneFx } from './fx/index.ts';
import { isSecretBanner, SECRET_WORDS } from './fx/secret-words.ts';
import { heroNameKey, loadCornerClips, loadInstanceClips, previewObject, screenActor, TEXT, textPicture } from './screens/index.ts';
import { ASPECT } from './layout.ts';
import { PREVIEW } from './screens/layout.ts';
import { KEYS } from './screens/objects.ts';

export interface PackRef { baseUrl: string; manifest: unknown }
export interface SceneOptions {
  pack: PackRef;
  /** Per-load section requests started by the host. The kit uses only the URLs in this pack. */
  sectionReads?: SectionReads;
  /** Card thumbnails missing from the pack use the same host as the player's hover previews. */
  cardImageBase?: string;
  /** A Battlegrounds replay, or a Constructed one (`parseReplay`, P4r): its table is drawn by `constructed/`. */
  replay: AnyReplay;
  lang: 'ru' | 'en';
  reducedMotion: boolean;
  marks: boolean;
  /** Rendering quality tier (`auto` enables low quality on software renderers like SwiftShader). */
  quality?: RenderQuality;
  /**
   * The pack's cards.json as the player loaded it: the scene does not fetch it again. `null`: the player could not
   * load it; the scene does not try either and draws without card names (stand-ins without a name). Absent: the scene
   * fetches it itself, with the player's deadlines (`CARDS_HEADERS_MS`, `CARDS_STALL_MS`).
   */
  cards?: CardsJson | null;
  /** Words the scene draws, from the player's i18n (`Player.Scene.*`); defaults by `lang`. */
  strings?: { partner?: string };
  /**
   * P2l's `standard/cards.json` as the player loaded it, for a Constructed replay (P4r): its cards' portraits come from
   * the pack's `art/` and their stats colour the numbers. Absent or null: none (portraits from the CDN, all stats white).
   */
  standardCards?: StandardCards | null;
  /**
   * P2l's `standard/text.<lang>.json` of the scene's language (P4t): the hand cards' text. Absent or null: none (the
   * cards keep their name, cost and stats).
   */
  standardText?: StandardText | null;
}
export type { SceneEvent };
export interface ReplayScene {
  /** Local overrides for Battlegrounds. A Constructed replay has no bartender or Battlegrounds boards. */
  readonly appearance?: ReplayAppearance;
  readonly stepCount: number;
  /** The player's board switcher uses the exact same rows and portraits as the scene. */
  readonly duos?: {
    boards: readonly (DuosBoards | null)[];
    portrait(cardId: string): string | null;
    portraits?(cardId: string): Promise<string[]>;
    transfer(step: number): { src: string; fallback?: string[]; stats?: CardStats } | null;
  };
  durationOf(step: number): number;
  /** The card under a point of the canvas (CSS px) and its outline there, for the full-card preview; else null. */
  cardAt(cssX: number, cssY: number): CardSpot | null;
  /**
   * Draws the card of the hero under a point of the canvas (CSS px) beside it, as the game pops it out (recording 9:54);
   * null or no hero there takes it away. True while drawn; false in a pack without the actor (no CDN card for a hero).
   */
  previewHero(at: { x: number; y: number } | null): boolean;
  /**
   * What the preview lays a card's live stats and cost with (`CardSpot.stats`, `cost`): the pack's gem pictures and the
   * stat digits' atlas, upright. Null without the gems in the pack. Absent on a scene without previews of stats.
   */
  statArt?(): StatArt | null;
  /** prefers-reduced-motion changed while the player runs. */
  setReducedMotion(on: boolean): void;
  /**
   * `played`: the step comes on from the one before by Play or the next step's key (its sounds play; docs/scene.md
   * "Sound"); absent: as `animate`. Under reduced motion the player shows a played step without animation.
   */
  show(step: number, o: { animate: boolean; speed: 1 | 2 | 4; played?: boolean; focus?: DuosSide }): Promise<void>;
  /**
   * The sound's volume, 0 for muted (the scene starts muted). Turned up, the pack's sounds load in the background; a
   * pack without them stays silent. Absent on a scene without sound.
   */
  setSound?(volume: number): void;
  setMarks(on: boolean): void;
  /**
   * The scene draws the game's end itself (P4t: P2l's victory and defeat screens): the player leaves its own result
   * card out. Absent: false.
   */
  readonly endScreen?: boolean;
  /** Whether low-quality rendering is currently active (selected by viewer or auto-enabled on software graphics). */
  readonly lowQuality?: boolean;
  /** True when WebGL runs on a CPU software renderer (e.g. SwiftShader). */
  readonly softwareRenderer?: boolean;
  /** Switch rendering quality tier at runtime (pixel ratio, shadows, glow, particles, simplified materials). */
  setQuality?(quality: RenderQuality): void;
  /**
   * The canvas's size. The 16:9 frame fits inside it whole; with `visible` below 1 a canvas taller than 16:9 shows it
   * larger, its sides cut off, down to that share of its width (a phone held upright, docs/scene.md "Portrait").
   */
  resize(cssWidth: number, cssHeight: number, dpr: number, visible?: number): void;
  on(event: SceneEvent, cb: (detail: string) => void): () => void;
  dispose(): void;
}

/** The pictures of a stat over a card render in the preview. */
export interface StatArt {
  attack: string;
  health: string;
  /** The client's mana gem of a Constructed game, filling its picture (`gemPicture`). */
  cost?: CanvasImageSource;
  digits: { image: CanvasImageSource; font: BmFont };
}

/** The opacity of the table before a board turn over the frame of a playing step (`crossfadeAlpha`), else 0. */
export function fadeOf(playing: { tl: Timeline; t: number } | null): number {
  const turn = playing ? boardTurnAt(playing.tl) : null;
  return playing && turn !== null ? crossfadeAlpha(playing.t - turn) : 0;
}

/** The time at the end of a step before a turn of the table whose frames are kept for its cross-fade (ms, x1 of the frames). */
const KEEP_AHEAD = 50;

/** How long past the kit the scene waits for the particles before its first step (AC8: on screen within 3 s). */
export const FX_WAIT_MS = 1000;

/** Steps whose card textures are asked for ahead of the one shown (AC14). */
export const PRELOAD_STEPS = 3;
/**
 * Steps ahead whose card renders are asked for: they come from a host far away, one request each, and three short steps
 * (2-3 s) were less than a slow answer takes, so a drawn card stood in the hand as an empty slot.
 */
export const PRELOAD_RENDER_STEPS = 12;
/** The texture group of the particle effects (`textureGroup`): loaded after the first step, waited for by a played step. */
const FX_GROUP = 'fx';
/** A step waits this long at most (ms) for its tables', screens' and particles' textures, as the first step does. */
export const SHOW_WAIT_MS = 2500;
/** A step not played on from another waits this long at most (ms) for the first draws of what it shows. */
export const PRIME_WAIT_MS = 300;
/** A frame's share of the search for the looks (ms), and that of a frame a step waits in. */
const FIND_MS = { frame: 2, wait: 12 } as const;
/** The steps ahead whose looks are drawn first before the others'. */
const PRIME_AHEAD = 3;
/** A drag along the timeline rests this long (ms) before the steps ahead of it are asked for (R6 finding 6). */
export const SCRUB_REST_MS = 150;
/** Card textures kept at most (AC14). */
export const TEXTURE_CAPACITY = 256;

interface CardEntry {
  attack: number; health: number; golden: string | null; mechanics: string[]; name?: { ru?: string; en?: string };
  /** A hero's starting armor (P2h). */
  armor?: number;
  dbfId?: number;
  /** A hero skin's hero (P2f, HSJSON `battlegroundsSkinParentId`): its card id or dbfId. */
  parent?: string | number;
}

/** The pack's cards.json: card data by card id (docs/assets.md). */
export type CardsJson = Readonly<Record<string, CardEntry | undefined>>;

/** The hero of a hero skin by cards.json's `parent` (a card id, or a dbfId as HSJSON has it); '' without one. */
export function skinHero(cards: CardsJson): (cardId: string) => string {
  let byDbf: Map<number, string> | null = null;
  return (cardId) => {
    const parent = cards[cardId]?.parent;
    if (typeof parent === 'string') return parent;
    if (typeof parent !== 'number') return '';
    byDbf ??= new Map(Object.entries(cards).flatMap(([id, c]) => (c?.dbfId !== undefined ? [[c.dbfId, id] as const] : [])));
    return byDbf.get(parent) ?? '';
  };
}

/** cards.json fetched by the scene: at most this long until the response headers... */
export const CARDS_HEADERS_MS = HEADERS_MS;
/** ...and at most this long without a single byte of the body (the player's own downloads use the same). */
export const CARDS_STALL_MS = STALL_MS;
/** cards.json fetched by the scene: at most this many bytes, as the player's own download (review N9). */
export const MAX_CARDS_BYTES = 16 * 1024 * 1024;

/** The word of the Duos partner mark: the player's i18n string, else ours by `lang` (review m9). */
export function partnerWord(strings: SceneOptions['strings'], lang: 'ru' | 'en'): string {
  return strings?.partner ?? (lang === 'en' ? 'Partner' : 'Напарник');
}

/** What the playback and the frame loop need of a replay's steps, of either kind. */
export interface SceneSteps {
  readonly count: number;
  /** The end of round's stars are drawn (Battlegrounds with particles). */
  stars: boolean;
  /**
   * The share of the 16:9 frame's width the canvas shows (its middle; 1: all): what stands past it closes in (a wide
   * Discover, the partner's badge). True when it changed: the snapshots and timelines are built anew.
   */
  setVisible(visible: number): boolean;
  snapshot(i: number, focus?: DuosSide): SceneState;
  timeline(i: number): Timeline;
  continued(i: number, prev: Timeline): Timeline;
  chained(i: number): Timeline;
  duration(i: number): number;
  marks(i: number): Mark[];
}

/** The steps of a replay as scenes: contexts, snapshots and timelines, built once per step and kept. */
export class StepScenes implements SceneSteps {
  private visible = 1;
  private bartender = BOB;
  readonly contexts: FrameContext[];
  readonly duos: readonly (DuosBoards | null)[] | null;
  private readonly snaps = new Map<number, SceneState>();
  private readonly timelines = new Map<number, Timeline>();
  /** Timelines played on from another, by that one. */
  private readonly continuations = new WeakMap<Timeline, Map<number, Timeline>>();
  private readonly durations = new Map<number, number>();
  readonly replay: BgReplay;
  /**
   * The end of round's stars are drawn: a combat end with damage waits for them (none without particles.json). Known
   * once the particles are; set before the first timeline is built.
   */
  stars: boolean;
  /** The finisher of each step that ends a combat with one (`fx/finishers.ts`); set with `stars`. */
  strikes: ReadonlyMap<number, Strike> = new Map();
  /** The normal card of a golden one, by the pack's cards.json (a triple's copies). */
  private readonly normalOf: (golden: string) => string | null;
  /** The card has a battlecry, by the same file. */
  private readonly cries: (cardId: string) => boolean;

  constructor(replay: BgReplay, cards?: CardBook, stars = true) {
    this.replay = replay;
    this.stars = stars;
    const summary = replay.header.summary;
    this.duos = isDuos(replay) ? duosBoards(replay.steps) : null;
    this.contexts = frameContexts(
      replay.steps, cards, this.duos !== null, summary?.tribes ?? [], summary?.deityDbfId !== undefined, sigilsOf(replay.steps),
      summary?.deitySigils === true, drawnPrices(replay),
    );
    if (this.duos) {
      this.contexts.forEach((ctx, i) => {
        ctx.focus = this.duos?.[i]?.focus;
        ctx.partnerHero = summary?.partnerHeroCardId;
      });
    }
    const normal = new Map<string, string>();
    for (const [id, info] of Object.entries(cards ?? {})) if (info?.golden) normal.set(info.golden, id);
    this.normalOf = (golden) => normal.get(golden) ?? null;
    this.cries = (cardId) => cards?.[cardId]?.mechanics.includes('BATTLECRY') ?? false;
  }

  get count(): number {
    return this.replay.steps.length;
  }

  /**
   * What only a newer pack draws of a Duos game, from here on: the leaderboard by teams, when the file tells who plays with
   * whom, and the portal to the partner's table.
   */
  showDuos({ teams, portal }: { teams: boolean; portal: boolean }): void {
    if (!this.duos) return;
    const known = teams ? teamsOf(this.replay.steps, this.replay.header.summary?.partnerHeroCardId) : null;
    if (!known && !portal) return;
    for (const ctx of this.contexts) {
      ctx.teams = known;
      ctx.portal = portal;
    }
    this.snaps.clear();
    this.timelines.clear();
    this.durations.clear();
  }

  setVisible(visible: number): boolean {
    if (visible === this.visible) return false;
    this.visible = visible;
    for (const ctx of this.contexts) ctx.visible = visible;
    this.snaps.clear();
    this.timelines.clear();
    return true;
  }

  /** Snapshots are scene-owned, including the ones already referenced by a cached timeline. */
  setBartender(id: string): void {
    if (this.bartender === id) return;
    this.bartender = id;
    for (const s of this.snaps.values()) if (s.objects.bob) s.objects.bob.cardId = id;
  }

  snapshot(i: number, focus?: DuosSide): SceneState {
    if (i < 0) return emptyState();
    const ctx = this.contexts[i];
    // Inspecting the other board never changes a cached step, its animation, or what a later seek restores.
    if (focus && ctx?.focus && focus !== ctx.focus) {
      // Never put a prior tavern's minions opposite the current opponent. Show the whole recorded snapshot.
      const before = focus === 'L' && this.duos?.[i]?.beforeCombat;
      if (before) return this.snapshot(before.step);
      const step = this.replay.steps[i];
      if (step) return snapshot(step.frame, { ...ctx, focus });
    }
    let s = this.snaps.get(i);
    if (!s) {
      const step = this.replay.steps[i];
      s = step && ctx ? snapshot(step.frame, ctx) : emptyState();
      if (s.objects.bob) s.objects.bob.cardId = this.bartender;
      this.snaps.set(i, s);
    }
    return s;
  }

  private context(i: number): StepContext {
    return {
      before: this.replay.steps[i - 1], stars: this.stars, strike: this.strikes.get(i), normalOf: this.normalOf, cries: this.cries,
      turnsNext: i + 1 < this.count && this.snapshot(i + 1).board !== this.snapshot(i).board, visible: this.visible,
    };
  }

  /** The step's timeline from the still table of the step before (its snapshot). */
  timeline(i: number): Timeline {
    let tl = this.timelines.get(i);
    if (!tl) {
      const step = this.replay.steps[i];
      if (!step) throw new RangeError(`step ${i}`);
      // On a change of focus start with the other board as it was before the hit, with its old health and shields.
      const previous = this.duos?.[i - 1];
      const focus = this.duos?.[i]?.focus ?? 'L';
      // If the local row was off screen, swap from P as a whole. A tavern reference is for inspection only.
      const sameRow = previous && step.frame.phase === 'Combat' && step.frame.kind !== 'CombatStart'
        && (focus === 'P' || previous.localKnown);
      tl = choreograph(this.snapshot(i - 1, sameRow ? focus : undefined), step, this.snapshot(i), this.context(i));
      this.timelines.set(i, tl);
      if (this.timelines.size > 64) this.timelines.delete(this.timelines.keys().next().value as number);
      this.durations.set(i, tl.duration);
    }
    return tl;
  }

  /**
   * Step `i` played right on from `prev`, the timeline of step `i - 1` that just ran to its end: a step of the same
   * combat takes over what `prev` left running, any other the changes of a look (`taken`). Its length is the step's own.
   */
  continued(i: number, prev: Timeline): Timeline {
    const base = this.timeline(i);
    const step = this.replay.steps[i];
    if (!step || taken(step, prev.carry).length === 0) return base;
    let byStep = this.continuations.get(prev);
    if (!byStep) this.continuations.set(prev, (byStep = new Map<number, Timeline>()));
    let tl = byStep.get(i);
    if (!tl) {
      tl = choreograph(base.prev, step, base.next, { ...this.context(i), carry: prev.carry });
      byStep.set(i, tl);
    }
    return tl;
  }

  /** Step `i` as playing on from the start of its combat, or from what a look's change can last, makes it (the shots and the tests). */
  chained(i: number): Timeline {
    const steps = this.replay.steps;
    let from = i;
    let back = 0;
    while (from > 0 && steps[from] && (receives(steps[from] as BgStep) || back < LOOK_MAX)) back += this.duration(--from);
    let tl = this.timeline(from);
    for (let k = from + 1; k <= i; k++) tl = this.continued(k, tl);
    return tl;
  }

  /** Milliseconds at x1; kept for every step (the player's timeline asks for all of them). */
  duration(i: number): number {
    return this.durations.get(i) ?? this.timeline(i).duration;
  }

  marks(i: number): Mark[] {
    const step = this.replay.steps[i];
    return step ? marksOf(step, this.timeline(i)) : [];
  }
}

/** The steps of either kind of replay; `std`: a Constructed one is drawn on P2l's table (P4t), `history`: with its column of played cards. */
export function sceneSteps(replay: AnyReplay, cards?: CardBook, std?: StdLook, history?: HistoryLayout): SceneSteps {
  return isConstructed(replay) ? new ConstructedScenes(replay, cards, std, history) : new StepScenes(replay, cards);
}


/**
 * The actor templates the replay's frames draw (review P2d m6): the scene downloads only their meshes. Each frame's
 * snapshot goes through `templatesOf`; what only a step's animation shows comes with what it shows on: a splat and a
 * summon's glow with any minion or hero; deathrattle, a trigger's bolt, a battlecry's glow and a legendary's dragon with
 * any minion, a tavern spell's dragon with any of Bob's (the card data say them, which load beside the meshes), the coins
 * with any gold. `groups` takes what the frames draw as `stateGroups` names it.
 */
export function neededTemplates(replay: AnyReplay, std?: StdLook, groups = new Set<string>()): Set<TemplateName> {
  const want = new Set<TemplateName>();
  if (isConstructed(replay)) {
    const steps = new ConstructedScenes(replay, undefined, std);
    // P2l's table: the board, the end turn button and the warm-up's probes (P4t).
    if (std) {
      want.add('std:board').add('std:endTurn').add('minion');
      if (hasRope(replay)) want.add('rope');
      for (const o of stdProbes(hasCorpses(replay))) for (const n of stdTemplatesOf(o)) want.add(n);
    }
    for (let i = 0; i < steps.count; i++) {
      stateGroups(steps.snapshot(i), groups);
      for (const o of Object.values(steps.snapshot(i).objects)) {
        for (const n of std ? stdTemplatesOf(o) : templatesOf(o)) want.add(n);
        if (o.kind === 'minion') want.add('summonGlow').add('deathrattle').add('trigger').add('splat').add('battlecry');
        if (std && o.kind === 'minion') want.add('inspire');
        if (o.kind === 'hero') want.add('heroSplat').add('splat');
        // The card data, not read yet, say which weapon has a deathrattle, which weapon, location and hero power trigger.
        if (o.kind === 'weapon') want.add('weaponDeathrattle').add('weaponTrigger');
        if (std && o.kind === 'location') want.add('locationTrigger');
        if (std && o.kind === 'heroPower') want.add('powerTrigger');
      }
      if (steps.snapshot(i).maxGold > 0) want.add('coin');
    }
    return want;
  }
  // buildKit validates this base template even when the recording ends during the hero choice.
  want.add('minion');
  const duos = isDuos(replay);
  const contexts = frameContexts(replay.steps, undefined, duos, [], false, [], false, drawnPrices(replay));
  const include = (snap: SceneState): void => {
    stateGroups(snap, groups);
    for (const key in snap.objects) {
      const o = snap.objects[key] as Obj;
      for (const n of templatesOf(o)) want.add(n);
      if (o.kind === 'minion') want.add('summonGlow').add('deathrattle').add('trigger').add('avenge').add('rally').add('splat').add('battlecry').add('dragon');
      if (o.kind === 'minion' && o.golden) want.add('dragonGolden');
      if (o.kind === 'spell') want.add('dragonSpell');
      if (o.kind === 'hero') want.add('heroSplat').add('splat');
    }
  };
  if (duos) want.add('duoPortal');
  if (duos && teamsOf(replay.steps, replay.header.summary?.partnerHeroCardId)) want.add('leaderTeam').add('teamGlow');
  replay.steps.forEach(({ frame }, i) => {
    const ctx = contexts[i] as FrameContext;
    include(snapshot(frame, ctx));
    // A golden frame, taunt or other keyword may occur only on the inactive board.
    if (duos && frame.phase === 'Combat' && frame.cards.some(c => c.side === 'P')) {
      include(snapshot(frame, { ...ctx, focus: 'L' }));
    }
    if (frame.maxGold > 0) want.add('coin');
  });
  return want;
}

/**
 * Which picture the actors of the scene's kit draw where the flat stand-ins drew a card render, so that the pictures
 * asked for ahead are the ones drawn (P4s: a tavern spell's art and a framed tile's art were first asked for in the
 * frame that showed them, a dark slot until they came). Without it, the flat actors' pictures.
 */
export interface TextureLook {
  /** A tavern spell is `Card_Play_Bacon_Spell` with the card's art (P2d), not its render. */
  spellArt: boolean;
  /** The art a leaderboard tile draws for a hero (`portraits.json`: maybe another card's), null for a pool texture. */
  tileArt?: (cardId: string) => string | null;
  /** A card drawn by its hand card actor with its portrait, not by a render (P2l's table, P4t). */
  asArt?: (o: Obj) => boolean;
  /** The card whose art a history tile cuts its portrait from (`history.json`). */
  historyArt?: (cardId: string) => string;
  /** The words picture such a card shows its name and text with (P2w), null without one. */
  words?: (o: Obj) => string | null;
  /** The picture of a signature card, drawn in place of its render and its art; null for another card. */
  signature?: (o: Obj) => string | null;
}

/** Texture URLs the objects of a scene need: portraits and renders from the pack (renders it lacks from the CDN). */
export function textureUrls(state: SceneState, pack: TexturePack, goldenOf: (id: string) => string, lang: Lang,
  look?: TextureLook): string[] {
  const out = new Set<string>();
  const art = (cardId: string): void => {
    if (validCardId(cardId) && !pack.artMissing.has(cardId)) out.add(pack.artOf?.(cardId) ?? artUrl(pack, cardId));
  };
  for (const o of Object.values(state.objects)) {
    // The heroes a reroll of the hero choice turned into others show in its step too.
    for (const h of o.history ?? []) art(h.cardId);
    // The Duos partner's hero in the end screen's frame.
    if (o.kind === 'screen' && o.look) art(o.look);
    if (!o.cardId || !validCardId(o.cardId) || o.kind === 'secret') continue;
    const signature = look?.signature?.(o);
    if (signature) {
      out.add(signature);
      const words = look?.words?.(o);
      if (words) out.add(words);
      continue;
    }
    if ((o.kind === 'hand' || o.kind === 'choice' || (o.kind === 'spell' && look?.spellArt !== true)) && look?.asArt?.(o) !== true) {
      const first = renderUrls(pack, o.golden ? goldenOf(o.cardId) : o.cardId, lang, o.premium)[0];
      if (first) out.add(first);
    } else if (o.kind === 'leader' && look?.tileArt) {
      const id = look.tileArt(o.cardId);
      if (id !== null) art(id);
    } else {
      art(o.kind === 'history' ? look?.historyArt?.(o.cardId) ?? o.cardId : o.cardId);
      const words = look?.words?.(o);
      if (words) out.add(words);
    }
  }
  return [...out];
}

/** Textures of the steps after `i` (at most `PRELOAD_STEPS`, card renders `PRELOAD_RENDER_STEPS`), asked for while step `i` is shown (AC14). */
export function aheadUrls(steps: Pick<SceneSteps, 'count' | 'snapshot'>, i: number, pack: TexturePack, goldenOf: (id: string) => string, lang: Lang,
  look?: TextureLook): string[] {
  const out = new Set<string>();
  for (let k = i + 1; k <= Math.min(i + PRELOAD_RENDER_STEPS, steps.count - 1); k++) {
    for (const url of textureUrls(steps.snapshot(k), pack, goldenOf, lang, look)) {
      if (k <= i + PRELOAD_STEPS || isRenderUrl(pack, url)) out.add(url);
    }
  }
  return [...out];
}

function prepare(t: THREE.Texture, clamp: readonly [boolean, boolean] = [false, false]): THREE.Texture {
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = clamp[0] ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapT = clamp[1] ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = anisotropy();
  return t;
}

/** The portrait cut out of a CDN render (`constructed/looks.ts`), 256 px square; the bitmap is flipped (`BITMAP_OPTIONS`). */
async function cutBitmap(image: ImageBitmap, url: string): Promise<ImageBitmap> {
  const box = artBox(url, image.width, image.height);
  if (!box) return image;
  const y = image.height - box.y - box.side;
  const out = await createImageBitmap(image, Math.round(box.x), Math.round(Math.max(0, y)), Math.round(box.side), Math.round(box.side),
    { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' });
  image.close();
  return out;
}

/** The same without ImageBitmaps: the picture drawn into a canvas. */
function cutImage(t: THREE.Texture, url: string): THREE.Texture {
  const image = t.image as (CanvasImageSource & { width: number; height: number }) | null;
  const box = image ? artBox(url, image.width, image.height) : null;
  if (!image || !box) return t;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  c.getContext('2d')?.drawImage(image, box.x, box.y, box.side, box.side, 0, 0, 256, 256);
  t.dispose();
  return new THREE.CanvasTexture(c);
}

/**
 * A Constructed card's portrait file in the pack: its own (`standardArt`), else, for a reprint without a picture of its
 * own, that of the card it reprints. The English name confirms it is that card; an id newer than the pack has none.
 */
export function constructedArt(cards: StandardCards, cardId: string): string | null {
  const own = standardArt(cards, cardId);
  if (own !== null) return own;
  const card = Object.hasOwn(cards, cardId) ? cards[cardId] : undefined;
  for (const base of reprints(cardId)) {
    if (!Object.hasOwn(cards, base) || (card && card.name?.en !== cards[base]?.name?.en)) continue;
    const art = standardArt(cards, base);
    if (art !== null) return art;
  }
  return null;
}

/** The side of a portrait made of an art of any shape: the pack's art is 512 px too. */
const ART_SIDE = 512;

/** The card API's art as the portrait meshes expect it: a square (`portraitBox`), its rest filled with the art itself. */
function squareArt(t: THREE.Texture): THREE.Texture {
  const image = t.image as (CanvasImageSource & { width: number; height: number }) | null;
  if (!image || !(image.width > 0) || !(image.height > 0)) return t;
  const c = document.createElement('canvas');
  c.width = c.height = ART_SIDE;
  const g = c.getContext('2d');
  if (!g) return t;
  const { x, y, w, h } = portraitBox(image.width, image.height);
  g.drawImage(image, 0, 0, ART_SIDE, ART_SIDE);
  g.drawImage(image, x * ART_SIDE, y * ART_SIDE, w * ART_SIDE, h * ART_SIDE);
  const square = new THREE.CanvasTexture(c);
  // A bitmap comes flipped (`BITMAP_OPTIONS`) and stays so on the canvas.
  square.flipY = t.flipY;
  return square;
}

/**
 * Whether a CDN picture has a blank portrait, `u`, `v` its middle and `r` the reach to look (shares of the picture): the
 * CDN draws a card it has no art of with a white oval. A white art would not be this even.
 */
function blankAt(t: THREE.Texture, u: number, v: number, r: number): boolean {
  const image = t.image as (CanvasImageSource & { width: number; height: number }) | null;
  if (!image || !(image.width > 1) || !(image.height > 1)) return false;
  const c = document.createElement('canvas');
  c.width = c.height = BLANK_GRID;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return false;
  const w = 2 * r * image.width, h = 2 * r * image.height;
  g.drawImage(image, u * image.width - w / 2, (t.flipY ? v : 1 - v) * image.height - h / 2, w, h, 0, 0, BLANK_GRID, BLANK_GRID);
  return blankPixels(g.getImageData(0, 0, BLANK_GRID, BLANK_GRID).data);
}

const BLANK_GRID = 8;
/** The middle of the portrait in a CDN card render (`artBox` of a minion). */
const PORTRAIT_AT = [189 / 360, 149 / 497] as const;

/**
 * The scene's own card back until the pack has one (P4r, `card.back`): a purple card with a gold rim and a round emblem,
 * in a card render's footprint (pack renders: x 4-91 %, y 8-89 %) so it sits as the cards beside it.
 */
function cardBack(): THREE.Texture {
  const w = 360;
  const h = 546;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) {
    const [x0, y0, x1, y1] = [0.05 * w, 0.09 * h, 0.9 * w, 0.88 * h];
    const r = 22;
    const round = (inset: number): void => {
      g.beginPath();
      g.roundRect(x0 + inset, y0 + inset, x1 - x0 - 2 * inset, y1 - y0 - 2 * inset, Math.max(4, r - inset));
    };
    const fill = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, h / 2);
    fill.addColorStop(0, '#5a3d8f');
    fill.addColorStop(1, '#22163f');
    round(0);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = '#c99a3e';
    round(6);
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = '#f1d27e';
    round(20);
    g.stroke();
    g.beginPath();
    g.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
    g.fillStyle = '#2d1f52';
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = '#d9ab49';
    g.stroke();
    g.beginPath();
    g.arc(w / 2, h / 2, 28, 0, Math.PI * 2);
    g.fillStyle = '#d9ab49';
    g.fill();
  }
  return prepare(new THREE.CanvasTexture(c), [true, true]);
}

/** What the ovals of the portrait actors show of a stand-in's width: its name stays inside. */
const STAND_IN_NAME = 0.52;

/**
 * A portrait's place without its picture: a worn bronze plate with a rim of light, plainly not a card's art and never
 * the black hole an empty slot looked like in a minion's frame.
 */
function plate(g: CanvasRenderingContext2D, w: number, h: number): void {
  const fill = g.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h / 2, w * 0.62);
  fill.addColorStop(0, '#8f714b');
  fill.addColorStop(0.55, '#614832');
  fill.addColorStop(1, '#38271a');
  g.fillStyle = fill;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(241, 210, 126, 0.28)';
  g.lineWidth = w / 64;
  for (const r of [0.2, 0.3]) {
    g.beginPath();
    g.ellipse(w / 2, h / 2, w * r, h * r * 1.35, 0, 0, 2 * Math.PI);
    g.stroke();
  }
}

/** Only the loading slot has no name. An old hand card may still have its portrait in the current pack. */
function standIn(name: string | null, w: number, h: number, rim: boolean, portrait?: THREE.Texture): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = PALETTE.slotEmpty;
    if (rim) {
      // A card render's own footprint in its picture (pack renders: x 4-91 %, y 8-89 %): a stand-in in the hand is no
      // taller than the cards beside it.
      const [x0, y0, x1, y1] = [0.04 * w, 0.085 * h, 0.905 * w, 0.885 * h];
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeStyle = PALETTE.acting;
      g.lineWidth = 8;
      g.strokeRect(x0 + 4, y0 + 4, x1 - x0 - 8, y1 - y0 - 8);
    } else {
      plate(g, w, h);
    }
    if (portrait) {
      g.save();
      const side = w * 0.79;
      g.translate(w * 0.4725, h * (name === '?' ? 0.48 : 0.38));
      g.beginPath();
      g.ellipse(0, 0, side * 0.44, side * 0.5, 0, 0, 2 * Math.PI);
      g.clip();
      // The decoder worker already flips its bitmaps for WebGL. Canvas expects them upright.
      if (!portrait.flipY) g.scale(1, -1);
      g.drawImage(portrait.image as CanvasImageSource, -side / 2, -side / 2, side, side);
      g.strokeStyle = PALETTE.acting;
      g.lineWidth = 9;
      g.stroke();
      g.restore();
    }
    const unknown = name === '?';
    const font = (px: number): void => { g.font = `700 ${Math.round(px)}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`; };
    const room = w * (rim ? 0.8 : STAND_IN_NAME);
    let em = w / (unknown ? 2 : 9);
    font(em);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const words = name && !(unknown && portrait) ? name.replace(/(\S)-(?=\S)/g, '$1- ').split(/\s+/) : [];
    // A long word is written smaller, down to two thirds; past that `fillText` squeezes it.
    const widest = Math.max(0, ...words.map((word) => g.measureText(word).width));
    if (!rim && !unknown && widest > room) font(em *= Math.max(2 / 3, room / widest));
    const lines: string[] = [];
    for (const word of words) {
      const last = lines[lines.length - 1];
      const joined = last && /\S-$/.test(last) ? last + word : `${last ?? ''} ${word}`;
      if (last !== undefined && g.measureText(joined).width < room) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    const shown = lines.slice(0, 3);
    const lh = em * 1.125;
    shown.forEach((line, i) => {
      const y = h * (portrait ? 0.742 : 0.5) + (i - (shown.length - 1) / 2) * lh;
      g.lineWidth = 6;
      g.strokeStyle = PALETTE.statOutline;
      g.strokeText(line, w / 2, y, room);
      g.fillStyle = unknown ? PALETTE.acting : PALETTE.sceneText;
      g.fillText(line, w / 2, y, room);
    });
  }
  const t = new THREE.CanvasTexture(c);
  return prepare(t, [true, true]);
}

/**
 * The card data: what the player passed (`SceneOptions.cards`); `null` (the player could not load it) gives no
 * data and no download; absent, the pack's cards.json is fetched.
 */
export async function resolveCards(given: unknown, pack: Pick<PackInfo, 'base' | 'cardsFile'>): Promise<CardsJson> {
  if (given === undefined) return loadCards(pack);
  if (given === null) return {};
  if (typeof given !== 'object' || Array.isArray(given)) throw new PackError('cards: not an object');
  return given as CardsJson;
}

async function loadCards(pack: Pick<PackInfo, 'base' | 'cardsFile'>): Promise<CardsJson> {
  if (!pack.cardsFile) return {};
  let data: unknown;
  try {
    data = JSON.parse(await fetchText(new URL(pack.cardsFile, pack.base).href, MAX_CARDS_BYTES));
    if (data === null) throw new Error('null');
  } catch (e) {
    throw new PackError(`cards.json: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  return resolveCards(data, pack);
}

/**
 * The pack's number atlas of the language (`numbersByLang`, else `numbers`) within the download deadlines (review
 * m13); without it, the canvas atlas.
 */
async function loadDigits(pack: PackInfo, loader: THREE.TextureLoader, lang: Lang): Promise<Digits> {
  const numbers = pack.numbersByLang[lang] ?? pack.numbers;
  if (!numbers) return canvasDigits();
  const { outline } = numbers;
  const [own, sharp] = await Promise.all([loadAtlas(numbers, loader), outline ? loadAtlas(outline, loader) : null]);
  if (!own) {
    sharp?.texture.dispose();
    return canvasDigits();
  }
  return new Digits(own.font, own.texture, sharp && outline ? { ...sharp, spread: outline.spread } : null);
}

/** An atlas's descriptor and picture; null when either does not come. */
async function loadAtlas(files: { fnt: string; png: string }, loader: THREE.TextureLoader): Promise<{ font: BmFont; texture: THREE.Texture } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const picture = loader.loadAsync(files.png);
  try {
    const [fnt, texture] = await Promise.all([
      fetchText(files.fnt),
      Promise.race([picture, new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject(new Error(`${files.png}: not loaded`)); }, HEADERS_MS + STALL_MS);
      })]),
    ]);
    texture.colorSpace = THREE.NoColorSpace;
    return { font: parseFnt(fnt), texture };
  } catch {
    // A picture that still arrives is not used.
    void picture.then((t) => { t.dispose(); }, () => undefined);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export { supportsWebGL2 } from './webgl.ts';

export function createScene(canvas: HTMLCanvasElement, o: SceneOptions): Promise<ReplayScene> {
  return createSceneWith(canvas, o, { kit: loadKit, view: (c, ctx) => new SceneView(c, ctx, o.quality) });
}

/** What `createSceneWith` needs of the view: the parts of `SceneView` the scene calls. */
export type SceneViewPart = Pick<SceneView, 'warmUp' | 'resize' | 'draw' | 'frameBox' | 'screenOf' | 'dispose'>
  & Partial<Pick<SceneView, 'add' | 'pixels' | 'prepare' | 'dropAhead' | 'probe' | 'plan' | 'order' | 'unprimed' | 'prime' | 'before' | 'setAppearance' | 'moment' | 'tableTime' | 'rope' | 'hops' | 'compactGpu' | 'lowQuality' | 'softwareRenderer' | 'setQuality'>> & {
  renderer: Pick<SceneView['renderer'], 'initTexture'> & { info: { programs?: unknown[] | null } };
};

/** The pieces of `createScene` that need WebGL or the network: replaced in the tests of its failure paths. */
export interface SceneDeps {
  kit: typeof loadKit;
  view: (canvas: HTMLCanvasElement, ctx: ActorContext) => SceneViewPart;
}

export async function createSceneWith(canvas: HTMLCanvasElement, o: SceneOptions, deps: SceneDeps): Promise<ReplayScene> {
  if (!supportsWebGL2(canvas.ownerDocument)) throw new Error('webgl-unavailable');
  const page = typeof location === 'undefined' ? 'http://localhost/' : location.href;
  const pack = readPack(o.pack.baseUrl, o.pack.manifest, page);
  const events = new SceneEvents();
  const emit = (event: SceneEvent, detail: string): void => { events.emit(event, detail); };

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const pictures = new THREE.ImageLoader();
  pictures.setCrossOrigin('anonymous');
  // A Constructed replay plays with particles on P2l's table (P4t), without them on P4r's stand-ins.
  const constructed = isConstructed(o.replay);
  // P2l's standard/cards.json for a Constructed replay; with the pack's standard table, the game is drawn on it (P4t).
  const standard: StandardCards = constructed && typeof o.standardCards === 'object' && o.standardCards !== null && !Array.isArray(o.standardCards)
    ? o.standardCards : {};
  const stdWanted = constructed && hasStandardBoard(o.pack.manifest) && Object.keys(standard).length > 0 ? stdLook(standard) : undefined;
  // The particles are optional: read beside the kit, waited for at most `FX_WAIT_MS` past it, a failure is an event.
  const particles = constructed && !stdWanted ? null : fetchParticles(particlesUrl(o.pack.manifest, pack.base));
  particles?.catch(() => undefined);
  // Set once the playback exists: an arrived texture redraws the scene (it draws on demand under reduced motion).
  let redraw = (): void => undefined;
  // Set with the upload queue: a texture freed before its turn leaves it.
  let forget: (t: THREE.Texture) => void = () => undefined;
  // Set once the renderer exists: a card texture goes to the GPU when it arrives, not in the frame that shows it.
  let upload: (t: THREE.Texture) => void = () => undefined;
  // Set when the scene let go of everything (dispose or a rejected createScene): late arrivals are dropped.
  let released = false;

  // Images are decoded in a worker (ImageBitmap, flipped there as TextureLoader's images are flipped on upload) and go
  // to the GPU when they arrive: neither happens in the frame that first shows them (AC14). WebKit's are `<img>`s.
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const decoded: Pictures | null = isWebKit(ua) ? new PictureElements()
    : imageBitmapsWork(ua, typeof createImageBitmap === 'function') ? new Bitmaps(decodeWorker()) : null;
  const freeTexture = (t: THREE.Texture): void => {
    forget(t);
    t.dispose();
    if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close();
  };

  // Fixed textures of the tables and actors (required) and the pack's flat images (optional, a failure is silent).
  const fixed = new FixedTextures<THREE.Texture>({
    make: (_url, clamp) => {
      const t = prepare(new THREE.Texture(), clamp);
      // An ImageBitmap comes flipped already (`BITMAP_OPTIONS`).
      if (decoded?.flipped) t.flipY = false;
      return t;
    },
    fill: (url, t, done) => {
      if (!decoded) {
        // An <img> has no deadline of its own: past the scene's, the step goes on without it; it is used if it comes.
        const late = setTimeout(() => { done(false, true); }, HEADERS_MS + STALL_MS);
        pictures.load(url, (image) => {
          clearTimeout(late);
          t.image = image;
          t.needsUpdate = true;
          if (!released) upload(t);
          done(true);
        }, undefined, () => {
          clearTimeout(late);
          done(false);
        });
        return;
      }
      decoded.load(url).then((image) => {
        if (released) {
          if ('close' in image) image.close();
          return;
        }
        t.image = image;
        t.needsUpdate = true;
        upload(t);
        done(true);
      }, (e: unknown) => { if (!released) done(false, e instanceof Timeout); });
    },
    arrived: () => { redraw(); },
    fatal: (url) => { emit('pack-error', url); },
    late: (url) => { emit('missing-art', url); },
  });
  // Texture keys by group (`textureGroup`), as the warm-up and the particles named them; loaded when a step needs them.
  const groups = new Map<string, Set<string>>();
  const name = (group: string, url: string, clamp: readonly [boolean, boolean]): void => {
    let keys = groups.get(group);
    if (!keys) groups.set(group, (keys = new Set<string>()));
    keys.add(FixedTextures.key(url, clamp));
  };
  const keysOf = (names: Iterable<string>): string[] => {
    const out: string[] = [];
    for (const n of names) for (const k of groups.get(n) ?? []) out.push(k);
    return out;
  };
  // The particle effects the replay can play (K3b): their meshes before the first step, asked for beside the kit's as
  // soon as the section is read (P4g), their textures with their group.
  let sectionRead: (section: SecScene | null) => void = () => undefined;
  const section = new Promise<SecScene | null>((r) => { sectionRead = r; });
  // The texture groups the game's steps draw: the looks to draw first ahead of them (`SceneView.plan`).
  const looksWanted = new Set<string>([textureGroup({ kind: 'screen', key: KEYS.preview })]);
  const templates = neededTemplates(o.replay, stdWanted, looksWanted);
  const kitLoad = deps.kit(pack.scene, pack.models, pack.base, templates,
    sectionRead, o.sectionReads, (ref) => { if (!released) fixed.get(ref.url, ref.clamp, true); });
  kitLoad.then((k) => { sectionRead(k.section ?? null); }, () => { sectionRead(null); });
  // The clip index from the manifest, whatever the kit hands over (review P4h M2).
  const clipIndex = pack.scene.kind === 'section' ? pack.scene.clipFiles ?? null : null;
  const bgReplay: BgReplay | null = isConstructed(o.replay) ? null : o.replay;
  const wantedFx = isConstructed(o.replay)
    ? new Set([...cnNeededEffects(o.replay), ...(stdWanted ? standingEffects(o.replay, stdWanted) : [])])
    : new Set([...neededEffects(o.replay), ...tileEffects(templates.has('leaderTeam')), AURA]);
  // The finishers the replay's combats end with (docs/finishers.md): none without the field or in an older pack.
  const finisherLoad = bgReplay && particles ? loadFinishers(finishersUrl(o.pack.manifest, pack.base), pack.base, bgReplay) : null;
  finisherLoad?.catch(() => undefined);
  const fxLoad = particles === null ? Promise.resolve(null) : section.then((sec) => loadFx(particles, sec, pack.base, wantedFx, (url, clamp) => {
    name(FX_GROUP, url, clamp);
    return fixed.ref(url, clamp, false);
  }, clipIndex, bgReplay !== null, finisherLoad))
    .catch((e: unknown) => {
      emit('missing-art', `particles: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
  // The signature cards of the replay: nothing is asked for without one.
  const signatureLoad = stdWanted && isConstructed(o.replay)
    ? loadSignatures(o.pack.manifest, pack.base, o.replay, (url) => fetchJson<unknown>(url)).catch((e: unknown) => {
      if (!released) emit('missing-art', `signature: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }) : null;
  let signatures: Awaited<ReturnType<typeof loadSignatures>> = null;
  let cards: CardsJson;
  let kit: Awaited<ReturnType<SceneDeps['kit']>>;
  let digits: Digits;
  try {
    [cards, kit, digits] = await Promise.all([resolveCards(o.cards, pack), kitLoad, loadDigits(pack, loader, o.lang)]);
    signatures = signatureLoad && await signatureLoad;
    if (signatures) await signatureKit(kit, signatures);
  } catch (e) {
    released = true;
    decoded?.dispose();
    for (const t of fixed.all()) freeTexture(t);
    throw e;
  }
  const goldenOf = (id: string): string => constructed ? id : cards[id]?.golden ?? id;
  // The pack as the replay's cards read it: a Constructed card the pack does not know is not asked of it (P4r).
  let types: Map<string, string> | undefined;
  const typeOf = (id: string): string => (types ??= cardTypes(o.replay)).get(id) ?? '';
  // Drawn on P2l's table when the kit has it (a scene section without it keeps P4r's stand-ins).
  const drawnStd = stdWanted && kit.templates['std:board'] ? stdWanted : undefined;
  const listed = signatures?.book;
  const std = drawnStd && listed ? { ...drawnStd, signature: (id: string): boolean => listed.of(id) !== undefined } : drawnStd;
  const stdText: StandardText = std && typeof o.standardText === 'object' && o.standardText !== null ? o.standardText : {};
  const cardImageBase = o.cardImageBase ?? CARD_IMAGE_BASE;
  const artFile = (id: string): string | null => constructedArt(standard, id);
  const artMissing = constructed ? new Set([...pack.artMissing].filter((id) => artFile(id) === null)) : pack.artMissing;
  const imagePack = { ...pack, artMissing, cardImageBase };
  const local: TexturePack = constructed
    ? constructedPack(imagePack, (id) => cards[id] !== undefined, artFile, typeOf)
    : Object.keys(cards).length > 0 ? retiredOut(imagePack, (id) => cards[id] !== undefined, typeOf) : imagePack;
  const portraits = new Portraits();
  const remote = cardImageBase === CARD_IMAGE_BASE;
  const texPack: TexturePack = remote
    ? { ...local, artMissing: new Set(), artOf: id => CARD_DATA + id } : local;
  /** The card's portrait without the card API: a file of the pack, else cut out of the CDN's render of it. */
  const ownArt = (id: string): string | null => local.artMissing.has(id) ? null : local.artOf?.(id) ?? artUrl(local, id);
  const packHas = (id: string): boolean => ownArt(id)?.includes(ART_MARK) === false;
  const nameOf = (id: string): string => standard[id]?.name?.[o.lang] ?? cards[id]?.name?.[o.lang] ?? cards[id]?.name?.ru ?? '';
  // The pictures the kit's actors draw (`SpellTokenActor`, `LeaderActor.frameTile`): those are asked for ahead (P4s).
  const look: TextureLook = { spellArt: kit.templates.bobSpell !== undefined };

  const history = kit.history;
  if (history) look.historyArt = (id) => history.art(id);
  if (kit.templates.leaderTile) {
    look.tileArt = (id) => {
      if (remote && !packHas(id)) return id;
      const tile = kit.portraits?.tile(id) ?? null;
      return tile?.tex && kit.poolTexture?.(tile.tex) ? null : tile?.art ?? id;
    };
  }
  /**
   * A fixed texture for what is built: loaded at once, or for the warm-up's `group` only named.
   * Preparing actual actors below starts their exact textures while the warm-up compiles.
   */
  const fixedIn = (group: string | null, url: string, clamp: readonly [boolean, boolean], required: boolean): THREE.Texture => {
    if (group === null) return fixed.get(url, clamp, required);
    name(group, url, clamp);
    return fixed.ref(url, clamp, required);
  };
  const image = (key: string, group: string | null = null): THREE.Texture | null => {
    const url = pack.images[key];
    return url ? fixedIn(group, url, [true, true], false) : null;
  };

  // Card textures: at most 256, the least recently used one disposed (AC14).
  const decodeCard = async (url: string, art = false): Promise<THREE.Texture> => {
    let t: THREE.Texture;
    if (decoded) {
      // Card renders at about the width they are seen at, not the pack's 512: half the GPU memory (review P2c m8).
      const image = await decoded.load(url, art ? ART_SIDE : isRenderUrl(texPack, url) ? RENDER_TEXTURE_WIDTH : undefined);
      const cut = url.includes(ART_MARK);
      t = new THREE.Texture(cut && 'close' in image ? await cutBitmap(image, url) : image);
      t.flipY = !decoded.flipped;
      t.needsUpdate = true;
      if (cut && !('close' in image)) t = cutImage(t, url);
    } else {
      t = await loader.loadAsync(url);
      if (url.includes(ART_MARK)) t = cutImage(t, url);
    }
    // A picture of a scene that let go (dispose, or a rejected createScene whose canvas another scene now uses) never
    // reaches the GPU (review m15, QA Q9).
    if (released) {
      freeTexture(t);
      throw new Error(`${url}: arrived after the scene was released`);
    }
    return t;
  };
  const refuse = (t: THREE.Texture, url: string, why: string): never => {
    freeTexture(t);
    throw new Error(`${url}: ${why}`);
  };
  const loadPortrait = (id: string): Promise<THREE.Texture> => firstPortrait(ownArt(id), () => portraits.get(id), async (url, api) => {
    const t = await decodeCard(url, api);
    if (url.includes(ART_MARK) && blankAt(t, 0.5, 0.5, 0.18)) refuse(t, url, 'a card without its art');
    if (!api) return t;
    const square = squareArt(t);
    if (square !== t) freeTexture(t);
    square.userData.manacost = true;
    return square;
  }, () => !released);
  const cardPictures = refusingBareArt({
    load: async (url) => {
      const t = await decodeCard(url);
      if (url.startsWith(cardImageBase) && blankAt(t, ...PORTRAIT_AT, 0.1)) refuse(t, url, 'a card without its art');
      return t;
    },
    dispose: freeTexture,
  }, (t) => t.image as { width: number; height: number }, cardImageBase);
  const loadCard = async (url: string): Promise<THREE.Texture> => {
    // A portrait cut out of a CDN render takes the bare art whole: no refusal (P4r).
    const t = url.startsWith(CARD_DATA) ? await loadPortrait(url.slice(CARD_DATA.length))
      : url.includes(ART_MARK) ? await decodeCard(url) : await cardPictures.load(url);
    prepare(t, [true, true]);
    upload(t);
    return t;
  };
  const cache = new TextureCache<THREE.Texture>({ load: loadCard, dispose: freeTexture }, TEXTURE_CAPACITY);
  const cardTextures = new CardTextures<THREE.Texture>({
    cache,
    artUrl: (id) => texPack.artOf?.(id) ?? artUrl(texPack, id),
    renderUrls: (id, premium) => renderUrls(texPack, id, o.lang, premium),
    artMissing: texPack.artMissing,
    hasLocalArt: (id) => Object.hasOwn(cards, id) || (constructed ? artFile(id) !== null : Object.hasOwn(pack.artAlias, id)),
    standIn: (name, render, portrait) => (render ? standIn(name, 360, 546, true, portrait) : standIn(name, 256, 256, false)),
    nameOf,
    arrived: () => { redraw(); },
    missing: (id) => { emit('missing-art', id); },
    dispose: freeTexture,
  });

  /** No render of the card in this language: the scene draws it itself (`StdCardActor`), if it can. */
  const faceless = (id: string, premium?: number): boolean => renderUrls(texPack, id, o.lang, premium).length === 0;
  if (std) {
    // Such a card's art and words come ahead, instead of its render.
    look.asArt = (ob) => (ob.kind === 'hand' || ob.kind === 'choice') && readLook(ob.look).cardClass !== '' && faceless(ob.cardId, ob.premium);
    const whole = (ob: Obj): boolean => ob.kind === 'hand' || ob.kind === 'choice' || ob.kind === 'spell';
    look.signature = (ob) => signatureOf(ctx, ob, whole(ob) ? 'hand' : 'play')?.url ?? null;
    look.words = (ob) => ((look.asArt?.(ob) === true || (ob.premium === SIGNATURE && look.signature?.(ob) && whole(ob))) && pack.words?.layout[o.lang]?.[readLook(ob.look).type] ? cardWordsOf(ob.cardId) : null);
  }

  // The card back, made once (the pack's `card.back` image when P2l has it).
  let back: THREE.Texture | null = null;
  const texts = new Map<string, (NonNullable<ReturnType<NonNullable<ActorContext['text']>>> & { url: string }) | null>();
  const text = (key: string, group: string | null): ReturnType<NonNullable<ActorContext['text']>> => {
    let entry = texts.get(key);
    if (entry === undefined) {
      const pic = textPicture(o.pack.manifest, pack.base, o.lang, key);
      entry = pic ? { texture: fixedIn(group, pic.url, [true, true], false), size: pic.size, box: pic.box, url: pic.url } : null;
      texts.set(key, entry);
    } else if (entry) {
      fixedIn(group, entry.url, [true, true], false);
    }
    return entry;
  };
  // The hand cards' words pictures (P2w): URLs made once per card, loads the actors wait for.
  const wordsUrls = new Map<string, string | null>();
  const cardWordsOf = (id: string): string | null => {
    let u = wordsUrls.get(id);
    if (u === undefined) wordsUrls.set(id, (u = pack.words ? wordsUrl(pack.words, pack.base, id, o.lang) : null));
    return u;
  };
  const wordsAsked = new Set<string>();
  // The standard game's prefab clips (the weapon's sheath doors), by name once they have arrived.
  const stdClips = new Map<string, Clip>();
  // The clips of the looks that change on the table (`render/changes.ts`).
  const detailClips = new Map<string, Clip>();
  const ctx: ActorContext = {
    kit,
    lightSource: (o.pack.manifest as { scene?: { lighting?: unknown } }).scene?.lighting,
    tex: (ref: TexRef) => fixed.get(ref.url, ref.clamp, true),
    digits,
    lang: o.lang,
    phone: phoneScreen(canvas.ownerDocument.defaultView?.screen),
    partnerWord: partnerWord(o.strings, o.lang),
    art: (cardId) => cardTextures.art(cardId),
    ...(remote && { tileArt: (id: string) => {
      if (packHas(id)) return null;
      const t = cardTextures.art(id);
      return t.userData.manacost === true ? t : null;
    } }),
    render: (cardId, premium) => cardTextures.render(cardId, premium),
    renderFailed: (id, premium) => cardTextures.renderFailed(id, premium),
    back: () => (back ??= image('card.back') ?? cardBack()),
    image,
    goldenOf,
    heroOf: skinHero(cards),
    actor: std ? (kind, c) => stdActor(kind, c) ?? screenActor(kind, c) : screenActor,
    clip: (name: string) => stdClips.get(name) ?? detailClips.get(name),
    ...(std && {
      dying: true,
      cardName: (id: string) => standard[id]?.name?.[o.lang] ?? standard[id]?.name?.ru ?? '',
      cardText: (id: string) => stdText[id] ?? null,
      cardMarks: (id: string) => ({ races: standard[id]?.races?.length ?? 0, runes: runeList(standard[id]?.runeCost) }),
      upload: (t: THREE.Texture) => { if (!released) upload(t); },
      words: (id: string, type: string) => {
        const layout = pack.words?.layout[o.lang]?.[type];
        const url = layout ? cardWordsOf(id) : null;
        if (!layout || !url || cache.hasFailed(url)) return undefined;
        const t = cache.peek(url);
        if (t) return { texture: t, layout };
        if (!wordsAsked.has(url)) {
          wordsAsked.add(url);
          void cache.get(url).then(() => { wordsAsked.delete(url); if (!released) redraw(); });
        }
        return null;
      },
    }),
    ...(std && listed && {
      signature: {
        ...signaturePictures(listed, cache, {
          dark: () => cardTextures.art(''), without: (id) => cardTextures.art(id), arrived: () => { if (!released) redraw(); },
        }),
        renders: [...signatures?.ids ?? []].some((id) => !faceless(id)),
      },
    }),
    text: (key) => text(key, null),
    lazy: (group) => ({
      ...ctx,
      tex: (ref: TexRef) => fixedIn(group, ref.url, ref.clamp, true),
      image: (key) => image(key, group),
      text: (key) => text(key, group),
    }),
  };
  // The tables' corners turn by their clips once these have arrived; until then (or if they fail) they stand still.
  const screens = kit.screens;
  if (screens) {
    Promise.resolve()
      .then(() => loadCornerClips(screens, o.pack.manifest, pack.base, (url) => fetchJson<unknown>(url)))
      .catch((e: unknown) => { if (!released) emit('missing-art', `clips: ${e instanceof Error ? e.message : String(e)}`); });
  }

  Promise.resolve()
    .then(() => loadInstanceClips(o.pack.manifest, pack.base, detailClipFiles(templates), detailClips, (url) => fetchJson<unknown>(url)))
    .then(() => { if (!released) redraw(); })
    .catch((e: unknown) => { if (!released) emit('missing-art', `clips: ${e instanceof Error ? e.message : String(e)}`); });

  if (std && isConstructed(o.replay)) {
    const instances = stdClipInstances(o.replay);
    Promise.resolve()
      .then(() => loadInstanceClips(o.pack.manifest, pack.base, instances, stdClips, (url) => fetchJson<unknown>(url)))
      .then(() => signatures && signatureClips(o.pack.manifest, pack.base, signatures, detailClips, (url) => fetchJson<unknown>(url)))
      .then(() => { if (!released) redraw(); })
      .catch((e: unknown) => { if (!released) emit('missing-art', `clips: ${e instanceof Error ? e.message : String(e)}`); });
  }

  let fx: SceneFx | null = null;
  let appearance: Appearance | undefined;
  // Textures, geometry and the digit atlas are freed while the renderer still knows them (after renderer.dispose()
  // three no longer deletes them on the GPU).
  const releaseAssets = (): void => {
    released = true;
    portraits.dispose();
    appearance?.dispose();
    decoded?.dispose();
    fx?.dispose();
    upload = () => undefined;
    cache.clear();
    cardTextures.dispose();
    for (const t of fixed.all()) freeTexture(t);
    back?.dispose();
    digits.dispose();
    disposeKit(kit);
  };
  let view: SceneViewPart;
  try {
    view = deps.view(canvas, ctx);
    // Early board pictures were requested before the view could query the GPU.
    for (const texture of fixed.all()) texture.anisotropy = anisotropy();
  } catch {
    releaseAssets();
    throw new Error('webgl-unavailable');
  }
  // A rejected createScene keeps the canvas's context, so the player can try again on the same canvas (review M5).
  const giveUp = (): void => {
    releaseAssets();
    view.dispose(false);
  };
  const idle = (fn: (deadline?: IdleDeadline) => void): void => {
    const run = (deadline?: IdleDeadline): void => { if (!released) fn(deadline); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 250 });
    else setTimeout(run, 0);
  };
  // The next step's new objects get their actors in idle time while a step plays (`SceneView.prepare`, P4g).
  let ahead: Obj[] = [];
  let building = false;
  const buildAhead = (): void => {
    if (building) return;
    building = true;
    idle((deadline) => {
      building = false;
      // One actor an idle period at least, more while it lasts.
      while (ahead.length > 0) {
        const o = ahead.shift() as Obj;
        if (view.prepare?.(o) && (deadline?.timeRemaining() ?? 0) < 4) break;
      }
      if (ahead.length > 0) buildAhead();
    });
  };
  // Pictures go to the GPU one a frame, after its draw: three at once made a 70 ms frame at CPU x4 (QA K3b, step 374;
  // uploading in idle callbacks measured worse). A picture drawn before its turn is uploaded by that draw, as before.
  const uploads: THREE.Texture[] = [];
  upload = (t) => { uploads.push(t); };
  const uploadOne = (): void => {
    const t = uploads.shift();
    if (t) view.renderer.initTexture(t);
  };
  // A picture freed while it waits (evicted from the cache, its bitmap closed) never goes up (review m11).
  forget = (t) => {
    const k = uploads.indexOf(t);
    if (k >= 0) uploads.splice(k, 1);
  };
  let steps: SceneSteps;
  /** What never stands still on a table goes by the game's time (`living.ts`), as long as the device has frames to spare. */
  let matchClock: MatchClock | null = null;
  /** The turns' ropes on that time, when the file has them. */
  let ropes: Ropes | null = null;
  /** The step before `i`, whose turn may have run out under the rope: a pack without the rope has neither its smoke nor its shake. */
  const before = (i: number): CnStep | undefined => (kit.templates.rope && isConstructed(o.replay) ? o.replay.steps[i - 1] : undefined);
  let probe: () => void;
  try {
    // A Constructed game's stats are compared with P2l's card data (the Battlegrounds cards.json knows none of them).
    // Only the recorded cards and Discover offers need stat comparisons.
    let book: CardBook = cards;
    if (constructed && Object.keys(standard).length > 0) {
      const ids = new Set<string>();
      for (const { frame } of o.replay.steps) {
        for (const card of frame.cards) ids.add(card.cardId);
        if (frame.actor) ids.add(frame.actor.cardId);
        if (frame.target) ids.add(frame.target.cardId);
        for (const id of frame.choice?.options ?? []) ids.add(id);
      }
      book = standardBook(standard, ids);
    }
    steps = sceneSteps(o.replay, book, std, kit.history?.layout);
    if (steps instanceof StepScenes) steps.showDuos({ teams: kit.templates.leaderTeam !== undefined, portal: kit.templates.duoPortal !== undefined });
    if (std || bgReplay) {
      const timed = steps;
      matchClock = new MatchClock({ count: timed.count, length: (i) => timed.duration(i) });
      if (std && isConstructed(o.replay) && hasRope(o.replay)) ropes = new Ropes(o.replay.steps, matchClock);
    }
    // The view registered the board earlier. Ask for its pictures while the particles come.
    if (steps.count > 0) void fixed.load(keysOf([boardGroup(steps.snapshot(0).board)]));
    // On P2l's table its own actors are the probes, with the minions and the screens of a Discover.
    const warmProbes = std ? [...probes().filter((p) => p.kind === 'minion' || p.kind === 'screen'), ...stdProbes(isConstructed(o.replay) && hasCorpses(o.replay)),
      ...(signatures ? signatureProbes(signatures, std) : [])] : probes(!isConstructed(o.replay) && drawnPrices(o.replay).length > 0);
    // The first step's own actors: its card art and word pictures are asked for now, not in its first frame.
    if (steps.count > 0) for (const ob of Object.values(steps.snapshot(0).objects)) view.prepare?.(ob);
    // The probes name the remaining textures. Still frames only need the real actors.
    // A seek or preview can beat the idle callback.
    probe = () => {
      view.probe?.(warmProbes);
      probe = () => undefined;
    };
    if (!view.prepare) probe();
    const firstBoard = steps.snapshot(0).board;
    const stand = (effects: SceneFx): void => {
      if (std && isConstructed(o.replay)) effects.standing = new StandingFx(standingFx(o.replay, std, (i, key, prop) => steps.timeline(i).tracks.find((t) => t.key === key && t.prop === prop)?.start ?? 0), effects.defs);
      else if (steps instanceof StepScenes) effects.standing = new StandingFx([...tileStanding(steps.replay.steps, steps.contexts), ...portalStanding(steps.replay.steps, steps.contexts),
        ...bgAuras(steps.replay.steps, steps.contexts)], effects.defs);
      const sparks = effects.defs.get(ROPE_FX);
      if (ropes && sparks) effects.rope = new RopeSparks(ropes, sparks);
    };
    // The minions' hops under a heavy blow; without them (an older pack) they shake in place.
    if (!o.reducedMotion && view.hops && [...wantedFx].some((effect) => effect in HOPS)) {
      loadInstanceClips(o.pack.manifest, pack.base, [HOP_CLIPS], view.hops, (url) => fetchJson<unknown>(url))
        .catch((e: unknown) => { if (!released) emit('missing-art', `clips: ${e instanceof Error ? e.message : String(e)}`); });
    }
    const isLowStart = view.lowQuality === true;
    // The words on a secret's banner are asked for ahead: it is there for 2.5 s.
    const fxWords = (key: string): ReturnType<typeof text> => text(key, null);
    if ([...wantedFx].some(isSecretBanner)) SECRET_WORDS.forEach(fxWords);
    const attachFx = (loadedFx: SceneFx): void => {
      fx = loadedFx;
      if (view.add) {
        view.add(loadedFx.group);
        loadedFx.group.visible = view.lowQuality !== true;
        if ('before' in view) view.before = (r) => { loadedFx.prerender(r); };
      }
      if (steps instanceof StepScenes) loadedFx.bind(steps);
      else if (std && steps instanceof ConstructedScenes) {
        const cn = steps;
        loadedFx.bindEvents(cn, (i) => {
          const step = cn.replay.steps[i];
          return step ? cnFxEvents(cn.timeline(i), step, i, before(i)) : [];
        });
      }
      loadedFx.art = (cardId) => cardTextures.art(cardId);
      loadedFx.digits = digits;
      stand(loadedFx);
      loadedFx.words = fxWords;
    };
    if (isLowStart) {
      // In low quality particles are disabled, so do not block first frame waiting for particle meshes/clips.
      steps.stars = false;
      void fxLoad.then((f) => {
        if (!f) return;
        if (released) {
          f.dispose();
          return;
        }
        attachFx(f);
      });
      await view.warmUp(firstBoard, o.reducedMotion);
    } else {
      let late: ReturnType<typeof setTimeout> | undefined;
      fx = await Promise.race([fxLoad, new Promise<null>((r) => { late = setTimeout(() => { r(null); }, FX_WAIT_MS); })]);
      clearTimeout(late);
      if (!fx) {
        // Too late for the first step: played without particles; what still arrives is freed.
        void fxLoad.then((f) => {
          if (!f) return;
          f.dispose();
          emit('missing-art', 'particles: not loaded in time');
        });
      }
      if (fx && view.add) {
        view.add(fx.group);
        // The effects' render textures (the frost nova's wipe) before each frame.
        const effects = fx;
        if ('before' in view) view.before = (r) => { effects.prerender(r); };
      }
      steps.stars = fx?.defs.has('end.round.hero') ?? false;
      if (fx && steps instanceof StepScenes) steps.strikes = fx.strikes;
      await view.warmUp(firstBoard, o.reducedMotion);
      if (steps instanceof StepScenes) fx?.bind(steps);
      else if (std && steps instanceof ConstructedScenes) {
        const cn = steps;
        fx?.bindEvents(cn, (i) => {
          const step = cn.replay.steps[i];
          return step ? cnFxEvents(cn.timeline(i), step, i, before(i)) : [];
        });
      }
      if (fx) fx.art = (cardId) => cardTextures.art(cardId);
      if (fx) fx.digits = digits;
      if (fx) fx.words = fxWords;
    }
    if (fx) stand(fx);
  } catch (e) {
    giveUp();
    throw e;
  }
  const onLost = (e: Event): void => {
    e.preventDefault();
    emit('webgl-lost', 'context lost');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  const playback = new Playback(steps, o.reducedMotion, () => performance.now());
  const sound = new SceneSound({
    cuesOf: (i) => cuesOf(i),
    durationOf: (i) => (playback.reducedMotion ? PART.reducedStep : steps.duration(i)),
    stepCount: steps.count,
    lang: o.lang,
    loadIndex: async () => {
      const file = soundsFile(o.pack.manifest);
      return file ? readSoundIndex(await fetchJson<unknown>(inPack(file, pack.base))) : null;
    },
    makeOut: () => webAudioOut((file) => { try { return inPack(file, pack.base); } catch { return null; } }, fetchBuffer),
  });
  /** The sounds of step `i`: its particle effects', its card's voice, its kind's, the table's own (`stepCues`). */
  const cuesOf = (i: number): readonly Cue[] => {
    const step = o.replay.steps[i];
    if (!step) return [];
    const tl = steps.timeline(i);
    const list = steps instanceof StepScenes ? fxEvents(tl, step as BgStep, i, fx?.times)
      : steps instanceof ConstructedScenes ? cnFxEvents(tl, step as CnStep, i, before(i)) : [];
    const cardOf = (key: string): string | undefined => (tl.prev.objects[key] ?? tl.next.objects[key])?.cardId || undefined;
    const frame = step.frame;
    const actor = frame.actor;
    const by = 'by' in frame ? frame.by : actor?.side ?? null;
    return stepCues({
      mode: constructed ? 'cn' : 'bg',
      kind: frame.kind,
      side: by,
      ...(actor?.cardId ? { actor: { cardId: actor.cardId, key: `c${String(actor.id)}`, hero: actor.type === 'HERO' } } : {}),
      table: tableCues({ tl, step, before: o.replay.steps[i - 1], mode: constructed ? 'cn' : 'bg' }),
      fx: list.map((e) => ({ effect: e.effect, run: e.run, start: e.start, key: e.key, cardId: e.cardId ?? cardOf(e.key), warp: e.warp })),
    });
  };
  let marksOn = o.marks;
  let raf = 0;
  const pacer = new Pacer(performance.now());
  // Nothing is drawn while the canvas is off screen (scrolled away on the site's page), where a playing step still ends
  // on time, or while the page is hidden (no frames run there at all).
  let onScreen = true;
  let pageShown = true;
  // Set with the frame loop: asks for a frame when none is coming (the loop stops while nothing changes).
  let wake = (): void => undefined;
  // The first draws of what the steps to come show (`render/first-draws.ts`): found in idle time after the first frame,
  // drawn a few a frame behind the table. Under reduced motion no step plays and none are made.
  let priming = false;
  let primedLow = false;
  /** A step waits for the looks under these tags. */
  let primeWait: { tags: ReadonlySet<string>; done: () => void } | null = null;
  /** The search for the looks, until it is over. */
  let search: Generator<void> | null = null;
  const cold = (): boolean => priming && !playback.reducedMotion && (search !== null || view.unprimed?.() === true);
  const coldFor = (tags: ReadonlySet<string>): boolean => search !== null || view.unprimed?.(tags) === true;
  const drawsOf = (i: number): Set<string> => {
    const out = new Set<string>();
    if (i < 0 || i >= steps.count) return out;
    stateGroups(steps.snapshot(i), out);
    if (ropes && ropes.runOf(i) >= 0) out.add(ROPE_GROUP);
    if (!isLow()) fx?.tagsOf(i, out);
    return out;
  };
  const orderLooks = (at: number): void => {
    if (!cold()) return;
    const near = Array.from({ length: PRIME_AHEAD + 1 }, (_, k) => drawsOf(at + k));
    view.order?.((tag) => {
      const k = near.findIndex((tags) => tags.has(tag));
      return k >= 0 ? k : tag === '' ? near.length : near.length + 1;
    });
  };
  /** `plan` after the groups of the steps as they are drawn: `neededTemplates` counted them before the pack was read (its column of played cards). */
  function* looksOf(plan: Generator<void>): Generator<void> {
    for (let i = 0; i < steps.count; i++) {
      stateGroups(steps.snapshot(i), looksWanted);
      if (i % 16 === 15) yield;
    }
    yield* plan;
  }
  const planLooks = (): void => {
    if (!view.plan || playback.reducedMotion || (priming && !(primedLow && !isLow()))) return;
    priming = true;
    primedLow = isLow();
    const slices = search = looksOf(view.plan(looksWanted, fx && !isLow() ? fx.looks() : []));
    orderLooks(playback.step);
    // In idle time, and a share a frame (`prime`): a playing step leaves the page none.
    const run = (deadline?: IdleDeadline): void => {
      if (search !== slices) return;
      find(Math.max((deadline?.timeRemaining() ?? 0) - 2, 0));
      wake();
      if (search === slices) idle(run);
    };
    idle(run);
  };
  /** Goes on with the search for `ms`, a slice at least. */
  const find = (ms: number): void => {
    const until = performance.now() + ms;
    do {
      if (search?.next().done === true) search = null;
    } while (search && performance.now() < until);
  };
  /** The frame's share of the first draws; a step that waits for its own goes on once they are done. */
  const prime = (): void => {
    if (search) find(primeWait ? FIND_MS.wait : FIND_MS.frame);
    // A playing step has first draws only while no effect is on the table; with one the programs are linked still.
    view.prime?.(primeWait ? 'wait' : !playback.animating ? 'still' : (fx?.now.count ?? 0) === 0 ? 'play' : 'busy');
    if (primeWait && !coldFor(primeWait.tags)) primeWait.done();
  };
  /** Resolves once the looks under `tags` are drawn, `PRIME_WAIT_MS` at most, and when the scene goes. */
  const primed = (tags: ReadonlySet<string>): Promise<void> => new Promise((resolve) => {
    primeWait?.done();
    const wait = { tags, done: () => {
      clearTimeout(timer);
      if (primeWait === wait) primeWait = null;
      resolve();
    } };
    const timer = setTimeout(wait.done, PRIME_WAIT_MS);
    primeWait = wait;
    wake();
  });
  /** A command: something to draw, and the idle effects move again (`CALM_MS`). */
  const stir = (): void => {
    playback.dirty = true;
    pacer.stir(performance.now());
    wake();
  };
  redraw = () => {
    playback.dirty = true;
    wake();
  };
  const setShown = (screen: boolean, page: boolean): void => {
    const was = onScreen && pageShown;
    onScreen = screen;
    pageShown = page;
    if (was && !(screen && page)) pacer.pause();
    if (!was && screen && page) redraw();
  };
  const doc = canvas.ownerDocument;
  const handHover = std ? new HandHover() : null;
  const stopHover = (): void => {
    if (!handHover?.pointer) return;
    handHover.pointer = null;
    redraw();
  };
  const moveHover = (event: PointerEvent): void => {
    if (!handHover || event.pointerType !== 'mouse') return;
    const rect = canvas.getBoundingClientRect();
    handHover.pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    redraw();
  };
  if (handHover) {
    canvas.addEventListener('pointermove', moveHover);
    canvas.addEventListener('pointerleave', stopHover);
    doc.defaultView?.addEventListener('blur', stopHover);
  }
  const onVisibility = (): void => { setShown(onScreen, doc.visibilityState !== 'hidden'); };
  doc.addEventListener('visibilitychange', onVisibility);
  const seen = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => { setShown(entries.at(-1)?.isIntersecting ?? true, pageShown); })
    : null;
  seen?.observe(canvas);
  let preloadTimer: ReturnType<typeof setTimeout> | undefined;
  // A step whose textures have not arrived waits for them (the frame on screen stays); a command after it takes over.
  let waiting: (() => void) | null = null;
  // Whether a step waits now, as the player heard it (`waiting` events).
  let waitingNow = false;
  const setWaiting = (on: boolean): void => {
    if (on === waitingNow) return;
    waitingNow = on;
    emit('waiting', on ? 'start' : 'end');
  };
  /** `loseContext`: dispose() of a working scene; a rejected createScene keeps the context (review M5). */
  const release = (loseContext: boolean): void => {
    cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(preloadTimer);
    waiting?.();
    waiting = null;
    primeWait?.done();
    seen?.disconnect();
    doc.removeEventListener('visibilitychange', onVisibility);
    canvas.removeEventListener('pointermove', moveHover);
    canvas.removeEventListener('pointerleave', stopHover);
    doc.defaultView?.removeEventListener('blur', stopHover);
    playback.finish();
    sound.dispose();
    canvas.removeEventListener('webglcontextlost', onLost);
    releaseAssets();
    view.dispose(loseContext);
    events.clear();
  };

  /** The textures step `i` draws: its table and objects, and played, the step before's and the particles'. */
  const isLow = (): boolean => view.lowQuality === true;
  const stepTextures = (i: number, played: boolean, focus?: DuosSide): string[] => {
    // prepare() uses the real context, so fixed.settled() already waits for every texture of
    // this snapshot. Its probe groups include unrelated variants (even victory during mulligan).
    if (i === 0 && !played && !focus && view.prepare) return keysOf([boardGroup(steps.snapshot(0).board)]);
    probe();
    const names = stateGroups(steps.snapshot(i, focus), new Set<string>());
    if (ropes && ropes.runOf(i) >= 0) names.add(ROPE_GROUP);
    if (played) {
      // On a switch the pre-impact row can be different from the previous step's default view.
      stateGroups(steps instanceof StepScenes && steps.duos ? steps.timeline(i).prev : steps.snapshot(i - 1), names);
      if (fx && !isLow()) names.add(FX_GROUP);
    }
    return keysOf(names);
  };
  const preload = (i: number, focus?: DuosSide): void => {
    // On a jump, prioritize cards on the requested board over the next three steps.
    cache.preload(textureUrls(steps.snapshot(i, focus), texPack, goldenOf, o.lang, look));
    cache.preload(aheadUrls(steps, i, texPack, goldenOf, o.lang, look));
  };
  // When the last step without animation was shown (ms): another one soon after it is a drag along the timeline.
  let stillAt = -Infinity;
  // The dev page and the shots draw a still step's effects at a chosen moment (`debug.seek` with `fx`).
  let fxAt: { step: number; t: number; from: number } | null = null;
  let fxOff = false;
  /**
   * A seek into a playing turn of the table (`debug.seek` played, the shots' pairs): the table as it stood before the
   * swap, drawn and kept first, and the opacity it fades over the frame with (`crossfadeAlpha`), as a playing step has it.
   */
  let seekTurn: { before: SceneState; alpha: number } | null = null;
  // The hero whose card is drawn under the cursor (`previewHero`) since `shownAt`, its card as last placed, and the card
  // drawn this frame: it comes and goes as the other previews do (120 ms, from x0.9; at once under reduced motion).
  /** The mana gem of the preview, drawn when a changed cost is first shown there. */
  let manaGem: HTMLCanvasElement | null = null;
  let pointed: string | null = null;
  let shownAt = 0;
  let card: { of: Obj; at: Obj } | null = null;
  let leaving: { at: Obj; since: number } | null = null;
  let drawn: Obj | null = null;
  // The pictures of its words it waits for (`PREVIEW.wait` at most), so that they come with it (QA P4f).
  let wordsDue: { keys: string[]; since: number } | null = null;
  // The card comes or goes this frame: the frames go on at the display's rate, not the still table's 30.
  let cardFading = false;
  // The card's own textures (its frame, ribbon, gems), as the warm-up named them: never drawn without them.
  let previewTextures: string[] | undefined;
  const wordsOf = (o: Obj): string[] => [
    heroNameKey(o.cardId, ctx.heroOf, (key) => ctx.text?.(key) != null), TEXT.health(Math.max(o.health, 0)),
    ...(o.armor > 0 ? [TEXT.armor(o.armor)] : []),
  ].filter((key) => key !== '');
  const loaded = (key: string): boolean => {
    const pic = ctx.text?.(key);
    return !pic || ((pic.texture.image as { width?: number } | null)?.width ?? 0) > 0;
  };
  const fading = (o: Obj, alpha: number): Obj => {
    drawn = Object.assign(drawn ?? { ...o }, o);
    drawn.alpha = alpha;
    drawn.scale = o.scale * (PREVIEW.from + (1 - PREVIEW.from) * alpha);
    cardFading = alpha < 1;
    return drawn;
  };
  /** The object's card is one the scene draws under the cursor: a hero's, or on P2l's table one without a render. */
  const drawsCard = (ob: Pick<Obj, 'kind' | 'cardId' | 'premium'>): boolean => (constructed
    ? std !== undefined && drawnPreview(ob, std.card(ob.cardId)) && (faceless(ob.cardId, ob.premium) || signatureOf(ctx, ob, 'hand') !== null)
    : !!kit.screens?.hero && hasHeroCard(ob));
  const placeCard = (ob: Obj, into?: Obj): Obj => (std ? cardPreview(ob, std.card(ob.cardId), into) : previewObject(ob, into));
  const heroCard = (now: number): Obj | null => {
    cardFading = false;
    const o = pointed === null ? undefined : playback.state.objects[pointed];
    const fade = (since: number): number => (playback.reducedMotion ? 1 : Math.min(Math.max((now - since) / PREVIEW.fade, 0), 1));
    if (!o && !card && !leaving) return null;
    probe();
    // A hand card's frame is in use since the first hand; a hero card's comes with the first preview.
    previewTextures ??= std ? [] : keysOf([textureGroup({ kind: 'screen', key: KEYS.preview })]);
    const framed = fixed.loaded(previewTextures);
    if (!framed) void fixed.load(previewTextures);
    if (o && wordsDue && (now - wordsDue.since >= PREVIEW.wait || wordsDue.keys.every(loaded))) {
      shownAt = now;
      wordsDue = null;
    }
    if (!framed) shownAt = now;
    if (!o || o.alpha < 0.5 || wordsDue || !framed) {
      const gone = leaving ? 1 - fade(leaving.since) : 0;
      if (leaving && gone > 0 && !playback.reducedMotion) return fading(leaving.at, gone);
      leaving = null;
      return null;
    }
    // Placed again, into the same objects, only when the hero moved or changed.
    let c = card;
    if (!c) card = c = { of: { ...o }, at: placeCard(o) };
    else if (c.of.x !== o.x || c.of.z !== o.z || c.of.lift !== o.lift || c.of.scale !== o.scale || c.of.pop !== o.pop
      || c.of.health !== o.health || c.of.attack !== o.attack || c.of.armor !== o.armor || c.of.cardId !== o.cardId) {
      Object.assign(c.of, o);
      placeCard(o, c.at);
    }
    return fading(c.at, fade(shownAt));
  };
  /**
   * The last frames of a step whose next step turns the table at once (`VIDEO.boardSwap` is within a frame at x4), or the
   * still frame before it: they are kept for its cross-fade, so the turn's frame draws the scene once (P4g), not again
   * into a texture.
   */
  const turnsNext = (playing: { tl: Timeline; t: number } | null): boolean => {
    const step = playback.step;
    if (step + 1 >= steps.count) return false;
    if (playing && playing.t < playing.tl.duration - KEEP_AHEAD * playback.speed) return false;
    return boardTurnAt(steps.timeline(step + 1)) !== null;
  };
  const spare = new Spare();
  let tableTime = 0;
  const gameClock: MatchClock | null = matchClock;
  if (gameClock) {
    // The steps' lengths ahead of a seek, a few at a time.
    const measure = (i: number): void => {
      idle((deadline) => {
        let k = i;
        do gameClock.start(++k); while (k < steps.count && (deadline?.timeRemaining() ?? 0) > 4);
        if (k < steps.count) measure(k);
      });
    };
    measure(0);
  }
  const draw = (now: number, still = false): void => {
    const reduced = playback.reducedMotion;
    const low = isLow();
    if (appearance) {
      const current = bgReplay?.steps[playback.step]?.frame;
      const combat = playback.state.board === 'combat';
      // The next TurnStart can still be showing the previous combat until the table turns.
      const displayed = combat && current?.phase !== 'Combat' ? bgReplay?.steps[playback.step - 1]?.frame : current;
      appearance.follow(displayed?.turn ?? 0, combat);
      // An in-flight step may be interpolating a copy created before the user changed the bartender.
      if (playback.state.objects.bob) playback.state.objects.bob.cardId = appearance.bartenderId;
    }
    const moves = gameClock !== null && !reduced && !low;
    // Too slow for its own motion, the table stands as it was; without motion at all, as at the game's start.
    if (!moves) tableTime = 0;
    else if (!spare.slow) {
      const { step, t } = playback.moment;
      tableTime = gameClock.at(step, t);
    }
    if ('tableTime' in view) view.tableTime = tableTime;
    // The rope is the game's own, not a decoration: a slow device has it too, a picture without motion as it lies.
    const { step: at, t: into } = playback.moment;
    const rope = reduced ? ropes?.still(at) ?? null : ropes?.at(at, into) ?? null;
    if ('rope' in view) view.rope = rope;
    if (fx) {
      fx.group.visible = !low;
      fx.draw(reduced || low || fxOff ? null : playback.fxClock ?? fxAt, playback.state, playback.speed >= 4,
        moves && !spare.slow && !fxOff ? { step: playback.step, time: tableTime, start: (i) => gameClock.start(i) } : null, reduced || low || fxOff ? null : rope);
    }
    const clock = reduced ? null : playback.fxClock ?? fxAt;
    if ('moment' in view) view.moment = clock && { clock, steps, ...(fx?.now ?? { effects: [], count: 0 }) };
    const playing = reduced ? null : playback.playing;
    const turn = playing ? boardTurnAt(playing.tl) : null;
    if (seekTurn && !playing) view.draw(seekTurn.before, pacer.time, [], 0, 0, null, true);
    const over = playback.overlay(marksOn);
    view.draw(playback.state, reduced ? 0 : pacer.time, over.marks, over.alpha, playing ? fadeOf(playing) : seekTurn?.alpha ?? 0,
      handHover?.pose ?? heroCard(now), playing !== null && turn !== null ? playing.t < turn : !reduced && turnsNext(playing), still);
  };
  const frame = (now: number): void => {
    raf = 0;
    const shown = onScreen && pageShown;
    const changed = playback.tick(now, shown);
    if (gameClock) spare.frame(now, shown && playback.animating);
    const reduced = playback.reducedMotion;
    const idleReduced = reduced || (isLow() && !playback.animating);
    // Marks fading in and the hero card coming or going draw every frame.
    if (handHover && (handHover.pointer || handHover.pose)) {
      handHover.update(playback.state, view.frameBox(), now, reduced, !playback.animating);
    }
    const moving = cardFading || handHover?.moving === true || (marksOn && !playback.animating && playback.marksAlpha(marksOn) < 1);
    const toPrime = shown && cold();
    const drawn = shown && pacer.frame(now, { animating: playback.animating, dirty: changed || moving || toPrime, reduced: idleReduced });
    // The next frame is asked for first: a draw that throws does not stop a playing step.
    if (playback.animating || uploads.length > 0 || (shown && (moving || toPrime || pacer.live(now, idleReduced)))) wake();
    if (drawn) {
      playback.dirty = false;
      if (toPrime) prime();
      draw(now, !playback.animating && !changed && !moving);
    }
    uploadOne();
  };
  wake = () => {
    if (raf === 0 && !released) raf = requestAnimationFrame(frame);
  };
  upload = (t) => {
    uploads.push(t);
    wake();
  };
  wake();

  if (bgReplay) {
    const summary = bgReplay.header.summary;
    const boards = boardOptions(o.pack.manifest, pack.base, kit.section, o.lang);
    const bartenders = bartenderOptions(cards, pack.artMissing, o.lang);
    const board = recordedBoard(summary, boards);
    const bartender = recordedBartender(summary, cards, bartenders);
    const combats = combatBoards(summary, boards);
    const missingBoard = board === boards[0]?.id && typeof summary?.boardSkinId === 'number' && summary.boardSkinId > 1;
    appearance = new Appearance(boards, bartenders, { board, bartender, combats, missingBoard }, o.lang, {
      loadBoard: (entry, current) => loadBoard(entry, {
        base: pack.base, live: kit.boards, ...(kit.section && { section: kit.section }), compact: view.compactGpu === true,
        current, free: freeTexture,
        texture: async (ref) => {
          const t = prepare(await decodeCard(ref.url), ref.clamp);
          if (current()) upload(t);
          return t;
        },
      }),
      warmBoard: async (phase) => (await fixed.load(keysOf([boardGroup(phase), textureGroup({ kind: 'screen', key: KEYS.corners })]))) === null,
      loadPortrait: async (id) => !texPack.artMissing.has(id) && !!await cache.get(texPack.artOf?.(id) ?? artUrl(texPack, id)),
      redraw: () => {
        if (released || !appearance) return;
        if (steps instanceof StepScenes) steps.setBartender(appearance.bartenderId);
        if (playback.state.objects.bob) playback.state.objects.bob.cardId = appearance.bartenderId;
        view.setAppearance?.(appearance);
        redraw();
      },
    });
    view.setAppearance?.(appearance);
    // Keep an optional skin off the first frame's critical path, even if the file is absent.
    if (board !== boards[0]?.id) void appearance.selectBoard('auto');
    if (bartender !== BOB) void appearance.selectBartender('auto');
  }

  // The first step's textures before the scene is shown (AC8: on screen within 3 s; then what has loaded). The other
  // tables, screens and the particles load after it (P4g).
  const first = steps.count > 0 ? textureUrls(steps.snapshot(0), texPack, goldenOf, o.lang, look) : [];
  const firstFixed = steps.count > 0 ? stepTextures(0, false) : [];
  let wait: ReturnType<typeof setTimeout> | undefined;
  const settled = await Promise.race([
    Promise.all([...first.map((u) => cache.get(u)), fixed.load(firstFixed)]).then(() => fixed.settled()),
    new Promise<null>((r) => { wait = setTimeout(() => { r(null); }, SHOW_WAIT_MS); }),
  ]);
  clearTimeout(wait);
  // A required texture that failed while the first step's art was still loading counts too (review m14).
  const broken = settled ?? fixed.failed;
  if (broken) {
    release(false);
    throw new PackError(`pack: texture ${broken} did not load`);
  }
  preload(0);
  idle(() => {
    // Keep tables and previews ready for seeking. Reduced motion and low quality never draw the particles.
    probe();
    planLooks();
    if (!playback.reducedMotion) {
      void fixed.load(keysOf(isLow() ? [...groups.keys()].filter(n => n !== FX_GROUP) : groups.keys()));
      return;
    }
    // A reduced-motion viewer may never play past the first few steps. Keep the same
    // look-ahead as the card cache, leaving distant screens to the normal seek path.
    const warm = new Set([boardGroup('tavern'), boardGroup('combat'), boardGroup('standard'),
      textureGroup({ kind: 'screen', key: KEYS.preview })]);
    for (let i = 1; i < Math.min(steps.count, PRELOAD_STEPS + 1); i++) stateGroups(steps.snapshot(i), warm);
    void fixed.load(keysOf(warm));
  });
  // The outline's silhouettes the warm-up left empty (review P4l m3): after the first frame, not before it.
  idle(() => { fillMasks(kit); });

  /**
   * The next step's actors and the effects of this step and the next, built in idle time: a played step's (P4g), and a
   * still one's too, whose next step Play plays (P4o: from a seek, the first frame of that step built its actors).
   */
  const prepareNext = (at: number): void => {
    // Under reduced motion no step animates and no particles draw.
    if (playback.reducedMotion) return;
    const effects = fx;
    if (effects && !isLow()) idle(() => { effects.prepare(at); });
    if (!view.prepare) return;
    const current = steps.snapshot(at).objects;
    const next = at + 1 < steps.count ? steps.snapshot(at + 1).objects : {};
    view.dropAhead?.((key) => key in current || key in next);
    ahead = Object.values(next);
    buildAhead();
  };
  const start = (i: number, opts: Parameters<ReplayScene['show']>[1]): Promise<void> => {
    const shown = playback.show(i, opts.animate, opts.speed, opts.focus);
    stir();
    const at = Math.min(Math.max(Math.trunc(i), 0), steps.count - 1);
    // The step's sounds start with it (after its textures came); a step not played right on silences them.
    if (at >= 0) sound.shown(at, opts.played ?? opts.animate, opts.speed);
    const now = performance.now();
    clearTimeout(preloadTimer);
    // Dragged along the timeline, a step a frame: its pictures, the steps ahead and the next step's actors are asked
    // for once it rests (R6 finding 6).
    const dragged = !opts.animate && now - stillAt < SCRUB_REST_MS;
    cardTextures.hold(dragged);
    if (!dragged) {
      preload(at, opts.focus);
      prepareNext(at);
      if (cold()) idle(() => { orderLooks(at); });
    } else {
      preloadTimer = setTimeout(() => {
        cardTextures.hold(false);
        preload(at, opts.focus);
        prepareNext(at);
        orderLooks(at);
      }, SCRUB_REST_MS);
    }
    if (!opts.animate) stillAt = now;
    return shown;
  };

  const scene: ReplayScene = {
    ...(appearance && { appearance }),
    stepCount: steps.count,
    ...(steps instanceof StepScenes && steps.duos && { duos: {
      boards: steps.duos,
      portrait: (id: string) => validCardId(id) && Object.hasOwn(cards, id) && !pack.artMissing.has(id) ? artUrl(pack, id) : null,
      ...(remote && { portraits: async (id: string) => {
        if (!validCardId(id)) return [];
        const own = ownArt(id);
        return packHas(id) && own ? [own] : [...await portraits.get(id), ...(own ? [own] : [])];
      } }),
      transfer: (i: number) => {
        const frame = steps.replay.steps[i]?.frame;
        if (!frame?.actor || (frame.kind !== 'Pass' && frame.kind !== 'Receive')) return null;
        const card = frame.actor;
        const id = card.golden ? goldenOf(card.cardId) : card.cardId;
        if (!validCardId(id)) return null;
        const [src, ...fallback] = renderUrls(texPack, id, o.lang, 0, true);
        if (!src) return null;
        // The hand's actual stats on the side of the transfer where the card is visible.
        const hand = steps.snapshot(frame.kind === 'Pass' ? i - 1 : i).objects[`c${card.id}`];
        const stats = hand?.kind === 'hand' && hand.cardId === card.cardId ? cardStats(hand) : undefined;
        return { src, fallback, ...(stats && { stats }) };
      },
    } }),
    endScreen: std !== undefined && steps.count > 0 && 'cn:end' in steps.snapshot(steps.count - 1).objects
      && (kit.templates['std:victory'] !== undefined || kit.templates['std:defeat'] !== undefined),
    durationOf: (i) => (i >= 0 && i < steps.count ? steps.duration(i) : 0),
    cardAt: (cssX, cssY) => {
      const box = view.frameBox(), objects = Object.values(playback.state.objects);
      let hit = pointedAt(objects, cssX, cssY, box);
      if (handHover && !playback.animating && playback.state.phase !== 'End') {
        const pose = handHover.pose;
        if (hoverableHand(hit)) hit = handPose(hit);
        else if (pose && pointedAt([pose], cssX, cssY, box)) hit = pose;
      }
      if (!hit) return null;
      const spot = spotOf(hit, box, goldenOf);
      if (!constructed) return spot;
      // A Constructed hero uses its card render, as the rest; the card the scene draws itself (`previewHero`) is told as
      // a Battlegrounds hero's is. Only minions have attack and health in these positions.
      const { stats, ...rest } = spot;
      const cost = handCost(hit);
      const drawn = spot.kind !== undefined && drawsCard({ kind: spot.kind, cardId: spot.cardId, premium: spot.premium ?? 0 });
      return { ...rest, hero: drawn, ...(cost && { cost }), ...(stats && standard[spot.cardId]?.type === 'MINION'
        && { stats: { ...stats, constructed: true } }) };
    },
    statArt: () => {
      const attack = pack.images['minion.attack'];
      const health = pack.images['minion.health'];
      const image = digits.texture.image as CanvasImageSource | null;
      if (constructed && !manaGem) {
        const part = Object.entries(kit.templates).flatMap(([name, t]) => (name.startsWith('std:hand:') ? gemOf(t) ?? [] : []))[0];
        manaGem = part && view.pixels ? gemPicture(part, ctx, view.pixels.bind(view)) : null;
      }
      const cost = manaGem;
      return attack && health && image ? { attack, health, ...(cost && { cost }), digits: { image, font: digits.font } } : null;
    },
    previewHero(at) {
      const o = at ? pointedAt(Object.values(playback.state.objects), at.x, at.y, view.frameBox()) : null;
      const key = o && drawsCard(o) ? o.key : null;
      if (key !== pointed) {
        // The card on screen goes out where it stands; a new one comes in.
        if (card && key === null) leaving = { at: { ...card.at }, since: performance.now() };
        pointed = key;
        card = null;
        shownAt = performance.now();
        // A card with the pack's words writes them on a canvas until their picture comes: nothing to wait for.
        wordsDue = o && key !== null && !std ? { keys: wordsOf(o), since: performance.now() } : null;
        // Asked for, its pictures load now; a still table draws again when they arrive, or once the wait is over.
        if (wordsDue) {
          for (const word of wordsDue.keys) ctx.text?.(word);
          setTimeout(() => { redraw(); }, PREVIEW.wait);
        }
        stir();
      }
      return key !== null;
    },
    show(i, opts) {
      fxAt = null;
      seekTurn = null;
      waiting?.();
      waiting = null;
      const at = Math.min(Math.max(Math.trunc(i), 0), steps.count - 1);
      const need = at < 0 ? [] : stepTextures(at, opts.animate && !playback.reducedMotion, opts.focus);
      // A step played right on from another goes on at once: a wait would cut what that one left running.
      const looks = opts.animate && playback.fxClock === null && cold() ? drawsOf(at) : null;
      const first = looks && coldFor(looks) ? looks : null;
      primeWait?.done();
      if (!first && fixed.loaded(need)) {
        setWaiting(false);
        return start(i, opts);
      }
      playback.finish();
      if (first) orderLooks(at);
      setWaiting(true);
      return new Promise<void>((resolve) => {
        // At most `SHOW_WAIT_MS`, as the first step: then the step goes on and a picture is drawn once it comes.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const done = (): void => {
          clearTimeout(timer);
          resolve();
        };
        waiting = done;
        const due = new Promise<void>((r) => { timer = setTimeout(r, SHOW_WAIT_MS); });
        void Promise.race([Promise.all([fixed.load(need), first && primed(first)]), due]).then(() => {
          clearTimeout(timer);
          if (waiting !== done || released) return;
          waiting = null;
          setWaiting(false);
          void start(i, opts).then(resolve);
        });
      });
    },
    setSound(volume) {
      sound.setVolume(volume);
    },
    setMarks(on) {
      marksOn = on;
      stir();
    },
    setReducedMotion(on) {
      if (playback.reducedMotion && !on) {
        probe();
        void fixed.load(keysOf(isLow() ? [...groups.keys()].filter(n => n !== FX_GROUP) : groups.keys()));
      }
      playback.setReducedMotion(on);
      // A step that waits for its first draws has none to play with now: it shows its end at once.
      if (on) primeWait?.done();
      else planLooks();
      stir();
    },
    get lowQuality() {
      return isLow();
    },
    softwareRenderer: view.softwareRenderer === true,
    setQuality(quality) {
      const wasLow = isLow();
      view.setQuality?.(quality);
      spare.reset();
      const nowLow = isLow();
      if (wasLow && !nowLow && fx) {
        fx.group.visible = true;
        if (!playback.reducedMotion) void fixed.load(keysOf([FX_GROUP]));
      }
      planLooks();
      stir();
    },
    resize(w, h, dpr, visible = 1) {
      view.resize(w, h, dpr, visible);
      // The share the canvas really shows: a canvas not tall enough for the whole crop cuts less.
      if (steps.setVisible(Math.min(1, Math.max(visible, w / (Math.max(1, h) * ASPECT))))) playback.relayout();
      stir();
    },
    on(event, cb) {
      return events.on(event, cb);
    },
    dispose() {
      release(true);
    },
  };
  // For the package's dev page and the shots (and the AC25 measurements): the state on screen, objects' pixels.
  Object.defineProperty(scene, 'debug', {
    enumerable: false,
    value: {
      state: () => playback.state,
      timeline: (i: number) => steps.timeline(i),
      screenOf: (ob: Obj) => view.screenOf(ob),
      // `fx`: with the particles as if the steps from `fx` (true: the start of its combat when `played`) played on to it.
      seek: (i: number, t: number, played = false, fxFrom: boolean | number = false) => {
        // Played into a turn of the table: the table before it fades over this frame as when the step plays.
        const tl = played ? steps.chained(i) : null;
        const turn = tl ? boardTurnAt(tl) : null;
        seekTurn = tl && turn !== null && t >= turn && crossfadeAlpha(t - turn) > 0
          ? { before: sceneAt(tl, Math.max(0, turn - 1)), alpha: crossfadeAlpha(t - turn) } : null;
        playback.seek(i, t, played);
        let from = typeof fxFrom === 'number' ? fxFrom : i;
        if (fxFrom === true && played && bgReplay) while (from > 0 && receives(bgReplay.steps[from] as BgStep)) from--;
        fxAt = fxFrom === false ? null : { step: i, t, from };
        stir();
      },
      // With every table, screen and particle texture (they load after the first step, P4g).
      load: (urls: string[]) => Promise.all([...urls.map((u) => cache.get(u)), fixed.load(keysOf(groups.keys()))]).then(() => undefined),
      textureUrls: (i: number) => textureUrls(steps.snapshot(i), texPack, goldenOf, o.lang, look),
      cachedUrls: () => cache.keys(),
      // GPU bytes of the cached card textures, mipmaps counted (review P2c m8).
      cardTextureBytes: () => cache.keys().reduce((sum, u) => {
        const im = cache.peek(u)?.image as { width: number; height: number } | undefined;
        return sum + (im ? Math.round((im.width * im.height * 4 * 4) / 3) : 0);
      }, 0),
      draw: () => { draw(performance.now()); },
      // Shader programs linked so far: none may be added while steps play (AC14, the shots' x4 measure).
      programs: () => view.renderer.info.programs?.length ?? 0,
      // Every look the game can show has had its first draw.
      primed: () => priming && !cold(),
      // The particles of the last frame (K3b): live, instances, batches, left out by the budget.
      fx: () => (fx ? { ...fx.world.stats } : null),
      // The x4 measure without particles, the baseline of what they cost.
      fxOff: (off: boolean) => { fxOff = off; },
      fxEvents: (i: number) => (bgReplay ? fxEvents(steps.timeline(i), bgReplay.steps[i] as BgStep, i, fx?.times)
        : steps instanceof ConstructedScenes && o.replay.steps[i] ? cnFxEvents(steps.timeline(i), o.replay.steps[i] as CnStep, i, before(i)) : [])
        .map((e) => ({ effect: e.effect, key: e.key, start: Math.round(e.start), run: e.run ?? '', at: e.place.at, yaw: e.place.yaw })),
    },
  });
  return scene;
}
