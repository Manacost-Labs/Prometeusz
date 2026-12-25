// What runs inside the player's page before its own scripts (`page.addInitScript`): the clock of the picture and the
// watch over WebGL. The player and the scene read time only through `performance.now()` and `requestAnimationFrame`
// (docs/scene.md: particles are a pure function of a seed and the time), so with both in our hands a frame is the same
// on every run and neither needs an entry point for it. Timers (`setTimeout`) stay real: they only guard downloads (the
// short guards are given more time).

export interface GoldenPage {
  /** Work the network does not show: pictures being decoded. */
  busy(): number;
  /** Moves the page's clock on by `ms`, a frame every 1/60 s and the last one exactly at `ms`. */
  advance(ms: number): Promise<void>;
  /** Shader programs that did not link and errors WebGL holds; empty when all is well. */
  glProblems(): string[];
  /** The GPU as WebGL names it, '' before the scene is up. */
  renderer(): string;
}

declare global {
  interface Window { hpGolden: GoldenPage }
}

/**
 * Each draw finished on the GPU before the next (the goldens alone: a frame's cost is measured without it). The GPU joins
 * the blends of neighbouring draws as it likes, and rounds the sum another way each time: the same commands, word for
 * word, moved single pixels of the particles by up to 10 of 255 from one frame to the next at a standing clock. Draw by
 * draw what is left moves by 1. Self-contained, as `installGoldenPage`.
 */
export function installSteadyDraws(): void {
  const proto = WebGL2RenderingContext.prototype;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the context it is called on
    const draw: (this: WebGL2RenderingContext, ...args: never) => void = proto[name];
    proto[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
      draw.apply(this, args as never);
      this.finish();
    };
  }
}

/** Self-contained: Playwright sends its source to the page. */
export function installGoldenPage(): void {
  const FRAME = 1000 / 60;
  let now = 1000;
  let nextId = 1;
  let frames = new Map<number, FrameRequestCallback>();
  const nativeFrame = window.requestAnimationFrame.bind(window);
  performance.now = () => now;
  window.requestAnimationFrame = callback => {
    frames.set(nextId, callback);
    return nextId++;
  };
  window.cancelAnimationFrame = id => { frames.delete(id); };
  const runFrame = (): void => {
    const due = frames;
    frames = new Map();
    for (const callback of due.values()) callback(now);
  };
  // While the clock stands, frames still run: a picture that arrives is uploaded and drawn at the same moment.
  let advancing = false;
  const idle = (): void => {
    if (!advancing) runFrame();
    nativeFrame(idle);
  };
  nativeFrame(idle);

  // The scene goes on without its particles, finishers or pictures when they take 0.6 to 2.5 s (`FINISHERS_WAIT_MS`,
  // `FX_WAIT_MS`, `SHOW_WAIT_MS`): on a busy machine that would be another picture. Here it waits ten times as long.
  const nativeTimeout = window.setTimeout.bind(window) as (handler: TimerHandler, ms?: number, ...args: unknown[]) => number;
  window.setTimeout = ((handler: TimerHandler, ms = 0, ...args: unknown[]) =>
    nativeTimeout(handler, ms >= 500 && ms < 5000 ? ms * 10 : ms, ...args)) as typeof window.setTimeout;

  let busy = 0;
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      this.addEventListener('message', () => { busy--; });
    }

    override postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions): void {
      busy++;
      super.postMessage(message, transfer as Transferable[]);
    }
  };
  const nativeBitmap = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
  window.createImageBitmap = (async (...args: unknown[]) => {
    busy++;
    try {
      return await nativeBitmap(...args);
    } finally {
      busy--;
    }
  });

  // three.js asks a program's link status only when it first draws with it; this asks it of every program made.
  const programs = new Map<WebGLProgram, WebGL2RenderingContext>();
  const proto = WebGL2RenderingContext.prototype;
  /* eslint-disable @typescript-eslint/unbound-method -- called with the context they are called on */
  const { linkProgram, deleteProgram } = proto;
  /* eslint-enable @typescript-eslint/unbound-method */
  proto.linkProgram = function (program) {
    programs.set(program, this);
    linkProgram.call(this, program);
  };
  proto.deleteProgram = function (program) {
    if (program) programs.delete(program);
    deleteProgram.call(this, program);
  };

  window.hpGolden = {
    busy: () => busy,
    async advance(ms) {
      advancing = true;
      const end = now + ms;
      while (now < end) {
        now = Math.min(now + FRAME, end);
        runFrame();
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      advancing = false;
    },
    glProblems() {
      const out: string[] = [];
      for (const [program, gl] of programs) {
        if (gl.isContextLost() || gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
        const shaders = (gl.getAttachedShaders(program) ?? []).map(s => gl.getShaderInfoLog(s) ?? '');
        out.push(`шейдер не собрался: ${[gl.getProgramInfoLog(program) ?? '', ...shaders].join(' ').trim()}`);
      }
      for (const gl of new Set(programs.values())) {
        const code = gl.getError();
        if (code !== gl.NO_ERROR && code !== gl.CONTEXT_LOST_WEBGL) out.push(`ошибка WebGL 0x${code.toString(16)}`);
      }
      return out;
    },
    renderer() {
      const gl = [...programs.values()].at(-1);
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    },
  };
}
