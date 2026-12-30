import { ArrayBufferTarget, Muxer as Mp4Muxer, StreamTarget as Mp4StreamTarget } from 'mp4-muxer';
import { ArrayBufferTarget as WebmArrayTarget, Muxer as WebmMuxer } from 'webm-muxer';
import type {
  AudioAnalysisFrame,
  ExportConfig,
  ExportProgress,
  ExportResult,
  Project,
} from '@/types';
import { audioEngine } from '@/engines/audio/audioEngine';
import { analyzeAudioOffline } from '@/engines/analysis/offlineAnalyzer';
import { getTrackBeats } from '@/engines/analysis/trackBeats';
import type { BeatGrid } from '@/engines/analysis/beatGrid';
import { usesSequence } from '@/engines/composition/vizSequence';
import { AudioMetricsProcessor, createEmptyAnalysisFrame } from '@/engines/analysis/audioMetrics';
import { CompositionEngine, type CompositionMediaCache } from '@/engines/composition/compositor';
import { getVisualizerById } from '@/visualizers/registry';
import { preloadThreeD } from '@/visualizers/threeD';
import { fixWebmDuration } from './webmDurationFix';
import { fixMp4Duration } from './mp4DurationFix';
import {
  getBestMediaRecorderMimeType,
  probeWebCodecsConfig,
} from '@/services/capabilities/browserCapabilities';
import { validateCanvasDimensions } from '@/utils/dimensions';
import { createId } from '@/utils/random';
import { sanitizeFilename } from '@/utils/format';
import { convertWithFfmpeg } from './ffmpegConverter';

export interface RunExportOptions {
  project: Project;
  audioBlob: Blob | null;
  /** Library id of the song, so beat positions already found can be reused */
  trackId?: string | null;
  trackMeta: { title: string; artist: string; album: string; duration: number };
  media: CompositionMediaCache;
  config: ExportConfig;
  reducedMotion: boolean;
  disableFlashing: boolean;
  fftSize: number;
  /** For a still picture: the moment of the song to show */
  stillTime?: number;
  signal: AbortSignal;
  onProgress: (progress: ExportProgress) => void;
  /** Optional File System Access API writable stream for bounded RAM 4K export */
  fileHandle?: FileSystemFileHandle | null;
}

/**
 * Slices, applies non-destructive fade-in/fade-out, and resamples decoded audio
 * into target sample rate and channel count using OfflineAudioContext.
 */
async function prepareTrimmedAudioBuffer(
  audioBlob: Blob,
  trimStart: number,
  trimEnd: number,
  fadeInSec: number,
  fadeOutSec: number,
  targetSampleRate: number,
  targetChannels: 1 | 2,
): Promise<{ buffer: AudioBuffer; actualDuration: number }> {
  const decoded = await audioEngine.decodeBlob(audioBlob);
  const start = Math.max(0, Math.min(decoded.duration - 0.1, trimStart));
  const end = trimEnd > start ? Math.min(decoded.duration, trimEnd) : decoded.duration;
  const duration = Math.max(0.2, end - start);
  const totalFrames = Math.ceil(duration * targetSampleRate);

  const offline = new OfflineAudioContext(targetChannels, totalFrames, targetSampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;

  const gain = offline.createGain();
  const safeFadeIn = Math.min(fadeInSec, duration * 0.45);
  const safeFadeOut = Math.min(fadeOutSec, duration * 0.45);
  if (safeFadeIn > 0.01) {
    gain.gain.setValueAtTime(0, 0);
    gain.gain.linearRampToValueAtTime(1, safeFadeIn);
  } else {
    gain.gain.setValueAtTime(1, 0);
  }
  if (safeFadeOut > 0.01) {
    gain.gain.setValueAtTime(1, Math.max(safeFadeIn, duration - safeFadeOut));
    gain.gain.linearRampToValueAtTime(0, duration);
  }

  source.connect(gain);
  gain.connect(offline.destination);
  source.start(0, start, duration);

  const rendered = await offline.startRendering();
  return { buffer: rendered, actualDuration: duration };
}

function getSelectedRange(project: Project, totalDuration: number): { start: number; end: number; duration: number } {
  const fallbackDur = Math.max(1, totalDuration || 10);
  const start = Math.max(0, Math.min(fallbackDur - 0.1, project.timeline.trimStart || 0));
  const end =
    project.timeline.trimEnd > start
      ? Math.min(fallbackDur, project.timeline.trimEnd)
      : fallbackDur;
  return { start, end, duration: Math.max(0.2, end - start) };
}

async function ensureFontsReady(): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch {
      // proceed with fallback font metrics
    }
  }
}

export async function exportSnapshotImage(options: {
  project: Project;
  media: CompositionMediaCache;
  /** Sound of the moment and of the short stretch before it, `fps` frames a second. The last one is the picture. */
  frames: AudioAnalysisFrame[];
  fps: number;
  time: number;
  reducedMotion: boolean;
  disableFlashing: boolean;
  beatGrid: Awaited<ReturnType<typeof getTrackBeats>> | null;
  signal: AbortSignal;
  trackMeta: { title: string; artist: string; album: string; duration: number };
  width: number;
  height: number;
  format: 'png' | 'jpeg' | 'webp';
  quality: number;
  filename: string;
}): Promise<ExportResult> {
  await ensureFontsReady();
  const dim = validateCanvasDimensions(options.width, options.height, { requireEven: false });
  if (!dim.valid) throw new Error(dim.errors.join(' '));

  const canvas = document.createElement('canvas');
  canvas.width = dim.width;
  canvas.height = dim.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create offscreen 2D canvas for snapshot export.');

  const engine = new CompositionEngine();
  try {
    const last = options.frames.length - 1;
    // Styles that grow, fly or settle need the moments before it to look the way they do in the video
    for (let i = 0; i <= last; i++) {
      if (options.signal.aborted) throw new Error('Export cancelled.');
      engine.render({
        ctx,
        width: dim.width,
        height: dim.height,
        project: options.project,
        analysis: options.frames[i],
        time: Math.max(0, options.time - (last - i) / options.fps),
        dt: 1 / options.fps,
        trackMeta: options.trackMeta,
        media: options.media,
        qualityScale: 1,
        reducedMotion: options.reducedMotion,
        disableFlashing: options.disableFlashing,
        showEditorOverlays: false,
        isExport: true,
        beatGrid: options.beatGrid,
      });
      if (i % 6 === 5) await new Promise((r) => setTimeout(r, 0));
    }

    const mimeType = `image/${options.format}`;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas snapshot encoding returned empty output.'))),
        mimeType,
        options.quality,
      );
    });

    const safeName = `${sanitizeFilename(options.filename)}.${options.format}`;
    return {
      id: createId('exp'),
      projectId: options.project.id,
      projectName: options.project.name,
      filename: safeName,
      container: options.format,
      mimeType,
      modeUsed: 'snapshot',
      videoCodec: options.format.toUpperCase(),
      audioCodec: 'none',
      width: dim.width,
      height: dim.height,
      fps: 0,
      durationSec: 0,
      sizeBytes: blob.size,
      createdAt: Date.now(),
      blob,
      objectUrl: URL.createObjectURL(blob),
    };
  } finally {
    engine.dispose();
  }
}

export async function runVideoExport(opts: RunExportOptions): Promise<ExportResult> {
  const { config, project, audioBlob, trackId, trackMeta, media, signal, onProgress, fileHandle } = opts;
  const startedAt = performance.now();

  const report = (
    stage: ExportProgress['stage'],
    message: string,
    progress: number,
    framesRendered = 0,
    totalFrames = 0,
  ) => {
    const elapsedMs = performance.now() - startedAt;
    const etaMs =
      progress > 0.04 && progress < 1 && framesRendered > 4
        ? Math.max(0, (elapsedMs / progress) * (1 - progress))
        : undefined;
    onProgress({ stage, message, progress, framesRendered, totalFrames, elapsedMs, etaMs });
  };

  report('preflight', 'Getting ready', 0.02);

  const dimCheck = validateCanvasDimensions(config.width, config.height, { requireEven: true });
  if (!dimCheck.valid) {
    throw new Error(dimCheck.errors.join(' '));
  }
  const width = dimCheck.width;
  const height = dimCheck.height;

  report('loading-fonts', 'Loading fonts and styles', 0.04);
  await ensureFontsReady();
  const has3D = project.layers.some(
    (l) =>
      l.visible &&
      l.type === 'visualization' &&
      [l.pluginId, ...(usesSequence(l) ? l.sequence.items.map((i) => i.pluginId) : [])].some((id) => getVisualizerById(id).is3D),
  );
  if (has3D) {
    await preloadThreeD();
  }

  if (signal.aborted) throw new Error('Export cancelled.');

  const changesOnBeat = project.layers.some(
    (l) => l.visible && l.type === 'visualization' && usesSequence(l) && l.sequence.trigger !== 'seconds',
  );
  if (changesOnBeat && audioBlob) report('loading-fonts', 'Finding the beats', 0.05);
  const beatGrid = changesOnBeat && audioBlob ? await getTrackBeats(trackId ?? 'export', async () => audioBlob) : null;

  const range = getSelectedRange(project, trackMeta.duration);
  const fps = config.fps;
  const totalFrames = Math.max(1, Math.ceil(range.duration * fps));
  const includeAudio = Boolean(audioBlob) && config.audioCodec !== 'none' && config.container !== 'gif';

  // Snapshot fallback shortcut
  if (config.container === 'png' || config.container === 'jpeg' || config.container === 'webp') {
    const at = Math.max(0, Math.min(trackMeta.duration, opts.stillTime ?? range.start));
    const stillFps = 30;
    const from = Math.max(0, at - 2.5);
    let frames: AudioAnalysisFrame[] = [];
    if (audioBlob && at - from > 0.1) {
      report('analyzing-audio', 'Listening to this moment', 0.3);
      const { buffer } = await prepareTrimmedAudioBuffer(audioBlob, from, at, 0, 0, config.audioSampleRate, 2);
      const vizLayer = project.layers.find((l) => l.type === 'visualization');
      frames = analyzeAudioOffline({
        leftChannel: buffer.getChannelData(0),
        rightChannel: buffer.getChannelData(1),
        sampleRate: buffer.sampleRate,
        fftSize: Math.min(4096, Math.max(512, opts.fftSize)),
        fps: stillFps,
        trimStart: 0,
        trimEnd: at - from,
        reactivity: vizLayer?.reactivity ?? project.layers[0].reactivity,
      });
    }
    if (!frames.length) frames = [createEmptyAnalysisFrame(at)];
    report('rendering', 'Drawing the picture', 0.6);
    const result = await exportSnapshotImage({
      project,
      media,
      frames,
      fps: stillFps,
      time: at,
      reducedMotion: opts.reducedMotion,
      disableFlashing: opts.disableFlashing,
      beatGrid,
      signal,
      trackMeta,
      width,
      height,
      format: config.container,
      quality: config.imageQuality,
      filename: config.filename,
    });
    report('complete', 'Picture saved', 1, 1, 1);
    return result;
  }

  // Determine whether we can use WebCodecs offline rendering
  const wantsConvert = config.container === 'gif' || config.container === 'mov';
  const targetContainer: 'mp4' | 'webm' = config.container === 'webm' ? 'webm' : 'mp4';
  const videoBitrateBps = Math.round(config.videoBitrateMbps * 1_000_000);
  const audioBitrateBps = Math.round(config.audioBitrateKbps * 1000);

  let effectiveVideoCodec = config.videoCodec;
  let effectiveAudioCodec = includeAudio ? config.audioCodec : 'none';
  if (targetContainer === 'webm' && effectiveVideoCodec === 'h264') effectiveVideoCodec = 'vp9';
  if (targetContainer === 'webm' && effectiveAudioCodec === 'aac') effectiveAudioCodec = 'opus';

  const probe =
    config.mode === 'mediarecorder-realtime'
      ? { supported: false, reason: 'User selected Real-Time Recording mode.' }
      : await probeWebCodecsConfig({
          videoCodec: effectiveVideoCodec,
          audioCodec: effectiveAudioCodec,
          width,
          height,
          fps,
          videoBitrateBps,
          audioSampleRate: config.audioSampleRate,
          audioChannels: config.audioChannels,
          audioBitrateBps,
          transparent: config.transparentBackground && targetContainer === 'webm',
        });

  let baseResult: ExportResult;

  if (probe.supported && probe.videoCodecString) {
    baseResult = await runWebCodecsOfflineExport({
      ...opts,
      beatGrid,
      width,
      height,
      fps,
      totalFrames,
      range,
      container: targetContainer,
      videoCodecString: probe.videoCodecString,
      audioCodecString: probe.audioCodecString,
      hardwareAcceleration: probe.hardwareAcceleration ?? 'no-preference',
      includeAudio: includeAudio && Boolean(probe.audioCodecString),
      fileHandle,
      report,
    });
  } else if (config.mode === 'webcodecs-offline') {
    throw new Error(probe.reason || 'Offline WebCodecs export is not supported for this configuration.');
  } else {
    // Graceful fallback to real-time MediaRecorder
    report('preflight', 'Starting the recording', 0.06);
    baseResult = await runMediaRecorderExport({
      ...opts,
      beatGrid,
      width,
      height,
      fps,
      totalFrames,
      range,
      preferredContainer: targetContainer,
      report,
    });
  }

  // Optional FFmpeg.wasm conversion for GIF or MOV
  if (wantsConvert && baseResult.blob) {
    if (signal.aborted) throw new Error('Export cancelled.');
    const conv = await convertWithFfmpeg({
      inputBlob: baseResult.blob,
      inputExt: baseResult.container,
      outputContainer: config.container as 'gif' | 'mov',
      gifFps: config.gifFps,
      gifScaleWidth: config.gifScaleWidth,
      durationSec: range.duration,
      signal,
      onProgress,
    });
    if (baseResult.objectUrl) URL.revokeObjectURL(baseResult.objectUrl);
    if (conv.blob.size < 100) {
      throw new Error('Converted output file is empty.');
    }
    const finalName = `${sanitizeFilename(config.filename)}.${config.container}`;
    report('complete', `${finalName} is ready`, 1, totalFrames, totalFrames);
    return {
      ...baseResult,
      filename: finalName,
      container: config.container,
      mimeType: conv.mimeType,
      modeUsed: 'ffmpeg-convert',
      audioCodec: config.container === 'gif' ? 'none (silent GIF)' : baseResult.audioCodec,
      sizeBytes: conv.blob.size,
      blob: conv.blob,
      objectUrl: URL.createObjectURL(conv.blob),
    };
  }

  report('complete', `${baseResult.filename} is ready`, 1, totalFrames, totalFrames);
  return baseResult;
}

async function runWebCodecsOfflineExport(params: RunExportOptions & {
  beatGrid: BeatGrid | null;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  range: { start: number; end: number; duration: number };
  container: 'mp4' | 'webm';
  videoCodecString: string;
  audioCodecString?: string;
  hardwareAcceleration: HardwareAcceleration;
  includeAudio: boolean;
  report: (stage: ExportProgress['stage'], msg: string, progress: number, f?: number, total?: number) => void;
}): Promise<ExportResult> {
  const {
    project,
    beatGrid,
    audioBlob,
    trackMeta,
    media,
    config,
    width,
    height,
    fps,
    totalFrames,
    range,
    container,
    videoCodecString,
    audioCodecString,
    hardwareAcceleration,
    includeAudio,
    reducedMotion,
    disableFlashing,
    fftSize,
    signal,
    fileHandle,
    report,
  } = params;

  const pixelCount = width * height;
  // Cap in-flight uncompressed VideoFrames tightly on high-res exports to prevent tab OOM crashes
  const maxQueueHigh = pixelCount >= 6_000_000 ? 2 : pixelCount >= 2_000_000 ? 4 : 8;
  const maxQueueLow = pixelCount >= 6_000_000 ? 1 : pixelCount >= 2_000_000 ? 2 : 4;

  let trimmedBuffer: AudioBuffer | null = null;
  let analysisFrames: AudioAnalysisFrame[] = [];

  if (audioBlob) {
    report('decoding-audio', 'Reading the song', 0.08, 0, totalFrames);
    const prepared = await prepareTrimmedAudioBuffer(
      audioBlob,
      range.start,
      range.end,
      project.timeline.fadeInSec,
      project.timeline.fadeOutSec,
      config.audioSampleRate,
      config.audioChannels,
    );
    trimmedBuffer = prepared.buffer;

    if (signal.aborted) throw new Error('Export cancelled.');
    report('analyzing-audio', 'Listening to the song', 0.14, 0, totalFrames);

    const leftCh = trimmedBuffer.getChannelData(0);
    const rightCh = trimmedBuffer.numberOfChannels > 1 ? trimmedBuffer.getChannelData(1) : leftCh;
    const vizLayer = project.layers.find((l) => l.type === 'visualization');
    const reactivity = vizLayer?.reactivity ?? project.layers[0].reactivity;

    analysisFrames = analyzeAudioOffline({
      leftChannel: leftCh,
      rightChannel: rightCh,
      sampleRate: trimmedBuffer.sampleRate,
      fftSize: Math.min(4096, Math.max(512, fftSize)),
      fps,
      trimStart: 0,
      trimEnd: range.duration,
      reactivity,
      onProgress: (frac) => {
        report('analyzing-audio', 'Listening to the song', 0.14 + frac * 0.12, 0, totalFrames);
      },
    });
  }

  if (signal.aborted) throw new Error('Export cancelled.');

  // Configure muxer (serialized streaming writes to disk when user picked a FileHandle)
  let writableStream: FileSystemWritableFileStream | null = null;
  let streamWriteChain: Promise<void> = Promise.resolve();
  let streamWriteError: Error | null = null;
  let streamClosed = false;
  let mp4Muxer: Mp4Muxer<ArrayBufferTarget | Mp4StreamTarget> | null = null;
  let webmMuxer: WebmMuxer<WebmArrayTarget> | null = null;

  const mp4VideoCodec: 'avc' | 'av1' = videoCodecString.startsWith('av01') ? 'av1' : 'avc';
  const webmVideoCodec: 'V_VP9' | 'V_VP8' | 'V_AV1' = videoCodecString.startsWith('vp8')
    ? 'V_VP8'
    : videoCodecString.startsWith('av01')
      ? 'V_AV1'
      : 'V_VP9';

  if (container === 'mp4') {
    if (fileHandle && typeof fileHandle.createWritable === 'function') {
      writableStream = await fileHandle.createWritable();
    }
    const target = writableStream
      ? new Mp4StreamTarget({
          onData: (data, position) => {
            if (streamWriteError) return;
            const copy = new Uint8Array(data.byteLength);
            copy.set(data);
            streamWriteChain = streamWriteChain
              .then(() => writableStream!.write({ type: 'write', data: copy, position }))
              .catch((err) => {
                streamWriteError = err instanceof Error ? err : new Error(String(err));
              });
          },
          chunked: true,
        })
      : new ArrayBufferTarget();
    mp4Muxer = new Mp4Muxer({
      target,
      video: { codec: mp4VideoCodec, width, height },
      ...(includeAudio && audioCodecString
        ? {
            audio: {
              codec: audioCodecString === 'opus' ? 'opus' : 'aac',
              numberOfChannels: config.audioChannels,
              sampleRate: config.audioSampleRate,
            },
          }
        : {}),
      fastStart: writableStream ? false : 'in-memory',
      firstTimestampBehavior: 'offset',
    });
  } else {
    webmMuxer = new WebmMuxer({
      target: new WebmArrayTarget(),
      video: {
        codec: webmVideoCodec,
        width,
        height,
        ...(config.transparentBackground ? { alpha: true } : {}),
      },
      ...(includeAudio && audioCodecString
        ? {
            audio: {
              codec: 'A_OPUS',
              numberOfChannels: config.audioChannels,
              sampleRate: config.audioSampleRate,
            },
          }
        : {}),
      firstTimestampBehavior: 'offset',
    });
  }

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
      else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: videoCodecString,
    width,
    height,
    bitrate: Math.round(config.videoBitrateMbps * 1_000_000),
    framerate: fps,
    hardwareAcceleration,
    ...(config.transparentBackground && container === 'webm' ? { alpha: 'keep' as const } : {}),
    ...(mp4VideoCodec === 'avc' && container === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
  });

  // Offscreen render surface at EXACT export resolution
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    videoEncoder.close();
    throw new Error('Could not acquire 2D rendering context for export.');
  }

  const compositor = new CompositionEngine();
  const dt = 1 / fps;
  const keyframeInterval = Math.max(15, fps * 2);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new Error('Export cancelled.');
      if (encoderError) throw encoderError;
      if (streamWriteError) throw streamWriteError;

      // Resolution-aware encoder backpressure keeps 4K RAM bounded
      if (videoEncoder.encodeQueueSize >= maxQueueHigh) {
        const waitStart = performance.now();
        await new Promise<void>((resolve) => {
          const check = () => {
            if (
              videoEncoder.encodeQueueSize < maxQueueLow ||
              signal.aborted ||
              encoderError ||
              streamWriteError ||
              performance.now() - waitStart > 15000
            ) {
              resolve();
            } else {
              setTimeout(check, 8);
            }
          };
          check();
        });
      }
      if (encoderError) throw encoderError;
      if (streamWriteError) throw streamWriteError;

      const relTime = i * dt;
      const absTime = range.start + relTime;
      const frameAnalysis = analysisFrames[i] ?? createEmptyAnalysisFrame(absTime, config.audioSampleRate);

      compositor.render({
        ctx,
        width,
        height,
        project,
        analysis: frameAnalysis,
        time: absTime,
        dt,
        trackMeta,
        media,
        qualityScale: 1,
        reducedMotion,
        disableFlashing,
        showEditorOverlays: false,
        isExport: true,
        beatGrid,
      });

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const durationUs = Math.round(1_000_000 / fps);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      try {
        videoEncoder.encode(frame, { keyFrame: i % keyframeInterval === 0 });
      } finally {
        frame.close();
      }

      if (i % (pixelCount >= 6_000_000 ? 1 : 4) === 0 || i === totalFrames - 1) {
        const pct = 0.26 + ((i + 1) / totalFrames) * (includeAudio ? 0.56 : 0.68);
        report('rendering', 'Drawing the video', pct, i + 1, totalFrames);
        // Yield to keep UI & GC responsive during heavy 4K encoding
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    // Release analysis frames before audio encoding/muxing to free RAM early
    analysisFrames.length = 0;

    report('muxing', 'Finishing the picture', includeAudio ? 0.84 : 0.94, totalFrames, totalFrames);
    await videoEncoder.flush();
    videoEncoder.close();
    if (encoderError) throw encoderError;
    if (streamWriteError) throw streamWriteError;

    // Encode trimmed audio buffer
    if (includeAudio && audioCodecString && trimmedBuffer) {
      report('encoding-audio', 'Adding the sound', 0.88, totalFrames, totalFrames);
      let audioEncoderErr: Error | null = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
          else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          audioEncoderErr = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: audioCodecString,
        sampleRate: trimmedBuffer.sampleRate,
        numberOfChannels: config.audioChannels,
        bitrate: Math.round(config.audioBitrateKbps * 1000),
      });

      const chunkFrames = 1024;
      const numSamples = trimmedBuffer.length;
      const channels = config.audioChannels;
      const chData = Array.from({ length: channels }, (_, c) =>
        trimmedBuffer!.getChannelData(Math.min(c, trimmedBuffer!.numberOfChannels - 1)),
      );

      for (let offset = 0; offset < numSamples; offset += chunkFrames) {
        if (signal.aborted) throw new Error('Export cancelled.');
        if (audioEncoderErr) throw audioEncoderErr;

        if (audioEncoder.encodeQueueSize >= 16) {
          const waitStart = performance.now();
          await new Promise<void>((resolve) => {
            const check = () => {
              if (
                audioEncoder.encodeQueueSize < 8 ||
                signal.aborted ||
                audioEncoderErr ||
                performance.now() - waitStart > 6000
              ) {
                resolve();
              } else {
                setTimeout(check, 6);
              }
            };
            check();
          });
        }

        const len = Math.min(chunkFrames, numSamples - offset);
        const planar = new Float32Array(len * channels);
        for (let c = 0; c < channels; c++) {
          planar.set(chData[c].subarray(offset, offset + len), c * len);
        }
        const timestampUs = Math.round((offset * 1_000_000) / trimmedBuffer.sampleRate);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: trimmedBuffer.sampleRate,
          numberOfFrames: len,
          numberOfChannels: channels,
          timestamp: timestampUs,
          data: planar,
        });
        try {
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }
      }

      await audioEncoder.flush();
      audioEncoder.close();
      trimmedBuffer = null;
      if (audioEncoderErr) throw audioEncoderErr;
    }

    report('verifying', 'Checking the file', 0.96, totalFrames, totalFrames);

    let blob: Blob;
    const mimeType = container === 'mp4' ? 'video/mp4' : 'video/webm';
    const filename = `${sanitizeFilename(config.filename)}.${container}`;

    if (mp4Muxer) {
      mp4Muxer.finalize();
      if (writableStream) {
        await streamWriteChain;
        if (streamWriteError) throw streamWriteError;
        await writableStream.close();
        streamClosed = true;
        const savedFile = await fileHandle!.getFile();
        blob = savedFile;
      } else {
        const buffer = (mp4Muxer.target as ArrayBufferTarget).buffer;
        blob = new Blob([buffer], { type: mimeType });
      }
      mp4Muxer = null;
    } else {
      webmMuxer!.finalize();
      const buffer = webmMuxer!.target.buffer;
      blob = new Blob([buffer], { type: mimeType });
      webmMuxer = null;
    }

    if (blob.size < 256) {
      throw new Error('The video came out empty. Try again, or choose a smaller size.');
    }

    return {
      id: createId('exp'),
      projectId: project.id,
      projectName: project.name,
      filename,
      container,
      mimeType,
      modeUsed: 'webcodecs-offline',
      videoCodec: videoCodecString,
      audioCodec: includeAudio && audioCodecString ? audioCodecString : 'none',
      width,
      height,
      fps,
      durationSec: range.duration,
      sizeBytes: blob.size,
      createdAt: Date.now(),
      blob,
      objectUrl: URL.createObjectURL(blob),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/memory|allocat|quota|out of bounds/i.test(rawMsg)) {
      throw new Error(
        `Export ran out of browser memory at ${width}×${height}. Try saving directly to disk (Choose File when prompted), shortening the clip, or exporting at 1080p.`,
      );
    }
    throw err;
  } finally {
    compositor.dispose();
    canvas.width = 0;
    canvas.height = 0;
    if (videoEncoder.state !== 'closed') {
      try { videoEncoder.close(); } catch { /* ignore */ }
    }
    if (writableStream && !streamClosed) {
      try { await writableStream.abort(); } catch { /* already closed */ }
    }
  }
}

async function runMediaRecorderExport(params: RunExportOptions & {
  beatGrid: BeatGrid | null;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  range: { start: number; end: number; duration: number };
  preferredContainer: 'mp4' | 'webm';
  report: (stage: ExportProgress['stage'], msg: string, progress: number, f?: number, total?: number) => void;
}): Promise<ExportResult> {
  const {
    project,
    beatGrid,
    audioBlob,
    trackMeta,
    media,
    config,
    width,
    height,
    fps,
    totalFrames,
    range,
    preferredContainer,
    reducedMotion,
    disableFlashing,
    signal,
    report,
  } = params;

  const mimeType = getBestMediaRecorderMimeType(preferredContainer);
  if (!mimeType) {
    throw new Error('This browser cannot make videos. Open the app in Chrome or Edge.');
  }
  const actualContainer: 'mp4' | 'webm' = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create recording canvas.');
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas captureStream() is not supported in this browser.');
  }

  const videoStream = canvas.captureStream(fps);
  const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let tempAudio: HTMLAudioElement | null = null;
  let tempUrl = '';
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let leftAnalyser: AnalyserNode | null = null;
  let rightAnalyser: AnalyserNode | null = null;

  if (audioBlob && config.audioCodec !== 'none') {
    tempUrl = URL.createObjectURL(audioBlob);
    tempAudio = new Audio(tempUrl);
    tempAudio.preload = 'auto';
    audioCtx = new AudioContext();
    await audioCtx.resume();
    const src = audioCtx.createMediaElementSource(tempAudio);
    const dest = audioCtx.createMediaStreamDestination();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0; // avoid double smoothing lag on top of AudioMetricsProcessor
    analyser.minDecibels = -96;
    analyser.maxDecibels = -16;

    const splitter = audioCtx.createChannelSplitter(2);
    leftAnalyser = audioCtx.createAnalyser();
    rightAnalyser = audioCtx.createAnalyser();
    leftAnalyser.fftSize = 1024;
    rightAnalyser.fftSize = 1024;
    leftAnalyser.smoothingTimeConstant = 0;
    rightAnalyser.smoothingTimeConstant = 0;

    src.connect(analyser);
    src.connect(splitter);
    splitter.connect(leftAnalyser, 0);
    splitter.connect(rightAnalyser, 1);
    src.connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  }

  const combinedStream = new MediaStream(tracks);
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: Math.round(config.videoBitrateMbps * 1_000_000),
    audioBitsPerSecond: Math.round(config.audioBitrateKbps * 1000),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const compositor = new CompositionEngine();
  const freq = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(0);
  const wave = analyser ? new Float32Array(2048) : new Float32Array(0);
  const leftWave = leftAnalyser ? new Float32Array(1024) : null;
  const rightWave = rightAnalyser ? new Float32Array(1024) : null;
  const spec = analyser ? new Float32Array(analyser.frequencyBinCount) : new Float32Array(0);
  const processor = new AudioMetricsProcessor(audioCtx?.sampleRate ?? 48000);
  const vizLayer = project.layers.find((l) => l.type === 'visualization');
  const reactivity = vizLayer?.reactivity ?? project.layers[0].reactivity;

  // Wait for audio metadata and seek to trimStart BEFORE starting MediaRecorder
  // so trimmed exports never start at 0:00 or include dead lead-in silence.
  if (tempAudio) {
    if (tempAudio.readyState < 1) {
      await new Promise<void>((resolve) => {
        const finish = () => resolve();
        tempAudio!.addEventListener('loadedmetadata', finish, { once: true });
        tempAudio!.addEventListener('error', finish, { once: true });
        setTimeout(finish, 4000);
      });
    }
    if (signal.aborted) {
      compositor.dispose();
      combinedStream.getTracks().forEach((t) => t.stop());
      tempAudio.pause();
      tempAudio.src = '';
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      if (audioCtx) void audioCtx.close().catch(() => {});
      throw new Error('Export cancelled.');
    }
    if (range.start > 0.05 && Number.isFinite(tempAudio.duration) && range.start < tempAudio.duration) {
      await new Promise<void>((resolve) => {
        const finish = () => resolve();
        tempAudio!.addEventListener('seeked', finish, { once: true });
        setTimeout(finish, 2000);
        tempAudio!.currentTime = range.start;
      });
    }
  }

  // Optional wake lock keeps mobile screens awake during 1x real-time recording
  let wakeLock: { release: () => Promise<void> } | null = null;
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      wakeLock = await nav.wakeLock.request('screen');
    }
  } catch {
    wakeLock = null;
  }

  return await new Promise<ExportResult>((resolve, reject) => {
    let rafId = 0;
    let stopped = false;
    let recordedDurationMs = range.duration * 1000;
    let lastPerf = performance.now();

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      compositor.dispose();
      canvas.width = 0;
      canvas.height = 0;
      combinedStream.getTracks().forEach((t) => t.stop());
      if (tempAudio) {
        tempAudio.pause();
        tempAudio.src = '';
      }
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      if (audioCtx) void audioCtx.close().catch(() => {});
      if (wakeLock) {
        void wakeLock.release().catch(() => {});
        wakeLock = null;
      }
      signal.removeEventListener('abort', onAbort);
    };

    const stopRecording = () => {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(rafId);
      if (recorder.state !== 'inactive') {
        if (actualContainer === 'webm') {
          try {
            recorder.requestData();
          } catch {
            // ignore
          }
        }
        recorder.stop();
      }
    };

    const onAbort = () => {
      stopRecording();
      cleanup();
      reject(new Error('Export cancelled.'));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = () => {
      cleanup();
      reject(new Error('The recording stopped because of an error in the browser. Try a smaller size.'));
    };

    recorder.onstop = () => {
      cleanup();
      if (signal.aborted) return;
      void (async () => {
        let blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 256) {
          reject(new Error('The recording came out empty. Try again, and keep this tab open.'));
          return;
        }
        // Patch missing duration metadata on Chromium MediaRecorder files so desktop & mobile
        // players display the full exported duration instead of Infinity or 1-3 seconds.
        const durMs = Math.max(200, recordedDurationMs);
        if (actualContainer === 'webm') {
          blob = await fixWebmDuration(blob, durMs);
        } else if (actualContainer === 'mp4') {
          blob = await fixMp4Duration(blob, durMs);
        }
        resolve({
          id: createId('exp'),
          projectId: project.id,
          projectName: project.name,
          filename: `${sanitizeFilename(config.filename)}.${actualContainer}`,
          container: actualContainer,
          mimeType,
          modeUsed: 'mediarecorder-realtime',
          videoCodec: mimeType,
          audioCodec: audioBlob ? 'included' : 'none',
          width,
          height,
          fps,
          durationSec: durMs / 1000,
          sizeBytes: blob.size,
          createdAt: Date.now(),
          blob,
          objectUrl: URL.createObjectURL(blob),
        });
      })();
    };

    const recStart = performance.now();
    let frameCount = 0;
    const renderLoop = () => {
      if (stopped || signal.aborted) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.008, (now - lastPerf) / 1000));
      lastPerf = now;

      const wallElapsed = (now - recStart) / 1000;
      const audioElapsed =
        tempAudio && tempAudio.readyState >= 2 && !(tempAudio.paused && wallElapsed > 0.4)
          ? Math.max(0, tempAudio.currentTime - range.start)
          : wallElapsed;
      const elapsedSec = audioElapsed;
      const absTime = range.start + elapsedSec;

      if (elapsedSec >= range.duration || tempAudio?.ended) {
        recordedDurationMs = Math.max(elapsedSec, wallElapsed) * 1000;
        recordedDurationMs = Math.min(range.duration * 1000 + 250, recordedDurationMs);
        stopRecording();
        return;
      }

      if (analyser) {
        analyser.getByteFrequencyData(freq);
        for (let i = 0; i < freq.length; i++) spec[i] = freq[i] / 255;
        analyser.getFloatTimeDomainData(wave);
        if (leftAnalyser && leftWave) leftAnalyser.getFloatTimeDomainData(leftWave);
        if (rightAnalyser && rightWave) rightAnalyser.getFloatTimeDomainData(rightWave);
      }

      const frame = processor.process(
        absTime,
        audioCtx?.sampleRate ?? 48000,
        spec,
        wave,
        leftWave,
        rightWave,
        reactivity,
        dt,
      );

      compositor.render({
        ctx,
        width,
        height,
        project,
        analysis: frame,
        time: absTime,
        dt,
        trackMeta,
        media,
        qualityScale: 1,
        reducedMotion,
        disableFlashing,
        showEditorOverlays: false,
        isExport: true,
        beatGrid,
      });

      frameCount += 1;
      const frac = Math.min(0.99, elapsedSec / range.duration);
      report('recording', `Recording, ${Math.round(elapsedSec)} of ${Math.round(range.duration)} seconds`, 0.08 + frac * 0.88, frameCount, totalFrames);
      rafId = requestAnimationFrame(renderLoop);
    };

    recorder.start(1000);
    if (tempAudio) {
      tempAudio.onended = () => {
        recordedDurationMs = Math.max(200, Math.min(range.duration * 1000 + 250, (performance.now() - recStart)));
        stopRecording();
      };
      void tempAudio.play().catch(() => {});
    }
    rafId = requestAnimationFrame(renderLoop);
  });
}
