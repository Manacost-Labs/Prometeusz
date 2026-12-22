// The scene's sound (docs/scene.md "Sound"): a step played right on plays its cues on the WebAudio clock, at the
// playback speed. Everything is lazy: sounds.json is fetched when the sound is first turned up, a clip when a step
// first needs it (and the next step's ahead of it), decoded once and kept. Nothing waits for sound; a file that does
// not come or does not decode is skipped in silence.
import { SoundGate, type Cue } from './cues.ts';
import { planCues, type PlannedSound, type SoundIndex } from './plan.ts';

/** A started clip: stopped early by a seek (faded out) or by a show before it starts. */
export interface Voice {
  /** Its start on the output's clock (s). */
  readonly at: number;
  stop(fade: boolean): void;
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
  start(buffer: unknown, at: number, gain: number, rate: number): Voice;
  setVolume(volume: number): void;
  resume(): void;
  close(): void;
}

/** A clip whose buffer comes later than this after its time is not played (it would sound out of step). */
export const LATE_S = 0.15;
/** At most this many clips sound at once; more are left out (a combat's row of deaths). */
export const MAX_VOICES = 16;

export interface SoundDeps {
  /** The cues of step `i` (`stepCues`). */
  cuesOf(step: number): readonly Cue[];
  readonly stepCount: number;
  readonly lang: string;
  /** sounds.json, fetched once when the sound is first turned up; null: the pack has none. */
  loadIndex(): Promise<SoundIndex | null>;
  /** The output, made when the sound is first turned up (an AudioContext wants the page's gesture); null: none. */
  makeOut(): AudioOut | null;
  random?: () => number;
}

export class SceneSound {
  private readonly gate = new SoundGate();
  private volume = 0;
  private out: AudioOut | null = null;
  private index: SoundIndex | null = null;
  private indexAsked = false;
  /** Bumped by every shown step: a clip that loads after another step was shown is not started. */
  private generation = 0;
  private readonly voices = new Set<Voice>();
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
      this.stopAll(true);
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
    this.generation++;
    if (!on) {
      this.stopAll(true);
      return;
    }
    // What the step before scheduled and has not started yet is dropped; what sounds goes on.
    this.stopPending();
    const out = this.out;
    const index = this.index;
    if (this.volume <= 0 || !out || !index) return;
    out.resume();
    if (!out.running()) return;
    const random = this.deps.random ?? Math.random;
    const planned = planCues(index, this.deps.cuesOf(step), this.deps.lang, speed, random);
    const t0 = out.now();
    const generation = this.generation;
    for (const p of planned) this.schedule(out, p, t0, generation);
    // The next step's clips ahead, so that they are decoded by the time it plays.
    if (step + 1 < this.deps.stepCount) {
      for (const p of planCues(index, this.deps.cuesOf(step + 1), this.deps.lang, speed, random)) void out.load(p.file);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.stopAll(false);
    this.out?.close();
    this.out = null;
  }

  private schedule(out: AudioOut, p: PlannedSound, t0: number, generation: number): void {
    void out.load(p.file).then((buffer) => {
      if (!buffer || generation !== this.generation || this.disposed || this.volume <= 0) return;
      const at = t0 + p.when;
      const now = out.now();
      if (now - at > LATE_S || this.voices.size >= MAX_VOICES) return;
      const voice = out.start(buffer, Math.max(at, now), p.gain, p.rate);
      this.voices.add(voice);
      voice.onEnd = () => { this.voices.delete(voice); };
    }, () => undefined);
  }

  private stopPending(): void {
    const now = this.out?.now() ?? 0;
    for (const v of [...this.voices]) {
      if (v.at > now) {
        v.stop(false);
        this.voices.delete(v);
      }
    }
  }

  private stopAll(fade: boolean): void {
    for (const v of this.voices) v.stop(fade);
    this.voices.clear();
  }
}

/** How many decoded clips are kept; the least recently used goes. */
export const CLIP_CACHE = 256;
/** A seek fades what sounds out over this long (s): no click. */
const FADE_S = 0.06;

/** WebAudio: one AudioContext and a master gain; clips fetched by `fetchBuffer` and decoded once. Null: no WebAudio. */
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
  const master = ctx.createGain();
  master.connect(ctx.destination);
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
    start(buffer, at, gain, rate) {
      const source = ctx.createBufferSource();
      source.buffer = buffer as AudioBuffer;
      source.playbackRate.value = rate;
      const level = ctx.createGain();
      level.gain.value = gain;
      source.connect(level).connect(master);
      let ended = false;
      const voice: Voice = {
        at,
        onEnd: null,
        stop(fade) {
          if (ended) return;
          try {
            if (fade && ctx.currentTime >= at) {
              level.gain.setValueAtTime(level.gain.value, ctx.currentTime);
              level.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE_S);
              source.stop(ctx.currentTime + FADE_S);
            } else {
              source.stop();
            }
          } catch {
            // Already stopped.
          }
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
    },
    setVolume(volume) {
      master.gain.setValueAtTime(volume, ctx.currentTime);
    },
    resume() {
      // iOS leaves the audio 'interrupted' after a call or a locked screen, not 'suspended'.
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') void ctx.resume().catch(() => undefined);
    },
    close() {
      cache.clear();
      void ctx.close().catch(() => undefined);
    },
  };
}
