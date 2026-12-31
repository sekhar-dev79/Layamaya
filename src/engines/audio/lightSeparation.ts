import { ComplexFFT, makePeriodicHann } from '@/engines/audio/spectralDsp';
import { floatToInt16, type StemPcm } from '@/engines/audio/stemMixerCore';

/**
 * Voice, drums, bass and the rest, split with the four small Spleeter networks (Deezer, MIT).
 * Each network looks at the loudness of every pitch over about 12 seconds and says how much of
 * it is its own instrument. The song's own phase is kept, so nothing has to be made up.
 */
export const LIGHT_STEMS = ['vocals', 'drums', 'bass', 'other'] as const;
export type LightStem = (typeof LIGHT_STEMS)[number];

const N = 4096;
const HOP = 1024;
const HALF = N / 2;
const PAD = N - HOP;
/** Frames the networks look at in one go. */
export const LIGHT_FRAMES = 512;
/** Frames seen on both sides of a window but not used, so no seam can be heard. */
const MARGIN = 16;
const STEP = LIGHT_FRAMES - MARGIN * 2;
/** Squared Hann windows overlapping four times add up to this everywhere. */
const OVERLAP_GAIN = 1.5;
const EPS = 1e-10;

/** Runs one network on 2 × LIGHT_FRAMES × bins loudness values and returns as many. */
export type EstimateStem = (stem: LightStem, loudness: Float32Array, bins: number) => Promise<Float32Array>;

export const lightWindowCount = (samples: number) => Math.max(1, Math.ceil(Math.ceil((PAD + samples) / HOP) / STEP));

export async function separateLight(
  left: Float32Array,
  right: Float32Array,
  bins: number,
  estimate: EstimateStem,
  onProgress: (done: number, total: number) => void,
  allocate: (samples: number) => Int16Array = (n) => new Int16Array(n),
): Promise<StemPcm[]> {
  const len = left.length;
  const windows = lightWindowCount(len);
  const fft = new ComplexFFT(N);
  const hann = makePeriodicHann(N);
  const re = new Float32Array(N);
  const im = new Float32Array(N);

  // Very quiet recordings are lifted to a normal level for the networks only
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const lift = peak > 1e-4 && peak < 0.5 ? 0.9 / peak : 1;

  const width = HALF + 1;
  const spec = Array.from({ length: 4 }, () => new Float32Array(LIGHT_FRAMES * width)); // L re, L im, R re, R im
  const loudness = new Float32Array(2 * LIGHT_FRAMES * bins);
  const total = new Float32Array(2 * LIGHT_FRAMES * bins);
  const gain = [new Float32Array(width), new Float32Array(width)];
  const topFrom = Math.max(0, bins - 256);

  const drawn = LIGHT_STEMS.length - 1; // "other" is what the first three leave over
  const block = STEP * HOP;
  const sums = Array.from({ length: drawn * 2 }, () => new Float32Array(block + PAD));
  const stems: StemPcm[] = LIGHT_STEMS.map(() => ({ left: allocate(len), right: allocate(len) }));

  onProgress(0, windows);
  for (let w = 0; w < windows; w++) {
    const firstFrame = w * STEP - MARGIN;
    for (let t = 0; t < LIGHT_FRAMES; t++) {
      const from = (firstFrame + t) * HOP - PAD;
      const row = t * width;
      const rowL = t * bins;
      const rowR = (LIGHT_FRAMES + t) * bins;
      if (from >= len || from + N <= 0) {
        for (const s of spec) s.fill(0, row, row + width);
        loudness.fill(0, rowL, rowL + bins);
        loudness.fill(0, rowR, rowR + bins);
        continue;
      }
      // Both channels go through one transform: left as the real part, right as the imaginary
      for (let i = 0; i < N; i++) {
        const at = from + i;
        const inside = at >= 0 && at < len;
        re[i] = inside ? left[at] * hann[i] : 0;
        im[i] = inside ? right[at] * hann[i] : 0;
      }
      fft.transform(re, im);
      for (let k = 0; k < width; k++) {
        const m = (N - k) & (N - 1);
        const lr = (re[k] + re[m]) * 0.5;
        const li = (im[k] - im[m]) * 0.5;
        const rr = (im[k] + im[m]) * 0.5;
        const ri = (re[m] - re[k]) * 0.5;
        spec[0][row + k] = lr;
        spec[1][row + k] = li;
        spec[2][row + k] = rr;
        spec[3][row + k] = ri;
        if (k < bins) {
          loudness[rowL + k] = Math.sqrt(lr * lr + li * li) * lift;
          loudness[rowR + k] = Math.sqrt(rr * rr + ri * ri) * lift;
        }
      }
    }

    total.fill(EPS);
    const power: Float32Array[] = [];
    for (const stem of LIGHT_STEMS) {
      const out = Float32Array.from(await estimate(stem, loudness, bins));
      let check = 0;
      for (let i = 0; i < out.length; i++) {
        out[i] = out[i] * out[i] + EPS / LIGHT_STEMS.length;
        total[i] += out[i];
        check += out[i];
      }
      if (!Number.isFinite(check)) throw new Error('The model gave an unusable result on this device.');
      power.push(out);
    }

    for (let s = 0; s < drawn; s++) {
      for (let t = MARGIN; t < LIGHT_FRAMES - MARGIN; t++) {
        const row = t * width;
        for (let c = 0; c < 2; c++) {
          const base = (c * LIGHT_FRAMES + t) * bins;
          const g = gain[c];
          let top = 0;
          for (let k = 0; k < bins; k++) {
            g[k] = power[s][base + k] / total[base + k];
            if (k >= topFrom) top += g[k];
          }
          // The networks stop below the highest pitches: carry the share just under them upwards
          g.fill(top / (bins - topFrom), bins);
        }
        for (let k = 0; k < width; k++) {
          const yr = spec[0][row + k] * gain[0][k];
          const yi = spec[1][row + k] * gain[0][k];
          const zr = spec[2][row + k] * gain[1][k];
          const zi = spec[3][row + k] * gain[1][k];
          re[k] = yr - zi;
          im[k] = yi + zr;
          if (k > 0 && k < HALF) {
            re[N - k] = yr + zi;
            im[N - k] = zr - yi;
          }
        }
        fft.transform(re, im, true);
        const at = (t - MARGIN) * HOP;
        const outL = sums[s * 2];
        const outR = sums[s * 2 + 1];
        for (let i = 0; i < N; i++) {
          outL[at + i] += (re[i] * hann[i]) / OVERLAP_GAIN;
          outR[at + i] += (im[i] * hann[i]) / OVERLAP_GAIN;
        }
      }
    }

    // Everything before the next window is final: write it out and slide along
    const start = w * block - PAD;
    const from = Math.max(0, start);
    const to = Math.min(len, start + block);
    if (to > from) {
      for (let c = 0; c < 2; c++) {
        const rest = (c === 0 ? left : right).slice(from, to);
        for (let s = 0; s < drawn; s++) {
          const part = sums[s * 2 + c].subarray(from - start, to - start);
          for (let i = 0; i < part.length; i++) rest[i] -= part[i];
          floatToInt16(part, (c === 0 ? stems[s].left : stems[s].right).subarray(from, to) as Int16Array);
        }
        floatToInt16(rest, (c === 0 ? stems[drawn].left : stems[drawn].right).subarray(from, to) as Int16Array);
      }
    }
    for (const sum of sums) {
      sum.copyWithin(0, block);
      sum.fill(0, PAD);
    }
    onProgress(w + 1, windows);
  }
  return stems;
}
