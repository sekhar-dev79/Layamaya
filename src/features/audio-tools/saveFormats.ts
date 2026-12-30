import type { AudioOutputFormat } from '@/engines/export/ffmpegAudio';

export const FORMATS: ReadonlyArray<readonly [AudioOutputFormat, string]> = [
  ['mp3', 'MP3, plays everywhere'],
  ['wav', 'WAV, full quality'],
  ['m4a', 'M4A, for iPhone'],
  ['ogg', 'OGG Vorbis'],
  ['opus', 'Opus, smallest'],
  ['flac', 'FLAC, smaller full quality'],
];

export const BITRATES: ReadonlyArray<readonly [number, string]> = [
  [320, '320 kbps, best'],
  [256, '256 kbps'],
  [192, '192 kbps, good'],
  [128, '128 kbps, small'],
  [96, '96 kbps, speech'],
  [64, '64 kbps, smallest'],
];

export const isLossless = (f: AudioOutputFormat) => f === 'wav' || f === 'flac';
