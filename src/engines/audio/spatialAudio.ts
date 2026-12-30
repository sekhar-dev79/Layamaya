import { limitPeaks } from '@/engines/audio/limiter';

export interface SpatialParams {
  /** 8d: the whole song circles you. 16d: voice and instruments circle in opposite directions. */
  mode: '8d' | '16d';
  /** Seconds for one full circle */
  orbitSec: number;
  /** 0..1, how far the sound travels to each side */
  depth: number;
  /** 0..1 room ambience */
  room: number;
  bassBoostDb: number;
}

const HEAD_RADIUS_M = 0.0875;
const SPEED_OF_SOUND = 343;

class OnePole {
  private z = 0;
  private readonly a: number;
  constructor(hz: number, sampleRate: number) {
    this.a = 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
  }
  low(x: number): number {
    this.z += this.a * (x - this.z);
    return this.z;
  }
}

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(private readonly c: [number, number, number, number, number]) {}
  static butter(type: 'low' | 'high', hz: number, sr: number): Biquad {
    const w = (2 * Math.PI * hz) / sr;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) * Math.SQRT1_2;
    const a0 = 1 + alpha;
    const b = type === 'low' ? (1 - cos) / 2 : (1 + cos) / 2;
    const b1 = type === 'low' ? 1 - cos : -(1 + cos);
    return new Biquad([b / a0, b1 / a0, b / a0, (-2 * cos) / a0, (1 - alpha) / a0]);
  }
  run(x: number): number {
    const [b0, b1, b2, a1, a2] = this.c;
    const y = b0 * x + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function filterTwice(input: Float32Array, type: 'low' | 'high', hz: number, sr: number): Float32Array {
  const a = Biquad.butter(type, hz, sr);
  const b = Biquad.butter(type, hz, sr);
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = b.run(a.run(input[i]));
  return out;
}

/** 4-point Hermite read so a moving delay stays clean in the highs. */
function readAt(x: Float32Array, pos: number): number {
  const i = Math.floor(pos);
  if (i < 1 || i + 2 >= x.length) return i >= 0 && i < x.length ? x[i] : 0;
  const f = pos - i;
  const a = x[i - 1];
  const b = x[i];
  const c = x[i + 1];
  const d = x[i + 2];
  const c1 = (c - a) * 0.5;
  const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
  const c3 = (d - a) * 0.5 + (b - c) * 1.5;
  return ((c3 * f + c2) * f + c1) * f + b;
}

/**
 * Adds one moving source to the output using the cues ears actually rely on: arrival-time
 * difference, level difference that is stronger in the highs, and a light dulling from behind.
 * Total power stays constant around the circle, so the song never dips or pumps.
 */
function addMovingSource(
  source: Float32Array,
  outL: Float32Array,
  outR: Float32Array,
  sampleRate: number,
  angleAt: (sec: number) => number,
  depth: number,
  level: number,
): void {
  const splitL = new OnePole(900, sampleRate);
  const splitR = new OnePole(900, sampleRate);
  const maxItd = (HEAD_RADIUS_M / SPEED_OF_SOUND) * sampleRate;
  const block = 32;
  const len = source.length;
  let cur = { dl: 0, dr: 0, ll: 1, lr: 1, hl: 1, hr: 1 };
  const cues = (sec: number) => {
    const angle = angleAt(sec);
    const side = Math.sin(angle) * depth;
    const lateral = Math.asin(Math.max(-1, Math.min(1, side)));
    const itd = maxItd * (Math.abs(side) + Math.abs(lateral));
    const back = Math.max(0, -Math.cos(angle)) * depth;
    // Constant-power pan; lows bend round the head so they pan less than highs
    const pan = (amount: number): [number, number] => {
      const t = ((side * amount + 1) * Math.PI) / 4;
      return [Math.cos(t) * Math.SQRT2, Math.sin(t) * Math.SQRT2];
    };
    const [ll, lr] = pan(0.8);
    const [hl, hr] = pan(0.93);
    const air = 1 - 0.24 * back;
    return { dl: side > 0 ? itd : 0, dr: side < 0 ? itd : 0, ll, lr, hl: hl * air, hr: hr * air };
  };
  cur = cues(0);
  for (let start = 0; start < len; start += block) {
    const n = Math.min(block, len - start);
    const next = cues((start + n) / sampleRate);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const i = start + k;
      const xl = readAt(source, i - (cur.dl + (next.dl - cur.dl) * t));
      const xr = readAt(source, i - (cur.dr + (next.dr - cur.dr) * t));
      const lowL = splitL.low(xl);
      const lowR = splitR.low(xr);
      outL[i] += level * (lowL * (cur.ll + (next.ll - cur.ll) * t) + (xl - lowL) * (cur.hl + (next.hl - cur.hl) * t));
      outR[i] += level * (lowR * (cur.lr + (next.lr - cur.lr) * t) + (xr - lowR) * (cur.hr + (next.hr - cur.hr) * t));
    }
    cur = next;
  }
}

/** Small diffuse room. It stays still while the song moves, which is what makes the movement obvious. */
function addRoom(input: Float32Array, outL: Float32Array, outR: Float32Array, sampleRate: number, wet: number): void {
  const render = (out: Float32Array, combsMs: number[], allMs: number[]) => {
    const combs = combsMs.map((ms) => ({ buf: new Float32Array(Math.round((ms / 1000) * sampleRate)), i: 0, damp: 0 }));
    const alls = allMs.map((ms) => ({ buf: new Float32Array(Math.round((ms / 1000) * sampleRate)), i: 0 }));
    const hp = Biquad.butter('high', 260, sampleRate);
    const pre = Math.round(0.014 * sampleRate);
    for (let i = 0; i < out.length; i++) {
      const x = i >= pre && i - pre < input.length ? hp.run(input[i - pre]) : hp.run(0);
      let sum = 0;
      for (const c of combs) {
        const y = c.buf[c.i];
        c.damp += 0.45 * (y - c.damp);
        c.buf[c.i] = x + c.damp * 0.74;
        c.i = (c.i + 1) % c.buf.length;
        sum += y;
      }
      sum *= 0.25;
      for (const a of alls) {
        const d = a.buf[a.i];
        const y = d - 0.5 * sum;
        a.buf[a.i] = sum + 0.5 * y;
        a.i = (a.i + 1) % a.buf.length;
        sum = y;
      }
      out[i] += sum * wet;
    }
  };
  render(outL, [29.7, 37.1, 41.1, 43.7], [5.0, 1.7]);
  render(outR, [31.3, 35.9, 42.3, 45.1], [5.3, 1.9]);
}

const rmsOf = (chs: Float32Array[], len: number) => {
  let sum = 0;
  for (const c of chs) for (let i = 0; i < len; i++) sum += c[i] * c[i];
  return Math.sqrt(sum / Math.max(1, chs.length * len));
};

export function renderSpatial(
  leftIn: Float32Array,
  rightIn: Float32Array | null,
  sampleRate: number,
  params: SpatialParams,
): { left: Float32Array; right: Float32Array } {
  const len = leftIn.length;
  const right = rightIn ?? leftIn;
  const depth = Math.max(0.2, Math.min(1, params.depth));
  const period = Math.max(3, Math.min(30, params.orbitSec));
  const tail = params.room > 0.01 ? Math.round(0.9 * sampleRate) : 0;
  const outLen = len + tail;
  const outL: Float32Array = new Float32Array(outLen);
  const outR: Float32Array = new Float32Array(outLen);

  // Kick and bass stay centred: moving them sounds weak and gives no direction anyway
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) mono[i] = (leftIn[i] + right[i]) * 0.5;
  const bass = filterTwice(mono, 'low', 115, sampleRate);
  const bassGain = Math.pow(10, Math.max(-6, Math.min(9, params.bassBoostDb)) / 20);
  const topL = filterTwice(leftIn, 'high', 115, sampleRate);
  const topR = right === leftIn ? topL : filterTwice(right, 'high', 115, sampleRate);

  const orbit = (sec: number) => (2 * Math.PI * sec) / period;

  if (params.mode === '16d') {
    const mid = new Float32Array(len);
    const side = new Float32Array(len);
    let midPow = 0;
    let sidePow = 0;
    for (let i = 0; i < len; i++) {
      mid[i] = (topL[i] + topR[i]) * 0.5;
      side[i] = (topL[i] - topR[i]) * 0.5;
      midPow += mid[i] * mid[i];
      sidePow += side[i] * side[i];
    }
    let inner: Float32Array = mid;
    let outer: Float32Array = side;
    let outerLevel = 1.35;
    if (sidePow < midPow * 0.02) {
      // Mono recording: there is no side signal, so send the shimmer the other way instead
      outer = filterTwice(mid, 'high', 2600, sampleRate);
      inner = filterTwice(mid, 'low', 2600, sampleRate);
      outerLevel = 1;
    }
    addMovingSource(inner, outL, outR, sampleRate, orbit, depth, 1);
    addMovingSource(outer, outL, outR, sampleRate, (s) => Math.PI - orbit(s) * 1.5, depth, outerLevel);
  } else {
    // Two virtual speakers keep the song's own stereo image while the pair circles you
    const spread = topR === topL ? 0 : (22 * Math.PI) / 180;
    addMovingSource(topL, outL, outR, sampleRate, (s) => orbit(s) - spread, depth, 0.72);
    addMovingSource(topR, outL, outR, sampleRate, (s) => orbit(s) + spread, depth, 0.72);
  }

  for (let i = 0; i < len; i++) {
    outL[i] += bass[i] * bassGain;
    outR[i] += bass[i] * bassGain;
  }
  if (params.room > 0.01) addRoom(mono, outL, outR, sampleRate, Math.min(1, params.room) * 0.7);

  // Match the loudness of the original so an A/B comparison is fair
  const gain = Math.min(2.5, rmsOf(rightIn ? [leftIn, rightIn] : [leftIn], len) / Math.max(1e-6, rmsOf([outL, outR], len)));
  for (let i = 0; i < outLen; i++) {
    outL[i] *= gain;
    outR[i] *= gain;
  }
  const [l, r] = limitPeaks([outL, outR], sampleRate, -1);
  return { left: l, right: r };
}
