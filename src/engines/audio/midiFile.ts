import type { MelodyNote } from '@/engines/audio/pitchTrack';

/** Writes a one-track Standard MIDI File that any music app can open. */
export function notesToMidi(notes: MelodyNote[], bpm = 120, program = 0): Uint8Array {
  const ppq = 480;
  const ticks = (sec: number) => Math.max(0, Math.round(sec * (bpm / 60) * ppq));
  const events = notes
    .flatMap((n) => {
      const on = ticks(n.start);
      const off = Math.max(on + 1, ticks(n.end));
      const pitch = Math.max(0, Math.min(127, Math.round(n.midi)));
      const vel = Math.max(20, Math.min(127, Math.round(35 + n.velocity * 85)));
      return [
        { at: on, order: 1, bytes: [0x90, pitch, vel] },
        { at: off, order: 0, bytes: [0x80, pitch, 0] },
      ];
    })
    .sort((a, b) => a.at - b.at || a.order - b.order);

  const varLen = (value: number) => {
    const out = [value & 0x7f];
    for (let v = value >> 7; v > 0; v >>= 7) out.unshift((v & 0x7f) | 0x80);
    return out;
  };
  const us = Math.round(60_000_000 / bpm);
  const track: number[] = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xc0, program & 127];
  let last = 0;
  for (const e of events) {
    track.push(...varLen(e.at - last), ...e.bytes);
    last = e.at;
  }
  track.push(0, 0xff, 0x2f, 0);
  const size = track.length;
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, ppq >> 8, ppq & 255,
    0x4d, 0x54, 0x72, 0x6b, (size >>> 24) & 255, (size >> 16) & 255, (size >> 8) & 255, size & 255,
    ...track,
  ]);
}

/** A plain piano-like preview, so a melody can be checked by ear before saving. */
export function renderNotes(notes: MelodyNote[], seconds: number, sampleRate = 44100): Float32Array[] {
  const out = new Float32Array(Math.max(1, Math.round((seconds + 0.6) * sampleRate)));
  for (const n of notes) {
    const hz = 440 * Math.pow(2, (n.midi - 69) / 12);
    const from = Math.round(n.start * sampleRate);
    const held = n.end - n.start;
    const len = Math.round((held + 0.35) * sampleRate);
    for (let i = 0; i < len && from + i < out.length; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * 2.4) * (t > held ? Math.exp(-(t - held) * 16) : 1);
      const w = 2 * Math.PI * hz * t;
      out[from + i] += (Math.sin(w) + 0.45 * Math.sin(2 * w) * Math.exp(-t * 3) + 0.2 * Math.sin(3 * w) * Math.exp(-t * 6)) * env * n.velocity * 0.4;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]);
  return [out];
}
