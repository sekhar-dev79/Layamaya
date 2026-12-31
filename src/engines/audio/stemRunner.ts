import { LIGHT_STEMS } from '@/engines/audio/lightSeparation';
import type { StemPcm } from '@/engines/audio/stemMixerCore';
import type { SeparationQuality, StemId } from '@/engines/audio/stemSeparation';

/**
 * Tries the ways of splitting a song from the cleanest to the lightest, and watches each one.
 * A way that freezes, fails or would take far too long is stopped and the next one starts,
 * so there is always a result or a clear message, never an endless progress bar.
 */
export type StemEngine = 'gpu' | 'cpu' | 'light';

export interface StemJob {
  left: Float32Array;
  right: Float32Array;
  engine: StemEngine;
  keep: StemId[];
}

export type StemMessage =
  | { type: 'progress'; phase: 'downloading' | 'preparing' | 'splitting'; done: number; total: number }
  | { type: 'done'; stems: StemPcm[] }
  | { type: 'error'; message: string; download: boolean };

export interface StemProgress {
  phase: 'downloading' | 'preparing' | 'splitting';
  fraction: number;
  etaSec: number | null;
  engine: StemEngine;
}

export interface StemResult {
  stems: StemPcm[];
  stemIds: StemId[];
  engine: StemEngine;
}

export interface StemLimits {
  /** Seconds without any sign of life before an attempt is given up */
  silence: Record<StemProgress['phase'], number>;
  /** The same for one step on the graphics chip, which is quick when it works at all */
  gpuSilence: number;
  /** Longest the best quality may take in all, in seconds */
  bestTotal: number;
  tickMs: number;
}

// The download has its own, shorter limits inside the worker
const LIMITS: StemLimits = {
  silence: { downloading: 240, preparing: 75, splitting: 75 },
  gpuSilence: 45,
  bestTotal: 15 * 60,
  tickMs: 1000,
};

type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

export interface SeparateOptions {
  left: Float32Array;
  right: Float32Array;
  quality: SeparationQuality;
  keep: StemId[];
  hasGpu: boolean;
  signal: AbortSignal;
  onProgress: (progress: StemProgress) => void;
  /** Told when a way did not work here, so it can be skipped next time */
  onGiveUp?: (engine: StemEngine) => void;
  spawn: () => WorkerLike;
  limits?: StemLimits;
}

class AttemptError extends Error {
  constructor(
    message: string,
    readonly download = false,
  ) {
    super(message);
  }
}

function attempt(engine: StemEngine, options: SeparateOptions, limits: StemLimits): Promise<StemPcm[]> {
  const { left, right, keep, signal, onProgress, spawn } = options;
  return new Promise((resolve, reject) => {
    const worker = spawn();
    let phase: StemProgress['phase'] = 'downloading';
    // Time counts only while the page is awake: a sleeping laptop is not a frozen model
    let awake = 0;
    let lastTick = performance.now();
    let lastSign = 0;
    let splitStart = 0;
    let firstStep = 0;

    const finish = () => {
      clearInterval(timer);
      signal.removeEventListener('abort', onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    const fail = (error: Error) => {
      finish();
      reject(error);
    };
    const advance = () => {
      const now = performance.now();
      awake += Math.min((now - lastTick) / 1000, (limits.tickMs / 1000) * 3);
      lastTick = now;
    };
    const onAbort = () => fail(new DOMException('Stopped', 'AbortError'));
    const timer = setInterval(() => {
      advance();
      const limit = engine === 'gpu' && phase === 'splitting' ? limits.gpuSilence : limits.silence[phase];
      if (awake - lastSign > limit) fail(new AttemptError('This device stopped responding while separating.'));
    }, limits.tickMs);

    signal.addEventListener('abort', onAbort);
    worker.onerror = () => fail(new AttemptError('This device ran out of memory while separating.'));
    worker.onmessage = (event: MessageEvent<StemMessage>) => {
      const msg = event.data;
      advance();
      lastSign = awake;
      if (msg.type === 'done') {
        finish();
        resolve(msg.stems);
        return;
      }
      if (msg.type === 'error') {
        fail(new AttemptError(msg.message, msg.download));
        return;
      }
      phase = msg.phase;
      let etaSec: number | null = null;
      if (msg.phase === 'splitting') {
        if (msg.done === 0) splitStart = awake;
        if (msg.done === 1) firstStep = awake;
        if (msg.done > 0) {
          // The first step also warms up, so it counts only until there is a second one
          const perStep = msg.done > 1 ? (awake - firstStep) / (msg.done - 1) : awake - splitStart;
          etaSec = perStep * (msg.total - msg.done);
          const sure = msg.done > 1 || engine === 'cpu';
          if (engine !== 'light' && sure && awake - splitStart + etaSec > limits.bestTotal) {
            fail(new AttemptError('This device is too slow for the best quality.'));
            return;
          }
        }
      }
      onProgress({ phase: msg.phase, fraction: msg.done / Math.max(1, msg.total), etaSec, engine });
    };
    if (signal.aborted) onAbort();
    else worker.postMessage({ left, right, engine, keep } satisfies StemJob);
  });
}

export async function separateWithFallback(options: SeparateOptions): Promise<StemResult> {
  const limits = options.limits ?? LIMITS;
  const engines: StemEngine[] = options.quality === 'best' ? [...(options.hasGpu ? (['gpu'] as const) : []), 'cpu', 'light'] : ['light'];
  for (let i = 0; ; i++) {
    const engine = engines[i];
    try {
      const stems = await attempt(engine, options, limits);
      return { stems, engine, stemIds: engine === 'light' ? [...LIGHT_STEMS] : options.keep };
    } catch (err) {
      if (!(err instanceof AttemptError)) throw err;
      if (!err.download) options.onGiveUp?.(engine);
      if (i === engines.length - 1) throw new Error(err.message);
      // The same big file will not arrive a second later either
      if (err.download) i = engines.length - 2;
    }
  }
}
