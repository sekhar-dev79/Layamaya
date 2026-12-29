import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, RotateCcw, SlidersHorizontal, Moon } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { audioEngine, EQ_BANDS, EQ_PRESETS, type AudioDspState } from '@/engines/audio/audioEngine';
import { playbackEngine, type PlaybackSnapshot } from '@/engines/playback/playbackEngine';
import { formatTime } from '@/utils/format';
import { Button, SwitchRow, cn } from '@/components/common/ui';

export function AudioFxDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [dsp, setDsp] = useState<AudioDspState>(() => audioEngine.getDspState());
  const [pb, setPb] = useState<PlaybackSnapshot>(() => playbackEngine.getSnapshot());

  useEffect(() => audioEngine.subscribeDsp(setDsp), []);
  useEffect(() => playbackEngine.subscribe(setPb), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Advanced Audio Options & Equalizer"
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold">Advanced Audio &amp; 5-Band EQ</h2>
          </div>
          <div className="flex items-center gap-1">
            <Button size="xs" variant="ghost" onClick={() => audioEngine.resetDsp()}>
              <RotateCcw className="h-3 w-3" /> Reset
            </Button>
            <button
              type="button"
              aria-label="Close audio options"
              onClick={onClose}
              className="rounded-md p-1 hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[78vh] space-y-4 overflow-y-auto p-4 text-xs">
          {/* EQ Presets */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Equalizer Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EQ_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => audioEngine.applyEqPreset(preset.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[10px] font-medium cursor-pointer',
                    dsp.presetId === preset.id
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                  )}
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* 5-Band Graphic Equalizer */}
          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span className="font-semibold uppercase tracking-wider">5-Band Equalizer</span>
              <span>Range: −12 dB to +12 dB</span>
            </div>
            <div className="space-y-2">
              {EQ_BANDS.map((band, i) => {
                const val = dsp.eqGains[i];
                return (
                  <label key={band.freq} className="grid grid-cols-[84px_1fr_44px] items-center gap-2 text-[11px]">
                    <span className="whitespace-nowrap text-[var(--text-secondary)]">
                      {band.label}
                      <span className="ml-1 text-[9px] text-[var(--text-muted)]">{band.short}</span>
                    </span>
                    <input
                      type="range"
                      aria-label={`${band.label} EQ`}
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => audioEngine.setEqBand(i, parseFloat(e.target.value))}
                      className="h-1.5 w-full accent-[var(--accent)] cursor-pointer"
                    />
                    <span className="text-right font-mono text-[10px] tabular-nums text-[var(--text-primary)]">
                      {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Spatial Balance & Preamp Boost */}
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">Stereo Balance (Pan)</span>
                <span className="font-mono text-[10px] text-[var(--text-primary)]">
                  {Math.abs(dsp.stereoPan) < 0.04
                    ? 'Center'
                    : dsp.stereoPan < 0
                      ? `L ${Math.round(Math.abs(dsp.stereoPan) * 100)}%`
                      : `R ${Math.round(dsp.stereoPan * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                aria-label="Stereo Balance"
                min={-1}
                max={1}
                step={0.02}
                value={dsp.stereoPan}
                onChange={(e) => audioEngine.setStereoPan(parseFloat(e.target.value))}
                className="h-1.5 w-full accent-[var(--accent)] cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">Preamp / Volume Boost</span>
                <span className="font-mono text-[10px] text-[var(--text-primary)]">
                  {Math.round(dsp.preamp * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Preamp Gain"
                min={0.4}
                max={1.8}
                step={0.05}
                value={dsp.preamp}
                onChange={(e) => audioEngine.setPreamp(parseFloat(e.target.value))}
                className="h-1.5 w-full accent-[var(--accent)] cursor-pointer"
              />
            </label>

            <SwitchRow
              label="Loudness Normalizer (Even Volume)"
              checked={dsp.normalizer}
              onChange={(enabled) => audioEngine.setNormalizerEnabled(enabled)}
            />
          </div>

          {/* Speed & Pitch */}
          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-secondary)]">Playback Speed</span>
              <select
                aria-label="Audio FX playback speed"
                value={pb.playbackRate}
                onChange={(e) => playbackEngine.setPlaybackRate(Number(e.target.value))}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 font-mono text-[11px]"
              >
                {APP_CONFIG.playbackSpeeds.map((sp) => (
                  <option key={sp} value={sp}>{sp}x</option>
                ))}
              </select>
            </div>
            <SwitchRow
              label="Preserve Pitch on Speed Change"
              checked={pb.preservesPitch}
              onChange={(enabled) => playbackEngine.setPreservesPitch(enabled)}
            />
          </div>

          {/* Sleep Timer */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <Moon className="h-3 w-3" /> Sleep Timer
              </span>
              {pb.sleepRemainingSec > 0 && (
                <span className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                  Pauses in {formatTime(pb.sleepRemainingSec)}
                </span>
              )}
            </div>
            <div className="grid grid-cols-5 gap-1">
              {[0, 10, 15, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => playbackEngine.setSleepTimer(m)}
                  className={cn(
                    'rounded-md border py-1.5 text-[10px] font-medium cursor-pointer',
                    (m === 0 && pb.sleepRemainingSec === 0) || (m > 0 && Math.abs(pb.sleepRemainingSec - m * 60) < 60 && pb.sleepRemainingSec > 0)
                      ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                  )}
                >
                  {m === 0 ? 'Off' : `${m}m`}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
            EQ and loudness tuning affect both live speaker playback and audio-reactive visualizers instantly. Settings stay saved locally.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
