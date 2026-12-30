/** Colour effects that go before the echo and tone stages of the FX rack. All amounts are 0..1, 0 = off. */
export interface CharacterFxParams {
  drive: number;
  phaser: number;
  flanger: number;
  /** Uneven tape speed */
  wobble: number;
  /** Record crackle and dust */
  vinyl: number;
}

export function applyCharacterFx(channels: Float32Array[], sampleRate: number, p: CharacterFxParams): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  let out = channels.map((ch) => new Float32Array(ch));

  if (p.drive > 0.01) {
    const gain = 1 + p.drive * p.drive * 24;
    const level = 1 / Math.tanh(0.5 * gain) / 2;
    for (const ch of out) {
      let dc = 0;
      for (let i = 0; i < len; i++) {
        // A small offset adds even harmonics, which sound like tubes instead of a fuzz box
        const wet = Math.tanh(ch[i] * gain + 0.12 * p.drive) * level * 1.2;
        dc += (wet - dc) * 0.0008;
        ch[i] = ch[i] * (1 - p.drive) + (wet - dc) * p.drive;
      }
    }
  }

  if (p.wobble > 0.01) {
    const base = 0.012 * sampleRate;
    out = out.map((ch) => {
      const next = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const sway =
          Math.sin(2 * Math.PI * 0.55 * t) * 0.6 + Math.sin(2 * Math.PI * 1.31 * t + 1) * 0.25 + Math.sin(2 * Math.PI * 6.7 * t) * 0.035;
        const at = i - base * (1 + sway * p.wobble * 0.8);
        const k = Math.floor(at);
        const f = at - k;
        next[i] = (ch[k] ?? 0) * (1 - f) + (ch[k + 1] ?? 0) * f;
      }
      return next;
    });
  }

  if (p.phaser > 0.01) {
    out.forEach((ch, c) => {
      const x = new Float32Array(6);
      const y = new Float32Array(6);
      let feedback = 0;
      for (let i = 0; i < len; i++) {
        const sweep = 0.5 + 0.5 * Math.sin((2 * Math.PI * 0.32 * i) / sampleRate + c * 0.9);
        const hz = 220 * Math.pow(14, sweep);
        const tan = Math.tan((Math.PI * hz) / sampleRate);
        const a = (tan - 1) / (tan + 1);
        let v = ch[i] + feedback * 0.55 * p.phaser;
        for (let s = 0; s < 6; s++) {
          const o = a * v + x[s] - a * y[s];
          x[s] = v;
          y[s] = o;
          v = o;
        }
        feedback = v;
        ch[i] = ch[i] * (1 - p.phaser * 0.5) + v * p.phaser * 0.5;
      }
    });
  }

  if (p.flanger > 0.01) {
    const size = Math.ceil(sampleRate * 0.012);
    out.forEach((ch, c) => {
      const line = new Float32Array(size);
      for (let i = 0; i < len; i++) {
        const sweep = 0.5 + 0.5 * Math.sin((2 * Math.PI * 0.21 * i) / sampleRate + c * 0.7);
        const delay = (0.0006 + 0.0065 * sweep) * sampleRate;
        const at = (i - delay + size * 4) % size;
        const k = Math.floor(at);
        const wet = line[k] * (1 - (at - k)) + line[(k + 1) % size] * (at - k);
        line[i % size] = ch[i] + wet * 0.62 * p.flanger;
        ch[i] = (ch[i] + wet * p.flanger * 0.85) / (1 + p.flanger * 0.45);
      }
    });
  }

  if (p.vinyl > 0.01) {
    let seed = 20011;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let hiss = 0;
    let pop = 0;
    let ring = 0;
    const chance = (p.vinyl * 9) / sampleRate;
    const spin = (2 * Math.PI * (33.33 / 60)) / sampleRate;
    for (let i = 0; i < len; i++) {
      hiss += (random() * 2 - 1 - hiss) * 0.18;
      if (random() < chance) pop = (random() < 0.5 ? -1 : 1) * (0.05 + random() ** 4 * 0.35);
      ring = ring * 0.72 + pop;
      pop = 0;
      const dust = ring * p.vinyl * 0.8 + hiss * p.vinyl * 0.028 * (1 + 0.4 * Math.sin(spin * i));
      for (const ch of out) ch[i] += dust;
    }
  }
  return out;
}
