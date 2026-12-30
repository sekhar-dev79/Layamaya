import type { AudioReactivityConfig } from './audio';
import type { ExportConfig } from './export';
import type { ColorPalette, GradientConfig } from './theme';

export type LayerType =
  | 'background'
  | 'visualization'
  | 'image'
  | 'video'
  | 'text'
  | 'shape'
  | 'particles'
  | 'overlay'
  | 'watermark'
  | 'effect';

export type LayerBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'lighter'
  | 'difference'
  | 'darken'
  | 'lighten';

export type AnchorPoint =
  | 'center'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface LayerTransform {
  /** Normalized 0..1 position inside composition */
  x: number;
  y: number;
  /** Normalized width/height relative to canvas dimensions */
  width: number;
  height: number;
  scale: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  anchor: AnchorPoint;
  flipX: boolean;
  flipY: boolean;
  lockAspectRatio: boolean;
}

export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold';

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'glowIntensity'
  | 'blur'
  | 'sensitivity'
  | 'effectIntensity';

export interface Keyframe {
  id: string;
  time: number; // seconds relative to timeline start
  property: KeyframeProperty;
  value: number;
  easing: KeyframeEasing;
}

export type ColorMode =
  | 'palette'
  | 'solid'
  | 'linear-gradient'
  | 'radial-gradient'
  | 'rainbow'
  | 'frequency'
  | 'amplitude'
  | 'beat';

export interface EffectSettings {
  glow: number; // 0..1
  glowColor?: string;
  bloom: number; // 0..1
  shadow: number; // 0..1
  shadowBlur: number;
  shadowColor: string;
  motionTrails: number; // 0..0.95
  chromaticAberration: number; // 0..1
  filmGrain: number; // 0..1
  vignette: number; // 0..1
  scanlines: number; // 0..1
  pixelation: number; // 0..1
  glitch: number; // 0..1 (photosensitive warning)
  ripple: number; // 0..1
  shockwave: number; // 0..1
  lensFlare: number; // 0..1
  reflection: number; // 0..1
  lightStreaks: number; // 0..1
  contrast: number; // 0.5..2
  saturation: number; // 0..2
  exposure: number; // 0.5..2
  hueRotate: number; // -180..180
  mode: 'static' | 'audio-reactive' | 'beat-triggered' | 'time-based';
  audioSensitivity: number;
}

export const DEFAULT_EFFECT_SETTINGS: EffectSettings = {
  glow: 0.35,
  bloom: 0.15,
  shadow: 0,
  shadowBlur: 20,
  shadowColor: '#000000',
  motionTrails: 0,
  chromaticAberration: 0,
  filmGrain: 0,
  vignette: 0.25,
  scanlines: 0,
  pixelation: 0,
  glitch: 0,
  ripple: 0,
  shockwave: 0,
  lensFlare: 0,
  reflection: 0,
  lightStreaks: 0,
  contrast: 1,
  saturation: 1,
  exposure: 1,
  hueRotate: 0,
  mode: 'static',
  audioSensitivity: 1,
};

export interface BaseLayer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  groupId?: string;
  blendMode: LayerBlendMode;
  transform: LayerTransform;
  reactivity: AudioReactivityConfig;
  keyframes: Keyframe[];
}

export type BackgroundStyle =
  | 'solid'
  | 'transparent'
  | 'linear-gradient'
  | 'radial-gradient'
  | 'animated-gradient'
  | 'image'
  | 'artwork'
  | 'blurred-artwork'
  | 'video'
  | 'starfield'
  | 'bokeh'
  | 'geometric'
  | 'particles'
  | 'noise'
  | 'audio-reactive'
  | 'aurora-mesh'
  | 'dot-grid'
  | 'diagonal-lines'
  | 'radial-rays'
  | 'wave-mesh'
  | 'floor-grid'
  | 'spotlight-beams'
  | 'concentric-rings'
  | 'hex-pattern'
  | 'cyber-circuit'
  | 'liquid-marble-dark'
  | 'glass-prism-dark'
  | 'stage-horizon-dark'
  | 'velvet-nebula'
  | 'carbon-weave'
  | 'holographic-silk-dark'
  | 'obsidian-liquid-gold'
  | 'prism-refraction-dark'
  | 'cyber-tunnel-grid'
  | 'chromatic-smoke-dark'
  | 'midnight-voronoi-dark'
  | 'light-alabaster'
  | 'light-pastel-aurora'
  | 'light-editorial-grid'
  | 'light-marble-paper'
  | 'light-sunburst'
  | 'light-minimal-waves'
  | 'light-liquid-marble'
  | 'light-prism-crystal'
  | 'light-cyber-blueprint'
  | 'light-holo-pearl'
  | 'light-terrazzo-modern'
  | 'light-golden-silk'
  | 'concert-haze-dark'
  | 'vinyl-grooves-dark'
  | 'sheet-music-dark'
  | 'temple-glow-dark'
  | 'neon-rain-dark'
  | 'studio-foam-dark'
  | 'light-sheet-music'
  | 'light-raga-dawn'
  | 'stage-curtain-dark'
  | 'moonlit-sea-dark'
  | 'jaali-dark'
  | 'ink-mountains-dark'
  | 'rosewood-dark'
  | 'brushed-metal-dark'
  | 'color-fields-dark'
  | 'halftone-fade-dark'
  | 'light-jaali'
  | 'light-spruce'
  | 'light-watercolor'
  | 'light-halftone';

export interface BackgroundLayer extends BaseLayer {
  type: 'background';
  style: BackgroundStyle;
  solidColor: string;
  gradient: GradientConfig;
  assetId?: string;
  fitMode: 'cover' | 'contain' | 'stretch' | 'original';
  blur: number; // 0..60 px
  brightness: number; // 0..2
  contrast: number; // 0..2
  saturation: number; // 0..2
  hue: number; // -180..180
  overlayColor: string;
  overlayOpacity: number; // 0..1
  vignette: number; // 0..1
  grain: number; // 0..1
  audioPulse: number; // 0..1
  videoStartOffset: number;
  videoLoop: boolean;
  videoSpeed: number;
  videoMuted: boolean;
}

export interface VizSequenceItem {
  pluginId: string;
  config: Record<string, number | string | boolean>;
}

/** Lets one visualizer layer switch between several styles in time with the music. */
export interface VizSequence {
  enabled: boolean;
  /** Styles shown after the layer's own style */
  items: VizSequenceItem[];
  trigger: 'beats' | 'big-hits' | 'seconds';
  /** Change every N beats, hits or seconds */
  every: number;
  order: 'in-order' | 'shuffle' | 'back-and-forth';
  transition: 'cut' | 'fade' | 'zoom';
}

export interface VisualizationLayer extends BaseLayer {
  type: 'visualization';
  pluginId: string;
  config: Record<string, number | string | boolean>;
  colorMode: ColorMode;
  solidColor: string;
  paletteOverride?: ColorPalette;
  gradientAngle: number;
  gradientSpeed: number;
  glowIntensity: number; // 0..1
  glowColor?: string;
  shadowBlur: number;
  seed: number;
  sequence?: VizSequence;
}

export type ImageMaskShape =
  | 'none'
  | 'circle'
  | 'square'
  | 'rounded-square'
  | 'rectangle'
  | 'hexagon'
  | 'diamond'
  | 'triangle';

export type ImageAnimation =
  | 'none'
  | 'bass-pulse'
  | 'beat-pulse'
  | 'smooth-scale'
  | 'rotation'
  | 'floating'
  | 'glow-pulse'
  | 'opacity-pulse'
  | 'subtle-shake'
  | 'color-shift';

export interface ImageLayer extends BaseLayer {
  type: 'image';
  source: 'asset' | 'artwork' | 'placeholder';
  assetId?: string;
  fitMode: 'cover' | 'contain' | 'stretch';
  mask: ImageMaskShape;
  borderWidth: number;
  borderColor: string;
  borderRadius: number; // 0..1 fraction
  shadowBlur: number;
  shadowColor: string;
  glowIntensity: number;
  glowColor: string;
  overlayColor: string;
  overlayOpacity: number;
  animation: ImageAnimation;
  animationIntensity: number; // 0..2
}

export interface VideoLayer extends BaseLayer {
  type: 'video';
  assetId?: string;
  fitMode: 'cover' | 'contain' | 'stretch';
  startOffset: number;
  loop: boolean;
  playbackSpeed: number;
  muted: boolean;
  blur: number;
  borderRadius: number;
}

export type DynamicTextSource =
  | 'custom'
  | 'track-title'
  | 'artist-name'
  | 'album-name'
  | 'channel-name'
  | 'watermark'
  | 'timestamp'
  | 'lyrics'
  | 'username';

export type TextAnimation =
  | 'none'
  | 'fade-in'
  | 'fade-out'
  | 'slide-in'
  | 'slide-out'
  | 'scale-in'
  | 'scale-out'
  | 'typewriter'
  | 'glow-pulse'
  | 'beat-pulse'
  | 'floating'
  | 'character-reveal';

export interface LyricLine {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  words?: Array<{ text: string; startTime: number; endTime: number }>;
}

export type LyricDisplayMode = 'single' | 'two-line' | 'scrolling' | 'karaoke' | 'static';

export interface TextLayer extends BaseLayer {
  type: 'text' | 'watermark';
  source: DynamicTextSource;
  text: string;
  fontFamily: string;
  fontSize: number; // normalized to min(width, height) * fontSize / 100
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  letterSpacing: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
  color: string;
  useGradient: boolean;
  gradientStops: Array<{ offset: number; color: string }>;
  strokeColor: string;
  strokeWidth: number;
  shadowBlur: number;
  shadowColor: string;
  glowIntensity: number;
  glowColor: string;
  backgroundHighlight: string;
  backgroundOpacity: number;
  backgroundPadding: number;
  maxWidth: number; // normalized 0.1..1
  wrap: boolean;
  animation: TextAnimation;
  animationIntensity: number;
  lyricMode?: LyricDisplayMode;
}

export type ShapeKind = 'rect' | 'circle' | 'ring' | 'triangle' | 'hexagon' | 'diamond' | 'line';

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shape: ShapeKind;
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  borderRadius: number;
  pulseWithBeat: number;
}

export interface ParticleOverlayLayer extends BaseLayer {
  type: 'particles';
  count: number;
  size: number;
  speed: number;
  spread: number;
  shape: 'circle' | 'dot' | 'star' | 'line' | 'ring';
  color: string;
  beatEmission: boolean;
  seed: number;
}

export interface OverlayLayer extends BaseLayer {
  type: 'overlay';
  overlayKind: 'vignette' | 'scanlines' | 'grain' | 'border-frame' | 'light-leak';
  intensity: number;
  color: string;
}

export interface EffectLayer extends BaseLayer {
  type: 'effect';
  effects: EffectSettings;
}

export type Layer =
  | BackgroundLayer
  | VisualizationLayer
  | ImageLayer
  | VideoLayer
  | TextLayer
  | ShapeLayer
  | ParticleOverlayLayer
  | OverlayLayer
  | EffectLayer;

export type AspectRatioRemapMode = 'preserve-relative' | 'fit' | 'fill' | 'recenter' | 'manual';

export interface CanvasConfig {
  aspectRatioId: string;
  width: number;
  height: number;
  showGrid: boolean;
  gridSize: number;
  snapToGrid: boolean;
  snapToGuides: boolean;
  showSafeArea: boolean;
  safeAreaPresetId: string;
  showRulers: boolean;
}

export interface TimelineConfig {
  trimStart: number; // seconds
  trimEnd: number; // seconds (0 means full track)
  fadeInSec: number;
  fadeOutSec: number;
  loopSelection: boolean;
  zoom: number; // 1..20
  markers: Array<{ id: string; time: number; label: string; color: string }>;
}

export interface ProjectAsset {
  id: string;
  name: string;
  kind: 'audio' | 'image' | 'video' | 'font';
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  fontFamily?: string;
}

export interface Project {
  id: string;
  schemaVersion: number;
  name: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  thumbnailDataUrl?: string;
  trackId?: string;
  templateId?: string;
  themeId: string;
  palette: ColorPalette;
  canvas: CanvasConfig;
  layers: Layer[];
  effects: EffectSettings;
  timeline: TimelineConfig;
  lyrics: LyricLine[];
  exportConfig: ExportConfig;
  assetIds: string[];
  channelName: string;
  socialHandle: string;
  seed: number;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  isCustom?: boolean;
  previewGradient: string;
  recommendedAspectRatioId: string;
  themeId: string;
  palette: ColorPalette;
  layers: Layer[];
  effects: EffectSettings;
}

export interface UserPreset {
  id: string;
  name: string;
  kind: 'visualization' | 'color' | 'export' | 'effect';
  createdAt: number;
  updatedAt: number;
  data: Record<string, unknown>;
}
