import { computeBeatGrid } from '@/engines/analysis/beatGrid';
import { analyzeHarmony } from '@/engines/analysis/chords';
import { renderSpatial, type SpatialParams } from '@/engines/audio/spatialAudio';
import { spectralVocalProcess } from '@/engines/audio/spectralDsp';
import { createStemMixerCore, floatToInt16 } from '@/engines/audio/stemMixerCore';
import { limitPeaks } from '@/engines/audio/limiter';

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
};

export type AudioJobs = typeof audioJobs;
