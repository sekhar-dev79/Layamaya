import { ComplexFFT, makePeriodicHann } from '@/engines/audio/spectralDsp';
import { toMono } from '@/engines/audio/biquad';

export interface Spectrogram {
  width: number;
  height: number;
  /** One byte per pixel, top row = highest frequency. 0 = floor, 255 = loudest */
  pixels: Uint8Array;
  minHz: number;
  maxHz: number;
}

/** Time runs left to right, pitch runs bottom to top on a musical (log) scale. */
export function computeSpectrogram(
  channels: Float32Array[],
  sampleRate: number,
  opts: { width?: number; height?: number; rangeDb?: number; minHz?: number; maxHz?: number } = {},
): Spectrogram {
  const { width = 1200, height = 360, rangeDb = 84, minHz = 40 } = opts;
  const maxHz = Math.min(opts.maxHz ?? 18000, sampleRate / 2);
  const data = toMono(channels);
  const n = 4096;
  const fft = new ComplexFFT(n);
  const win = makePeriodicHann(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const db = new Float32Array(width * height);
  const edges = Array.from({ length: height + 1 }, (_, r) => (maxHz * Math.pow(minHz / maxHz, r / height) * n) / sampleRate);
  let top = -200;
  for (let x = 0; x < width; x++) {
    const start = Math.round(((x + 0.5) / width) * data.length) - n / 2;
    for (let i = 0; i < n; i++) {
      re[i] = (data[start + i] ?? 0) * win[i];
      im[i] = 0;
    }
    fft.transform(re, im, false);
    for (let r = 0; r < height; r++) {
      const hi = edges[r];
      const lo = edges[r + 1];
      let power = 0;
      if (hi - lo < 1) {
        const k = Math.floor((hi + lo) / 2);
        const f = (hi + lo) / 2 - k;
        power = (re[k] ** 2 + im[k] ** 2) * (1 - f) + (re[k + 1] ** 2 + im[k + 1] ** 2) * f;
      } else {
        for (let k = Math.ceil(lo); k <= Math.min(n / 2, Math.floor(hi)); k++) power = Math.max(power, re[k] ** 2 + im[k] ** 2);
      }
      const v = 10 * Math.log10(power + 1e-14);
      db[r * width + x] = v;
      if (v > top) top = v;
    }
  }
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < db.length; i++) pixels[i] = Math.max(0, Math.min(255, Math.round((1 - (top - db[i]) / rangeDb) * 255)));
  return { width, height, pixels, minHz, maxHz };
}
