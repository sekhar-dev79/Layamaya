import type { AudioAnalysisFrame } from '@/types';
import { createEmptyAnalysisFrame, SPECTRUM_BIN_COUNT, STEREO_WAVEFORM_COUNT, WAVEFORM_SAMPLE_COUNT } from './audioMetrics';

/**
 * Generates a clearly marked synthetic preview signal ONLY when no audio track
 * is active in gallery thumbnail previews. Never pretends to be real track FFT data.
 */
export function fillDemoSignalFrame(
  target: AudioAnalysisFrame,
  time: number,
  seed = 1,
): AudioAnalysisFrame {
  target.time = time;
  target.sampleRate = 48000;
  target.nyquist = 24000;
  target.isDemoSignal = true;

  const beatPhase = (time * 2) % 1; // 120 BPM visual demo pulse
  const beatEnv = Math.exp(-beatPhase * 5.2);
  const offset = (seed % 17) * 0.37;

  for (let i = 0; i < SPECTRUM_BIN_COUNT; i++) {
    const x = i / (SPECTRUM_BIN_COUNT - 1);
    const bass = Math.exp(-x * 5.2) * (0.55 + 0.45 * beatEnv);
    const mid = Math.exp(-Math.pow((x - 0.36) * 4.4, 2)) * (0.45 + 0.35 * Math.sin(time * 3.1 + offset + x * 12));
    const treble = Math.exp(-Math.pow((x - 0.78) * 5.0, 2)) * (0.28 + 0.32 * Math.abs(Math.sin(time * 6.7 + x * 20)));
    const ripple = 0.08 * Math.sin(x * 26 - time * 5.2 + offset);
    const v = Math.max(0.02, Math.min(1, bass + mid * 0.65 + treble * 0.55 + ripple));
    target.bins[i] = v;
    target.rawSpectrum[i] = v * 0.9;
    target.peakBins[i] = Math.min(1, v + 0.08 * beatEnv);
  }

  for (let i = 0; i < WAVEFORM_SAMPLE_COUNT; i++) {
    const t = i / WAVEFORM_SAMPLE_COUNT;
    const s =
      Math.sin(t * Math.PI * 6 + time * 6 + offset) * (0.35 + 0.35 * beatEnv) +
      Math.sin(t * Math.PI * 14 - time * 9.5) * 0.22 +
      Math.sin(t * Math.PI * 28 + time * 14) * 0.08;
    target.waveform[i] = Math.max(-1, Math.min(1, s));
  }

  for (let i = 0; i < STEREO_WAVEFORM_COUNT; i++) {
    const t = i / STEREO_WAVEFORM_COUNT;
    target.waveformLeft[i] = target.waveform[Math.min(WAVEFORM_SAMPLE_COUNT - 1, i * 2)];
    target.waveformRight[i] =
      Math.sin(t * Math.PI * 6 + time * 6 + offset + 0.6) * (0.32 + 0.34 * beatEnv) +
      Math.cos(t * Math.PI * 16 - time * 8.2) * 0.2;
  }

  target.bands.subBass = 0.35 + 0.6 * beatEnv;
  target.bands.bass = 0.32 + 0.58 * beatEnv;
  target.bands.lowMid = 0.3 + 0.25 * Math.sin(time * 2.5 + offset);
  target.bands.mid = 0.38 + 0.28 * Math.sin(time * 3.4 + offset);
  target.bands.upperMid = 0.28 + 0.22 * Math.cos(time * 4.2 + offset);
  target.bands.presence = 0.25 + 0.22 * Math.abs(Math.sin(time * 5.1));
  target.bands.treble = 0.2 + 0.26 * Math.abs(Math.sin(time * 6.8 + offset));

  target.rms = 0.36 + 0.34 * beatEnv;
  target.peak = Math.min(1, target.rms + 0.22);
  target.energy = 0.32 + 0.42 * beatEnv;
  target.stereoBalance = Math.sin(time * 0.9) * 0.25;
  target.spectralCentroid = 0.35 + 0.2 * Math.sin(time * 1.4);
  target.spectralFlux = 0.12 + 0.55 * beatEnv;
  target.dynamicRange = 0.4;
  target.onset = beatEnv;
  target.beat = beatPhase < 0.04;
  target.beatIntensity = beatEnv;
  target.estimatedBpm = 120;

  return target;
}

export function createDemoSignalFrame(time = 0, seed = 1): AudioAnalysisFrame {
  return fillDemoSignalFrame(createEmptyAnalysisFrame(time, 48000), time, seed);
}
