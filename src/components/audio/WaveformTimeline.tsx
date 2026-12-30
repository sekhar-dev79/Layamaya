import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Repeat,
  Repeat1,
  Shuffle,
  ZoomIn,
  ZoomOut,
  Scissors,
  Repeat2,
  SlidersHorizontal,
} from 'lucide-react';
import { AudioFxDialog } from '@/components/audio/AudioFxPopover';
import { APP_CONFIG } from '@/config/app';
import { playbackEngine, type PlaybackSnapshot } from '@/engines/playback/playbackEngine';
import { cycleRepeatMode, playNextTrack, playPreviousTrack } from '@/engines/playback/playerQueue';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { formatTime } from '@/utils/format';
import { IconButton, cn } from '@/components/common/ui';

export function WaveformTimeline() {
  const [pb, setPb] = useState<PlaybackSnapshot>(() => playbackEngine.getSnapshot());
  const [fxOpen, setFxOpen] = useState(false);
  const [dragging, setDragging] = useState<'playhead' | 'start' | 'end' | null>(null);
  const trackContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const tracks = useLibraryStore((s) => s.tracks);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);

  const timeline = useProjectStore((s) => s.project.timeline);
  const updateProject = useProjectStore((s) => s.updateProject);
  const estimatedBpm = useEditorStore((s) => s.estimatedBpm);

  const activeTrack = tracks.find((t) => t.id === activeTrackId);
  const duration = Math.max(0.1, pb.duration || activeTrack?.metadata.durationSec || 0);
  const trimStart = Math.max(0, Math.min(duration, timeline.trimStart || 0));
  const trimEnd = timeline.trimEnd > trimStart ? Math.min(duration, timeline.trimEnd) : duration;

  useEffect(() => playbackEngine.subscribe(setPb), []);

  useEffect(() => {
    const isTrimmedSubRange =
      timeline.loopSelection &&
      trimEnd > trimStart &&
      (trimStart > 0.25 || (duration > 1 && trimEnd < duration - 0.5));
    playbackEngine.setLoopRange(isTrimmedSubRange, trimStart, trimEnd);
  }, [timeline.loopSelection, trimStart, trimEnd, duration]);

  // Draw waveform peaks canvas cleanly
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, w, h);

    const cs = getComputedStyle(document.documentElement);
    const colMuted = cs.getPropertyValue('--text-muted').trim() || 'rgba(148,163,184,0.6)';
    const colText = cs.getPropertyValue('--text-primary').trim() || '#ffffff';
    const colAccent = cs.getPropertyValue('--accent').trim() || '#9d6bff';
    const colSecondary = cs.getPropertyValue('--accent-secondary').trim() || '#f5a524';
    const isLight = cs.colorScheme === 'light';

    // Subtle time ruler marks (theme-aware for both dark & light Layamaya themes)
    ctx.fillStyle = colMuted;
    ctx.font = '500 9px "JetBrains Mono", monospace';
    const secStep = duration > 180 ? 30 : duration > 60 ? 10 : duration > 20 ? 5 : 2;
    for (let s = 0; s <= duration; s += secStep) {
      const x = (s / duration) * w;
      ctx.fillRect(x, 0, 1, 6);
      if (x + 28 < w) ctx.fillText(formatTime(s), x + 3, 10);
    }

    const peaks = activeTrack?.peaks ?? [];
    const midY = h * 0.56;
    const maxAmp = h * 0.34;
    const startFrac = trimStart / duration;
    const endFrac = trimEnd / duration;

    if (peaks.length > 0) {
      const barCount = Math.min(peaks.length, Math.max(80, Math.floor(w / 3)));
      const step = w / barCount;
      for (let i = 0; i < barCount; i++) {
        const frac = i / barCount;
        const pIdx = Math.min(peaks.length - 1, Math.floor(frac * peaks.length));
        const val = Math.max(0.05, peaks[pIdx]);
        const bh = val * maxAmp;
        const x = i * step;
        const inRange = frac >= startFrac && frac <= endFrac;
        const played = frac <= pb.currentTime / duration;
        ctx.fillStyle = !inRange
          ? isLight ? 'rgba(100,116,139,0.22)' : 'rgba(148,163,184,0.16)'
          : played
            ? colAccent
            : isLight ? 'rgba(124,58,237,0.34)' : 'rgba(167,139,250,0.48)';
        ctx.fillRect(x, midY - bh, Math.max(1.5, step * 0.62), bh * 2);
      }
    } else {
      ctx.strokeStyle = colMuted;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
    }

    // Selected trim range highlight
    const sx = startFrac * w;
    const ex = endFrac * w;
    ctx.fillStyle = isLight ? 'rgba(124,58,237,0.08)' : 'rgba(157,107,255,0.1)';
    ctx.fillRect(sx, 0, Math.max(0, ex - sx), h);
    ctx.fillStyle = colSecondary;
    ctx.fillRect(sx, 0, 2, h);
    ctx.fillRect(Math.max(0, ex - 2), 0, 2, h);

    // Playhead
    const px = (pb.currentTime / duration) * w;
    ctx.fillStyle = colText;
    ctx.fillRect(px - 1, 0, 2, h);
  }, [activeTrack, duration, pb.currentTime, trimStart, trimEnd, timeline.zoom]);

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const el = trackContainerRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return frac * duration;
    },
    [duration],
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const t = timeFromClientX(e.clientX);
      if (dragging === 'playhead') {
        playbackEngine.seek(t);
      } else if (dragging === 'start') {
        updateProject(
          (p) => ({
            ...p,
            timeline: { ...p.timeline, trimStart: Math.max(0, Math.min(trimEnd - 0.5, t)) },
          }),
          'trim-start',
        );
      } else if (dragging === 'end') {
        updateProject(
          (p) => ({
            ...p,
            timeline: { ...p.timeline, trimEnd: Math.max(trimStart + 0.5, Math.min(duration, t)) },
          }),
          'trim-end',
        );
      }
    };
    const onUp = () => setDragging(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, duration, timeFromClientX, trimEnd, trimStart, updateProject]);

  const handleTrackStep = (delta: 1 | -1) => {
    if (delta === 1) void playNextTrack(false, pb.isPlaying);
    else void playPreviousTrack(pb.isPlaying);
  };

  const applyDurationPreset = (sec: number | 'full') => {
    updateProject((p) => {
      if (sec === 'full') return { ...p, timeline: { ...p.timeline, trimStart: 0, trimEnd: 0 } };
      const start = Math.min(p.timeline.trimStart, Math.max(0, duration - sec));
      return {
        ...p,
        timeline: {
          ...p.timeline,
          trimStart: start,
          trimEnd: Math.min(duration, start + sec),
        },
      };
    });
  };

  return (
    <div className="flex flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Transport Row */}
      <div className="flex items-center justify-between gap-2 px-2 py-1 lg:flex-wrap lg:px-3 lg:py-1.5">
        {/* Left: Playback controls */}
        <div className="flex items-center gap-1">
          <IconButton label="Previous track" className="max-lg:hidden" onClick={() => handleTrackStep(-1)}>
            <SkipBack className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Rewind 5 seconds" onClick={() => playbackEngine.seekBy(-5)}>
            <RotateCcw className="h-3.5 w-3.5" />
          </IconButton>
          <button
            type="button"
            aria-label={pb.isPlaying ? 'Pause' : 'Play'}
            onClick={() => void playbackEngine.togglePlay()}
            className="flex h-11 w-11 items-center justify-center rounded-full lg:h-8 lg:w-8 bg-[var(--accent)] text-[var(--accent-fg)] shadow hover:bg-[var(--accent-hover)] cursor-pointer transition-transform active:scale-95"
          >
            {pb.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>
          <IconButton label="Stop" className="max-lg:hidden" onClick={() => playbackEngine.stop()}>
            <Square className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Forward 5 seconds" onClick={() => playbackEngine.seekBy(5)}>
            <RotateCw className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Next track" className="max-lg:hidden" onClick={() => handleTrackStep(1)}>
            <SkipForward className="h-3.5 w-3.5" />
          </IconButton>

          <div className="ml-2 flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span className="text-[var(--text-primary)]">{formatTime(pb.currentTime, true)}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="text-[var(--text-secondary)]">{formatTime(duration)}</span>
          </div>

          {estimatedBpm > 0 && (
            <span
              title="Estimated BPM from live low-frequency onset intervals"
              className="ml-2 hidden rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] md:inline"
            >
              ~{estimatedBpm} BPM
            </span>
          )}
        </div>

        {/* Center: Trim presets */}
        <div className="hidden items-center gap-1 lg:flex">
          <Scissors className="mr-1 h-3 w-3 text-[var(--text-muted)]" />
          {APP_CONFIG.quickDurationPresetsSec.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => applyDurationPreset(s)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors',
                Math.abs(trimEnd - trimStart - s) < 0.25
                  ? 'bg-[var(--accent)]/20 text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
              )}
            >
              {s}s
            </button>
          ))}
          <button
            type="button"
            onClick={() => applyDurationPreset('full')}
            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Full
          </button>
          <span className="ml-1.5 font-mono text-[10px] text-[var(--accent-secondary)] tabular-nums">
            {formatTime(trimStart)}–{formatTime(trimEnd)} ({formatTime(trimEnd - trimStart)})
          </span>
        </div>

        {/* Right: Speed, Loop, Shuffle, Volume, Zoom */}
        <div className="flex items-center gap-1">
          <select
            aria-label="Playback speed"
            value={pb.playbackRate}
            onChange={(e) => playbackEngine.setPlaybackRate(Number(e.target.value))}
            className="max-lg:hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]"
          >
            {APP_CONFIG.playbackSpeeds.map((sp) => (
              <option key={sp} value={sp}>{sp}x</option>
            ))}
          </select>

          <IconButton
            className="max-lg:hidden"
            label={pb.shuffle ? 'Shuffle playlist: On' : 'Shuffle playlist: Off'}
            active={pb.shuffle}
            onClick={() => playbackEngine.toggleShuffle()}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </IconButton>

          <IconButton
            className="max-lg:hidden"
            label={`Repeat: ${pb.repeatMode === 'track' ? 'One song' : pb.repeatMode === 'playlist' ? 'All songs' : 'Off'}`}
            active={pb.repeatMode !== 'off'}
            onClick={() => cycleRepeatMode()}
          >
            {pb.repeatMode === 'track' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
          </IconButton>

          <IconButton
            label={timeline.loopSelection ? 'Loop selected range (A–B): On' : 'Loop selected range (A–B): Off'}
            active={timeline.loopSelection}
            onClick={() =>
              updateProject((p) => ({
                ...p,
                timeline: { ...p.timeline, loopSelection: !p.timeline.loopSelection },
              }))
            }
          >
            <Repeat2 className="h-3.5 w-3.5" />
          </IconButton>

          <IconButton className="max-lg:hidden" label={pb.muted ? 'Unmute' : 'Mute'} onClick={() => playbackEngine.toggleMute()}>
            {pb.muted || pb.volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </IconButton>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.01}
            value={pb.muted ? 0 : pb.volume}
            onChange={(e) => playbackEngine.setVolume(parseFloat(e.target.value))}
            className="hidden h-1 w-16 lg:block accent-[var(--accent)] cursor-pointer"
          />

          <IconButton
            label="Audio EQ & Advanced Options"
            active={fxOpen}
            onClick={() => setFxOpen(true)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </IconButton>

          <IconButton
            label="Zoom out timeline" className="max-lg:hidden"
            onClick={() => updateProject((p) => ({ ...p, timeline: { ...p.timeline, zoom: Math.max(1, p.timeline.zoom - 0.5) } }))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            label="Zoom in timeline" className="max-lg:hidden"
            onClick={() => updateProject((p) => ({ ...p, timeline: { ...p.timeline, zoom: Math.min(10, p.timeline.zoom + 0.5) } }))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Waveform Scrubber & Trim Handles */}
      <div className="overflow-x-auto px-3 pb-2">
        <div
          ref={trackContainerRef}
          style={{ width: `${Math.max(100, timeline.zoom * 100)}%` }}
          className="relative h-11 select-none lg:h-14 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] cursor-pointer"
          onPointerDown={(e) => {
            const t = timeFromClientX(e.clientX);
            playbackEngine.seek(t);
            setDragging('playhead');
          }}
        >
          <canvas ref={canvasRef} className="h-full w-full block" />

          {/* Start trim handle */}
          <div
            role="slider"
            aria-label="Trim start"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={trimStart}
            tabIndex={0}
            style={{ left: `${(trimStart / duration) * 100}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDragging('start');
            }}
            className="absolute inset-y-0 z-10 w-3 -translate-x-1/2 cursor-ew-resize group"
          >
            <div className="mx-auto flex h-full w-1 items-center justify-center rounded bg-[var(--accent-secondary)]">
              <div className="h-5 w-2.5 rounded-sm bg-[var(--accent-secondary)] shadow" />
            </div>
          </div>

          {/* End trim handle */}
          <div
            role="slider"
            aria-label="Trim end"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={trimEnd}
            tabIndex={0}
            style={{ left: `${(trimEnd / duration) * 100}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDragging('end');
            }}
            className="absolute inset-y-0 z-10 w-3 -translate-x-1/2 cursor-ew-resize"
          >
            <div className="mx-auto flex h-full w-1 items-center justify-center rounded bg-[var(--accent-secondary)]">
              <div className="h-5 w-2.5 rounded-sm bg-[var(--accent-secondary)] shadow" />
            </div>
          </div>
        </div>
      </div>

      {pb.error && (
        <div className="border-t border-red-500/20 bg-red-500/10 px-3 py-1 text-[11px] text-red-300">
          {pb.error}
        </div>
      )}
      <AudioFxDialog open={fxOpen} onClose={() => setFxOpen(false)} />
    </div>
  );
}
