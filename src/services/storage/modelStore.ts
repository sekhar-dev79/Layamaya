/** Downloads AI model files once and keeps them in the browser. Nothing is ever uploaded. */
const MODEL_CACHE = 'layamaya-models-v1';
const STALL_MS = 25_000;
const TRIES = 4;
/** Even a connection that keeps breaking ends at some point. */
const MAX_REQUESTS = 60;

export interface ModelFile {
  url: string;
  bytes: number;
}

export class DownloadError extends Error {}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(MODEL_CACHE);
  } catch {
    return null; // Private windows may refuse storage: the file is then used once
  }
}

/** One request, continuing after the bytes already there. Gives up when nothing arrives for a while. */
async function readInto(file: ModelFile, target: Uint8Array, loaded: number, onBytes: (loaded: number) => void, stallMs: number): Promise<number> {
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), stallMs);
  let at = loaded;
  try {
    const res = await fetch(file.url, {
      mode: 'cors',
      credentials: 'omit',
      signal: abort.signal,
      headers: at > 0 ? { Range: `bytes=${at}-` } : undefined,
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    if (at > 0 && res.status !== 206) at = 0; // The server starts over
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > target.length) throw new Error('unexpected size');
      target.set(value, at);
      at += value.length;
      onBytes(at);
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(), stallMs);
    }
    return at;
  } catch {
    return at;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

export async function getModelFile(
  file: ModelFile,
  onBytes: (loaded: number) => void,
  { stallMs = STALL_MS, pauseMs = 1500 } = {},
): Promise<ArrayBuffer> {
  const cache = await openCache();
  const cached = await cache?.match(file.url).catch(() => undefined);
  if (cached) {
    const data = await cached.arrayBuffer();
    if (data.byteLength === file.bytes) {
      onBytes(file.bytes);
      return data;
    }
    await cache?.delete(file.url).catch(() => undefined); // Left over from a broken download
  }
  const data = new Uint8Array(file.bytes);
  let loaded = 0;
  let failures = 0;
  for (let request = 0; request < MAX_REQUESTS && failures < TRIES && loaded < file.bytes; request++) {
    if (request > 0) await wait(pauseMs * Math.max(1, failures));
    const before = loaded;
    loaded = await readInto(file, data, loaded, onBytes, stallMs);
    failures = loaded > before ? 0 : failures + 1; // Slow but moving: keep going
  }
  if (loaded !== file.bytes) {
    throw new DownloadError('The AI model could not be downloaded. Check your internet connection and try again.');
  }
  await cache?.put(file.url, new Response(new Blob([data]))).catch(() => undefined);
  return data.buffer;
}

/** Forgets a stored file, for when it turns out to be damaged. */
export async function forgetModelFile(file: ModelFile): Promise<void> {
  await (await openCache())?.delete(file.url).catch(() => undefined);
}
