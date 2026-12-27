import DOMPurify from 'dompurify';
import { APP_CONFIG } from '@/config/app';

export function sanitizeSvgContent(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'href', 'xlink:href'],
  });
}

export function sanitizePlainText(input: string, maxLength = 500): string {
  let out = '';
  for (let i = 0; i < input.length && out.length < maxLength; i++) {
    const code = input.charCodeAt(i);
    if (code >= 32 || code === 9 || code === 10 || code === 13) {
      out += input[i];
    }
  }
  return out;
}

export function isSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.length > 260) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryPath)) return false;
  const normalized = entryPath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..' || p === '__MACOSX')) return false;
  return true;
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx < 0) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function isSupportedAudioExtension(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (APP_CONFIG.supportedAudioExtensions as readonly string[]).includes(ext);
}

export function isSupportedImageExtension(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (APP_CONFIG.supportedImageExtensions as readonly string[]).includes(ext);
}

export function isSupportedVideoExtension(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (APP_CONFIG.supportedVideoExtensions as readonly string[]).includes(ext);
}

export function isSupportedFontExtension(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (APP_CONFIG.supportedFontExtensions as readonly string[]).includes(ext);
}

export async function sha256ShortFingerprint(file: Blob): Promise<string> {
  try {
    // Sample first 1 MB + size for fast deterministic fingerprinting without reading huge files into RAM
    const sampleSize = Math.min(file.size, 1024 * 1024);
    const buffer = await file.slice(0, sampleSize).arrayBuffer();
    const combined = new Uint8Array(buffer.byteLength + 8);
    combined.set(new Uint8Array(buffer), 0);
    const view = new DataView(combined.buffer);
    view.setFloat64(buffer.byteLength, file.size);
    const hash = await crypto.subtle.digest('SHA-256', combined);
    return Array.from(new Uint8Array(hash))
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `${file.size}_${file.type}`;
  }
}
