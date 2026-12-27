/**
 * Pure local-first Web Audio DSP engine for Layamaya Audio Tools.
 * Runs 100% in the browser using OfflineAudioContext and typed arrays — zero uploads required.
 */

export interface WavEncodeOptions {
  bitDepth?: 16 | 24;
  mono?: boolean;
}

export function clampSample(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

export function computePeakAmplitude(buffer: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

export function computeCompressionPercent(beforeBytes: number, afterBytes: number): number {
  if (beforeBytes <= 0) return 0;
  return Math.round(((beforeBytes - afterBytes) / beforeBytes) * 100);
}

/** Pure array helper (easy to unit-test in Node without Web Audio DOM). */
export function applyLinearGainAndFade(
  input: Float32Array,
  sampleRate: number,
  gain: number,
  fadeInSec: number,
  fadeOutSec: number,
): Float32Array {
  const out = new Float32Array(input.length);
  const fadeInSamples = Math.min(input.length, Math.max(0, Math.round(fadeInSec * sampleRate)));
  const fadeOutSamples = Math.min(input.length, Math.max(0, Math.round(fadeOutSec * sampleRate)));

  for (let i = 0; i < input.length; i++) {
    let env = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      env *= i / fadeInSamples;
    }
    if (fadeOutSamples > 0 && i >= input.length - fadeOutSamples) {
      env *= (input.length - 1 - i) / fadeOutSamples;
    }
    out[i] = clampSample(input[i] * gain * env);
  }
  return out;
}

/** Pure mid/side vocal suppression helper (L-R cancels center-panned vocals while keeping stereo width). */
export function applyVocalSuppressPair(
  left: Float32Array,
  right: Float32Array,
  strength: number, // 0..1
  guideVocal = 0, // 0..0.4 keeps faint lead vocal cue
  stereoWidth = 0.35, // 0..1 side enhancement
): { left: Float32Array; right: Float32Array } {
  const len = Math.min(left.length, right.length);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const s = Math.max(0, Math.min(1, strength));
  const midKeep = Math.max(1 - s, Math.max(0, Math.min(0.45, guideVocal)));
  const sideBoost = 1 + Math.max(0, Math.min(1, stereoWidth)) * s;
  for (let i = 0; i < len; i++) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = (left[i] - right[i]) * 0.5;
    outL[i] = clampSample(mid * midKeep + side * sideBoost);
    outR[i] = clampSample(mid * midKeep - side * sideBoost);
  }
  return { left: outL, right: outR };
}

/** Pure mid/side vocal isolation helper (keeps center-panned lead vocals, cuts side instruments). */
export function applyVocalIsolatePair(
  left: Float32Array,
  right: Float32Array,
  strength: number, // 0..1
): { left: Float32Array; right: Float32Array } {
  const len = Math.min(left.length, right.length);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const s = Math.max(0, Math.min(1, strength));
  const sideKeep = 1 - s;
  for (let i = 0; i < len; i++) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = (left[i] - right[i]) * 0.5;
    outL[i] = clampSample(mid + side * sideKeep);
    outR[i] = clampSample(mid - side * sideKeep);
  }
  return { left: outL, right: outR };
}

/** Applies a smooth crossfade wrap so the end of a clip loops seamlessly into the beginning. */
export function applySeamlessLoopCrossfade(
  input: Float32Array,
  crossfadeSamples: number,
): Float32Array {
  const len = input.length;
  const cf = Math.min(Math.floor(len * 0.35), Math.max(0, Math.floor(crossfadeSamples)));
  if (cf <= 0) return new Float32Array(input);
  const outLen = len - cf;
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    if (i < cf) {
      const t = i / cf;
      out[i] = clampSample(input[i] * t + input[outLen + i] * (1 - t));
    } else {
      out[i] = input[i];
    }
  }
  return out;
}

/** Encodes planar Float32 channel arrays into a valid RIFF WAVE Blob (16-bit or 24-bit PCM). */
export function encodeChannelsToWavBlob(
  channels: Float32Array[],
  sampleRate: number,
  options: WavEncodeOptions = {},
): Blob {
  const bitDepth = options.bitDepth ?? 16;
  const wantMono = Boolean(options.mono) || channels.length === 1;
  const outChannels = wantMono ? 1 : Math.min(2, channels.length);
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = outChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, outChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < outChannels; ch++) {
      let sample = 0;
      if (wantMono && channels.length > 1) {
        let sum = 0;
        for (let k = 0; k < channels.length; k++) sum += channels[k][i] ?? 0;
        sample = sum / channels.length;
      } else {
        sample = channels[ch]?.[i] ?? 0;
      }
      const s = clampSample(sample);
      if (bitDepth === 16) {
        view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
        offset += 2;
      } else {
        const val = s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
        view.setUint8(offset, val & 0xff);
        view.setUint8(offset + 1, (val >> 8) & 0xff);
        view.setUint8(offset + 2, (val >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return new Blob([buf], { type: 'audio/wav' });
}

export function audioBufferToWavBlob(buffer: AudioBuffer, options: WavEncodeOptions = {}): Blob {
  const chs: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    chs.push(buffer.getChannelData(c));
  }
  return encodeChannelsToWavBlob(chs, buffer.sampleRate, options);
}

export async function decodeMediaFile(file: Blob): Promise<AudioBuffer> {
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  const AudioCtx = window.AudioContext || w.webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API is not supported in this browser.');
  const ctx = new AudioCtx();
  try {
    const arr = await file.arrayBuffer();
    return await ctx.decodeAudioData(arr.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function extractBufferPeaks(buffer: AudioBuffer, points = 240): number[] {
  const len = buffer.length;
  const ch0 = buffer.getChannelData(0);
  const block = Math.max(1, Math.floor(len / points));
  const peaks: number[] = [];
  for (let i = 0; i < points; i++) {
    const start = i * block;
    let max = 0;
    for (let j = 0; j < block && start + j < len; j++) {
      const a = Math.abs(ch0[start + j]);
      if (a > max) max = a;
    }
    peaks.push(max);
  }
  return peaks;
}

/** 1. Trim + Fade In/Out + optional Gain */
export function trimAudioBuffer(
  source: AudioBuffer,
  params: { startSec: number; endSec: number; fadeInSec: number; fadeOutSec: number; gain?: number },
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  const sr = source.sampleRate;
  const start = Math.max(0, Math.min(source.duration - 0.1, params.startSec));
  const end = Math.max(start + 0.1, Math.min(source.duration, params.endSec));
  const startIdx = Math.floor(start * sr);
  const endIdx = Math.min(source.length, Math.ceil(end * sr));
  const outLen = Math.max(1, endIdx - startIdx);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const slice = source.getChannelData(ch).subarray(startIdx, endIdx);
    const processed = applyLinearGainAndFade(slice, sr, params.gain ?? 1, params.fadeInSec, params.fadeOutSec);
    channels.push(processed);
  }
  return { channels, sampleRate: sr, durationSec: outLen / sr };
}

/** 2. Multi-Track Audio Mixer (2..4 layers with independent volume, pan, start delay) */
export async function mixAudioTracks(
  inputs: Array<{ buffer: AudioBuffer; volume: number; pan: number; delaySec: number }>,
  sampleRate = 44100,
): Promise<AudioBuffer> {
  if (inputs.length === 0) throw new Error('Add at least one audio track to mix.');
  const totalSec = Math.max(
    0.5,
    ...inputs.map((t) => Math.max(0, t.delaySec) + t.buffer.duration),
  );
  const totalFrames = Math.ceil(totalSec * sampleRate);
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  for (const item of inputs) {
    const src = offline.createBufferSource();
    src.buffer = item.buffer;
    const gain = offline.createGain();
    gain.gain.value = Math.max(0, Math.min(2, item.volume));
    const pan = offline.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, item.pan));
    src.connect(gain);
    gain.connect(pan);
    pan.connect(offline.destination);
    src.start(Math.max(0, item.delaySec));
  }
  return offline.startRendering();
}

/** 3. Audio Merger / Joiner with optional Crossfade */
export function mergeAudioBuffers(
  buffers: AudioBuffer[],
  crossfadeSec = 0,
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  if (buffers.length === 0) throw new Error('Add at least two audio tracks to merge.');
  const sr = buffers[0].sampleRate;
  const maxCh = Math.min(2, Math.max(...buffers.map((b) => b.numberOfChannels)));
  const cfSamplesBase = Math.max(0, Math.round(crossfadeSec * sr));

  // Compute total output length taking overlaps into account
  let totalFrames = buffers[0].length;
  for (let i = 1; i < buffers.length; i++) {
    const overlap = Math.min(cfSamplesBase, Math.floor(buffers[i - 1].length * 0.45), Math.floor(buffers[i].length * 0.45));
    totalFrames += buffers[i].length - overlap;
  }

  const out: Float32Array[] = Array.from({ length: maxCh }, () => new Float32Array(totalFrames));
  let cursor = 0;

  for (let idx = 0; idx < buffers.length; idx++) {
    const buf = buffers[idx];
    const overlap =
      idx === 0
        ? 0
        : Math.min(cfSamplesBase, Math.floor(buffers[idx - 1].length * 0.45), Math.floor(buf.length * 0.45));
    const startPos = Math.max(0, cursor - overlap);

    for (let ch = 0; ch < maxCh; ch++) {
      const src = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
      const dst = out[ch];
      for (let i = 0; i < src.length && startPos + i < dst.length; i++) {
        if (i < overlap && overlap > 0) {
          const t = i / overlap;
          dst[startPos + i] = clampSample(dst[startPos + i] * (1 - t) + src[i] * t);
        } else {
          dst[startPos + i] = clampSample(src[i]);
        }
      }
    }
    cursor = startPos + buf.length;
  }

  return { channels: out, sampleRate: sr, durationSec: totalFrames / sr };
}

/** 4. Resample & Downmix (instant offline compression without FFmpeg) */
export async function resampleAudioBuffer(
  source: AudioBuffer,
  targetSampleRate: number,
  mono: boolean,
): Promise<AudioBuffer> {
  const outCh = mono ? 1 : Math.min(2, source.numberOfChannels);
  const outLen = Math.max(1, Math.ceil(source.duration * targetSampleRate));
  const offline = new OfflineAudioContext(outCh, outLen, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = source;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

/** Synthetic stereo concert-hall impulse response for Slowed + Reverb. */
function createReverbImpulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 1337;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (rng() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return impulse;
}

/** 5. Speed / Pitch / Slowed + Reverb / Nightcore transformer */
export async function transformSpeedAndReverb(
  source: AudioBuffer,
  params: { speed: number; reverbMix: number; warmthLowpassHz: number; tailSec?: number },
): Promise<AudioBuffer> {
  const speed = Math.max(0.5, Math.min(2.0, params.speed));
  const tail = params.reverbMix > 0.02 ? (params.tailSec ?? 2.2) : 0.05;
  const outDur = source.duration / speed + tail;
  const sr = source.sampleRate;
  const offline = new OfflineAudioContext(2, Math.ceil(outDur * sr), sr);

  const src = offline.createBufferSource();
  src.buffer = source;
  src.playbackRate.value = speed;

  const filter = offline.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.max(1200, Math.min(20000, params.warmthLowpassHz));

  const dry = offline.createGain();
  dry.gain.value = 1 - params.reverbMix * 0.45;
  const wet = offline.createGain();
  wet.gain.value = params.reverbMix * 0.75;

  const convolver = offline.createConvolver();
  convolver.buffer = createReverbImpulse(offline, 2.4, 2.2);

  src.connect(filter);
  filter.connect(dry);
  dry.connect(offline.destination);
  if (params.reverbMix > 0.02) {
    filter.connect(convolver);
    convolver.connect(wet);
    wet.connect(offline.destination);
  }

  src.start(0);
  return offline.startRendering();
}

/** 6. Volume Boost, Peak Normalize, Limiter & Reverse */
export async function boostNormalizeReverse(
  source: AudioBuffer,
  params: { gainDb: number; normalizePeak: boolean; reverse: boolean; compress: boolean },
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const chCount = source.numberOfChannels;
  const basePeak = computePeakAmplitude(source);
  const normGain = params.normalizePeak && basePeak > 0.001 ? 0.94 / basePeak : 1;
  const linearGain = normGain * Math.pow(10, params.gainDb / 20);

  const copied = new AudioBuffer({ length: source.length, numberOfChannels: chCount, sampleRate: sr });
  for (let ch = 0; ch < chCount; ch++) {
    const src = source.getChannelData(ch);
    const dst = copied.getChannelData(ch);
    if (params.reverse) {
      for (let i = 0; i < src.length; i++) dst[i] = src[src.length - 1 - i];
    } else {
      dst.set(src);
    }
  }

  const offline = new OfflineAudioContext(chCount, source.length, sr);
  const node = offline.createBufferSource();
  node.buffer = copied;
  const g = offline.createGain();
  g.gain.value = Math.min(4, linearGain);
  node.connect(g);
  if (params.compress) {
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    g.connect(comp);
    comp.connect(offline.destination);
  } else {
    g.connect(offline.destination);
  }
  node.start(0);
  return offline.startRendering();
}

import { spectralVocalProcess, type StereoProfile } from '@/engines/audio/spectralDsp';

export interface VocalKaraokeParams {
  mode: 'karaoke' | 'isolate' | 'enhance';
  algorithm?: 'auto-stft' | 'mid-side' | 'formant-mono';
  vocalSuppress: number; // 0..1
  vocalPan?: number; // -0.6..+0.6 (0 = dead center)
  keepBassHz: number; // 60..280 Hz crossover preserving kick & bass punch
  vocalHighHz?: number; // 4500..12000 Hz
  guideVocal: number; // 0..0.4 faint vocal guide bleed
  stereoWidth: number; // 0..1
  focusSharpness?: number; // 1..6
  semitones: number; // -4..+4 (shifts key & playback rate slightly)
  reverbMix: number; // 0..0.6
  bassDb: number;
  clarityDb: number;
  trebleDb: number;
}

/**
 * 7. Pro STFT Spectral Karaoke Maker (azimuth-masked frequency-domain vocal removal/isolation
 *    with automatic mono formant-dip fallback, bass preservation, guide bleed, key shift, reverb & EQ).
 */
export async function processVocalAndBass(
  source: AudioBuffer,
  params: VocalKaraokeParams,
): Promise<{ buffer: AudioBuffer; profile: StereoProfile; usedFallback: boolean }> {
  const sr = source.sampleRate;
  const rate = Math.pow(2, Math.max(-4, Math.min(4, params.semitones)) / 12);
  const tailSec = params.reverbMix > 0.02 ? 1.6 : 0.04;
  const outFrames = Math.max(1, Math.ceil((source.duration / rate + tailSec) * sr));
  const lSrc = source.getChannelData(0);
  const rSrc = source.numberOfChannels > 1 ? source.getChannelData(1) : null;

  let msL: Float32Array = lSrc;
  let msR: Float32Array = rSrc ?? lSrc;
  let profile: StereoProfile = {
    channels: source.numberOfChannels,
    midRms: 0,
    sideRms: 0,
    sideToMidRatio: 0,
    correlation: 1,
    isNearlyMono: !rSrc,
    label: rSrc ? 'Stereo' : 'Mono',
  };
  let usedFallback = false;

  if (params.mode !== 'enhance' && params.vocalSuppress > 0.01) {
    const res = spectralVocalProcess(lSrc, rSrc, sr, {
      mode: params.mode,
      algorithm: params.algorithm ?? 'auto-stft',
      strength: params.vocalSuppress,
      vocalPan: params.vocalPan ?? 0,
      keepBassHz: params.keepBassHz,
      vocalHighHz: params.vocalHighHz ?? 7500,
      guideVocal: params.guideVocal,
      stereoWidth: params.stereoWidth,
      focusSharpness: params.focusSharpness ?? 3.0,
    });
    msL = res.left;
    msR = res.right;
    profile = res.profile;
    usedFallback = res.usedFallback;
  }

  const msBuf = new AudioBuffer({ length: source.length, numberOfChannels: 2, sampleRate: sr });
  msBuf.getChannelData(0).set(msL);
  msBuf.getChannelData(1).set(msR);

  const offline = new OfflineAudioContext(2, outFrames, sr);
  const fullSrc = offline.createBufferSource();
  fullSrc.buffer = msBuf;
  fullSrc.playbackRate.value = rate;

  const bass = offline.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 120;
  bass.gain.value = params.bassDb;

  const clarity = offline.createBiquadFilter();
  clarity.type = 'peaking';
  clarity.frequency.value = 2800;
  clarity.Q.value = 1.1;
  clarity.gain.value = params.clarityDb;

  const treble = offline.createBiquadFilter();
  treble.type = 'highshelf';
  treble.frequency.value = 9500;
  treble.gain.value = params.trebleDb;

  // Mild limiter so boosted bass/widened stereo never clips
  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  fullSrc.connect(bass);
  bass.connect(clarity);
  clarity.connect(treble);

  if (params.reverbMix > 0.02) {
    const dry = offline.createGain();
    dry.gain.value = 1 - params.reverbMix * 0.25;
    const wet = offline.createGain();
    wet.gain.value = params.reverbMix * 0.45;
    const convolver = offline.createConvolver();
    convolver.buffer = createReverbImpulse(offline, 1.8, 2.8);
    treble.connect(dry);
    dry.connect(limiter);
    treble.connect(convolver);
    convolver.connect(wet);
    wet.connect(limiter);
  } else {
    treble.connect(limiter);
  }
  limiter.connect(offline.destination);

  fullSrc.start(0);
  const buffer = await offline.startRendering();
  return { buffer, profile, usedFallback };
}

/** 8. Ringtone & Seamless Loop Maker */
export function createRingtoneClip(
  source: AudioBuffer,
  params: {
    startSec: number;
    endSec: number;
    fadeInSec: number;
    fadeOutSec: number;
    seamlessLoop: boolean;
    loopCrossfadeSec: number;
  },
): { channels: Float32Array[]; sampleRate: number; durationSec: number } {
  const sr = source.sampleRate;
  const trimmed = trimAudioBuffer(source, {
    startSec: params.startSec,
    endSec: params.endSec,
    fadeInSec: params.seamlessLoop ? 0 : params.fadeInSec,
    fadeOutSec: params.seamlessLoop ? 0 : params.fadeOutSec,
    gain: 1,
  });
  if (!params.seamlessLoop || params.loopCrossfadeSec <= 0.05) {
    return trimmed;
  }
  const cfSamples = Math.round(params.loopCrossfadeSec * sr);
  const looped = trimmed.channels.map((ch) => applySeamlessLoopCrossfade(ch, cfSamples));
  return { channels: looped, sampleRate: sr, durationSec: (looped[0]?.length ?? 0) / sr };
}

/**
 * 9. True Binaural HRTF 8D / 16D Spatial Audio.
 * Collapses the song into a focused point source so the ENTIRE track orbits your head,
 * uses HRTF 3D positioning (Left -> Back -> Right -> Front + optional vertical wave),
 * applies rear-of-head pinna darkening when behind the listener, and keeps room reverb
 * focused so it never washes out the L↔R separation.
 */
export async function transformSpatial8D(
  source: AudioBuffer,
  params: {
    orbitHz: number;
    panDepth: number;
    elevation?: number; // 0 for 8D circle, 0.5..1 for 16D elevated wave
    reverbMix: number;
    bassBoostDb: number;
    distance?: number; // 1.4..4.0 meters virtual room radius
  },
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const tail = params.reverbMix > 0.02 ? 1.4 : 0.05;
  const outDur = source.duration + tail;
  const totalFrames = Math.ceil(outDur * sr);

  // Focus stereo to mono point source so the entire track physically swings around L/R HRTF ears
  const monoBuf = new AudioBuffer({ length: source.length, numberOfChannels: 1, sampleRate: sr });
  const dst = monoBuf.getChannelData(0);
  const l = source.getChannelData(0);
  const r = source.numberOfChannels > 1 ? source.getChannelData(1) : null;
  if (r) {
    for (let i = 0; i < source.length; i++) dst[i] = (l[i] + r[i]) * 0.5;
  } else {
    dst.set(l);
  }

  const offline = new OfflineAudioContext(2, totalFrames, sr);
  const src = offline.createBufferSource();
  src.buffer = monoBuf;

  const bass = offline.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 115;
  bass.gain.value = params.bassBoostDb;

  // Rear-of-head pinna darkening filter (18 kHz front -> 3.6 kHz behind listener)
  const pinnaLp = offline.createBiquadFilter();
  pinnaLp.type = 'lowpass';
  pinnaLp.Q.value = 0.65;

  const panner = offline.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 1.2;
  panner.maxDistance = 20;
  panner.rolloffFactor = 0.55;

  const orbitHz = Math.max(0.06, Math.min(0.65, params.orbitHz));
  const depth = Math.max(0.25, Math.min(1.0, params.panDepth));
  const elevation = Math.max(0, Math.min(1.0, params.elevation ?? 0));
  const radius = Math.max(1.4, Math.min(4.0, params.distance ?? 2.2));

  // Precompute silky-smooth 60 Hz AudioParam automation curves
  const curveRate = 60;
  const curveLen = Math.max(4, Math.ceil(outDur * curveRate));
  const xCurve = new Float32Array(curveLen);
  const yCurve = new Float32Array(curveLen);
  const zCurve = new Float32Array(curveLen);
  const lpCurve = new Float32Array(curveLen);

  for (let i = 0; i < curveLen; i++) {
    const t = (i / (curveLen - 1)) * outDur;
    const theta = 2 * Math.PI * orbitHz * t;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    xCurve[i] = sinT * radius * depth;
    zCurve[i] = -cosT * radius; // start front (-z), sweep right (+x), behind (+z), left (-x)
    yCurve[i] = Math.sin(theta * 2) * radius * 0.65 * elevation;
    // When source is behind listener (cosT < 0), smoothly darken highs down to ~3.8 kHz
    const backFactor = Math.max(0, -cosT);
    lpCurve[i] = 18000 - backFactor * 14200 * depth;
  }

  panner.positionX.setValueCurveAtTime(xCurve, 0, outDur);
  panner.positionY.setValueCurveAtTime(yCurve, 0, outDur);
  panner.positionZ.setValueCurveAtTime(zCurve, 0, outDur);
  pinnaLp.frequency.setValueCurveAtTime(lpCurve, 0, outDur);

  // Subtle hard-panned stereo backup blend guarantees unmistakable L/R swing even on headphones/speakers
  const hardPan = offline.createStereoPanner();
  const panCurve = new Float32Array(curveLen);
  for (let i = 0; i < curveLen; i++) {
    const t = (i / (curveLen - 1)) * outDur;
    panCurve[i] = Math.sin(2 * Math.PI * orbitHz * t) * Math.min(0.95, depth * 0.9);
  }
  hardPan.pan.setValueCurveAtTime(panCurve, 0, outDur);

  const hrtfGain = offline.createGain();
  hrtfGain.gain.value = 1.0;
  const panGain = offline.createGain();
  panGain.gain.value = 0.55;

  const masterBus = offline.createGain();
  masterBus.gain.value = 0.92;

  const dry = offline.createGain();
  dry.gain.value = 1;
  const wet = offline.createGain();
  wet.gain.value = Math.min(0.32, params.reverbMix * 0.45); // keep tight so orbit stays crystal clear!
  const convolver = offline.createConvolver();
  convolver.buffer = createReverbImpulse(offline, 1.5, 3.0);

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 8;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  src.connect(bass);
  bass.connect(pinnaLp);
  pinnaLp.connect(panner);
  panner.connect(hrtfGain);
  hrtfGain.connect(masterBus);

  pinnaLp.connect(hardPan);
  hardPan.connect(panGain);
  panGain.connect(masterBus);

  masterBus.connect(dry);
  dry.connect(limiter);

  if (params.reverbMix > 0.02) {
    masterBus.connect(convolver);
    convolver.connect(wet);
    wet.connect(limiter);
  }
  limiter.connect(offline.destination);

  src.start(0);
  return offline.startRendering();
}
