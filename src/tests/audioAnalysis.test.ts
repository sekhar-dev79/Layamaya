import { describe, expect, it } from 'vitest';
import { Radix2FFT } from '@/engines/analysis/fft';
import {
  AudioMetricsProcessor,
  applyResponseCurve,
  computeAllBands,
} from '@/engines/analysis/audioMetrics';
import { analyzeAudioOffline, extractWaveformPeaks } from '@/engines/analysis/offlineAnalyzer';
import { generateDemoTrackWav } from '@/engines/audio/demoAudio';
import { DEFAULT_AUDIO_REACTIVITY } from '@/types';

function makeSineWave(freqHz: number, sampleRate: number, length: number, amplitude = 0.8): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
  }
  return out;
}

describe('FFT and Audio Analysis Engine', () => {
  const sampleRate = 48000;
  const fftSize = 2048;

  it('detects 100 Hz sine wave predominantly in Bass band', () => {
    const fft = new Radix2FFT(fftSize);
    const sig = makeSineWave(100, sampleRate, fftSize);
    const spec = new Float32Array(fftSize / 2);
    fft.computeSpectrum(sig, 0, spec);

    const bands = computeAllBands(spec, sampleRate);
    expect(bands.bass).toBeGreaterThan(0.5);
    expect(bands.bass).toBeGreaterThan(bands.mid);
    expect(bands.bass).toBeGreaterThan(bands.treble);
  });

  it('detects 1000 Hz sine wave predominantly in Midrange band', () => {
    const fft = new Radix2FFT(fftSize);
    const sig = makeSineWave(1000, sampleRate, fftSize);
    const spec = new Float32Array(fftSize / 2);
    fft.computeSpectrum(sig, 0, spec);

    const bands = computeAllBands(spec, sampleRate);
    expect(bands.mid).toBeGreaterThan(0.2);
    expect(bands.mid).toBeGreaterThan(bands.bass);
    expect(bands.mid).toBeGreaterThan(bands.treble);
  });

  it('detects 10000 Hz sine wave predominantly in Treble band', () => {
    const fft = new Radix2FFT(fftSize);
    const sig = makeSineWave(10000, sampleRate, fftSize);
    const spec = new Float32Array(fftSize / 2);
    fft.computeSpectrum(sig, 0, spec);

    const bands = computeAllBands(spec, sampleRate);
    expect(bands.treble).toBeGreaterThan(0.05);
    expect(bands.treble).toBeGreaterThan(bands.bass);
    expect(bands.treble).toBeGreaterThan(bands.mid);
  });

  it('produces zero energy for silence', () => {
    const fft = new Radix2FFT(fftSize);
    const silence = new Float32Array(fftSize);
    const spec = new Float32Array(fftSize / 2);
    fft.computeSpectrum(silence, 0, spec);

    const processor = new AudioMetricsProcessor(sampleRate);
    const frame = processor.process(0, sampleRate, spec, silence, null, null, DEFAULT_AUDIO_REACTIVITY, 1 / 30);
    expect(frame.rms).toBe(0);
    expect(frame.peak).toBe(0);
    expect(frame.energy).toBe(0);
    expect(frame.beat).toBe(false);
  });

  it('respects Nyquist frequency for low sample rates', () => {
    const lowRate = 11025; // Nyquist = 5512.5 Hz -> treble (6-20 kHz) must be 0
    const spec = new Float32Array(512).fill(0.8);
    const bands = computeAllBands(spec, lowRate);
    expect(bands.treble).toBe(0);
    expect(bands.bass).toBeGreaterThan(0);
  });

  it('computes deterministic offline frames matching requested fps and trim range', () => {
    const sig = makeSineWave(120, sampleRate, sampleRate * 2, 0.7);
    const framesA = analyzeAudioOffline({
      leftChannel: sig,
      rightChannel: sig,
      sampleRate,
      fftSize: 1024,
      fps: 30,
      trimStart: 0,
      trimEnd: 1,
      reactivity: DEFAULT_AUDIO_REACTIVITY,
    });
    const framesB = analyzeAudioOffline({
      leftChannel: sig,
      rightChannel: sig,
      sampleRate,
      fftSize: 1024,
      fps: 30,
      trimStart: 0,
      trimEnd: 1,
      reactivity: DEFAULT_AUDIO_REACTIVITY,
    });
    expect(framesA.length).toBe(30);
    expect(framesA[15].bands.bass).toBeCloseTo(framesB[15].bands.bass, 6);
    expect(framesA[15].rms).toBeGreaterThan(0.3);
  });

  it('applies response curves strictly within 0..1', () => {
    expect(applyResponseCurve(0.25, 'sqrt')).toBeCloseTo(0.5, 4);
    expect(applyResponseCurve(0.5, 'exponential')).toBeCloseTo(0.25, 4);
    expect(applyResponseCurve(0.5, 'linear')).toBeCloseTo(0.5, 4);
    expect(applyResponseCurve(0.5, 's-curve')).toBeCloseTo(0.5, 4);
  });

  it('extracts normalized waveform peaks and generates valid RIFF WAV demo audio', async () => {
    const sig = makeSineWave(220, 44100, 44100, 0.5);
    const peaks = extractWaveformPeaks(sig, null, 100);
    expect(peaks.length).toBe(100);
    expect(Math.max(...peaks)).toBeGreaterThan(0.4);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(1);

    const demo = generateDemoTrackWav(1, 44100);
    expect(demo.blob.type).toBe('audio/wav');
    expect(demo.blob.size).toBe(44 + 44100 * 4);
    const fullBuf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(demo.blob);
    });
    const bytes = new Uint8Array(fullBuf, 0, 12);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
  });
});
