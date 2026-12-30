import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Music,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import { AudioFxDialog } from '@/components/audio/AudioFxPopover';
import { playbackEngine, type PlaybackSnapshot } from '@/engines/playback/playbackEngine';
import { cycleRepeatMode, playNextTrack, playPreviousTrack } from '@/engines/playback/playerQueue';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { formatTime } from '@/utils/format';
import { Button, IconButton } from '@/components/common/ui';

/**
 * Persistent music-player bar shown on non-Studio routes (Audio Library, Home, Gallery, etc.)
 * so users can listen, shuffle, repeat, loop, seek, and skip across thousands of local songs seamlessly.
 */
export function MiniPlayerBar() {
  const navigate = useNavigate();
  const [pb, setPb] = useState<PlaybackSnapshot>(() => playbackEngine.getSnapshot());
  const [fxOpen, setFxOpen] = useState(false);
  const tracks = useLibraryStore((s) => s.tracks);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);

  useEffect(() => playbackEngine.subscribe(setPb), []);

  const activeTrack = tracks.find((t) => t.id === activeTrackId);
  if (!activeTrack) return null;

  const duration = Math.max(0.1, pb.duration || activeTrack.metadata.durationSec || 0);
  const progress = Math.max(0, Math.min(100, (pb.currentTime / duration) * 100));

  return (
    <div
      role="region"
      aria-label="Music player"
      className="relative z-30 shrink-0 border-t border-[var(--border-strong)] bg-[var(--bg-surface)]/98 backdrop-blur px-3 py-2"
    >
      {/* Thin full-width top seek bar */}
      <input
        type="range"
        aria-label="Seek position"
        min={0}
        max={duration}
        step={0.1}
        value={Math.min(duration, pb.currentTime)}
        onChange={(e) => playbackEngine.seek(parseFloat(e.target.value))}
        style={{
          background: `linear-gradient(90deg, var(--accent) ${progress}%, var(--border-subtle) ${progress}%)`,
        }}
        className="absolute inset-x-0 -top-1 h-1.5 w-full cursor-pointer appearance-none rounded-none accent-[var(--accent)]"
      />

      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        {/* Track info */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent)]/15 text-[var(--accent)]">
            <Music className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
              {activeTrack.metadata.displayTitle}
            </div>
            <div className="flex items-center gap-1.5 truncate text-[10px] text-[var(--text-muted)]">
              <span>{activeTrack.metadata.artist || activeTrack.metadata.album || 'Local track'}</span>
              <span>·</span>
              <span className="font-mono tabular-nums">
                {formatTime(pb.currentTime)} / {formatTime(duration)}
              </span>
            </div>
          </div>
        </div>

        {/* Center transport controls */}
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            className="max-sm:hidden"
            label={pb.shuffle ? 'Shuffle: On' : 'Shuffle: Off'}
            active={pb.shuffle}
            onClick={() => playbackEngine.toggleShuffle()}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Previous song" onClick={() => void playPreviousTrack(true)}>
            <SkipBack className="h-4 w-4" />
          </IconButton>
          <button
            type="button"
            aria-label={pb.isPlaying ? 'Pause' : 'Play'}
            onClick={() => void playbackEngine.togglePlay()}
            className="flex h-11 w-11 items-center justify-center rounded-full lg:h-9 lg:w-9 bg-[var(--accent)] text-[var(--accent-fg)] shadow hover:bg-[var(--accent-hover)] cursor-pointer transition-transform active:scale-95"
          >
            {pb.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>
          <IconButton label="Next song" onClick={() => void playNextTrack(false, true)}>
            <SkipForward className="h-4 w-4" />
          </IconButton>
          <IconButton
            className="max-sm:hidden"
            label={`Repeat: ${pb.repeatMode === 'track' ? 'One song' : pb.repeatMode === 'playlist' ? 'All songs' : 'Off'}`}
            active={pb.repeatMode !== 'off'}
            onClick={() => cycleRepeatMode()}
          >
            {pb.repeatMode === 'track' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
          </IconButton>
        </div>

        {/* Right: volume + visualize shortcut */}
        <div className="hidden flex-1 items-center justify-end gap-2 sm:flex">
          <IconButton label={pb.muted ? 'Unmute' : 'Mute'} onClick={() => playbackEngine.toggleMute()}>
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
            className="h-1 w-20 accent-[var(--accent)] cursor-pointer"
          />
          <IconButton label="Audio EQ & Advanced Options" active={fxOpen} onClick={() => setFxOpen(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </IconButton>
          <Button size="xs" variant="outline" onClick={() => navigate('/studio')}>
            <Sparkles className="h-3 w-3 text-[var(--accent)]" /> Visualize
          </Button>
        </div>
      </div>
      <AudioFxDialog open={fxOpen} onClose={() => setFxOpen(false)} />
    </div>
  );
}
