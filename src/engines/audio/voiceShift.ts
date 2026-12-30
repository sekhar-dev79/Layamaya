import { makeBiquad, runBiquad, toMono } from '@/engines/audio/biquad';
import { freqToMidi, trackPitch, type PitchTrack } from '@/engines/audio/pitchTrack';

/**
 * Pitch-synchronous overlap-add. Cuts the voice into single vocal-cord pulses and lays them
 * down closer together or further apart, so pitch moves while the character of the voice stays.
 * `ratioAt` gives the pitch change at a time, `formant` scales the size of the "throat".
 */
export function shiftVoice(
  channels: Float32Array[],
  sampleRate: number,
  track: PitchTrack,
  ratioAt: (sec: number, hz: number) => number,
  formant = 1,
): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const mono = toMono(channels);
  const at = (sample: number) => track.hz[Math.min(track.hz.length - 1, Math.max(0, Math.round(sample / sampleRate / track.hop)))] ?? 0;
  const plain = Math.round(sampleRate * 0.008);

  // One mark per pulse, placed on the strongest nearby peak while a note is sounding
  const marks: number[] = [];
  const periods: number[] = [];
  const voiced: boolean[] = [];
  let pos = 0;
  while (pos < len) {
    const hz = at(pos);
    const period = hz > 0 ? Math.round(sampleRate / hz) : plain;
    let mark = pos;
    if (hz > 0) {
      const reach = Math.round(period * (voiced[voiced.length - 1] ? 0.18 : 0.5));
      let best = -Infinity;
      for (let i = Math.max(0, pos - reach); i <= Math.min(len - 1, pos + reach); i++) {
        if (mono[i] > best) {
          best = mono[i];
          mark = i;
        }
      }
      if (marks.length && mark <= marks[marks.length - 1]) mark = pos;
    }
    marks.push(mark);
    periods.push(period);
    voiced.push(hz > 0);
    pos = mark + period;
  }

  const out = channels.map(() => new Float32Array(len));
  const weight = new Float32Array(len);
  const steady = new Uint8Array(len);
  let k = 0;
  let write = 0;
  while (write < len && marks.length) {
    while (k + 1 < marks.length && Math.abs(marks[k + 1] - write) <= Math.abs(marks[k] - write)) k++;
    const period = periods[k];
    const ratio = voiced[k] ? Math.max(0.25, Math.min(4, ratioAt(marks[k] / sampleRate, at(marks[k])))) : 1;
    const f = voiced[k] || formant < 1 ? formant : 1;
    // A smaller throat reads the pulse faster, so it is over sooner
    const half = Math.max(8, Math.round(period / Math.max(1, f)));
    const centre = Math.round(write);
    for (let j = -half; j < half; j++) {
      const o = centre + j;
      if (o < 0 || o >= len) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / half);
      const src = marks[k] + j * f;
      const i0 = Math.floor(src);
      if (i0 < 0 || i0 + 1 >= len) continue;
      const frac = src - i0;
      for (let c = 0; c < channels.length; c++) out[c][o] += (channels[c][i0] * (1 - frac) + channels[c][i0 + 1] * frac) * w;
      weight[o] += w;
      if (Math.abs(ratio - 1) < 0.002) steady[o] = 1;
    }
    write += period / ratio;
  }
  for (const ch of out) for (let i = 0; i < len; i++) if (weight[i] > 1 || (steady[i] && weight[i] > 0.2)) ch[i] /= weight[i];
  return out;
}

export interface TuneParams {
  /** 0..11, C to B */
  root: number;
  scale: number[];
  /** 0..1 */
  strength: number;
  /** 0 snaps instantly (the robotic pop sound), 200 is gentle */
  speedMs: number;
}

export interface TuneReport {
  channels: Float32Array[];
  /** Average distance from the nearest allowed note, in cents */
  beforeCents: number;
  afterCents: number;
  /** For drawing: sung pitch and corrected pitch in MIDI notes, NaN where silent */
  sung: number[];
  tuned: number[];
  hop: number;
}

export function nearestNote(midi: number, root: number, scale: number[]): number {
  let best = Math.round(midi);
  let gap = Infinity;
  for (let n = Math.floor(midi) - 7; n <= Math.ceil(midi) + 7; n++) {
    if (!scale.includes((((n - root) % 12) + 12) % 12)) continue;
    if (Math.abs(n - midi) < gap) {
      gap = Math.abs(n - midi);
      best = n;
    }
  }
  return best;
}

export function tuneVoice(channels: Float32Array[], sampleRate: number, p: TuneParams): TuneReport {
  const track = trackPitch(channels, sampleRate, { minHz: 70, maxHz: 1000 });
  const sung = Array.from(track.hz, (h) => (h > 0 ? freqToMidi(h) : NaN));
  if (!sung.some((v) => !Number.isNaN(v))) throw new Error('No clear singing found. This tool needs one voice without instruments behind it.');
  const shift = new Float32Array(sung.length);
  const follow = p.speedMs <= 1 ? 0 : Math.exp(-(track.hop * 1000) / p.speedMs);
  let note = NaN;
  let offset = 0;
  let before = 0;
  let after = 0;
  let count = 0;
  sung.forEach((midi, i) => {
    if (Number.isNaN(midi)) {
      note = NaN;
      return;
    }
    const near = nearestNote(midi, p.root, p.scale);
    // Stay on the current note until the voice is clearly closer to another one
    if (Number.isNaN(note)) {
      note = near;
      offset = note - midi;
    } else if (near !== note && Math.abs(midi - near) + 0.15 < Math.abs(midi - note)) note = near;
    const want = note - midi;
    offset = want + (offset - want) * follow;
    shift[i] = offset * p.strength;
    before += Math.abs(near - midi);
    after += Math.abs(nearestNote(midi + shift[i], p.root, p.scale) - midi - shift[i]);
    count++;
  });
  const out = shiftVoice(channels, sampleRate, track, (sec) => Math.pow(2, shift[Math.min(shift.length - 1, Math.round(sec / track.hop))] / 12));
  return {
    channels: out,
    beforeCents: (before / count) * 100,
    afterCents: (after / count) * 100,
    sung,
    tuned: sung.map((v, i) => v + shift[i]),
    hop: track.hop,
  };
}

export interface VoiceParams {
  semitones: number;
  /** 0.6 = giant, 1 = natural, 1.6 = tiny */
  formant: number;
  robot: number;
  ringHz: number;
  ringMix: number;
  drive: number;
  /** Wobble depth in semitones, 0..2 */
  wobble: number;
  breath: number;
  tone: 'full' | 'phone' | 'megaphone' | 'muffled';
  echo: number;
}

const NATURAL: VoiceParams = {
  semitones: 0, formant: 1, robot: 0, ringHz: 60, ringMix: 0, drive: 0, wobble: 0, breath: 0, tone: 'full', echo: 0,
};

export const VOICE_PRESETS: Record<string, VoiceParams> = {
  Deep: { ...NATURAL, semitones: -5, formant: 0.84 },
  Bright: { ...NATURAL, semitones: 5, formant: 1.17 },
  Giant: { ...NATURAL, semitones: -9, formant: 0.68, echo: 0.25 },
  Tiny: { ...NATURAL, semitones: 11, formant: 1.5 },
  Robot: { ...NATURAL, robot: 1, drive: 0.15 },
  Alien: { ...NATURAL, semitones: 3, formant: 1.25, ringHz: 130, ringMix: 0.6, wobble: 0.8 },
  Whisper: { ...NATURAL, breath: 1 },
  Megaphone: { ...NATURAL, tone: 'megaphone', drive: 0.7 },
  'Phone call': { ...NATURAL, tone: 'phone', drive: 0.15 },
  Ghost: { ...NATURAL, semitones: -2, formant: 1.1, breath: 0.45, wobble: 1.2, echo: 0.6 },
};

export function changeVoice(channels: Float32Array[], sampleRate: number, p: VoiceParams): Float32Array[] {
  const track = trackPitch(channels, sampleRate, { minHz: 70, maxHz: 900 });
  const base = Math.pow(2, p.semitones / 12);
  const voicedHz = Array.from(track.hz).filter((h) => h > 0).sort((a, b) => a - b);
  const middle = voicedHz[Math.floor(voicedHz.length / 2)] ?? 140;
  const needsShift = p.robot > 0.01 || Math.abs(p.semitones) > 0.01 || Math.abs(p.formant - 1) > 0.01 || p.wobble > 0.01;
  let out = needsShift
    ? shiftVoice(
        channels,
        sampleRate,
        track,
        (sec, hz) => {
          const wobble = Math.pow(2, (Math.sin(2 * Math.PI * 5.4 * sec) * p.wobble) / 12);
          // A robot speaks on one note, so the melody of the sentence is flattened out
          const flat = hz > 0 ? Math.pow(middle / hz, p.robot) : 1;
          return base * flat * wobble;
        },
        p.formant,
      )
    : channels.map((ch) => new Float32Array(ch));

  if (p.breath > 0.01) {
    let seed = 9173;
    out = out.map((ch) => {
      // Noise shaped by three bands of the voice keeps the words and drops the note
      const noise = new Float32Array(ch.length);
      for (let i = 0; i < noise.length; i++) {
        seed = (seed * 16807) % 2147483647;
        noise[i] = seed / 1073741823.5 - 1;
      }
      const mix = new Float32Array(ch.length);
      for (const [hz, q, gain] of [[600, 1.1, 3], [1700, 1.4, 5.5], [3400, 1.4, 8], [6500, 1.2, 9]] as const) {
        const f = makeBiquad('bandpass', sampleRate, hz, q);
        const voice = runBiquad(ch, f);
        const air = runBiquad(noise, f);
        const fall = Math.exp(-1 / (sampleRate * 0.012));
        let env = 0;
        for (let i = 0; i < ch.length; i++) {
          const a = Math.abs(voice[i]);
          env = a > env ? a + (env - a) * 0.9 : a + (env - a) * fall;
          mix[i] += air[i] * env * gain;
        }
      }
      return ch.map((v, i) => v * (1 - p.breath) + mix[i] * p.breath);
    });
  }
  if (p.tone !== 'full') {
    const [low, high] = p.tone === 'phone' ? [320, 3300] : p.tone === 'megaphone' ? [520, 4200] : [60, 850];
    for (const ch of out) {
      for (let pass = 0; pass < 2; pass++) {
        runBiquad(ch, makeBiquad('highpass', sampleRate, low), ch);
        runBiquad(ch, makeBiquad('lowpass', sampleRate, high), ch);
      }
      if (p.tone === 'megaphone') runBiquad(ch, makeBiquad('peaking', sampleRate, 1500, 1.2, 8), ch);
    }
  }
  const drive = 1 + p.drive * 14;
  const echoAt = Math.round(sampleRate * 0.23);
  for (const ch of out) {
    for (let i = 0; i < ch.length; i++) {
      let v = ch[i];
      if (p.ringMix > 0.01) v *= 1 - p.ringMix + p.ringMix * Math.sin((2 * Math.PI * p.ringHz * i) / sampleRate) * 1.4;
      if (p.drive > 0.01) v = Math.tanh(v * drive) / Math.tanh(drive * 0.6);
      if (p.echo > 0.01 && i >= echoAt) v += ch[i - echoAt] * p.echo * 0.55;
      ch[i] = v;
    }
  }
  return out;
}
