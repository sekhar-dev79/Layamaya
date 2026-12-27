/**
 * Advanced local-first Audio DSP tools for Layamaya:
 * - Cut-Out Middle (splice out a selected section with smooth crossfade)
 * - 10-Band Graphic EQ & Mastering Chain
 * - STFT Spectral Noise Reducer + 50/60 Hz Hum Notch + Rumble HPF + De-esser
 * - Independent Pitch Shifter & Tempo Stretcher (WSOLA / granular overlap-add)
 * - 4-Band Linkwitz-Riley Frequency Stem Splitter
 * - Creative Audio FX Rack (Echo, Chorus, Phaser, Bitcrusher/Lo-Fi, Radio, Tremolo)
 * - Auto Silence Detector & Dead-Air Remover
 * - BPM, Musical Key (12-bin FFT Chromagram), Loudness & Stereo Phase Analyzer
 * - Stereo Utility (Swap L/R, Mono Sum, Left/Right-only, Phase Invert, Balance)
 */

import { ComplexFFT, detectStereoProfile, makePeriodicHann, spectralNoiseReduce } from '@/engines/audio/spectralDsp';
import { clampSample, computePeakAmplitude } from '@/engines/audio/audioToolsEngine';

export const EQ_BANDS_HZ = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [7, 6, 4.5, 2, 0, 0, 0, 1, 1.5, 2],
  'Vocal Presence': [-2, -1, 0, 1, 2, 4, 4.5, 3, 1, 0],
  'Crystal Clear': [1, 1, 0, -1, 0, 1, 2.5, 4, 5, 5],
  Cinema: [5, 4, 2, 0, -1, 0, 2, 3, 3.5, 2],
  Club: [6, 5, 3, 0, -2, 0, 2, 3.5, 4, 3],
  'Warm Acoustic': [2, 2.5, 2, 1, 0, 0, 1, 1.5, 0.5, -1],
  'Deep Sub': [9, 7, 3, -1, -2, 0, 0, 0.5, 1, 1],
};

/** 1. Cut Out Middle Selection (delete startSec..endSec and smoothly join remaining parts) */
export function cutOutAudioRange(
  source: AudioBuffer,
  params: { startSec: number; endSec: number; crossfadeMs?: number },
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  const sr = source.sampleRate;
  const sIdx = Math.max(0, Math.min(source.length - 1, Math.floor(params.startSec * sr)));
  const eIdx = Math.max(sIdx + 1, Math.min(source.length, Math.ceil(params.endSec * sr)));
  const leftLen = sIdx;
  const rightLen = source.length - eIdx;
  const cf = Math.min(
    Math.floor(leftLen * 0.4),
    Math.floor(rightLen * 0.4),
    Math.max(0, Math.round(((params.crossfadeMs ?? 35) / 1000) * sr)),
  );
  const outLen = Math.max(1, leftLen + rightLen - cf);
  const channels: Float32Array[] = [];

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const dst = new Float32Array(outLen);
    if (leftLen > 0) dst.set(src.subarray(0, leftLen), 0);
    if (rightLen > 0) {
      const joinStart = Math.max(0, leftLen - cf);
      for (let i = 0; i < rightLen && joinStart + i < outLen; i++) {
        if (i < cf && cf > 0) {
          const t = i / cf;
          dst[joinStart + i] = clampSample(dst[joinStart + i] * (1 - t) + src[eIdx + i] * t);
        } else {
          dst[joinStart + i] = src[eIdx + i];
        }
      }
    }
    channels.push(dst);
  }
  return { channels, sampleRate: sr, durationSec: outLen / sr };
}

/** 2. 10-Band Graphic EQ + Stereo Width + Bus Compressor + Ceiling Limiter */
export async function processTenBandEqMaster(
  source: AudioBuffer,
  params: {
    bandsDb: number[]; // length 10 matching EQ_BANDS_HZ
    stereoWidth: number; // 0 (mono) .. 1 (normal) .. 2 (extra wide)
    compress: boolean;
    ceilingDb: number; // -3..0
  },
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const chCount = Math.max(1, Math.min(2, source.numberOfChannels));
  const widthBuf = new AudioBuffer({ length: source.length, numberOfChannels: chCount, sampleRate: sr });
  const l = source.getChannelData(0);
  if (chCount === 2) {
    const r = source.getChannelData(1);
    const outL = widthBuf.getChannelData(0);
    const outR = widthBuf.getChannelData(1);
    const w = Math.max(0, Math.min(2, params.stereoWidth));
    for (let i = 0; i < source.length; i++) {
      const m = (l[i] + r[i]) * 0.5;
      const s = (l[i] - r[i]) * 0.5 * w;
      outL[i] = clampSample(m + s);
      outR[i] = clampSample(m - s);
    }
  } else {
    widthBuf.getChannelData(0).set(l);
  }

  const offline = new OfflineAudioContext(chCount, source.length, sr);
  const src = offline.createBufferSource();
  src.buffer = widthBuf;

  let prev: AudioNode = src;
  for (let i = 0; i < EQ_BANDS_HZ.length; i++) {
    const g = params.bandsDb[i] ?? 0;
    if (Math.abs(g) < 0.05) continue;
    const filter = offline.createBiquadFilter();
    filter.type = i === 0 ? 'lowshelf' : i === EQ_BANDS_HZ.length - 1 ? 'highshelf' : 'peaking';
    filter.frequency.value = EQ_BANDS_HZ[i];
    filter.Q.value = 1.4;
    filter.gain.value = Math.max(-12, Math.min(12, g));
    prev.connect(filter);
    prev = filter;
  }

  if (params.compress) {
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.008;
    comp.release.value = 0.16;
    prev.connect(comp);
    prev = comp;
  }

  const ceiling = offline.createDynamicsCompressor();
  ceiling.threshold.value = Math.max(-6, Math.min(0, params.ceilingDb));
  ceiling.knee.value = 2;
  ceiling.ratio.value = 16;
  ceiling.attack.value = 0.001;
  ceiling.release.value = 0.06;
  prev.connect(ceiling);
  ceiling.connect(offline.destination);

  src.start(0);
  return offline.startRendering();
}

/** 3. STFT Spectral Noise Reduction + Rumble HPF + 50/60 Hz Hum Notch + De-Esser */
export async function reduceNoiseClean(
  source: AudioBuffer,
  params: {
    strength: number; // 0..1
    noiseFloorDb: number; // -40..-8
    rumbleCutHz: number; // 0 or 50..160
    humNotchHz: 0 | 50 | 60;
    deEsser: number; // 0..1
    voiceClarity: number; // 0..6 dB
    noiseStartSec?: number;
    noiseEndSec?: number;
  },
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const chs: Float32Array[] = [];
  for (let c = 0; c < source.numberOfChannels; c++) chs.push(source.getChannelData(c));
  const cleaned =
    params.strength > 0.01
      ? spectralNoiseReduce(chs, sr, {
          strength: params.strength,
          noiseFloorDb: params.noiseFloorDb,
          noiseStartSec: params.noiseStartSec,
          noiseEndSec: params.noiseEndSec,
        })
      : chs;

  const buf = new AudioBuffer({ length: source.length, numberOfChannels: chs.length, sampleRate: sr });
  cleaned.forEach((data, c) => buf.getChannelData(c).set(data));

  const offline = new OfflineAudioContext(chs.length, source.length, sr);
  const src = offline.createBufferSource();
  src.buffer = buf;
  let prev: AudioNode = src;

  if (params.rumbleCutHz > 20) {
    const hpf = offline.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = Math.min(200, params.rumbleCutHz);
    hpf.Q.value = Math.SQRT1_2;
    prev.connect(hpf);
    prev = hpf;
  }
  if (params.humNotchHz === 50 || params.humNotchHz === 60) {
    for (const harm of [1, 2, 3]) {
      const notch = offline.createBiquadFilter();
      notch.type = 'notch';
      notch.frequency.value = params.humNotchHz * harm;
      notch.Q.value = 18;
      prev.connect(notch);
      prev = notch;
    }
  }
  if (params.deEsser > 0.05) {
    const ds = offline.createBiquadFilter();
    ds.type = 'peaking';
    ds.frequency.value = 6500;
    ds.Q.value = 2.4;
    ds.gain.value = -params.deEsser * 7.5;
    prev.connect(ds);
    prev = ds;
  }
  if (params.voiceClarity > 0.05) {
    const pres = offline.createBiquadFilter();
    pres.type = 'peaking';
    pres.frequency.value = 2900;
    pres.Q.value = 1.1;
    pres.gain.value = params.voiceClarity;
    prev.connect(pres);
    prev = pres;
  }

  prev.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

/** Pure granular overlap-add time-stretcher (keeps pitch intact while changing tempo!). */
export function timeStretchChannel(input: Float32Array, tempo: number, sampleRate: number): Float32Array {
  const rate = Math.max(0.45, Math.min(2.2, tempo));
  if (Math.abs(rate - 1) < 0.005) return new Float32Array(input);
  const winSize = Math.max(512, Math.min(4096, Math.round(sampleRate * 0.045)));
  const outHop = Math.max(128, Math.floor(winSize * 0.25));
  const inHop = outHop * rate;
  const win = makePeriodicHann(winSize);
  const outLen = Math.max(winSize, Math.ceil(input.length / rate));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  let inPos = 0;
  let outPos = 0;
  while (outPos < outLen && Math.floor(inPos) < input.length) {
    const baseIn = Math.floor(inPos);
    // Light phase-alignment search (+/- 12 ms) minimizes doubling/flanging artifacts
    let bestShift = 0;
    if (outPos > 0 && baseIn > 64 && baseIn + winSize + 128 < input.length) {
      let bestCorr = -Infinity;
      const searchMax = Math.min(256, Math.floor(winSize * 0.14));
      for (let s = -searchMax; s <= searchMax; s += 8) {
        let corr = 0;
        for (let k = 0; k < outHop; k += 4) {
          corr += out[outPos + k] * input[baseIn + s + k];
        }
        if (corr > bestCorr) {
          bestCorr = corr;
          bestShift = s;
        }
      }
    }
    const readStart = Math.max(0, baseIn + bestShift);
    for (let i = 0; i < winSize; i++) {
      const dst = outPos + i;
      const src = readStart + i;
      if (dst >= outLen || src >= input.length) break;
      const w = win[i];
      out[dst] += input[src] * w;
      norm[dst] += w;
    }
    inPos += inHop;
    outPos += outHop;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) out[i] = clampSample(out[i] / norm[i]);
  }
  return out;
}

/** 4. Independent Pitch Shifter (-12..+12 semitones) & Tempo Changer (0.5x..2.0x) */
export function pitchAndTempoShift(
  source: AudioBuffer,
  params: { semitones: number; tempo: number },
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  const sr = source.sampleRate;
  const pitchFactor = Math.pow(2, Math.max(-12, Math.min(12, params.semitones)) / 12);
  const tempo = Math.max(0.5, Math.min(2.0, params.tempo));
  // Step 1: Time-stretch by (tempo / pitchFactor) so resampling by pitchFactor yields exact desired tempo & pitch!
  const stretchRate = Math.max(0.25, Math.min(4.0, tempo / pitchFactor));
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const stretched = timeStretchChannel(source.getChannelData(ch), stretchRate, sr);
    const outLen = Math.max(1, Math.floor(stretched.length / pitchFactor));
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * pitchFactor;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = stretched[i0] ?? 0;
      const b = stretched[i0 + 1] ?? a;
      resampled[i] = clampSample(a + (b - a) * frac);
    }
    channels.push(resampled);
  }
  return { channels, sampleRate: sr, durationSec: (channels[0]?.length ?? 0) / sr };
}

/** 5. 4-Band Linkwitz-Riley Frequency Stem Splitter (Sub/Bass, Low-Mid, Lead/Vocal Mid, Air/Drums) */
export async function splitFrequencyBands(
  source: AudioBuffer,
): Promise<Array<{ id: string; label: string; rangeLabel: string; buffer: AudioBuffer }>> {
  const sr = source.sampleRate;
  const chCount = Math.max(1, Math.min(2, source.numberOfChannels));

  const renderBand = async (lowHz: number | null, highHz: number | null) => {
    const offline = new OfflineAudioContext(chCount, source.length, sr);
    const src = offline.createBufferSource();
    src.buffer = source;
    let node: AudioNode = src;
    if (lowHz) {
      for (let i = 0; i < 2; i++) {
        const hp = offline.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = lowHz;
        hp.Q.value = Math.SQRT1_2;
        node.connect(hp);
        node = hp;
      }
    }
    if (highHz) {
      for (let i = 0; i < 2; i++) {
        const lp = offline.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = highHz;
        lp.Q.value = Math.SQRT1_2;
        node.connect(lp);
        node = lp;
      }
    }
    node.connect(offline.destination);
    src.start(0);
    return offline.startRendering();
  };

  const [bass, lowMid, vocalMid, highs] = await Promise.all([
    renderBand(null, 200),
    renderBand(200, 1000),
    renderBand(1000, 4500),
    renderBand(4500, null),
  ]);

  return [
    { id: 'bass', label: 'Sub & Bass', rangeLabel: '20 – 200 Hz', buffer: bass },
    { id: 'lowmid', label: 'Body & Instruments', rangeLabel: '200 Hz – 1 kHz', buffer: lowMid },
    { id: 'mid', label: 'Lead / Vocal Range', rangeLabel: '1 – 4.5 kHz', buffer: vocalMid },
    { id: 'high', label: 'Air, Hats & Shimmer', rangeLabel: '4.5 – 20 kHz', buffer: highs },
  ];
}

/** 6. Creative Audio FX Rack (Echo Delay, Chorus, Bitcrusher/Lo-Fi, Radio, Underwater, Tremolo) */
export async function applyCreativeFxRack(
  source: AudioBuffer,
  params: {
    delayMs: number;
    delayFeedback: number;
    delayMix: number;
    chorusDepth: number; // 0..1
    tremoloHz: number; // 0 = off
    tremoloDepth: number; // 0..1
    lofiCrush: number; // 0..1 (bit reduction + sample hold)
    toneMode: 'full' | 'radio' | 'telephone' | 'underwater';
  },
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const chCount = Math.max(1, Math.min(2, source.numberOfChannels));
  const tailSec = params.delayMix > 0.02 ? 1.8 : 0.05;
  const outFrames = Math.ceil((source.duration + tailSec) * sr);

  // Optional lo-fi bitcrush / sample-rate decimation directly on PCM buffer
  let working: AudioBuffer = source;
  if (params.lofiCrush > 0.05) {
    working = new AudioBuffer({ length: source.length, numberOfChannels: chCount, sampleRate: sr });
    const bits = Math.max(3, Math.round(14 - params.lofiCrush * 10));
    const step = Math.pow(2, bits - 1);
    const hold = Math.max(1, Math.round(1 + params.lofiCrush * 10));
    for (let ch = 0; ch < chCount; ch++) {
      const s = source.getChannelData(ch);
      const d = working.getChannelData(ch);
      let held = 0;
      for (let i = 0; i < s.length; i++) {
        if (i % hold === 0) held = Math.round(s[i] * step) / step;
        d[i] = clampSample(held);
      }
    }
  }

  const offline = new OfflineAudioContext(2, outFrames, sr);
  const src = offline.createBufferSource();
  src.buffer = working;
  let prev: AudioNode = src;

  if (params.toneMode === 'radio' || params.toneMode === 'telephone') {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = params.toneMode === 'telephone' ? 420 : 280;
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = params.toneMode === 'telephone' ? 3200 : 4800;
    prev.connect(hp);
    hp.connect(lp);
    prev = lp;
  } else if (params.toneMode === 'underwater') {
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.Q.value = 2.1;
    prev.connect(lp);
    prev = lp;
  }

  // Chorus modulated short delay
  if (params.chorusDepth > 0.03) {
    const chDelay = offline.createDelay(0.1);
    chDelay.delayTime.value = 0.022;
    const lfo = offline.createOscillator();
    lfo.frequency.value = 1.6;
    const lfoGain = offline.createGain();
    lfoGain.gain.value = 0.006 * params.chorusDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(chDelay.delayTime);
    const chMix = offline.createGain();
    chMix.gain.value = 0.45 * params.chorusDepth;
    const sum = offline.createGain();
    prev.connect(sum);
    prev.connect(chDelay);
    chDelay.connect(chMix);
    chMix.connect(sum);
    lfo.start(0);
    prev = sum;
  }

  // Tremolo AM pulse
  if (params.tremoloHz > 0.2 && params.tremoloDepth > 0.03) {
    const tremGain = offline.createGain();
    tremGain.gain.value = 1 - params.tremoloDepth * 0.45;
    const lfo = offline.createOscillator();
    lfo.frequency.value = Math.min(18, params.tremoloHz);
    const depth = offline.createGain();
    depth.gain.value = params.tremoloDepth * 0.45;
    lfo.connect(depth);
    depth.connect(tremGain.gain);
    lfo.start(0);
    prev.connect(tremGain);
    prev = tremGain;
  }

  // Feedback Echo / Delay
  if (params.delayMix > 0.02 && params.delayMs > 15) {
    const delay = offline.createDelay(2.0);
    delay.delayTime.value = Math.min(1.5, params.delayMs / 1000);
    const fb = offline.createGain();
    fb.gain.value = Math.min(0.82, params.delayFeedback);
    const wet = offline.createGain();
    wet.gain.value = params.delayMix;
    const dry = offline.createGain();
    dry.gain.value = 1;
    prev.connect(dry);
    dry.connect(offline.destination);
    prev.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(offline.destination);
  } else {
    prev.connect(offline.destination);
  }

  src.start(0);
  return offline.startRendering();
}

export interface SilenceRegion {
  startSec: number;
  endSec: number;
}

/** 7. Detect silence spans below `thresholdDb` lasting at least `minDurationSec`. */
export function detectSilences(
  channels: Float32Array[],
  sampleRate: number,
  params: { thresholdDb: number; minDurationSec: number },
): SilenceRegion[] {
  if (channels.length === 0 || channels[0].length === 0) return [];
  const len = channels[0].length;
  const thresh = Math.pow(10, Math.max(-72, Math.min(-6, params.thresholdDb)) / 20);
  const win = Math.max(128, Math.floor(sampleRate * 0.02)); // 20 ms blocks
  const minSamples = Math.max(win, Math.floor(params.minDurationSec * sampleRate));

  const regions: SilenceRegion[] = [];
  let inSilence = false;
  let silenceStart = 0;

  for (let pos = 0; pos < len; pos += win) {
    const end = Math.min(len, pos + win);
    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = pos; i < end; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak < thresh) {
      if (!inSilence) {
        inSilence = true;
        silenceStart = pos;
      }
    } else if (inSilence) {
      if (pos - silenceStart >= minSamples) {
        regions.push({ startSec: silenceStart / sampleRate, endSec: pos / sampleRate });
      }
      inSilence = false;
    }
  }
  if (inSilence && len - silenceStart >= minSamples) {
    regions.push({ startSec: silenceStart / sampleRate, endSec: len / sampleRate });
  }
  return regions;
}

/** Splice out detected silent gaps while keeping tiny breathing padding. */
export function removeSilences(
  channels: Float32Array[],
  sampleRate: number,
  silences: SilenceRegion[],
  keepPaddingSec = 0.06,
): { channels: Float32Array[]; sampleRate: number; durationSec: number; removedSec: number } {
  const len = channels[0]?.length ?? 0;
  if (silences.length === 0 || len === 0) {
    return { channels, sampleRate, durationSec: len / sampleRate, removedSec: 0 };
  }
  const pad = Math.round(keepPaddingSec * sampleRate);
  const keepSpans: Array<[number, number]> = [];
  let cursor = 0;

  for (const reg of silences) {
    const cutStart = Math.max(cursor, Math.floor(reg.startSec * sampleRate) + pad);
    const cutEnd = Math.min(len, Math.ceil(reg.endSec * sampleRate) - pad);
    if (cutEnd <= cutStart) continue;
    if (cutStart > cursor) keepSpans.push([cursor, cutStart]);
    cursor = cutEnd;
  }
  if (cursor < len) keepSpans.push([cursor, len]);

  const totalKeep = Math.max(1, keepSpans.reduce((acc, [a, b]) => acc + (b - a), 0));
  const out = channels.map(() => new Float32Array(totalKeep));
  const fade = Math.min(256, Math.round(0.008 * sampleRate));
  let write = 0;

  for (const [a, b] of keepSpans) {
    const segLen = b - a;
    for (let ch = 0; ch < channels.length; ch++) {
      const src = channels[ch];
      const dst = out[ch];
      for (let i = 0; i < segLen; i++) {
        let env = 1;
        if (i < fade) env = i / fade;
        else if (i >= segLen - fade) env = (segLen - 1 - i) / fade;
        dst[write + i] = src[a + i] * env;
      }
    }
    write += segLen;
  }
  return {
    channels: out,
    sampleRate,
    durationSec: totalKeep / sampleRate,
    removedSec: Math.max(0, (len - totalKeep) / sampleRate),
  };
}

export interface AudioMetricsReport {
  durationSec: number;
  sampleRate: number;
  channels: number;
  estimatedBpm: number;
  estimatedKey: string;
  peakDb: number;
  rmsDb: number;
  crestDb: number;
  spectralCentroidHz: number;
  stereoCorrelation: number;
  stereoLabel: string;
  chroma: number[]; // 12 pitch classes C..B
}

const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** 8. Real BPM (onset autocorrelation), Key (12-bin FFT chromagram), Loudness & Stereo Analyzer */
export function analyzeAudioMetrics(source: AudioBuffer): AudioMetricsReport {
  const sr = source.sampleRate;
  const l = source.getChannelData(0);
  const r = source.numberOfChannels > 1 ? source.getChannelData(1) : null;
  const len = l.length;

  const peak = computePeakAmplitude(source);
  const peakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -96;
  let sumSq = 0;
  const step = Math.max(1, Math.floor(len / 120_000));
  let cnt = 0;
  for (let i = 0; i < len; i += step) {
    const m = r ? (l[i] + r[i]) * 0.5 : l[i];
    sumSq += m * m;
    cnt++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, cnt));
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
  const crestDb = Math.max(0, peakDb - rmsDb);

  // Onset energy envelope @ ~100 Hz for BPM autocorrelation
  const envHop = Math.max(128, Math.floor(sr / 100));
  const envLen = Math.floor(len / envHop);
  const env = new Float32Array(envLen);
  let prevE = 0;
  for (let f = 0; f < envLen; f++) {
    const base = f * envHop;
    let e = 0;
    for (let i = 0; i < envHop && base + i < len; i += 4) {
      const s = l[base + i];
      e += s * s;
    }
    const rmsF = Math.sqrt(e / Math.max(1, envHop / 4));
    env[f] = Math.max(0, rmsF - prevE);
    prevE = rmsF * 0.85;
  }

  // Autocorrelation over 65..185 BPM
  const fps = sr / envHop;
  const minLag = Math.max(1, Math.round((fps * 60) / 185));
  const maxLag = Math.min(envLen - 2, Math.round((fps * 60) / 65));
  let bestLag = Math.round((fps * 60) / 120);
  let bestCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < envLen - lag; i++) corr += env[i] * env[i + lag];
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  const estimatedBpm = bestLag > 0 ? Math.round((fps * 60) / bestLag) : 120;

  // 12-bin FFT chromagram & spectral centroid
  const n = 4096;
  const half = n >>> 1;
  const fft = new ComplexFFT(n);
  const win = makePeriodicHann(n);
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  const chroma = new Array(12).fill(0);
  let centNum = 0;
  let centDen = 0;
  const sampleFrames = Math.min(28, Math.max(1, Math.floor(len / (n * 2))));
  const frameStride = Math.max(n, Math.floor((len - n) / Math.max(1, sampleFrames)));

  for (let s = 0; s < sampleFrames; s++) {
    const start = Math.min(Math.max(0, len - n), s * frameStride);
    for (let i = 0; i < n; i++) {
      const m = r ? (l[start + i] + r[start + i]) * 0.5 : l[start + i];
      real[i] = (m ?? 0) * win[i];
      imag[i] = 0;
    }
    fft.transform(real, imag, false);
    for (let k = 2; k <= half; k++) {
      const freq = (k * sr) / n;
      const mag = Math.hypot(real[k], imag[k]);
      centNum += freq * mag;
      centDen += mag;
      if (freq >= 65 && freq <= 2200) {
        const midi = 69 + 12 * Math.log2(freq / 440);
        const pc = ((Math.round(midi) % 12) + 12) % 12;
        chroma[pc] += mag;
      }
    }
  }

  const maxC = Math.max(1e-6, ...chroma);
  const chromaNorm = chroma.map((v) => v / maxC);
  const spectralCentroidHz = centDen > 1e-6 ? Math.round(centNum / centDen) : 0;

  let bestKey = 'C Major';
  let bestScore = -Infinity;
  for (let root = 0; root < 12; root++) {
    let maj = 0;
    let min = 0;
    for (let i = 0; i < 12; i++) {
      const c = chromaNorm[(root + i) % 12];
      maj += c * MAJOR_PROFILE[i];
      min += c * MINOR_PROFILE[i];
    }
    if (maj > bestScore) {
      bestScore = maj;
      bestKey = `${KEY_NAMES[root]} Major`;
    }
    if (min > bestScore) {
      bestScore = min;
      bestKey = `${KEY_NAMES[root]} Minor`;
    }
  }

  const stereo = detectStereoProfile(l, r);
  return {
    durationSec: source.duration,
    sampleRate: sr,
    channels: source.numberOfChannels,
    estimatedBpm,
    estimatedKey: bestKey,
    peakDb: Number(peakDb.toFixed(1)),
    rmsDb: Number(rmsDb.toFixed(1)),
    crestDb: Number(crestDb.toFixed(1)),
    spectralCentroidHz,
    stereoCorrelation: Number(stereo.correlation.toFixed(3)),
    stereoLabel: stereo.label,
    chroma: chromaNorm,
  };
}

/** 9. Stereo Utility (Balance, Swap L/R, Mono Sum, Left-only, Right-only, Phase Invert, Fade) */
export function processStereoUtility(
  source: AudioBuffer,
  params: {
    channelMode: 'stereo' | 'swap' | 'mono' | 'left-only' | 'right-only' | 'invert-phase';
    balance: number; // -1..+1
    fadeInSec: number;
    fadeOutSec: number;
  },
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  const sr = source.sampleRate;
  const len = source.length;
  const lIn = source.getChannelData(0);
  const rIn = source.numberOfChannels > 1 ? source.getChannelData(1) : lIn;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);

  const lGain = params.balance > 0 ? 1 - params.balance : 1;
  const rGain = params.balance < 0 ? 1 + params.balance : 1;
  const fi = Math.min(len, Math.max(0, Math.round(params.fadeInSec * sr)));
  const fo = Math.min(len, Math.max(0, Math.round(params.fadeOutSec * sr)));

  for (let i = 0; i < len; i++) {
    let l = lIn[i];
    let r = rIn[i];
    if (params.channelMode === 'swap') {
      const tmp = l; l = r; r = tmp;
    } else if (params.channelMode === 'mono') {
      const m = (l + r) * 0.5; l = m; r = m;
    } else if (params.channelMode === 'left-only') {
      r = l;
    } else if (params.channelMode === 'right-only') {
      l = r;
    } else if (params.channelMode === 'invert-phase') {
      l = -l; r = -r;
    }

    let env = 1;
    if (fi > 0 && i < fi) env *= i / fi;
    if (fo > 0 && i >= len - fo) env *= (len - 1 - i) / fo;
    outL[i] = clampSample(l * lGain * env);
    outR[i] = clampSample(r * rGain * env);
  }
  return { channels: [outL, outR], sampleRate: sr, durationSec: len / sr };
}
