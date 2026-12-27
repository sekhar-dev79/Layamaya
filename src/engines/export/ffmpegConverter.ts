import type { ExportProgress } from '@/types';
import { detectBrowserCapabilities } from '@/services/capabilities/browserCapabilities';

type ProgressFn = (p: ExportProgress) => void;

/**
 * Lazy-loaded FFmpeg.wasm conversion fallback.
 * Never loaded unless user explicitly requests GIF, MOV, or container conversion.
 */
export async function convertWithFfmpeg(params: {
  inputBlob: Blob;
  inputExt: string;
  outputContainer: 'mp4' | 'mov' | 'gif' | 'webm';
  gifFps?: number;
  gifScaleWidth?: number;
  durationSec: number;
  streamCopy?: boolean;
  signal: AbortSignal;
  onProgress: ProgressFn;
}): Promise<{ blob: Blob; mimeType: string }> {
  const { inputBlob, inputExt, outputContainer, gifFps = 15, gifScaleWidth = 540, streamCopy = false, signal, onProgress } = params;
  const startMs = performance.now();
  const caps = detectBrowserCapabilities();

  onProgress({
    stage: 'converting',
    message: caps.crossOriginIsolated
      ? 'Loading FFmpeg.wasm encoder module...'
      : 'Loading FFmpeg.wasm (single-thread fallback — cross-origin isolation inactive)...',
    progress: 0.05,
    framesRendered: 0,
    totalFrames: 0,
    elapsedMs: performance.now() - startMs,
  });

  const [{ FFmpeg }, { fetchFile, toBlobURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ]);

  if (signal.aborted) throw new Error('Export cancelled.');

  const ffmpeg = new FFmpeg();
  ffmpeg.on('progress', ({ progress }) => {
    const p = Math.max(0, Math.min(1, progress || 0));
    onProgress({
      stage: 'converting',
      message: `Converting to ${outputContainer.toUpperCase()} (${Math.round(p * 100)}%)...`,
      progress: 0.15 + p * 0.8,
      framesRendered: 0,
      totalFrames: 0,
      elapsedMs: performance.now() - startMs,
    });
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
      `Failed to load FFmpeg.wasm core. Ensure internet connectivity for first-time download or choose native WebCodecs/MediaRecorder export. (${err instanceof Error ? err.message : 'network error'})`,
    );
  }

  if (signal.aborted) {
    ffmpeg.terminate();
    throw new Error('Export cancelled.');
  }

  const inputName = `input.${inputExt}`;
  const outputName = `output.${outputContainer}`;
  await ffmpeg.writeFile(inputName, await fetchFile(inputBlob));

  let args: string[];
  let mimeType: string;
  if (outputContainer === 'gif') {
    args = [
      '-i',
      inputName,
      '-vf',
      `fps=${gifFps},scale=${gifScaleWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
      '-loop',
      '0',
      outputName,
    ];
    mimeType = 'image/gif';
  } else if (outputContainer === 'mov') {
    args = ['-i', inputName, '-c:v', 'copy', '-c:a', 'aac', '-movflags', '+faststart', outputName];
    mimeType = 'video/quicktime';
  } else if (outputContainer === 'mp4') {
    args = streamCopy
      ? ['-i', inputName, '-c', 'copy', '-movflags', '+faststart', outputName]
      : ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputName];
    mimeType = 'video/mp4';
  } else {
    args = ['-i', inputName, '-c:v', 'libvpx', '-c:a', 'libopus', outputName];
    mimeType = 'video/webm';
  }

  try {
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error(`FFmpeg conversion exited with status ${exitCode}.`);
    }
    const rawOut = await ffmpeg.readFile(outputName);
    const bytes = rawOut instanceof Uint8Array ? rawOut : new TextEncoder().encode(String(rawOut));
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return {
      blob: new Blob([buf], { type: mimeType }),
      mimeType,
    };
  } finally {
    try {
      ffmpeg.terminate();
    } catch {
      // ignore
    }
  }
}
