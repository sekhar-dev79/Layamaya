import type { BeatGrid } from '@/engines/analysis/beatGrid';
import { runAudioJob } from '@/engines/audio/audioJobClient';
import { decodeMediaFile } from '@/engines/audio/audioToolsEngine';

const grids = new Map<string, Promise<BeatGrid | null>>();

/** Beat positions for a song in the library. Worked out once, then remembered for this visit. */
export function getTrackBeats(trackId: string, loadBlob: () => Promise<Blob | null>): Promise<BeatGrid | null> {
  const known = grids.get(trackId);
  if (known) return known;
  const pending = (async () => {
    const blob = await loadBlob();
    if (!blob) return null;
    const audio = await decodeMediaFile(blob);
    const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, c) => audio.getChannelData(c));
    return runAudioJob('beatGrid', channels, audio.sampleRate);
  })().catch(() => {
    grids.delete(trackId);
    return null;
  });
  grids.set(trackId, pending);
  return pending;
}
