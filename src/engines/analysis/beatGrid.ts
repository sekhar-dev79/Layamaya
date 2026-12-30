import { ComplexFFT, makePeriodicHann } from '@/engines/audio/spectralDsp';

export interface BeatGrid {
  bpm: number;
  /** Beat times in seconds */
  beats: number[];
  /** Index of the first downbeat (bar start), 0..3 */
  downbeat: number;
  /** Times of clearly louder hits: drops, fills, section starts */
  accents: number[];
}

const ANALYSIS_RATE = 22050;
const N = 1024;
const HOP = 256;

/** Averages neighbouring samples down to roughly 22 kHz mono. */
export function toAnalysisMono(channels: Float32Array[], sampleRate: number): { data: Float32Array; rate: number } {
  const step = Math.max(1, Math.round(sampleRate / ANALYSIS_RATE));
  const len = Math.floor((channels[0]?.length ?? 0) / step);
  const data = new Float32Array(len);
  const scale = 1 / (step * Math.max(1, channels.length));
  for (const ch of channels) {
    for (let i = 0; i < len; i++) {
      let s = 0;
      for (let k = 0; k < step; k++) s += ch[i * step + k];
      data[i] += s * scale;
    }
  }
  return { data, rate: sampleRate / step };
}

/** Finds tempo, every beat, bar starts and big hits for a whole song. */
export function computeBeatGrid(channels: Float32Array[], sampleRate: number): BeatGrid {
  const { data, rate } = toAnalysisMono(channels, sampleRate);
  const fps = rate / HOP;
  const frames = Math.max(0, Math.floor((data.length - N) / HOP));
  if (frames < fps * 2) return { bpm: 0, beats: [], downbeat: 0, accents: [] };

  // 1. Onset strength: how much each log-spaced band rises from one frame to the next
  const fft = new ComplexFFT(N);
  const win = makePeriodicHann(N);
  const bands = 28;
  const edges = Array.from({ length: bands + 1 }, (_, i) =>
    Math.max(1, Math.round((30 * Math.pow(10000 / 30, i / bands) * N) / rate)),
  );
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const onset = new Float32Array(frames);
  const low = new Float32Array(frames);
  const loud = new Float32Array(frames);
  let prev = new Float32Array(bands);
  let cur = new Float32Array(bands);
  for (let f = 0; f < frames; f++) {
    const at = f * HOP;
    for (let i = 0; i < N; i++) {
      re[i] = data[at + i] * win[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    let flux = 0;
    for (let b = 0; b < bands; b++) {
      let e = 0;
      const end = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = edges[b]; k < end; k++) e += re[k] * re[k] + im[k] * im[k];
      loud[f] += e;
      cur[b] = Math.log1p(1000 * (e / (end - edges[b])));
      const rise = Math.max(0, cur[b] - prev[b]);
      flux += rise;
      if (b < 7) low[f] += rise;
    }
    onset[f] = f === 0 ? 0 : flux;
    [prev, cur] = [cur, prev];
  }

  // Remove the slow trend so loud sections do not outvote quiet ones
  const half = Math.round(fps * 0.5);
  const prefix = new Float64Array(frames + 1);
  for (let f = 0; f < frames; f++) prefix[f + 1] = prefix[f] + onset[f];
  const env = new Float32Array(frames);
  let power = 0;
  for (let f = 0; f < frames; f++) {
    const a = Math.max(0, f - half);
    const b = Math.min(frames, f + half);
    env[f] = Math.max(0, onset[f] - (prefix[b] - prefix[a]) / (b - a));
    power += env[f] * env[f];
  }
  const norm = 1 / Math.sqrt(Math.max(1e-9, power / frames));
  for (let f = 0; f < frames; f++) env[f] *= norm;

  // 2. Tempo: autocorrelation supported by its multiples, with a mild preference for ~110 BPM
  const maxLag = Math.min(frames - 1, Math.ceil((60 / 50) * fps) * 4);
  const ac = new Float32Array(maxLag + 2);
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0;
    for (let f = lag; f < frames; f++) s += env[f] * env[f - lag];
    ac[lag] = s / (frames - lag);
  }
  const acAt = (lag: number) => {
    const i = Math.floor(lag);
    return i + 1 > maxLag ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (lag - i);
  };
  let bpm = 120;
  let bestScore = -Infinity;
  for (let t = 60; t <= 190; t += 0.25) {
    const lag = (60 / t) * fps;
    const support = acAt(lag) + 0.5 * acAt(lag * 2) + 0.25 * acAt(lag * 4);
    const pref = Math.exp(-0.5 * Math.pow(Math.log2(t / 110) / 0.9, 2));
    if (support * pref > bestScore) {
      bestScore = support * pref;
      bpm = t;
    }
  }

  // 3. Beats: best path through strong onsets that keeps the spacing steady
  const period = (60 / bpm) * fps;
  const score = new Float32Array(frames);
  const from = new Int32Array(frames).fill(-1);
  const minGap = Math.max(1, Math.round(period * 0.55));
  const maxGap = Math.round(period * 1.8);
  for (let f = 0; f < frames; f++) {
    let best = 0;
    let arg = -1;
    for (let g = minGap; g <= maxGap && f - g >= 0; g++) {
      const d = Math.log(g / period);
      const v = score[f - g] - 100 * d * d;
      if (v > best) {
        best = v;
        arg = f - g;
      }
    }
    score[f] = env[f] + best;
    from[f] = arg;
  }
  let end = frames - 1;
  for (let f = Math.max(0, frames - Math.round(period * 1.5)); f < frames; f++) if (score[f] > score[end]) end = f;
  const beatFrames: number[] = [];
  for (let f = end; f >= 0; f = from[f]) {
    beatFrames.push(f);
    if (from[f] < 0) break;
  }
  beatFrames.reverse();
  // An onset shows up while the hit is still entering the analysis window
  const toSec = (f: number) => (f * HOP + N * 0.62) / rate;
  const beats = beatFrames.map((f) => Number(toSec(f).toFixed(4)));
  if (beats.length > 8) {
    const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
    const mid = gaps.slice(Math.floor(gaps.length * 0.25), Math.ceil(gaps.length * 0.75));
    bpm = 60 / (mid.reduce((a, b) => a + b, 0) / mid.length);
  }

  // 4. Bar starts: the beat position with the most low-end energy
  const barScore = [0, 0, 0, 0];
  const strength = beatFrames.map((f, i) => {
    let peak = 0;
    for (let k = Math.max(0, f - 2); k <= Math.min(frames - 1, f + 2); k++) peak = Math.max(peak, env[k]);
    barScore[i % 4] += low[f];
    return peak;
  });
  const downbeat = barScore.indexOf(Math.max(...barScore));

  // 5. Big hits: strong onsets that also raise the overall loudness
  const accents: number[] = [];
  const sorted = [...strength].sort((a, b) => a - b);
  const bar = sorted[Math.floor(sorted.length * 0.82)] ?? 0;
  let last = -10;
  strength.forEach((v, i) => {
    if (v > bar && beats[i] - last > 1.2) {
      accents.push(beats[i]);
      last = beats[i];
    }
  });

  return { bpm: Math.round(bpm * 10) / 10, beats, downbeat, accents };
}

/** Number of entries at or before `time` (binary search). */
export function countUntil(times: number[], time: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
