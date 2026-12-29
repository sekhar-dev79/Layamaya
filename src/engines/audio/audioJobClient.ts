import type { AudioJobs } from '@/engines/audio/audioJobs';

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../../workers/audioJobs.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const entry = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    if (!entry) return;
    if (event.data.error) entry.reject(new Error(event.data.error));
    else entry.resolve(event.data.result);
  };
  worker.onerror = () => {
    for (const entry of waiting.values()) entry.reject(new Error('Audio processing stopped. The song may be too long for this device.'));
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

export function runAudioJob<K extends keyof AudioJobs>(
  name: K,
  ...args: Parameters<AudioJobs[K]>
): Promise<ReturnType<AudioJobs[K]>> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, name, args });
  });
}
