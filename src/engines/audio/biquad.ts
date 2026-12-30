/** Small biquad toolkit (RBJ cookbook) for DSP that runs in workers, where Web Audio nodes do not exist. */
export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export type BiquadKind = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

export function makeBiquad(kind: BiquadKind, sampleRate: number, freq: number, q = Math.SQRT1_2, gainDb = 0): Biquad {
  const w = (2 * Math.PI * Math.max(1, Math.min(sampleRate * 0.49, freq))) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * Math.max(0.01, q));
  const A = Math.pow(10, gainDb / 40);
  const root = 2 * Math.sqrt(A) * alpha;
  let b0: number;
  let b1: number;
  let b2: number;
  let a0: number;
  let a1: number;
  let a2: number;
  if (kind === 'lowpass' || kind === 'highpass') {
    const s = kind === 'lowpass' ? 1 - cos : 1 + cos;
    b0 = s / 2;
    b1 = kind === 'lowpass' ? s : -s;
    b2 = s / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (kind === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (kind === 'peaking') {
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  } else {
    const d = kind === 'lowshelf' ? 1 : -1;
    b0 = A * (A + 1 - d * (A - 1) * cos + root);
    b1 = 2 * d * A * (A - 1 - d * (A + 1) * cos);
    b2 = A * (A + 1 - d * (A - 1) * cos - root);
    a0 = A + 1 + d * (A - 1) * cos + root;
    a1 = -2 * d * (A - 1 + d * (A + 1) * cos);
    a2 = A + 1 + d * (A - 1) * cos - root;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Runs one filter over a signal. Writes into `out`, which may be the input itself. */
export function runBiquad(input: Float32Array, f: Biquad, out: Float32Array = new Float32Array(input.length)): Float32Array {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = f.b0 * x + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = Math.abs(y) < 1e-20 ? 0 : y;
    out[i] = y;
  }
  return out;
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20);
export const gainToDb = (gain: number, floor = -120): number => (gain > 1e-6 ? Math.max(floor, 20 * Math.log10(gain)) : floor);

export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const len = channels[0]?.length ?? 0;
  const out = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) out[i] += ch[i] / channels.length;
  return out;
}
