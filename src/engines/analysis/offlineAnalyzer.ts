import type { AudioAnalysisFrame, AudioReactivityConfig } from '@/types';
import { AudioMetricsProcessor, cloneAnalysisFrame } from './audioMetrics';
import { Radix2FFT } from './fft';

export interface OfflineAnalyzeOptions {
  leftChannel: Float32Array;
  rightChannel: Float32Array;
  sampleRate: number;
  fftSize: number;
  fps: number;
  trimStart: number;
  trimEnd: number;
  reactivity: AudioReactivityConfig;
  onProgress?: (fraction: number) => void;
}

/**
 * Deterministic time-indexed offline FFT analyzer.
 * Computes exact AudioAnalysisFrame per output frame timestamp without relying
 * on real-time AnalyserNode playback.
 */
export function analyzeAudioOffline(options: OfflineAnalyzeOptions): AudioAnalysisFrame[] {
  const { leftChannel, rightChannel, sampleRate, fftSize, fps, trimStart, trimEnd, reactivity, onProgress } = options;
  const duration = Math.max(0.1, trimEnd - trimStart);
  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const fft = new Radix2FFT(fftSize);
  const spectrum = new Float32Array(fftSize >>> 1);
  const processor = new AudioMetricsProcessor(sampleRate);
  const monoSlice = new Float32Array(Math.min(1024, fftSize));
  const leftSlice = new Float32Array(512);
  const rightSlice = new Float32Array(512);
  const totalSamples = leftChannel.length;

  // Build mono buffer once for FFT speed
  const mono = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    mono[i] = (leftChannel[i] + rightChannel[i]) * 0.5;
  }

  const frames: AudioAnalysisFrame[] = new Array(totalFrames);
  const dt = 1 / fps;

  // Warm up 2 prior frames? No, exact frame timestamps starting at trimStart
  for (let fIdx = 0; fIdx < totalFrames; fIdx++) {
    const t = trimStart + fIdx * dt;
    const centerSample = Math.floor(t * sampleRate);
    const fftOffset = centerSample - (fftSize >>> 1);

    fft.computeSpectrum(mono, fftOffset, spectrum);

    const wfHalf = monoSlice.length >>> 1;
    for (let i = 0; i < monoSlice.length; i++) {
      const idx = centerSample - wfHalf + i;
      monoSlice[i] = idx >= 0 && idx < totalSamples ? mono[idx] : 0;
    }
    const lrHalf = leftSlice.length >>> 1;
    for (let i = 0; i < leftSlice.length; i++) {
      const idx = centerSample - lrHalf + i;
      leftSlice[i] = idx >= 0 && idx < totalSamples ? leftChannel[idx] : 0;
      rightSlice[i] = idx >= 0 && idx < totalSamples ? rightChannel[idx] : 0;
    }

    const frame = processor.process(
      t,
      sampleRate,
      spectrum,
      monoSlice,
      leftSlice,
      rightSlice,
      reactivity,
      dt,
    );
    frames[fIdx] = cloneAnalysisFrame(frame);

    if (onProgress && (fIdx % 60 === 0 || fIdx === totalFrames - 1)) {
      onProgress((fIdx + 1) / totalFrames);
    }
  }

  return frames;
}

/**
 * Computes compact min/max waveform peaks directly from PCM channels.
 */
export function extractWaveformPeaks(
  left: Float32Array,
  right: Float32Array | null,
  bucketCount = 900,
): number[] {
  const len = left.length;
  if (len === 0 || bucketCount <= 0) return [];
  const peaks: number[] = new Array(bucketCount);
  const step = len / bucketCount;
  for (let i = 0; i < bucketCount; i++) {
    const start = Math.floor(i * step);
    const end = Math.min(len, Math.max(start + 1, Math.floor((i + 1) * step)));
    let maxAbs = 0;
    const stride = Math.max(1, Math.floor((end - start) / 64));
    for (let s = start; s < end; s += stride) {
      const sample = right ? (left[s] + right[s]) * 0.5 : left[s];
      const abs = Math.abs(sample);
      if (abs > maxAbs) maxAbs = abs;
    }
    peaks[i] = Math.min(1, Number(maxAbs.toFixed(3)));
  }
  return peaks;
}
