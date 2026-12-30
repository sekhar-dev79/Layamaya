import { createEncoder } from 'wasm-media-encoders';
import mp3Wasm from 'wasm-media-encoders/wasm/mp3?url';
import oggWasm from 'wasm-media-encoders/wasm/ogg?url';

type Mp3Rate = NonNullable<Parameters<Awaited<ReturnType<typeof createEncoder<'audio/mpeg'>>>['configure']>[0]['bitrate']>;

/** Real LAME and Vorbis encoders. Runs in the worker, with no download beyond the app itself. */
export async function encodeCompressed(
  channels: Float32Array[],
  sampleRate: number,
  format: 'mp3' | 'ogg',
  bitrateKbps: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const setup = { sampleRate, channels: (channels.length > 1 ? 2 : 1) as 1 | 2 };
  let encoder;
  if (format === 'mp3') {
    encoder = await createEncoder('audio/mpeg', mp3Wasm);
    // MP3 stops at 48 kHz, so high-resolution recordings are brought down to it
    encoder.configure({ ...setup, bitrate: bitrateKbps as Mp3Rate, ...(sampleRate > 48000 ? { outputSampleRate: 48000 } : {}) });
  } else {
    encoder = await createEncoder('audio/ogg', oggWasm);
    // Vorbis works by quality, not bitrate: 3 is about 112 kbps, 6 about 192, 9 about 320
    encoder.configure({ ...setup, vbrQuality: Math.max(0, Math.min(10, (bitrateKbps - 64) / 27 + 1.2)) });
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  const keep = (chunk: Uint8Array) => {
    parts.push(chunk.slice());
    size += chunk.length;
  };
  const block = 1 << 16;
  for (let at = 0; at < channels[0].length; at += block) keep(encoder.encode(channels.map((ch) => ch.subarray(at, at + block))));
  keep(encoder.finalize());
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
