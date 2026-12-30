import { makeBiquad, runBiquad, toMono } from '@/engines/audio/biquad';

export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const SCALES: Record<string, number[]> = {
  'All notes': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  'Major (Shankarabharanam)': [0, 2, 4, 5, 7, 9, 11],
  'Minor (Natabhairavi)': [0, 2, 3, 5, 7, 8, 10],
  'Harmonic minor (Keeravani)': [0, 2, 3, 5, 7, 8, 11],
  'Mayamalavagowla (Bhairav)': [0, 1, 4, 5, 7, 8, 11],
  'Kalyani (Yaman)': [0, 2, 4, 6, 7, 9, 11],
  'Kharaharapriya (Kafi)': [0, 2, 3, 5, 7, 9, 10],
  'Mohanam (Bhoopali)': [0, 2, 4, 7, 9],
  'Hindolam (Malkauns)': [0, 3, 5, 8, 10],
  Blues: [0, 3, 5, 6, 7, 10],
};

export const freqToMidi = (hz: number, a4 = 440): number => 69 + 12 * Math.log2(hz / a4);
export const midiToFreq = (midi: number, a4 = 440): number => a4 * Math.pow(2, (midi - 69) / 12);
export const midiName = (midi: number): string => {
  const n = Math.round(midi);
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
};

export interface PitchReading {
  /** 0 when there is no clear note */
  hz: number;
  /** 0..1 */
  clarity: number;
  rms: number;
}

/**
 * YIN pitch detection over one window of audio. `span` samples are compared with
 * themselves shifted by every period between `minHz` and `maxHz`.
 */
export function detectPitch(
  data: Float32Array,
  sampleRate: number,
  opts: { start?: number; span?: number; minHz?: number; maxHz?: number; threshold?: number; scratch?: Float32Array } = {},
): PitchReading {
  const { start = 0, minHz = 65, maxHz = 1200, threshold = 0.16 } = opts;
  const maxLag = Math.floor(sampleRate / minHz);
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const span = Math.min(opts.span ?? 1024, data.length - start - maxLag);
  if (span < minLag * 2) return { hz: 0, clarity: 0, rms: 0 };
  let energy = 0;
  for (let i = 0; i < span; i++) energy += data[start + i] * data[start + i];
  const rms = Math.sqrt(energy / span);
  if (rms < 0.0015) return { hz: 0, clarity: 0, rms };

  const diff = opts.scratch && opts.scratch.length > maxLag ? opts.scratch : new Float32Array(maxLag + 1);
  let running = 0;
  let best = -1;
  let bestValue = 1;
  let lag = 1;
  for (; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < span; i++) {
      const d = data[start + i] - data[start + i + lag];
      sum += d * d;
    }
    running += sum;
    diff[lag] = running > 0 ? (sum * lag) / running : 1;
    if (lag <= minLag) continue;
    if (best > 0 && diff[lag] > bestValue) {
      if (bestValue < threshold) break;
    }
    if (diff[lag] < bestValue) {
      bestValue = diff[lag];
      best = lag;
    }
  }
  if (best < 0 || bestValue > 0.45) return { hz: 0, clarity: Math.max(0, 1 - bestValue), rms };
  // Parabola through the dip gives accuracy far below one sample
  const a = diff[best - 1];
  const b = diff[best];
  const c = best + 1 < lag || best + 1 <= maxLag ? diff[Math.min(maxLag, best + 1)] : b;
  const bend = a + c - 2 * b;
  const shift = bend > 1e-9 && best + 1 <= Math.min(lag, maxLag) ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0;
  return { hz: sampleRate / (best + shift), clarity: Math.max(0, Math.min(1, 1 - bestValue)), rms };
}

export interface PitchTrack {
  /** Seconds between readings */
  hop: number;
  hz: Float32Array;
  clarity: Float32Array;
  rms: Float32Array;
}

export function trackPitch(channels: Float32Array[], sampleRate: number, opts: { hop?: number; minHz?: number; maxHz?: number } = {}): PitchTrack {
  const { hop = 0.01, minHz = 70, maxHz = 1000 } = opts;
  const mono = toMono(channels);
  // Voices sit far below 8 kHz, so a lower rate finds the same notes several times faster
  const factor = Math.max(1, Math.floor(sampleRate / 14000));
  const rate = sampleRate / factor;
  const smooth = factor > 1 ? runBiquad(mono, makeBiquad('lowpass', sampleRate, rate * 0.4)) : mono;
  const data = new Float32Array(Math.floor(mono.length / factor));
  for (let i = 0; i < data.length; i++) data[i] = smooth[i * factor];

  const maxLag = Math.floor(rate / minHz);
  const span = Math.max(maxLag, Math.round(rate * 0.028));
  const count = Math.max(1, Math.ceil(mono.length / sampleRate / hop));
  const hz = new Float32Array(count);
  const clarity = new Float32Array(count);
  const rms = new Float32Array(count);
  const scratch = new Float32Array(maxLag + 2);
  const padded = new Float32Array(data.length + span + maxLag + 8);
  const half = Math.floor((span + maxLag) / 2);
  padded.set(data.subarray(0, padded.length - half), half);
  for (let f = 0; f < count; f++) {
    const start = Math.round(f * hop * rate);
    if (start + span + maxLag >= padded.length) break;
    const r = detectPitch(padded, rate, { start, span, minHz, maxHz, scratch });
    hz[f] = r.clarity > 0.72 ? r.hz : 0;
    clarity[f] = r.clarity;
    rms[f] = r.rms;
  }
  // Single stray readings are octave slips, not notes
  for (let f = 1; f < count - 1; f++) {
    const [a, b, c] = [hz[f - 1], hz[f], hz[f + 1]];
    if (a > 0 && c > 0 && Math.abs(Math.log2(a / c)) < 0.12 && (b === 0 || Math.abs(Math.log2(b / a)) > 0.4)) hz[f] = Math.sqrt(a * c);
    else if (b > 0 && a === 0 && c === 0) hz[f] = 0;
  }
  return { hop, hz, clarity, rms };
}

export interface MelodyNote {
  start: number;
  end: number;
  midi: number;
  /** 0..1 */
  velocity: number;
}

/** Turns a sung or played line into separate notes. */
export function trackToNotes(track: PitchTrack, minNoteSec = 0.09): MelodyNote[] {
  const loudest = track.rms.reduce((a, b) => Math.max(a, b), 1e-6);
  const semis = Array.from(track.hz, (h, i) => (h > 0 && track.rms[i] > loudest * 0.03 ? freqToMidi(h) : NaN));
  const smooth = semis.map((v, i) => {
    if (Number.isNaN(v)) return v;
    const near = semis.slice(Math.max(0, i - 3), i + 4).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
    return near[Math.floor(near.length / 2)];
  });
  const notes: MelodyNote[] = [];
  let from = -1;
  let current = 0;
  let drift = 0;
  const close = (to: number) => {
    if (from >= 0 && (to - from) * track.hop >= minNoteSec) {
      const mid = smooth.slice(from, to).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
      let level = 0;
      for (let i = from; i < to; i++) level = Math.max(level, track.rms[i]);
      const midi = Math.round(mid[Math.floor(mid.length / 2)]);
      const last = notes[notes.length - 1];
      if (last && last.midi === midi && from * track.hop - last.end < 0.03) last.end = to * track.hop;
      else notes.push({ start: from * track.hop, end: to * track.hop, midi, velocity: Math.min(1, Math.pow(level / loudest, 0.6)) });
    }
    from = -1;
  };
  smooth.forEach((v, i) => {
    if (Number.isNaN(v)) {
      close(i);
      return;
    }
    if (from < 0) {
      from = i;
      current = Math.round(v);
      drift = 0;
      return;
    }
    // A note changes once the voice has settled on the new pitch, so vibrato stays one note
    drift = Math.abs(v - current) > 0.62 ? drift + 1 : 0;
    if (drift * track.hop >= 0.04) {
      close(i - drift + 1);
      from = i - drift + 1;
      current = Math.round(v);
      drift = 0;
    }
  });
  close(smooth.length);
  return notes;
}
