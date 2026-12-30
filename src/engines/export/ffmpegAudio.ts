import type { FFmpeg } from '@ffmpeg/ffmpeg';

export type AudioOutputFormat = 'mp3' | 'm4a' | 'ogg' | 'opus' | 'flac' | 'wav';

export const FORMAT_MIME: Record<AudioOutputFormat, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  wav: 'audio/wav',
};

const CORE_HOSTS = ['https://unpkg.com', 'https://cdn.jsdelivr.net/npm'];
const IDLE_MS = 3 * 60_000;

// One converter is kept warm, so only the first conversion pays for the 30 MB download
let warm: Promise<FFmpeg> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idleTimer = 0;
let jobId = 0;

function dispose(): void {
  const current = warm;
  warm = null;
  void current?.then((f) => f.terminate()).catch(() => {});
}

async function loadFfmpeg(): Promise<FFmpeg> {
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
  let reason = '';
  for (const host of CORE_HOSTS) {
    const ffmpeg = new FFmpeg();
    try {
      // Audio codecs use one thread, so the simpler single-thread build is just as fast and works everywhere
      const base = `${host}/@ffmpeg/core@0.12.6/dist/esm`;
      await ffmpeg.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ffmpeg;
    } catch (err) {
      reason = err instanceof Error ? err.message : 'network error';
      ffmpeg.terminate();
    }
  }
  throw new Error(`The converter could not be downloaded (${reason}). Check your internet connection, or save as WAV or MP3, which work offline.`);
}

export interface FfmpegConvertParams {
  inputBlob: Blob;
  inputExt: string;
  outputFormat: AudioOutputFormat;
  bitrateKbps: number;
  sampleRate: number;
  channels: 1 | 2;
  trimStartSec?: number;
  trimEndSec?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number, status: string) => void;
}

function codecArgs(format: AudioOutputFormat, kbps: number): string[] {
  switch (format) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', `${kbps}k`];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', `${kbps}k`, '-movflags', '+faststart'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-b:a', `${kbps}k`];
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', `${Math.max(24, kbps)}k`];
    case 'flac':
      return ['-c:a', 'flac'];
    default:
      return ['-c:a', 'pcm_s16le'];
  }
}

async function convert(params: FfmpegConvertParams): Promise<{ blob: Blob; ext: AudioOutputFormat }> {
  const { inputBlob, inputExt, outputFormat, trimStartSec = 0, trimEndSec, signal, onProgress } = params;
  signal?.throwIfAborted();
  window.clearTimeout(idleTimer);
  if (!warm) {
    onProgress?.(4, 'Getting the converter ready. The first time takes a little longer.');
    warm = loadFfmpeg();
    warm.catch(() => (warm = null));
  }
  // Stopping a conversion means ending its worker, so the next one starts a new converter
  const aborted = new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => {
      dispose();
      reject(signal.reason);
    }, { once: true });
  });
  aborted.catch(() => {});
  const ffmpeg = await Promise.race([warm, aborted]);

  const id = ++jobId;
  const dir = `/in${id}`;
  const outputName = `out${id}.${outputFormat}`;
  const safeExt = inputExt.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  let inputName = `${dir}/input.${safeExt}`;
  let mounted = false;
  const log: string[] = [];
  const onLog = ({ message }: { message: string }) => {
    log.push(message);
    if (log.length > 40) log.shift();
  };
  const onFfmpegProgress = ({ progress }: { progress: number }) => {
    const pct = Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
    onProgress?.(12 + Math.round(pct * 0.86), `Writing ${outputFormat.toUpperCase()}, ${pct}%`);
  };
  ffmpeg.on('progress', onFfmpegProgress);
  ffmpeg.on('log', onLog);
  try {
    onProgress?.(10, 'Reading the file');
    try {
      // Reads straight from the file, so a 2 GB video never has to fit in memory
      await ffmpeg.createDir(dir);
      await ffmpeg.mount('WORKERFS' as never, { blobs: [{ name: `input.${safeExt}`, data: inputBlob }] }, dir);
      mounted = true;
    } catch {
      inputName = `input${id}.${safeExt}`;
      await ffmpeg.writeFile(inputName, new Uint8Array(await inputBlob.arrayBuffer()));
    }
    const args = [
      ...(trimStartSec > 0 ? ['-ss', trimStartSec.toFixed(3)] : []),
      '-i', inputName,
      ...(trimEndSec !== undefined && trimEndSec > trimStartSec ? ['-t', (trimEndSec - trimStartSec).toFixed(3)] : []),
      '-vn', '-ar', String(outputFormat === 'opus' ? 48000 : params.sampleRate), '-ac', String(params.channels),
      ...codecArgs(outputFormat, params.bitrateKbps),
      outputName,
    ];
    const code = await Promise.race([ffmpeg.exec(args), aborted]);
    if (code !== 0) {
      const silent = log.some((l) => /does not contain any stream|matches no streams/i.test(l));
      throw new Error(silent ? 'This file has no sound in it.' : 'This file could not be read. It may be damaged or protected.');
    }
    const raw = await ffmpeg.readFile(outputName);
    const bytes = raw instanceof Uint8Array ? raw : new TextEncoder().encode(raw);
    onProgress?.(100, 'Done');
    return { blob: new Blob([bytes.slice()], { type: FORMAT_MIME[outputFormat] }), ext: outputFormat };
  } finally {
    ffmpeg.off('progress', onFfmpegProgress);
    ffmpeg.off('log', onLog);
    if (!signal?.aborted) {
      await ffmpeg.deleteFile(outputName).catch(() => {});
      if (mounted) await ffmpeg.unmount(dir).catch(() => {});
      else await ffmpeg.deleteFile(inputName).catch(() => {});
      idleTimer = window.setTimeout(dispose, IDLE_MS);
    }
  }
}

/** Converts any audio or video file the browser itself cannot. Jobs run one after another. */
export function convertOrExtractAudioWithFfmpeg(params: FfmpegConvertParams): Promise<{ blob: Blob; ext: AudioOutputFormat }> {
  // The Opus encoder inside this converter can take the whole page down with it
  if (params.outputFormat === 'opus') return Promise.reject(new Error('This browser cannot write Opus for this file. Choose OGG or MP3 instead.'));
  const run = queue.then(() => convert(params));
  queue = run.catch(() => {});
  return run;
}
