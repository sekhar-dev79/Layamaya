export interface RepairParams {
  removeDc: boolean;
  /** 0..1, how eager to be when looking for clicks and pops. 0 turns it off. */
  declick: number;
  declip: boolean;
  /** Level (0..1 of full scale) above which flat tops count as clipping */
  clipLevel: number;
}

export interface RepairReport {
  channels: Float32Array[];
  clicksFixed: number;
  clippedFixed: number;
  dcOffset: number;
}

/** Smooth curve through the samples on both sides of a gap (cubic Hermite). */
function bridge(data: Float32Array, from: number, to: number): void {
  const a = data[from - 1] ?? 0;
  const b = data[to] ?? 0;
  const span = to - from + 1;
  const slopeA = (a - (data[from - 3] ?? a)) / 2;
  const slopeB = ((data[to + 2] ?? b) - b) / 2;
  for (let i = from; i < to; i++) {
    const t = (i - from + 1) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    data[i] =
      (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * slopeA * span + (-2 * t3 + 3 * t2) * b + (t3 - t2) * slopeB * span;
  }
}

function fixClicks(data: Float32Array, sampleRate: number, amount: number): number {
  const len = data.length;
  const block = Math.max(256, Math.round(sampleRate * 0.012));
  // A click is a jump the surrounding sound cannot explain: compare second differences with their local average
  const limit = 26 - amount * 18;
  const longest = Math.round(sampleRate * 0.002);
  let fixed = 0;
  const jump = (i: number) => Math.abs(data[i + 1] - 2 * data[i] + data[i - 1]);
  let before = 0;
  for (let start = 4; start < len - 4; start += block) {
    const end = Math.min(len - 4, start + block);
    const sorted: number[] = [];
    for (let i = start; i < end; i += 3) sorted.push(jump(i));
    sorted.sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length * 0.6)] ?? 0;
    const floor = Math.max(typical, before * 0.5, 0.0012);
    before = typical;
    for (let i = start; i < end; i++) {
      if (jump(i) < floor * limit) continue;
      let last = i;
      for (let j = i; j < Math.min(len - 4, i + longest); j++) if (jump(j) >= floor * limit * 0.4) last = j;
      bridge(data, Math.max(3, i - 2), Math.min(len - 3, last + 3));
      fixed++;
      i = last + 3;
    }
  }
  return fixed;
}

function fixClipping(data: Float32Array, level: number): number {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const top = Math.max(0.2, peak * level);
  let fixed = 0;
  for (let i = 3; i < data.length - 3; i++) {
    if (Math.abs(data[i]) < top) continue;
    const sign = Math.sign(data[i]);
    let end = i;
    while (end < data.length - 3 && data[end] * sign >= top) end++;
    if (end - i >= 3) {
      // Rebuild the missing top from how steeply the wave enters and leaves it
      const rise = Math.max(0, (data[i - 1] - data[i - 2]) * sign);
      const fall = Math.max(0, (data[end] - data[end + 1]) * sign);
      const span = end - i + 1;
      const height = Math.min(top * 0.9, ((rise + fall) / 2) * span * 0.25);
      for (let j = i; j < end; j++) {
        const t = (j - i + 1) / span;
        data[j] = sign * (top + height * 4 * t * (1 - t));
      }
      fixed++;
    }
    i = end;
  }
  return fixed;
}

export function repairAudio(channels: Float32Array[], sampleRate: number, p: RepairParams): RepairReport {
  let clicksFixed = 0;
  let clippedFixed = 0;
  let dcOffset = 0;
  let peak = 0;
  const out = channels.map((src) => {
    const data = new Float32Array(src);
    if (p.removeDc) {
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const dc = sum / Math.max(1, data.length);
      if (Math.abs(dc) > Math.abs(dcOffset)) dcOffset = dc;
      for (let i = 0; i < data.length; i++) data[i] -= dc;
    }
    if (p.declip) clippedFixed += fixClipping(data, p.clipLevel);
    if (p.declick > 0.01) clicksFixed += fixClicks(data, sampleRate, p.declick);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    return data;
  });
  // Rebuilt peaks stand taller than full scale, so the whole track steps down to make room
  if (peak > 0.98) for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] *= 0.98 / peak;
  return { channels: out, clicksFixed, clippedFixed, dcOffset };
}
