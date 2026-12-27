import { describe, expect, it } from 'vitest';
import {
  applyLinearGainAndFade,
  applySeamlessLoopCrossfade,
  applyVocalIsolatePair,
  applyVocalSuppressPair,
  computeCompressionPercent,
  encodeChannelsToWavBlob,
} from '@/engines/audio/audioToolsEngine';

describe('Audio Tools DSP Engine', () => {
  it('encodes valid RIFF WAVE PCM blobs for 16-bit stereo and mono', async () => {
    const sr = 8000;
    const len = 800;
    const left = new Float32Array(len).fill(0.25);
    const right = new Float32Array(len).fill(-0.25);

    const stereo = encodeChannelsToWavBlob([left, right], sr, { bitDepth: 16, mono: false });
    expect(stereo.size).toBe(44 + len * 4);
    const bytes = new Uint8Array(
      await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(stereo.slice(0, 12));
      }),
    );
    const header = String.fromCharCode(...bytes);
    expect(header.slice(0, 4)).toBe('RIFF');
    expect(header.slice(8, 12)).toBe('WAVE');

    const mono = encodeChannelsToWavBlob([left, right], sr, { bitDepth: 16, mono: true });
    expect(mono.size).toBe(44 + len * 2);

    const pcm24 = encodeChannelsToWavBlob([left], sr, { bitDepth: 24, mono: true });
    expect(pcm24.size).toBe(44 + len * 3);
  });

  it('applies linear gain and fade-in / fade-out envelopes cleanly without clipping', () => {
    const input = new Float32Array(100).fill(0.8);
    const out = applyLinearGainAndFade(input, 100, 1.5, 0.2, 0.2);
    expect(out[0]).toBe(0);
    expect(out[50]).toBeCloseTo(1, 3); // clamped cleanly from 1.2 -> 1.0
    expect(out[99]).toBeCloseTo(0, 3);
  });

  it('cancels identical center-panned vocal samples in mid/side karaoke suppression', () => {
    const centerVocal = new Float32Array([0.6, -0.5, 0.4, -0.3]);
    const suppressed = applyVocalSuppressPair(centerVocal, centerVocal, 1);
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(suppressed.left[i])).toBeLessThan(0.001);
      expect(Math.abs(suppressed.right[i])).toBeLessThan(0.001);
    }

    const hardLeft = new Float32Array([0.5, -0.5]);
    const hardRight = new Float32Array([-0.5, 0.5]);
    const kept = applyVocalSuppressPair(hardLeft, hardRight, 1);
    expect(Math.abs(kept.left[0])).toBeGreaterThan(0.5);
  });

  it('isolates center-panned vocals and creates seamless loop crossfades', () => {
    const center = new Float32Array([0.6, 0.4, -0.4, -0.6]);
    const isolated = applyVocalIsolatePair(center, center, 1);
    expect(isolated.left[0]).toBeCloseTo(0.6, 3);
    expect(isolated.right[0]).toBeCloseTo(0.6, 3);

    const sideL = new Float32Array([0.5, -0.5]);
    const sideR = new Float32Array([-0.5, 0.5]);
    const cutSides = applyVocalIsolatePair(sideL, sideR, 1);
    expect(Math.abs(cutSides.left[0])).toBeLessThan(0.001);

    const clip = new Float32Array([0, 0, 0.5, 0.5, 1, 1, 1, 1, 0.8, 0.8]);
    const looped = applySeamlessLoopCrossfade(clip, 2);
    expect(looped.length).toBe(8);
    expect(looped[0]).toBeCloseTo(0.8, 2); // tail wrapped smoothly into start!
  });

  it('computes compression savings percentage accurately', () => {
    expect(computeCompressionPercent(10_000_000, 1_500_000)).toBe(85);
    expect(computeCompressionPercent(0, 100)).toBe(0);
  });
});
