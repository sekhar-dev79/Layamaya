import type { LyricLine } from '@/types';
import { createId } from '@/utils/random';
import { sanitizePlainText } from '@/utils/sanitization';

function parseSrtTimestamp(ts: string): number {
  const match = ts.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  const ms = Number(match[4].padEnd(3, '0'));
  return h * 3600 + m * 60 + s + ms / 1000;
}

function formatLrcTimestamp(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `[${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

function formatSrtTimestamp(sec: number): string {
  const s = Math.max(0, sec);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseLrc(content: string): LyricLine[] {
  const lines = content.split(/\r?\n/);
  const parsed: Array<{ time: number; text: string }> = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip metadata tags like [ar:...], [ti:...]
    if (/^\[(ti|ar|al|by|offset|length|re|ve):/i.test(line)) continue;

    const times: number[] = [];
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      const m = Number(match[1]);
      const s = Number(match[2]);
      const fracStr = match[3] ?? '0';
      const frac = fracStr.length === 3 ? Number(fracStr) / 1000 : Number(fracStr) / 100;
      times.push(m * 60 + s + frac);
    }

    const text = sanitizePlainText(line.replace(timeRegex, '').trim(), 240);
    if (!text) continue;
    for (const t of times) {
      parsed.push({ time: t, text });
    }
  }

  parsed.sort((a, b) => a.time - b.time);
  return parsed.map((entry, idx) => {
    const next = parsed[idx + 1];
    return {
      id: createId('lyr'),
      startTime: entry.time,
      endTime: next ? Math.max(entry.time + 0.5, next.time) : entry.time + 4,
      text: entry.text,
    };
  });
}

export function parseSrt(content: string): LyricLine[] {
  const blocks = content.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const lines: LyricLine[] = [];

  for (const block of blocks) {
    const parts = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (parts.length < 2) continue;

    const arrowIdx = parts.findIndex((p) => p.includes('-->'));
    if (arrowIdx < 0) continue;
    const [startRaw, endRaw] = parts[arrowIdx].split('-->');
    if (!startRaw || !endRaw) continue;

    const startTime = parseSrtTimestamp(startRaw);
    const endTime = Math.max(startTime + 0.25, parseSrtTimestamp(endRaw));
    const text = sanitizePlainText(parts.slice(arrowIdx + 1).join(' ').replace(/<[^>]+>/g, ''), 300);
    if (!text) continue;

    lines.push({
      id: createId('lyr'),
      startTime,
      endTime,
      text,
    });
  }

  return lines.sort((a, b) => a.startTime - b.startTime);
}

export function exportLrc(lines: LyricLine[]): string {
  return [...lines]
    .sort((a, b) => a.startTime - b.startTime)
    .map((l) => `${formatLrcTimestamp(l.startTime)}${l.text}`)
    .join('\n');
}

export function exportSrt(lines: LyricLine[]): string {
  return [...lines]
    .sort((a, b) => a.startTime - b.startTime)
    .map((l, idx) => `${idx + 1}\n${formatSrtTimestamp(l.startTime)} --> ${formatSrtTimestamp(l.endTime)}\n${l.text}`)
    .join('\n\n');
}

export function findActiveLyricIndex(lines: LyricLine[], time: number): number {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (time >= line.startTime && time <= line.endTime) return i;
  }
  return -1;
}

export function buildLyricsFromPlainText(rawText: string, startSec = 0, lineDurationSec = 4): LyricLine[] {
  const rows = rawText
    .split(/\r?\n/)
    .map((r) => sanitizePlainText(r.trim(), 240))
    .filter(Boolean);
  return rows.map((text, idx) => ({
    id: createId('lyr'),
    startTime: startSec + idx * lineDurationSec,
    endTime: startSec + (idx + 1) * lineDurationSec,
    text,
  }));
}
