export type ExportContainer = 'mp4' | 'webm' | 'mov' | 'gif' | 'png' | 'jpeg' | 'webp';

export type VideoCodecChoice = 'h264' | 'vp9' | 'vp8' | 'av1';

export type AudioCodecChoice = 'aac' | 'opus' | 'none';

export type ExportMode = 'auto' | 'webcodecs-offline' | 'mediarecorder-realtime' | 'ffmpeg-convert' | 'snapshot';

export type ExportQualityPreset = 'draft' | 'standard' | 'high' | 'very-high' | 'max' | 'custom';

export interface ExportConfig {
  filename: string;
  container: ExportContainer;
  videoCodec: VideoCodecChoice;
  audioCodec: AudioCodecChoice;
  mode: ExportMode;
  width: number;
  height: number;
  fps: 24 | 25 | 30 | 50 | 60;
  qualityPreset: ExportQualityPreset;
  videoBitrateMbps: number;
  audioBitrateKbps: 96 | 128 | 192 | 256 | 320;
  audioSampleRate: 44100 | 48000;
  audioChannels: 1 | 2;
  transparentBackground: boolean;
  gifFps: number;
  gifScaleWidth: number;
  imageQuality: number; // 0.1..1
}

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  filename: 'Visualizer_Track_1080x1920',
  container: 'mp4',
  videoCodec: 'h264',
  audioCodec: 'aac',
  mode: 'auto',
  width: 1080,
  height: 1920,
  fps: 30,
  qualityPreset: 'high',
  videoBitrateMbps: 10,
  audioBitrateKbps: 192,
  audioSampleRate: 48000,
  audioChannels: 2,
  transparentBackground: false,
  gifFps: 15,
  gifScaleWidth: 540,
  imageQuality: 0.92,
};

export interface ExportProgress {
  stage:
    | 'idle'
    | 'preflight'
    | 'decoding-audio'
    | 'analyzing-audio'
    | 'loading-fonts'
    | 'rendering'
    | 'encoding-audio'
    | 'muxing'
    | 'converting'
    | 'recording'
    | 'verifying'
    | 'complete'
    | 'cancelled'
    | 'error';
  message: string;
  progress: number; // 0..1
  framesRendered: number;
  totalFrames: number;
  elapsedMs: number;
  etaMs?: number;
}

export interface ExportResult {
  id: string;
  projectId: string;
  projectName: string;
  filename: string;
  container: ExportContainer;
  mimeType: string;
  modeUsed: 'webcodecs-offline' | 'mediarecorder-realtime' | 'ffmpeg-convert' | 'snapshot';
  videoCodec: string;
  audioCodec: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
  blob?: Blob;
  objectUrl?: string;
}

export interface ExportHistoryEntry {
  id: string;
  projectId: string;
  projectName: string;
  filename: string;
  container: ExportContainer;
  mimeType: string;
  modeUsed: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
  thumbnailDataUrl?: string;
}

export interface BrowserCapabilities {
  webAudio: boolean;
  offlineAudioContext: boolean;
  canvas2d: boolean;
  webgl: boolean;
  webgl2: boolean;
  offscreenCanvas: boolean;
  webWorkers: boolean;
  webCodecsVideo: boolean;
  webCodecsAudio: boolean;
  mediaRecorder: boolean;
  captureStream: boolean;
  indexedDb: boolean;
  storageEstimate: boolean;
  fileSystemAccess: boolean;
  webShare: boolean;
  webShareFiles: boolean;
  sharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  eyeDropper: boolean;
  supportedMediaRecorderMimeTypes: string[];
  supportedAudioTypes: Record<string, boolean>;
  maxTextureSize: number;
  deviceMemoryGb?: number;
  hardwareConcurrency: number;
}
