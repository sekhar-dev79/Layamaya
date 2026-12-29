import { floatToInt16, type StemPcm } from '@/engines/audio/stemMixerCore';

/** Fixed input length and stem order of the htdemucs_6s network. */
export const MODEL_SEGMENT = 343_980;
export const MODEL_RATE = 44_100;
export const STEM_IDS = ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'] as const;
export type StemId = (typeof STEM_IDS)[number];

export type SeparationQuality = 'fast' | 'best';

/** Runs the network on one [L…, R…] segment and returns stems × 2 × MODEL_SEGMENT samples. */
export type RunSegment = (input: Float32Array) => Promise<Float32Array>;

/**
 * Splits a whole song by running the network on overlapping windows and blending the seams.
 * Whatever the network does not assign to a stem goes to "other", so with every fader at 100%
 * the stems add back up to the original recording. Stems missing from `keep` are folded into
 * "other" the same way, which saves memory on small phones.
 */
export async function separateSong(
  left: Float32Array,
  right: Float32Array,
  quality: SeparationQuality,
  run: RunSegment,
  onProgress: (done: number, total: number) => void,
  allocate: (samples: number) => Int16Array = (n) => new Int16Array(n),
  segment = MODEL_SEGMENT,
  keep: readonly StemId[] = STEM_IDS,
): Promise<StemPcm[]> {
  const len = left.length;
  const count = STEM_IDS.length;
  const overlap = quality === 'best' ? 0.25 : 0.1;
  const stride = Math.floor(segment * (1 - overlap));
  const total = Math.max(1, Math.ceil((len - segment * overlap) / stride));

  let sum = 0;
  let sq = 0;
  for (let i = 0; i < len; i++) {
    const m = (left[i] + right[i]) * 0.5;
    sum += m;
    sq += m * m;
  }
  const mean = sum / Math.max(1, len);
  const std = Math.sqrt(Math.max(1e-10, sq / Math.max(1, len) - mean * mean)) + 1e-8;

  const weight = new Float32Array(segment);
  for (let i = 0; i < segment; i++) weight[i] = Math.min(i + 1, segment - i) / (segment / 2);

  const stems: StemPcm[] = keep.map(() => ({ left: allocate(len), right: allocate(len) }));
  const slot = STEM_IDS.map((id) => keep.indexOf(id));
  const acc = Array.from({ length: count * 2 }, () => new Float32Array(segment));
  const accWeight = new Float32Array(segment);
  const input = new Float32Array(segment * 2);
  const other = keep.indexOf('other');

  onProgress(0, total);
  for (let s = 0; s < total; s++) {
    const start = s * stride;
    input.fill(0);
    const available = Math.min(segment, len - start);
    for (let i = 0; i < available; i++) {
      input[i] = left[start + i] / std;
      input[segment + i] = right[start + i] / std;
    }
    const out = await run(input);
    for (let c = 0; c < count * 2; c++) {
      const dst = acc[c];
      const base = c * segment;
      for (let i = 0; i < segment; i++) dst[i] += out[base + i] * weight[i] * std;
    }
    for (let i = 0; i < segment; i++) accWeight[i] += weight[i];

    // Everything before the next window is final: write it out and slide along
    const ready = s === total - 1 ? available : Math.min(stride, available);
    const block = new Float32Array(ready);
    const rest = [new Float32Array(ready), new Float32Array(ready)];
    for (let i = 0; i < ready; i++) {
      rest[0][i] = left[start + i];
      rest[1][i] = right[start + i];
    }
    for (let c = 0; c < count * 2; c++) {
      const stem = slot[c >> 1];
      if (stem < 0 || stem === other) continue;
      const side = c & 1;
      for (let i = 0; i < ready; i++) {
        block[i] = acc[c][i] / accWeight[i];
        rest[side][i] -= block[i];
      }
      floatToInt16(block, (side === 0 ? stems[stem].left : stems[stem].right).subarray(start, start + ready) as Int16Array);
    }
    floatToInt16(rest[0], stems[other].left.subarray(start, start + ready) as Int16Array);
    floatToInt16(rest[1], stems[other].right.subarray(start, start + ready) as Int16Array);
    for (const a of [...acc, accWeight]) {
      a.copyWithin(0, stride);
      a.fill(0, segment - stride);
    }
    onProgress(s + 1, total);
  }
  return stems;
}
