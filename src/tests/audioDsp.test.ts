import { describe, expect, it } from 'vitest';
import { audioJobs } from '@/engines/audio/audioJobs';
import { audioKind, EMPTY_TAGS, readTags, writeTags } from '@/engines/audio/audioTags';
import { encodeChannelsToWavBlob } from '@/engines/audio/audioToolsEngine';
import { applyCharacterFx } from '@/engines/audio/characterFx';
import { duckMusicUnderVoice, DYNAMICS_PRESETS, dynamicsCurve, processDynamics } from '@/engines/audio/dynamics';
import { measureLoudness, normalizeLoudness, truePeak } from '@/engines/audio/loudness';
import { notesToMidi, renderNotes } from '@/engines/audio/midiFile';
import { detectPitch, freqToMidi, midiName, midiToFreq, SCALES, trackPitch, trackToNotes } from '@/engines/audio/pitchTrack';
import { repairAudio } from '@/engines/audio/repair';
import { renderReverb, REVERB_SPACES } from '@/engines/audio/reverb';
import { computeSpectrogram } from '@/engines/audio/spectrogram';
import { cutPart, planSplit } from '@/engines/audio/splitAudio';
import { generateClickTrack, generateTone } from '@/engines/audio/toneGenerator';
import { changeVoice, nearestNote, shiftVoice, tuneVoice, VOICE_PRESETS } from '@/engines/audio/voiceShift';

const SR = 44100;
const sine = (hz: number, sec: number, amp = 0.5, sr = SR, phase = 0) =>
  Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr + phase));
const rms = (d: Float32Array, from = 0, to = d.length) => {
  const [a, b] = [Math.round(from), Math.round(to)];
  let s = 0;
  for (let i = a; i < b; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
const peak = (d: Float32Array) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const finite = (chs: Float32Array[]) => chs.every((c) => c.every((v) => Number.isFinite(v)));

/** A buzzy voice: pulses at a pitch, shaped by two resonances. */
function voice(hzAt: (t: number) => number, sec: number): Float32Array {
  const out = new Float32Array(Math.round(sec * SR));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const hz = hzAt(i / SR);
    phase += hz / SR;
    for (let h = 1; h * hz < 5000; h++) {
      const f = h * hz;
      const formant = 1 / (1 + ((f - 600) / 160) ** 2) + 0.6 / (1 + ((f - 1700) / 220) ** 2) + 0.03;
      out[i] += Math.sin(2 * Math.PI * h * phase) * formant * 0.25;
    }
  }
  return out;
}

const middlePitch = (d: Float32Array) => {
  const hz = Array.from(trackPitch([d], SR).hz).filter((h) => h > 0).sort((a, b) => a - b);
  return hz[Math.floor(hz.length / 2)] ?? 0;
};

describe('Loudness', () => {
  it('matches the EBU R128 reference tone at both common sample rates', () => {
    for (const sr of [44100, 48000]) {
      const tone = sine(1000, 8, Math.pow(10, -23 / 20), sr);
      expect(measureLoudness([tone, tone], sr).integrated).toBeCloseTo(-23, 0);
      expect(Math.abs(measureLoudness([tone, tone], sr).integrated + 23)).toBeLessThan(0.1);
    }
  });

  it('ignores silence and quiet passages the way the standard asks', () => {
    const loud = sine(1000, 6, 0.1);
    const padded = new Float32Array(loud.length * 3);
    padded.set(loud, loud.length);
    expect(Math.abs(measureLoudness([padded], SR).integrated - measureLoudness([loud], SR).integrated)).toBeLessThan(0.3);
    expect(measureLoudness([new Float32Array(SR)], SR).integrated).toBe(-Infinity);
  });

  it('finds peaks that hide between samples', () => {
    const tone = sine(SR / 4, 0.2, 1, SR, Math.PI / 4);
    expect(peak(tone)).toBeLessThan(0.72);
    expect(truePeak([tone])).toBeGreaterThan(0.97);
  });

  it('hits the target without passing the ceiling', () => {
    const song = sine(220, 8, 0.12);
    for (let i = 0; i < song.length; i += SR / 2) for (let k = 0; k < 900; k++) song[i + k] += 0.8 * Math.exp(-k / 200) * Math.sin(k * 0.3);
    const out = normalizeLoudness([song, song], SR, -14, -1);
    expect(Math.abs(out.after.integrated + 14)).toBeLessThan(0.5);
    expect(out.after.truePeakDb).toBeLessThan(-0.8);
    expect(() => normalizeLoudness([new Float32Array(SR)], SR, -14, -1)).toThrow(/silent/);
  });
});

describe('Dynamics', () => {
  it('turns loud parts down, leaves quiet parts and closes the gate', () => {
    const p = { ...DYNAMICS_PRESETS.Voice, makeupDb: 0, gateDb: -50 };
    const quiet = sine(300, 1, 0.02);
    const loud = sine(300, 1, 0.8);
    const hiss = sine(300, 1, 0.0008);
    const input = new Float32Array(SR * 3);
    input.set(quiet, 0);
    input.set(loud, SR);
    input.set(hiss, SR * 2);
    const { channels, maxReductionDb } = processDynamics([input], SR, p);
    const change = (from: number) => 20 * Math.log10(rms(channels[0], from + SR / 2, from + SR) / rms(input, from + SR / 2, from + SR));
    expect(Math.abs(change(0))).toBeLessThan(1);
    expect(change(SR)).toBeLessThan(-8);
    expect(change(SR * 2)).toBeLessThan(-20);
    expect(maxReductionDb).toBeGreaterThan(8);
    expect(dynamicsCurve(-60, { ...p, gateDb: -90 })).toBeCloseTo(-60, 5);
  });

  it('dips the music only while the voice speaks, and loops short music', () => {
    const talk = new Float32Array(SR * 4);
    talk.set(sine(200, 1.5, 0.5), SR);
    const music = sine(880, 3, 0.4);
    const { channels } = duckMusicUnderVoice([talk], [music], SR, {
      duckDb: -18, thresholdDb: -36, attackMs: 80, holdMs: 200, releaseMs: 300, musicDb: 0, voiceDb: -120, introSec: 1, outroSec: 2,
    });
    expect(channels[0].length).toBe(SR * 7);
    const level = (sec: number) => rms(channels[0], sec * SR, (sec + 0.3) * SR);
    expect(level(0.5)).toBeGreaterThan(0.25);
    expect(level(2.8)).toBeLessThan(0.06);
    expect(level(4.8)).toBeGreaterThan(0.25);
    expect(channels[0][channels[0].length - 1]).toBeCloseTo(0, 2);
  });
});

describe('Repair', () => {
  it('removes clicks and leaves clean audio alone', () => {
    const clean = sine(330, 2, 0.4);
    const dirty = new Float32Array(clean);
    const spots = [9000, 25000, 41000, 60000, 77000];
    for (const s of spots) {
      dirty[s] += 0.7;
      dirty[s + 1] -= 0.5;
    }
    const error = (d: Float32Array) => spots.reduce((m, s) => Math.max(m, Math.abs(d[s] - clean[s])), 0);
    const fixed = repairAudio([dirty], SR, { removeDc: false, declick: 0.6, declip: false, clipLevel: 0.98 });
    expect(fixed.clicksFixed).toBe(spots.length);
    expect(error(fixed.channels[0])).toBeLessThan(0.03);
    expect(repairAudio([clean], SR, { removeDc: false, declick: 0.6, declip: false, clipLevel: 0.98 }).clicksFixed).toBe(0);
  });

  it('rounds off clipped peaks and removes a constant offset', () => {
    const real = sine(220, 1, 1);
    const clipped = real.map((v) => Math.max(-0.7, Math.min(0.7, v)));
    const fixed = repairAudio([clipped], SR, { removeDc: false, declick: 0, declip: true, clipLevel: 0.985 });
    expect(fixed.clippedFixed).toBeGreaterThan(400);
    const err = (d: Float32Array) => {
      const top = peak(d);
      return rms(d.map((v, i) => v / top - real[i]));
    };
    expect(err(fixed.channels[0])).toBeLessThan(err(clipped) * 0.6);
    const shifted = real.map((v) => v * 0.3 + 0.2);
    const centred = repairAudio([shifted], SR, { removeDc: true, declick: 0, declip: false, clipLevel: 1 });
    expect(centred.dcOffset).toBeCloseTo(0.2, 2);
    expect(Math.abs(centred.channels[0].reduce((a, b) => a + b, 0) / SR)).toBeLessThan(1e-3);
  });
});

describe('Reverb and character effects', () => {
  it('fades by 60 dB in roughly the time asked for, in every space', () => {
    const hit = new Float32Array(SR / 2);
    for (let i = 0; i < 400; i++) hit[i] = Math.sin(i * 0.4) * (1 - i / 400);
    for (const [name, space] of Object.entries(REVERB_SPACES)) {
      const out = renderReverb([hit], SR, { ...space, mix: 1 });
      expect(finite(out), name).toBe(true);
      expect(peak(out[0]), name).toBeLessThan(1.5);
      const at = (sec: number) => rms(out[0], Math.round(sec * SR), Math.round((sec + 0.15) * SR));
      const early = at(0.2);
      const late = at(0.2 + space.decaySec / 2);
      const fall = 20 * Math.log10(late / early);
      expect(fall, name).toBeLessThan(-18);
      expect(fall, name).toBeGreaterThan(-60);
    }
  });

  it('changes the sound but stays finite', () => {
    const input = [sine(220, 1, 0.5), sine(330, 1, 0.5)];
    for (const key of ['drive', 'phaser', 'flanger', 'wobble', 'vinyl'] as const) {
      const out = applyCharacterFx(input, SR, { drive: 0, phaser: 0, flanger: 0, wobble: 0, vinyl: 0, [key]: 1 });
      expect(finite(out), key).toBe(true);
      expect(peak(out[0]), key).toBeLessThan(2.5);
      expect(rms(out[0].map((v, i) => v - input[0][i])), key).toBeGreaterThan(0.005);
    }
  });
});

describe('Pitch', () => {
  it('reads notes to within a few cents', () => {
    for (const hz of [82.41, 220, 440, 987.77]) {
      const r = detectPitch(sine(hz, 0.2), SR, { span: 2048 });
      expect(Math.abs(1200 * Math.log2(r.hz / hz)), String(hz)).toBeLessThan(4);
    }
    expect(detectPitch(new Float32Array(9000), SR).hz).toBe(0);
    expect(midiName(69)).toBe('A4');
    expect(midiToFreq(freqToMidi(311))).toBeCloseTo(311, 5);
  });

  it('moves a voice up without moving its resonances', () => {
    const v = voice(() => 150, 1.5);
    const up = shiftVoice([v], SR, trackPitch([v], SR), () => 1.5)[0];
    expect(Math.abs(1200 * Math.log2(middlePitch(up) / 225))).toBeLessThan(25);
    const centre = (d: Float32Array) => {
      const s = computeSpectrogram([d], SR, { width: 20, height: 200, minHz: 300, maxHz: 1200 });
      const rows = Array.from({ length: 200 }, (_, r) => {
        let sum = 0;
        for (let x = 5; x < 15; x++) sum += 10 ** (s.pixels[r * 20 + x] / 60);
        return sum;
      });
      const total = rows.reduce((a, b) => a + b, 0);
      return rows.reduce((a, b, r) => a + b * r, 0) / total;
    };
    expect(Math.abs(centre(up) - centre(v))).toBeLessThan(14);
  });

  it('pulls off-key singing onto the scale', () => {
    const v = voice((t) => midiToFreq(57 + (t > 1 ? 2 : 0) + 0.38), 2);
    const out = tuneVoice([v], SR, { root: 9, scale: SCALES['Major (Shankarabharanam)'], strength: 1, speedMs: 20 });
    expect(out.beforeCents).toBeGreaterThan(30);
    expect(out.afterCents).toBeLessThan(8);
    const first = middlePitch(out.channels[0].slice(SR / 5, SR * 0.8));
    expect(Math.abs(1200 * Math.log2(first / midiToFreq(57)))).toBeLessThan(15);
    expect(nearestNote(61.2, 0, SCALES['Mohanam (Bhoopali)'])).toBe(62);
    expect(() => tuneVoice([new Float32Array(SR)], SR, { root: 0, scale: [0], strength: 1, speedMs: 0 })).toThrow(/No clear singing/);
  });

  it('every voice preset gives finite, audible sound of the same length', () => {
    const v = voice((t) => 160 + 20 * Math.sin(t * 5), 1);
    for (const [name, preset] of Object.entries(VOICE_PRESETS)) {
      const out = changeVoice([v], SR, preset);
      expect(out[0].length, name).toBe(v.length);
      expect(finite(out), name).toBe(true);
      expect(rms(out[0]) / rms(v), name).toBeGreaterThan(0.15);
      expect(rms(out[0]) / rms(v), name).toBeLessThan(8);
    }
  });

  it('writes down a melody and saves it as MIDI', () => {
    const tune = [60, 64, 67, 72];
    const line = new Float32Array(SR * 2);
    tune.forEach((m, i) => line.set(sine(midiToFreq(m), 0.42, 0.5), Math.round(i * 0.5 * SR)));
    const notes = trackToNotes(trackPitch([line], SR));
    expect(notes.map((n) => n.midi)).toEqual(tune);
    expect(notes[1].start).toBeCloseTo(0.5, 1);
    const midi = notesToMidi(notes, 120);
    expect(String.fromCharCode(...midi.slice(0, 4))).toBe('MThd');
    expect([...midi.slice(-4)]).toEqual([0, 0xff, 0x2f, 0]);
    const size = (midi[18] << 24) | (midi[19] << 16) | (midi[20] << 8) | midi[21];
    expect(size).toBe(midi.length - 22);
    expect(midi.filter((b) => b === 0x90).length).toBe(4);
    expect(peak(renderNotes(notes, 2)[0])).toBeGreaterThan(0.1);
  });
});

describe('Generators, splitting and spectrogram', () => {
  it('makes every tone at a safe level', () => {
    for (const kind of ['sine', 'triangle', 'square', 'saw', 'sweep', 'white', 'pink', 'brown', 'binaural', 'drone'] as const) {
      const out = generateTone({ kind, hz: 220, hz2: kind === 'binaural' ? 6 : 2000, seconds: 1, level: 0.5 });
      expect(out[0].length, kind).toBe(SR);
      expect(finite(out), kind).toBe(true);
      expect(peak(out[0]), kind).toBeLessThanOrEqual(1);
      expect(rms(out[0]), kind).toBeGreaterThan(0.02);
    }
  });

  it('places clicks exactly on the beat', () => {
    const [bar] = generateClickTrack({ bpm: 120, beatsPerBar: 4, subdivision: 1, sound: 'click', accent: true, bars: 2, swing: 0.5 });
    expect(bar.length).toBe(SR * 4);
    const level = (i: number) => rms(bar, i, i + 600);
    for (let b = 0; b < 8; b++) expect(level(b * (SR / 2))).toBeGreaterThan(level(b * (SR / 2) + 12000) * 20);
    expect(level(0)).toBeGreaterThan(level(SR / 2));
  });

  it('splits at silence, by length and into equal parts', () => {
    const song = new Float32Array(SR * 9);
    song.set(sine(300, 2, 0.5), 0);
    song.set(sine(400, 2, 0.5), SR * 3.5);
    song.set(sine(500, 2, 0.5), SR * 7);
    const base = { thresholdDb: -40, minGapSec: 0.8, minPartSec: 1, everySec: 4, parts: 3 };
    const parts = planSplit([song], SR, { ...base, mode: 'silence' });
    expect(parts.length).toBe(3);
    expect(parts[1].startSec).toBeCloseTo(3.45, 1);
    expect(planSplit([song], SR, { ...base, mode: 'length' }).length).toBe(3);
    expect(planSplit([song], SR, { ...base, mode: 'parts' })[2].endSec).toBeCloseTo(9, 3);
    const cut = cutPart([song], SR, parts[1]);
    expect(cut[0][0]).toBe(0);
    expect(cut[0].length / SR).toBeCloseTo(parts[1].endSec - parts[1].startSec, 2);
  });

  it('draws a tone on the right row', () => {
    const s = computeSpectrogram([sine(1000, 1)], SR, { width: 10, height: 200, minHz: 50, maxHz: 16000 });
    let best = 0;
    for (let r = 0; r < 200; r++) if (s.pixels[r * 10 + 5] > s.pixels[best * 10 + 5]) best = r;
    const hz = 16000 * Math.pow(50 / 16000, (best + 0.5) / 200);
    expect(Math.abs(hz - 1000)).toBeLessThan(40);
  });
});

describe('Song tags', () => {
  const tags = { ...EMPTY_TAGS, title: 'లయమాయ', artist: 'Chandu', album: 'Raga', year: '2026', track: '3/9', comment: 'Test · नोट' };
  const cover = { mime: 'image/png', data: new Uint8Array([137, 80, 78, 71, 1, 2, 0, 3]) };

  it('round-trips an MP3 and keeps the sound untouched', () => {
    const sound = new Uint8Array(4000).map((_, i) => (i * 7) & 255);
    sound.set([0xff, 0xfb, 0x90, 0x00]);
    const first = writeTags(sound, { ...tags, title: 'Old' }, cover);
    const again = writeTags(first, tags, cover);
    expect(readTags(again).tags).toEqual(tags);
    expect([...readTags(again).cover!.data]).toEqual([...cover.data]);
    expect(again.length).toBeLessThan(sound.length + 1400);
    expect([...again.slice(-sound.length)]).toEqual([...sound]);
    expect(audioKind(again)).toBe('mp3');
  });

  it('round-trips a WAV and leaves it playable', async () => {
    const wav = await new Promise<Uint8Array>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.readAsArrayBuffer(encodeChannelsToWavBlob([sine(440, 0.1)], SR));
    });
    const tagged = writeTags(writeTags(wav, tags, cover), tags, null);
    expect(readTags(tagged).tags).toEqual(tags);
    expect(readTags(tagged).cover).toBeNull();
    expect([...tagged.slice(12, 200)]).toEqual([...wav.slice(12, 200)]);
    expect(new DataView(tagged.buffer).getUint32(4, true)).toBe(tagged.length - 8);
    expect(() => writeTags(new Uint8Array(64), tags)).toThrow(/MP3 and WAV/);
  });
});

it('worker jobs return the shapes the tools expect', () => {
  const v = voice(() => 180, 1);
  expect(audioJobs.reverb([v], SR, REVERB_SPACES['Vocal plate']).length).toBe(2);
  expect(audioJobs.dynamics([v], SR, DYNAMICS_PRESETS.Voice).channels[0].length).toBe(v.length);
  expect(audioJobs.melody([v], SR, 0.1).length).toBe(1);
  expect(audioJobs.spectrogram([v], SR, 16000).pixels.length).toBeGreaterThan(1000);
});
