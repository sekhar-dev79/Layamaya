import { describe, expect, it } from 'vitest';
import { AUDIO_TOOL_LIST, searchAudioTools } from '@/config/audioTools';
import { camelot } from '@/engines/analysis/chords';
import { muxOggOpus, oggChecksum } from '@/engines/export/oggOpus';
import { replacePart, slicePcm, uniqueName } from '@/features/audio-tools/pcm';
import { TOOL_SPECS } from '@/features/audio-tools/registry';
import { bitrateForSize } from '@/features/audio-tools/tools/bitrate';
import { mergeParams } from '@/features/audio-tools/useToolParams';

const OWN_SCREEN = ['vocal-eq', 'stem-splitter', 'recorder', 'tuner', 'metronome', 'tags', 'batch'];

describe('Audio tools list', () => {
  it('has one working screen for every tool and no duplicates', () => {
    expect(new Set(AUDIO_TOOL_LIST.map((t) => t.id)).size).toBe(AUDIO_TOOL_LIST.length);
    for (const t of AUDIO_TOOL_LIST) expect(Boolean(TOOL_SPECS[t.id]) !== OWN_SCREEN.includes(t.id), t.id).toBe(true);
  });

  it('offers presets that only touch settings the tool has', () => {
    for (const [id, spec] of Object.entries(TOOL_SPECS)) {
      for (const preset of spec.presets ?? []) {
        for (const [key, value] of Object.entries(preset.values)) expect(typeof value, `${id} ${preset.label} ${key}`).toBe(typeof spec.defaults[key]);
      }
    }
  });

  it('finds tools by what people type', () => {
    const first = (q: string) => searchAudioTools(q)[0]?.id;
    expect(first('remove noise')).toBe('noise-reduce');
    expect(first('autotune')).toBe('pitch-correct');
    expect(first('lufs')).toBe('loudness');
    expect(first('whatsapp')).toBe('compress');
    expect(first('make a song louder')).toBe('boost');
    expect(first('id3')).toBe('tags');
    expect(first('tanpura')).toBe('tone-gen');
    expect(searchAudioTools('(xyz')).toEqual([]);
    expect(searchAudioTools('  ')).toHaveLength(AUDIO_TOOL_LIST.length);
  });
});

describe('Saved settings', () => {
  it('ignores damaged or outdated values', () => {
    const base = { gain: 3, on: true, bands: [0, 0], mode: 'a' };
    expect(mergeParams(base, null)).toEqual(base);
    expect(mergeParams(base, { gain: 'loud', on: false, bands: [1], mode: 'b', extra: 1 })).toEqual({ gain: 3, on: false, bands: [0, 0], mode: 'b' });
    expect(mergeParams(base, { gain: NaN, bands: [2, 'x'] })).toEqual(base);
    expect(mergeParams(base, { bands: [2, -2] }).bands).toEqual([2, -2]);
  });
});

describe('Changing only a part of a song', () => {
  const sampleRate = 1000;
  const song = { channels: [Float32Array.from({ length: 4000 }, () => 0.5)], sampleRate };

  it('leaves everything outside the part untouched', () => {
    const range = { start: 1, end: 2 };
    const part = slicePcm(song, range).channels.map((ch) => ch.map(() => -0.5));
    const out = replacePart(song, range, part, 1000);
    expect(out[0]).toHaveLength(4000);
    expect(out[0][999]).toBe(0.5);
    expect(out[0][1500]).toBe(-0.5);
    expect(out[0][2000]).toBe(0.5);
    // Joined without a jump
    for (let i = 1; i < 4000; i++) expect(Math.abs(out[0][i] - out[0][i - 1])).toBeLessThan(0.2);
  });

  it('makes the song longer when the part got longer, and lets tails ring on', () => {
    const slower = replacePart(song, { start: 1, end: 2 }, [new Float32Array(1500)], 1500);
    expect(slower[0]).toHaveLength(4500);
    const ringing = replacePart(song, { start: 3, end: 4 }, [new Float32Array(1600).fill(0.1)], 1000);
    expect(ringing[0]).toHaveLength(4600);
    expect(ringing[0][4500]).toBeCloseTo(0.1);
  });
});

describe('Small helpers', () => {
  it('names keys the way DJs do', () => {
    expect([camelot('C major'), camelot('A minor'), camelot('G major'), camelot('E♭ minor'), camelot('F♯ major')]).toEqual(['8B', '8A', '9B', '2A', '2B']);
    expect(camelot('')).toBe('');
  });

  it('picks a bitrate that fits the size limit', () => {
    expect(bitrateForSize(16, 240)).toBe(320);
    const kbps = bitrateForSize(10, 1200)!;
    expect((kbps * 1000 * 1200) / 8).toBeLessThan(10 * 1024 * 1024);
    expect(bitrateForSize(1, 7200)).toBeNull();
  });

  it('never gives two files the same name', () => {
    const taken = new Set<string>();
    expect(['a.mp3', 'A.mp3', 'a.mp3', 'b.mp3'].map((n) => uniqueName(n, taken))).toEqual(['a.mp3', 'A_2.mp3', 'a_3.mp3', 'b.mp3']);
  });
});

describe('Opus files', () => {
  it('writes valid Ogg pages', () => {
    expect(oggChecksum(new TextEncoder().encode('123456789'))).toBe(0x89a1897f);
    const head = Uint8Array.from([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
    const packets = Array.from({ length: 120 }, (_, i) => ({ data: new Uint8Array(200 + i * 5).fill(i), samples: 960 }));
    const pages = muxOggOpus(head, packets, 110_000);
    pages.forEach((p, i) => {
      const view = new DataView(p.buffer);
      expect(String.fromCharCode(...p.subarray(0, 4))).toBe('OggS');
      expect(view.getUint32(18, true)).toBe(i);
      const lacing = p.subarray(27, 27 + p[26]);
      expect(p.length).toBe(27 + p[26] + lacing.reduce((a, b) => a + b, 0));
      const crc = view.getUint32(22, true);
      const copy = p.slice();
      copy.fill(0, 22, 26);
      expect(oggChecksum(copy)).toBe(crc);
    });
    const last = new DataView(pages[pages.length - 1].buffer);
    expect(pages[0][5]).toBe(2);
    expect(last.getUint8(5)).toBe(4);
    expect(last.getUint32(6, true)).toBe(110_312);
  });
});
