import type { StemPcm } from '@/engines/audio/stemMixerCore';
import type { BeatGrid } from '@/engines/analysis/beatGrid';
import type { HarmonyReport } from '@/engines/analysis/chords';
import type { StemId } from '@/engines/audio/stemSeparation';

/** Separated songs stay on this device so reopening one is instant. Oldest is dropped first. */
const CACHE = 'layamaya-stems-v1';
const INDEX_KEY = 'layamaya-stem-index';
const MAX_SONGS = 3;

export interface SavedStemSong {
  key: string;
  title: string;
  durationSec: number;
  method: 'ai' | 'quick';
  stemIds: StemId[];
  grid: BeatGrid | null;
  harmony: HarmonyReport | null;
  savedAt: number;
}

const urlFor = (key: string, stem: string, side: string) => `/__stems/${key}/${stem}/${side}`;

export function listSavedStemSongs(): SavedStemSong[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as SavedStemSong[]) : [];
  } catch {
    return [];
  }
}

function writeIndex(songs: SavedStemSong[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(songs));
  } catch {
    // Storage full or blocked: the song simply will not be listed next time
  }
}

export async function removeStemSong(key: string): Promise<void> {
  const song = listSavedStemSongs().find((s) => s.key === key);
  writeIndex(listSavedStemSongs().filter((s) => s.key !== key));
  if (!song || !('caches' in globalThis)) return;
  const cache = await caches.open(CACHE);
  for (const id of song.stemIds) {
    await cache.delete(urlFor(key, id, 'l'));
    await cache.delete(urlFor(key, id, 'r'));
  }
}

export async function saveStemSong(song: SavedStemSong, stems: StemPcm[]): Promise<boolean> {
  if (!('caches' in globalThis)) return false;
  try {
    const others = listSavedStemSongs().filter((s) => s.key !== song.key);
    for (const old of others.slice(MAX_SONGS - 1)) await removeStemSong(old.key);
    const cache = await caches.open(CACHE);
    for (let i = 0; i < stems.length; i++) {
      // Shared memory cannot be stored directly, so copy one channel at a time
      await cache.put(urlFor(song.key, song.stemIds[i], 'l'), new Response(new Int16Array(stems[i].left)));
      await cache.put(urlFor(song.key, song.stemIds[i], 'r'), new Response(new Int16Array(stems[i].right)));
    }
    writeIndex([song, ...others.slice(0, MAX_SONGS - 1)]);
    return true;
  } catch {
    await removeStemSong(song.key).catch(() => undefined);
    return false;
  }
}

export async function loadStemSong(key: string): Promise<{ song: SavedStemSong; stems: StemPcm[] } | null> {
  const song = listSavedStemSongs().find((s) => s.key === key);
  if (!song || !('caches' in globalThis)) return null;
  const cache = await caches.open(CACHE);
  const stems: StemPcm[] = [];
  for (const id of song.stemIds) {
    const l = await cache.match(urlFor(key, id, 'l'));
    const r = await cache.match(urlFor(key, id, 'r'));
    if (!l || !r) {
      await removeStemSong(key);
      return null;
    }
    stems.push({ left: new Int16Array(await l.arrayBuffer()), right: new Int16Array(await r.arrayBuffer()) });
  }
  return { song, stems };
}
