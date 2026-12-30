/**
 * Pure local-first Web Audio DSP engine for Layamaya Audio Tools.
 * Runs 100% in the browser using OfflineAudioContext and typed arrays — zero uploads required.
 */

import { limitBuffer, limitPeaks } from '@/engines/audio/limiter';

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
  return limitBuffer(await offline.startRendering());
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
          // Equal-power curve: two different songs keep the same loudness while they cross
          const t = (i / overlap) * (Math.PI / 2);
          dst[startPos + i] = dst[startPos + i] * Math.cos(t) + src[i] * Math.sin(t);
        } else {
          dst[startPos + i] = src[i];
        }
      }
    }
    cursor = startPos + buf.length;
  }

  return { channels: limitPeaks(out, sr, -0.2), sampleRate: sr, durationSec: totalFrames / sr };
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
  return limitBuffer(await offline.startRendering());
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
  g.connect(offline.destination);
  node.start(0);
  const rendered = await offline.startRendering();
  // Louder without distortion: peaks are eased down instead of being chopped off
  return params.compress ? limitBuffer(rendered, -0.5) : rendered;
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
