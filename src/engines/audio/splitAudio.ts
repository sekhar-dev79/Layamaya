import { detectSilences } from '@/engines/audio/advancedAudioTools';

export interface SplitParams {
  mode: 'silence' | 'length' | 'parts';
  thresholdDb: number;
  minGapSec: number;
  /** Pieces shorter than this join the piece before them */
  minPartSec: number;
  everySec: number;
  parts: number;
}

export interface AudioPart {
  startSec: number;
  endSec: number;
}

export function planSplit(channels: Float32Array[], sampleRate: number, p: SplitParams): AudioPart[] {
  const total = (channels[0]?.length ?? 0) / sampleRate;
  if (total <= 0) return [];
  if (p.mode === 'silence') {
    const gaps = detectSilences(channels, sampleRate, { thresholdDb: p.thresholdDb, minDurationSec: p.minGapSec });
    const parts: AudioPart[] = [];
    let cursor = 0;
    for (const gap of [...gaps, { startSec: total, endSec: total }]) {
      const part = { startSec: Math.max(0, cursor - 0.05), endSec: Math.min(total, gap.startSec + 0.12) };
      cursor = gap.endSec;
      if (gap.startSec - part.startSec < 0.05) continue;
      const last = parts[parts.length - 1];
      if (last && part.endSec - part.startSec < p.minPartSec) last.endSec = part.endSec;
      else parts.push(part);
    }
    return parts;
  }
  const size = p.mode === 'parts' ? total / Math.max(1, Math.round(p.parts)) : Math.max(1, p.everySec);
  const parts: AudioPart[] = [];
  for (let i = 0; i * size < total - 0.02 && parts.length < 200; i++) {
    parts.push({ startSec: i * size, endSec: Math.min(total, (i + 1) * size) });
  }
  return parts;
}

/** Copies a stretch of audio with tiny fades so it never starts or ends on a click. */
export function cutPart(channels: Float32Array[], sampleRate: number, part: AudioPart): Float32Array[] {
  const from = Math.max(0, Math.floor(part.startSec * sampleRate));
  const to = Math.min(channels[0].length, Math.ceil(part.endSec * sampleRate));
  const fade = Math.min(Math.floor((to - from) / 2), Math.round(sampleRate * 0.004));
  return channels.map((ch) => {
    const out = ch.slice(from, to);
    for (let i = 0; i < fade; i++) {
      out[i] *= i / fade;
      out[out.length - 1 - i] *= i / fade;
    }
    return out;
  });
}
