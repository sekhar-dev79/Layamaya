import { describe, expect, it } from 'vitest';
import { computeBeatGrid } from '@/engines/analysis/beatGrid';
import { analyzeHarmony, transposeName } from '@/engines/analysis/chords';
import { limitPeaks } from '@/engines/audio/limiter';
import { renderSpatial } from '@/engines/audio/spatialAudio';
import { separateSong, STEM_IDS } from '@/engines/audio/stemSeparation';
import { DEFAULT_SEQUENCE, resolveSequence } from '@/engines/composition/vizSequence';
import type { VizSequence } from '@/types';

const SR = 22050;
const level = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / (b - a));
};

function clickTrack(bpm: number, seconds: number): Float32Array {
  const out = new Float32Array(SR * seconds);
  for (let t = 0.2, n = 0; t < seconds - 0.2; t += 60 / bpm, n++) {
    const s = Math.round(t * SR);
    for (let i = 0; i < 2500; i++) out[s + i] += (n % 4 === 0 ? 0.9 : 0.5) * Math.exp(-i / 600) * Math.sin((2 * Math.PI * 70 * i) / SR);
  }
  return out;
}

describe('Beat tracking and beat-timed style changes', () => {
  it('finds the tempo and beat positions of a steady pulse', () => {
    const grid = computeBeatGrid([clickTrack(120, 16)], SR);
    expect(Math.abs(grid.bpm - 120)).toBeLessThan(2);
    for (let t = 2.2; t < 12; t += 0.5) {
      expect(Math.min(...grid.beats.map((b) => Math.abs(b - t)))).toBeLessThan(0.05);
    }
  });

  it('changes style exactly on the chosen beat and gives the same answer when scrubbing', () => {
    const grid = { bpm: 120, beats: Array.from({ length: 40 }, (_, i) => i * 0.5), downbeat: 0, accents: [4, 9] };
    const seq: VizSequence = { ...DEFAULT_SEQUENCE, items: [{ pluginId: 'a', config: {} }, { pluginId: 'b', config: {} }], every: 4 };
    expect(resolveSequence(seq, 1.9, grid).index).toBe(0);
    expect(resolveSequence(seq, 2.01, grid).index).toBe(1);
    expect(resolveSequence(seq, 4.01, grid).index).toBe(2);
    expect(resolveSequence(seq, 6.01, grid).index).toBe(0);
    expect(resolveSequence(seq, 2.01, grid).blend).toBeLessThan(0.2);
    expect(resolveSequence(seq, 3, grid)).toEqual({ index: 1, previous: 0, blend: 1 });
    expect(resolveSequence({ ...seq, trigger: 'big-hits', every: 1 }, 4.5, grid).index).toBe(1);
    expect(resolveSequence({ ...seq, enabled: false }, 5, grid).index).toBe(0);
  });

  it('never repeats a style twice in a row when shuffling', () => {
    const seq: VizSequence = {
      ...DEFAULT_SEQUENCE,
      items: ['a', 'b', 'c'].map((pluginId) => ({ pluginId, config: {} })),
      trigger: 'seconds',
      every: 1,
      order: 'shuffle',
    };
    for (let t = 30; t < 90; t++) {
      expect(resolveSequence(seq, t + 0.5, null).index).not.toBe(resolveSequence(seq, t + 1.5, null).index);
    }
  });

  it('names chords and moves them with the key', () => {
    const x = new Float32Array(SR * 8);
    [[60, 64, 67], [57, 60, 64]].forEach((notes, c) => {
      for (let i = 0; i < SR * 4; i++) {
        for (const m of notes) x[c * SR * 4 + i] += 0.1 * Math.sin((2 * Math.PI * 440 * Math.pow(2, (m - 69) / 12) * i) / SR);
      }
    });
    const { chords } = analyzeHarmony([x], SR, Array.from({ length: 16 }, (_, i) => i * 0.5));
    expect(chords[0].name).toBe('C');
    expect(chords[chords.length - 1].name).toBe('Am');
    expect(transposeName('Am', 3)).toBe('Cm');
  });
});

describe('Stem separation and spatial audio', () => {
  it('stems add back up to the original, with vocals kept apart', async () => {
    const n = 2600;
    const l = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.31) * 0.4);
    const r = Float32Array.from({ length: n }, (_, i) => Math.cos(i * 0.17) * 0.4);
    const seg = 500;
    const share = [0.1, 0.2, 0.05, 0.5, 0.05, 0.05];
    const stems = await separateSong(l, r, 'best', async (input) => {
      const out = new Float32Array(6 * 2 * seg);
      share.forEach((g, s) => input.forEach((v, i) => (out[s * 2 * seg + i] = v * g)));
      return out;
    }, () => undefined, undefined, seg);
    for (let i = 0; i < n; i += 13) {
      const sum = stems.reduce((a, s) => a + s.left[i], 0) / 32767;
      expect(Math.abs(sum - l[i])).toBeLessThan(0.001);
      expect(Math.abs(stems[STEM_IDS.indexOf('vocals')].right[i] / 32767 - r[i] * 0.5)).toBeLessThan(0.001);
    }
  });

  it('8D travels from one ear to the other without changing overall loudness', () => {
    let seed = 7;
    const noise = Float32Array.from({ length: SR * 8 }, () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 0.4;
    });
    const out = renderSpatial(noise, null, SR, { mode: '8d', orbitSec: 8, depth: 1, room: 0, bassBoostDb: 0 });
    const at = (sec: number) => {
      const from = Math.round(sec * SR);
      return 20 * Math.log10(level(out.right, from, from + SR / 2) / level(out.left, from, from + SR / 2));
    };
    expect(at(1.75)).toBeGreaterThan(6);
    expect(at(5.75)).toBeLessThan(-6);
    const total = [0, 2, 4, 6].map((s) => Math.hypot(level(out.left, s * SR, (s + 1) * SR), level(out.right, s * SR, (s + 1) * SR)));
    expect(Math.max(...total) / Math.min(...total)).toBeLessThan(1.25);
  });

  it('limits peaks and leaves quiet audio untouched', () => {
    const x = Float32Array.from({ length: 9000 }, (_, i) => (i > 6000 ? 2 : 0.2) * Math.sin(i * 0.2));
    const [y] = limitPeaks([x], SR, -1);
    expect(Math.max(...y.map(Math.abs))).toBeLessThanOrEqual(0.892);
    expect(y[1000]).toBeCloseTo(x[1000], 5);
  });
});
