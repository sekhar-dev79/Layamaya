import { audioJobs, type AudioJobs } from '@/engines/audio/audioJobs';

/** Finds every sample buffer in a result, so it is handed over instead of copied. */
function collectBuffers(value: unknown, found: Set<ArrayBuffer>): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) {
    if (value.buffer instanceof ArrayBuffer) found.add(value.buffer);
  } else if (Array.isArray(value)) {
    if (typeof value[0] === 'object') for (const item of value) collectBuffers(item, found);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectBuffers(item, found);
  }
  return found;
}

self.onmessage = async (event: MessageEvent<{ id: number; name: keyof AudioJobs; args: unknown[] }>) => {
  const { id, name, args } = event.data;
  try {
    const job = audioJobs[name] as (...a: unknown[]) => unknown;
    const result = await job(...args);
    self.postMessage({ id, result }, { transfer: [...collectBuffers(result, new Set())] });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : 'Audio processing failed.' });
  }
};
