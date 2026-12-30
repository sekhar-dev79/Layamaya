import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Loader2, Music2, Pause, Play, Plus, Repeat, Trash2, Upload, X } from 'lucide-react';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { formatBytes, formatTime } from '@/utils/format';
import { Slider } from './controls';
import { claimPlayback, releasePlayback, sourceMedia } from './playback';
import { MAX_LANES, useToolSession } from './toolSession';
import type { AnyToolSpec, Lane } from './types';
import { MiniWave, Waveform } from './Waveform';

const AUDIO = 'audio/*,.mp3,.wav,.aac,.m4a,.ogg,.oga,.flac,.opus,.webm,.amr,.aiff,.aif,.wma,.caf';
const VIDEO = 'video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v,.3gp,audio/*';

/** Opens the song that is playing in the rest of the app */
function useActiveSong(): { title: string; load: () => Promise<File | null> } | null {
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === s.activeTrackId));
  const getTrackBlob = useLibraryStore((s) => s.getTrackBlob);
  if (!track) return null;
  return {
    title: track.metadata.displayTitle,
    load: async () => {
      const blob = await getTrackBlob(track.id);
      if (!blob) return null;
      const ext = track.metadata.format.toLowerCase() || 'wav';
      return new File([blob], `${track.metadata.displayTitle}.${ext}`, { type: track.metadata.mimeType || blob.type });
    },
  };
}

function DropArea({ accept, multiple, title, hint, onFiles, children }: {
  accept: string;
  multiple?: boolean;
  title: string;
  hint: string;
  onFiles: (files: File[]) => void;
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);
  const opening = useToolSession((s) => s.opening);
  const song = useActiveSong();
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };
  return (
    <div
      className="tool-drop"
      data-over={over}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        aria-label={title}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      {opening ? (
        <p role="status" className="tool-opening">
          <Loader2 className="animate-spin" /> {opening}
        </p>
      ) : (
        <>
          <Upload aria-hidden="true" className="tool-drop-icon" />
          <strong>{title}</strong>
          <p>{hint}</p>
          <div className="tool-drop-actions">
            <button type="button" className="tool-btn" data-primary onClick={() => inputRef.current?.click()}>
              Browse files
            </button>
            {song && (
              <button type="button" className="tool-btn" onClick={() => void song.load().then((f) => f && onFiles([f]))}>
                <Music2 /> Use “{song.title}”
              </button>
            )}
          </div>
          {children}
        </>
      )}
    </div>
  );
}

function SinglePanel({ spec, params }: { spec: AnyToolSpec; params: Record<string, unknown> }) {
  const source = useToolSession((s) => s.source);
  const range = useToolSession((s) => s.range);
  const opening = useToolSession((s) => s.opening);
  const selectionOnly = useToolSession((s) => s.selectionOnly);
  const { openFile, closeFile, setRange, setSelectionOnly } = useToolSession.getState();
  const mediaRef = sourceMedia;
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [loop, setLoop] = useState(false);
  const isVideo = spec.input === 'video';
  const duration = source?.buffer?.duration ?? 0;
  const mode = spec.wave?.(params) ?? 'keep';
  const optional = spec.selection === 'effect' || spec.selection === 'export';
  const selecting = mode !== 'view' && (!optional || selectionOnly);
  const marks = useMemo(() => (source?.buffer && spec.marks ? spec.marks(source, params) : undefined), [source, spec, params]);
  const startRange = spec.startRange;

  useEffect(() => {
    // Tools like the ringtone maker begin with a short selection, unless the user already made one
    const s = useToolSession.getState();
    const total = s.source?.buffer?.duration ?? 0;
    if (startRange && total && s.range.end - s.range.start > total - 0.05) {
      const r = startRange(total);
      s.setRange(r.start, r.end);
    }
  }, [startRange, source?.id]);

  useEffect(() => {
    const el = mediaRef.current;
    return () => {
      if (el) releasePlayback(el);
    };
  }, [source?.id, mediaRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const button = document.querySelector<HTMLButtonElement>('.tool-source .tool-play');
      if (e.code !== 'Space' || !button || target.closest('input, select, textarea, button, a, summary, [role="slider"], [role="dialog"]')) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!source || opening) {
    return (
      <DropArea
        accept={isVideo ? VIDEO : AUDIO}
        title={isVideo ? 'Drop a video here' : 'Drop a song or recording here'}
        hint={isVideo ? 'MP4, MOV, WebM, MKV and more. It stays on this device.' : 'MP3, WAV, M4A, FLAC, OGG and more. It stays on this device.'}
        onFiles={([f]) => void openFile(f, spec.allowHuge)}
      />
    );
  }

  const toggle = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (selecting && (el.currentTime < range.start || el.currentTime >= range.end - 0.05)) el.currentTime = range.start;
    claimPlayback(el);
    void el.play().catch(() => useToolSession.getState().setError('This file cannot be played here, but it can still be processed.'));
  };
  const seek = (sec: number) => {
    if (mediaRef.current) mediaRef.current.currentTime = sec;
    setTime(sec);
  };
  const onTime = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (selecting && !el.paused && mode !== 'cut' && el.currentTime >= range.end) {
      if (loop) el.currentTime = range.start;
      else el.pause();
    }
    setTime(el.currentTime);
  };
  const media = {
    src: source.url,
    preload: 'auto',
    onTimeUpdate: onTime,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => {
      if (loop && mediaRef.current) {
        mediaRef.current.currentTime = selecting ? range.start : 0;
        void mediaRef.current.play();
      }
    },
  };
  const span = range.end - range.start;

  return (
    <section
      className="tool-source"
      aria-label="Your file"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) void openFile(f, spec.allowHuge);
      }}
    >
      <header>
        <div>
          <strong>{source.name}</strong>
          <small>
            {duration > 0 && `${formatTime(duration)}, `}
            {formatBytes(source.file.size)}
            {source.buffer && `, ${source.buffer.sampleRate / 1000} kHz ${source.buffer.numberOfChannels > 1 ? 'stereo' : 'mono'}`}
          </small>
        </div>
        <label className="tool-btn">
          <input
            type="file"
            className="sr-only"
            accept={isVideo ? VIDEO : AUDIO}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void openFile(f, spec.allowHuge);
            }}
          />
          Change file
        </label>
        <button type="button" className="tool-icon" aria-label="Close this file" onClick={closeFile}>
          <X />
        </button>
      </header>

      {isVideo && source.file.type.startsWith('video/') ? (
        <video key={source.id} ref={mediaRef as React.RefObject<HTMLVideoElement>} playsInline {...media} />
      ) : (
        <audio key={source.id} ref={mediaRef as React.RefObject<HTMLAudioElement>} {...media} />
      )}

      {source.peaks.length > 0 && (
        <Waveform
          key={`wave-${source.id}`}
          peaks={source.peaks}
          durationSec={duration}
          mediaRef={mediaRef}
          mode={selecting ? mode : 'view'}
          range={range}
          marks={marks}
          markKind={spec.markKind}
          onRange={setRange}
          onSeek={seek}
        />
      )}

      <div className="tool-transport">
        <button type="button" className="tool-play" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <span className="tool-time">
          {formatTime(time, true)} <small>/ {formatTime(duration || (mediaRef.current?.duration ?? 0))}</small>
        </span>
        <button type="button" className="tool-icon" aria-pressed={loop} aria-label="Repeat" title="Repeat" onClick={() => setLoop(!loop)}>
          <Repeat />
        </button>
        {selecting && (
          <div className="tool-selection">
            <span>
              {mode === 'cut' ? 'Removing' : mode === 'noise' ? 'Noise sample' : 'Selected'}{' '}
              <strong>
                {formatTime(range.start, true)} to {formatTime(range.end, true)}
              </strong>{' '}
              ({span < 60 ? `${span.toFixed(1)} s` : formatTime(span)})
            </span>
            <button type="button" className="tool-link" onClick={() => setRange(time, range.end > time ? range.end : duration)}>
              Start here
            </button>
            <button type="button" className="tool-link" onClick={() => setRange(range.start < time ? range.start : 0, time)}>
              End here
            </button>
            <button type="button" className="tool-link" onClick={() => setRange(0, duration)}>
              Select all
            </button>
          </div>
        )}
        {optional && source.buffer && (
          <label className="tool-check">
            <input type="checkbox" checked={selectionOnly} onChange={(e) => setSelectionOnly(e.target.checked)} />
            {spec.selection === 'effect' ? 'Change only a part' : 'Save only a part'}
          </label>
        )}
      </div>
    </section>
  );
}

function LaneRow({ lane, index, count, kind }: { lane: Lane; index: number; count: number; kind: 'mix' | 'order' | 'duck' }) {
  const { updateLane, moveLane, removeLane } = useToolSession.getState();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) releasePlayback(el);
    };
  }, []);
  return (
    <li>
      <div className="lane-head">
        <button
          type="button"
          className="tool-icon"
          aria-label={`${playing ? 'Pause' : 'Play'} ${lane.name}`}
          onClick={() => {
            const el = audioRef.current;
            if (!el) return;
            if (el.paused) {
              claimPlayback(el);
              void el.play();
            } else el.pause();
          }}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <div>
          <strong>
            {kind === 'duck' ? (index === 0 ? 'Voice: ' : 'Music: ') : `${index + 1}. `}
            {lane.name}
          </strong>
          <small>{formatTime(lane.buffer.duration)}</small>
        </div>
        <button type="button" className="tool-icon" aria-label={`Move ${lane.name} up`} disabled={index === 0} onClick={() => moveLane(lane.id, -1)}>
          <ArrowUp />
        </button>
        <button type="button" className="tool-icon" aria-label={`Move ${lane.name} down`} disabled={index === count - 1} onClick={() => moveLane(lane.id, 1)}>
          <ArrowDown />
        </button>
        <button type="button" className="tool-icon" aria-label={`Remove ${lane.name}`} onClick={() => removeLane(lane.id)}>
          <Trash2 />
        </button>
      </div>
      <audio ref={audioRef} src={lane.url} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <MiniWave peaks={lane.peaks} />
      {kind === 'mix' && (
        <div className="tool-fields" data-three>
          <Slider label="Volume" value={lane.volume} min={0} max={2} step={0.05} percent onChange={(volume) => updateLane(lane.id, { volume })} />
          <Slider label="Left / right" value={lane.pan} min={-1} max={1} step={0.05} percent onChange={(pan) => updateLane(lane.id, { pan })} />
          <Slider label="Starts at" value={lane.delaySec} min={0} max={300} step={0.1} unit="s" onChange={(delaySec) => updateLane(lane.id, { delaySec })} />
        </div>
      )}
    </li>
  );
}

function LanesPanel({ spec, kind }: { spec: AnyToolSpec; kind: 'mix' | 'order' | 'duck' }) {
  const lanes = useToolSession((s) => s.lanes);
  const opening = useToolSession((s) => s.opening);
  const { addLanes } = useToolSession.getState();
  const song = useActiveSong();
  if (lanes.length === 0) {
    return (
      <DropArea
        accept={AUDIO}
        multiple
        title={kind === 'duck' ? 'Drop a voice recording and a music track' : 'Drop two or more files here'}
        hint={kind === 'duck' ? 'The first file is the voice, the second is the music. You can swap them.' : `Up to ${MAX_LANES} songs or recordings. They stay on this device.`}
        onFiles={(files) => void addLanes(files)}
      />
    );
  }
  const missing = (spec.minLanes ?? 2) - lanes.length;
  return (
    <section
      className="tool-source"
      aria-label="Your files"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addLanes(Array.from(e.dataTransfer.files));
      }}
    >
      <ol className="tool-lanes">
        {lanes.map((lane, i) => (
          <LaneRow key={lane.id} lane={lane} index={i} count={lanes.length} kind={kind} />
        ))}
      </ol>
      <div className="tool-transport">
        {opening ? (
          <p role="status" className="tool-opening">
            <Loader2 className="animate-spin" /> {opening}
          </p>
        ) : (
          <>
            <label className="tool-btn" aria-disabled={lanes.length >= MAX_LANES}>
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={lanes.length >= MAX_LANES}
                accept={AUDIO}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void addLanes(files);
                }}
              />
              <Plus /> Add files
            </label>
            {song && lanes.length < MAX_LANES && (
              <button type="button" className="tool-btn" onClick={() => void song.load().then((f) => f && addLanes([f]))}>
                <Music2 /> Add “{song.title}”
              </button>
            )}
            {missing > 0 && <span className="tool-hint">Add {missing} more to continue.</span>}
            {kind === 'duck' && lanes.length > 2 && <span className="tool-hint">Only the first two are used.</span>}
          </>
        )}
      </div>
    </section>
  );
}

export function SourcePanel({ toolId, spec, params }: { toolId: string; spec: AnyToolSpec; params: Record<string, unknown> }) {
  if (spec.input === 'none' || spec.input === 'batch') return null;
  if (spec.input === 'lanes') return <LanesPanel spec={spec} kind={toolId === 'mix' ? 'mix' : 'order'} />;
  if (spec.input === 'duck') return <LanesPanel spec={spec} kind="duck" />;
  return <SinglePanel spec={spec} params={params} />;
}
