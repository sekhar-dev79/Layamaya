import { runCancellableJob } from '@/engines/audio/audioJobClient';
import { encodeChannelsToWavBlob, resampleAudioBuffer } from '@/engines/audio/audioToolsEngine';
import { convertOrExtractAudioWithFfmpeg, FORMAT_MIME, type AudioOutputFormat } from '@/engines/export/ffmpegAudio';
import { muxOggOpus } from '@/engines/export/oggOpus';

export interface EncodeOptions {
  format: AudioOutputFormat;
  /** Ignored by WAV and FLAC */
  bitrateKbps: number;
  bitDepth?: 16 | 24;
  signal: AbortSignal;
  onProgress?: (pct: number | null, status: string) => void;
}

export const MP3_BITRATES = [64, 96, 128, 160, 192, 256, 320];

type Chunk = { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata };

/** The browser's own encoder. Returns null where it lacks this format (AAC is missing in Firefox and some Linux builds). */
async function encodeNatively(channels: Float32Array[], config: AudioEncoderConfig, signal: AbortSignal): Promise<Chunk[] | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const support = await AudioEncoder.isConfigSupported(config).catch(() => null);
  if (!support?.supported) return null;
  const out: Chunk[] = [];
  let failure: DOMException | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => out.push({ chunk, meta }),
    error: (e) => (failure = e),
  });
  const { sampleRate } = config;
  try {
    encoder.configure(config);
    const len = channels[0].length;
    const block = 16384;
    for (let at = 0; at < len; at += block) {
      signal.throwIfAborted();
      if (failure) return null;
      const frames = Math.min(block, len - at);
      const planar = new Float32Array(frames * channels.length);
      channels.forEach((ch, c) => planar.set(ch.subarray(at, at + frames), c * frames));
      const data = new AudioData({
        format: 'f32-planar', sampleRate, numberOfFrames: frames, numberOfChannels: channels.length,
        timestamp: Math.round((at / sampleRate) * 1e6), data: planar,
      });
      encoder.encode(data);
      data.close();
      while (encoder.encodeQueueSize > 24 && !failure) await new Promise((r) => setTimeout(r, 4));
    }
    await encoder.flush();
    return failure ? null : out;
  } catch (err) {
    if (signal.aborted) throw err;
    return null;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}

async function encodeM4a(channels: Float32Array[], sampleRate: number, bitrate: number, signal: AbortSignal): Promise<Blob | null> {
  const chunks = await encodeNatively(channels, { codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels.length, bitrate }, signal);
  if (!chunks?.length) return null;
  const { ArrayBufferTarget, Muxer } = await import('mp4-muxer');
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, audio: { codec: 'aac', numberOfChannels: channels.length, sampleRate }, fastStart: 'in-memory' });
  for (const { chunk, meta } of chunks) muxer.addAudioChunk(chunk, meta);
  muxer.finalize();
  return new Blob([target.buffer], { type: FORMAT_MIME.m4a });
}

async function encodeOpus(channels: Float32Array[], sampleRate: number, bitrate: number, signal: AbortSignal): Promise<Blob | null> {
  let input = channels;
  if (sampleRate !== 48000) {
    // Opus always runs at 48 kHz
    const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
    channels.forEach((ch, c) => buffer.getChannelData(c).set(ch));
    const at48 = await resampleAudioBuffer(buffer, 48000, false);
    input = channels.map((_, c) => at48.getChannelData(c));
  }
  const chunks = await encodeNatively(input, { codec: 'opus', sampleRate: 48000, numberOfChannels: input.length, bitrate: Math.min(256000, bitrate) }, signal);
  const description = chunks?.find((c) => c.meta?.decoderConfig?.description)?.meta?.decoderConfig?.description;
  if (!chunks?.length || !description) return null;
  const head = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description);
  const packets = chunks.map(({ chunk }) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    return { data, samples: Math.round(((chunk.duration ?? 20000) / 1e6) * 48000) };
  });
  return new Blob(muxOggOpus(head, packets, input[0].length), { type: FORMAT_MIME.opus });
}

/** Turns finished audio into a file. WAV, MP3, OGG and mostly M4A and Opus need no download; the rest use the converter. */
export async function encodeAudio(channels: Float32Array[], sampleRate: number, opts: EncodeOptions): Promise<Blob> {
  const { format, bitrateKbps, signal, onProgress } = opts;
  signal.throwIfAborted();
  if (format === 'wav') return encodeChannelsToWavBlob(channels, sampleRate, { bitDepth: opts.bitDepth ?? 16 });
  const two = channels.slice(0, 2);
  onProgress?.(null, `Writing ${format.toUpperCase()}`);
  if (format === 'mp3' || format === 'ogg') {
    const bytes = await runCancellableJob(signal, 'encode', two, sampleRate, format, bitrateKbps);
    return new Blob([bytes], { type: FORMAT_MIME[format] });
  }
  if (format === 'm4a' || format === 'opus') {
    const blob = await (format === 'm4a' ? encodeM4a : encodeOpus)(two, sampleRate, bitrateKbps * 1000, signal);
    if (blob) return blob;
  }
  const { blob } = await convertOrExtractAudioWithFfmpeg({
    inputBlob: encodeChannelsToWavBlob(two, sampleRate, { bitDepth: opts.bitDepth ?? 24 }),
    inputExt: 'wav',
    outputFormat: format,
    bitrateKbps,
    sampleRate,
    channels: two.length === 1 ? 1 : 2,
    signal,
    onProgress,
  });
  return blob;
}
