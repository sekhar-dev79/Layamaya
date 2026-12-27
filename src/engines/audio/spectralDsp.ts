/**
 * Complex Radix-2 Cooley-Tukey FFT / IFFT + periodic Hann-window STFT overlap-add engine.
 * Powers real frequency-domain Karaoke / Vocal Isolation, Spectral Noise Reduction,
 * and Chromagram Key Detection — 100% local, zero external APIs or fake AI claims.
 */

export class ComplexFFT {
  readonly size: number;
  private readonly bitRev: Uint32Array;
  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`ComplexFFT size must be a power of 2, got ${size}`);
    }
    this.size = size;
    const half = size >>> 1;
    this.bitRev = new Uint32Array(size);
    this.cosTable = new Float32Array(half);
    this.sinTable = new Float32Array(half);
    const bits = Math.round(Math.log2(size));

    for (let i = 0; i < size; i++) {
      let rev = 0;
      let x = i;
      for (let b = 0; b < bits; b++) {
        rev = (rev << 1) | (x & 1);
        x >>>= 1;
      }
      this.bitRev[i] = rev;
    }
    for (let i = 0; i < half; i++) {
      const angle = (-2 * Math.PI * i) / size;
      this.cosTable[i] = Math.cos(angle);
      this.sinTable[i] = Math.sin(angle);
    }
  }

  /** In-place forward (`inverse=false`) or inverse (`inverse=true`, scaled by 1/N) FFT. */
  transform(real: Float32Array, imag: Float32Array, inverse = false): void {
    const n = this.size;
    const bitRev = this.bitRev;
    for (let i = 0; i < n; i++) {
      const j = bitRev[i];
      if (j > i) {
        const tr = real[i];
        real[i] = real[j];
        real[j] = tr;
        const ti = imag[i];
        imag[i] = imag[j];
        imag[j] = ti;
      }
    }

    const sign = inverse ? -1 : 1;
    for (let blockSize = 2; blockSize <= n; blockSize <<= 1) {
      const half = blockSize >>> 1;
      const step = n / blockSize;
      for (let start = 0; start < n; start += blockSize) {
        let tw = 0;
        for (let k = 0; k < half; k++) {
          const evenIdx = start + k;
          const oddIdx = evenIdx + half;
          const cos = this.cosTable[tw];
          const sin = this.sinTable[tw] * sign;

          const tr = cos * real[oddIdx] - sin * imag[oddIdx];
          const ti = sin * real[oddIdx] + cos * imag[oddIdx];
          const er = real[evenIdx];
          const ei = imag[evenIdx];

          real[evenIdx] = er + tr;
          imag[evenIdx] = ei + ti;
          real[oddIdx] = er - tr;
          imag[oddIdx] = ei - ti;
          tw += step;
        }
      }
    }

    if (inverse) {
      const invN = 1 / n;
      for (let i = 0; i < n; i++) {
        real[i] *= invN;
        imag[i] *= invN;
      }
    }
  }
}

export function makePeriodicHann(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size));
  }
  return win;
}

export interface StereoProfile {
  channels: number;
  midRms: number;
  sideRms: number;
  sideToMidRatio: number;
  correlation: number; // +1 identical mono, 0 uncorrelated wide stereo, -1 out-of-phase
  isNearlyMono: boolean;
  label: string;
}

/** Measures real stereo width and L/R phase correlation so Karaoke warns honestly on mono tracks. */
export function detectStereoProfile(left: Float32Array, right: Float32Array | null): StereoProfile {
  if (!right || left.length === 0) {
    return {
      channels: 1,
      midRms: computeRms(left),
      sideRms: 0,
      sideToMidRatio: 0,
      correlation: 1,
      isNearlyMono: true,
      label: 'Mono (1 ch) — Formant EQ fallback recommended',
    };
  }
  const len = Math.min(left.length, right.length);
  const step = Math.max(1, Math.floor(len / 80_000));
  let sumM2 = 0;
  let sumS2 = 0;
  let sumL2 = 0;
  let sumR2 = 0;
  let sumLR = 0;
  let count = 0;

  for (let i = 0; i < len; i += step) {
    const l = left[i];
    const r = right[i];
    const m = (l + r) * 0.5;
    const s = (l - r) * 0.5;
    sumM2 += m * m;
    sumS2 += s * s;
    sumL2 += l * l;
    sumR2 += r * r;
    sumLR += l * r;
    count++;
  }

  const midRms = Math.sqrt(sumM2 / Math.max(1, count));
  const sideRms = Math.sqrt(sumS2 / Math.max(1, count));
  const sideToMidRatio = midRms > 1e-6 ? sideRms / midRms : 0;
  const denom = Math.sqrt(sumL2 * sumR2);
  const correlation = denom > 1e-9 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;
  // Bass-heavy stereo tracks have high overall correlation because kicks/sub are mono;
  // only fall back to mono-formant mode when side energy is genuinely negligible.
  const isNearlyMono = correlation > 0.992 || (correlation > 0.98 && sideToMidRatio < 0.05) || sideToMidRatio < 0.02;

  let label = 'Wide Stereo — Great for Vocal Removal';
  if (isNearlyMono) {
    label = 'Mono / Narrow Stereo — Using Formant Dip Fallback';
  } else if (correlation > 0.85) {
    label = 'Moderate Stereo — Good Karaoke Separation';
  }
  return { channels: 2, midRms, sideRms, sideToMidRatio, correlation, isNearlyMono, label };
}

function computeRms(data: Float32Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  const step = Math.max(1, Math.floor(data.length / 80_000));
  let count = 0;
  for (let i = 0; i < data.length; i += step) {
    sum += data[i] * data[i];
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

export interface SpectralVocalOptions {
  mode: 'karaoke' | 'isolate';
  algorithm?: 'auto-stft' | 'mid-side' | 'formant-mono';
  strength: number; // 0..1
  vocalPan?: number; // -0.6..+0.6 (0 = dead center)
  keepBassHz?: number; // 60..280 Hz
  vocalHighHz?: number; // 4500..12000 Hz
  guideVocal?: number; // 0..0.4
  stereoWidth?: number; // 0..1
  focusSharpness?: number; // 1..6 (tighter center selectivity)
  onProgress?: (pct: number) => void;
}

/**
 * True STFT frequency-domain azimuth-masked vocal remover & isolator.
 * - On stereo mixes, suppresses bins whose L/R phase & magnitude match `vocalPan`
 *   (attenuating center-panned vocals by up to -38..-45 dB while leaving bass & panned instruments clean).
 * - Automatically detects mono / near-mono files and applies adaptive spectral formant-band attenuation.
 */
export function spectralVocalProcess(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number,
  options: SpectralVocalOptions,
): { left: Float32Array; right: Float32Array; profile: StereoProfile; usedFallback: boolean } {
  const len = right ? Math.min(left.length, right.length) : left.length;
  const rIn = right ?? left;
  const profile = detectStereoProfile(left, right);
  const strength = Math.max(0, Math.min(1, options.strength));
  const keepBassHz = Math.max(40, Math.min(340, options.keepBassHz ?? 140));
  const vocalHighHz = Math.max(3500, Math.min(16000, options.vocalHighHz ?? 7500));
  const guide = Math.max(0, Math.min(0.45, options.guideVocal ?? 0));
  const width = Math.max(0, Math.min(1, options.stereoWidth ?? 0.35));
  const vocalPan = Math.max(-0.6, Math.min(0.6, options.vocalPan ?? 0));
  const sharpness = Math.max(1, Math.min(6, options.focusSharpness ?? 3.0));
  const algo = options.algorithm ?? 'auto-stft';
  const useMonoFallback =
    algo === 'formant-mono' || (algo === 'auto-stft' && profile.isNearlyMono && options.mode === 'karaoke');

  // Classic fast mid/side mode if explicitly requested
  if (algo === 'mid-side' && right && !profile.isNearlyMono) {
    const outL = new Float32Array(len);
    const outR = new Float32Array(len);
    const alphaR = 1 + Math.min(0, vocalPan);
    const alphaL = 1 - Math.max(0, vocalPan);
    const norm = 2 / (alphaL + alphaR);
    for (let i = 0; i < len; i++) {
      const l = left[i];
      const r = rIn[i];
      const mid = (alphaR * l + alphaL * r) * 0.5 * norm;
      const side = (alphaR * l - alphaL * r) * 0.5 * norm;
      if (options.mode === 'karaoke') {
        const midKeep = Math.max(guide, Math.pow(1 - strength, 2.2));
        const sideBoost = 1 + width * strength * 0.7;
        outL[i] = Math.max(-1, Math.min(1, mid * midKeep + side * sideBoost));
        outR[i] = Math.max(-1, Math.min(1, mid * midKeep - side * sideBoost));
      } else {
        const sideKeep = Math.pow(1 - strength, 2);
        outL[i] = Math.max(-1, Math.min(1, mid + side * sideKeep));
        outR[i] = Math.max(-1, Math.min(1, mid - side * sideKeep));
      }
    }
    options.onProgress?.(100);
    return { left: outL, right: outR, profile, usedFallback: false };
  }

  const n = 2048;
  const hop = n >>> 2; // 75% overlap
  const half = n >>> 1;
  const fft = new ComplexFFT(n);
  const win = makePeriodicHann(n);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const normSum = new Float32Array(len);

  const lReal = new Float32Array(n);
  const lImag = new Float32Array(n);
  const rReal = new Float32Array(n);
  const rImag = new Float32Array(n);

  const alphaL = 1 - Math.max(0, vocalPan);
  const alphaR = 1 + Math.min(0, vocalPan);
  const hzPerBin = sampleRate / n;
  const gamma = Math.max(0.8, 4.1 - sharpness * 0.52); // lower gamma cuts slightly off-center vocals harder
  const isoGamma = Math.max(1.2, sharpness * 0.95);
  const sideBoost = 1 + width * strength * 0.45;
  const minFloor = Math.max(guide, (1 - strength) * 0.12);

  const numFrames = Math.ceil((len + n) / hop);
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop - half;
    if (start >= len) break;

    for (let i = 0; i < n; i++) {
      const idx = start + i;
      const w = win[i];
      if (idx >= 0 && idx < len) {
        lReal[i] = left[idx] * w;
        rReal[i] = rIn[idx] * w;
      } else {
        lReal[i] = 0;
        rReal[i] = 0;
      }
      lImag[i] = 0;
      rImag[i] = 0;
    }

    fft.transform(lReal, lImag, false);
    fft.transform(rReal, rImag, false);

    // Apply frequency-domain mask symmetrically to positive & conjugate negative bins
    for (let k = 0; k <= half; k++) {
      const freq = k * hzPerBin;
      const conj = k === 0 || k === half ? -1 : n - k;

      const lr = lReal[k];
      const li = lImag[k];
      const rr = rReal[k];
      const ri = rImag[k];

      let outLr = lr;
      let outLi = li;
      let outRr = rr;
      let outRi = ri;

      if (useMonoFallback) {
        // Mono / narrow-stereo vocal formant band suppression (220 Hz - 4200 Hz)
        let dip = 1;
        if (freq >= 160 && freq <= 5500) {
          // Smooth bell targeting lead vocal fundamentals & intelligibility formants (300..3600 Hz)
          const centerLog = Math.log2(1250);
          const distLog = Math.abs(Math.log2(Math.max(120, freq)) - centerLog);
          const bell = Math.exp(-Math.pow(distLog / 1.45, 2.2));
          if (options.mode === 'karaoke') {
            const cutDb = 17.5 * strength * bell; // up to -17.5 dB vocal presence dip
            dip = Math.max(guide, Math.pow(10, -cutDb / 20));
          } else {
            const keep = 0.08 + 0.92 * bell;
            dip = 1 - strength + strength * keep;
          }
        } else if (options.mode === 'isolate' && freq < 160) {
          dip = 1 - strength * 0.92;
        }
        outLr = lr * dip;
        outLi = li * dip;
        outRr = rr * dip;
        outRi = ri * dip;
      } else {
        // Real STFT azimuth/coherence-weighted stereo vocal masking
        const pLr = lr * alphaR;
        const pLi = li * alphaR;
        const pRr = rr * alphaL;
        const pRi = ri * alphaL;
        const dot = pLr * pRr + pLi * pRi;
        const mag2 = pLr * pLr + pLi * pLi + pRr * pRr + pRi * pRi + 1e-12;
        const sim = Math.max(0, Math.min(1, (2 * dot) / mag2));

        // Mid/Side decomposition with exact pan alignment
        const mr = (lr + rr) * 0.5;
        const mi = (li + ri) * 0.5;
        const sr = (lr - rr) * 0.5;
        const si = (li - ri) * 0.5;

        if (options.mode === 'karaoke') {
          if (freq <= keepBassHz) {
            // Preserve kick & bass intact below crossover
            outLr = lr;
            outLi = li;
            outRr = rr;
            outRi = ri;
          } else {
            // Smooth crossover ramp across keepBassHz -> keepBassHz * 1.45
            const lowRamp = Math.min(1, (freq - keepBassHz) / Math.max(40, keepBassHz * 0.45));
            // Smooth taper above vocalHighHz so hi-hats & cymbals stay airy (still trimming extreme center sibilance)
            const highWeight =
              freq <= vocalHighHz
                ? 1
                : Math.max(0.28, 1 - (freq - vocalHighHz) / 4500);

            const vocalProb = Math.pow(sim, gamma) * lowRamp * highWeight;
            const midMask = Math.max(minFloor, 1 - Math.min(1, strength * 1.06) * vocalProb);
            if (Math.abs(vocalPan) > 0.02) {
              // Azimuth-targeted attenuation cancels slightly off-center vocals cleanly
              outLr = lr * midMask;
              outLi = li * midMask;
              outRr = rr * midMask;
              outRi = ri * midMask;
            } else {
              // Keep full stereo instruments (side) while suppressing vocal-dominated mid component
              const effSide = 1 + (sideBoost - 1) * lowRamp;
              outLr = mr * midMask + sr * effSide;
              outLi = mi * midMask + si * effSide;
              outRr = mr * midMask - sr * effSide;
              outRi = mi * midMask - si * effSide;
            }
          }
        } else {
          // Vocal Isolate mode: keep center-panned vocal band, reject bass, cymbals & panned instruments
          const bassPass = freq < keepBassHz ? 0.04 : Math.min(1, (freq - keepBassHz) / 90);
          const airPass =
            freq <= vocalHighHz ? 1 : Math.max(0.06, 1 - (freq - vocalHighHz) / 3500);
          const bandMask = 1 - strength + strength * bassPass * airPass;
          const isoProb = Math.pow(sim, isoGamma);
          const midKeep = bandMask * (Math.pow(1 - strength, 1.8) * 0.3 + (1 - Math.pow(1 - strength, 1.8) * 0.3) * isoProb);
          const sideKeep = bandMask * Math.pow(1 - strength, 2.2) * 0.25;

          outLr = mr * midKeep + sr * sideKeep;
          outLi = mi * midKeep + si * sideKeep;
          outRr = mr * midKeep - sr * sideKeep;
          outRi = mi * midKeep - si * sideKeep;
        }
      }

      lReal[k] = outLr;
      lImag[k] = outLi;
      rReal[k] = outRr;
      rImag[k] = outRi;
      if (conj > 0) {
        lReal[conj] = outLr;
        lImag[conj] = -outLi;
        rReal[conj] = outRr;
        rImag[conj] = -outRi;
      }
    }

    fft.transform(lReal, lImag, true);
    fft.transform(rReal, rImag, true);

    for (let i = 0; i < n; i++) {
      const idx = start + i;
      if (idx >= 0 && idx < len) {
        const w = win[i];
        outL[idx] += lReal[i] * w;
        outR[idx] += rReal[i] * w;
        normSum[idx] += w * w;
      }
    }

    if (f % 200 === 0) {
      options.onProgress?.(Math.min(98, Math.round((f / Math.max(1, numFrames)) * 100)));
    }
  }

  for (let i = 0; i < len; i++) {
    const d = normSum[i];
    if (d > 1e-4) {
      outL[i] = Math.max(-1, Math.min(1, outL[i] / d));
      outR[i] = Math.max(-1, Math.min(1, outR[i] / d));
    }
  }

  options.onProgress?.(100);
  return { left: outL, right: outR, profile, usedFallback: useMonoFallback };
}

/**
 * STFT Spectral-Subtraction Noise Reducer.
 * Learns a noise magnitude spectrum from either a user-selected quiet region (`noiseStartSec..noiseEndSec`)
 * or automatically from the quietest 12% of frames across the track.
 */
export function spectralNoiseReduce(
  channels: Float32Array[],
  sampleRate: number,
  params: {
    strength: number; // 0..1
    noiseFloorDb?: number; // -40..-6 (residual natural floor)
    noiseStartSec?: number;
    noiseEndSec?: number;
  },
): Float32Array[] {
  const n = 1024;
  const hop = n >>> 2;
  const half = n >>> 1;
  const fft = new ComplexFFT(n);
  const win = makePeriodicHann(n);
  const strength = Math.max(0, Math.min(1, params.strength));
  const floorLin = Math.pow(10, Math.max(-48, Math.min(-4, params.noiseFloorDb ?? -22)) / 20);
  const overSub = 1 + strength * 2.4;

  return channels.map((input) => {
    const len = input.length;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);

    // 1. Estimate per-bin noise profile
    const noiseProfile = new Float32Array(half + 1);
    const hasExplicitRange =
      typeof params.noiseStartSec === 'number' &&
      typeof params.noiseEndSec === 'number' &&
      params.noiseEndSec > params.noiseStartSec + 0.05;

    if (hasExplicitRange) {
      const sIdx = Math.max(0, Math.floor(params.noiseStartSec! * sampleRate));
      const eIdx = Math.min(len, Math.ceil(params.noiseEndSec! * sampleRate));
      let count = 0;
      for (let pos = sIdx; pos + n <= eIdx; pos += hop) {
        for (let i = 0; i < n; i++) {
          real[i] = input[pos + i] * win[i];
          imag[i] = 0;
        }
        fft.transform(real, imag, false);
        for (let k = 0; k <= half; k++) {
          noiseProfile[k] += Math.hypot(real[k], imag[k]);
        }
        count++;
      }
      if (count > 0) {
        for (let k = 0; k <= half; k++) noiseProfile[k] /= count;
      }
    } else {
      // Auto-pick quietest 12% of frames by RMS energy
      const framePositions: Array<{ pos: number; energy: number }> = [];
      const stride = Math.max(hop, Math.floor(len / 320));
      for (let pos = 0; pos + n <= len; pos += stride) {
        let e = 0;
        for (let i = 0; i < n; i += 4) e += input[pos + i] * input[pos + i];
        framePositions.push({ pos, energy: e });
      }
      framePositions.sort((a, b) => a.energy - b.energy);
      const take = Math.max(1, Math.floor(framePositions.length * 0.12));
      for (let t = 0; t < take; t++) {
        const pos = framePositions[t].pos;
        for (let i = 0; i < n; i++) {
          real[i] = input[pos + i] * win[i];
          imag[i] = 0;
        }
        fft.transform(real, imag, false);
        for (let k = 0; k <= half; k++) {
          noiseProfile[k] += Math.hypot(real[k], imag[k]);
        }
      }
      for (let k = 0; k <= half; k++) noiseProfile[k] /= take;
    }

    // 2. Smooth spectral subtraction with soft floor
    const out = new Float32Array(len);
    const normSum = new Float32Array(len);
    const prevGain = new Float32Array(half + 1).fill(1);
    const numFrames = Math.ceil((len + n) / hop);

    for (let f = 0; f < numFrames; f++) {
      const start = f * hop - half;
      if (start >= len) break;
      for (let i = 0; i < n; i++) {
        const idx = start + i;
        real[i] = idx >= 0 && idx < len ? input[idx] * win[i] : 0;
        imag[i] = 0;
      }
      fft.transform(real, imag, false);

      for (let k = 0; k <= half; k++) {
        const mag = Math.hypot(real[k], imag[k]);
        const target =
          mag > 1e-9
            ? Math.max(floorLin, (mag - overSub * noiseProfile[k]) / mag)
            : floorLin;
        // Temporal smoothing prevents "musical noise" chirping artifacts
        const gain = prevGain[k] * 0.45 + target * 0.55;
        prevGain[k] = gain;

        real[k] *= gain;
        imag[k] *= gain;
        if (k > 0 && k < half) {
          real[n - k] = real[k];
          imag[n - k] = -imag[k];
        }
      }

      fft.transform(real, imag, true);
      for (let i = 0; i < n; i++) {
        const idx = start + i;
        if (idx >= 0 && idx < len) {
          const w = win[i];
          out[idx] += real[i] * w;
          normSum[idx] += w * w;
        }
      }
    }

    for (let i = 0; i < len; i++) {
      if (normSum[i] > 1e-4) {
        out[i] = Math.max(-1, Math.min(1, out[i] / normSum[i]));
      }
    }
    return out;
  });
}
