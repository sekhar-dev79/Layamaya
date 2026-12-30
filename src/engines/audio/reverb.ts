import { makeBiquad, runBiquad } from '@/engines/audio/biquad';

export interface ReverbParams {
  /** Seconds until the tail has faded by 60 dB */
  decaySec: number;
  /** 0..1, small box to huge space */
  size: number;
  /** 0..1, how fast the high notes die away */
  damping: number;
  preDelayMs: number;
  /** 0..1 */
  mix: number;
  lowCutHz: number;
  /** 0 = mono tail, 1 = full stereo */
  width: number;
}

export const REVERB_SPACES: Record<string, ReverbParams> = {
  'Practice room': { decaySec: 0.6, size: 0.18, damping: 0.55, preDelayMs: 4, mix: 0.22, lowCutHz: 140, width: 0.7 },
  'Vocal plate': { decaySec: 1.6, size: 0.35, damping: 0.25, preDelayMs: 24, mix: 0.26, lowCutHz: 240, width: 1 },
  'Concert hall': { decaySec: 2.6, size: 0.72, damping: 0.4, preDelayMs: 28, mix: 0.32, lowCutHz: 120, width: 1 },
  'Stone temple': { decaySec: 4.2, size: 0.85, damping: 0.5, preDelayMs: 38, mix: 0.38, lowCutHz: 110, width: 1 },
  Cathedral: { decaySec: 6.5, size: 1, damping: 0.42, preDelayMs: 50, mix: 0.42, lowCutHz: 150, width: 1 },
  Stadium: { decaySec: 3.4, size: 1, damping: 0.68, preDelayMs: 95, mix: 0.3, lowCutHz: 90, width: 0.9 },
};

const LINES = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116];
const DIFFUSERS = [142, 107, 379, 277];

function diffuse(input: Float32Array, delay: number, amount: number): Float32Array {
  const buf = new Float32Array(delay);
  const out = new Float32Array(input.length);
  for (let i = 0, p = 0; i < input.length; i++, p = p + 1 === delay ? 0 : p + 1) {
    const d = buf[p];
    const v = input[i] + d * amount;
    out[i] = d - v * amount;
    buf[p] = v;
  }
  return out;
}

/** Eight-line feedback delay network. Dense, smooth, and long tails do not ring. */
export function renderReverb(channels: Float32Array[], sampleRate: number, p: ReverbParams): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const pre = Math.round((p.preDelayMs / 1000) * sampleRate);
  const total = len + pre + Math.round(Math.min(12, p.decaySec) * sampleRate);
  const scale = (sampleRate / 44100) * (0.55 + p.size * 2.1);
  const n = LINES.length;
  const sizes = LINES.map((l) => Math.max(16, Math.round(l * scale)));
  const lines = sizes.map((s) => new Float32Array(s));
  const gains = sizes.map((s) => Math.pow(10, (-3 * s) / (sampleRate * Math.max(0.1, p.decaySec))));
  const cutoff = 14000 * Math.pow(1 - Math.min(0.95, p.damping), 1.6) + 900;
  const damp = Math.exp((-2 * Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate);

  const feeds = [0, 1].map((c) => {
    const src = channels[Math.min(c, channels.length - 1)];
    const padded = new Float32Array(total);
    padded.set(src.subarray(0, Math.max(0, total - pre)), pre);
    runBiquad(padded, makeBiquad('highpass', sampleRate, p.lowCutHz), padded);
    return DIFFUSERS.reduce<Float32Array>(
      (sig, d, i) => diffuse(sig, Math.max(4, Math.round((d * (c ? 1.07 : 1) * sampleRate) / 44100)), i < 2 ? 0.72 : 0.6),
      padded,
    );
  });

  const state = new Float32Array(n);
  const heads = new Int32Array(n);
  const wetL = new Float32Array(total);
  const wetR = new Float32Array(total);
  const taps = new Float32Array(n);
  for (let i = 0; i < total; i++) {
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const v = lines[k][heads[k]];
      state[k] = v + (state[k] - v) * damp;
      taps[k] = state[k];
      sum += state[k];
    }
    let l = 0;
    let r = 0;
    // Householder mixing: every line feeds every other line, energy stays the same
    for (let k = 0; k < n; k++) {
      const fb = (taps[k] - (2 / n) * sum) * gains[k];
      lines[k][heads[k]] = fb + feeds[k & 1][i] * 0.5;
      heads[k] = heads[k] + 1 === sizes[k] ? 0 : heads[k] + 1;
      if (k & 1) r += k & 2 ? -taps[k] : taps[k];
      else l += k & 2 ? -taps[k] : taps[k];
    }
    wetL[i] = l;
    wetR[i] = r;
  }

  const wet = Math.min(1, Math.max(0, p.mix));
  const dry = Math.cos((wet * Math.PI) / 2);
  const level = Math.sin((wet * Math.PI) / 2) * 0.62;
  const out = [new Float32Array(total), new Float32Array(total)];
  const fadeFrom = total - Math.round(sampleRate * 0.05);
  for (let i = 0; i < total; i++) {
    const mid = (wetL[i] + wetR[i]) / 2;
    const side = ((wetL[i] - wetR[i]) / 2) * p.width;
    const edge = i > fadeFrom ? (total - i) / (total - fadeFrom) : 1;
    out[0][i] = (i < len ? channels[0][i] * dry : 0) + (mid + side) * level * edge;
    out[1][i] = (i < len ? channels[Math.min(1, channels.length - 1)][i] * dry : 0) + (mid - side) * level * edge;
  }
  return out;
}
