import { detectBrowserCapabilities } from '@/services/capabilities/browserCapabilities';

export type AudioOutputFormat = 'mp3' | 'm4a' | 'ogg' | 'opus' | 'flac' | 'wav';

const FORMAT_MIME: Record<AudioOutputFormat, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  wav: 'audio/wav',
};

/**
 * Lazy-loaded FFmpeg.wasm audio converter & video-to-audio extractor.
 * Never downloaded until the user explicitly chooses MP3/M4A/OGG/Opus/FLAC or extracts from a video container.
 */
export async function convertOrExtractAudioWithFfmpeg(params: {
  inputBlob: Blob;
  inputExt: string;
  outputFormat: AudioOutputFormat;
  bitrateKbps: number;
  sampleRate: number;
  channels: 1 | 2;
  trimStartSec?: number;
  trimEndSec?: number;
  onProgress?: (pct: number, status: string) => void;
}): Promise<{ blob: Blob; mimeType: string; ext: AudioOutputFormat }> {
  const {
    inputBlob,
    inputExt,
    outputFormat,
    bitrateKbps,
    sampleRate,
    channels,
    trimStartSec,
    trimEndSec,
    onProgress,
  } = params;

  const caps = detectBrowserCapabilities();
  onProgress?.(
    5,
    caps.crossOriginIsolated
      ? 'Loading FFmpeg.wasm audio engine...'
      : 'Loading FFmpeg.wasm (single-thread mode)...',
  );

  const [{ FFmpeg }, { fetchFile, toBlobURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ]);

  const ffmpeg = new FFmpeg();
  ffmpeg.on('progress', ({ progress }) => {
    const pct = Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
    onProgress?.(15 + Math.round(pct * 0.8), `Processing ${outputFormat.toUpperCase()} (${pct}%)...`);
  });

  const coreBase = caps.crossOriginIsolated
    ? 'https://unpkg.com/@ffmpeg/core-mt@0.12.6/dist/esm'
    : 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';

  try {
    await ffmpeg.load({
      coreURL: await toBlobURL(`${coreBase}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${coreBase}/ffmpeg-core.wasm`, 'application/wasm'),
      ...(caps.crossOriginIsolated
        ? { workerURL: await toBlobURL(`${coreBase}/ffmpeg-core.worker.js`, 'text/javascript') }
        : {}),
    });
  } catch (err) {
    throw new Error(
      `Unable to load FFmpeg.wasm (${err instanceof Error ? err.message : 'network error'}). Check your internet connection or pick WAV for instant offline export.`,
    );
  }

  const safeInExt = (inputExt || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const inputName = `input.${safeInExt}`;
  const outputName = `output.${outputFormat}`;
  await ffmpeg.writeFile(inputName, await fetchFile(inputBlob));

  const args: string[] = [];
  if (typeof trimStartSec === 'number' && trimStartSec > 0) {
    args.push('-ss', trimStartSec.toFixed(2));
  }
  args.push('-i', inputName);
  if (typeof trimEndSec === 'number' && trimEndSec > (trimStartSec ?? 0)) {
    args.push('-t', (trimEndSec - (trimStartSec ?? 0)).toFixed(2));
  }
  args.push('-vn', '-ar', String(sampleRate), '-ac', String(channels));

  if (outputFormat === 'mp3') {
    args.push('-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`);
  } else if (outputFormat === 'm4a') {
    args.push('-c:a', 'aac', '-b:a', `${bitrateKbps}k`, '-movflags', '+faststart');
  } else if (outputFormat === 'ogg') {
    args.push('-c:a', 'libvorbis', '-b:a', `${bitrateKbps}k`);
  } else if (outputFormat === 'opus') {
    args.push('-c:a', 'libopus', '-b:a', `${Math.max(24, bitrateKbps)}k`);
  } else if (outputFormat === 'flac') {
    args.push('-c:a', 'flac');
  } else {
    args.push('-c:a', 'pcm_s16le');
  }
  args.push(outputName);

  try {
    const code = await ffmpeg.exec(args);
    if (code !== 0) {
      throw new Error(`FFmpeg audio conversion failed (status ${code}). Ensure the input file contains a valid audio track.`);
    }
    const raw = await ffmpeg.readFile(outputName);
    const bytes = raw instanceof Uint8Array ? raw : new TextEncoder().encode(String(raw));
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([buf], { type: FORMAT_MIME[outputFormat] });
    onProgress?.(100, 'Complete!');
    return { blob, mimeType: FORMAT_MIME[outputFormat], ext: outputFormat };
  } finally {
    try {
      ffmpeg.terminate();
    } catch {
      // ignore
    }
  }
}
