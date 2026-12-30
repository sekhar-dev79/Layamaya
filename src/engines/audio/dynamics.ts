import { dbToGain, gainToDb } from '@/engines/audio/biquad';

export interface DynamicsParams {
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  attackMs: number;
  releaseMs: number;
  makeupDb: number;
  /** Anything quieter than this fades away. -90 turns the gate off. */
  gateDb: number;
  /** 0 = untouched, 1 = fully compressed. In between keeps punch (parallel compression). */
  mix: number;
}

export const DYNAMICS_PRESETS: Record<string, DynamicsParams> = {
  Voice: { thresholdDb: -22, ratio: 3.5, kneeDb: 8, attackMs: 6, releaseMs: 120, makeupDb: 5, gateDb: -52, mix: 1 },
  'Whole song': { thresholdDb: -16, ratio: 2, kneeDb: 10, attackMs: 24, releaseMs: 180, makeupDb: 2.5, gateDb: -90, mix: 1 },
  Drums: { thresholdDb: -20, ratio: 6, kneeDb: 3, attackMs: 14, releaseMs: 70, makeupDb: 6, gateDb: -60, mix: 0.6 },
  Bass: { thresholdDb: -24, ratio: 4.5, kneeDb: 6, attackMs: 10, releaseMs: 150, makeupDb: 5, gateDb: -90, mix: 1 },
  'Gate only': { thresholdDb: 0, ratio: 1, kneeDb: 0, attackMs: 2, releaseMs: 90, makeupDb: 0, gateDb: -42, mix: 1 },
};

/** Output level for a given input level, in dB. Also used to draw the curve. */
export function dynamicsCurve(inputDb: number, p: DynamicsParams): number {
  let out = inputDb;
  const over = inputDb - p.thresholdDb;
  const slope = 1 / Math.max(1, p.ratio) - 1;
  if (p.kneeDb > 0 && Math.abs(over) * 2 <= p.kneeDb) out += (slope * (over + p.kneeDb / 2) ** 2) / (2 * p.kneeDb);
  else if (over > 0) out += slope * over;
  if (p.gateDb > -89 && inputDb < p.gateDb) out -= Math.min(80, (p.gateDb - inputDb) * 4);
  return out + p.makeupDb;
}

export function processDynamics(
  channels: Float32Array[],
  sampleRate: number,
  p: DynamicsParams,
): { channels: Float32Array[]; maxReductionDb: number; averageReductionDb: number } {
  const len = channels[0]?.length ?? 0;
  const out = channels.map(() => new Float32Array(len));
  const coef = (ms: number) => Math.exp(-1 / (sampleRate * Math.max(0.0001, ms / 1000)));
  const attack = coef(p.attackMs);
  const release = coef(p.releaseMs);
  const detector = coef(3);
  const look = Math.round(sampleRate * 0.002);
  const wet = Math.max(0, Math.min(1, p.mix));
  let power = 0;
  let gain = 0;
  let maxReduction = 0;
  let sumReduction = 0;
  for (let i = 0; i < len + look; i++) {
    let peak = 0;
    if (i < len) for (const ch of channels) peak = Math.max(peak, ch[i] * ch[i]);
    power = peak > power ? peak + (power - peak) * 0.2 : peak + (power - peak) * detector;
    const level = gainToDb(Math.sqrt(power));
    const want = dynamicsCurve(level, p) - p.makeupDb - level;
    // Turning down follows the attack time. A gate opening does too, so words are not clipped
    const opening = want > gain && level > p.gateDb && gain < -20;
    gain = want + (gain - want) * (want < gain || opening ? attack : release);
    const at = i - look;
    if (at < 0) continue;
    const g = dbToGain(gain + p.makeupDb) * wet + (1 - wet);
    for (let c = 0; c < channels.length; c++) out[c][at] = channels[c][at] * g;
    if (level > -60) {
      maxReduction = Math.max(maxReduction, -gain);
      sumReduction += -gain;
    }
  }
  return { channels: out, maxReductionDb: maxReduction, averageReductionDb: sumReduction / Math.max(1, len) };
}

export interface DuckParams {
  /** How far the music drops while someone speaks */
  duckDb: number;
  /** Speech level that counts as talking */
  thresholdDb: number;
  attackMs: number;
  holdMs: number;
  releaseMs: number;
  musicDb: number;
  voiceDb: number;
  /** Music before the voice starts and after it ends */
  introSec: number;
  outroSec: number;
}

/** Lays a voice over music and pulls the music down whenever the voice is there. */
export function duckMusicUnderVoice(
  voice: Float32Array[],
  music: Float32Array[],
  sampleRate: number,
  p: DuckParams,
): { channels: Float32Array[]; gain: number[] } {
  const voiceLen = voice[0]?.length ?? 0;
  const musicLen = music[0]?.length ?? 0;
  if (!voiceLen || !musicLen) throw new Error('Add both a voice recording and a music track.');
  const intro = Math.round(p.introSec * sampleRate);
  const outro = Math.round(p.outroSec * sampleRate);
  const total = intro + voiceLen + outro;
  const out = [new Float32Array(total), new Float32Array(total)];
  const coef = (ms: number) => Math.exp(-1 / (sampleRate * Math.max(0.001, ms / 1000)));
  const attack = coef(p.attackMs);
  const release = coef(p.releaseMs);
  const envDown = coef(25);
  const threshold = dbToGain(p.thresholdDb);
  const low = dbToGain(p.duckDb);
  const musicGain = dbToGain(p.musicDb);
  const voiceGain = dbToGain(p.voiceDb);
  const hold = Math.round((p.holdMs / 1000) * sampleRate);
  // Reading slightly ahead lets the music move out of the way before the first word
  const look = Math.round(Math.min(0.25, p.attackMs / 1000) * sampleRate);
  const seam = Math.min(Math.round(sampleRate * 0.5), Math.floor(musicLen / 4));
  const loop = musicLen - seam;
  const fade = Math.min(total / 2, Math.round(sampleRate * Math.min(3, Math.max(0.05, p.outroSec || 1))));
  let env = 0;
  let held = 0;
  let gain = 1;
  const points: number[] = [];
  const every = Math.max(1, Math.floor(total / 400));
  for (let i = 0; i < total; i++) {
    const ahead = i + look - intro;
    let level = 0;
    if (ahead >= 0 && ahead < voiceLen) for (const ch of voice) level = Math.max(level, Math.abs(ch[ahead]));
    env = level > env ? level : level + (env - level) * envDown;
    held = env > threshold ? hold : Math.max(0, held - 1);
    const want = held > 0 ? low : 1;
    gain = want + (gain - want) * (want < gain ? attack : release);
    if (i % every === 0) points.push(gain);
    const pos = i < musicLen ? i : seam + ((i - seam) % loop);
    const tail = i >= total - fade ? (total - i) / fade : 1;
    const inLoop = i >= loop ? (i - loop) % loop : -1;
    for (let c = 0; c < 2; c++) {
      const src = music[Math.min(c, music.length - 1)];
      let m = src[pos] ?? 0;
      // Where the music repeats, blend its end into its start
      if (total > musicLen && inLoop >= 0 && inLoop < seam) {
        const t = inLoop / seam;
        m = src[loop + inLoop] * Math.cos((t * Math.PI) / 2) + src[inLoop] * Math.sin((t * Math.PI) / 2);
      }
      const v = i >= intro && i < intro + voiceLen ? voice[Math.min(c, voice.length - 1)][i - intro] : 0;
      out[c][i] = m * musicGain * gain * tail + v * voiceGain;
    }
  }
  return { channels: out, gain: points };
}
