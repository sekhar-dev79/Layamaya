import { audioJobs, type AudioJobs } from '@/engines/audio/audioJobs';

self.onmessage = (event: MessageEvent<{ id: number; name: keyof AudioJobs; args: unknown[] }>) => {
  const { id, name, args } = event.data;
  try {
    const job = audioJobs[name] as (...a: unknown[]) => unknown;
    self.postMessage({ id, result: job(...args) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : 'Audio processing failed.' });
  }
};
