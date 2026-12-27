import type { AudioTrack, RepeatMode } from '@/types';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { useLibraryStore } from '@/stores/useLibraryStore';

const MAX_HISTORY = 200;
const playHistory: string[] = [];

export function clearPlayerHistory(): void {
  playHistory.length = 0;
}

export function pushPlayedTrack(trackId: string): void {
  if (!trackId) return;
  if (playHistory[playHistory.length - 1] === trackId) return;
  playHistory.push(trackId);
  if (playHistory.length > MAX_HISTORY) playHistory.shift();
}

/**
 * Computes the next track index with true music-player behavior:
 * - On auto-advance (fromEnded=true):
 *   - repeat='off' & !shuffle: plays through to the last song, then returns null (stops cleanly)
 *   - repeat='playlist' & !shuffle: wraps around to track 0
 *   - shuffle: picks a different track randomly when more than 1 track exists
 * - On manual skip (fromEnded=false): always advances (wrapping or shuffling).
 */
export function pickNextTrackIndex(
  tracks: AudioTrack[],
  currentId: string | null,
  shuffle: boolean,
  repeatMode: RepeatMode,
  fromEnded: boolean,
  rand: () => number = Math.random,
): number | null {
  const len = tracks.length;
  if (len === 0) return null;
  if (len === 1) {
    return repeatMode === 'playlist' || !fromEnded ? 0 : null;
  }

  const idx = currentId ? tracks.findIndex((t) => t.id === currentId) : -1;

  if (shuffle) {
    let next = Math.floor(rand() * len);
    if (next === idx) next = (next + 1) % len;
    return next;
  }

  const candidate = idx < 0 ? 0 : idx + 1;
  if (candidate < len) return candidate;
  if (repeatMode === 'playlist' || !fromEnded) return 0;
  return null;
}

/**
 * Computes whether pressing Previous should restart the current song (> 3s played)
 * or navigate to the previously played / previous track.
 */
export function resolvePreviousAction(
  tracks: AudioTrack[],
  currentId: string | null,
  currentTimeSec: number,
  history: string[],
): { action: 'restart' } | { action: 'track'; trackId: string } | { action: 'none' } {
  if (tracks.length === 0) return { action: 'none' };
  if (currentTimeSec > 3) return { action: 'restart' };

  while (history.length > 0) {
    const prevId = history.pop()!;
    if (prevId !== currentId && tracks.some((t) => t.id === prevId)) {
      return { action: 'track', trackId: prevId };
    }
  }

  if (tracks.length === 1) return { action: 'restart' };
  const idx = currentId ? tracks.findIndex((t) => t.id === currentId) : 0;
  const prevIdx = (idx - 1 + tracks.length) % tracks.length;
  return { action: 'track', trackId: tracks[prevIdx].id };
}

export async function playNextTrack(fromEnded = false, autoPlay = true): Promise<void> {
  const pb = playbackEngine.getSnapshot();
  const lib = useLibraryStore.getState();
  const nextIdx = pickNextTrackIndex(lib.tracks, lib.activeTrackId, pb.shuffle, pb.repeatMode, fromEnded);
  if (nextIdx === null) return;
  if (lib.activeTrackId) pushPlayedTrack(lib.activeTrackId);
  const target = lib.tracks[nextIdx];
  await lib.selectTrack(target.id, autoPlay || pb.isPlaying);
}

export async function playPreviousTrack(autoPlay = true): Promise<void> {
  const pb = playbackEngine.getSnapshot();
  const lib = useLibraryStore.getState();
  const decision = resolvePreviousAction(lib.tracks, lib.activeTrackId, playbackEngine.getExactTime(), playHistory);
  if (decision.action === 'none') return;
  if (decision.action === 'restart') {
    playbackEngine.seek(0);
    if (autoPlay && !pb.isPlaying) await playbackEngine.play();
    return;
  }
  await lib.selectTrack(decision.trackId, autoPlay || pb.isPlaying);
}

export function cycleRepeatMode(): RepeatMode {
  const cur = playbackEngine.getSnapshot().repeatMode;
  const next: RepeatMode = cur === 'off' ? 'playlist' : cur === 'playlist' ? 'track' : 'off';
  playbackEngine.setRepeatMode(next);
  return next;
}

/** Wires OS / lock-screen / headset media controls where supported (Android, iOS, Windows, macOS). */
export function registerMediaSessionHandlers(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const trySet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // unsupported action in this browser
    }
  };
  trySet('play', () => void playbackEngine.play());
  trySet('pause', () => playbackEngine.pause());
  trySet('stop', () => playbackEngine.stop());
  trySet('previoustrack', () => void playPreviousTrack(true));
  trySet('nexttrack', () => void playNextTrack(false, true));
  trySet('seekbackward', (details) => playbackEngine.seekBy(-(details.seekOffset ?? 5)));
  trySet('seekforward', (details) => playbackEngine.seekBy(details.seekOffset ?? 5));
  trySet('seekto', (details) => {
    if (typeof details.seekTime === 'number') playbackEngine.seek(details.seekTime);
  });
}

export function updateMediaSessionMetadata(track: AudioTrack | undefined): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (!track || typeof MediaMetadata === 'undefined') return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.metadata.displayTitle || track.name,
      artist: track.metadata.artist || 'Layamaya',
      album: track.metadata.album || 'Local Library',
      artwork: track.metadata.artworkDataUrl
        ? [{ src: track.metadata.artworkDataUrl, sizes: '512x512', type: 'image/png' }]
        : [],
    });
  } catch {
    // ignore metadata errors
  }
}
