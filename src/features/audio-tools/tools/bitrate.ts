import type { AudioOutputFormat } from '@/engines/export/ffmpegAudio';

export interface ConvertParams {
  goal: 'quality' | 'size';
  format: AudioOutputFormat;
  bitrate: number;
  sampleRate: number;
  channels: 1 | 2;
  sizeMb: number;
}

const LADDER = [320, 256, 192, 160, 128, 96, 64, 48, 40, 32];

/** The best MP3 bitrate that still fits, or null when even the smallest is too big. */
export function bitrateForSize(sizeMb: number, seconds: number): number | null {
  const room = (sizeMb * 1024 * 1024 * 8 * 0.985) / 1000 / Math.max(1, seconds);
  return LADDER.find((kbps) => kbps <= room) ?? null;
}
