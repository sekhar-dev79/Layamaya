import type { VisualizationControlSchema, VisualizerRenderContext } from '@/types';
import { hexWithAlpha, hslToHex, mixHex, sampleGradientColor } from '@/utils/color';
import { clamp } from '@/utils/format';

export function getNum(cfg: Record<string, number | string | boolean>, key: string, fallback: number): number {
  const v = cfg[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function getStr(cfg: Record<string, number | string | boolean>, key: string, fallback: string): string {
  const v = cfg[key];
  return typeof v === 'string' ? v : fallback;
}

export function getBool(cfg: Record<string, number | string | boolean>, key: string, fallback: boolean): boolean {
  const v = cfg[key];
  return typeof v === 'boolean' ? v : fallback;
}

export function sampleBin(bins: Float32Array, normIndex: number): number {
  const len = bins.length;
  if (len === 0) return 0;
  const f = clamp(normIndex, 0, 1) * (len - 1);
  const lo = Math.floor(f);
  const hi = Math.min(len - 1, lo + 1);
  return bins[lo] + (bins[hi] - bins[lo]) * (f - lo);
}

/**
 * Resolves a color along 0..1 according to the layer's colorMode, palette, and audio state.
 */
export function resolveColor(rc: VisualizerRenderContext, t: number, amp = 0.5): string {
  const shift = rc.reducedMotion ? 0 : (rc.time * rc.gradientSpeed * 0.25) % 1;
  const pos = (t + shift) % 1;

  switch (rc.colorMode) {
    case 'solid':
      return rc.solidColor || rc.palette.primary;
    case 'rainbow':
      return hslToHex((pos * 360 + rc.time * rc.gradientSpeed * 40) % 360, 88, 60);
    case 'frequency':
      return hslToHex(260 - clamp(t, 0, 1) * 230, 88, 56 + clamp(amp, 0, 1) * 18);
    case 'amplitude': {
      const a = clamp(amp, 0, 1);
      return mixHex(rc.palette.primary, rc.palette.secondary, a);
    }
    case 'beat': {
      const beatShift = rc.analysis.beatIntensity * 0.6;
      return sampleGradientColor(rc.palette.gradient, (t + beatShift) % 1);
    }
    case 'palette':
    case 'linear-gradient':
    case 'radial-gradient':
    default:
      return sampleGradientColor(rc.palette.gradient, pos);
  }
}

export function createLinearGradientFromContext(
  rc: VisualizerRenderContext,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): CanvasGradient {
  const grad = rc.ctx.createLinearGradient(x0, y0, x1, y1);
  const stops = rc.palette.gradient;
  if (rc.colorMode === 'solid') {
    grad.addColorStop(0, rc.solidColor);
    grad.addColorStop(1, rc.solidColor);
    return grad;
  }
  if (rc.colorMode === 'rainbow') {
    const baseHue = (rc.time * rc.gradientSpeed * 45) % 360;
    for (let i = 0; i <= 5; i++) {
      grad.addColorStop(i / 5, hslToHex((baseHue + i * 72) % 360, 90, 60));
    }
    return grad;
  }
  const shift = rc.reducedMotion ? 0 : (rc.time * rc.gradientSpeed * 0.15) % 1;
  if (stops.length === 0) {
    grad.addColorStop(0, rc.palette.primary);
    grad.addColorStop(1, rc.palette.secondary);
    return grad;
  }
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    grad.addColorStop(clamp(stop.offset, 0, 1), sampleGradientColor(stops, (stop.offset + shift) % 1));
  }
  return grad;
}

export function createRadialGradientFromContext(
  rc: VisualizerRenderContext,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
): CanvasGradient {
  const grad = rc.ctx.createRadialGradient(cx, cy, r0, cx, cy, Math.max(r0 + 1, r1));
  const stops = rc.palette.gradient;
  if (rc.colorMode === 'solid') {
    grad.addColorStop(0, rc.solidColor);
    grad.addColorStop(1, hexWithAlpha(rc.solidColor, 0.35));
    return grad;
  }
  if (rc.colorMode === 'rainbow') {
    const baseHue = (rc.time * rc.gradientSpeed * 45) % 360;
    for (let i = 0; i <= 4; i++) {
      grad.addColorStop(i / 4, hslToHex((baseHue + i * 80) % 360, 88, 60));
    }
    return grad;
  }
  for (const s of stops) {
    grad.addColorStop(clamp(s.offset, 0, 1), s.color);
  }
  return grad;
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  if (radius <= 0.1) {
    ctx.fillRect(x, y, w, h);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

export function drawCoverImageInCircle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  cx: number,
  cy: number,
  radius: number,
): void {
  const iw = 'naturalWidth' in img ? img.naturalWidth || img.width : img.width;
  const ih = 'naturalHeight' in img ? img.naturalHeight || img.height : img.height;
  if (iw <= 0 || ih <= 0) return;

  const d = radius * 2;
  const scale = Math.max(d / iw, d / ih);
  const sw = iw * scale;
  const sh = ih * scale;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh);
  ctx.restore();
}

export function sliderControl(
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  defaultValue: number,
  group: VisualizationControlSchema['group'] = 'Style',
  unit?: string,
  tooltip?: string,
): VisualizationControlSchema {
  return { key, label, type: 'slider', min, max, step, defaultValue, group, unit, tooltip };
}

export function toggleControl(
  key: string,
  label: string,
  defaultValue: boolean,
  group: VisualizationControlSchema['group'] = 'Style',
  tooltip?: string,
): VisualizationControlSchema {
  return { key, label, type: 'toggle', defaultValue, group, tooltip };
}

export function selectControl(
  key: string,
  label: string,
  options: Array<{ label: string; value: string | number }>,
  defaultValue: string | number,
  group: VisualizationControlSchema['group'] = 'Style',
  tooltip?: string,
): VisualizationControlSchema {
  return { key, label, type: 'select', options, defaultValue, group, tooltip };
}

export function hexToRgba(hex: string, alpha: number): string {
  return hexWithAlpha(hex, alpha);
}
