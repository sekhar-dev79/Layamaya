import type { BrowserCapabilities } from '@/types';

let cachedCapabilities: BrowserCapabilities | null = null;

const MEDIA_RECORDER_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.4D002A,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=av01.0.05M.08,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

const AUDIO_TYPE_PROBES: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/mp4; codecs="mp4a.40.2"',
  ogg: 'audio/ogg; codecs="vorbis"',
  opus: 'audio/ogg; codecs="opus"',
  flac: 'audio/flac',
  webm: 'audio/webm; codecs="opus"',
  aiff: 'audio/aiff',
};

export function detectBrowserCapabilities(): BrowserCapabilities {
  if (cachedCapabilities) return cachedCapabilities;

  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (!isBrowser) {
    return {
      webAudio: false,
      offlineAudioContext: false,
      canvas2d: false,
      webgl: false,
      webgl2: false,
      offscreenCanvas: false,
      webWorkers: false,
      webCodecsVideo: false,
      webCodecsAudio: false,
      mediaRecorder: false,
      captureStream: false,
      indexedDb: false,
      storageEstimate: false,
      fileSystemAccess: false,
      webShare: false,
      webShareFiles: false,
      sharedArrayBuffer: false,
      crossOriginIsolated: false,
      eyeDropper: false,
      supportedMediaRecorderMimeTypes: [],
      supportedAudioTypes: {},
      maxTextureSize: 0,
      hardwareConcurrency: 2,
    };
  }

  const audioEl = document.createElement('audio');
  const testCanvas = document.createElement('canvas');
  let webgl = false;
  let webgl2 = false;
  let maxTextureSize = 4096;

  try {
    const gl2 = testCanvas.getContext('webgl2');
    if (gl2) {
      webgl2 = true;
      webgl = true;
      maxTextureSize = Number(gl2.getParameter(gl2.MAX_TEXTURE_SIZE)) || 4096;
    } else {
      const gl1 =
        testCanvas.getContext('webgl') ||
        (testCanvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (gl1) {
        webgl = true;
        maxTextureSize = Number(gl1.getParameter(gl1.MAX_TEXTURE_SIZE)) || 4096;
      }
    }
  } catch {
    webgl = false;
    webgl2 = false;
  }

  const supportedMediaRecorderMimeTypes: string[] = [];
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const mime of MEDIA_RECORDER_CANDIDATES) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) {
          supportedMediaRecorderMimeTypes.push(mime);
        }
      } catch {
        // Ignore probe failures
      }
    }
  }

  const supportedAudioTypes: Record<string, boolean> = {};
  for (const [ext, mime] of Object.entries(AUDIO_TYPE_PROBES)) {
    try {
      supportedAudioTypes[ext] = audioEl.canPlayType(mime) !== '';
    } catch {
      supportedAudioTypes[ext] = false;
    }
  }

  const nav = navigator as Navigator & { deviceMemory?: number; canShare?: (data: ShareData) => boolean };
  let webShareFiles = false;
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    try {
      const probeFile = new File(['x'], 'probe.mp4', { type: 'video/mp4' });
      webShareFiles = nav.canShare({ files: [probeFile] });
    } catch {
      webShareFiles = false;
    }
  }

  const w = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
    OfflineAudioContext?: typeof OfflineAudioContext;
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
    VideoEncoder?: unknown;
    VideoFrame?: unknown;
    AudioEncoder?: unknown;
    AudioData?: unknown;
    showSaveFilePicker?: unknown;
    EyeDropper?: unknown;
  };

  cachedCapabilities = {
    webAudio: Boolean(w.AudioContext || w.webkitAudioContext),
    offlineAudioContext: Boolean(w.OfflineAudioContext || w.webkitOfflineAudioContext),
    canvas2d: Boolean(testCanvas.getContext('2d')),
    webgl,
    webgl2,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    webWorkers: typeof Worker !== 'undefined',
    webCodecsVideo: Boolean(w.VideoEncoder && w.VideoFrame),
    webCodecsAudio: Boolean(w.AudioEncoder && w.AudioData),
    mediaRecorder: typeof MediaRecorder !== 'undefined',
    captureStream: typeof testCanvas.captureStream === 'function',
    indexedDb: typeof indexedDB !== 'undefined',
    storageEstimate: Boolean(navigator.storage && typeof navigator.storage.estimate === 'function'),
    fileSystemAccess: typeof w.showSaveFilePicker === 'function',
    webShare: typeof nav.share === 'function',
    webShareFiles,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    crossOriginIsolated: Boolean(window.crossOriginIsolated),
    eyeDropper: typeof w.EyeDropper === 'function',
    supportedMediaRecorderMimeTypes,
    supportedAudioTypes,
    maxTextureSize,
    deviceMemoryGb: nav.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency || 4,
  };

  return cachedCapabilities;
}

export interface WebCodecsProbeResult {
  supported: boolean;
  videoCodecString?: string;
  audioCodecString?: string;
  hardwareAcceleration?: HardwareAcceleration;
  reason?: string;
}

const H264_CODECS_4K60 = [
  'avc1.640034', // High Level 5.2 (4K 60fps)
  'avc1.4D0034', // Main Level 5.2
  'avc1.640033', // High Level 5.1 (fallback if 5.2 unsupported)
  'avc1.4D0033',
];

const H264_CODECS = [
  'avc1.640033', // High Level 5.1 (4K 30fps)
  'avc1.4D0033',
  'avc1.640028', // High Level 4.0 (1080p)
  'avc1.4D002A', // Main Level 4.2
  'avc1.420028', // Baseline Level 4.0
  'avc1.42E01E', // Baseline Level 3.0
];

const VP9_CODECS = ['vp09.00.51.08', 'vp09.00.41.08', 'vp09.00.10.08'];
const VP8_CODECS = ['vp8'];
const AV1_CODECS = ['av01.0.12M.08', 'av01.0.08M.08', 'av01.0.05M.08'];

export async function probeWebCodecsConfig(params: {
  videoCodec: 'h264' | 'vp9' | 'vp8' | 'av1';
  audioCodec: 'aac' | 'opus' | 'none';
  width: number;
  height: number;
  fps: number;
  videoBitrateBps: number;
  audioSampleRate: number;
  audioChannels: number;
  audioBitrateBps: number;
  transparent?: boolean;
}): Promise<WebCodecsProbeResult> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return { supported: false, reason: 'WebCodecs VideoEncoder is not available in this browser.' };
  }

  const pixelCount = params.width * params.height;
  const h264Candidates =
    pixelCount <= 1280 * 720
      ? ['avc1.4D001F', 'avc1.42001F', 'avc1.64001F', 'avc1.640028', 'avc1.42E01E']
      : pixelCount <= 1920 * 1080
        ? ['avc1.640028', 'avc1.4D002A', 'avc1.420028', 'avc1.640033']
        : params.fps > 30
          ? H264_CODECS_4K60
          : H264_CODECS;

  const candidates =
    params.videoCodec === 'h264'
      ? h264Candidates
      : params.videoCodec === 'vp9'
        ? VP9_CODECS
        : params.videoCodec === 'vp8'
          ? VP8_CODECS
          : AV1_CODECS;

  let chosenVideo: string | undefined;
  let chosenHwAccel: HardwareAcceleration = 'no-preference';
  const hwPrefs: HardwareAcceleration[] =
    pixelCount >= 2560 * 1440 ? ['prefer-hardware', 'no-preference'] : ['no-preference'];

  for (const hw of hwPrefs) {
    if (chosenVideo) break;
    for (const codec of candidates) {
      try {
        const cfg: VideoEncoderConfig = {
          codec,
          width: params.width,
          height: params.height,
          framerate: params.fps,
          bitrate: Math.round(params.videoBitrateBps),
          hardwareAcceleration: hw,
          ...(params.transparent ? { alpha: 'keep' as const } : {}),
          ...(params.videoCodec === 'h264' ? { avc: { format: 'avc' as const } } : {}),
        };
        const support = await VideoEncoder.isConfigSupported(cfg);
        if (support.supported) {
          chosenVideo = codec;
          chosenHwAccel = hw;
          break;
        }
      } catch {
        // Try next profile/level
      }
    }
  }

  if (!chosenVideo) {
    return {
      supported: false,
      reason: `${params.videoCodec.toUpperCase()} encoding is not supported at ${params.width}x${params.height} (${params.fps} FPS) in this browser.`,
    };
  }

  if (params.audioCodec === 'none') {
    return { supported: true, videoCodecString: chosenVideo, hardwareAcceleration: chosenHwAccel };
  }

  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return {
      supported: false,
      videoCodecString: chosenVideo,
      hardwareAcceleration: chosenHwAccel,
      reason: 'WebCodecs AudioEncoder is not available in this browser.',
    };
  }

  const audioCodecString = params.audioCodec === 'aac' ? 'mp4a.40.2' : 'opus';
  try {
    const audioSupport = await AudioEncoder.isConfigSupported({
      codec: audioCodecString,
      sampleRate: params.audioSampleRate,
      numberOfChannels: params.audioChannels,
      bitrate: params.audioBitrateBps,
    });
    if (audioSupport.supported) {
      return {
        supported: true,
        videoCodecString: chosenVideo,
        audioCodecString,
        hardwareAcceleration: chosenHwAccel,
      };
    }
    return {
      supported: false,
      videoCodecString: chosenVideo,
      hardwareAcceleration: chosenHwAccel,
      reason: `${params.audioCodec.toUpperCase()} audio encoding is unavailable in this browser. Try WebM (VP9 + Opus) or Real-Time Recording.`,
    };
  } catch {
    return {
      supported: false,
      videoCodecString: chosenVideo,
      hardwareAcceleration: chosenHwAccel,
      reason: `Failed to probe ${params.audioCodec.toUpperCase()} AudioEncoder support.`,
    };
  }
}

export function getBestMediaRecorderMimeType(preferred: 'mp4' | 'webm'): string | null {
  const caps = detectBrowserCapabilities();
  const list = caps.supportedMediaRecorderMimeTypes;
  if (list.length === 0) return null;
  if (preferred === 'mp4') {
    const mp4 = list.find((m) => m.startsWith('video/mp4'));
    if (mp4) return mp4;
  }
  const vp9 = list.find((m) => m.includes('vp9') && m.includes('opus'));
  if (vp9) return vp9;
  const vp8 = list.find((m) => m.includes('vp8'));
  if (vp8) return vp8;
  return list[0];
}
