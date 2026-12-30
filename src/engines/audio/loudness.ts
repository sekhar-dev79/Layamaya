import { dbToGain, gainToDb, runBiquad, type Biquad } from '@/engines/audio/biquad';
import { limitPeaks } from '@/engines/audio/limiter';

/** Loudness as streaming services measure it: ITU-R BS.1770 / EBU R128. */
export interface LoudnessReport {
  /** Whole-track loudness in LUFS. -Infinity when the audio is silent. */
  integrated: number;
  momentaryMax: number;
  shortTermMax: number;
  /** Loudness range in LU: how much the level moves between quiet and loud parts */
  range: number;
  truePeakDb: number;
  /** Short-term loudness once a second, for drawing */
  timeline: number[];
}

export const LOUDNESS_TARGETS = [
  { id: 'spotify', label: 'Spotify, YouTube, Tidal', lufs: -14, peak: -1 },
  { id: 'apple', label: 'Apple Music', lufs: -16, peak: -1 },
  { id: 'podcast', label: 'Podcast', lufs: -16, peak: -1.5 },
  { id: 'reels', label: 'Reels and Shorts', lufs: -12, peak: -1 },
  { id: 'club', label: 'Club and DJ', lufs: -9, peak: -0.5 },
  { id: 'broadcast', label: 'TV and radio (EBU R128)', lufs: -23, peak: -1 },
] as const;

function kWeighting(sampleRate: number): [Biquad, Biquad] {
  let k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  let q = 0.7071752369554196;
  const vh = Math.pow(10, 3.999843853973347 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  let a0 = 1 + k / q + k * k;
  const shelf = {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
  k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  return [shelf, { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 }];
}

const toLufs = (power: number) => (power > 1e-12 ? -0.691 + 10 * Math.log10(power) : -Infinity);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

/** 4x oversampled peak, so peaks that fall between samples are found too. */
export function truePeak(channels: Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak < 1e-6) return peak;
  const half = 8;
  const phases = [0.25, 0.5, 0.75].map((frac) => {
    const taps = new Float32Array(half * 2);
    for (let t = 0; t < taps.length; t++) {
      const x = t - half + 1 - frac;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      taps[t] = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
    }
    return taps;
  });
  const near = peak * 0.7;
  let best = peak;
  for (const ch of channels) {
    for (let i = half; i < ch.length - half; i++) {
      if (Math.abs(ch[i]) < near && Math.abs(ch[i + 1]) < near) continue;
      for (const taps of phases) {
        let v = 0;
        for (let t = 0; t < taps.length; t++) v += ch[i - half + 1 + t] * taps[t];
        best = Math.max(best, Math.abs(v));
      }
    }
  }
  return best;
}

export function measureLoudness(channels: Float32Array[], sampleRate: number): LoudnessReport {
  const len = channels[0]?.length ?? 0;
  const [shelf, highpass] = kWeighting(sampleRate);
  // Energy in 100 ms steps. Every window below is built from these
  const step = Math.max(1, Math.round(sampleRate * 0.1));
  const steps = Math.max(1, Math.floor(len / step));
  const energy = new Float64Array(steps);
  for (const ch of channels) {
    const w = runBiquad(ch, shelf);
    runBiquad(w, highpass, w);
    for (let s = 0; s < steps; s++) {
      let sum = 0;
      const end = Math.min(len, (s + 1) * step);
      for (let i = s * step; i < end; i++) sum += w[i] * w[i];
      energy[s] += sum / step;
    }
  }
  const windows = (size: number) => {
    const span = Math.min(size, steps);
    const out: number[] = [];
    let sum = 0;
    for (let s = 0; s < steps; s++) {
      sum += energy[s];
      if (s >= span) sum -= energy[s - span];
      if (s >= span - 1) out.push(Math.max(0, sum) / span);
    }
    return out;
  };
  const momentary = windows(4);
  const shortTerm = windows(30);

  const loud = momentary.filter((p) => toLufs(p) > -70);
  const gate = toLufs(mean(loud)) - 10;
  const kept = loud.filter((p) => toLufs(p) > gate);
  const integrated = kept.length ? toLufs(mean(kept)) : -Infinity;

  const stLoud = shortTerm.filter((p) => toLufs(p) > -70);
  const stGate = toLufs(mean(stLoud)) - 20;
  const spread = stLoud.map(toLufs).filter((l) => l > stGate).sort((a, b) => a - b);
  const at = (f: number) => spread[Math.min(spread.length - 1, Math.max(0, Math.round(f * (spread.length - 1))))] ?? 0;

  return {
    integrated,
    momentaryMax: toLufs(momentary.reduce((a, b) => Math.max(a, b), 0)),
    shortTermMax: toLufs(shortTerm.reduce((a, b) => Math.max(a, b), 0)),
    range: spread.length > 1 ? at(0.95) - at(0.1) : 0,
    truePeakDb: gainToDb(truePeak(channels)),
    timeline: shortTerm.filter((_, i) => i % 10 === 0).map((p) => Math.max(-70, toLufs(p))),
  };
}

export interface LoudnessResult {
  channels: Float32Array[];
  before: LoudnessReport;
  after: LoudnessReport;
}

/** Brings a track to a loudness target without letting peaks pass the ceiling. */
export function normalizeLoudness(
  channels: Float32Array[],
  sampleRate: number,
  targetLufs: number,
  ceilingDb: number,
): LoudnessResult {
  const before = measureLoudness(channels, sampleRate);
  if (!Number.isFinite(before.integrated)) throw new Error('This audio is silent, so there is nothing to level.');
  let gainDb = targetLufs - before.integrated;
  let ceiling = ceilingDb;
  let out = channels;
  let after = before;
  // Limiting takes a little loudness away, so measure and correct a few times
  for (let round = 0; round < 4; round++) {
    const g = dbToGain(gainDb);
    out = limitPeaks(channels.map((ch) => ch.map((v) => v * g)), sampleRate, ceiling);
    after = measureLoudness(out, sampleRate);
    const miss = targetLufs - after.integrated;
    const over = after.truePeakDb - ceilingDb;
    if (over > 0.05) ceiling -= over;
    if (Math.abs(miss) < 0.1 && over <= 0.05) break;
    gainDb += Math.max(-3, Math.min(3, miss));
  }
  return { channels: out, before, after };
}
