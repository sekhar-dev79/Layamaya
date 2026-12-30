import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { SilenceRegion } from '@/engines/audio/advancedAudioTools';
import { formatTime } from '@/utils/format';
import type { TimeRange, WaveMode } from './types';

interface WaveformProps {
  peaks: number[];
  durationSec: number;
  /** Read every frame, so playback never re-renders React */
  mediaRef: RefObject<HTMLMediaElement | null>;
  mode: WaveMode;
  range: TimeRange;
  marks?: SilenceRegion[];
  markKind?: 'remove' | 'split';
  onRange: (start: number, end: number) => void;
  onSeek: (sec: number) => void;
}

const RULER_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];

function drawWave(
  canvas: HTMLCanvasElement,
  peaks: number[],
  opts: { inside: string; outside: string; range: TimeRange; duration: number; select: boolean },
): void {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  if (w < 2 || h < 2) return;
  // Browsers refuse canvases wider than 16k, which a zoomed waveform could reach
  const dpr = Math.min(window.devicePixelRatio || 1, 2, 15000 / w);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const top = Math.max(0.02, peaks.reduce((a, b) => Math.max(a, b), 0));
  const bars = Math.max(1, Math.floor(w / 3));
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i / bars) * peaks.length);
    const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * peaks.length));
    let p = 0;
    for (let k = from; k < to; k++) p = Math.max(p, peaks[k] ?? 0);
    const bar = Math.max(1.5, (p / top) * h * 0.92);
    const t = ((i + 0.5) / bars) * opts.duration;
    ctx.fillStyle = !opts.select || (t >= opts.range.start && t <= opts.range.end) ? opts.inside : opts.outside;
    ctx.beginPath();
    ctx.roundRect(i * 3, (h - bar) / 2, 2, bar, 1);
    ctx.fill();
  }
}

/** Click to jump, drag to select. Handles also move with the arrow keys. */
export function Waveform({ peaks, durationSec, mediaRef, mode, range, marks, markKind, onRange, onSeek }: WaveformProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ kind: 'new' | 'start' | 'end' | 'move'; x: number; at: number; range: TimeRange; moved: boolean } | null>(null);
  const [zoom, setZoom] = useState(1);
  const select = mode !== 'view';
  const total = Math.max(0.05, durationSec);
  const pct = (sec: number) => `${(Math.max(0, Math.min(total, sec)) / total) * 100}%`;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const paint = () => {
      const css = getComputedStyle(canvas);
      drawWave(canvas, peaks, {
        inside: css.getPropertyValue(mode === 'cut' ? '--danger' : mode === 'noise' ? '--warning' : '--accent').trim(),
        outside: css.getPropertyValue(mode === 'cut' || mode === 'noise' ? '--accent' : '--wave-dim').trim() || '#888',
        range,
        duration: total,
        select,
      });
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(canvas);
    const theme = new MutationObserver(paint);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      ro.disconnect();
      theme.disconnect();
    };
  }, [peaks, mode, range, total, select]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = mediaRef.current;
      if (el && headRef.current) headRef.current.style.left = `${(Math.min(total, el.currentTime) / total) * 100}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [mediaRef, total]);

  const timeAt = (clientX: number) => {
    const box = trackRef.current?.getBoundingClientRect();
    return box ? Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * total : 0;
  };

  const begin = (kind: 'new' | 'start' | 'end' | 'move') => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, at: timeAt(e.clientX), range, moved: false };
  };

  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < 4) return;
    d.moved = true;
    const t = timeAt(e.clientX);
    if (d.kind === 'new') {
      if (select) onRange(d.at, t);
      else onSeek(t);
    } else if (d.kind === 'start') onRange(Math.min(t, d.range.end - 0.05), d.range.end);
    else if (d.kind === 'end') onRange(d.range.start, Math.max(t, d.range.start + 0.05));
    else {
      const span = d.range.end - d.range.start;
      const start = Math.max(0, Math.min(total - span, d.range.start + t - d.at));
      onRange(start, start + span);
    }
  };

  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && (d.kind === 'new' || d.kind === 'move')) onSeek(d.at);
  };

  const nudge = (which: 'start' | 'end') => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 0.1;
    const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -5, PageUp: 5 }[e.key];
    let next = by === undefined ? null : range[which] + by;
    if (e.key === 'Home') next = which === 'start' ? 0 : range.start + 0.05;
    if (e.key === 'End') next = which === 'end' ? total : range.end - 0.05;
    if (next === null) return;
    e.preventDefault();
    if (which === 'start') onRange(Math.min(next, range.end - 0.05), range.end);
    else onRange(range.start, Math.max(next, range.start + 0.05));
  };

  const step = RULER_STEPS.find((s) => (total / s) <= 8 * zoom) ?? 3600;
  const ticks = Array.from({ length: Math.floor(total / step) }, (_, i) => (i + 1) * step).filter((t) => t < total * 0.985);
  const maxZoom = Math.min(32, Math.max(1, Math.ceil(total / 3)));
  const bind = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  return (
    <div className="wave" data-mode={mode}>
      <div className="wave-scroll">
        <div ref={trackRef} className="wave-track" style={{ width: `${zoom * 100}%` }} onPointerDown={begin('new')} {...bind}>
          <canvas ref={canvasRef} />
          {marks?.map((m) =>
            markKind === 'split' ? (
              <span key={m.startSec} className="wave-split" style={{ left: pct(m.startSec) }} />
            ) : (
              <span key={m.startSec} className="wave-gap" style={{ left: pct(m.startSec), width: pct(m.endSec - m.startSec) }} />
            ),
          )}
          {select && (
            <>
              <div className="wave-range" style={{ left: pct(range.start), width: pct(range.end - range.start) }}>
                <span className="wave-grip" title="Drag to move the selection" onPointerDown={begin('move')} {...bind} />
              </div>
              {(['start', 'end'] as const).map((which) => (
                <div
                  key={which}
                  role="slider"
                  tabIndex={0}
                  className="wave-handle"
                  data-side={which}
                  data-testid={`waveform-${which}-handle`}
                  aria-label={which === 'start' ? 'Selection start' : 'Selection end'}
                  aria-valuemin={0}
                  aria-valuemax={Number(total.toFixed(2))}
                  aria-valuenow={Number(range[which].toFixed(2))}
                  aria-valuetext={formatTime(range[which], true)}
                  style={{ left: pct(range[which]) }}
                  onPointerDown={begin(which)}
                  onKeyDown={nudge(which)}
                  {...bind}
                />
              ))}
            </>
          )}
          <div ref={headRef} className="wave-head" />
          <div className="wave-ruler" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} style={{ left: pct(t) }}>
                {formatTime(t, step < 1)}
              </span>
            ))}
          </div>
        </div>
      </div>
      {maxZoom > 1 && (
        <div className="wave-zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 2))}>
            <ZoomOut />
          </button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= maxZoom} onClick={() => setZoom((z) => Math.min(maxZoom, z * 2))}>
            <ZoomIn />
          </button>
        </div>
      )}
    </div>
  );
}

/** Small waveform for lanes and results. Clicking jumps there. */
export function MiniWave({ peaks, mediaRef, onSeek }: { peaks: number[]; mediaRef?: RefObject<HTMLMediaElement | null>; onSeek?: (fraction: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const headRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const paint = () =>
      drawWave(canvas, peaks, {
        inside: getComputedStyle(canvas).getPropertyValue('--accent').trim(),
        outside: '#888', range: { start: 0, end: 1 }, duration: 1, select: false,
      });
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [peaks]);
  useEffect(() => {
    if (!mediaRef) return;
    let raf = 0;
    const tick = () => {
      const el = mediaRef.current;
      if (el && headRef.current) headRef.current.style.left = `${el.duration > 0 ? (el.currentTime / el.duration) * 100 : 0}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [mediaRef]);
  return (
    <div
      className="mini-wave"
      data-seek={Boolean(onSeek)}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onSeek?.((e.clientX - box.left) / box.width);
      }}
    >
      <canvas ref={canvasRef} />
      {mediaRef && <span ref={headRef} className="wave-head" />}
    </div>
  );
}
