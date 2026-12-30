import { ComplexFFT, makePeriodicHann } from '@/engines/audio/spectralDsp';
import { toAnalysisMono } from '@/engines/analysis/beatGrid';

export interface ChordSpan {
  start: number;
  end: number;
  /** e.g. "C", "Am", or "" when there is no clear chord */
  name: string;
}

export interface HarmonyReport {
  key: string;
  chords: ChordSpan[];
}

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function transposeName(name: string, semitones: number): string {
  if (!name) return name;
  const root = NOTES.find((n) => name.startsWith(n) && n.length === 2) ?? NOTES.find((n) => name.startsWith(n));
  if (!root) return name;
  const i = (((NOTES.indexOf(root) + semitones) % 12) + 12) % 12;
  return NOTES[i] + name.slice(root.length);
}

/** The code DJs use to find songs that mix well, e.g. "8B" for C major */
export function camelot(key: string): string {
  const [note, mode] = key.split(' ');
  const pc = NOTES.indexOf(note);
  if (pc < 0) return '';
  const minor = mode === 'minor';
  return `${((((minor ? pc + 3 : pc) * 7 + 7) % 12) + 1)}${minor ? 'A' : 'B'}`;
}

const correlate = (chroma: number[], profile: number[], root: number) => {
  const mean = chroma.reduce((a, b) => a + b, 0) / 12;
  const pMean = profile.reduce((a, b) => a + b, 0) / 12;
  let dot = 0;
  let cc = 1e-9;
  let pp = 1e-9;
  for (let i = 0; i < 12; i++) {
    const c = chroma[(root + i) % 12] - mean;
    const p = profile[i] - pMean;
    dot += c * p;
    cc += c * c;
    pp += p * p;
  }
  return dot / Math.sqrt(cc * pp);
};

/**
 * Chords per beat plus the overall key. Works best on the instruments alone, which is why the
 * mixer passes it the separated stems without drums and voice.
 */
export function analyzeHarmony(channels: Float32Array[], sampleRate: number, beats: number[]): HarmonyReport {
  const { data, rate } = toAnalysisMono(channels, sampleRate);
  const n = 8192;
  const fft = new ComplexFFT(n);
  const win = makePeriodicHann(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const duration = data.length / rate;
  const marks = beats.length > 4 ? [...beats] : Array.from({ length: Math.ceil(duration * 2) }, (_, i) => i * 0.5);
  if (marks[0] > 0.3) marks.unshift(0);
  marks.push(duration);

  const total = new Array<number>(12).fill(0);
  const steps: number[][] = [];
  const energies: number[] = [];
  for (let b = 0; b + 1 < marks.length; b++) {
    const centre = Math.round(((marks[b] + marks[b + 1]) / 2) * rate) - n / 2;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      const v = data[centre + i] ?? 0;
      energy += v * v;
      re[i] = v * win[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    const chroma = new Array<number>(12).fill(0);
    const from = Math.ceil((60 * n) / rate);
    const to = Math.floor((2000 * n) / rate);
    for (let k = from; k < to; k++) {
      const m = Math.hypot(re[k], im[k]);
      // Only spectral peaks count, so drums and hiss do not smear every note
      if (m < Math.hypot(re[k - 1], im[k - 1]) || m < Math.hypot(re[k + 1], im[k + 1])) continue;
      const midi = 69 + 12 * Math.log2((k * rate) / n / 440);
      const near = Math.round(midi);
      const weight = Math.max(0, 1 - Math.abs(midi - near) * 1.6) * (midi > 76 ? 0.55 : 1);
      chroma[((near % 12) + 12) % 12] += Math.sqrt(m) * weight;
    }
    const max = Math.max(1e-6, ...chroma);
    const unit = chroma.map((v) => v / max);
    for (let i = 0; i < 12; i++) total[i] += unit[i] * Math.sqrt(energy);
    steps.push(unit);
    energies.push(energy / n);
  }

  let key = 'C major';
  let bestKey = -Infinity;
  for (let r = 0; r < 12; r++) {
    const maj = correlate(total, MAJOR, r);
    const min = correlate(total, MINOR, r);
    if (maj > bestKey) {
      bestKey = maj;
      key = `${NOTES[r]} major`;
    }
    if (min > bestKey) {
      bestKey = min;
      key = `${NOTES[r]} minor`;
    }
  }

  // 24 triads, smoothed over time so the chart does not flicker between beats
  const states = 24;
  const silence = Math.max(1e-7, [...energies].sort((a, b) => a - b)[Math.floor(energies.length / 2)] * 0.02);
  const fit = (c: number[], s: number) => {
    const root = s % 12;
    const third = (root + (s < 12 ? 4 : 3)) % 12;
    const fifth = (root + 7) % 12;
    const inside = c[root] * 1.1 + c[third] + c[fifth] * 0.9;
    const outside = c.reduce((a, b) => a + b, 0) - c[root] - c[third] - c[fifth];
    return inside - outside * 0.42;
  };
  const stay = 0.55;
  let score = new Array<number>(states).fill(0);
  const back: number[][] = [];
  for (const c of steps) {
    const top = score.indexOf(Math.max(...score));
    const next: number[] = [];
    const ptr: number[] = [];
    for (let s = 0; s < states; s++) {
      const keep = score[s] + stay;
      const jump = score[top];
      ptr.push(keep >= jump ? s : top);
      next.push(Math.max(keep, jump) + fit(c, s));
    }
    back.push(ptr);
    score = next;
  }
  let state = score.indexOf(Math.max(...score));
  const path = new Array<number>(steps.length);
  for (let i = steps.length - 1; i >= 0; i--) {
    path[i] = state;
    state = back[i][state];
  }

  const chords: ChordSpan[] = [];
  path.forEach((s, i) => {
    const name = energies[i] < silence ? '' : `${NOTES[s % 12]}${s >= 12 ? 'm' : ''}`;
    const last = chords[chords.length - 1];
    if (last && last.name === name) last.end = marks[i + 1];
    else chords.push({ start: marks[i], end: marks[i + 1], name });
  });
  return { key, chords };
}
