import { describe, expect, it } from 'vitest';
import {
  clearFolderMemory,
  getLocalTrackFile,
  parseTrackNameFromFilename,
  scanFileListForAudio,
} from '@/services/storage/localFolderService';

describe('Zero-Copy Local Music Folder Service', () => {
  it('parses title, artist, album, and format from filename & subfolder path', () => {
    expect(
      parseTrackNameFromFilename('A.R. Rahman - Roja.mp3', 'Music/90s Hits/A.R. Rahman - Roja.mp3'),
    ).toEqual({
      title: 'Roja',
      artist: 'A.R. Rahman',
      album: '90s Hits',
      format: 'MP3',
    });

    expect(parseTrackNameFromFilename('01 - Opening_Theme.flac', 'OST/01 - Opening_Theme.flac')).toEqual({
      title: 'Opening Theme',
      artist: '',
      album: 'OST',
      format: 'FLAC',
    });

    expect(parseTrackNameFromFilename('instrumental_beat.wav')).toEqual({
      title: 'instrumental beat',
      artist: '',
      album: '',
      format: 'WAV',
    });
  });

  it('filters supported audio files cleanly without duplicating bytes into IndexedDB', async () => {
    const mp3 = new File([new Uint8Array([1, 2, 3])], 'Artist - Track One.mp3', { type: 'audio/mpeg' });
    const flac = new File([new Uint8Array([4, 5, 6])], 'Track Two.flac', { type: 'audio/flac' });
    const cover = new File([new Uint8Array([7, 8])], 'cover.jpg', { type: 'image/jpeg' });
    const txt = new File(['notes'], 'readme.txt', { type: 'text/plain' });

    Object.defineProperty(mp3, 'webkitRelativePath', { value: 'MyMusic/AlbumA/Artist - Track One.mp3' });
    Object.defineProperty(flac, 'webkitRelativePath', { value: 'MyMusic/AlbumB/Track Two.flac' });
    Object.defineProperty(cover, 'webkitRelativePath', { value: 'MyMusic/AlbumA/cover.jpg' });

    const { folder, tracks } = scanFileListForAudio([mp3, flac, cover, txt], 10);
    expect(folder.name).toBe('MyMusic');
    expect(folder.mode).toBe('session');
    expect(folder.trackCount).toBe(2);
    expect(tracks.length).toBe(2);
    expect(tracks.every((t) => t.isLocalRef === true)).toBe(true);

    const fileBack = await getLocalTrackFile(tracks[0].id);
    expect(fileBack).not.toBeNull();
    expect(fileBack?.name).toBe(tracks[0].metadata.originalFilename);

    clearFolderMemory(folder.id);
    const cleared = await getLocalTrackFile(tracks[0].id);
    expect(cleared).toBeNull();
  });
});
