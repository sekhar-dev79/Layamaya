import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { formatTime } from '@/utils/format';
import { cn, Button } from '@/components/common/ui';
import type { SilenceRegion } from '@/engines/audio/advancedAudioTools';

export type WaveformRangeMode = 'keep' | 'cut' | 'noise' | 'view';

export interface WaveformRangeEditorProps {
  peaks: number[];
  durationSec: number;
  currentTimeSec: number;
  startSec: number;
  endSec: number;
  mode?: WaveformRangeMode;
  silenceRegions?: SilenceRegion[];
  isPreviewingSelection?: boolean;
  stereoLabel?: string;
  stereoOk?: boolean;
  onChangeStart: (sec: number) => void;
  onChangeEnd: (sec: number) => void;
  onChangeRange?: (start: number, end: number) => void;
  onSeek: (sec: number) => void;
  onTogglePreviewSelection?: () => void;
  compact?: boolean;
}

type DragTarget = 'start' | 'end' | 'window' | 'seek' | null;

/**
 * Interactive high-DPI waveform editor with two prominent draggable vertical cut lines,
 * draggable window slide, playhead seeking, silence/noise shading overlays, zoom,
 * and full desktop + mobile touch pointer capture support.
 */
export function WaveformRangeEditor({
  peaks,
  durationSec,
  currentTimeSec,
  startSec,
  endSec,
  mode = 'keep',
  silenceRegions,
  isPreviewingSelection = false,
  stereoLabel,
  stereoOk = true,
  onChangeStart,
  onChangeEnd,
  onChangeRange,
  onSeek,
  onTogglePreviewSelection,
  compact = false,
}: WaveformRangeEditorProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const dragOriginRef = useRef<{ x: number; start: number; end: number; width: number }>({
    x: 0,
    start: 0,
    end: 0,
    width: 1,
  });

  const safeDur = Math.max(0.1, durationSec);
  const safeStart = Math.max(0, Math.min(safeDur - 0.05, startSec));
  const safeEnd = Math.max(safeStart + 0.05, Math.min(safeDur, endSec));
  const startPct = (safeStart / safeDur) * 100;
  const endPct = (safeEnd / safeDur) * 100;
  const playPct = Math.max(0, Math.min(100, (currentTimeSec / safeDur) * 100));
  const showHandles = mode !== 'view';

  const normalizedPeaks = useMemo(() => {
    if (peaks.length === 0) return [];
    let maxP = 0.01;
    for (let i = 0; i < peaks.length; i++) if (peaks[i] > maxP) maxP = peaks[i];
    return peaks.map((p) => Math.max(0.03, p / maxP));
  }, [peaks]);

  // Draw crisp symmetrical waveform on high-DPI canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = trackRef.current;
    if (!canvas || !container || normalizedPeaks.length === 0) return;

    const render = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(120, Math.floor(rect.width));
      const height = Math.max(64, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle center line & time ticks
      const midY = height / 2;
      ctx.fillStyle = '#090910';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Time ruler ticks at bottom
      const tickCount = Math.max(4, Math.min(24, Math.floor(width / 80)));
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (let t = 0; t <= tickCount; t++) {
        const x = (t / tickCount) * width;
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
        if (t > 0 && t < tickCount) {
          ctx.fillText(formatTime((t / tickCount) * safeDur, true), x + 3, height - 4);
        }
      }

      // Draw waveform bars
      const count = normalizedPeaks.length;
      const barStep = width / count;
      const barW = Math.max(1.2, barStep * 0.72);
      const maxBarH = height * 0.41;

      for (let i = 0; i < count; i++) {
        const frac = i / count;
        const t = frac * safeDur;
        const inside = t >= safeStart && t <= safeEnd;
        const x = frac * width;
        const h = Math.max(2, normalizedPeaks[i] * maxBarH);

        if (mode === 'cut') {
          ctx.fillStyle = inside ? '#ef4444' : '#8b5cf6';
        } else if (mode === 'noise') {
          ctx.fillStyle = inside ? '#f59e0b' : '#38bdf8';
        } else if (mode === 'keep') {
          ctx.fillStyle = inside ? '#a78bfa' : 'rgba(148,163,184,0.3)';
        } else {
          ctx.fillStyle = '#38bdf8';
        }

        // Top half + bottom mirrored half
        ctx.fillRect(x, midY - h, barW, h * 2);
      }

      // Silence region overlays (for Auto Silence Remover)
      if (silenceRegions && silenceRegions.length > 0) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)';
        ctx.lineWidth = 1;
        for (const reg of silenceRegions) {
          const sx = (reg.startSec / safeDur) * width;
          const ex = (reg.endSec / safeDur) * width;
          const rw = Math.max(2, ex - sx);
          ctx.fillRect(sx, 0, rw, height);
          ctx.strokeRect(sx + 0.5, 0.5, rw - 1, height - 1);
        }
      }
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(container);
    return () => ro.disconnect();
  }, [normalizedPeaks, safeDur, safeStart, safeEnd, mode, silenceRegions, zoom]);

  const timeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((frac * safeDur).toFixed(2));
  };

  const beginDrag = (target: DragTarget, e: React.PointerEvent) => {
    e.stopPropagation();
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragTarget(target);
    dragOriginRef.current = {
      x: e.clientX,
      start: safeStart,
      end: safeEnd,
      width: Math.max(1, rect.width),
    };
    if (target === 'seek') {
      onSeek(timeFromClientX(e.clientX));
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragTarget) return;
    const minGap = Math.min(0.25, safeDur * 0.05);
    if (dragTarget === 'start') {
      const t = timeFromClientX(e.clientX);
      onChangeStart(Math.max(0, Math.min(t, safeEnd - minGap)));
    } else if (dragTarget === 'end') {
      const t = timeFromClientX(e.clientX);
      onChangeEnd(Math.min(safeDur, Math.max(t, safeStart + minGap)));
    } else if (dragTarget === 'window') {
      const { x, start, end, width } = dragOriginRef.current;
      const deltaSec = ((e.clientX - x) / width) * safeDur;
      const span = end - start;
      const nextStart = Math.max(0, Math.min(safeDur - span, start + deltaSec));
      const nextEnd = nextStart + span;
      if (onChangeRange) {
        onChangeRange(Number(nextStart.toFixed(2)), Number(nextEnd.toFixed(2)));
      } else {
        onChangeStart(Number(nextStart.toFixed(2)));
        onChangeEnd(Number(nextEnd.toFixed(2)));
      }
    } else if (dragTarget === 'seek') {
      onSeek(timeFromClientX(e.clientX));
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragTarget) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // already released
      }
      setDragTarget(null);
    }
  };

  const accentLine = mode === 'cut' ? 'bg-red-500' : mode === 'noise' ? 'bg-amber-400' : 'bg-emerald-400';
  const accentEndLine = mode === 'cut' ? 'bg-red-500' : mode === 'noise' ? 'bg-amber-400' : 'bg-cyan-400';
  const accentPill =
    mode === 'cut'
      ? 'bg-red-500 text-white border-red-200'
      : mode === 'noise'
        ? 'bg-amber-400 text-zinc-950 border-amber-100'
        : 'bg-emerald-400 text-zinc-950 border-white';
  const accentEndPill =
    mode === 'cut'
      ? 'bg-red-500 text-white border-red-200'
      : mode === 'noise'
        ? 'bg-amber-400 text-zinc-950 border-amber-100'
        : 'bg-cyan-400 text-zinc-950 border-white';

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-2.5">
      {/* Header info + zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex flex-wrap items-center gap-2">
          {showHandles ? (
            <span className="font-semibold text-[var(--text-secondary)]">
              {mode === 'cut'
                ? `Drag lines to DELETE: ${formatTime(safeStart, true)} → ${formatTime(safeEnd, true)} (${formatTime(safeEnd - safeStart, true)})`
                : mode === 'noise'
                  ? `Noise Profile Sample: ${formatTime(safeStart, true)} → ${formatTime(safeEnd, true)}`
                  : `Drag vertical lines to cut: ${formatTime(safeStart, true)} → ${formatTime(safeEnd, true)} (${formatTime(safeEnd - safeStart, true)})`}
            </span>
          ) : (
            <span className="font-semibold text-[var(--text-secondary)]">
              Waveform · Click or drag to seek ({formatTime(currentTimeSec, true)} / {formatTime(safeDur, true)})
            </span>
          )}
          {stereoLabel && (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 font-medium',
                stereoOk
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/25',
              )}
            >
              {stereoLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out waveform"
            onClick={() => setZoom((z) => Math.max(1, z / 2))}
            disabled={zoom <= 1}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-7 text-center font-mono text-[var(--text-muted)]">{zoom}×</span>
          <button
            type="button"
            aria-label="Zoom in waveform"
            onClick={() => setZoom((z) => Math.min(8, z * 2))}
            disabled={zoom >= 8}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable zoom track (horizontal padding keeps 0% and 100% cut handles fully unclipped & easy to grab) */}
      <div
        ref={scrollRef}
        className="w-full overflow-x-auto overflow-y-hidden rounded-md border border-[var(--border-strong)]/60 bg-black/80"
      >
        <div style={{ width: `${zoom * 100}%` }} className="min-w-full px-4 py-1">
        <div
          ref={trackRef}
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => beginDrag('seek', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={cn(
            'relative w-full select-none cursor-crosshair',
            compact ? 'h-20' : 'h-28 sm:h-32',
          )}
        >
          <canvas ref={canvasRef} className="block h-full w-full pointer-events-none" />

          {/* Shaded cut-out / selection overlays */}
          {showHandles && mode === 'keep' && (
            <>
              <div
                style={{ left: 0, width: `${startPct}%` }}
                className="pointer-events-none absolute inset-y-0 bg-black/62"
              />
              <div
                style={{ left: `${endPct}%`, right: 0 }}
                className="pointer-events-none absolute inset-y-0 bg-black/62"
              />
              {/* Draggable top center bridge to slide whole selection window */}
              <div
                role="presentation"
                title="Drag to slide selection window"
                style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                onPointerDown={(e) => beginDrag('window', e)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className="absolute top-0 h-5 cursor-grab border-y border-emerald-400/50 bg-[var(--accent)]/18 hover:bg-[var(--accent)]/30 active:cursor-grabbing"
              />
            </>
          )}

          {showHandles && (mode === 'cut' || mode === 'noise') && (
            <div
              role="presentation"
              title="Drag to slide range"
              style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
              onPointerDown={(e) => beginDrag('window', e)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className={cn(
                'absolute inset-y-0 cursor-grab active:cursor-grabbing',
                mode === 'cut'
                  ? 'border-x border-red-500/70 bg-red-500/20'
                  : 'border-x border-amber-400/70 bg-amber-400/18',
              )}
            />
          )}

          {/* Live Playhead */}
          <div
            style={{ left: `${playPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
          >
            <div className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-white" />
          </div>

          {/* Draggable LEFT Vertical Cut Handle */}
          {showHandles && (
            <div
              role="slider"
              aria-label="Cut start handle"
              aria-valuemin={0}
              aria-valuemax={safeDur}
              aria-valuenow={safeStart}
              tabIndex={0}
              data-testid="waveform-start-handle"
              style={{ left: `${startPct}%`, touchAction: 'none' }}
              onPointerDown={(e) => beginDrag('start', e)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="group absolute inset-y-0 z-20 flex w-7 -translate-x-1/2 cursor-ew-resize items-center justify-center"
            >
              <div className={cn('h-full w-[3px] shadow-[0_0_8px_rgba(52,211,153,0.9)]', accentLine)} />
              <div
                className={cn(
                  'absolute top-1/2 flex h-10 w-4 -translate-y-1/2 flex-col items-center justify-center gap-[2px] rounded-full border shadow-lg',
                  accentPill,
                )}
              >
                <span className="h-2.5 w-[1.5px] rounded bg-current opacity-85" />
              </div>
              <span className="pointer-events-none absolute top-1 left-4 whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white shadow">
                {formatTime(safeStart, true)}
              </span>
            </div>
          )}

          {/* Draggable RIGHT Vertical Cut Handle */}
          {showHandles && (
            <div
              role="slider"
              aria-label="Cut end handle"
              aria-valuemin={0}
              aria-valuemax={safeDur}
              aria-valuenow={safeEnd}
              tabIndex={0}
              data-testid="waveform-end-handle"
              style={{ left: `${endPct}%`, touchAction: 'none' }}
              onPointerDown={(e) => beginDrag('end', e)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="group absolute inset-y-0 z-20 flex w-7 -translate-x-1/2 cursor-ew-resize items-center justify-center"
            >
              <div className={cn('h-full w-[3px] shadow-[0_0_8px_rgba(34,211,238,0.9)]', accentEndLine)} />
              <div
                className={cn(
                  'absolute top-1/2 flex h-10 w-4 -translate-y-1/2 flex-col items-center justify-center gap-[2px] rounded-full border shadow-lg',
                  accentEndPill,
                )}
              >
                <span className="h-2.5 w-[1.5px] rounded bg-current opacity-85" />
              </div>
              <span className="pointer-events-none absolute top-1 right-4 whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white shadow">
                {formatTime(safeEnd, true)}
              </span>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Action buttons under waveform */}
      <div className="flex flex-wrap items-center gap-1.5">
        {showHandles && (
          <>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onChangeStart(Number(Math.min(currentTimeSec, safeEnd - 0.1).toFixed(2)))}
            >
              Set Start ({formatTime(currentTimeSec, true)})
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onChangeEnd(Number(Math.max(currentTimeSec, safeStart + 0.1).toFixed(2)))}
            >
              Set End ({formatTime(currentTimeSec, true)})
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (onChangeRange) onChangeRange(0, Number(safeDur.toFixed(2)));
                else {
                  onChangeStart(0);
                  onChangeEnd(Number(safeDur.toFixed(2)));
                }
              }}
            >
              <RotateCcw className="h-3 w-3" /> Full Track
            </Button>
          </>
        )}
        {onTogglePreviewSelection && showHandles && (
          <Button
            size="xs"
            variant={isPreviewingSelection ? 'primary' : 'secondary'}
            onClick={onTogglePreviewSelection}
          >
            {isPreviewingSelection ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {isPreviewingSelection
              ? 'Stop Preview'
              : mode === 'cut'
                ? 'Preview Cut Span'
                : `Preview Clip (${formatTime(safeEnd - safeStart, true)})`}
          </Button>
        )}
      </div>
    </div>
  );
}
