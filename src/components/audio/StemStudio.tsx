import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AudioLines,
  Download,
  Drum,
  Guitar,
  Loader2,
  MicVocal,
  Minus,
  Music2,
  Pause,
  Piano,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { transposeName, type ChordSpan } from '@/engines/analysis/chords';
import type { SeparationQuality, StemId } from '@/engines/audio/stemSeparation';
import { encodeAudio } from '@/engines/export/audioEncoder';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { gaveUpRecently } from '@/services/storage/stemDevice';
import { useEditorStore } from '@/stores/useEditorStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useStemStore, type StemLane, type StemPhase, type StemPreset } from '@/stores/useStemStore';
import { formatTime, sanitizeFilename } from '@/utils/format';
import './stem-studio.css';

const LANE_INFO: Record<StemId, { label: string; icon: ComponentType<{ className?: string }> }> = {
  vocals: { label: 'Vocals', icon: MicVocal },
  drums: { label: 'Drums', icon: Drum },
  bass: { label: 'Bass', icon: AudioLines },
  guitar: { label: 'Guitar', icon: Guitar },
  piano: { label: 'Keys', icon: Piano },
  other: { label: 'Other music', icon: Music2 },
};

const PRESETS: Array<{ id: StemPreset; label: string }> = [
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'vocals', label: 'Vocals only' },
  { id: 'no-drums', label: 'No drums' },
  { id: 'no-bass', label: 'No bass' },
  { id: 'full', label: 'Full song' },
];

const PHASE_TEXT: Record<Exclude<StemPhase, 'idle' | 'ready'>, string> = {
  decoding: 'Opening the song',
  downloading: 'Downloading the AI model (first time only)',
  preparing: 'Starting the AI model',
  splitting: 'Separating voice and instruments',
  analyzing: 'Finding beats and chords',
};

const ACCEPT = 'audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm';

function describeEta(sec: number): string {
  if (sec < 50) return `About ${Math.max(5, Math.ceil(sec / 5) * 5)} seconds left`;
  const min = Math.ceil(sec / 60);
  return `About ${min} minute${min === 1 ? '' : 's'} left`;
}

function StartScreen({ preset }: { preset: StemPreset }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [quality, setQuality] = useState<SeparationQuality>('fast');
  const separate = useStemStore((s) => s.separate);
  const openSaved = useStemStore((s) => s.openSaved);
  const removeSaved = useStemStore((s) => s.removeSaved);
  const saved = useStemStore((s) => s.saved);
  const error = useStemStore((s) => s.error);
  const canRetry = useStemStore((s) => s.canRetry);
  const restart = useStemStore((s) => s.restart);
  const [bestIsSlow] = useState(() => gaveUpRecently('cpu'));
  const activeTrack = useLibraryStore((s) => s.tracks.find((t) => t.id === s.activeTrackId));
  const getTrackBlob = useLibraryStore((s) => s.getTrackBlob);

  const start = (file: File) => void separate(file, { quality, preset });

  const startWithActive = async () => {
    if (!activeTrack) return;
    const blob = await getTrackBlob(activeTrack.id);
    if (blob) start(new File([blob], `${activeTrack.metadata.displayTitle}.audio`, { type: blob.type }));
  };

  return (
    <div className="stem-start">
      <input
        ref={fileRef}
        type="file"
        hidden
        accept={ACCEPT}
        aria-label="Choose a song to separate"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) start(file);
        }}
      />
      {error && (
        <div className="stem-error" role="alert">
          <p>{error}</p>
          {canRetry && (
            <div className="stem-error-actions">
              <button type="button" onClick={() => restart('same')}>Try again</button>
              <button type="button" onClick={() => restart('simple')}>Use the simple method, no download</button>
            </div>
          )}
        </div>
      )}
      <button type="button" className="stem-pick" onClick={() => fileRef.current?.click()}>
        <Upload aria-hidden="true" />
        <span>
          <strong>Choose a song</strong>
          <small>MP3, M4A, WAV or FLAC, up to 15 minutes</small>
        </span>
      </button>
      {activeTrack && (
        <button type="button" className="stem-secondary" onClick={() => void startWithActive()}>
          <Music2 aria-hidden="true" /> Use “{activeTrack.metadata.displayTitle}”
        </button>
      )}
      <fieldset className="stem-quality">
        <legend>Quality</legend>
        {(
          [
            ['fast', 'Fast', 'Takes a minute or two'],
            ['best', 'Best', bestIsSlow ? 'Too slow on this device last time' : 'Cleaner, for a fast computer'],
          ] as const
        ).map(([id, label, hint]) => (
          <label key={id} data-on={quality === id}>
            <input type="radio" name="stem-quality" checked={quality === id} onChange={() => setQuality(id)} />
            <strong>{label}</strong>
            <small>{hint}</small>
          </label>
        ))}
      </fieldset>
      <p className="stem-note">
        {quality === 'fast'
          ? 'Splits the song into vocals, drums, bass and other music. The first time, it downloads 79 MB.'
          : 'Also splits guitar and keys. It takes 5 to 15 minutes, and the first time it downloads 143 MB. If this device is too slow, the fast one is used instead.'}{' '}
        Your song is separated on this device and is never uploaded. Keep this page open until it is done.
      </p>
      {saved.length > 0 && (
        <div className="stem-saved">
          <h3>Ready to open</h3>
          <ul>
            {saved.map((s) => (
              <li key={s.key}>
                <button type="button" onClick={() => void openSaved(s.key, preset)}>
                  <strong>{s.title}</strong>
                  <small>
                    {formatTime(s.durationSec)}
                    {s.harmony ? `, ${s.harmony.key}` : ''}
                  </small>
                </button>
                <button type="button" aria-label={`Remove ${s.title}`} onClick={() => void removeSaved(s.key)}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ProgressScreen() {
  const phase = useStemStore((s) => s.phase);
  const progress = useStemStore((s) => s.progress);
  const etaSec = useStemStore((s) => s.etaSec);
  const engine = useStemStore((s) => s.engine);
  const restart = useStemStore((s) => s.restart);
  const cancel = useStemStore((s) => s.cancel);
  if (phase === 'idle' || phase === 'ready') return null;
  const pct = Math.round(progress * 100);
  return (
    <div className="stem-progress" role="status">
      <h3>{PHASE_TEXT[phase]}</h3>
      <div className="stem-bar" data-busy={phase === 'preparing' || phase === 'decoding' || (phase === 'splitting' && progress === 0)}>
        <span style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      <p>
        {phase === 'splitting' && progress === 0
          ? 'Checking how long this will take'
          : phase === 'downloading' || phase === 'splitting'
            ? `${pct}%`
            : 'This takes a moment'}
        {etaSec !== null && `. ${describeEta(etaSec)}`}
      </p>
      <div className="stem-progress-actions">
        {(engine === 'gpu' || engine === 'cpu') && (
          <button type="button" className="stem-main" onClick={() => restart('fast')}>
            Use Fast instead
          </button>
        )}
        <button type="button" className="stem-secondary" onClick={cancel}>
          <X aria-hidden="true" /> Cancel
        </button>
      </div>
    </div>
  );
}

function ChordStrip() {
  const harmony = useStemStore((s) => s.song?.harmony ?? null);
  const semitones = useStemStore((s) => s.semitones);
  const seek = useStemStore((s) => s.seek);
  const chords = useMemo<ChordSpan[]>(() => harmony?.chords.filter((c) => c.end - c.start > 0.2) ?? [], [harmony]);
  const active = useStemStore((s) => chords.findIndex((c) => s.position >= c.start && s.position < c.end));
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.children[Math.max(0, active)] as HTMLElement | undefined;
    if (strip && el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth * 0.3, behavior: 'smooth' });
  }, [active]);

  if (chords.length === 0) return null;
  return (
    <div className="stem-chords" ref={stripRef} role="group" aria-label="Chords">
      {chords.map((c, i) => (
        <button
          key={c.start}
          type="button"
          aria-current={i === active}
          aria-label={`${transposeName(c.name, semitones) || 'No chord'} at ${formatTime(c.start)}`}
          style={{ minWidth: `${Math.min(170, Math.max(58, (c.end - c.start) * 34))}px` }}
          onClick={() => seek(c.start)}
        >
          {transposeName(c.name, semitones) || '–'}
        </button>
      ))}
    </div>
  );
}

function LaneRow({ lane, index, title }: { lane: StemLane; index: number; title: string }) {
  const patchLane = useStemStore((s) => s.patchLane);
  const renderLane = useStemStore((s) => s.renderLane);
  const level = useStemStore((s) => (s.playing ? Math.min(1, (s.levels[index] ?? 0) * 1.7) : 0));
  const silencedBySolo = useStemStore((s) => !lane.solo && s.lanes.some((l) => l.solo));
  const info = LANE_INFO[lane.id];
  const Icon = info.icon;
  const pct = Math.round(lane.gain * 100);
  const off = lane.muted || silencedBySolo;

  return (
    <li className="stem-lane" data-off={off}>
      <button
        type="button"
        className="stem-lane-icon"
        aria-label={`${info.label} ${lane.muted ? 'off' : 'on'}`}
        aria-pressed={!lane.muted}
        onClick={() => patchLane(lane.id, { muted: !lane.muted })}
      >
        <Icon className="stem-icon" />
      </button>
      <div className="stem-lane-main">
        <div className="stem-lane-head">
          <span>
            {info.label}
            {lane.quiet && <em>barely used</em>}
          </span>
          <output>{lane.muted ? 'Off' : `${pct}%`}</output>
        </div>
        <input
          type="range"
          className="stem-fader"
          min={0}
          max={1.2}
          step={0.01}
          value={lane.muted ? 0 : lane.gain}
          aria-label={`${info.label} volume`}
          style={{ '--fill': `${((lane.muted ? 0 : lane.gain) / 1.2) * 100}%`, '--level': level } as CSSProperties}
          onChange={(e) => {
            const gain = parseFloat(e.target.value);
            patchLane(lane.id, gain <= 0.005 ? { muted: true } : { gain, muted: false });
          }}
        />
      </div>
      <button
        type="button"
        className="stem-solo"
        aria-pressed={lane.solo}
        onClick={() => patchLane(lane.id, { solo: !lane.solo, ...(lane.solo ? {} : { muted: false }) })}
      >
        Solo
      </button>
      <button
        type="button"
        className="stem-get"
        aria-label={`Download ${info.label}`}
        onClick={() => {
          const blob = renderLane(lane.id);
          if (blob) triggerBlobDownload(blob, `${sanitizeFilename(title)} - ${info.label}.wav`);
        }}
      >
        <Download aria-hidden="true" />
      </button>
    </li>
  );
}

function Stepper({
  label,
  value,
  onDown,
  onUp,
  onReset,
}: {
  label: string;
  value: string;
  onDown: () => void;
  onUp: () => void;
  onReset: () => void;
}) {
  return (
    <div className="stem-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} down`} onClick={onDown}>
        <Minus aria-hidden="true" />
      </button>
      <button type="button" className="stem-stepper-value" title="Reset" onClick={onReset}>
        <small>{label}</small>
        <strong>{value}</strong>
      </button>
      <button type="button" aria-label={`${label} up`} onClick={onUp}>
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

function Transport({ duration }: { duration: number }) {
  const position = useStemStore((s) => s.position);
  const playing = useStemStore((s) => s.playing);
  const togglePlay = useStemStore((s) => s.togglePlay);
  const seek = useStemStore((s) => s.seek);
  const tempo = useStemStore((s) => s.tempo);
  const setTempo = useStemStore((s) => s.setTempo);
  const semitones = useStemStore((s) => s.semitones);
  const setSemitones = useStemStore((s) => s.setSemitones);
  const metronome = useStemStore((s) => s.metronome);
  const setMetronome = useStemStore((s) => s.setMetronome);
  const loop = useStemStore((s) => s.loop);
  const setLoop = useStemStore((s) => s.setLoop);
  const song = useStemStore((s) => s.song);
  const [loopStart, setLoopStart] = useState<number | null>(null);
  const bpm = song?.grid?.bpm ?? 0;
  const key = song?.harmony?.key;

  const pressLoop = () => {
    if (loop) {
      setLoop(null);
      setLoopStart(null);
    } else if (loopStart === null || position < loopStart + 0.5) setLoopStart(position);
    else {
      setLoop({ start: loopStart, end: position });
      seek(loopStart);
    }
  };

  return (
    <div className="stem-transport">
      <div className="stem-seek">
        <span>{formatTime(position)}</span>
        <input
          type="range"
          className="stem-fader"
          min={0}
          max={duration}
          step={0.1}
          value={Math.min(position, duration)}
          aria-label="Position in song"
          style={{ '--fill': `${(position / Math.max(0.1, duration)) * 100}%`, '--level': 0 } as CSSProperties}
          onChange={(e) => seek(parseFloat(e.target.value))}
        />
        <span>{formatTime(duration)}</span>
      </div>
      <div className="stem-buttons">
        <button
          type="button"
          aria-pressed={metronome}
          aria-label="Metronome click"
          disabled={!song?.grid?.beats.length}
          onClick={() => setMetronome(!metronome)}
        >
          <Timer aria-hidden="true" />
        </button>
        <button type="button" aria-label="Back 10 seconds" onClick={() => seek(position - 10)}>
          <RotateCcw aria-hidden="true" />
        </button>
        <button type="button" className="stem-play" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
        <button type="button" aria-label="Forward 10 seconds" onClick={() => seek(position + 10)}>
          <RotateCw aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-pressed={Boolean(loop)}
          aria-label={loop ? 'Stop repeating' : loopStart === null ? 'Set repeat start' : 'Set repeat end'}
          data-armed={loopStart !== null && !loop}
          onClick={pressLoop}
        >
          <Repeat aria-hidden="true" />
        </button>
      </div>
      {(loop || loopStart !== null) && (
        <p className="stem-loop-note" role="status">
          {loop
            ? `Repeating ${formatTime(loop.start)} to ${formatTime(loop.end)}`
            : `Repeat starts at ${formatTime(loopStart ?? 0)}. Tap again where it should end.`}
        </p>
      )}
      <div className="stem-steppers">
        <Stepper
          label={key ? 'Key' : 'Pitch'}
          value={key ? transposeName(key, semitones) : `${semitones > 0 ? '+' : ''}${semitones}`}
          onDown={() => setSemitones(semitones - 1)}
          onUp={() => setSemitones(semitones + 1)}
          onReset={() => setSemitones(0)}
        />
        <Stepper
          label="Speed"
          value={bpm > 0 ? `${Math.round(bpm * tempo)} BPM` : `${Math.round(tempo * 100)}%`}
          onDown={() => setTempo(tempo - 0.05)}
          onUp={() => setTempo(tempo + 0.05)}
          onReset={() => setTempo(1)}
        />
      </div>
    </div>
  );
}

function Mixer() {
  const navigate = useNavigate();
  const song = useStemStore((s) => s.song);
  const lanes = useStemStore((s) => s.lanes);
  const notice = useStemStore((s) => s.notice);
  const applyPreset = useStemStore((s) => s.applyPreset);
  const renderMix = useStemStore((s) => s.renderMix);
  const rendering = useStemStore((s) => s.rendering);
  const close = useStemStore((s) => s.close);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const updateProject = useProjectStore((s) => s.updateProject);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [busy, setBusy] = useState<string | null>(null);
  if (!song) return null;

  const vocalsOff = lanes.some((l) => l.id === 'vocals' && l.muted) && lanes.every((l) => l.id === 'vocals' || !l.muted);
  const mixName = `${sanitizeFilename(song.title)} - ${vocalsOff ? 'Karaoke' : 'Mix'}`;

  const save = async (kind: 'wav' | 'mp3' | 'studio') => {
    setBusy(kind);
    try {
      const mix = await renderMix();
      if (!mix) return;
      if (kind === 'wav') triggerBlobDownload(mix.blob, `${mixName}.wav`);
      else if (kind === 'mp3') {
        const mp3 = await encodeAudio(mix.channels, mix.sampleRate, { format: 'mp3', bitrateKbps: 320, signal: new AbortController().signal });
        triggerBlobDownload(mp3, `${mixName}.mp3`);
      } else {
        const res = await uploadAudioFiles([new File([mix.blob], `${mixName}.wav`, { type: 'audio/wav' })]);
        const track = res.added[0];
        if (!track) throw new Error(res.errors[0] ?? 'The mix could not be added to your library.');
        updateProject((p) => ({ ...p, trackId: track.id }));
        navigate('/studio');
      }
    } catch (err) {
      pushToast({ kind: 'error', title: err instanceof Error ? err.message : 'Saving failed.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stem-mixer">
      <header className="stem-song">
        <div>
          <h3>{song.title}</h3>
          <p>
            {song.method === 'quick'
              ? 'Simple method: some voice may remain'
              : `${lanes.length} parts, separated on this device`}
          </p>
        </div>
        <button type="button" className="stem-secondary" onClick={close}>
          Change song
        </button>
      </header>
      {notice && (
        <p className="stem-notice" role="status">
          {notice}
        </p>
      )}
      <ChordStrip />
      <div className="stem-presets" role="group" aria-label="Quick mixes">
        {PRESETS.filter((p) => song.method === 'ai' || p.id === 'karaoke' || p.id === 'vocals' || p.id === 'full').map((p) => (
          <button key={p.id} type="button" onClick={() => applyPreset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <ul className="stem-lanes">
        {lanes.map((lane, i) => (
          <LaneRow key={lane.id} lane={lane} index={i} title={song.title} />
        ))}
      </ul>
      <Transport duration={song.durationSec} />
      <div className="stem-save">
        <button type="button" className="stem-main" disabled={busy !== null} onClick={() => void save('mp3')}>
          {busy === 'mp3' ? <Loader2 className="stem-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
          {busy === 'mp3' ? (rendering !== null ? `Mixing ${Math.round(rendering * 100)}%` : 'Making MP3') : 'Save this mix as MP3'}
        </button>
        <button type="button" className="stem-secondary" disabled={busy !== null} onClick={() => void save('wav')}>
          {busy === 'wav' ? 'Mixing…' : 'WAV'}
        </button>
        <button type="button" className="stem-secondary" disabled={busy !== null} onClick={() => void save('studio')}>
          <Sparkles aria-hidden="true" /> {busy === 'studio' ? 'Mixing…' : 'Make a video'}
        </button>
      </div>
    </div>
  );
}

/** Splits a song into parts and lets people mix them: karaoke, practice tracks, acapellas. */
export function StemStudio({ preset }: { preset: StemPreset }) {
  const phase = useStemStore((s) => s.phase);
  return (
    <div className="stem-studio">
      {phase === 'ready' ? <Mixer /> : phase === 'idle' ? <StartScreen preset={preset} /> : <ProgressScreen />}
    </div>
  );
}
