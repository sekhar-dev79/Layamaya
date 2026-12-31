import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_FRAMES, LIGHT_STEMS, lightWindowCount, separateLight } from '@/engines/audio/lightSeparation';
import { separateWithFallback, type StemEngine, type StemJob, type StemMessage } from '@/engines/audio/stemRunner';
import type { StemId } from '@/engines/audio/stemSeparation';
import { getModelFile } from '@/services/storage/modelStore';

const KEEP: StemId[] = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'];
const pcm = { left: new Int16Array(4), right: new Int16Array(4) };
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A stand-in for the worker, which behaves differently for each engine. */
function device(behave: Record<StemEngine, (say: (m: StemMessage) => void) => void>) {
  const started: StemEngine[] = [];
  let alive = 0;
  const spawn = () => {
    let dead = false;
    alive++;
    const worker = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null,
      terminate: () => {
        if (!dead) alive--;
        dead = true;
      },
      postMessage: (job: StemJob) => {
        started.push(job.engine);
        behave[job.engine]((data) => setTimeout(() => !dead && worker.onmessage?.({ data } as MessageEvent)));
      },
    };
    return worker as unknown as Worker;
  };
  return { spawn, started, alive: () => alive };
}

const limits = { silence: { downloading: 0.12, preparing: 0.12, splitting: 0.12 }, gpuSilence: 0.08, bestTotal: 5, tickMs: 10 };
const works = (say: (m: StemMessage) => void) => {
  say({ type: 'progress', phase: 'splitting', done: 0, total: 1 });
  say({ type: 'done', stems: [pcm] });
};
const freezes = (say: (m: StemMessage) => void) => say({ type: 'progress', phase: 'splitting', done: 0, total: 41 });
const run = (d: ReturnType<typeof device>, extra: Partial<Parameters<typeof separateWithFallback>[0]> = {}) =>
  separateWithFallback({
    left: new Float32Array(4), right: new Float32Array(4), quality: 'best', keep: KEEP, hasGpu: true,
    signal: new AbortController().signal, onProgress: () => undefined, spawn: d.spawn, limits, ...extra,
  });

describe('Separation never hangs', () => {
  it('moves on when the graphics chip freezes at 0% and the processor crashes', async () => {
    const d = device({ gpu: freezes, cpu: (say) => say({ type: 'error', message: 'out of memory', download: false }), light: works });
    const gaveUp: StemEngine[] = [];
    const result = await run(d, { onGiveUp: (e) => gaveUp.push(e) });
    expect(d.started).toEqual(['gpu', 'cpu', 'light']);
    expect(gaveUp).toEqual(['gpu', 'cpu']);
    expect(result.engine).toBe('light');
    expect(result.stemIds).toEqual(['vocals', 'drums', 'bass', 'other']);
    expect(d.alive()).toBe(0);
  });

  it('does not start a best run that would take far too long', async () => {
    const slow = async (say: (m: StemMessage) => void) => {
      say({ type: 'progress', phase: 'splitting', done: 0, total: 500 });
      await later(60);
      say({ type: 'progress', phase: 'splitting', done: 1, total: 500 });
    };
    const d = device({ gpu: works, cpu: (say) => void slow(say), light: works });
    expect((await run(d, { hasGpu: false })).engine).toBe('light');
  });

  it('ends with a clear message when everything fails, and stops at once when cancelled', async () => {
    const all = device({ gpu: freezes, cpu: freezes, light: freezes });
    await expect(run(all, { quality: 'fast' })).rejects.toThrow('stopped responding');
    expect(all.started).toEqual(['light']);
    const cancel = new AbortController();
    const d = device({ gpu: freezes, cpu: works, light: works });
    const job = run(d, { signal: cancel.signal });
    setTimeout(() => cancel.abort(), 30);
    await expect(job).rejects.toThrow('Stopped');
    expect(d.started).toEqual(['gpu']);
    expect(d.alive()).toBe(0);
  });
});

describe('Light separation', () => {
  it('adds back up to the song and gives every part its share', async () => {
    const n = 44_100 * 3;
    const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.031) * 0.4 + Math.sin(i * 1.9) * 0.1);
    const r = Float32Array.from({ length: n }, (_, i) => Math.cos(i * 0.017) * 0.3);
    const share = { vocals: 3, drums: 1, bass: 1, other: 1 }; // Shares are compared as power: 9 to 1
    const bins = 1024;
    const stems = await separateLight(l, r, bins, async (stem, x) => {
      expect(x.length).toBe(2 * LIGHT_FRAMES * bins);
      return x.map((v) => (v + 1e-3) * share[stem]);
    }, () => undefined);
    const vocals = stems[LIGHT_STEMS.indexOf('vocals')];
    for (let i = 0; i < n; i += 331) {
      expect(Math.abs(stems.reduce((a, s) => a + s.left[i], 0) / 32767 - l[i])).toBeLessThan(0.001);
      expect(Math.abs(vocals.left[i] / 32767 - l[i] * 0.75)).toBeLessThan(0.001);
      expect(Math.abs(vocals.right[i] / 32767 - r[i] * 0.75)).toBeLessThan(0.001);
    }
  });

  it('covers long songs with no gap at the seams', async () => {
    const n = 480 * 1024 + 90_000;
    const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.05) * 0.5);
    expect(lightWindowCount(n)).toBe(2);
    const stems = await separateLight(l, l, 32, async (_, x) => x.map(() => 1), () => undefined);
    for (let i = 480 * 1024 - 9000; i < n; i += 97) expect(Math.abs(stems[0].left[i] / 32767 - l[i] / 4)).toBeLessThan(0.001);
  });
});

describe('Model download', () => {
  afterEach(() => vi.unstubAllGlobals());
  const file = { url: 'https://example.test/model', bytes: 10 };
  const body = (from: number, to: number, end: 'close' | 'hang') =>
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(Uint8Array.from({ length: to - from }, (_, i) => from + i));
        if (end === 'close') c.close();
      },
    });

  it('continues where a stalled download stopped', async () => {
    const asked: Array<string | undefined> = [];
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
      const range = (init.headers as Record<string, string> | undefined)?.Range;
      asked.push(range);
      if (range) return Promise.resolve(new Response(body(4, 10, 'close'), { status: 206 }));
      const stream = body(0, 4, 'hang');
      const res = new Response(stream);
      const reader = stream.getReader();
      init.signal?.addEventListener('abort', () => void reader.cancel());
      return Promise.resolve({ ok: true, status: res.status, body: { getReader: () => reader } } as unknown as Response);
    });
    const data = new Uint8Array(await getModelFile(file, () => undefined, { stallMs: 40, pauseMs: 1 }));
    expect([...data]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(asked).toEqual([undefined, 'bytes=4-']);
  });

  it('gives up with a clear message when there is no connection', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(getModelFile(file, () => undefined, { stallMs: 40, pauseMs: 1 })).rejects.toThrow('internet connection');
  });
});
