import { computeBeatGrid } from '@/engines/analysis/beatGrid';
import { analyzeHarmony } from '@/engines/analysis/chords';
import { renderSpatial, type SpatialParams } from '@/engines/audio/spatialAudio';
import { spectralNoiseReduce, spectralVocalProcess } from '@/engines/audio/spectralDsp';
import { createStemMixerCore, floatToInt16 } from '@/engines/audio/stemMixerCore';
import { limitPeaks } from '@/engines/audio/limiter';
import { applyCharacterFx, type CharacterFxParams } from '@/engines/audio/characterFx';
import { duckMusicUnderVoice, processDynamics, type DuckParams, type DynamicsParams } from '@/engines/audio/dynamics';
import { measureLoudness, normalizeLoudness } from '@/engines/audio/loudness';
import { trackPitch, trackToNotes } from '@/engines/audio/pitchTrack';
import { repairAudio, type RepairParams } from '@/engines/audio/repair';
import { renderReverb, type ReverbParams } from '@/engines/audio/reverb';
import { computeSpectrogram } from '@/engines/audio/spectrogram';
import { generateClickTrack, generateTone, type ClickParams, type ToneParams } from '@/engines/audio/toneGenerator';
import { changeVoice, tuneVoice, type TuneParams, type VoiceParams } from '@/engines/audio/voiceShift';

/** Heavy audio work that runs in a background worker so the screen never freezes. */
export const audioJobs = {
  beatGrid: (channels: Float32Array[], sampleRate: number) => computeBeatGrid(channels, sampleRate),

  harmony: (channels: Float32Array[], sampleRate: number, beats: number[]) =>
    analyzeHarmony(channels, sampleRate, beats),

  spatial: (left: Float32Array, right: Float32Array | null, sampleRate: number, params: SpatialParams) =>
    renderSpatial(left, right, sampleRate, params),

  pitchTempo: (left: Float32Array, right: Float32Array, sampleRate: number, semitones: number, tempo: number) => {
    const core = createStemMixerCore(sampleRate);
    core.setStems([{ left: floatToInt16(left), right: floatToInt16(right) }]);
    core.set({ semitones, tempo });
    const total = Math.max(1, Math.round(left.length / Math.max(0.5, Math.min(2, tempo))));
    const outL = new Float32Array(total);
    const outR = new Float32Array(total);
    const block = 4096;
    for (let at = 0; at < total; at += block) {
      const end = Math.min(total, at + block);
      core.process(outL.subarray(at, end), outR.subarray(at, end));
    }
    return { left: outL, right: outR };
  },

  /** Instant centre-channel split for devices that cannot run the AI model. */
  quickSplit: (left: Float32Array, right: Float32Array, sampleRate: number) => {
    const music = spectralVocalProcess(left, right, sampleRate, { mode: 'karaoke', strength: 1, keepBassHz: 130 });
    const vocals = { left: new Float32Array(left.length), right: new Float32Array(left.length) };
    for (let i = 0; i < left.length; i++) {
      vocals.left[i] = left[i] - music.left[i];
      vocals.right[i] = right[i] - music.right[i];
    }
    const pcm = (l: Float32Array, r: Float32Array) => ({ left: floatToInt16(l), right: floatToInt16(r) });
    return { vocals: pcm(vocals.left, vocals.right), other: pcm(music.left, music.right) };
  },

  limit: (channels: Float32Array[], sampleRate: number, ceilingDb: number) =>
    limitPeaks(channels, sampleRate, ceilingDb),

  loudness: (channels: Float32Array[], sampleRate: number) => measureLoudness(channels, sampleRate),

  normalizeLoudness: (channels: Float32Array[], sampleRate: number, targetLufs: number, ceilingDb: number) =>
    normalizeLoudness(channels, sampleRate, targetLufs, ceilingDb),

  dynamics: (channels: Float32Array[], sampleRate: number, params: DynamicsParams) => {
    const out = processDynamics(channels, sampleRate, params);
    return { ...out, channels: limitPeaks(out.channels, sampleRate, -0.3) };
  },

  duck: (voice: Float32Array[], music: Float32Array[], sampleRate: number, params: DuckParams) => {
    const out = duckMusicUnderVoice(voice, music, sampleRate, params);
    return { ...out, channels: limitPeaks(out.channels, sampleRate, -0.5) };
  },

  repair: (channels: Float32Array[], sampleRate: number, params: RepairParams) => repairAudio(channels, sampleRate, params),

  denoise: (channels: Float32Array[], sampleRate: number, params: Parameters<typeof spectralNoiseReduce>[2]) =>
    spectralNoiseReduce(channels, sampleRate, params),

  reverb: (channels: Float32Array[], sampleRate: number, params: ReverbParams) =>
    limitPeaks(renderReverb(channels, sampleRate, params), sampleRate, -0.3),

  voice: (channels: Float32Array[], sampleRate: number, params: VoiceParams) =>
    limitPeaks(changeVoice(channels, sampleRate, params), sampleRate, -0.3),

  tune: (channels: Float32Array[], sampleRate: number, params: TuneParams) => {
    const out = tuneVoice(channels, sampleRate, params);
    return { ...out, channels: limitPeaks(out.channels, sampleRate, -0.3) };
  },

  melody: (channels: Float32Array[], sampleRate: number, minNoteSec: number) =>
    trackToNotes(trackPitch(channels, sampleRate, { minHz: 65, maxHz: 1400 }), minNoteSec),

  characterFx: (channels: Float32Array[], sampleRate: number, params: CharacterFxParams) =>
    applyCharacterFx(channels, sampleRate, params),

  spectrogram: (channels: Float32Array[], sampleRate: number, maxHz: number) =>
    computeSpectrogram(channels, sampleRate, { maxHz }),

  tone: (params: ToneParams, sampleRate: number) => generateTone(params, sampleRate),

  encode: async (channels: Float32Array[], sampleRate: number, format: 'mp3' | 'ogg', bitrateKbps: number) => {
    const { encodeCompressed } = await import('@/engines/audio/compressedEncoder');
    return encodeCompressed(channels, sampleRate, format, bitrateKbps);
  },

  clickTrack: (params: ClickParams, sampleRate: number) => generateClickTrack(params, sampleRate),
};

export type AudioJobs = typeof audioJobs;
