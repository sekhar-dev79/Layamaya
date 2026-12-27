import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  createLinearGradientFromContext,
  drawRoundedRect,
  getBool,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';
import { clamp } from '@/utils/format';

const COMMON_BAR_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('barCount', 'Bar Count', 12, 128, 1, 56, 'Style'),
  sliderControl('barWidthRatio', 'Bar Width', 0.25, 0.95, 0.05, 0.68, 'Style'),
  sliderControl('minHeight', 'Min Height', 0.01, 0.15, 0.005, 0.02, 'Style'),
  sliderControl('maxHeight', 'Max Height', 0.25, 0.95, 0.02, 0.72, 'Style'),
  sliderControl('cornerRadius', 'Corner Radius', 0, 24, 1, 4, 'Style', 'px'),
  toggleControl('showPeaks', 'Peak Caps', true, 'Animation'),
];

function createPeakState() {
  let peaks = new Float32Array(256);
  return {
    get(i: number, val: number, dt: number, decayRate = 0.55): number {
      if (i >= peaks.length) return val;
      if (val >= peaks[i]) peaks[i] = val;
      else peaks[i] = Math.max(val, peaks[i] - decayRate * dt);
      return peaks[i];
    },
    reset() {
      peaks = new Float32Array(256);
    },
  };
}

function makeBarPlugin(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  drawFn: (rc: VisualizerRenderContext, state: { peaks: ReturnType<typeof createPeakState> }) => void,
  performanceTier: 'low' | 'medium' | 'high' = 'low',
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'bars',
    description,
    is3D: false,
    performanceTier,
    defaultConfig,
    controls,
    createRenderer: () => {
      const state = { peaks: createPeakState() };
      return {
        init: () => state.peaks.reset(),
        render: (rc) => drawFn(rc, state),
        resize: () => {},
        reset: () => state.peaks.reset(),
        dispose: () => state.peaks.reset(),
      };
    },
  };
}

export const BAR_VISUALIZERS: VisualizationPlugin[] = [
  // 1. Classic Vertical Spectrum Bars
  makeBarPlugin(
    'bars-classic',
    'Classic Vertical Bars',
    'Crisp bottom-aligned vertical frequency spectrum bars with optional peak caps.',
    { barCount: 56, barWidthRatio: 0.72, minHeight: 0.02, maxHeight: 0.75, cornerRadius: 0, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 56));
      const widthRatio = getNum(rc.config, 'barWidthRatio', 0.72);
      const minH = getNum(rc.config, 'minHeight', 0.02) * height;
      const maxH = getNum(rc.config, 'maxHeight', 0.75) * height;
      const showPeaks = getBool(rc.config, 'showPeaks', true);
      const slotW = width / count;
      const barW = Math.max(1, slotW * widthRatio);
      const gap = (slotW - barW) * 0.5;
      const grad = createLinearGradientFromContext(rc, 0, height, 0, height - maxH);

      ctx.fillStyle = grad;
      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(minH, val * maxH);
        const x = i * slotW + gap;
        const y = height - h;
        if (rc.colorMode === 'frequency' || rc.colorMode === 'amplitude' || rc.colorMode === 'beat') {
          ctx.fillStyle = resolveColor(rc, t, val);
        }
        ctx.fillRect(x, y, barW, h);
        if (showPeaks) {
          const p = st.peaks.get(i, val, dt, 0.45);
          ctx.fillStyle = rc.palette.text;
          ctx.fillRect(x, height - Math.max(minH, p * maxH) - 3, barW, 2);
          ctx.fillStyle = grad;
        }
      }
    },
  ),

  // 2. Horizontal Spectrum Bars
  makeBarPlugin(
    'bars-horizontal',
    'Horizontal Spectrum Bars',
    'Side-aligned horizontal equalizer bars stacked vertically from low to high frequencies.',
    { barCount: 36, barWidthRatio: 0.65, minHeight: 0.02, maxHeight: 0.82, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 36));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.65);
      const maxW = getNum(rc.config, 'maxHeight', 0.82) * width;
      const minW = getNum(rc.config, 'minHeight', 0.02) * width;
      const showPeaks = getBool(rc.config, 'showPeaks', true);
      const slotH = height / count;
      const barH = Math.max(2, slotH * ratio);
      const padX = width * 0.06;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, 1 - t);
        const w = Math.max(minW, val * (maxW - padX));
        const y = i * slotH + (slotH - barH) * 0.5;
        ctx.fillStyle = resolveColor(rc, 1 - t, val);
        drawRoundedRect(ctx, padX, y, w, barH, barH * 0.4);
        if (showPeaks) {
          const p = st.peaks.get(i, val, dt, 0.5);
          ctx.fillStyle = hexToRgba(rc.palette.text, 0.85);
          ctx.fillRect(padX + Math.max(minW, p * (maxW - padX)) + 3, y, 3, barH);
        }
      }
    },
  ),

  // 3. Rounded Spectrum Bars
  makeBarPlugin(
    'bars-rounded',
    'Rounded Capsule Bars',
    'Pill-shaped centered vertical spectrum bars with smooth fluid symmetry.',
    { barCount: 44, barWidthRatio: 0.58, minHeight: 0.04, maxHeight: 0.72, showPeaks: false },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 44));
      const widthRatio = getNum(rc.config, 'barWidthRatio', 0.58);
      const minH = getNum(rc.config, 'minHeight', 0.04) * height;
      const maxH = getNum(rc.config, 'maxHeight', 0.72) * height;
      const slotW = width / count;
      const barW = Math.max(2, slotW * widthRatio);
      const cy = height * 0.5;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(minH, val * maxH);
        const x = i * slotW + (slotW - barW) * 0.5;
        ctx.fillStyle = resolveColor(rc, t, val);
        drawRoundedRect(ctx, x, cy - h * 0.5, barW, h, barW * 0.5);
      }
    },
  ),

  // 4. Mirrored Spectrum Bars
  makeBarPlugin(
    'bars-mirrored',
    'Mirrored Spectrum Bars',
    'Dual vertical reflection with crisp upper spectrum and translucent lower mirror.',
    { barCount: 64, barWidthRatio: 0.7, minHeight: 0.02, maxHeight: 0.42, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 64));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.7);
      const maxH = getNum(rc.config, 'maxHeight', 0.42) * height;
      const minH = getNum(rc.config, 'minHeight', 0.02) * height;
      const showPeaks = getBool(rc.config, 'showPeaks', true);
      const slotW = width / count;
      const barW = Math.max(1, slotW * ratio);
      const cy = height * 0.5;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(minH, val * maxH);
        const x = i * slotW + (slotW - barW) * 0.5;
        const col = resolveColor(rc, t, val);

        ctx.fillStyle = col;
        drawRoundedRect(ctx, x, cy - h - 2, barW, h, 3);
        ctx.save();
        ctx.globalAlpha *= 0.42;
        drawRoundedRect(ctx, x, cy + 2, barW, h * 0.85, 3);
        ctx.restore();

        if (showPeaks) {
          const p = st.peaks.get(i, val, dt, 0.48);
          ctx.fillStyle = rc.palette.text;
          ctx.fillRect(x, cy - Math.max(minH, p * maxH) - 6, barW, 2);
        }
      }
      ctx.fillStyle = hexToRgba(rc.palette.text, 0.25);
      ctx.fillRect(0, cy - 0.5, width, 1);
    },
  ),

  // 5. Center-Out Spectrum Bars
  makeBarPlugin(
    'bars-center-out',
    'Center-Out Spectrum',
    'Symmetrical butterfly spectrum radiating bass from the center outward to treble.',
    { barCount: 60, barWidthRatio: 0.68, minHeight: 0.03, maxHeight: 0.72, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const halfCount = Math.max(8, Math.round(getNum(rc.config, 'barCount', 60) / 2));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.68);
      const maxH = getNum(rc.config, 'maxHeight', 0.72) * height;
      const minH = getNum(rc.config, 'minHeight', 0.03) * height;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const slotW = (width * 0.46) / halfCount;
      const barW = Math.max(1.5, slotW * ratio);

      for (let i = 0; i < halfCount; i++) {
        const t = i / Math.max(1, halfCount - 1);
        const val = sampleBin(analysis.bins, t * 0.85);
        const h = Math.max(minH, val * maxH);
        const offset = i * slotW + 2;
        ctx.fillStyle = resolveColor(rc, t, val);
        drawRoundedRect(ctx, cx + offset, cy - h * 0.5, barW, h, barW * 0.45);
        drawRoundedRect(ctx, cx - offset - barW, cy - h * 0.5, barW, h, barW * 0.45);
      }
    },
  ),

  // 6. Dual-Channel Stereo Bars
  makeBarPlugin(
    'bars-stereo-dual',
    'Dual-Channel Stereo Bars',
    'Separate left and right channel reactive bars driven by true stereo channel separation.',
    { barCount: 40, barWidthRatio: 0.68, minHeight: 0.02, maxHeight: 0.42 },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 40));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.68);
      const maxW = getNum(rc.config, 'maxHeight', 0.42) * width;
      const minW = getNum(rc.config, 'minHeight', 0.02) * width;
      const slotH = height / count;
      const barH = Math.max(2, slotH * ratio);
      const cx = width * 0.5;
      const lGain = clamp(1 - analysis.stereoBalance * 0.5, 0.35, 1.4);
      const rGain = clamp(1 + analysis.stereoBalance * 0.5, 0.35, 1.4);

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const base = sampleBin(analysis.bins, 1 - t);
        const lw = Math.max(minW, clamp(base * lGain, 0, 1) * maxW);
        const rw = Math.max(minW, clamp(base * rGain, 0, 1) * maxW);
        const y = i * slotH + (slotH - barH) * 0.5;

        ctx.fillStyle = resolveColor(rc, t * 0.5, base);
        drawRoundedRect(ctx, cx - 6 - lw, y, lw, barH, 3);
        ctx.fillStyle = resolveColor(rc, 0.5 + t * 0.5, base);
        drawRoundedRect(ctx, cx + 6, y, rw, barH, 3);
      }
      ctx.fillStyle = hexToRgba(rc.palette.text, 0.2);
      ctx.fillRect(cx - 1, height * 0.05, 2, height * 0.9);
    },
  ),

  // 7. Floating Equalizer Bars
  makeBarPlugin(
    'bars-floating',
    'Floating Equalizer Bars',
    'Hovering equalizer blocks bouncing smoothly above a weighted baseline.',
    { barCount: 48, barWidthRatio: 0.62, maxHeight: 0.7 },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 48));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.62);
      const maxH = getNum(rc.config, 'maxHeight', 0.7) * height;
      const slotW = width / count;
      const barW = Math.max(2, slotW * ratio);
      const baseY = height * 0.85;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const peak = st.peaks.get(i, val, dt, 0.42);
        const x = i * slotW + (slotW - barW) * 0.5;
        const barH = Math.max(6, val * maxH * 0.32);
        const floatY = baseY - peak * maxH;

        ctx.fillStyle = resolveColor(rc, t, val);
        drawRoundedRect(ctx, x, floatY - barH * 0.5, barW, barH, barW * 0.45);
        ctx.fillStyle = hexToRgba(resolveColor(rc, t, val), 0.25);
        ctx.fillRect(x + barW * 0.25, floatY + barH * 0.5, barW * 0.5, Math.max(0, baseY - (floatY + barH * 0.5)));
      }
    },
  ),

  // 8. Segmented LED Bars
  makeBarPlugin(
    'bars-led',
    'Segmented LED Bars',
    'Classic hardware rack LED meter with discrete lit segments and peak indicator.',
    { barCount: 32, barWidthRatio: 0.76, segments: 24, maxHeight: 0.78, showPeaks: true },
    [
      ...COMMON_BAR_CONTROLS,
      sliderControl('segments', 'Segments', 8, 40, 1, 24, 'Style'),
    ],
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 32));
      const segments = Math.round(getNum(rc.config, 'segments', 24));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.76);
      const maxH = getNum(rc.config, 'maxHeight', 0.78) * height;
      const showPeaks = getBool(rc.config, 'showPeaks', true);
      const slotW = width / count;
      const barW = Math.max(3, slotW * ratio);
      const segSlotH = maxH / segments;
      const segH = Math.max(2, segSlotH * 0.68);
      const baseY = height * 0.9;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const lit = Math.round(val * segments);
        const peakSeg = Math.round(st.peaks.get(i, val, dt, 0.55) * segments);
        const x = i * slotW + (slotW - barW) * 0.5;

        for (let s = 0; s < segments; s++) {
          const y = baseY - (s + 1) * segSlotH;
          const level = s / segments;
          const isLit = s < lit || (showPeaks && s === peakSeg && peakSeg > 0);
          if (isLit) {
            ctx.fillStyle = level > 0.85 ? '#ff3b5c' : level > 0.65 ? '#facc15' : resolveColor(rc, level, val);
            drawRoundedRect(ctx, x, y, barW, segH, 2);
          } else {
            ctx.fillStyle = hexToRgba(rc.palette.text, 0.06);
            drawRoundedRect(ctx, x, y, barW, segH, 2);
          }
        }
      }
    },
  ),

  // 9. Gradient Spectrum Bars
  makeBarPlugin(
    'bars-gradient-wave',
    'Gradient Spectrum Bars',
    'Rich multi-stop gradient bars paired with a translucent smooth crest envelope.',
    { barCount: 52, barWidthRatio: 0.74, maxHeight: 0.72, cornerRadius: 8 },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 52));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.74);
      const maxH = getNum(rc.config, 'maxHeight', 0.72) * height;
      const corner = getNum(rc.config, 'cornerRadius', 8);
      const slotW = width / count;
      const barW = Math.max(2, slotW * ratio);
      const baseY = height * 0.88;

      // Soft crest silhouette behind bars
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        ctx.lineTo(i * slotW + slotW * 0.5, baseY - val * maxH * 1.08);
      }
      ctx.lineTo(width, baseY);
      ctx.closePath();
      const bgGrad = createLinearGradientFromContext(rc, 0, baseY - maxH, width, baseY);
      ctx.save();
      ctx.globalAlpha *= 0.18;
      ctx.fillStyle = bgGrad;
      ctx.fill();
      ctx.restore();

      const fgGrad = createLinearGradientFromContext(rc, 0, baseY, width, baseY - maxH);
      ctx.fillStyle = fgGrad;
      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(8, val * maxH);
        const x = i * slotW + (slotW - barW) * 0.5;
        drawRoundedRect(ctx, x, baseY - h, barW, h, corner);
      }
    },
  ),

  // 10. Neon Spectrum Bars
  makeBarPlugin(
    'bars-neon',
    'Neon Spectrum Bars',
    'Hollow glowing neon tube spectrum bars with inner hot-white filament core.',
    { barCount: 40, barWidthRatio: 0.62, maxHeight: 0.72, glowWidth: 3 },
    [...COMMON_BAR_CONTROLS, sliderControl('glowWidth', 'Outline Width', 1, 8, 0.5, 3, 'Style')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 40));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.62);
      const maxH = getNum(rc.config, 'maxHeight', 0.72) * height;
      const lineW = getNum(rc.config, 'glowWidth', 3);
      const slotW = width / count;
      const barW = Math.max(4, slotW * ratio);
      const baseY = height * 0.88;

      ctx.save();
      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(10, val * maxH);
        const x = i * slotW + (slotW - barW) * 0.5;
        const y = baseY - h;
        const col = resolveColor(rc, t, val);
        const r = Math.min(8, barW * 0.4);

        // Fast dual-pass neon glow (avoids expensive per-bar CPU shadowBlur during 4K export)
        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, r);
        ctx.strokeStyle = hexToRgba(col, 0.22 + val * 0.2);
        ctx.lineWidth = lineW * 3.4;
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = lineW;
        ctx.stroke();

        ctx.strokeStyle = hexToRgba('#ffffff', 0.45 + val * 0.45);
        ctx.lineWidth = Math.max(0.8, lineW * 0.34);
        ctx.stroke();
      }
      ctx.restore();
    },
    'medium',
  ),

  // 11. Perspective 3D Bars
  makeBarPlugin(
    'bars-perspective-3d',
    'Perspective 3D Bars',
    'Isometric extruded frequency columns receding smoothly along a horizon plane.',
    { barCount: 28, maxHeight: 0.56, depth: 18 },
    [...COMMON_BAR_CONTROLS, sliderControl('depth', 'Extrude Depth', 4, 48, 2, 18, 'Style', 'px')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 28));
      const maxH = getNum(rc.config, 'maxHeight', 0.56) * height;
      const depth = getNum(rc.config, 'depth', 18);
      const slotW = (width * 0.86) / count;
      const barW = slotW * 0.72;
      const startX = width * 0.07;
      const baseY = height * 0.78;
      const isoX = depth * 0.65;
      const isoY = -depth * 0.45;

      // Ground line
      ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.25);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, baseY + 6);
      ctx.lineTo(width, baseY + 6);
      ctx.stroke();

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(10, val * maxH);
        const x = startX + i * slotW;
        const y = baseY - h;
        const col = resolveColor(rc, t, val);

        // Front face
        ctx.fillStyle = col;
        ctx.fillRect(x, y, barW, h);

        // Top face (brighter)
        ctx.fillStyle = hexToRgba('#ffffff', 0.28);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + isoX, y + isoY);
        ctx.lineTo(x + barW + isoX, y + isoY);
        ctx.lineTo(x + barW, y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = col;
        ctx.save();
        ctx.globalAlpha *= 0.85;
        ctx.fill();
        ctx.restore();

        // Side face (darker)
        ctx.beginPath();
        ctx.moveTo(x + barW, y);
        ctx.lineTo(x + barW + isoX, y + isoY);
        ctx.lineTo(x + barW + isoX, baseY + isoY);
        ctx.lineTo(x + barW, baseY);
        ctx.closePath();
        ctx.fillStyle = hexToRgba('#000000', 0.35);
        ctx.fill();
      }
    },
  ),

  // 12. City Skyline Spectrum
  makeBarPlugin(
    'bars-city-skyline',
    'City Skyline Spectrum',
    'Audio-reactive metropolitan skyline with lit windows and water reflection below.',
    { barCount: 34, maxHeight: 0.56, showWindows: true },
    [...COMMON_BAR_CONTROLS, toggleControl('showWindows', 'Lit Windows', true, 'Style')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 34));
      const maxH = getNum(rc.config, 'maxHeight', 0.56) * height;
      const showWindows = getBool(rc.config, 'showWindows', true);
      const horizonY = height * 0.68;
      const slotW = width / count;

      // Glow behind skyline
      const glow = ctx.createRadialGradient(width * 0.5, horizonY, 20, width * 0.5, horizonY, width * 0.6);
      glow.addColorStop(0, hexToRgba(rc.palette.accent, 0.2 + analysis.beatIntensity * 0.16));
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, Math.abs(t - 0.5) * 1.9);
        const baseArch = 0.22 + 0.18 * Math.sin(i * 1.7 + rc.seed);
        const h = (baseArch + val * 0.78) * maxH;
        const bw = slotW * 0.92;
        const x = i * slotW;
        const y = horizonY - h;
        const col = resolveColor(rc, t, val);

        ctx.fillStyle = hexToRgba('#0c0f1a', 0.92);
        ctx.fillRect(x, y, bw, h);
        ctx.fillStyle = col;
        ctx.fillRect(x, y, bw, 3);

        // Antenna spire on tall buildings
        if (i % 5 === 0) {
          ctx.fillRect(x + bw * 0.48, y - 18, 2, 18);
        }

        if (showWindows) {
          const cols = Math.max(2, Math.floor(bw / 8));
          const rows = Math.max(2, Math.floor(h / 12));
          ctx.fillStyle = hexToRgba(col, 0.35 + val * 0.55);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (((i * 7 + r * 13 + c * 3) % 10) < 4 + Math.round(val * 4)) {
                ctx.fillRect(x + 3 + c * (bw - 6) / cols, y + 8 + r * 10, 3, 4);
              }
            }
          }
        }

        // Shimmering water reflection below horizon
        const refH = h * 0.38;
        ctx.save();
        ctx.globalAlpha *= 0.26;
        ctx.fillStyle = col;
        for (let s = 0; s < 6; s++) {
          const ry = horizonY + 4 + s * (refH / 6);
          const waveX = Math.sin(rc.time * 2.5 + s + i) * 3;
          ctx.fillRect(x + waveX, ry, bw, Math.max(1.5, refH / 10));
        }
        ctx.restore();
      }
    },
  ),

  // 71. Dual Mirror Peak Bars
  makeBarPlugin(
    'bars-double-peak',
    'Dual Mirror Peak Bars',
    'Symmetrical upper/lower bass-centered bars with crisp glowing center horizon and floating peak diamonds.',
    { barCount: 52, barWidthRatio: 0.62, maxHeight: 0.38, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 52));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.62);
      const maxH = getNum(rc.config, 'maxHeight', 0.38) * height;
      const showPeaks = getBool(rc.config, 'showPeaks', true);
      const slotW = width / count;
      const barW = Math.max(2, slotW * ratio);
      const cy = height * 0.5;

      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.35 + analysis.beatIntensity * 0.3);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.stroke();

      for (let i = 0; i < count; i++) {
        const halfT = Math.abs((i / Math.max(1, count - 1)) * 2 - 1);
        const val = sampleBin(analysis.bins, halfT * 0.92);
        const h = Math.max(4, val * maxH);
        const x = i * slotW + (slotW - barW) * 0.5;
        const col = resolveColor(rc, halfT, val);
        ctx.fillStyle = col;
        drawRoundedRect(ctx, x, cy - h - 3, barW, h, barW * 0.4);
        ctx.fillStyle = hexToRgba(col, 0.55);
        drawRoundedRect(ctx, x, cy + 3, barW, h, barW * 0.4);

        if (showPeaks) {
          const p = st.peaks.get(i, val, dt, 0.42);
          const py = cy - Math.max(6, p * maxH) - 10;
          const dr = Math.max(2, barW * 0.45);
          ctx.fillStyle = rc.palette.text;
          ctx.beginPath();
          ctx.moveTo(x + barW * 0.5, py - dr);
          ctx.lineTo(x + barW * 0.5 + dr, py);
          ctx.lineTo(x + barW * 0.5, py + dr);
          ctx.lineTo(x + barW * 0.5 - dr, py);
          ctx.closePath();
          ctx.fill();
        }
      }
    },
  ),

  // 72. Bridge Arc Spectrum
  makeBarPlugin(
    'bars-radial-arc',
    'Bridge Arc Spectrum',
    'Elevated stadium arch equalizer curving smoothly across the frame with mirrored reflections.',
    { barCount: 48, barWidthRatio: 0.6, maxHeight: 0.34 },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 48));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.6);
      const maxH = getNum(rc.config, 'maxHeight', 0.34) * height;
      const slotW = (width * 0.9) / count;
      const barW = Math.max(2, slotW * ratio);
      const startX = width * 0.05;
      const baseY = height * 0.68;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const arch = Math.sin(t * Math.PI);
        const val = sampleBin(analysis.bins, Math.abs(t * 2 - 1) * 0.88);
        const h = Math.max(6, val * maxH * (0.65 + arch * 0.55));
        const x = startX + i * slotW + (slotW - barW) * 0.5;
        const y = baseY - arch * height * 0.22 - h;
        const col = resolveColor(rc, t, val);

        ctx.fillStyle = col;
        drawRoundedRect(ctx, x, y, barW, h, barW * 0.45);
        ctx.fillStyle = hexToRgba(col, 0.24);
        drawRoundedRect(ctx, x, baseY - arch * height * 0.22 + 4, barW, h * 0.42, barW * 0.45);
      }
    },
  ),

  // 73. Stepped Analog VU Tower
  makeBarPlugin(
    'bars-stepped-ribbon',
    'Stepped Analog Equalizer',
    'Broadcast-style chunky stepped rack columns with warm peak indicator bars.',
    { barCount: 24, barWidthRatio: 0.78, maxHeight: 0.76, showPeaks: true },
    COMMON_BAR_CONTROLS,
    (rc, st) => {
      const { ctx, width, height, analysis, dt } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 24));
      const ratio = getNum(rc.config, 'barWidthRatio', 0.78);
      const maxH = getNum(rc.config, 'maxHeight', 0.76) * height;
      const slotW = (width * 0.92) / count;
      const barW = Math.max(4, slotW * ratio);
      const baseY = height * 0.88;
      const startX = width * 0.04;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const h = Math.max(10, val * maxH);
        const x = startX + i * slotW + (slotW - barW) * 0.5;
        const grad = ctx.createLinearGradient(0, baseY, 0, baseY - maxH);
        grad.addColorStop(0, rc.palette.primary);
        grad.addColorStop(0.65, rc.palette.accent);
        grad.addColorStop(1, rc.palette.secondary);
        ctx.fillStyle = grad;
        drawRoundedRect(ctx, x, baseY - h, barW, h, 3);

        // Dark etched ticks
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        const step = Math.max(8, Math.round(maxH / 20));
        for (let ty = baseY - step; ty > baseY - h; ty -= step) {
          ctx.fillRect(x, ty, barW, 2);
        }

        const p = st.peaks.get(i, val, dt, 0.36);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, baseY - Math.max(10, p * maxH) - 4, barW, 3);
      }
    },
  ),

  // 74. Floating Dot Columns
  makeBarPlugin(
    'bars-dot-columns',
    'Floating Dot Columns',
    'Playful rhythmic pearl columns scaling smoothly upward with soft treble shimmer.',
    { barCount: 30, maxHeight: 0.78 },
    COMMON_BAR_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const count = Math.round(getNum(rc.config, 'barCount', 30));
      const maxH = getNum(rc.config, 'maxHeight', 0.78) * height;
      const slotW = (width * 0.9) / count;
      const r = Math.max(2.5, slotW * 0.28);
      const startX = width * 0.05;
      const baseY = height * 0.86;
      const maxDots = 16;

      for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1);
        const val = sampleBin(analysis.bins, t);
        const dots = Math.max(1, Math.round(val * maxDots));
        const cx = startX + i * slotW + slotW * 0.5;
        for (let d = 0; d < dots; d++) {
          const dtT = d / maxDots;
          const cy = baseY - d * (maxH / maxDots);
          ctx.fillStyle = hexToRgba(resolveColor(rc, (t + dtT * 0.4) % 1, val), 0.4 + dtT * 0.6);
          ctx.beginPath();
          ctx.arc(cx, cy, r * (0.72 + dtT * 0.38), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  ),
];
