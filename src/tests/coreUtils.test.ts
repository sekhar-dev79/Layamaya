import { describe, expect, it } from 'vitest';
import {
  computeAspectPresetDimensions,
  computeAspectRatioLabel,
  ensureEven,
  validateCanvasDimensions,
} from '@/utils/dimensions';
import {
  buildExportFilename,
  estimateExportBytes,
  formatBytes,
  formatTime,
  sanitizeFilename,
} from '@/utils/format';
import { getColorLuminance, hexToRgb, hslToRgb, isLightColor, rgbToHex, rgbToHsl } from '@/utils/color';
import { createSeededRandom } from '@/utils/random';
import { isSafeZipEntryPath, sanitizeSvgContent } from '@/utils/sanitization';

describe('Dimensions, Formatting, Color, Security Utilities', () => {
  it('validates and enforces even video codec dimensions', () => {
    expect(ensureEven(1081)).toBe(1082);
    const res = validateCanvasDimensions(1079, 1919, { requireEven: true });
    expect(res.valid).toBe(true);
    expect(res.width % 2).toBe(0);
    expect(res.height % 2).toBe(0);
    expect(res.warnings.length).toBeGreaterThan(0);

    const tiny = validateCanvasDimensions(64, 64);
    expect(tiny.valid).toBe(false);
  });

  it('computes aspect ratio labels and preset resolutions accurately', () => {
    expect(computeAspectRatioLabel(1080, 1920)).toBe('9:16');
    expect(computeAspectRatioLabel(3840, 2160)).toBe('16:9');
    expect(computeAspectRatioLabel(1080, 1350)).toBe('4:5');
    expect(computeAspectPresetDimensions('9:16', 1080)).toEqual({ width: 1080, height: 1920 });
    expect(computeAspectPresetDimensions('1:1', 1080)).toEqual({ width: 1080, height: 1080 });
  });

  it('sanitizes filenames and estimates export file sizes', () => {
    expect(sanitizeFilename('My Track: Best/Mix*2026?')).toBe('My_Track_Best_Mix_2026');
    expect(
      buildExportFilename('{trackName}_Visualizer_{width}x{height}', {
        trackName: 'Dream Song',
        projectName: 'P1',
        width: 1080,
        height: 1920,
        fps: 30,
      }),
    ).toBe('Dream_Song_Visualizer_1080x1920');

    expect(formatTime(125.4, true)).toBe('2:05.4');
    expect(formatBytes(1024 * 1024 * 5)).toBe('5.0 MB');
    const bytes = estimateExportBytes(10, 192, 10, true);
    expect(bytes).toBeGreaterThan(12_000_000);
    expect(bytes).toBeLessThan(15_000_000);
  });

  it('converts HEX, RGB, and HSL colors accurately', () => {
    const rgb = hexToRgb('#8b5cf6');
    expect(rgbToHex(rgb.r, rgb.g, rgb.b)).toBe('#8b5cf6');
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const back = hslToRgb(hsl.h, hsl.s, hsl.l);
    expect(Math.abs(back.r - rgb.r)).toBeLessThan(4);
    expect(Math.abs(back.g - rgb.g)).toBeLessThan(4);
    expect(Math.abs(back.b - rgb.b)).toBeLessThan(4);
  });

  it('detects dark vs light background luminance accurately', () => {
    expect(isLightColor('#050507')).toBe(false);
    expect(isLightColor('#1a1523')).toBe(false);
    expect(isLightColor('#fcfbfe')).toBe(true);
    expect(isLightColor('#faf7f2')).toBe(true);
    expect(getColorLuminance('#ffffff')).toBeCloseTo(1, 2);
    expect(getColorLuminance('#000000')).toBeCloseTo(0, 2);
  });

  it('produces reproducible deterministic random sequences per seed', () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const seqA = [a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  it('blocks unsafe ZIP entry paths and sanitizes SVG scripts', () => {
    expect(isSafeZipEntryPath('assets/audio/track.wav')).toBe(true);
    expect(isSafeZipEntryPath('../evil.js')).toBe(false);
    expect(isSafeZipEntryPath('/etc/passwd')).toBe(false);
    expect(isSafeZipEntryPath('C:\\windows\\system32\\cmd.exe')).toBe(false);

    const cleaned = sanitizeSvgContent('<svg><script>alert(1)</script><circle cx="10" cy="10" r="5" onload="alert(2)"/></svg>');
    expect(cleaned).not.toContain('<script');
    expect(cleaned).not.toContain('onload');
    expect(cleaned).toContain('<circle');
  });
});
