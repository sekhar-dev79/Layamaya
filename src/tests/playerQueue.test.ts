import { describe, expect, it } from 'vitest';
import type { AudioTrack } from '@/types';
import { pickNextTrackIndex, resolvePreviousAction } from '@/engines/playback/playerQueue';
import { createDefaultProject } from '@/templates/builtinTemplates';
import { EQ_PRESETS } from '@/engines/audio/audioEngine';

function mkTrack(id: string, name: string): AudioTrack {
  return {
    id,
    name,
    orderIndex: 0,
    dateAdded: 0,
    favorite: false,
    metadata: {
      originalFilename: `${name}.mp3`,
      displayTitle: name,
      artist: '',
      album: '',
      format: 'MP3',
      mimeType: 'audio/mpeg',
      sizeBytes: 1000,
      durationSec: 120,
    },
  };
}

describe('Music Player Queue Logic', () => {
  const tracks = [mkTrack('a', 'A'), mkTrack('b', 'B'), mkTrack('c', 'C')];

  it('auto-advances through playlist when repeat is off and stops after the last song', () => {
    expect(pickNextTrackIndex(tracks, 'a', false, 'off', true)).toBe(1);
    expect(pickNextTrackIndex(tracks, 'b', false, 'off', true)).toBe(2);
    expect(pickNextTrackIndex(tracks, 'c', false, 'off', true)).toBeNull();
  });

  it('wraps around cleanly when repeatMode is playlist or on manual next skip', () => {
    expect(pickNextTrackIndex(tracks, 'c', false, 'playlist', true)).toBe(0);
    expect(pickNextTrackIndex(tracks, 'c', false, 'off', false)).toBe(0);
  });

  it('never repeats the exact same track back-to-back in shuffle mode', () => {
    // rand returning 0.35 hits index 1 ('b'); must bump to index 2 ('c')
    expect(pickNextTrackIndex(tracks, 'b', true, 'off', true, () => 0.35)).toBe(2);
  });

  it('restarts current song on Previous if past 3s, otherwise pops history or steps back', () => {
    expect(resolvePreviousAction(tracks, 'b', 5.2, ['a'])).toEqual({ action: 'restart' });
    expect(resolvePreviousAction(tracks, 'b', 1.1, ['c'])).toEqual({ action: 'track', trackId: 'c' });
    expect(resolvePreviousAction(tracks, 'a', 0.5, [])).toEqual({ action: 'track', trackId: 'c' });
  });

  it('defaults loopSelection to false so repeat-off advances to next song, and provides valid EQ presets', () => {
    const p = createDefaultProject();
    expect(p.timeline.loopSelection).toBe(false);
    expect(EQ_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of EQ_PRESETS) {
      expect(preset.gains.length).toBe(5);
    }
  });
});
