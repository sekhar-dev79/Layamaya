export type ToneKind = 'sine' | 'triangle' | 'square' | 'saw' | 'sweep' | 'white' | 'pink' | 'brown' | 'binaural' | 'drone';

export interface ToneParams {
  kind: ToneKind;
  hz: number;
  /** End of a sweep, or the beat between the ears for binaural tones */
  hz2: number;
  seconds: number;
  /** 0..1 */
  level: number;
}

/** Band-limited edges, so square and saw waves do not whistle. */
function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

export function generateTone(p: ToneParams, sampleRate = 44100): Float32Array[] {
  const len = Math.max(1, Math.round(Math.min(3600, p.seconds) * sampleRate));
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const nyquist = sampleRate * 0.48;
  const hz = Math.max(1, Math.min(nyquist, p.hz));
  let seed = 48271;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 1073741823.5 - 1;
  };
  const noise = p.kind === 'white' || p.kind === 'pink' || p.kind === 'brown';
  if (noise) {
    for (const ch of [left, right]) {
      const b = new Float32Array(7);
      let walk = 0;
      for (let i = 0; i < len; i++) {
        const w = random();
        if (p.kind === 'white') ch[i] = w * 0.7;
        else if (p.kind === 'brown') {
          walk = (walk + 0.02 * w) / 1.02;
          ch[i] = walk * 3.2;
        } else {
          b[0] = 0.99886 * b[0] + w * 0.0555179;
          b[1] = 0.99332 * b[1] + w * 0.0750759;
          b[2] = 0.969 * b[2] + w * 0.153852;
          b[3] = 0.8665 * b[3] + w * 0.3104856;
          b[4] = 0.55 * b[4] + w * 0.5329522;
          b[5] = -0.7616 * b[5] - w * 0.016898;
          ch[i] = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11;
          b[6] = w * 0.115926;
        }
      }
    }
  } else if (p.kind === 'drone') {
    // Four strings of a tanpura: Pa, high Sa, high Sa, low Sa, each plucked in turn
    const strings = [[hz * 1.5, 0], [hz * 2, 1.05], [hz * 2.004, 2.1], [hz, 3.15]];
    const cycle = 4.2;
    for (const [note, offset] of strings) {
      const pan = 0.35 + 0.3 * (offset / 3.15);
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const since = (t - offset + cycle * 2) % cycle;
        const older = since + cycle;
        const env = (x: number) => (1 - Math.exp(-x * 30)) * Math.exp(-x * 0.55);
        const loud = t < offset ? 0 : env(since) + env(older);
        if (loud < 1e-4) continue;
        let v = 0;
        for (let h = 1; h <= 12 && note * h < nyquist; h++) {
          // The curved bridge makes harmonics bloom one after another
          const bloom = Math.exp(-(((h - 1.5 - since * 3.2) / 3.2) ** 2));
          v += Math.sin(2 * Math.PI * note * h * t + h * 0.7) * (0.35 / h + bloom * 0.24);
        }
        left[i] += v * loud * (1 - pan) * 0.5;
        right[i] += v * loud * pan * 0.5;
      }
    }
  } else {
    let phase = 0;
    let phaseR = 0;
    let tri = 0;
    const end = Math.max(1, Math.min(nyquist, p.hz2));
    for (let i = 0; i < len; i++) {
      const f = p.kind === 'sweep' ? hz * Math.pow(end / hz, i / len) : hz;
      const dt = f / sampleRate;
      phase = (phase + dt) % 1;
      let v = Math.sin(2 * Math.PI * phase);
      if (p.kind === 'saw') v = 2 * phase - 1 - polyBlep(phase, dt);
      else if (p.kind === 'square' || p.kind === 'triangle') {
        v = (phase < 0.5 ? 1 : -1) + polyBlep(phase, dt) - polyBlep((phase + 0.5) % 1, dt);
        if (p.kind === 'triangle') {
          tri = dt * v + (1 - dt) * tri;
          v = tri * 4;
        }
      }
      if (p.kind === 'binaural') {
        phaseR = (phaseR + (hz + p.hz2) / sampleRate) % 1;
        right[i] = Math.sin(2 * Math.PI * phaseR);
      } else right[i] = v;
      left[i] = v;
    }
  }
  const edge = Math.min(Math.floor(len / 2), Math.round(sampleRate * (noise || p.kind === 'drone' ? 0.25 : 0.01)));
  for (const ch of [left, right]) {
    for (let i = 0; i < len; i++) {
      const fade = i < edge ? i / edge : i >= len - edge ? (len - 1 - i) / edge : 1;
      ch[i] = Math.max(-1, Math.min(1, ch[i] * p.level * fade));
    }
  }
  return [left, right];
}

export type ClickSound = 'click' | 'woodblock' | 'beep' | 'tabla';

export interface ClickParams {
  bpm: number;
  beatsPerBar: number;
  /** Extra clicks inside each beat: 1, 2, 3 or 4 */
  subdivision: number;
  sound: ClickSound;
  accent: boolean;
  bars: number;
  /** 0.5 is straight. Higher pushes every second subdivision later. */
  swing: number;
  /** One entry per beat of the bar, for talas and odd meters. Replaces `accent` */
  levels?: BeatLevel[];
}

export type BeatLevel = 'strong' | 'normal' | 'off';

/** rank 0 is the accent, 1 a normal beat, 2 a subdivision */
export function clickSample(sound: ClickSound, rank: 0 | 1 | 2, sampleRate: number): Float32Array {
  const len = Math.round(sampleRate * (sound === 'tabla' ? 0.28 : 0.09));
  const out = new Float32Array(len);
  const loud = [0.95, 0.62, 0.3][rank];
  let seed = 7;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    let v: number;
    if (sound === 'beep') v = Math.sin(2 * Math.PI * [1760, 1175, 880][rank] * t) * Math.exp(-t * 55);
    else if (sound === 'woodblock') {
      const f = [1150, 850, 700][rank];
      v = (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 2.42 * t)) * 0.75 * Math.exp(-t * 75);
    } else if (sound === 'tabla') {
      const f = rank === 0 ? 92 + 70 * Math.exp(-t * 14) : rank === 1 ? 310 : 420;
      v = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.01 * t)) * 0.8 * Math.exp(-t * (rank === 0 ? 11 : 24));
    } else {
      seed = (seed * 16807) % 2147483647;
      v = (seed / 1073741823.5 - 1) * Math.exp(-t * 420) * 0.7 + Math.sin(2 * Math.PI * [2400, 1700, 1300][rank] * t) * Math.exp(-t * 130);
    }
    out[i] = v * loud * Math.min(1, i / 12);
  }
  return out;
}

/** Sample-accurate metronome bars. One bar loops for practice, many bars make a click track. */
export function generateClickTrack(p: ClickParams, sampleRate = 44100): Float32Array[] {
  const beat = 60 / Math.max(20, Math.min(400, p.bpm));
  const total = Math.max(1, Math.round(beat * p.beatsPerBar * p.bars * sampleRate));
  const out = new Float32Array(total);
  const samples = ([0, 1, 2] as const).map((r) => clickSample(p.sound, r, sampleRate));
  for (let b = 0; b < p.beatsPerBar * p.bars; b++) {
    for (let s = 0; s < p.subdivision; s++) {
      const late = p.subdivision % 2 === 0 && s % 2 === 1 ? (p.swing - 0.5) * (2 / p.subdivision) : 0;
      const at = Math.round((b + s / p.subdivision + late) * beat * sampleRate);
      const level = p.levels?.[b % p.beatsPerBar] ?? (p.accent && b % p.beatsPerBar === 0 ? 'strong' : 'normal');
      if (level === 'off' && s === 0) continue;
      const rank = s > 0 ? 2 : level === 'strong' ? 0 : 1;
      const src = samples[rank];
      for (let i = 0; i < src.length; i++) out[(at + i) % total] += src[i];
    }
  }
  for (let i = 0; i < total; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
  return [out];
}
