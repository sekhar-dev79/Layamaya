export type FftSize = 256 | 512 | 1024 | 2048 | 4096 | 8192 | 16384 | 32768;

export type ResponseCurve = 'linear' | 'sqrt' | 'exponential' | 's-curve';

export type RepeatMode = 'off' | 'track' | 'playlist';

export interface AudioMetadata {
  originalFilename: string;
  displayTitle: string;
  artist: string;
  album: string;
  format: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  sampleRate?: number;
  channels?: number;
  artworkAssetId?: string;
  artworkDataUrl?: string;
}

export interface AudioTrack {
  id: string;
  name: string;
  metadata: AudioMetadata;
  dateAdded: number;
  favorite: boolean;
  isDemo?: boolean;
  /** True when streamed directly from user's local folder/disk (zero copy into IndexedDB). */
  isLocalRef?: boolean;
  folderId?: string;
  relativePath?: string;
  orderIndex: number;
  fingerprint?: string;
  storageKey?: string;
  peaks?: number[];
}

export interface LinkedMusicFolder {
  id: string;
  name: string;
  trackCount: number;
  mode: 'fs-handle' | 'session';
  addedAt: number;
}

export interface AudioPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface FrequencyBandEnergy {
  subBass: number; // 20 - 60 Hz
  bass: number; // 60 - 250 Hz
  lowMid: number; // 250 - 500 Hz
  mid: number; // 500 - 2000 Hz
  upperMid: number; // 2000 - 4000 Hz
  presence: number; // 4000 - 6000 Hz
  treble: number; // 6000 - 20000 Hz
}

export type AudioBandKey = keyof FrequencyBandEnergy | 'all' | 'energy';

export interface AudioAnalysisFrame {
  time: number;
  sampleRate: number;
  nyquist: number;
  /** Log-frequency mapped normalized spectrum (0..1), length = 256 */
  bins: Float32Array;
  /** Peak-hold values for bins (0..1), length = 256 */
  peakBins: Float32Array;
  /** Linear raw FFT magnitudes (0..1), length = 256 (resampled) */
  rawSpectrum: Float32Array;
  /** Mono time-domain waveform (-1..1), length = 512 */
  waveform: Float32Array;
  /** Left channel waveform (-1..1), length = 256 */
  waveformLeft: Float32Array;
  /** Right channel waveform (-1..1), length = 256 */
  waveformRight: Float32Array;
  bands: FrequencyBandEnergy;
  rms: number;
  peak: number;
  energy: number;
  stereoBalance: number; // -1 left .. +1 right
  spectralCentroid: number; // 0..1 normalized brightness
  spectralFlux: number; // 0..1 normalized positive flux
  dynamicRange: number; // 0..1
  onset: number; // 0..1 transient spike
  beat: boolean; // estimated beat trigger on this frame
  beatIntensity: number; // decaying 0..1 envelope
  estimatedBpm: number; // 0 if unknown
  isDemoSignal: boolean;
}

export interface AudioReactivityConfig {
  overallSensitivity: number; // 0.1..4
  bassSensitivity: number;
  midSensitivity: number;
  trebleSensitivity: number;
  smoothing: number; // 0..0.98
  attack: number; // 0.01..1
  release: number; // 0.01..1
  minAmplitude: number; // 0..1
  maxAmplitude: number; // 0..1
  noiseThreshold: number; // 0..0.5
  minFrequencyHz: number;
  maxFrequencyHz: number;
  dynamicNormalization: boolean;
  peakHold: boolean;
  peakDecay: number;
  beatIntensity: number; // 0..2
  responseCurve: ResponseCurve;
  logarithmic: boolean;
  band: AudioBandKey;
}

export const DEFAULT_AUDIO_REACTIVITY: AudioReactivityConfig = {
  overallSensitivity: 1.25,
  bassSensitivity: 1.3,
  midSensitivity: 1.1,
  trebleSensitivity: 1.2,
  smoothing: 0.72,
  attack: 0.55,
  release: 0.14,
  minAmplitude: 0,
  maxAmplitude: 1,
  noiseThreshold: 0.02,
  minFrequencyHz: 20,
  maxFrequencyHz: 18000,
  dynamicNormalization: false,
  peakHold: true,
  peakDecay: 0.018,
  beatIntensity: 1,
  responseCurve: 'sqrt',
  logarithmic: true,
  band: 'all',
};
