import type { AudioJobs } from '@/engines/audio/audioJobs';

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

const STOPPED = 'Audio processing stopped. The song may be too long for this device.';

function startWorker(): Worker {
  return new Worker(new URL('../../workers/audioJobs.worker.ts', import.meta.url), { type: 'module' });
}

function getWorker(): Worker {
  if (worker) return worker;
  worker = startWorker();
  worker.onmessage = (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const entry = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    if (!entry) return;
    if (event.data.error) entry.reject(new Error(event.data.error));
    else entry.resolve(event.data.result);
  };
  worker.onerror = () => {
    for (const entry of waiting.values()) entry.reject(new Error(STOPPED));
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

export function runAudioJob<K extends keyof AudioJobs>(
  name: K,
  ...args: Parameters<AudioJobs[K]>
): Promise<Awaited<ReturnType<AudioJobs[K]>>> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, name, args });
  });
}

/**
 * Same as runAudioJob, but in a worker of its own that is thrown away afterwards.
 * Aborting the signal stops the work at once and frees its memory.
 */
export function runCancellableJob<K extends keyof AudioJobs>(
  signal: AbortSignal,
  name: K,
  ...args: Parameters<AudioJobs[K]>
): Promise<Awaited<ReturnType<AudioJobs[K]>>> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const own = startWorker();
    const finish = () => {
      signal.removeEventListener('abort', onAbort);
      own.terminate();
    };
    const onAbort = () => {
      finish();
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort);
    own.onmessage = (event: MessageEvent<{ result?: unknown; error?: string }>) => {
      finish();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.result as Awaited<ReturnType<AudioJobs[K]>>);
    };
    own.onerror = () => {
      finish();
      reject(new Error(STOPPED));
    };
    own.postMessage({ id: 0, name, args });
  });
}
