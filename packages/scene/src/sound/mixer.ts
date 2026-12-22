// The scene's sound (docs/scene.md "Sound"): a step played right on plays its cues on the WebAudio clock, at the
// playback speed. Everything is lazy: sounds.json is fetched when the sound is first turned up, a clip when a step
// first needs it (and the next step's ahead of it), decoded once and kept. Nothing waits for sound; a file that does
// not come or does not decode is skipped in silence.
import { SoundGate, type Cue } from './cues.ts';
import { planCues, type PlannedSound, type SoundIndex } from './plan.ts';

/** A clip scheduled on the output's clock (s): it starts at `at` and ends at `end` by itself. */
export interface Voice {
  readonly at: number;
  readonly end: number;
  /** Silences it from `when` (now without it): faded out if it sounds by then, else it never starts. */
  stop(when?: number): void;
  /** It sounds until `until` and fades out there, an earlier or a later end than asked before; false: it is over or fading. */
  hold(until: number): boolean;
  /** Called once it has ended or was stopped. */
  onEnd: (() => void) | null;
}

/** The output the mixer plays on: WebAudio in the browser (`webAudioOut`), a fake in the tests. */
export interface AudioOut {
  /** The output's clock (s): `AudioContext.currentTime`. */
  now(): number;
  /** The clock runs (a page's audio starts suspended until a gesture: no cue is scheduled meanwhile). */
  running(): boolean;
  /** A clip by its file in the pack, decoded; null when it cannot be had. Cached. */
  load(file: string): Promise<unknown>;
  /** `loop`: it goes round and round, its `end` Infinity, until it is stopped or its `hold` runs out. */
  start(buffer: unknown, at: number, gain: number, rate: number, loop?: boolean): Voice;
  setVolume(volume: number): void;
  resume(): void;
  close(): void;
}

/** A clip whose buffer comes later than this after its time is not played (it would sound out of step). */
export const LATE_S = 0.15;
/** What comes with a step's very end (the Coin's card) is not lost to a next step shown a few ms early: this long (s). */
const EDGE_S = 0.05;
/**
 * At most this many clips sound at once, and this many of one sound: the oldest gives way to the new one, which is
 * what the eye is on. A choice of ours, over the client's own playback limits (`SoundIndex.limits`), which name 155
 * groups of clips and no total.
 */
export const MAX_VOICES = 16;
export const MAX_SAME = 3;

/**
 * What a step holds (`Hold`) sounds this long (s) past the step's end: the next step names it again well before, and
 * where none comes (a pause, the last step, a step by button, a hidden page) it is gone by itself.
 */
export const HOLD_GRACE_S = 0.25;

export interface SoundDeps {
  /** The cues of step `i` (`stepCues`). */
  cuesOf(step: number): readonly Cue[];
  /** How long step `i` plays, ms at x1: what it holds ends with it. */
  durationOf(step: number): number;
  readonly stepCount: number;
  readonly lang: string;
  /** sounds.json, fetched once when the sound is first turned up; null: the pack has none. */
  loadIndex(): Promise<SoundIndex | null>;
  /** The output, made when the sound is first turned up (an AudioContext wants the page's gesture); null: none. */
  makeOut(): AudioOut | null;
  random?: () => number;
}

/** A step's playing: `ended` when another step took over (clock s), -Infinity once it was silenced. */
interface Run {
  ended: number;
}

/** A scheduled clip as the mixer keeps it: when its event comes, and when it stops sounding (cut: earlier than its end). */
interface Playing {
  readonly voice: Voice;
  readonly from: number;
  readonly clip: string;
  readonly group: string;
  until: number;
}

/** The sounds of a state that goes on, by its event: until when, as the last step that named it says. */
interface Holding {
  until: number;
  over: boolean;
  /** Its clips on their way or sounding. */
  left: number;
  readonly voices: Set<Voice>;
}

/** A step's sounds: the clips it starts and the events it holds. */
interface StepPlan {
  readonly sounds: readonly PlannedSound[];
  readonly held: ReadonlySet<string>;
}

export class SceneSound {
  private readonly gate = new SoundGate();
  private volume = 0;
  private out: AudioOut | null = null;
  private index: SoundIndex | null = null;
  private indexAsked = false;
  private run: Run = { ended: -Infinity };
  /** The next step as it was planned to load its clips: played so, or its picks would be others than the loaded. */
  private ahead: { step: number; speed: number; plan: StepPlan } | null = null;
  private readonly playing = new Set<Playing>();
  private readonly holding = new Map<string, Holding>();
  private disposed = false;
  private readonly deps: SoundDeps;

  constructor(deps: SoundDeps) {
    this.deps = deps;
  }

  /** The player's volume, 0 for muted. Turned up the first time, the output is made and sounds.json fetched. */
  setVolume(volume: number): void {
    if (this.disposed) return;
    this.volume = Math.min(Math.max(Number.isFinite(volume) ? volume : 0, 0), 1);
    if (this.volume <= 0) {
      this.out?.setVolume(0);
      this.stopAll();
      return;
    }
    this.out ??= this.deps.makeOut();
    this.out?.setVolume(this.volume);
    this.out?.resume();
    if (!this.indexAsked) {
      this.indexAsked = true;
      void this.deps.loadIndex().then((index) => { if (!this.disposed) this.index = index; }, () => undefined);
    }
  }

  /**
   * A step was shown (`played`: Play or the next step's key moved on to it). Played right on from the step before, its
   * cues play; anything else (a seek, a jump, a drag) silences what still sounds and plays nothing.
   */
  shown(step: number, played: boolean, speed: number): void {
    if (this.disposed) return;
    const on = this.gate.next(step, played);
    if (!on) {
      this.stopAll();
      return;
    }
    const out = this.out;
    const index = this.index;
    if (!out) return;
    // What sounds goes on, and so does what the step before has begun (a sound that comes late in its effect: the
    // banner's after the table's turn); its events that have not come are dropped.
    const t0 = out.now();
    this.run.ended = Math.min(this.run.ended, t0 + EDGE_S);
    for (const p of [...this.playing]) if (p.from > t0 + EDGE_S) this.silence(p);
    if (this.volume <= 0 || !index) return;
    out.resume();
    if (!out.running()) {
      // A clock that stands (iOS took the audio) would play the rest of it whenever it runs again.
      this.stopAll();
      return;
    }
    const plan = this.ahead?.step === step && this.ahead.speed === speed ? this.ahead.plan : this.plan(index, step, speed);
    const run: Run = (this.run = { ended: Infinity });
    const until = t0 + this.deps.durationOf(step) / 1000 / speed + HOLD_GRACE_S;
    this.hold(plan.held, until);
    const fresh = new Map<string, Holding>();
    for (const p of plan.sounds) {
      if (p.hold === undefined) this.schedule(out, p, t0, run);
      else if (!this.holding.has(p.hold) || fresh.has(p.hold)) this.begin(out, p, p.hold, t0, fresh, until);
    }
    // The next step's clips ahead, so that they are decoded by the time it plays.
    this.ahead = step + 1 < this.deps.stepCount ? { step: step + 1, speed, plan: this.plan(index, step + 1, speed) } : null;
    for (const p of this.ahead?.plan.sounds ?? []) void out.load(p.file);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopAll();
    this.out?.close();
    this.out = null;
  }

  private plan(index: SoundIndex, step: number, speed: number): StepPlan {
    const cues = this.deps.cuesOf(step);
    return {
      sounds: planCues(index, cues, this.deps.lang, speed, this.deps.random ?? Math.random),
      held: new Set(cues.flatMap((c) => ('event' in c && c.hold ? [c.event] : []))),
    };
  }

  /** What the step that begins still names goes on until `until`; the rest is over. */
  private hold(held: ReadonlySet<string>, until: number): void {
    for (const [event, h] of [...this.holding]) {
      if (!held.has(event)) {
        this.release(event, h);
        continue;
      }
      h.until = until;
      for (const v of [...h.voices]) if (!v.hold(until)) this.letGo(event, h, v);
    }
  }

  private release(event: string, h: Holding): void {
    h.over = true;
    this.holding.delete(event);
    for (const v of h.voices) v.stop();
    h.voices.clear();
  }

  /** One of its clips is over by itself: with the last one the state has no sound any more. */
  private letGo(event: string, h: Holding, voice?: Voice): void {
    if (voice && !h.voices.delete(voice)) return;
    if (--h.left <= 0 && this.holding.get(event) === h) this.holding.delete(event);
  }

  private begin(out: AudioOut, p: PlannedSound, event: string, t0: number, fresh: Map<string, Holding>, until: number): void {
    let h = fresh.get(event);
    if (!h) {
      h = { until, over: false, left: 0, voices: new Set() };
      fresh.set(event, h);
      this.holding.set(event, h);
    }
    const holding = h;
    holding.left++;
    void out.load(p.file).then((buffer) => {
      if (holding.over) return;
      const at = Math.max(t0 + p.when, out.now());
      // A loop may come in late, a clip that plays once would be out of step with what it goes with.
      if (!buffer || at >= holding.until || (p.loop !== true && at - (t0 + p.when) > LATE_S)) {
        this.letGo(event, holding);
        return;
      }
      const voice = out.start(buffer, at, p.gain, p.rate, p.loop);
      holding.voices.add(voice);
      voice.onEnd = () => { this.letGo(event, holding, voice); };
      voice.hold(holding.until);
    }, () => { this.letGo(event, holding); });
  }

  private schedule(out: AudioOut, p: PlannedSound, t0: number, run: Run): void {
    void out.load(p.file).then((buffer) => {
      const from = t0 + p.from;
      if (!buffer || from > run.ended) return;
      const at = t0 + p.when;
      const now = out.now();
      if (now - at > LATE_S) return;
      const voice = out.start(buffer, Math.max(at, now), p.gain, p.rate);
      const playing: Playing = { voice, from, clip: p.clip, group: p.group, until: voice.end };
      this.playing.add(playing);
      voice.onEnd = () => { this.playing.delete(playing); };
      this.limit();
    }, () => undefined);
  }

  /** Whether the client would not start `p` among the clips that started before it: a limit of its clip is full. */
  private refused(p: Playing, before: readonly Playing[]): boolean {
    const at = p.voice.at;
    return (this.index?.limits[p.clip] ?? []).some(({ limit, clips }) => before.filter((o) => {
      const share = clips[o.clip];
      return share !== undefined && o.until > at && o.voice.at + (o.voice.end - o.voice.at) * share > at;
    }).length >= limit);
  }

  /**
   * Leaves out what the client's limits do not let start, then cuts the oldest clips where more would sound at once than
   * `MAX_VOICES`, or than `MAX_SAME` of one sound.
   */
  private limit(): void {
    const now = this.out?.now() ?? 0;
    const byStart: Playing[] = [];
    for (const p of [...this.playing].sort((a, b) => a.voice.at - b.voice.at)) {
      // What sounds already is not taken back.
      if (p.voice.at >= now && this.refused(p, byStart)) this.silence(p);
      else byStart.push(p);
    }
    byStart.forEach((p, i) => {
      const at = p.voice.at;
      const sounding = byStart.slice(0, i + 1).filter((o) => o.until > at);
      const cut = (o: Playing): void => {
        o.until = at;
        o.voice.stop(at);
      };
      const same = sounding.filter((o) => o.group === p.group);
      same.slice(0, Math.max(0, same.length - MAX_SAME)).forEach(cut);
      const left = sounding.filter((o) => o.until > at);
      left.slice(0, Math.max(0, left.length - MAX_VOICES)).forEach(cut);
    });
  }

  private silence(p: Playing): void {
    this.playing.delete(p);
    p.voice.stop();
  }

  private stopAll(): void {
    this.run.ended = -Infinity;
    for (const p of [...this.playing]) this.silence(p);
    for (const [event, h] of [...this.holding]) this.release(event, h);
  }
}

/** How many decoded clips are kept; the least recently used goes. */
export const CLIP_CACHE = 256;
/** What is stopped fades out over this long (s): no click. */
const FADE_S = 0.06;
/** The volume follows the player's within about three of these (s): no click either. */
const VOLUME_S = 0.015;

/** The common limiter: from this level (dB) up the sum is pressed `ratio` to one, so that a big combat does not crackle. */
const LIMITER = { threshold: -2, knee: 0, ratio: 20, attack: 0.002, release: 0.2 } as const;
/** WebAudio's compressor makes up for what it takes at full scale, to the power 0.6 (its specification): taken back. */
const MAKEUP = 10 ** ((LIMITER.threshold * (1 - 1 / LIMITER.ratio) * 0.6) / 20);
/** What still passes it (its attack's first ms) bends from here to full scale, which nothing exceeds. */
const BEND = 0.8;
/** The curve covers levels to +-this. */
const CURVE_TO = 4;

function bendCurve(): Float32Array<ArrayBuffer> {
  const n = 8193;
  return Float32Array.from({ length: n }, (_, i) => {
    const v = ((2 * i) / (n - 1) - 1) * CURVE_TO;
    const over = Math.abs(v) - BEND;
    return over <= 0 ? v : Math.sign(v) * (BEND + (1 - BEND) * Math.tanh(over / (1 - BEND)));
  });
}

/** The mixer's bus to `to`: the volume, the limiter, the bend. In an OfflineAudioContext as in the page's. */
export function masterBus(ctx: BaseAudioContext, to: AudioNode): GainNode {
  const volume = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const) limiter[key].value = LIMITER[key];
  const level = ctx.createGain();
  level.gain.value = MAKEUP / CURVE_TO;
  const bend = ctx.createWaveShaper();
  bend.curve = bendCurve();
  // Firefox drops the limiter's last 6 ms (what it looks ahead) as its input goes silent, a click at the end of a fade:
  // a level of -140 dB keeps it awake.
  const awake = ctx.createConstantSource();
  awake.offset.value = 1e-7;
  awake.connect(limiter);
  awake.start();
  volume.connect(limiter).connect(level).connect(bend).connect(to);
  return volume;
}

/** A clip on the bus: started at `at`, its fades worked out from what was asked of it, not read back. */
export function startVoice(ctx: BaseAudioContext, bus: AudioNode, buffer: AudioBuffer, at: number, gain: number, rate: number, loop = false): Voice {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.loop = loop;
  const level = ctx.createGain();
  level.gain.value = gain;
  source.connect(level).connect(bus);
  let ended = false;
  /** When its fade begins; a later one changes nothing, an earlier one takes its place. */
  let fades = Infinity;
  const fade = (from: number): void => {
    fades = from;
    level.gain.cancelScheduledValues(0);
    if (from <= at) {
      level.gain.value = 0;
      source.stop(from);
      return;
    }
    level.gain.setValueAtTime(gain, from);
    level.gain.linearRampToValueAtTime(0, from + FADE_S);
    source.stop(from + FADE_S);
  };
  const voice: Voice = {
    at,
    end: loop ? Infinity : at + buffer.duration / rate,
    onEnd: null,
    stop(when = 0) {
      const from = Math.max(when, ctx.currentTime);
      if (!ended && from < fades) fade(from);
    },
    hold(until) {
      if (ended || fades <= ctx.currentTime) return false;
      fade(Math.max(until, ctx.currentTime));
      return true;
    },
  };
  source.onended = () => {
    ended = true;
    source.disconnect();
    level.disconnect();
    voice.onEnd?.();
  };
  source.start(at);
  return voice;
}

/** WebAudio: one AudioContext and its bus; clips fetched by `fetchBuffer` and decoded once. Null: no WebAudio. */
export function webAudioOut(urlOf: (file: string) => string | null, fetchBuffer: (url: string) => Promise<ArrayBuffer>): AudioOut | null {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext;
  try {
    ctx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  const master = masterBus(ctx, ctx.destination);
  master.gain.value = 0;
  const cache = new Map<string, Promise<AudioBuffer | null>>();
  return {
    now: () => ctx.currentTime,
    running: () => ctx.state === 'running',
    load(file) {
      const kept = cache.get(file);
      if (kept) {
        cache.delete(file);
        cache.set(file, kept);
        return kept;
      }
      const url = urlOf(file);
      const p = url
        ? fetchBuffer(url).then((bytes) => ctx.decodeAudioData(bytes)).catch(() => null)
        : Promise.resolve(null);
      cache.set(file, p);
      if (cache.size > CLIP_CACHE) cache.delete(cache.keys().next().value as string);
      return p;
    },
    start: (buffer, at, gain, rate, loop) => startVoice(ctx, master, buffer as AudioBuffer, at, gain, rate, loop),
    setVolume(volume) {
      master.gain.setTargetAtTime(volume, ctx.currentTime, VOLUME_S);
    },
    resume() {
      // iOS leaves the audio 'interrupted' after a call or a locked screen, not 'suspended'.
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') void ctx.resume().catch(() => undefined);
    },
    close() {
      cache.clear();
      // Once what sounded has faded out.
      setTimeout(() => { void ctx.close().catch(() => undefined); }, FADE_S * 2000);
    },
  };
}
