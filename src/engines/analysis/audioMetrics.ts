import type {
  AudioAnalysisFrame,
  AudioReactivityConfig,
  FrequencyBandEnergy,
  ResponseCurve,
} from '@/types';
import { clamp } from '@/utils/format';

export const SPECTRUM_BIN_COUNT = 256;
export const WAVEFORM_SAMPLE_COUNT = 512;
export const STEREO_WAVEFORM_COUNT = 256;

export const FREQUENCY_BAND_RANGES: Record<keyof FrequencyBandEnergy, [number, number]> = {
  subBass: [20, 60],
  bass: [60, 250],
  lowMid: [250, 500],
  mid: [500, 2000],
  upperMid: [2000, 4000],
  presence: [4000, 6000],
  treble: [6000, 20000],
};

export function createEmptyAnalysisFrame(time = 0, sampleRate = 48000): AudioAnalysisFrame {
  return {
    time,
    sampleRate,
    nyquist: sampleRate / 2,
    bins: new Float32Array(SPECTRUM_BIN_COUNT),
    peakBins: new Float32Array(SPECTRUM_BIN_COUNT),
    rawSpectrum: new Float32Array(SPECTRUM_BIN_COUNT),
    waveform: new Float32Array(WAVEFORM_SAMPLE_COUNT),
    waveformLeft: new Float32Array(STEREO_WAVEFORM_COUNT),
    waveformRight: new Float32Array(STEREO_WAVEFORM_COUNT),
    bands: {
      subBass: 0,
      bass: 0,
      lowMid: 0,
      mid: 0,
      upperMid: 0,
      presence: 0,
      treble: 0,
    },
    rms: 0,
    peak: 0,
    energy: 0,
    stereoBalance: 0,
    spectralCentroid: 0,
    spectralFlux: 0,
    dynamicRange: 0,
    onset: 0,
    beat: false,
    beatIntensity: 0,
    estimatedBpm: 0,
    isDemoSignal: false,
  };
}

export function applyResponseCurve(value: number, curve: ResponseCurve): number {
  const v = clamp(value, 0, 1);
  switch (curve) {
    case 'sqrt':
      return Math.sqrt(v);
    case 'exponential':
      return v * v;
    case 's-curve':
      return v * v * (3 - 2 * v);
    case 'linear':
    default:
      return v;
  }
}

export function computeBandEnergy(
  linearSpectrum: Float32Array,
  sampleRate: number,
  lowHz: number,
  highHz: number,
): number {
  const nyquist = sampleRate / 2;
  const binCount = linearSpectrum.length;
  if (binCount === 0 || nyquist <= 0) return 0;

  // Respect actual Nyquist frequency
  const clampedLow = clamp(lowHz, 0, nyquist);
  const clampedHigh = clamp(highHz, clampedLow, nyquist);
  if (clampedHigh <= clampedLow && clampedLow >= nyquist) return 0;

  const hzPerBin = nyquist / binCount;
  const startBin = clamp(Math.floor(clampedLow / hzPerBin), 0, binCount - 1);
  const endBin = clamp(Math.ceil(clampedHigh / hzPerBin), startBin, binCount - 1);

  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = startBin; i <= endBin; i++) {
    const v = linearSpectrum[i];
    sum += v;
    if (v > peak) peak = v;
    count += 1;
  }
  if (count === 0) return 0;
  const mean = sum / count;
  // Blend mean energy with bin peak so wide bands (e.g. 6-20 kHz treble) still respond sharply to tonal harmonics & hi-hats
  return mean * 0.65 + peak * 0.35;
}

export function computeAllBands(
  linearSpectrum: Float32Array,
  sampleRate: number,
): FrequencyBandEnergy {
  return {
    subBass: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.subBass),
    bass: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.bass),
    lowMid: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.lowMid),
    mid: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.mid),
    upperMid: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.upperMid),
    presence: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.presence),
    treble: computeBandEnergy(linearSpectrum, sampleRate, ...FREQUENCY_BAND_RANGES.treble),
  };
}

export function getBandValue(frame: AudioAnalysisFrame, band: keyof FrequencyBandEnergy | 'all' | 'energy'): number {
  if (band === 'energy') return frame.energy;
  if (band === 'all') return frame.rms;
  return frame.bands[band];
}

/**
 * Shared stateful processor that maps raw FFT spectrum + time-domain waveforms
 * into a smoothed, beat-tracked AudioAnalysisFrame with zero allocations per call.
 */
export class AudioMetricsProcessor {
  readonly frame: AudioAnalysisFrame;
  private readonly prevSpectrum: Float32Array;
  private readonly smoothedBins: Float32Array;
  private readonly peakBins: Float32Array;
  private readonly energyHistory: Float32Array;
  private historyIdx = 0;
  private historyFilled = false;
  private lastBeatTime = -10;
  private readonly beatIntervals: number[] = [];
  private beatIntensity = 0;
  private estimatedBpm = 0;
  private runningPeakMax = 0.25;
  private smoothBands: FrequencyBandEnergy = {
    subBass: 0,
    bass: 0,
    lowMid: 0,
    mid: 0,
    upperMid: 0,
    presence: 0,
    treble: 0,
  };
  private smoothRms = 0;

  constructor(sampleRate = 48000) {
    this.frame = createEmptyAnalysisFrame(0, sampleRate);
    this.prevSpectrum = new Float32Array(SPECTRUM_BIN_COUNT);
    this.smoothedBins = new Float32Array(SPECTRUM_BIN_COUNT);
    this.peakBins = new Float32Array(SPECTRUM_BIN_COUNT);
    this.energyHistory = new Float32Array(43); // ~0.7-1.4s rolling onset window
  }

  reset(): void {
    this.prevSpectrum.fill(0);
    this.smoothedBins.fill(0);
    this.peakBins.fill(0);
    this.energyHistory.fill(0);
    this.historyIdx = 0;
    this.historyFilled = false;
    this.lastBeatTime = -10;
    this.beatIntervals.length = 0;
    this.beatIntensity = 0;
    this.estimatedBpm = 0;
    this.runningPeakMax = 0.25;
    this.smoothRms = 0;
    this.smoothBands = {
      subBass: 0,
      bass: 0,
      lowMid: 0,
      mid: 0,
      upperMid: 0,
      presence: 0,
      treble: 0,
    };
    this.frame.bins.fill(0);
    this.frame.peakBins.fill(0);
    this.frame.rawSpectrum.fill(0);
    this.frame.waveform.fill(0);
    this.frame.waveformLeft.fill(0);
    this.frame.waveformRight.fill(0);
    this.frame.rms = 0;
    this.frame.peak = 0;
    this.frame.energy = 0;
    this.frame.beat = false;
    this.frame.beatIntensity = 0;
    this.frame.estimatedBpm = 0;
  }

  process(
    time: number,
    sampleRate: number,
    linearSpectrum: Float32Array,
    monoWaveform: Float32Array,
    leftWaveform: Float32Array | null,
    rightWaveform: Float32Array | null,
    cfg: AudioReactivityConfig,
    dt: number,
  ): AudioAnalysisFrame {
    const f = this.frame;
    const nyquist = sampleRate / 2;
    f.time = time;
    f.sampleRate = sampleRate;
    f.nyquist = nyquist;
    f.isDemoSignal = false;

    const binLen = linearSpectrum.length;
    const minHz = clamp(cfg.minFrequencyHz, 10, nyquist - 10);
    const maxHz = clamp(cfg.maxFrequencyHz, minHz + 10, nyquist);
    const logMin = Math.log10(minHz);
    const logMax = Math.log10(Math.max(maxHz, minHz + 1));

    // Resample raw spectrum to 256 for consistent renderer interface
    for (let i = 0; i < SPECTRUM_BIN_COUNT; i++) {
      const srcIdx = Math.min(binLen - 1, Math.floor((i / SPECTRUM_BIN_COUNT) * binLen));
      f.rawSpectrum[i] = binLen > 0 ? linearSpectrum[srcIdx] : 0;
    }

    // Frame-rate scaling relative to 60 FPS so 24/30 FPS exports match live preview reactivity
    const dtScale = clamp(Math.max(0.004, dt) * 60, 0.25, 5);
    const attack = 1 - Math.pow(1 - clamp(cfg.attack, 0.02, 0.999), dtScale);
    const release = 1 - Math.pow(1 - clamp(cfg.release, 0.01, 0.999), dtScale);
    const decay = clamp(cfg.peakDecay * dtScale, 0.002, 0.35);

    // Track dynamic normalization envelope (frame-rate independent)
    let maxSpecSample = 0;
    for (let i = 0; i < binLen; i++) {
      if (linearSpectrum[i] > maxSpecSample) maxSpecSample = linearSpectrum[i];
    }
    if (cfg.dynamicNormalization) {
      const normAttack = 1 - Math.pow(0.7, dtScale);
      const normDecay = Math.pow(0.992, dtScale);
      if (maxSpecSample > this.runningPeakMax) {
        this.runningPeakMax += (maxSpecSample - this.runningPeakMax) * normAttack;
      } else {
        this.runningPeakMax = Math.max(0.18, this.runningPeakMax * normDecay);
      }
    } else {
      this.runningPeakMax = 1;
    }
    const normScale = cfg.dynamicNormalization ? 1 / this.runningPeakMax : 1;

    // Spectral centroid & positive flux
    let weightedFreqSum = 0;
    let magSum = 0;
    let flux = 0;

    for (let i = 0; i < SPECTRUM_BIN_COUNT; i++) {
      const val = f.rawSpectrum[i];
      weightedFreqSum += val * i;
      magSum += val;
      const diff = val - this.prevSpectrum[i];
      if (diff > 0) flux += diff;
      this.prevSpectrum[i] = val;
    }
    f.spectralCentroid = magSum > 1e-5 ? clamp(weightedFreqSum / (magSum * SPECTRUM_BIN_COUNT), 0, 1) : 0;
    f.spectralFlux = clamp(flux / 16, 0, 1);

    // Map spectrum -> log/linear display bins with frame-rate-independent attack/release & sensitivity
    for (let i = 0; i < SPECTRUM_BIN_COUNT; i++) {
      const t = i / (SPECTRUM_BIN_COUNT - 1);
      const hz = cfg.logarithmic
        ? Math.pow(10, logMin + (logMax - logMin) * t)
        : minHz + (maxHz - minHz) * t;
      const exactBin = (hz / nyquist) * (binLen - 1);
      const lo = clamp(Math.floor(exactBin), 0, Math.max(0, binLen - 1));
      const hi = Math.min(binLen - 1, lo + 1);
      const frac = exactBin - lo;
      let raw = binLen > 0 ? linearSpectrum[lo] * (1 - frac) + linearSpectrum[hi] * frac : 0;

      // Apply band sensitivity weighting by frequency zone
      const bandSens = hz < 250 ? cfg.bassSensitivity : hz < 4000 ? cfg.midSensitivity : cfg.trebleSensitivity;
      raw = raw * normScale * cfg.overallSensitivity * bandSens;

      // Noise floor threshold
      if (raw < cfg.noiseThreshold) raw = 0;
      else raw = (raw - cfg.noiseThreshold) / Math.max(0.05, 1 - cfg.noiseThreshold);

      const shaped = clamp(applyResponseCurve(raw, cfg.responseCurve), cfg.minAmplitude, cfg.maxAmplitude);

      const prev = this.smoothedBins[i];
      const next = shaped > prev ? prev + (shaped - prev) * attack : prev + (shaped - prev) * release;
      this.smoothedBins[i] = next;
      f.bins[i] = next;

      if (cfg.peakHold) {
        this.peakBins[i] = next >= this.peakBins[i] ? next : Math.max(next, this.peakBins[i] - decay);
      } else {
        this.peakBins[i] = next;
      }
      f.peakBins[i] = this.peakBins[i];
    }

    // Resample waveforms
    const wfLen = monoWaveform.length;
    for (let i = 0; i < WAVEFORM_SAMPLE_COUNT; i++) {
      const idx = Math.min(wfLen - 1, Math.floor((i / WAVEFORM_SAMPLE_COUNT) * wfLen));
      f.waveform[i] = wfLen > 0 ? monoWaveform[idx] : 0;
    }

    let leftRms = 0;
    let rightRms = 0;
    for (let i = 0; i < STEREO_WAVEFORM_COUNT; i++) {
      const lSrc = leftWaveform ?? monoWaveform;
      const rSrc = rightWaveform ?? monoWaveform;
      const lIdx = Math.min(lSrc.length - 1, Math.floor((i / STEREO_WAVEFORM_COUNT) * lSrc.length));
      const rIdx = Math.min(rSrc.length - 1, Math.floor((i / STEREO_WAVEFORM_COUNT) * rSrc.length));
      const lv = lSrc.length > 0 ? lSrc[lIdx] : 0;
      const rv = rSrc.length > 0 ? rSrc[rIdx] : 0;
      f.waveformLeft[i] = lv;
      f.waveformRight[i] = rv;
      leftRms += lv * lv;
      rightRms += rv * rv;
    }
    leftRms = Math.sqrt(leftRms / STEREO_WAVEFORM_COUNT);
    rightRms = Math.sqrt(rightRms / STEREO_WAVEFORM_COUNT);
    const lrSum = leftRms + rightRms;
    f.stereoBalance = lrSum > 1e-4 ? clamp((rightRms - leftRms) / lrSum, -1, 1) : 0;

    // RMS, peak, dynamic range
    let sqSum = 0;
    let peak = 0;
    for (let i = 0; i < wfLen; i++) {
      const s = monoWaveform[i];
      sqSum += s * s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
    }
    const rawRms = wfLen > 0 ? Math.sqrt(sqSum / wfLen) : 0;
    const scaledRms = clamp(rawRms * 2.1 * cfg.overallSensitivity, 0, 1);
    this.smoothRms =
      scaledRms > this.smoothRms
        ? this.smoothRms + (scaledRms - this.smoothRms) * attack
        : this.smoothRms + (scaledRms - this.smoothRms) * release;
    f.rms = this.smoothRms;
    f.peak = clamp(peak, 0, 1);
    f.dynamicRange = peak > 1e-4 ? clamp(1 - rawRms / peak, 0, 1) : 0;

    // 7 frequency bands (Nyquist-aware)
    const rawBands = computeAllBands(linearSpectrum, sampleRate);
    const bandKeys: Array<keyof FrequencyBandEnergy> = [
      'subBass',
      'bass',
      'lowMid',
      'mid',
      'upperMid',
      'presence',
      'treble',
    ];
    for (const k of bandKeys) {
      const sens =
        k === 'subBass' || k === 'bass'
          ? cfg.bassSensitivity
          : k === 'presence' || k === 'treble'
            ? cfg.trebleSensitivity
            : cfg.midSensitivity;
      const val = clamp(
        applyResponseCurve(rawBands[k] * normScale * cfg.overallSensitivity * sens, cfg.responseCurve),
        0,
        1,
      );
      const prev = this.smoothBands[k];
      const next = val > prev ? prev + (val - prev) * attack : prev + (val - prev) * release;
      this.smoothBands[k] = next;
      f.bands[k] = next;
    }

    const totalEnergy =
      f.bands.subBass * 0.22 +
      f.bands.bass * 0.26 +
      f.bands.lowMid * 0.14 +
      f.bands.mid * 0.15 +
      f.bands.upperMid * 0.1 +
      f.bands.presence * 0.07 +
      f.bands.treble * 0.06;
    f.energy = clamp(totalEnergy, 0, 1);

    // Full-band rhythmic onset detection so BOTH big kicks and smaller snares/plucks/hi-hats trigger cleanly.
    const onsetSignal =
      rawBands.subBass * 0.28 +
      rawBands.bass * 0.26 +
      rawBands.lowMid * 0.14 +
      rawBands.mid * 0.12 +
      rawBands.upperMid * 0.06 +
      f.spectralFlux * 0.42;
    let avg = 0;
    const count = this.historyFilled ? this.energyHistory.length : Math.max(1, this.historyIdx);
    for (let i = 0; i < count; i++) avg += this.energyHistory[i];
    avg /= count;

    let variance = 0;
    for (let i = 0; i < count; i++) {
      const d = this.energyHistory[i] - avg;
      variance += d * d;
    }
    const stdDev = Math.sqrt(variance / count);
    // Responsive threshold for micro-beats (soft beats, snares, plucks, BGM pulses)
    const microThreshold = Math.max(0.035, avg + stdDev * 0.62 + 0.012);
    // Stricter threshold reserved for stable BPM tempo estimation
    const majorThreshold = Math.max(0.08, avg + stdDev * 1.1 + 0.02);

    this.energyHistory[this.historyIdx] = onsetSignal;
    this.historyIdx = (this.historyIdx + 1) % this.energyHistory.length;
    if (this.historyIdx === 0) this.historyFilled = true;

    const deltaAboveAvg = Math.max(0, onsetSignal - avg);
    const onsetNorm = clamp(deltaAboveAvg / Math.max(0.05, avg * 0.75 + stdDev + 0.04), 0, 1);
    f.onset = onsetNorm;

    const timeSinceLast = time - this.lastBeatTime;
    const minMicroInterval = 0.13; // allow fast percussion, double-kicks, tabla/snare rolls
    let isBeat = false;
    const beatScale = clamp(cfg.beatIntensity, 0, 2);

    if (timeSinceLast >= minMicroInterval && onsetSignal > microThreshold) {
      isBeat = true;
      // Scale hit strength smoothly so soft beats produce ~0.35-0.65 pulses and big drops hit ~1.0
      const strength = clamp(0.38 + onsetNorm * 0.68, 0.35, 1.0) * beatScale;
      this.beatIntensity = Math.max(this.beatIntensity, strength);

      // Update estimated BPM only on stronger primary beats in musical tempo range (55-200 BPM)
      if (onsetSignal > majorThreshold && this.lastBeatTime >= 0 && timeSinceLast >= 0.28 && timeSinceLast <= 1.8) {
        this.beatIntervals.push(timeSinceLast);
        if (this.beatIntervals.length > 16) this.beatIntervals.shift();
        const sorted = [...this.beatIntervals].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        this.estimatedBpm = median > 0 ? Math.round(clamp(60 / median, 55, 200)) : 0;
      }
      this.lastBeatTime = time;
    } else {
      // Exponential snappy decay, while subtle positive onsets still nudge the pulse slightly
      const beatDecay = Math.exp(-Math.max(0.008, dt) * 7.8);
      this.beatIntensity *= beatDecay;
      if (onsetNorm > 0.18 && onsetSignal > 0.03) {
        this.beatIntensity = Math.max(this.beatIntensity, onsetNorm * 0.52 * beatScale);
      }
    }

    f.beat = isBeat;
    f.beatIntensity = clamp(this.beatIntensity, 0, 1);
    f.estimatedBpm = this.estimatedBpm;

    return f;
  }
}

export function cloneAnalysisFrame(src: AudioAnalysisFrame): AudioAnalysisFrame {
  return {
    ...src,
    bins: new Float32Array(src.bins),
    peakBins: new Float32Array(src.peakBins),
    rawSpectrum: new Float32Array(src.rawSpectrum),
    waveform: new Float32Array(src.waveform),
    waveformLeft: new Float32Array(src.waveformLeft),
    waveformRight: new Float32Array(src.waveformRight),
    bands: { ...src.bands },
  };
}
