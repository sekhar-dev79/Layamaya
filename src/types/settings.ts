import type { FftSize } from './audio';
import type { AppThemeId } from './theme';

export type PerformanceMode = 'auto' | 'low' | 'balanced' | 'high' | 'max';

export interface UserSettings {
  appTheme: AppThemeId;
  language: string;
  defaultAspectRatioId: string;
  defaultExportResolution: { width: number; height: number };
  defaultExportFps: 24 | 25 | 30 | 50 | 60;
  defaultFilenamePattern: string;
  autosaveIntervalSec: number;
  restorePreviousSession: boolean;
  defaultVolume: number;
  fftSize: FftSize;
  audioSmoothing: number;
  audioAnalysisQuality: 'standard' | 'high';
  defaultPlaybackSpeed: number;
  performanceMode: PerformanceMode;
  previewFpsLimit: 30 | 60;
  previewResolutionScale: 0.5 | 0.75 | 1;
  particleLimit: number;
  dprLimit: 1 | 1.5 | 2;
  preferGpu: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
  disableFlashingEffects: boolean;
  privacyNoteAcknowledged: boolean;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  appTheme: 'layamaya-dark',
  language: 'en',
  defaultAspectRatioId: '9:16',
  defaultExportResolution: { width: 1080, height: 1920 },
  defaultExportFps: 30,
  defaultFilenamePattern: '{trackName}_Layamaya_{width}x{height}',
  autosaveIntervalSec: 15,
  restorePreviousSession: true,
  defaultVolume: 0.8,
  fftSize: 2048,
  audioSmoothing: 0.72,
  audioAnalysisQuality: 'standard',
  defaultPlaybackSpeed: 1,
  performanceMode: 'balanced',
  previewFpsLimit: 60,
  previewResolutionScale: 1,
  particleLimit: 1200,
  dprLimit: 2,
  preferGpu: true,
  reducedMotion: false,
  highContrast: false,
  largeText: false,
  disableFlashingEffects: true,
  privacyNoteAcknowledged: false,
};
