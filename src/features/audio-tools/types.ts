import type { ComponentType } from 'react';
import type { AudioJobs } from '@/engines/audio/audioJobs';
import type { SilenceRegion } from '@/engines/audio/advancedAudioTools';

export interface LoadedAudio {
  id: string;
  /** File name without its ending */
  name: string;
  file: File;
  /** Always something the browser can play, even when the original file is not */
  url: string;
  /** Missing only for very large files that tools hand straight to the converter */
  buffer: AudioBuffer | null;
  peaks: number[];
}

export interface Lane extends LoadedAudio {
  buffer: AudioBuffer;
  volume: number;
  pan: number;
  delaySec: number;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface Pcm {
  channels: Float32Array[];
  sampleRate: number;
}

export interface ToolRun {
  /** The audio to work on: the whole song, or the chosen part */
  input: Pcm;
  source: LoadedAudio;
  lanes: Lane[];
  range: TimeRange;
  signal: AbortSignal;
  /** Heavy work in a worker that stops the moment the user cancels */
  job: <K extends keyof AudioJobs>(name: K, ...args: Parameters<AudioJobs[K]>) => Promise<Awaited<ReturnType<AudioJobs[K]>>>;
  progress: (pct: number | null, status: string) => void;
}

export interface NamedFile {
  name: string;
  blob: Blob;
  durationSec?: number;
}

export type ToolOutput =
  | {
      kind: 'audio';
      channels: Float32Array[];
      sampleRate: number;
      /** Added to the file name, e.g. "trimmed" */
      suffix: string;
      name?: string;
      note?: string;
      /** Samples that belong to the song itself. Anything after is an echo or reverb tail. */
      body?: number;
    }
  | { kind: 'file'; file: NamedFile; note?: string }
  | { kind: 'files'; files: NamedFile[]; zipName: string; note?: string }
  | { kind: 'report'; data: unknown };

export interface ToolResult {
  id: string;
  toolId: string;
  toolTitle: string;
  name: string;
  url: string;
  blob: Blob;
  peaks: number[];
  durationSec: number;
  note?: string;
  /** Finished file: nothing left to encode */
  encoded: boolean;
  files?: NamedFile[];
  zipName?: string;
  sourceId: string | null;
  sourceUrl: string | null;
  sourceDurationSec: number;
  sourceBytes: number;
  /** Kept only for the newest result, so 24-bit saves lose nothing */
  pcm?: Pcm;
}

export type WaveMode = 'keep' | 'cut' | 'noise' | 'view';

export interface ControlProps<P> {
  params: P;
  set: (patch: Partial<P>) => void;
  source: LoadedAudio | null;
  range: TimeRange;
  setRange: (start: number, end: number) => void;
}

export interface ToolSpec<P> {
  input: 'single' | 'video' | 'lanes' | 'duck' | 'batch' | 'none';
  defaults: P;
  presets?: Array<{ label: string; values: Partial<P> }>;
  Controls?: ComponentType<ControlProps<P>>;
  /**
   * always: the tool is about the selection. effect: can change only the selected part.
   * export: can save only the selected part. none: always the whole song.
   */
  selection?: 'always' | 'effect' | 'export' | 'none';
  wave?: (params: P) => WaveMode;
  /** Selection to start with when a song is opened */
  startRange?: (durationSec: number) => TimeRange;
  /** Parts to mark on the waveform */
  marks?: (source: LoadedAudio, params: P) => SilenceRegion[];
  markKind?: 'remove' | 'split';
  /** False when the settings would leave the sound unchanged */
  ready?: (params: P) => boolean;
  /** Files too large to decode can still be used */
  allowHuge?: boolean;
  action: string | ((params: P) => string);
  run: (run: ToolRun, params: P) => Promise<ToolOutput>;
  /** Starts by itself as soon as a song is open */
  auto?: boolean;
  Report?: ComponentType<{ data: never; source: LoadedAudio }>;
  minLanes?: number;
}

export type AnyToolSpec = ToolSpec<Record<string, unknown>>;

export function defineTool<P extends object>(spec: ToolSpec<P>): AnyToolSpec {
  return spec as unknown as AnyToolSpec;
}
