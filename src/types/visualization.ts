import type { AudioAnalysisFrame } from './audio';
import type { ColorPalette } from './theme';

export type VisualizationCategory =
  | 'bars'
  | 'radial'
  | 'waveform'
  | 'grid'
  | 'particles'
  | 'three-dimensional'
  | 'special';

export type PerformanceTier = 'low' | 'medium' | 'high';

export type ControlType = 'slider' | 'number' | 'select' | 'toggle' | 'color';

export interface ControlOption {
  label: string;
  value: string | number;
}

export interface VisualizationControlSchema {
  key: string;
  label: string;
  type: ControlType;
  group: 'Style' | 'Layout' | 'Animation' | 'Color' | 'Audio' | '3D';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: ControlOption[];
  tooltip?: string;
  defaultValue: number | string | boolean;
}

export interface TrackOverlayInfo {
  title: string;
  artist: string;
  album: string;
  currentTime: number;
  duration: number;
}

export interface VisualizerRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  analysis: AudioAnalysisFrame;
  palette: ColorPalette;
  colorMode: 'palette' | 'solid' | 'linear-gradient' | 'radial-gradient' | 'rainbow' | 'frequency' | 'amplitude' | 'beat';
  solidColor: string;
  gradientAngle: number;
  gradientSpeed: number;
  config: Record<string, number | string | boolean>;
  time: number;
  dt: number;
  seed: number;
  artwork?: HTMLImageElement | HTMLCanvasElement | ImageBitmap | null;
  trackInfo?: TrackOverlayInfo;
  qualityScale: number;
  reducedMotion: boolean;
  /** Optional shared offscreen canvas for WebGL 3D plugins */
  isExport: boolean;
}

export interface VisualizationRenderer {
  init(width: number, height: number, seed: number): void;
  render(context: VisualizerRenderContext): void;
  resize(width: number, height: number): void;
  reset(): void;
  dispose(): void;
}

export interface VisualizationPlugin {
  id: string;
  name: string;
  category: VisualizationCategory;
  description: string;
  is3D: boolean;
  performanceTier: PerformanceTier;
  defaultConfig: Record<string, number | string | boolean>;
  controls: VisualizationControlSchema[];
  createRenderer: () => VisualizationRenderer;
}

export const VISUALIZATION_CATEGORIES: Array<{
  id: VisualizationCategory;
  label: string;
  shortLabel: string;
}> = [
  { id: 'bars', label: 'Bars & Spectrum', shortLabel: 'Bars' },
  { id: 'radial', label: 'Circular & Radial', shortLabel: 'Radial' },
  { id: 'waveform', label: 'Waveform', shortLabel: 'Wave' },
  { id: 'grid', label: 'Grid & Geometric', shortLabel: 'Grid' },
  { id: 'particles', label: 'Particles & Abstract', shortLabel: 'Particles' },
  { id: 'three-dimensional', label: '3D WebGL', shortLabel: '3D' },
  { id: 'special', label: 'Special Players', shortLabel: 'Special' },
];
