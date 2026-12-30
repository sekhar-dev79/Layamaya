import { SOCIAL_PRESETS } from '@/config/app';
import type {
  AudioAnalysisFrame,
  BackgroundLayer,
  EffectSettings,
  ImageLayer,
  ImageMaskShape,
  Layer,
  ParticleOverlayLayer,
  Project,
  ShapeLayer,
  TextLayer,
  VideoLayer,
  VisualizationLayer,
  VisualizationRenderer,
} from '@/types';
import { getVisualizerById } from '@/visualizers/registry';
import { getBandValue } from '@/engines/analysis/audioMetrics';
import type { BeatGrid } from '@/engines/analysis/beatGrid';
import { resolveSequence, usesSequence } from '@/engines/composition/vizSequence';
import { evaluateKeyframes } from '@/engines/composition/keyframes';
import { findActiveLyricIndex } from '@/engines/timeline/lyricsEngine';
import { applyPostEffects, disposeEffectsScratch } from '@/effects/effectsPipeline';
import { hexWithAlpha, isLightColor, sampleGradientColor } from '@/utils/color';
import { computeFitRect } from '@/utils/dimensions';
import { renderCraftedBackground } from '@/engines/composition/craftedBackgrounds';
import { renderMusicBackground } from '@/engines/composition/musicBackgrounds';
import { formatTime } from '@/utils/format';
import { createSeededRandom } from '@/utils/random';

export interface CompositionMediaCache {
  artwork?: HTMLImageElement | ImageBitmap | null;
  images: Map<string, HTMLImageElement | ImageBitmap>;
  videos: Map<string, HTMLVideoElement>;
}

export interface CompositorRenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  project: Project;
  analysis: AudioAnalysisFrame;
  time: number;
  dt: number;
  trackMeta: { title: string; artist: string; album: string; duration: number };
  media: CompositionMediaCache;
  qualityScale?: number;
  reducedMotion?: boolean;
  disableFlashing?: boolean;
  selectedLayerIds?: string[];
  showEditorOverlays?: boolean;
  isExport?: boolean;
  /** Beat positions of the song, for layers that change style on the beat */
  beatGrid?: BeatGrid | null;
}

/**
 * Stateful composition engine rendering all layers deterministically in z-order
 * with zero React re-renders. Reuses visualization renderer instances per layer ID.
 */
export class CompositionEngine {
  /** One renderer per layer and style, so styles in a sequence keep their own motion state */
  private readonly vizRenderers = new Map<string, { layerId: string; pluginId: string; renderer: VisualizationRenderer }>();
  /** Fades the glow passes too while one style hands over to the next */
  private handoverAlpha = 1;
  private trailCanvas: HTMLCanvasElement | null = null;
  private layerCanvas: HTMLCanvasElement | null = null;
  private glowCanvas: HTMLCanvasElement | null = null;

  dispose(): void {
    for (const entry of this.vizRenderers.values()) {
      entry.renderer.dispose();
    }
    this.vizRenderers.clear();
    if (this.trailCanvas) { this.trailCanvas.width = 0; this.trailCanvas.height = 0; }
    if (this.layerCanvas) { this.layerCanvas.width = 0; this.layerCanvas.height = 0; }
    if (this.glowCanvas) { this.glowCanvas.width = 0; this.glowCanvas.height = 0; }
    this.trailCanvas = null;
    this.layerCanvas = null;
    this.glowCanvas = null;
    disposeEffectsScratch();
  }

  resetRenderers(): void {
    for (const entry of this.vizRenderers.values()) {
      entry.renderer.reset();
    }
    if (this.trailCanvas) {
      const tctx = this.trailCanvas.getContext('2d');
      tctx?.clearRect(0, 0, this.trailCanvas.width, this.trailCanvas.height);
    }
  }

  private getOrCreateVizRenderer(layer: VisualizationLayer, w: number, h: number): VisualizationRenderer {
    const key = `${layer.id}::${layer.pluginId}`;
    const existing = this.vizRenderers.get(key);
    if (existing) return existing.renderer;
    const plugin = getVisualizerById(layer.pluginId);
    const renderer = plugin.createRenderer();
    renderer.init(w, h, layer.seed);
    this.vizRenderers.set(key, { layerId: layer.id, pluginId: layer.pluginId, renderer });
    return renderer;
  }

  private ensureTrailCanvas(w: number, h: number): HTMLCanvasElement {
    if (!this.trailCanvas) this.trailCanvas = document.createElement('canvas');
    if (this.trailCanvas.width !== w || this.trailCanvas.height !== h) {
      this.trailCanvas.width = w;
      this.trailCanvas.height = h;
    }
    return this.trailCanvas;
  }

  private ensureLayerCanvas(w: number, h: number): HTMLCanvasElement {
    if (!this.layerCanvas) this.layerCanvas = document.createElement('canvas');
    if (this.layerCanvas.width !== w || this.layerCanvas.height !== h) {
      this.layerCanvas.width = w;
      this.layerCanvas.height = h;
    }
    return this.layerCanvas;
  }

  private ensureGlowCanvas(w: number, h: number): HTMLCanvasElement {
    if (!this.glowCanvas) this.glowCanvas = document.createElement('canvas');
    if (this.glowCanvas.width !== w || this.glowCanvas.height !== h) {
      this.glowCanvas.width = w;
      this.glowCanvas.height = h;
    }
    return this.glowCanvas;
  }

  render(opts: CompositorRenderOptions): void {
    const {
      ctx,
      width,
      height,
      project,
      analysis,
      time,
      dt,
      trackMeta,
      media,
      qualityScale = 1,
      reducedMotion = false,
      disableFlashing = true,
      selectedLayerIds = [],
      showEditorOverlays = false,
      isExport = false,
      beatGrid = null,
    } = opts;

    // Garbage-collect renderers for deleted layers and styles no longer in use
    const inUse = new Set<string>();
    for (const l of project.layers) {
      if (l.type !== 'visualization') continue;
      inUse.add(`${l.id}::${l.pluginId}`);
      if (usesSequence(l)) for (const item of l.sequence.items) inUse.add(`${l.id}::${item.pluginId}`);
    }
    for (const [key, entry] of this.vizRenderers.entries()) {
      if (!inUse.has(key)) {
        entry.renderer.dispose();
        this.vizRenderers.delete(key);
      }
    }

    // Render motion trails identically in both preview and export (keep trail buffer bounded <= 1920px edge for 4K safety)
    const useTrails = project.effects.motionTrails > 0.03 && width * height <= 2_600_000;
    let targetCtx = ctx;

    if (useTrails) {
      const trailCanvas = this.ensureTrailCanvas(width, height);
      const tctx = trailCanvas.getContext('2d');
      if (tctx) {
        tctx.save();
        tctx.globalCompositeOperation = 'destination-out';
        tctx.fillStyle = `rgba(0,0,0,${(1 - project.effects.motionTrails).toFixed(3)})`;
        tctx.fillRect(0, 0, width, height);
        tctx.restore();
        targetCtx = tctx;
      }
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    const transparentBg = project.layers.some(
      (l) => l.type === 'background' && l.visible && l.style === 'transparent',
    );
    if (!transparentBg && !useTrails) {
      ctx.fillStyle = project.palette.background || '#050507';
      ctx.fillRect(0, 0, width, height);
    }

    // Detect background light/dark polarity so glows, strokes & handles adapt cleanly on BOTH light and dark backgrounds
    const bgLayer = project.layers.find((l) => l.type === 'background' && l.visible);
    const isLightBg =
      bgLayer?.type === 'background'
        ? bgLayer.style.startsWith('light-') ||
          (bgLayer.style === 'solid' && isLightColor(bgLayer.solidColor)) ||
          ((bgLayer.style === 'linear-gradient' || bgLayer.style === 'radial-gradient') &&
            bgLayer.gradient.stops.length > 0 &&
            bgLayer.gradient.stops.every((s) => isLightColor(s.color)))
        : isLightColor(project.palette.background || '#050507');

    // Render each visible layer in z-order (array order: bottom -> top)
    for (const layer of project.layers) {
      if (!layer.visible) continue;

      if (layer.type === 'background') {
        this.renderBackground(targetCtx, width, height, layer, project, analysis, time, media);
        continue;
      }

      if (layer.type === 'effect') {
        applyPostEffects(targetCtx, width, height, layer.effects, analysis, time, {
          reducedMotion,
          disableFlashing,
          accentColor: project.palette.accent,
          isLightBg,
        });
        continue;
      }

      // Evaluate keyframes for transform properties
      const x = evaluateKeyframes(layer.keyframes, 'x', time, layer.transform.x);
      const y = evaluateKeyframes(layer.keyframes, 'y', time, layer.transform.y);
      const scale = evaluateKeyframes(layer.keyframes, 'scale', time, layer.transform.scale);
      const rotation = evaluateKeyframes(layer.keyframes, 'rotation', time, layer.transform.rotation);
      const opacity = evaluateKeyframes(layer.keyframes, 'opacity', time, layer.transform.opacity);

      if (opacity <= 0.004) continue;

      const cx = x * width;
      const cy = y * height;
      const boxW = layer.transform.width * width;
      const boxH = layer.transform.height * height;

      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, opacity));
      // Avoid washing out additive/screen layers into pure white on light backgrounds
      targetCtx.globalCompositeOperation =
        isLightBg && (layer.blendMode === 'screen' || layer.blendMode === 'lighter')
          ? 'source-over'
          : layer.blendMode;
      targetCtx.translate(cx, cy);
      if (rotation !== 0) targetCtx.rotate((rotation * Math.PI) / 180);
      const sx = scale * (layer.transform.flipX ? -1 : 1);
      const sy = scale * (layer.transform.flipY ? -1 : 1);
      targetCtx.scale(sx, sy);

      if (layer.type === 'visualization') {
        this.renderVisualizationLayer(targetCtx, boxW, boxH, layer, project, analysis, time, dt, trackMeta, media, qualityScale, reducedMotion, isExport, isLightBg, beatGrid);
      } else if (layer.type === 'image') {
        this.renderImageLayer(targetCtx, boxW, boxH, layer, project, analysis, time, media);
      } else if (layer.type === 'video') {
        this.renderVideoLayer(targetCtx, boxW, boxH, layer, media);
      } else if (layer.type === 'text' || layer.type === 'watermark') {
        this.renderTextLayer(targetCtx, boxW, boxH, width, height, layer, project, analysis, time, trackMeta, isLightBg);
      } else if (layer.type === 'shape') {
        this.renderShapeLayer(targetCtx, boxW, boxH, layer, analysis);
      } else if (layer.type === 'particles') {
        this.renderParticleOverlay(targetCtx, boxW, boxH, layer, analysis, time, reducedMotion);
      } else if (layer.type === 'overlay') {
        this.renderOverlayLayer(targetCtx, boxW, boxH, layer);
      }

      targetCtx.restore();
    }

    if (useTrails && this.trailCanvas) {
      ctx.clearRect(0, 0, width, height);
      if (!transparentBg) {
        ctx.fillStyle = project.palette.background || '#050507';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(this.trailCanvas, 0, 0, width, height);
    }

    // Apply project-level post effects
    const activeFx: EffectSettings = project.effects;
    applyPostEffects(ctx, width, height, activeFx, analysis, time, {
      reducedMotion,
      disableFlashing,
      accentColor: project.palette.primary,
      isLightBg,
    });

    // Editor-only overlays (NEVER rendered in export or snapshots)
    if (showEditorOverlays && !isExport) {
      this.renderEditorOverlays(ctx, width, height, project, selectedLayerIds);
    }
  }

  private renderBackground(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    layer: BackgroundLayer,
    project: Project,
    analysis: AudioAnalysisFrame,
    time: number,
    media: CompositionMediaCache,
  ): void {
    if (layer.style === 'transparent') return;

    ctx.save();
    ctx.globalAlpha = layer.transform.opacity;

    const pulse = 1 + analysis.beatIntensity * layer.audioPulse * 0.08;
    const filters = [
      layer.blur > 0 ? `blur(${layer.blur}px)` : '',
      Math.abs(layer.brightness - 1) > 0.01 ? `brightness(${layer.brightness})` : '',
      Math.abs(layer.contrast - 1) > 0.01 ? `contrast(${layer.contrast})` : '',
      Math.abs(layer.saturation - 1) > 0.01 ? `saturate(${layer.saturation})` : '',
      Math.abs(layer.hue) > 1 ? `hue-rotate(${layer.hue}deg)` : '',
    ].filter(Boolean).join(' ');

    if (filters) ctx.filter = filters;

    if (
      renderMusicBackground(layer.style, { ctx, w, h, palette: project.palette, analysis, time }) ||
      renderCraftedBackground(layer.style, { ctx, w, h, palette: project.palette, analysis, time })
    ) {
      // Drawn by one of the background sets
    } else if (layer.style === 'solid') {
      ctx.fillStyle = layer.solidColor;
      ctx.fillRect(0, 0, w, h);
    } else if (layer.style === 'linear-gradient' || layer.style === 'animated-gradient') {
      const animDeg = layer.style === 'animated-gradient' ? time * 24 * (layer.gradient.animationSpeed || 0.6) : 0;
      const rad = ((layer.gradient.angle + animDeg) * Math.PI) / 180;
      const dx = Math.cos(rad) * w * 0.6;
      const dy = Math.sin(rad) * h * 0.6;
      const g = ctx.createLinearGradient(w * 0.5 - dx, h * 0.5 - dy, w * 0.5 + dx, h * 0.5 + dy);
      for (const s of layer.gradient.stops) {
        g.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (layer.style === 'radial-gradient' || layer.style === 'audio-reactive') {
      const r = Math.hypot(w, h) * 0.55 * pulse;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, r);
      const stops = layer.gradient.stops.length > 0 ? layer.gradient.stops : project.palette.gradient;
      for (const s of stops) {
        g.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      if (layer.style === 'audio-reactive') {
        const flash = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.min(w, h) * 0.55);
        flash.addColorStop(0, hexWithAlpha(project.palette.primary, 0.14 + analysis.bands.bass * 0.35));
        flash.addColorStop(1, 'transparent');
        ctx.fillStyle = flash;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'image' || layer.style === 'artwork' || layer.style === 'blurred-artwork') {
      const img =
        layer.style === 'image' && layer.assetId
          ? media.images.get(layer.assetId)
          : media.artwork;
      if (img) {
        const iw = 'naturalWidth' in img ? img.naturalWidth || img.width : img.width;
        const ih = 'naturalHeight' in img ? img.naturalHeight || img.height : img.height;
        if (layer.style === 'blurred-artwork') {
          ctx.filter = `blur(${Math.max(24, layer.blur)}px) brightness(${layer.brightness * 0.65})`;
        }
        const rect = computeFitRect(w, h, iw, ih, layer.fitMode);
        const bleed = layer.style === 'blurred-artwork' ? 60 : 0;
        ctx.drawImage(img, rect.x - bleed, rect.y - bleed, rect.width + bleed * 2, rect.height + bleed * 2);
      } else {
        ctx.fillStyle = layer.solidColor || project.palette.background;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'video' && layer.assetId) {
      const vid = media.videos.get(layer.assetId);
      if (vid && vid.readyState >= 2) {
        const rect = computeFitRect(w, h, vid.videoWidth || w, vid.videoHeight || h, layer.fitMode);
        ctx.drawImage(vid, rect.x, rect.y, rect.width, rect.height);
      } else {
        ctx.fillStyle = layer.solidColor;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'starfield' || layer.style === 'particles') {
      ctx.fillStyle = layer.solidColor || '#050508';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + 777);
      const count = layer.style === 'starfield' ? 120 : 60;
      for (let i = 0; i < count; i++) {
        const sx = rng() * w;
        const sy = ((rng() * h + time * (8 + (i % 5) * 4)) % h);
        const sr = (0.8 + rng() * (layer.style === 'starfield' ? 2.2 : 4)) * (1 + analysis.beatIntensity * 0.3);
        const a = 0.25 + rng() * 0.55;
        ctx.fillStyle = hexWithAlpha(i % 3 === 0 ? project.palette.secondary : '#ffffff', a);
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (layer.style === 'bokeh') {
      ctx.fillStyle = layer.solidColor || '#08070f';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + 888);
      for (let i = 0; i < 18; i++) {
        const bx = ((rng() + Math.sin(time * 0.2 + i) * 0.05) % 1) * w;
        const by = ((rng() + Math.cos(time * 0.16 + i * 1.4) * 0.05) % 1) * h;
        const br = Math.min(w, h) * (0.06 + rng() * 0.11);
        const col = sampleGradientColor(project.palette.gradient, rng());
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, hexWithAlpha(col, 0.22));
        bg.addColorStop(1, 'transparent');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (layer.style === 'geometric') {
      ctx.fillStyle = layer.solidColor || '#07080d';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = hexWithAlpha(project.palette.primary, 0.09);
      ctx.lineWidth = 1;
      const step = Math.max(36, Math.round(Math.min(w, h) / 14));
      for (let x = 0; x <= w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    } else if (layer.style === 'noise') {
      ctx.fillStyle = layer.solidColor || '#0b0c10';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + Math.floor(time * 4));
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      for (let i = 0; i < 600; i++) {
        ctx.fillRect(rng() * w, rng() * h, 2, 2);
      }
    } else if (layer.style === 'aurora-mesh') {
      ctx.fillStyle = layer.solidColor || '#04060d';
      ctx.fillRect(0, 0, w, h);
      const blobs = [
        { x: 0.25 + Math.sin(time * 0.28) * 0.14, y: 0.3 + Math.cos(time * 0.21) * 0.12, c: project.palette.primary },
        { x: 0.72 + Math.cos(time * 0.24) * 0.15, y: 0.48 + Math.sin(time * 0.3) * 0.12, c: project.palette.secondary },
        { x: 0.48 + Math.sin(time * 0.19 + 1.5) * 0.18, y: 0.75 + Math.cos(time * 0.22) * 0.1, c: project.palette.accent },
      ];
      const baseR = Math.hypot(w, h) * (0.42 + analysis.beatIntensity * 0.06);
      for (const b of blobs) {
        const bg = ctx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, baseR);
        bg.addColorStop(0, hexWithAlpha(b.c, 0.34 + analysis.energy * 0.12));
        bg.addColorStop(1, 'transparent');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'dot-grid') {
      ctx.fillStyle = layer.solidColor || '#06070c';
      ctx.fillRect(0, 0, w, h);
      const step = Math.max(24, Math.round(Math.min(w, h) / 20));
      const dotR = Math.max(1.2, step * 0.075) * (1 + analysis.beatIntensity * 0.45);
      ctx.fillStyle = hexWithAlpha(project.palette.primary, 0.24);
      for (let y = step * 0.5; y < h; y += step) {
        for (let x = step * 0.5; x < w; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (layer.style === 'diagonal-lines') {
      ctx.fillStyle = layer.solidColor || '#07070b';
      ctx.fillRect(0, 0, w, h);
      const step = Math.max(28, Math.round(Math.min(w, h) / 16));
      const shift = (time * 18) % step;
      ctx.strokeStyle = hexWithAlpha(project.palette.secondary, 0.12 + analysis.energy * 0.08);
      ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.002);
      ctx.beginPath();
      for (let i = -h; i < w + h; i += step) {
        ctx.moveTo(i + shift, 0);
        ctx.lineTo(i + shift - h * 0.75, h);
      }
      ctx.stroke();
    } else if (layer.style === 'radial-rays') {
      ctx.fillStyle = layer.solidColor || '#06050a';
      ctx.fillRect(0, 0, w, h);
      const rays = 18;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(w, h) * 0.75;
      const rot = time * 0.08;
      for (let i = 0; i < rays; i++) {
        if (i % 2 !== 0) continue;
        const a0 = (i / rays) * Math.PI * 2 + rot;
        const a1 = ((i + 0.85) / rays) * Math.PI * 2 + rot;
        ctx.fillStyle = hexWithAlpha(project.palette.primary, 0.07 + analysis.beatIntensity * 0.05);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
    } else if (layer.style === 'wave-mesh') {
      ctx.fillStyle = layer.solidColor || '#05060b';
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.0018);
      const lines = 12;
      for (let l = 0; l < lines; l++) {
        const yBase = ((l + 0.5) / lines) * h;
        ctx.strokeStyle = hexWithAlpha(l % 2 === 0 ? project.palette.primary : project.palette.secondary, 0.14);
        ctx.beginPath();
        for (let s = 0; s <= 40; s++) {
          const t = s / 40;
          const x = t * w;
          const y = yBase + Math.sin(t * Math.PI * 3 + time * 0.9 + l * 0.65) * (16 + analysis.bands.bass * 26);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'floor-grid') {
      ctx.fillStyle = layer.solidColor || '#04050a';
      ctx.fillRect(0, 0, w, h);
      const horizonY = h * 0.62;
      // Horizon ambient glow pulsing on every beat
      const hg = ctx.createRadialGradient(w * 0.5, horizonY, 8, w * 0.5, horizonY, w * 0.58);
      hg.addColorStop(0, hexWithAlpha(project.palette.primary, 0.24 + analysis.beatIntensity * 0.25));
      hg.addColorStop(1, 'transparent');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, w, h);
      // Perspective floor mesh
      ctx.strokeStyle = hexWithAlpha(project.palette.secondary, 0.28 + analysis.beatIntensity * 0.22);
      ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.002);
      const cols = 14;
      for (let i = -cols; i <= cols; i++) {
        ctx.beginPath();
        ctx.moveTo(w * 0.5 + i * w * 0.025, horizonY);
        ctx.lineTo(w * 0.5 + i * w * 0.2, h);
        ctx.stroke();
      }
      const rows = 9;
      const scroll = (time * 0.65) % 1;
      for (let r = 0; r < rows; r++) {
        const p = (r + scroll) / rows;
        const y = horizonY + p * p * (h - horizonY);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    } else if (layer.style === 'spotlight-beams') {
      ctx.fillStyle = layer.solidColor || '#050509';
      ctx.fillRect(0, 0, w, h);
      const origins = [0.22, 0.5, 0.78];
      origins.forEach((ox, idx) => {
        const sway = Math.sin(time * (0.65 + idx * 0.2) + idx * 2) * w * 0.24;
        const col = idx === 0 ? project.palette.primary : idx === 1 ? project.palette.accent : project.palette.secondary;
        const g = ctx.createLinearGradient(ox * w, 0, ox * w + sway, h * 0.92);
        g.addColorStop(0, hexWithAlpha(col, 0.26 + analysis.beatIntensity * 0.26));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(ox * w - w * 0.025, 0);
        ctx.lineTo(ox * w + w * 0.025, 0);
        ctx.lineTo(ox * w + sway + w * 0.16, h);
        ctx.lineTo(ox * w + sway - w * 0.16, h);
        ctx.closePath();
        ctx.fill();
      });
    } else if (layer.style === 'concentric-rings') {
      ctx.fillStyle = layer.solidColor || '#050508';
      ctx.fillRect(0, 0, w, h);
      const maxR = Math.hypot(w, h) * 0.6;
      const rings = 10;
      ctx.lineWidth = Math.max(1.2, Math.min(w, h) * 0.0022);
      for (let i = 0; i < rings; i++) {
        const phase = ((i / rings) + time * 0.12) % 1;
        const r = phase * maxR * (1 + analysis.beatIntensity * 0.05);
        ctx.strokeStyle = hexWithAlpha(i % 2 === 0 ? project.palette.primary : project.palette.secondary, (1 - phase) * (0.28 + analysis.beatIntensity * 0.22));
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (layer.style === 'hex-pattern') {
      ctx.fillStyle = layer.solidColor || '#06070d';
      ctx.fillRect(0, 0, w, h);
      const rHex = Math.max(22, Math.min(w, h) * 0.052);
      const sx = rHex * 1.75;
      const sy = rHex * 1.52;
      ctx.strokeStyle = hexWithAlpha(project.palette.primary, 0.14 + analysis.beatIntensity * 0.18);
      ctx.lineWidth = 1;
      for (let y = 0; y < h + sy; y += sy) {
        const row = Math.round(y / sy);
        for (let x = 0; x < w + sx; x += sx) {
          const cx = x + (row % 2 === 0 ? 0 : sx * 0.5);
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + Math.PI / 6;
            const px = cx + Math.cos(a) * rHex * 0.9;
            const py = y + Math.sin(a) * rHex * 0.9;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    } else if (layer.style === 'cyber-circuit') {
      ctx.fillStyle = '#04060e';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + 910);
      ctx.strokeStyle = hexWithAlpha(project.palette.primary, 0.22 + analysis.beatIntensity * 0.24);
      ctx.lineWidth = Math.max(1.2, Math.min(w, h) * 0.0022);
      const step = Math.max(32, Math.round(Math.min(w, h) / 14));
      for (let i = 0; i < 24; i++) {
        let px = Math.floor(rng() * (w / step)) * step;
        let py = Math.floor(rng() * (h / step)) * step;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let s = 0; s < 4; s++) {
          const dir = Math.floor(rng() * 4);
          if (dir === 0) px += step;
          else if (dir === 1) py += step;
          else if (dir === 2) { px += step; py += step; }
          else px -= step;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.fillStyle = hexWithAlpha(project.palette.secondary, 0.45 + analysis.beatIntensity * 0.45);
        ctx.beginPath();
        ctx.arc(px, py, 3 + analysis.beatIntensity * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (layer.style === 'liquid-marble-dark') {
      ctx.fillStyle = '#08060e';
      ctx.fillRect(0, 0, w, h);
      const swirls = 9;
      for (let i = 0; i < swirls; i++) {
        const t = i / swirls;
        ctx.strokeStyle = hexWithAlpha(i % 2 === 0 ? project.palette.primary : project.palette.secondary, 0.16 + analysis.beatIntensity * 0.14);
        ctx.lineWidth = Math.max(6, Math.min(w, h) * (0.04 + (i % 3) * 0.018));
        ctx.beginPath();
        for (let s = 0; s <= 32; s++) {
          const x = (s / 32) * w;
          const y = h * (0.1 + t * 0.85) + Math.sin(s * 0.25 + time * 0.3 + i * 1.1) * h * 0.09 + Math.cos(s * 0.14 - i) * h * 0.05;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'glass-prism-dark') {
      ctx.fillStyle = '#070812';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + 920);
      for (let i = 0; i < 12; i++) {
        const px = rng() * w;
        const py = rng() * h;
        const pw = w * (0.18 + rng() * 0.24);
        const ph = h * (0.28 + rng() * 0.34);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate((rng() - 0.5) * 0.9 + time * 0.03 * (i % 2 === 0 ? 1 : -1));
        const g = ctx.createLinearGradient(-pw * 0.5, -ph * 0.5, pw * 0.5, ph * 0.5);
        g.addColorStop(0, hexWithAlpha(project.palette.primary, 0.12 + analysis.beatIntensity * 0.1));
        g.addColorStop(0.5, 'rgba(255,255,255,0.04)');
        g.addColorStop(1, hexWithAlpha(project.palette.secondary, 0.12));
        ctx.fillStyle = g;
        ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-pw * 0.5, -ph * 0.5, pw, ph);
        ctx.restore();
      }
    } else if (layer.style === 'stage-horizon-dark') {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#070412');
      sky.addColorStop(0.58, hexWithAlpha(project.palette.primary, 0.38));
      sky.addColorStop(0.62, '#0b0414');
      sky.addColorStop(1, '#030206');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      // Retro glowing sliced sun
      const sunR = Math.min(w, h) * (0.22 + analysis.beatIntensity * 0.02);
      const sunY = h * 0.44;
      const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
      sg.addColorStop(0, '#fde047');
      sg.addColorStop(0.55, project.palette.accent);
      sg.addColorStop(1, project.palette.primary);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w * 0.5, sunY, sunR, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = sg;
      ctx.fillRect(w * 0.5 - sunR, sunY - sunR, sunR * 2, sunR * 2);
      ctx.fillStyle = '#12061c';
      for (let k = 0; k < 6; k++) {
        ctx.fillRect(w * 0.5 - sunR, sunY + sunR * (0.1 + k * 0.14), sunR * 2, 3 + k * 2.5);
      }
      ctx.restore();
    } else if (layer.style === 'velvet-nebula') {
      ctx.fillStyle = '#05030b';
      ctx.fillRect(0, 0, w, h);
      const rng = createSeededRandom(project.seed + 930);
      for (let i = 0; i < 8; i++) {
        const bx = rng() * w;
        const by = rng() * h;
        const br = Math.hypot(w, h) * (0.28 + rng() * 0.25);
        const col = i % 3 === 0 ? project.palette.primary : i % 3 === 1 ? project.palette.accent : project.palette.secondary;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, hexWithAlpha(col, 0.22 + analysis.beatIntensity * 0.12));
        bg.addColorStop(1, 'transparent');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'carbon-weave') {
      ctx.fillStyle = '#0c0d11';
      ctx.fillRect(0, 0, w, h);
      const sz = 16;
      for (let y = 0; y < h; y += sz) {
        for (let x = 0; x < w; x += sz) {
          const alt = ((x / sz + y / sz) % 2) === 0;
          ctx.fillStyle = alt ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.28)';
          ctx.fillRect(x, y, sz * 0.5, sz);
          ctx.fillStyle = alt ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.03)';
          ctx.fillRect(x + sz * 0.5, y, sz * 0.5, sz);
        }
      }
    } else if (layer.style === 'light-alabaster') {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#fcfbfe');
      g.addColorStop(0.55, '#f2eef9');
      g.addColorStop(1, '#ece7f5');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.35, 0, w * 0.5, h * 0.35, Math.hypot(w, h) * 0.5);
      glow.addColorStop(0, hexWithAlpha(project.palette.primary, 0.14 + analysis.beatIntensity * 0.08));
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    } else if (layer.style === 'light-pastel-aurora') {
      ctx.fillStyle = '#fdf8fb';
      ctx.fillRect(0, 0, w, h);
      const blobs = [
        { x: 0.22 + Math.sin(time * 0.25) * 0.1, y: 0.25, c: '#c4b5fd' },
        { x: 0.78 + Math.cos(time * 0.2) * 0.1, y: 0.42, c: '#fbcfe8' },
        { x: 0.45, y: 0.78 + Math.sin(time * 0.22) * 0.08, c: '#bae6fd' },
      ];
      for (const b of blobs) {
        const bg = ctx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, Math.hypot(w, h) * (0.45 + analysis.beatIntensity * 0.05));
        bg.addColorStop(0, hexWithAlpha(b.c, 0.65));
        bg.addColorStop(1, 'transparent');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'light-editorial-grid') {
      ctx.fillStyle = '#faf7f2';
      ctx.fillRect(0, 0, w, h);
      const step = Math.max(28, Math.round(Math.min(w, h) / 14));
      ctx.strokeStyle = 'rgba(30, 27, 45, 0.075)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y <= h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    } else if (layer.style === 'light-marble-paper') {
      ctx.fillStyle = '#f8f5f0';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 10; i++) {
        const t = i / 10;
        ctx.strokeStyle = hexWithAlpha(i % 2 === 0 ? '#94a3b8' : project.palette.primary, 0.11);
        ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.015);
        ctx.beginPath();
        for (let s = 0; s <= 28; s++) {
          const x = (s / 28) * w;
          const y = h * (0.06 + t * 0.88) + Math.sin(s * 0.28 + i * 1.3) * h * 0.06;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'light-sunburst') {
      ctx.fillStyle = '#fff9f0';
      ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5;
      const cy = h * 0.45;
      const rays = 16;
      const maxR = Math.hypot(w, h) * 0.8;
      const rot = time * 0.04;
      for (let i = 0; i < rays; i++) {
        if (i % 2 !== 0) continue;
        const a0 = (i / rays) * Math.PI * 2 + rot;
        const a1 = ((i + 0.9) / rays) * Math.PI * 2 + rot;
        ctx.fillStyle = hexWithAlpha(project.palette.secondary, 0.12 + analysis.beatIntensity * 0.06);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
    } else if (layer.style === 'light-minimal-waves') {
      ctx.fillStyle = '#f3f7fb';
      ctx.fillRect(0, 0, w, h);
      const colors = [hexWithAlpha(project.palette.primary, 0.14), hexWithAlpha(project.palette.secondary, 0.18), hexWithAlpha(project.palette.accent, 0.14)];
      for (let i = 0; i < 3; i++) {
        const baseY = h * (0.58 + i * 0.13);
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let s = 0; s <= 32; s++) {
          const t = s / 32;
          const y = baseY + Math.sin(t * Math.PI * 2.5 + time * (0.5 + i * 0.15) + i * 1.4) * (20 + analysis.beatIntensity * 18);
          ctx.lineTo(t * w, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
    } else if (layer.style === 'holographic-silk-dark') {
      ctx.fillStyle = '#070510';
      ctx.fillRect(0, 0, w, h);
      const hues = ['#7c3aed', '#ec4899', '#06b6d4', '#f59e0b', '#818cf8', '#2dd4bf'];
      for (let i = 0; i < 6; i++) {
        const phase = time * 0.28 + i * 0.9;
        const grad = ctx.createLinearGradient(0, h * (i * 0.16), w, h * (0.28 + i * 0.14));
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(0.45, hexWithAlpha(hues[i], 0.28 + analysis.beatIntensity * 0.18));
        grad.addColorStop(0.65, hexWithAlpha(hues[(i + 2) % hues.length], 0.2 + analysis.beatIntensity * 0.14));
        grad.addColorStop(1, 'transparent');
        ctx.fillStyle = grad;
        ctx.beginPath();
        for (let s = 0; s <= 28; s++) {
          const t = s / 28;
          const y = h * (0.08 + i * 0.16) + Math.sin(t * Math.PI * 2.2 + phase) * h * (0.075 + analysis.beatIntensity * 0.025);
          if (s === 0) ctx.moveTo(t * w, y);
          else ctx.lineTo(t * w, y);
        }
        for (let s = 28; s >= 0; s--) {
          const t = s / 28;
          const y = h * (0.2 + i * 0.16) + Math.cos(t * Math.PI * 2.0 + phase * 0.9) * h * 0.08;
          ctx.lineTo(t * w, y);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = hexWithAlpha('#f8fafc', 0.08 + analysis.beatIntensity * 0.06);
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        for (let s = 0; s <= 28; s++) {
          const t = s / 28;
          const y = h * (0.18 + i * 0.2) + Math.sin(t * Math.PI * 2.4 + time * 0.35 + i * 1.1) * h * 0.065;
          if (s === 0) ctx.moveTo(t * w, y);
          else ctx.lineTo(t * w, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'obsidian-liquid-gold') {
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#090708');
      base.addColorStop(0.5, '#120d10');
      base.addColorStop(1, '#050406');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      // Soft dark smoked marble plumes
      const rng = createSeededRandom(project.seed + 940);
      for (let i = 0; i < 5; i++) {
        const bx = rng() * w;
        const by = rng() * h;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, Math.hypot(w, h) * 0.42);
        bg.addColorStop(0, 'rgba(72, 48, 22, 0.22)');
        bg.addColorStop(1, 'transparent');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
      // Molten metallic gold veins
      for (let i = 0; i < 8; i++) {
        const tBase = i / 7;
        const gold = ctx.createLinearGradient(0, 0, w, h);
        gold.addColorStop(0, 'rgba(217, 119, 6, 0.1)');
        gold.addColorStop(0.35, `rgba(251, 191, 36, ${(0.24 + analysis.beatIntensity * 0.28).toFixed(3)})`);
        gold.addColorStop(0.65, `rgba(254, 240, 138, ${(0.2 + analysis.beatIntensity * 0.24).toFixed(3)})`);
        gold.addColorStop(1, 'rgba(180, 83, 9, 0.08)');
        ctx.strokeStyle = gold;
        ctx.lineWidth = Math.max(1.5, Math.min(w, h) * (i % 3 === 0 ? 0.0085 : 0.0032));
        ctx.beginPath();
        for (let s = 0; s <= 32; s++) {
          const t = s / 32;
          const x = t * w;
          const y = h * (0.04 + tBase * 0.92)
            + Math.sin(t * 4.5 + i * 1.45 + time * 0.18) * h * 0.095
            + Math.cos(t * 9.2 - i * 0.7) * h * 0.025;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'prism-refraction-dark') {
      ctx.fillStyle = '#05060f';
      ctx.fillRect(0, 0, w, h);
      // Rainbow caustic dispersion rays from faceted prism center
      const ox = w * 0.42;
      const oy = h * 0.34;
      const rayColors = ['#38bdf8', '#818cf8', '#e879f9', '#fb7185', '#fbbf24', '#2dd4bf'];
      for (let i = 0; i < rayColors.length; i++) {
        const ang = -0.35 + i * 0.16 + Math.sin(time * 0.22 + i) * 0.035;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(ang);
        const rg = ctx.createLinearGradient(0, 0, Math.hypot(w, h) * 0.85, 0);
        rg.addColorStop(0, hexWithAlpha(rayColors[i], 0.32 + analysis.beatIntensity * 0.2));
        rg.addColorStop(0.55, hexWithAlpha(rayColors[i], 0.1));
        rg.addColorStop(1, 'transparent');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(Math.hypot(w, h) * 0.95, -Math.min(w, h) * 0.16);
        ctx.lineTo(Math.hypot(w, h) * 0.95, Math.min(w, h) * 0.16);
        ctx.lineTo(0, 10);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // Faceted glass shards
      const rng = createSeededRandom(project.seed + 950);
      for (let i = 0; i < 11; i++) {
        const sx = rng() * w;
        const sy = rng() * h;
        const sz = Math.min(w, h) * (0.14 + rng() * 0.18);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rng() * Math.PI * 2 + time * 0.025 * (i % 2 === 0 ? 1 : -1));
        const fg = ctx.createLinearGradient(-sz * 0.5, -sz * 0.5, sz * 0.5, sz * 0.5);
        fg.addColorStop(0, hexWithAlpha('#ffffff', 0.09 + analysis.beatIntensity * 0.07));
        fg.addColorStop(0.5, hexWithAlpha(rayColors[i % rayColors.length], 0.08));
        fg.addColorStop(1, 'rgba(255,255,255,0.01)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.65);
        ctx.lineTo(sz * 0.58, sz * 0.42);
        ctx.lineTo(-sz * 0.55, sz * 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexWithAlpha('#e0f2fe', 0.18 + analysis.beatIntensity * 0.14);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    } else if (layer.style === 'cyber-tunnel-grid') {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040511');
      sky.addColorStop(0.55, '#0c0b24');
      sky.addColorStop(1, '#040714');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      // Perspective cyber matrix rings / data corridors
      const cx = w * 0.5;
      const cy = h * 0.46;
      const count = 11;
      for (let i = 0; i < count; i++) {
        const prog = ((i / count + time * 0.18) % 1);
        const sc = 0.08 + prog * prog * 1.15;
        const rw = w * sc;
        const rh = h * sc * 0.85;
        const a = Math.sin(prog * Math.PI) * (0.22 + analysis.beatIntensity * 0.32);
        ctx.strokeStyle = hexWithAlpha(i % 2 === 0 ? project.palette.secondary : project.palette.primary, a);
        ctx.lineWidth = 1 + prog * 2;
        ctx.strokeRect(cx - rw * 0.5, cy - rh * 0.5, rw, rh);
      }
      // Corner converging rail beams
      ctx.strokeStyle = hexWithAlpha(project.palette.secondary, 0.24 + analysis.beatIntensity * 0.2);
      ctx.lineWidth = 1.2;
      for (const [tx, ty] of [[0, 0], [w, 0], [w, h], [0, h], [w * 0.5, 0], [w * 0.5, h], [0, h * 0.5], [w, h * 0.5]]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      // Falling vertical data streams
      const rng = createSeededRandom(project.seed + 960);
      for (let i = 0; i < 18; i++) {
        const dx = rng() * w;
        const speed = 45 + rng() * 95;
        const dy = ((rng() * h + time * speed) % (h + 120)) - 60;
        const seg = 28 + rng() * 64;
        const dg = ctx.createLinearGradient(0, dy, 0, dy + seg);
        dg.addColorStop(0, 'transparent');
        dg.addColorStop(1, hexWithAlpha(i % 2 === 0 ? '#22d3ee' : '#a855f7', 0.38 + analysis.beatIntensity * 0.28));
        ctx.strokeStyle = dg;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx, dy + seg);
        ctx.stroke();
      }
    } else if (layer.style === 'chromatic-smoke-dark') {
      ctx.fillStyle = '#06050a';
      ctx.fillRect(0, 0, w, h);
      const puffs = [
        { x: 0.24, y: 0.3, r: 0.52, c: '#7c3aed', sx: 0.08, sp: 0.22 },
        { x: 0.78, y: 0.28, r: 0.48, c: '#ec4899', sx: -0.09, sp: 0.18 },
        { x: 0.52, y: 0.62, r: 0.54, c: '#06b6d4', sx: 0.07, sp: 0.25 },
        { x: 0.28, y: 0.82, r: 0.44, c: '#f59e0b', sx: 0.06, sp: 0.2 },
        { x: 0.76, y: 0.78, r: 0.46, c: '#6366f1', sx: -0.07, sp: 0.16 },
      ];
      for (const p of puffs) {
        const px = (p.x + Math.sin(time * p.sp) * p.sx) * w;
        const py = (p.y + Math.cos(time * p.sp * 1.15) * 0.06) * h;
        const rad = Math.hypot(w, h) * p.r * (0.94 + analysis.beatIntensity * 0.12);
        const sg = ctx.createRadialGradient(px, py, 0, px, py, rad);
        sg.addColorStop(0, hexWithAlpha(p.c, 0.32 + analysis.beatIntensity * 0.16));
        sg.addColorStop(0.55, hexWithAlpha(p.c, 0.11));
        sg.addColorStop(1, 'transparent');
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, w, h);
      }
    } else if (layer.style === 'midnight-voronoi-dark') {
      ctx.fillStyle = '#060814';
      ctx.fillRect(0, 0, w, h);
      const cols = 6;
      const rows = 9;
      const cw = w / cols;
      const ch = h / rows;
      const rng = createSeededRandom(project.seed + 970);
      const pts: Array<Array<{ x: number; y: number }>> = [];
      for (let r = 0; r <= rows; r++) {
        const row: Array<{ x: number; y: number }> = [];
        for (let c = 0; c <= cols; c++) {
          const edgeX = c === 0 || c === cols;
          const edgeY = r === 0 || r === rows;
          row.push({
            x: c * cw + (edgeX ? 0 : (rng() - 0.5) * cw * 0.68),
            y: r * ch + (edgeY ? 0 : (rng() - 0.5) * ch * 0.68),
          });
        }
        pts.push(row);
      }
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = pts[r][c];
          const b = pts[r][c + 1];
          const d = pts[r + 1][c];
          const e = pts[r + 1][c + 1];
          const tris = [[a, b, e], [a, e, d]];
          for (const tri of tris) {
            const shade = 0.04 + rng() * 0.12 + (Math.sin(time * 0.8 + r + c) * 0.5 + 0.5) * analysis.beatIntensity * 0.1;
            const col = rng() > 0.5 ? project.palette.primary : project.palette.secondary;
            ctx.fillStyle = hexWithAlpha(col, shade);
            ctx.beginPath();
            ctx.moveTo(tri[0].x, tri[0].y);
            ctx.lineTo(tri[1].x, tri[1].y);
            ctx.lineTo(tri[2].x, tri[2].y);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = hexWithAlpha('#cbd5e1', 0.09 + analysis.beatIntensity * 0.09);
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    } else if (layer.style === 'light-liquid-marble') {
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#fcfaf7');
      base.addColorStop(0.5, '#f5f0f9');
      base.addColorStop(1, '#eef5fa');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const ribbons = ['#c4b5fd', '#f9a8d4', '#93c5fd', '#fcd34d', '#a5b4fc'];
      for (let i = 0; i < 11; i++) {
        const tBase = i / 10;
        ctx.strokeStyle = hexWithAlpha(ribbons[i % ribbons.length], i % 3 === 0 ? 0.36 : 0.22);
        ctx.lineWidth = Math.max(8, Math.min(w, h) * (0.025 + (i % 4) * 0.015));
        ctx.beginPath();
        for (let s = 0; s <= 32; s++) {
          const t = s / 32;
          const x = t * w;
          const y = h * (0.04 + tBase * 0.92)
            + Math.sin(t * 4.2 + i * 1.15 + time * 0.2) * h * 0.09
            + Math.cos(t * 8.1 - i * 0.65) * h * 0.03;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // Fine champagne-gold veining lines
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = `rgba(217, 169, 78, ${(0.24 + analysis.beatIntensity * 0.16).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let s = 0; s <= 32; s++) {
          const t = s / 32;
          const y = h * (0.14 + i * 0.18) + Math.sin(t * 4.8 + i * 1.7 + time * 0.2) * h * 0.08;
          if (s === 0) ctx.moveTo(t * w, y);
          else ctx.lineTo(t * w, y);
        }
        ctx.stroke();
      }
    } else if (layer.style === 'light-prism-crystal') {
      ctx.fillStyle = '#f8f9fc';
      ctx.fillRect(0, 0, w, h);
      const pastelRays = ['#a5f3fc', '#c4b5fd', '#fbcfe8', '#fde68a', '#a7f3d0'];
      for (let i = 0; i < pastelRays.length; i++) {
        const ang = -0.4 + i * 0.2 + Math.sin(time * 0.2 + i) * 0.03;
        ctx.save();
        ctx.translate(w * 0.18, h * 0.26);
        ctx.rotate(ang);
        const rg = ctx.createLinearGradient(0, 0, Math.hypot(w, h) * 0.9, 0);
        rg.addColorStop(0, hexWithAlpha(pastelRays[i], 0.42 + analysis.beatIntensity * 0.14));
        rg.addColorStop(1, 'transparent');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(Math.hypot(w, h), -Math.min(w, h) * 0.16);
        ctx.lineTo(Math.hypot(w, h), Math.min(w, h) * 0.16);
        ctx.lineTo(0, 14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      const rng = createSeededRandom(project.seed + 980);
      for (let i = 0; i < 10; i++) {
        const sx = rng() * w;
        const sy = rng() * h;
        const sz = Math.min(w, h) * (0.14 + rng() * 0.18);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rng() * Math.PI * 2 + time * 0.02 * (i % 2 === 0 ? 1 : -1));
        ctx.fillStyle = hexWithAlpha('#ffffff', 0.42);
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.62);
        ctx.lineTo(sz * 0.56, sz * 0.4);
        ctx.lineTo(-sz * 0.54, sz * 0.34);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexWithAlpha(pastelRays[i % pastelRays.length], 0.55);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    } else if (layer.style === 'light-cyber-blueprint') {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#f3f7fd');
      bg.addColorStop(1, '#eaeff9');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      const step = Math.max(32, Math.round(Math.min(w, h) / 14));
      ctx.strokeStyle = 'rgba(79, 70, 229, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y <= h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      const rng = createSeededRandom(project.seed + 990);
      ctx.strokeStyle = hexWithAlpha('#4f46e5', 0.24 + analysis.beatIntensity * 0.22);
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 18; i++) {
        let px = Math.floor(rng() * (w / step)) * step;
        let py = Math.floor(rng() * (h / step)) * step;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let k = 0; k < 3; k++) {
          const d = Math.floor(rng() * 4);
          if (d === 0) px += step;
          else if (d === 1) py += step;
          else if (d === 2) { px += step; py += step; }
          else px -= step;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.fillStyle = hexWithAlpha(i % 2 === 0 ? '#06b6d4' : '#7c3aed', 0.55 + analysis.beatIntensity * 0.3);
        ctx.beginPath();
        ctx.arc(px, py, 3.2 + analysis.beatIntensity * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (layer.style === 'light-holo-pearl') {
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#fdfbff');
      base.addColorStop(0.5, '#f8f4fb');
      base.addColorStop(1, '#f1f8fb');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const pearls = [
        { x: 0.2, y: 0.2, c: '#e9d5ff' },
        { x: 0.82, y: 0.32, c: '#fbcfe8' },
        { x: 0.32, y: 0.72, c: '#bae6fd' },
        { x: 0.78, y: 0.8, c: '#a7f3d0' },
        { x: 0.5, y: 0.45, c: '#fef3c7' },
      ];
      for (let i = 0; i < pearls.length; i++) {
        const p = pearls[i];
        const px = (p.x + Math.sin(time * 0.24 + i) * 0.08) * w;
        const py = (p.y + Math.cos(time * 0.2 + i * 1.2) * 0.06) * h;
        const g = ctx.createRadialGradient(px, py, 0, px, py, Math.hypot(w, h) * 0.46);
        g.addColorStop(0, hexWithAlpha(p.c, 0.72));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      // Subtle iridescent diagonal sheen
      const sx = ((time * 0.14) % 1.6 - 0.3) * w;
      const sheen = ctx.createLinearGradient(sx - 180, 0, sx + 180, h * 0.45);
      sheen.addColorStop(0, 'transparent');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0.45)');
      sheen.addColorStop(1, 'transparent');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, w, h);
    } else if (layer.style === 'light-terrazzo-modern') {
      ctx.fillStyle = '#faf6f0';
      ctx.fillRect(0, 0, w, h);
      const colors = ['#d6c7f7', '#f7bfd4', '#bae0f5', '#f6d5a3', '#a7d7c5', '#475569'];
      const rng = createSeededRandom(project.seed + 1000);
      for (let i = 0; i < 48; i++) {
        const tx = rng() * w;
        const ty = rng() * h;
        const r = Math.min(w, h) * (0.015 + rng() * 0.028);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(rng() * Math.PI * 2 + Math.sin(time * 0.4 + i) * 0.05);
        ctx.fillStyle = hexWithAlpha(colors[i % colors.length], i % 6 === 5 ? 0.38 : 0.65);
        ctx.beginPath();
        const sides = 3 + (i % 3);
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2;
          const rr = r * (0.7 + rng() * 0.55);
          if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
          else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (layer.style === 'light-golden-silk') {
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#fffdf9');
      base.addColorStop(0.55, '#fbf3e4');
      base.addColorStop(1, '#f7ead6');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 7; i++) {
        const phase = time * 0.22 + i * 0.85;
        const sg = ctx.createLinearGradient(0, h * (i * 0.14), w, h * (0.28 + i * 0.12));
        sg.addColorStop(0, 'rgba(251, 191, 36, 0.02)');
        sg.addColorStop(0.5, `rgba(217, 155, 62, ${(0.18 + analysis.beatIntensity * 0.12).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(251, 191, 36, 0.02)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        for (let s = 0; s <= 28; s++) {
          const t = s / 28;
          const y = h * (0.06 + i * 0.14) + Math.sin(t * Math.PI * 2 + phase) * h * 0.08;
          if (s === 0) ctx.moveTo(t * w, y);
          else ctx.lineTo(t * w, y);
        }
        for (let s = 28; s >= 0; s--) {
          const t = s / 28;
          const y = h * (0.16 + i * 0.14) + Math.cos(t * Math.PI * 1.9 + phase) * h * 0.075;
          ctx.lineTo(t * w, y);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.filter = 'none';

    if (layer.overlayOpacity > 0.01) {
      ctx.fillStyle = hexWithAlpha(layer.overlayColor, layer.overlayOpacity);
      ctx.fillRect(0, 0, w, h);
    }

    if (layer.vignette > 0.02) {
      const r = Math.hypot(w, h) * 0.56;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, r * 0.35, w * 0.5, h * 0.5, r);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${Math.min(0.95, layer.vignette * 0.85)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private renderVisualizationLayer(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: VisualizationLayer,
    project: Project,
    analysis: AudioAnalysisFrame,
    time: number,
    dt: number,
    trackMeta: { title: string; artist: string; album: string; duration: number },
    media: CompositionMediaCache,
    qualityScale: number,
    reducedMotion: boolean,
    isExport: boolean,
    isLightBg: boolean,
    beatGrid: BeatGrid | null,
  ): void {
    if (usesSequence(layer)) {
      const { sequence, ...own } = layer;
      const moment = resolveSequence(sequence, time, beatGrid);
      const styleAt = (i: number): VisualizationLayer =>
        i === 0 ? own : { ...own, pluginId: sequence.items[i - 1].pluginId, config: sequence.items[i - 1].config };
      const paint = (i: number, alpha: number, scale: number) => {
        if (alpha <= 0.01) return;
        ctx.save();
        ctx.globalAlpha *= alpha;
        this.handoverAlpha = alpha;
        ctx.scale(scale, scale);
        this.renderVisualizationLayer(ctx, boxW, boxH, styleAt(i), project, analysis, time, dt, trackMeta, media, qualityScale, reducedMotion, isExport, isLightBg, null);
        this.handoverAlpha = 1;
        ctx.restore();
      };
      const ease = 1 - Math.pow(1 - moment.blend, 3);
      const zoom = sequence.transition === 'zoom' && !reducedMotion;
      if (ease < 1) paint(moment.previous, 1 - ease, zoom ? 1 + ease * 0.16 : 1);
      paint(moment.index, Math.max(0.02, ease), zoom ? 0.86 + ease * 0.14 : 1);
      return;
    }
    const rw = Math.max(64, Math.round(boxW));
    const rh = Math.max(64, Math.round(boxH));
    const off = this.ensureLayerCanvas(rw, rh);
    const octx = off.getContext('2d');
    if (!octx) return;

    octx.clearRect(0, 0, rw, rh);
    const renderer = this.getOrCreateVizRenderer(layer, rw, rh);
    const glowVal = evaluateKeyframes(layer.keyframes, 'glowIntensity', time, layer.glowIntensity);
    const plugin = getVisualizerById(layer.pluginId);

    renderer.render({
      ctx: octx,
      width: rw,
      height: rh,
      analysis,
      palette: layer.paletteOverride ?? project.palette,
      colorMode: layer.colorMode,
      solidColor: layer.solidColor,
      gradientAngle: layer.gradientAngle,
      gradientSpeed: layer.gradientSpeed,
      config: layer.config,
      time,
      dt,
      seed: layer.seed,
      artwork: media.artwork,
      trackInfo: { ...trackMeta, currentTime: time },
      qualityScale,
      reducedMotion,
      isExport,
    });

    // Subtle universal beat-pop micro-scale + dim-to-bright luminance flare on EVERY visualizer (incl. 3D)
    const beatPower = Math.min(1.5, layer.reactivity.beatIntensity);
    const beatVal = Math.min(1, analysis.beatIntensity * beatPower);
    const skipPop = plugin.is3D || plugin.category === 'grid';
    const beatScale = !reducedMotion && !skipPop ? 1 + beatVal * 0.032 : 1;
    const drawW = boxW * beatScale;
    const drawH = boxH * beatScale;

    // Fast downsampled layer glow surging dim -> bright right on every beat (capped at 480px edge for 4K safety)
    const useFastGlow =
      (glowVal > 0.04 || beatVal > 0.12) &&
      plugin.id !== 'bars-neon' &&
      plugin.id !== 'wave-neon' &&
      plugin.id !== 'particles-lightning';
    if (useFastGlow) {
      const effectiveGlow = Math.min(1, glowVal * 0.65 + beatVal * 0.55);
      const glowScale = Math.min(0.25, 480 / Math.max(1, boxW, boxH));
      const gw = Math.max(32, Math.round(boxW * glowScale));
      const gh = Math.max(32, Math.round(boxH * glowScale));
      const glowCanvas = this.ensureGlowCanvas(gw, gh);
      const gctx = glowCanvas.getContext('2d');
      if (gctx) {
        gctx.clearRect(0, 0, gw, gh);
        gctx.save();
        gctx.filter = `blur(${Math.max(2, Math.round(2 + effectiveGlow * 4.5))}px)`;
        gctx.drawImage(off, 0, 0, gw, gh);
        gctx.restore();
        ctx.save();
        // On dark backgrounds use additive glow; on light backgrounds use subtle tinted depth shadow so colors stay vivid (never washed white!)
        ctx.globalCompositeOperation = isLightBg ? 'multiply' : 'lighter';
        ctx.globalAlpha = isLightBg
          ? Math.min(0.32, 0.08 + effectiveGlow * 0.24) * this.handoverAlpha
          : Math.min(0.76, 0.06 + effectiveGlow * 0.68) * this.handoverAlpha;
        ctx.drawImage(glowCanvas, 0, 0, gw, gh, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        ctx.restore();
      }
    }

    // Subtle dim between beats -> crisp full brightness peak on every beat
    ctx.save();
    if (!reducedMotion) {
      ctx.globalAlpha *= Math.min(1, 0.84 + beatVal * 0.16);
    }
    ctx.drawImage(off, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    // Extra incandescent bright pass right at peak hits on dark backgrounds only
    if (!reducedMotion && !isLightBg && beatVal > 0.32 && plugin.category !== 'special') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.32, (beatVal - 0.32) * 0.42) * this.handoverAlpha;
      ctx.drawImage(off, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    }
    ctx.restore();
  }

  private renderImageLayer(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: ImageLayer,
    project: Project,
    analysis: AudioAnalysisFrame,
    time: number,
    media: CompositionMediaCache,
  ): void {
    const bandEnergy = getBandValue(analysis, layer.reactivity.band);
    const inten = layer.animationIntensity;

    let animScale = 1;
    let animRot = 0;
    let animY = 0;
    let animAlpha = 1;
    let shakeX = 0;
    let shakeY = 0;

    switch (layer.animation) {
      case 'bass-pulse':
        animScale = 1 + analysis.bands.bass * 0.1 * inten;
        break;
      case 'beat-pulse':
        animScale = 1 + analysis.beatIntensity * 0.12 * inten;
        break;
      case 'smooth-scale':
        animScale = 1 + bandEnergy * 0.08 * inten;
        break;
      case 'rotation':
        animRot = time * 0.45 * inten;
        break;
      case 'floating':
        animY = Math.sin(time * 1.4) * 10 * inten;
        break;
      case 'opacity-pulse':
        animAlpha = Math.max(0.25, 0.72 + analysis.beatIntensity * 0.28 * inten);
        break;
      case 'subtle-shake':
        shakeX = Math.sin(time * 38) * analysis.beatIntensity * 6 * inten;
        shakeY = Math.cos(time * 43) * analysis.beatIntensity * 4 * inten;
        break;
      default:
        break;
    }

    ctx.save();
    ctx.translate(shakeX, animY + shakeY);
    ctx.rotate(animRot);
    ctx.scale(animScale, animScale);
    ctx.globalAlpha *= animAlpha;

    const img =
      layer.source === 'artwork'
        ? media.artwork
        : layer.assetId
          ? media.images.get(layer.assetId)
          : media.artwork;

    const hw = boxW * 0.5;
    const hh = boxH * 0.5;

    const buildMask = () => buildMaskPath(ctx, -hw, -hh, boxW, boxH, layer.mask, layer.borderRadius);

    if (layer.glowIntensity > 0.02 || layer.shadowBlur > 0.5) {
      ctx.save();
      ctx.shadowColor =
        layer.glowIntensity > 0.02 ? layer.glowColor || project.palette.primary : layer.shadowColor;
      ctx.shadowBlur =
        layer.glowIntensity > 0.02
          ? layer.glowIntensity * (28 + (layer.animation === 'glow-pulse' ? analysis.beatIntensity * 24 : 0))
          : layer.shadowBlur;
      buildMask();
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    buildMask();
    ctx.clip();
    if (img) {
      const iw = 'naturalWidth' in img ? img.naturalWidth || img.width : img.width;
      const ih = 'naturalHeight' in img ? img.naturalHeight || img.height : img.height;
      const r = computeFitRect(boxW, boxH, iw, ih, layer.fitMode);
      ctx.drawImage(img, -hw + r.x, -hh + r.y, r.width, r.height);
    } else {
      // Crisp tasteful album art placeholder
      const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
      g.addColorStop(0, project.palette.primary);
      g.addColorStop(1, project.palette.secondary);
      ctx.fillStyle = g;
      ctx.fillRect(-hw, -hh, boxW, boxH);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(-hw, -hh, boxW, boxH);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = `600 ${Math.round(Math.min(boxW, boxH) * 0.24)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('♪', 0, 2);
    }
    if (layer.overlayOpacity > 0.01) {
      ctx.fillStyle = hexWithAlpha(layer.overlayColor, layer.overlayOpacity);
      ctx.fillRect(-hw, -hh, boxW, boxH);
    }
    ctx.restore();

    if (layer.borderWidth > 0) {
      buildMask();
      ctx.strokeStyle = layer.borderColor;
      ctx.lineWidth = layer.borderWidth;
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderVideoLayer(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: VideoLayer,
    media: CompositionMediaCache,
  ): void {
    if (!layer.assetId) return;
    const vid = media.videos.get(layer.assetId);
    if (!vid || vid.readyState < 2) return;
    ctx.save();
    if (layer.blur > 0) ctx.filter = `blur(${layer.blur}px)`;
    const r = computeFitRect(boxW, boxH, vid.videoWidth || boxW, vid.videoHeight || boxH, layer.fitMode);
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, layer.borderRadius * Math.min(boxW, boxH) * 0.5);
    ctx.clip();
    ctx.drawImage(vid, -boxW * 0.5 + r.x, -boxH * 0.5 + r.y, r.width, r.height);
    ctx.restore();
  }

  private renderTextLayer(
    ctx: CanvasRenderingContext2D,
    _boxW: number,
    _boxH: number,
    canvasW: number,
    canvasH: number,
    layer: TextLayer,
    project: Project,
    analysis: AudioAnalysisFrame,
    time: number,
    trackMeta: { title: string; artist: string; album: string; duration: number },
    isLightBg: boolean,
  ): void {
    let rawText = layer.text;
    let activeLyricLineIndex = -1;
    if (layer.source === 'track-title') rawText = trackMeta.title || layer.text || 'Untitled Track';
    else if (layer.source === 'artist-name') rawText = trackMeta.artist || '';
    else if (layer.source === 'album-name') rawText = trackMeta.album || layer.text || '';
    else if (layer.source === 'channel-name') rawText = project.channelName || layer.text || '';
    else if (layer.source === 'username') rawText = project.socialHandle || layer.text || '';
    else if (layer.source === 'timestamp') rawText = `${formatTime(time)} / ${formatTime(trackMeta.duration)}`;
    else if (layer.source === 'lyrics') {
      activeLyricLineIndex = findActiveLyricIndex(project.lyrics, time);
      if (activeLyricLineIndex < 0) return;
      const current = project.lyrics[activeLyricLineIndex];
      const next = project.lyrics[activeLyricLineIndex + 1];
      if (layer.lyricMode === 'two-line' && next) {
        rawText = `${current.text}\n${next.text}`;
      } else {
        rawText = current.text;
      }
    }

    if (!rawText) return;

    // Text animations
    let animAlpha = 1;
    let animScale = 1;
    let animOffsetY = 0;
    let displayText = rawText;
    const inten = layer.animationIntensity || 1;
    if (layer.animation === 'fade-in') animAlpha = Math.min(1, time / 1.2);
    else if (layer.animation === 'fade-out') animAlpha = Math.max(0, Math.min(1, (trackMeta.duration - time) / 1.2));
    else if (layer.animation === 'beat-pulse') animScale = 1 + analysis.beatIntensity * 0.08 * inten;
    else if (layer.animation === 'floating') animOffsetY = Math.sin(time * 1.5) * 6 * inten;
    else if (layer.animation === 'typewriter' || layer.animation === 'character-reveal') {
      const chars = Math.max(1, Math.floor((time * 12) % (rawText.length + 12)));
      displayText = rawText.slice(0, Math.min(rawText.length, chars));
    } else if (layer.animation === 'scale-in') {
      animScale = 0.75 + Math.min(0.25, time * 0.35);
    }

    const fontPx = Math.max(10, (Math.min(canvasW, canvasH) * layer.fontSize) / 100);
    ctx.save();
    ctx.translate(0, animOffsetY);
    ctx.scale(animScale, animScale);
    ctx.globalAlpha *= animAlpha;

    ctx.font = `${layer.fontStyle} ${layer.fontWeight} ${fontPx.toFixed(1)}px ${layer.fontFamily}`;
    ctx.textAlign = layer.align;
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.letterSpacing}px`;
    }

    const maxPxWidth = Math.max(60, layer.maxWidth * canvasW);
    const lines = layer.wrap
      ? wrapUnicodeLines(ctx, displayText, maxPxWidth)
      : displayText.split('\n');
    const lineStep = fontPx * (layer.lineHeight || 1.25);
    const totalH = lines.length * lineStep;

    if (layer.backgroundOpacity > 0.01) {
      let maxMeasured = 0;
      for (const l of lines) maxMeasured = Math.max(maxMeasured, ctx.measureText(l).width);
      const pad = layer.backgroundPadding;
      const rectX =
        layer.align === 'left'
          ? -pad
          : layer.align === 'right'
            ? -maxMeasured - pad
            : -maxMeasured * 0.5 - pad;
      ctx.fillStyle = hexWithAlpha(layer.backgroundHighlight, layer.backgroundOpacity);
      ctx.beginPath();
      ctx.roundRect(rectX, -totalH * 0.5 - pad, maxMeasured + pad * 2, totalH + pad * 2, 8);
      ctx.fill();
    }

    if (layer.glowIntensity > 0.02 || layer.shadowBlur > 0) {
      ctx.shadowColor =
        layer.glowIntensity > 0.02 ? layer.glowColor || project.palette.primary : layer.shadowColor;
      ctx.shadowBlur =
        layer.glowIntensity > 0.02
          ? layer.glowIntensity * (22 + (layer.animation === 'glow-pulse' ? analysis.beatIntensity * 18 : 0))
          : layer.shadowBlur;
    }

    // Keep text readable on both light and dark social media backgrounds automatically
    const adaptiveTextColor =
      isLightBg && isLightColor(layer.color)
        ? '#1a1523'
        : !isLightBg && !isLightColor(layer.color)
          ? '#f8fafc'
          : layer.color;

    const fillStyle = layer.useGradient
      ? (() => {
          const g = ctx.createLinearGradient(-maxPxWidth * 0.4, 0, maxPxWidth * 0.4, 0);
          for (const s of layer.gradientStops) g.addColorStop(Math.max(0, Math.min(1, s.offset)), s.color);
          return g;
        })()
      : adaptiveTextColor;

    lines.forEach((line, i) => {
      const ly = -totalH * 0.5 + lineStep * (i + 0.5);
      if (layer.strokeWidth > 0) {
        ctx.strokeStyle = layer.strokeColor;
        ctx.lineWidth = layer.strokeWidth;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, 0, ly);
      }
      ctx.fillStyle = fillStyle;
      ctx.fillText(line, 0, ly);
    });

    ctx.restore();
  }

  private renderShapeLayer(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: ShapeLayer,
    analysis: AudioAnalysisFrame,
  ): void {
    const pulse = 1 + analysis.beatIntensity * layer.pulseWithBeat * 0.14;
    const hw = boxW * 0.5 * pulse;
    const hh = boxH * 0.5 * pulse;
    const r = Math.min(hw, hh);

    ctx.beginPath();
    if (layer.shape === 'rect') {
      ctx.roundRect(-hw, -hh, hw * 2, hh * 2, layer.borderRadius * r);
    } else if (layer.shape === 'circle' || layer.shape === 'ring') {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    } else if (layer.shape === 'diamond') {
      ctx.moveTo(0, -hh);
      ctx.lineTo(hw, 0);
      ctx.lineTo(0, hh);
      ctx.lineTo(-hw, 0);
      ctx.closePath();
    } else if (layer.shape === 'triangle') {
      ctx.moveTo(0, -hh);
      ctx.lineTo(hw, hh);
      ctx.lineTo(-hw, hh);
      ctx.closePath();
    } else if (layer.shape === 'hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.moveTo(-hw, 0);
      ctx.lineTo(hw, 0);
    }

    if (layer.fillOpacity > 0.01 && layer.shape !== 'ring' && layer.shape !== 'line') {
      ctx.fillStyle = hexWithAlpha(layer.fillColor, layer.fillOpacity);
      ctx.fill();
    }
    if (layer.strokeWidth > 0) {
      ctx.strokeStyle = layer.strokeColor;
      ctx.lineWidth = layer.strokeWidth;
      ctx.stroke();
    }
  }

  private renderParticleOverlay(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: ParticleOverlayLayer,
    analysis: AudioAnalysisFrame,
    time: number,
    reducedMotion: boolean,
  ): void {
    const rng = createSeededRandom(layer.seed);
    const count = reducedMotion ? Math.min(24, layer.count) : layer.count;
    const hw = boxW * 0.5;
    const hh = boxH * 0.5;

    for (let i = 0; i < count; i++) {
      const bx = (rng() - 0.5) * boxW * layer.spread;
      const by = (rng() - 0.5) * boxH * layer.spread;
      const ph = rng() * Math.PI * 2;
      const spd = (0.3 + rng() * 0.9) * layer.speed;
      const px = bx + Math.sin(time * spd + ph) * 28;
      const py = ((by - time * 26 * spd + hh * 2) % Math.max(10, boxH)) - hh;
      const pr = layer.size * (0.45 + rng() * 0.85) * (layer.beatEmission ? 1 + analysis.beatIntensity * 0.55 : 1);
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2 + ph));
      ctx.fillStyle = hexWithAlpha(layer.color, alpha);
      ctx.beginPath();
      ctx.arc(Math.max(-hw, Math.min(hw, px)), py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderOverlayLayer(
    ctx: CanvasRenderingContext2D,
    boxW: number,
    boxH: number,
    layer: Extract<Layer, { type: 'overlay' }>,
  ): void {
    const hw = boxW * 0.5;
    const hh = boxH * 0.5;
    if (layer.overlayKind === 'border-frame') {
      ctx.strokeStyle = hexWithAlpha(layer.color, layer.intensity);
      ctx.lineWidth = Math.max(2, Math.min(boxW, boxH) * 0.012);
      ctx.strokeRect(-hw + 12, -hh + 12, boxW - 24, boxH - 24);
    } else if (layer.overlayKind === 'light-leak') {
      const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
      g.addColorStop(0, hexWithAlpha(layer.color, layer.intensity * 0.35));
      g.addColorStop(0.5, 'transparent');
      g.addColorStop(1, hexWithAlpha(layer.color, layer.intensity * 0.2));
      ctx.fillStyle = g;
      ctx.fillRect(-hw, -hh, boxW, boxH);
    } else if (layer.overlayKind === 'vignette') {
      const r = Math.hypot(boxW, boxH) * 0.55;
      const g = ctx.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
      g.addColorStop(0, 'transparent');
      g.addColorStop(1, hexWithAlpha(layer.color, layer.intensity * 0.78));
      ctx.fillStyle = g;
      ctx.fillRect(-hw, -hh, boxW, boxH);
    }
  }

  private renderEditorOverlays(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    project: Project,
    selectedLayerIds: string[],
  ): void {
    // Grid overlay
    if (project.canvas.showGrid) {
      const step = Math.max(16, project.canvas.gridSize * (Math.min(w, h) / 720));
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      for (let x = step; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = step; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Social media safe-area guides
    if (project.canvas.showSafeArea) {
      const preset = SOCIAL_PRESETS.find((p) => p.id === project.canvas.safeAreaPresetId) ?? SOCIAL_PRESETS[0];
      const left = preset.safeArea.left * w;
      const right = w - preset.safeArea.right * w;
      const top = preset.safeArea.top * h;
      const bottom = h - preset.safeArea.bottom * h;
      ctx.save();
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.75)';
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left, top, right - left, bottom - top);
      ctx.fillStyle = 'rgba(6, 182, 212, 0.85)';
      ctx.font = '600 12px "Inter", sans-serif';
      ctx.fillText(`SAFE AREA (${preset.label})`, left + 8, top + 18);
      ctx.restore();
    }

    // Selection bounding box & corner handles
    for (const layer of project.layers) {
      if (!selectedLayerIds.includes(layer.id) || layer.type === 'background' || layer.type === 'effect') continue;
      const cx = layer.transform.x * w;
      const cy = layer.transform.y * h;
      const bw = layer.transform.width * w * layer.transform.scale;
      const bh = layer.transform.height * h * layer.transform.scale;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((layer.transform.rotation * Math.PI) / 180);
      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.setLineDash([]);

      // Corner + Edge midpoint resize handles
      const handleSize = Math.max(8, Math.min(14, Math.min(w, h) * 0.015));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 2;
      const corners = [
        [-bw * 0.5, -bh * 0.5],
        [bw * 0.5, -bh * 0.5],
        [bw * 0.5, bh * 0.5],
        [-bw * 0.5, bh * 0.5],
      ];
      for (const [hx, hy] of corners) {
        ctx.fillRect(hx - handleSize * 0.5, hy - handleSize * 0.5, handleSize, handleSize);
        ctx.strokeRect(hx - handleSize * 0.5, hy - handleSize * 0.5, handleSize, handleSize);
      }
      // Edge midpoint resize pills (top, bottom, left, right)
      const edges: Array<[number, number, boolean]> = [
        [0, -bh * 0.5, true],
        [0, bh * 0.5, true],
        [-bw * 0.5, 0, false],
        [bw * 0.5, 0, false],
      ];
      for (const [ex, ey, horiz] of edges) {
        const ew = horiz ? handleSize * 1.5 : handleSize * 0.65;
        const eh = horiz ? handleSize * 0.65 : handleSize * 1.5;
        ctx.fillRect(ex - ew * 0.5, ey - eh * 0.5, ew, eh);
        ctx.strokeRect(ex - ew * 0.5, ey - eh * 0.5, ew, eh);
      }

      // Rotation handle stalk
      ctx.beginPath();
      ctx.moveTo(0, -bh * 0.5);
      ctx.lineTo(0, -bh * 0.5 - 26);
      ctx.strokeStyle = '#8b5cf6';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -bh * 0.5 - 28, handleSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}

function buildMaskPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  mask: ImageMaskShape,
  borderRadius: number,
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const r = Math.min(w, h) * 0.5;

  ctx.beginPath();
  if (mask === 'circle') {
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (mask === 'square') {
    ctx.rect(cx - r, cy - r, r * 2, r * 2);
  } else if (mask === 'rounded-square') {
    ctx.roundRect(cx - r, cy - r, r * 2, r * 2, r * Math.max(0.15, borderRadius));
  } else if (mask === 'diamond') {
    ctx.moveTo(cx, y);
    ctx.lineTo(x + w, cy);
    ctx.lineTo(cx, y + h);
    ctx.lineTo(x, cy);
    ctx.closePath();
  } else if (mask === 'triangle') {
    ctx.moveTo(cx, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (mask === 'hexagon') {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (mask === 'rectangle' || mask === 'none') {
    ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.5 * borderRadius);
  }
}

function wrapUnicodeLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [text];
}
