import { describe, expect, it } from 'vitest';
import { audioJobs } from '@/engines/audio/audioJobs';
import {
  ComplexFFT,
  detectStereoProfile,
  spectralNoiseReduce,
  spectralVocalProcess,
} from '@/engines/audio/spectralDsp';
import {
  detectSilences,
  removeSilences,
} from '@/engines/audio/advancedAudioTools';

function rms(arr: Float32Array, start = 0, end = arr.length): number {
  let sum = 0;
  let n = 0;
  for (let i = start; i < end; i++) {
    sum += arr[i] * arr[i];
    n++;
  }
  return Math.sqrt(sum / Math.max(1, n));
}

function dbRatio(after: number, before: number): number {
  return 20 * Math.log10(Math.max(1e-7, after) / Math.max(1e-7, before));
}

function makeSine(freq: number, sr: number, len: number, amp = 0.5): Float32Array {
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  }
  return out;
}

describe('STFT Spectral DSP & Advanced Audio Tools', () => {
  it('ComplexFFT forward + inverse round-trips accurately', () => {
    const n = 256;
    const fft = new ComplexFFT(n);
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    const orig = makeSine(440, 8000, n, 0.7);
    re.set(orig);
    fft.transform(re, im, false);
    fft.transform(re, im, true);
    let maxErr = 0;
    for (let i = 0; i < n; i++) maxErr = Math.max(maxErr, Math.abs(re[i] - orig[i]));
    expect(maxErr).toBeLessThan(1e-5);
  });

  it('STFT Karaoke suppresses centered 1 kHz vocal by > 25 dB while preserving kick bass and panned guitar', () => {
    const sr = 16000;
    const len = sr * 1; // 1 second
    const vocal = makeSine(1000, sr, len, 0.4); // center-panned vocal
    const bass = makeSine(80, sr, len, 0.4); // center-panned kick/bass
    const guitarL = makeSine(420, sr, len, 0.35); // hard-left guitar

    const left = new Float32Array(len);
    const right = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      left[i] = vocal[i] + bass[i] + guitarL[i];
      right[i] = vocal[i] + bass[i];
    }

    const res = spectralVocalProcess(left, right, sr, {
      mode: 'karaoke',
      algorithm: 'auto-stft',
      strength: 0.98,
      keepBassHz: 140,
      guideVocal: 0,
      stereoWidth: 0,
      focusSharpness: 3,
    });

    expect(res.usedFallback).toBe(false);

    // Measure pure center vocal energy reduction via isolated vocal-only run
    const vocalOnly = spectralVocalProcess(vocal, vocal, sr, {
      mode: 'karaoke',
      algorithm: 'auto-stft',
      strength: 0.98,
      keepBassHz: 140,
      guideVocal: 0,
      stereoWidth: 0,
      focusSharpness: 3,
    });
    // Explicitly force stereo mode to test raw center-vocal suppression math on center tone
    const forcedStereo = spectralVocalProcess(vocal, vocal, sr, {
      mode: 'karaoke',
      algorithm: 'mid-side',
      strength: 0.98,
      guideVocal: 0,
      stereoWidth: 0,
    });
    expect(dbRatio(rms(forcedStereo.left, 2000, len - 2000), rms(vocal, 2000, len - 2000))).toBeLessThan(-30);
    // Mono fallback also audibly dips the 1 kHz vocal band by > 14 dB!
    expect(dbRatio(rms(vocalOnly.left, 2000, len - 2000), rms(vocal, 2000, len - 2000))).toBeLessThan(-14);

    // Check composite stereo mix: center 1 kHz component drops massively, bass & guitar remain loud!
    const measureFreqAmp = (sig: Float32Array, f: number) => {
      let c = 0;
      let s = 0;
      const start = 3000;
      const end = len - 3000;
      for (let i = start; i < end; i++) {
        const w = (2 * Math.PI * f * i) / sr;
        c += sig[i] * Math.cos(w);
        s += sig[i] * Math.sin(w);
      }
      return (2 * Math.hypot(c, s)) / (end - start);
    };

    const vocalBefore = measureFreqAmp(left, 1000);
    const vocalAfter = measureFreqAmp(res.left, 1000);
    const bassBefore = measureFreqAmp(left, 80);
    const bassAfter = measureFreqAmp(res.left, 80);
    const guitarBefore = measureFreqAmp(left, 420);
    const guitarAfter = measureFreqAmp(res.left, 420);

    expect(dbRatio(vocalAfter, vocalBefore)).toBeLessThan(-24);
    expect(Math.abs(dbRatio(bassAfter, bassBefore))).toBeLessThan(2.5);
    expect(Math.abs(dbRatio(guitarAfter, guitarBefore))).toBeLessThan(2.5);
  });

  it('STFT Vocal Isolate preserves centered vocal and cuts hard-panned guitar', () => {
    const sr = 16000;
    const len = sr * 1;
    const vocal = makeSine(1100, sr, len, 0.4);
    const guitar = makeSine(450, sr, len, 0.4);
    const left = new Float32Array(len);
    const right = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      left[i] = vocal[i] + guitar[i];
      right[i] = vocal[i];
    }

    const res = spectralVocalProcess(left, right, sr, {
      mode: 'isolate',
      algorithm: 'auto-stft',
      strength: 0.96,
      keepBassHz: 140,
    });

    const measure = (sig: Float32Array, f: number) => {
      let c = 0;
      let s = 0;
      for (let i = 3000; i < len - 3000; i++) {
        const w = (2 * Math.PI * f * i) / sr;
        c += sig[i] * Math.cos(w);
        s += sig[i] * Math.sin(w);
      }
      return Math.hypot(c, s);
    };

    expect(dbRatio(measure(res.left, 1100), measure(left, 1100))).toBeGreaterThan(-3);
    expect(dbRatio(measure(res.left, 450), measure(left, 450))).toBeLessThan(-20);
  });

  it('detectStereoProfile identifies mono vs wide stereo accurately', () => {
    const a = makeSine(500, 8000, 4000, 0.5);
    const b = makeSine(730, 8000, 4000, 0.5);
    expect(detectStereoProfile(a, a).isNearlyMono).toBe(true);
    expect(detectStereoProfile(a, b).isNearlyMono).toBe(false);
  });

  it('spectralNoiseReduce reduces stationary hiss significantly', () => {
    const sr = 8000;
    const len = sr * 1;
    const noise = new Float32Array(len);
    let seed = 42;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      noise[i] = ((seed / 2147483647) * 2 - 1) * 0.08;
    }
    const [out] = spectralNoiseReduce([noise], sr, {
      strength: 0.95,
      noiseFloorDb: -28,
      noiseStartSec: 0,
      noiseEndSec: 0.4,
    });
    expect(dbRatio(rms(out, 4000, len - 500), rms(noise, 4000, len - 500))).toBeLessThan(-10);
  });

  it('detectSilences and removeSilences accurately strip dead air gaps', () => {
    const sr = 1000;
    const buf = new Float32Array(3000);
    for (let i = 0; i < 800; i++) buf[i] = 0.5 * Math.sin(i * 0.2);
    // 800..1800 is pure silence (1.0s)
    for (let i = 1800; i < 3000; i++) buf[i] = 0.5 * Math.sin(i * 0.2);

    const silences = detectSilences([buf], sr, { thresholdDb: -36, minDurationSec: 0.3 });
    expect(silences.length).toBe(1);
    expect(silences[0].startSec).toBeGreaterThan(0.75);
    expect(silences[0].endSec).toBeLessThan(1.85);

    const trimmed = removeSilences([buf], sr, silences, 0.04);
    expect(trimmed.removedSec).toBeGreaterThan(0.8);
    expect(trimmed.durationSec).toBeLessThan(2.2);
  });

  it('changes tempo and key independently without going silent', () => {
    const sr = 44100;
    const src = makeSine(440, sr, sr * 2, 0.5);
    const slower = audioJobs.pitchTempo(src, src, sr, 0, 0.75).left;
    expect(slower.length / sr).toBeCloseTo(2 / 0.75, 1);
    expect(rms(slower, 5000, slower.length - 8000)).toBeGreaterThan(0.3);

    const raised = audioJobs.pitchTempo(src, src, sr, 12, 1).left;
    let crossings = 0;
    for (let i = 10001; i < 50000; i++) if (raised[i - 1] < 0 && raised[i] >= 0) crossings++;
    expect((crossings * sr) / 40000).toBeGreaterThan(860);
    expect((crossings * sr) / 40000).toBeLessThan(900);
  });
});
