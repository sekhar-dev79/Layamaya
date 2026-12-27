import { ASPECT_RATIO_PRESETS } from '@/config/app';

export interface DimensionValidationResult {
  valid: boolean;
  width: number;
  height: number;
  warnings: string[];
  errors: string[];
}

export function ensureEven(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

export function validateCanvasDimensions(
  rawWidth: number,
  rawHeight: number,
  options: { requireEven?: boolean; maxDimension?: number } = {},
): DimensionValidationResult {
  const { requireEven = true, maxDimension = 7680 } = options;
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight)) {
    return {
      valid: false,
      width: 1920,
      height: 1080,
      warnings: [],
      errors: ['Dimensions must be valid numbers.'],
    };
  }

  let width = Math.round(rawWidth);
  let height = Math.round(rawHeight);

  if (width < 128 || height < 128) {
    errors.push('Minimum canvas dimension is 128 pixels.');
  }
  if (width > maxDimension || height > maxDimension) {
    errors.push(`Maximum supported dimension on this device is ${maxDimension}px.`);
  }

  if (requireEven && (width % 2 !== 0 || height % 2 !== 0)) {
    const evenW = ensureEven(width);
    const evenH = ensureEven(height);
    warnings.push(`Adjusted dimensions to even numbers (${evenW}x${evenH}) for video codec compatibility.`);
    width = evenW;
    height = evenH;
  }

  if (width * height > 3840 * 2160) {
    warnings.push('Above-4K resolutions require substantial GPU memory and may fail on software encoders.');
  }

  return {
    valid: errors.length === 0,
    width,
    height,
    warnings,
    errors,
  };
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (width <= 0 || height <= 0) return '16:9';
  const ratio = width / height;
  for (const preset of ASPECT_RATIO_PRESETS) {
    if (preset.id === 'custom') continue;
    const target = preset.ratioWidth / preset.ratioHeight;
    if (Math.abs(ratio - target) / target < 0.025) {
      return preset.label;
    }
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height)) || 1;
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

export function computeAspectPresetDimensions(
  aspectRatioId: string,
  baseShortEdge = 1080,
): { width: number; height: number } {
  const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === aspectRatioId);
  if (!preset || preset.id === 'custom') {
    return { width: 1920, height: 1080 };
  }
  const rW = preset.ratioWidth;
  const rH = preset.ratioHeight;
  if (rW >= rH) {
    return {
      width: ensureEven((baseShortEdge * rW) / rH),
      height: ensureEven(baseShortEdge),
    };
  }
  return {
    width: ensureEven(baseShortEdge),
    height: ensureEven((baseShortEdge * rH) / rW),
  };
}

export function computeFitRect(
  containerW: number,
  containerH: number,
  contentW: number,
  contentH: number,
  mode: 'cover' | 'contain' | 'stretch' | 'original',
): { x: number; y: number; width: number; height: number } {
  if (mode === 'stretch') return { x: 0, y: 0, width: containerW, height: containerH };
  if (mode === 'original') {
    return {
      x: (containerW - contentW) / 2,
      y: (containerH - contentH) / 2,
      width: contentW,
      height: contentH,
    };
  }
  const scale =
    mode === 'cover'
      ? Math.max(containerW / Math.max(contentW, 1), containerH / Math.max(contentH, 1))
      : Math.min(containerW / Math.max(contentW, 1), containerH / Math.max(contentH, 1));
  const width = contentW * scale;
  const height = contentH * scale;
  return {
    x: (containerW - width) / 2,
    y: (containerH - height) / 2,
    width,
    height,
  };
}
