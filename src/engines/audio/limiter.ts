/**
 * Look-ahead peak limiter. Unlike a DynamicsCompressorNode it adds no make-up gain and
 * leaves anything already below the ceiling untouched, so quiet passages never pump.
 */
export function limitPeaks(channels: Float32Array[], sampleRate: number, ceilingDb = -1): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const ceiling = Math.pow(10, ceilingDb / 20);
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak <= ceiling) return channels;

  const look = Math.max(8, Math.round(sampleRate * 0.004));
  const release = 1 - Math.exp(-1 / (sampleRate * 0.12));
  const held = new Float32Array(len);

  // Forward sliding minimum of the gain each sample needs, using a monotonic queue
  const queue = new Int32Array(look + 2);
  const needed = (i: number) => {
    let p = 0;
    for (const ch of channels) p = Math.max(p, Math.abs(ch[i]));
    return p > ceiling ? ceiling / p : 1;
  };
  const size = queue.length;
  const values = new Float32Array(size);
  let head = 0;
  let count = 0;
  for (let i = 0; i < len + look; i++) {
    if (i < len) {
      const g = needed(i);
      while (count > 0 && values[(head + count - 1) % size] >= g) count--;
      const at = (head + count) % size;
      queue[at] = i;
      values[at] = g;
      count++;
    }
    const target = i - look;
    if (target >= 0) {
      while (count > 0 && queue[head] < target) {
        head = (head + 1) % size;
        count--;
      }
      held[target] = count > 0 ? values[head] : 1;
    }
  }

  // Slow release, then a moving average so the gain never steps
  let env = 1;
  for (let i = 0; i < len; i++) {
    env = Math.min(held[i], env + (1 - env) * release);
    held[i] = env;
  }
  const out = channels.map(() => new Float32Array(len));
  let sum = look * held[0];
  for (let i = 0; i < len; i++) {
    sum += held[i] - (i >= look ? held[i - look] : held[0]);
    const g = sum / look;
    for (let c = 0; c < channels.length; c++) {
      out[c][i] = Math.max(-ceiling, Math.min(ceiling, channels[c][i] * g));
    }
  }
  return out;
}

export function limitBuffer(buffer: AudioBuffer, ceilingDb = -1): AudioBuffer {
  const chs = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const limited = limitPeaks(chs, buffer.sampleRate, ceilingDb);
  if (limited === chs) return buffer;
  limited.forEach((data, c) => buffer.getChannelData(c).set(data));
  return buffer;
}
