import { decodeMediaFile, encodeChannelsToWavBlob, extractBufferPeaks } from '@/engines/audio/audioToolsEngine';
import { convertOrExtractAudioWithFfmpeg } from '@/engines/export/ffmpegAudio';
import { getFileExtension } from '@/utils/sanitization';
import type { LoadedAudio, Pcm, TimeRange } from './types';

/** Decoding needs about ten times the size of an MP3 in memory, so there has to be a limit */
export const HUGE_FILE = 260 * 1024 * 1024;
const PEAK_POINTS = 1800;

export const baseName = (name: string) => name.replace(/\.[^/.]+$/, '').trim() || 'audio';
export const newId = () => Math.random().toString(36).slice(2, 10);

export const toPcm = (buffer: AudioBuffer): Pcm => ({
  channels: Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)),
  sampleRate: buffer.sampleRate,
});

export function toBuffer({ channels, sampleRate }: Pcm): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.max(1, channels[0].length), numberOfChannels: channels.length, sampleRate });
  channels.forEach((ch, c) => buffer.getChannelData(c).set(ch));
  return buffer;
}

export function slicePcm(pcm: Pcm, range: TimeRange): Pcm {
  const len = pcm.channels[0].length;
  const from = Math.max(0, Math.min(len - 1, Math.floor(range.start * pcm.sampleRate)));
  const to = Math.max(from + 1, Math.min(len, Math.ceil(range.end * pcm.sampleRate)));
  return { channels: pcm.channels.map((ch) => ch.slice(from, to)), sampleRate: pcm.sampleRate };
}

/** Puts a processed part back into its song. Edges blend over 12 ms, tails ring over what follows. */
export function replacePart(song: Pcm, range: TimeRange, part: Float32Array[], body: number): Float32Array[] {
  const { sampleRate } = song;
  const len = song.channels[0].length;
  const from = Math.max(0, Math.min(len, Math.floor(range.start * sampleRate)));
  const to = Math.max(from, Math.min(len, Math.ceil(range.end * sampleRate)));
  const after = from + body;
  const total = Math.max(after + len - to, from + part[0].length);
  const blend = Math.min(Math.round(sampleRate * 0.012), Math.floor(body / 4));
  const count = Math.max(song.channels.length, part.length);
  return Array.from({ length: count }, (_, c) => {
    const src = song.channels[Math.min(c, song.channels.length - 1)];
    const fx = part[Math.min(c, part.length - 1)];
    const out = new Float32Array(total);
    out.set(src.subarray(0, from));
    out.set(src.subarray(to), after);
    for (let i = 0; i < fx.length; i++) {
      const inBody = i < body;
      out[from + i] = inBody ? fx[i] : out[from + i] + fx[i];
    }
    for (let i = 0; i < blend; i++) {
      const t = i / blend;
      if (from > 0) out[from + i] = src[from + i] * (1 - t) + out[from + i] * t;
      const tail = after - 1 - i;
      if (to < len && to - 1 - i >= 0) out[tail] = src[to - 1 - i] * (1 - t) + out[tail] * t;
    }
    return out;
  });
}

const canPlay = (file: File) => {
  const probe = document.createElement('audio');
  return probe.canPlayType(file.type || `audio/${getFileExtension(file.name)}`) !== '';
};

/** Opens a file with the browser, and falls back to the converter for formats it does not know. */
export async function loadAudio(
  file: File,
  opts: { allowHuge?: boolean; signal: AbortSignal; onStatus?: (status: string) => void },
): Promise<LoadedAudio> {
  const base = { id: newId(), name: baseName(file.name), file };
  if (file.size === 0) throw new Error(`“${file.name}” is empty.`);
  if (file.size > HUGE_FILE) {
    if (opts.allowHuge) return { ...base, url: URL.createObjectURL(file), buffer: null, peaks: [] };
    throw new Error('This file is too large to edit here. Shrink it first with Compress & Convert, or cut it into parts.');
  }
  let buffer: AudioBuffer;
  let playable: Blob = file;
  try {
    buffer = await decodeMediaFile(file);
    if (!canPlay(file)) playable = encodeChannelsToWavBlob(toPcm(buffer).channels, buffer.sampleRate);
  } catch {
    opts.signal.throwIfAborted();
    opts.onStatus?.('This format needs the converter');
    const converted = await convertOrExtractAudioWithFfmpeg({
      inputBlob: file,
      inputExt: getFileExtension(file.name),
      outputFormat: 'wav',
      bitrateKbps: 0,
      sampleRate: 44100,
      channels: 2,
      signal: opts.signal,
      onProgress: (_, status) => opts.onStatus?.(status),
    }).catch((err: unknown) => {
      opts.signal.throwIfAborted();
      throw new Error(`“${file.name}” could not be opened. ${err instanceof Error ? err.message : ''}`.trim());
    });
    playable = converted.blob;
    buffer = await decodeMediaFile(converted.blob);
  }
  opts.signal.throwIfAborted();
  if (buffer.length < 32) throw new Error(`“${file.name}” has no sound in it.`);
  return { ...base, url: URL.createObjectURL(playable), buffer, peaks: extractBufferPeaks(buffer, PEAK_POINTS) };
}

export function peaksOf(channels: Float32Array[], points = PEAK_POINTS): number[] {
  const len = channels[0]?.length ?? 0;
  const count = Math.min(points, Math.max(1, len));
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i / count) * len);
    const to = Math.max(from + 1, Math.floor(((i + 1) / count) * len));
    let max = 0;
    for (const ch of channels) for (let k = from; k < to; k++) max = Math.max(max, Math.abs(ch[k]));
    return max;
  });
}

/** Two songs with the same name must not overwrite each other in the ZIP */
export function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.');
  let out = name;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${name.slice(0, dot)}_${i}${name.slice(dot)}`;
  taken.add(out.toLowerCase());
  return out;
}
