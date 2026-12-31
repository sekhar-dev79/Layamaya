import type { StemEngine } from '@/engines/audio/stemRunner';

/** Remembers for a month which ways of splitting a song did not work on this device. */
const KEY = 'layamaya-stem-device';
const REMEMBER_MS = 30 * 24 * 3600 * 1000;

function read(): Partial<Record<StemEngine, number>> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export const gaveUpRecently = (engine: StemEngine): boolean => Date.now() - (Number(read()[engine]) || 0) < REMEMBER_MS;

export function rememberGiveUp(engine: StemEngine): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [engine]: Date.now() }));
  } catch {
    // Storage blocked: it is simply tried again next time
  }
}

/** True for an actual graphics chip. Browsers can also imitate one, which is slower than not using it. */
export async function hasRealGpu(): Promise<boolean> {
  type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
  if (!gpu) return false;
  try {
    const adapter = await Promise.race([gpu.requestAdapter(), new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
    return Boolean(adapter && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter);
  } catch {
    return false;
  }
}
