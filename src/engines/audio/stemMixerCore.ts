export interface StemPcm {
  left: Int16Array;
  right: Int16Array;
}

export interface MixerState {
  gains?: number[];
  pans?: number[];
  tempo?: number;
  semitones?: number;
  clickLevel?: number;
  loop?: { start: number; end: number } | null;
}

export interface StemMixerCore {
  setStems(stems: StemPcm[]): void;
  setClicks(seconds: number[], accentEvery: number): void;
  set(state: MixerState): void;
  seek(seconds: number): void;
  /** Fills both outputs. Returns false once the song has ended. */
  process(outL: Float32Array, outR: Float32Array): boolean;
  position(): number;
  levels(): number[];
}

/**
 * Mixes separated stems and changes tempo and key independently, in real time.
 *
 * IMPORTANT: this function is also turned into source text and loaded inside an
 * AudioWorklet (see stemPlayer.ts), so it must not use anything defined outside its body.
 */
export function createStemMixerCore(sampleRate: number): StemMixerCore {
  const FRAME = 2048;
  const HOP = 1024;
  const SEARCH = 512;
  let stems: StemPcm[] = [];
  let length = 0;
  let gains: number[] = [];
  let target: number[] = [];
  let pans: number[] = [];
  let tempo = 1;
  let pitch = 1;
  let clickLevel = 0;
  let clicks: number[] = [];
  let accentEvery = 4;
  let nextClick = 0;
  let clickAge = 1e9;
  let clickAccent = false;
  let loop: { start: number; end: number } | null = null;
  let playhead = 0; // samples in the song, matching what is being heard
  let level: number[] = [];

  const win = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / FRAME));

  // Stretch stage
  let ideal = 0;
  let lastStart = 0;
  let primed = false;
  const tailL = new Float32Array(HOP);
  const tailR = new Float32Array(HOP);
  const regionLen = FRAME + SEARCH * 2;
  const regL = new Float32Array(regionLen);
  const regR = new Float32Array(regionLen);
  const refL = new Float32Array(HOP);
  const refR = new Float32Array(HOP);

  // Resample stage
  const CAP = 16384;
  const fifoL = new Float32Array(CAP);
  const fifoR = new Float32Array(CAP);
  let fifoLen = 0;
  let readPos = 1;
  const lp = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];

  const mix = (dstL: Float32Array, dstR: Float32Array, start: number, count: number, measure: boolean) => {
    for (let i = 0; i < count; i++) {
      dstL[i] = 0;
      dstR[i] = 0;
    }
    const from = Math.max(0, -start);
    const to = Math.min(count, length - start);
    for (let s = 0; s < stems.length; s++) {
      const g = gains[s] || 0;
      if (g < 1e-4) {
        if (measure) level[s] = (level[s] || 0) * 0.8;
        continue;
      }
      const p = pans[s] || 0;
      const gl = (g * (p > 0 ? 1 - p : 1)) / 32768;
      const gr = (g * (p < 0 ? 1 + p : 1)) / 32768;
      const l = stems[s].left;
      const r = stems[s].right;
      let peak = 0;
      for (let i = from; i < to; i++) {
        const a = l[start + i] * gl;
        const b = r[start + i] * gr;
        dstL[i] += a;
        dstR[i] += b;
        if (a > peak) peak = a;
      }
      if (measure) level[s] = Math.max(peak, (level[s] || 0) * 0.86);
    }
  };

  const glide = () => {
    for (let s = 0; s < target.length; s++) {
      const cur = gains[s] || 0;
      const diff = target[s] - cur;
      gains[s] = Math.abs(diff) < 0.002 ? target[s] : cur + diff * 0.35;
    }
  };

  const push = (l: Float32Array, r: Float32Array, count: number, offset: number) => {
    fifoL.set(l.subarray(offset, offset + count), fifoLen);
    fifoR.set(r.subarray(offset, offset + count), fifoLen);
    fifoLen += count;
  };

  const hopL = new Float32Array(HOP);
  const hopR = new Float32Array(HOP);

  const produceHop = () => {
    glide();
    const rate = tempo / pitch;
    if (Math.abs(rate - 1) < 1e-3) {
      const start = primed ? lastStart + HOP : Math.round(ideal);
      mix(hopL, hopR, start, HOP, true);
      if (primed) {
        // Leaving stretch mode: finish the overlap that was in progress
        for (let i = 0; i < HOP; i++) {
          hopL[i] = tailL[i] + hopL[i] * win[i];
          hopR[i] = tailR[i] + hopR[i] * win[i];
        }
        primed = false;
      }
      push(hopL, hopR, HOP, 0);
      ideal = start + HOP;
      return;
    }
    const base = Math.round(ideal);
    let start = base;
    mix(regL, regR, base - SEARCH, regionLen, true);
    if (primed) {
      // Pick the start that best continues the waveform already playing. Both channels share
      // one choice, which is what keeps the stereo image steady.
      mix(refL, refR, lastStart + HOP, HOP, false);
      let best = 0;
      let bestScore = -Infinity;
      const score = (shift: number, step: number) => {
        let dot = 0;
        let energy = 1e-9;
        for (let i = 0; i < HOP; i += step) {
          const a = regL[SEARCH + shift + i] + regR[SEARCH + shift + i];
          dot += a * (refL[i] + refR[i]);
          energy += a * a;
        }
        return dot / Math.sqrt(energy);
      };
      for (let shift = -SEARCH; shift <= SEARCH; shift += 6) {
        const v = score(shift, 5);
        if (v > bestScore) {
          bestScore = v;
          best = shift;
        }
      }
      const centre = best;
      bestScore = -Infinity;
      for (let shift = Math.max(-SEARCH, centre - 5); shift <= Math.min(SEARCH, centre + 5); shift++) {
        const v = score(shift, 2);
        if (v > bestScore) {
          bestScore = v;
          best = shift;
        }
      }
      start = base + best;
    }
    const at = SEARCH + start - base;
    for (let i = 0; i < HOP; i++) {
      hopL[i] = primed ? tailL[i] + regL[at + i] * win[i] : regL[at + i];
      hopR[i] = primed ? tailR[i] + regR[at + i] * win[i] : regR[at + i];
      tailL[i] = regL[at + HOP + i] * win[HOP + i];
      tailR[i] = regR[at + HOP + i] * win[HOP + i];
    }
    push(hopL, hopR, HOP, 0);
    lastStart = start;
    primed = true;
    ideal += HOP * rate;
  };

  const smoothTop = (buf: Float32Array, from: number, to: number, z: number[]) => {
    // Remove what would fold back as harsh aliasing when the key goes up
    const w = (2 * Math.PI * Math.min(0.45, 0.46 / pitch)) as number;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) * Math.SQRT1_2;
    const a0 = 1 + alpha;
    const b = (1 - cos) / 2 / a0;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    for (let i = from; i < to; i++) {
      const x = buf[i];
      const y = b * x + 2 * b * z[0] + b * z[1] - a1 * z[2] - a2 * z[3];
      z[1] = z[0];
      z[0] = x;
      z[3] = z[2];
      z[2] = y;
      buf[i] = y;
    }
  };

  const reset = (sample: number) => {
    playhead = Math.max(0, Math.min(length, sample));
    ideal = playhead;
    primed = false;
    fifoLen = 1;
    fifoL[0] = 0;
    fifoR[0] = 0;
    readPos = 1;
    nextClick = 0;
    while (nextClick < clicks.length && clicks[nextClick] < playhead) nextClick++;
    clickAge = 1e9;
  };

  const hermite = (buf: Float32Array, i: number, f: number) => {
    const a = buf[i - 1];
    const b = buf[i];
    const c = buf[i + 1];
    const d = buf[i + 2];
    const c1 = (c - a) * 0.5;
    const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
    const c3 = (d - a) * 0.5 + (b - c) * 1.5;
    return ((c3 * f + c2) * f + c1) * f + b;
  };

  return {
    setStems(next) {
      stems = next;
      length = next.length > 0 ? next[0].left.length : 0;
      if (gains.length !== next.length) {
        gains = next.map(() => 1);
        target = next.map(() => 1);
        pans = next.map(() => 0);
      }
      level = next.map(() => 0);
      reset(0);
    },
    setClicks(seconds, every) {
      clicks = seconds.map((s) => s * sampleRate);
      accentEvery = Math.max(1, every);
      nextClick = 0;
      while (nextClick < clicks.length && clicks[nextClick] < playhead) nextClick++;
    },
    set(state) {
      if (state.gains) target = state.gains.slice();
      if (state.pans) pans = state.pans.slice();
      if (state.tempo !== undefined) tempo = Math.max(0.5, Math.min(2, state.tempo));
      if (state.semitones !== undefined) pitch = Math.pow(2, Math.max(-12, Math.min(12, state.semitones)) / 12);
      if (state.clickLevel !== undefined) clickLevel = state.clickLevel;
      if (state.loop !== undefined) loop = state.loop;
    },
    seek(seconds) {
      reset(Math.round(seconds * sampleRate));
    },
    process(outL, outR) {
      const n = outL.length;
      if (length === 0 || playhead >= length) {
        outL.fill(0);
        outR.fill(0);
        return false;
      }
      if (loop && loop.end > loop.start + 0.2 && playhead >= loop.end * sampleRate) {
        reset(Math.round(loop.start * sampleRate));
      }
      const need = Math.ceil(readPos + n * pitch) + 3;
      while (fifoLen < need) {
        const from = fifoLen;
        produceHop();
        if (pitch > 1.08) {
          smoothTop(fifoL, from, fifoLen, lp[0]);
          smoothTop(fifoR, from, fifoLen, lp[1]);
        }
      }
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(readPos);
        const f = readPos - idx;
        let l = f === 0 ? fifoL[idx] : hermite(fifoL, idx, f);
        let r = f === 0 ? fifoR[idx] : hermite(fifoR, idx, f);
        readPos += pitch;

        if (clickLevel > 0) {
          while (nextClick < clicks.length && playhead + i * tempo >= clicks[nextClick]) {
            clickAccent = nextClick % accentEvery === 0;
            clickAge = 0;
            nextClick++;
          }
          if (clickAge < sampleRate * 0.05) {
            const t = clickAge / sampleRate;
            const c = Math.sin(2 * Math.PI * (clickAccent ? 1760 : 1175) * t) * Math.exp(-t * 90) * clickLevel * 0.6;
            l += c;
            r += c;
            clickAge++;
          }
        }
        // Gentle knee only above -1 dB, so normal levels pass through unchanged
        outL[i] = l > 0.89 ? 0.89 + 0.11 * Math.tanh((l - 0.89) / 0.11) : l < -0.89 ? -0.89 + 0.11 * Math.tanh((l + 0.89) / 0.11) : l;
        outR[i] = r > 0.89 ? 0.89 + 0.11 * Math.tanh((r - 0.89) / 0.11) : r < -0.89 ? -0.89 + 0.11 * Math.tanh((r + 0.89) / 0.11) : r;
      }
      const keep = Math.floor(readPos) - 1;
      if (keep > 0) {
        fifoL.copyWithin(0, keep, fifoLen);
        fifoR.copyWithin(0, keep, fifoLen);
        fifoLen -= keep;
        readPos -= keep;
      }
      playhead += n * tempo;
      return playhead < length;
    },
    position() {
      return Math.min(playhead, length) / sampleRate;
    },
    levels() {
      return level.slice();
    },
  };
}

export function floatToInt16(data: Float32Array, out: Int16Array = new Int16Array(data.length)): Int16Array {
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    out[i] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
  }
  return out;
}
