export function formatTime(seconds: number, showMillis = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return showMillis ? '0:00.0' : '0:00';
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((seconds - totalSec) * 10);
  if (hrs > 0) {
    const base = `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    return showMillis ? `${base}.${tenths}` : base;
  }
  const base = `${mins}:${String(secs).padStart(2, '0')}`;
  return showMillis ? `${base}.${tenths}` : base;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? Math.round(val) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const sec = Math.ceil(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function sanitizeFilename(name: string, fallback = 'visualizer_export'): string {
  const withoutCtrl = Array.from(name)
    .map((ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('');
  const cleaned = withoutCtrl
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildExportFilename(
  pattern: string,
  params: { trackName: string; projectName: string; width: number; height: number; fps: number },
): string {
  const raw = pattern
    .replace(/\{trackName\}/g, params.trackName || params.projectName)
    .replace(/\{projectName\}/g, params.projectName)
    .replace(/\{width\}/g, String(params.width))
    .replace(/\{height\}/g, String(params.height))
    .replace(/\{fps\}/g, String(params.fps));
  return sanitizeFilename(raw, `Visualizer_${params.width}x${params.height}`);
}

export function estimateExportBytes(
  videoBitrateMbps: number,
  audioBitrateKbps: number,
  durationSec: number,
  includeAudio = true,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const videoBytesPerSec = (videoBitrateMbps * 1_000_000) / 8;
  const audioBytesPerSec = includeAudio ? (audioBitrateKbps * 1_000) / 8 : 0;
  // Add ~3% container muxing overhead
  return Math.round((videoBytesPerSec + audioBytesPerSec) * durationSec * 1.03);
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function formatDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}
