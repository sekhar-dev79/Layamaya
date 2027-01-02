import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FolderArchive, Loader2, Pause, Play, Share2, Sparkles, X } from 'lucide-react';
import { AUDIO_TOOL_CATEGORIES, AUDIO_TOOL_LIST, toolPath } from '@/config/audioTools';
import { encodeAudio } from '@/engines/export/audioEncoder';
import type { AudioOutputFormat } from '@/engines/export/ffmpegAudio';
import { canShareExportFile, shareExportFile, triggerBlobDownload } from '@/services/sharing/shareService';
import { useEditorStore } from '@/stores/useEditorStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { formatBytes, formatTime } from '@/utils/format';
import { Pick } from './controls';
import { claimPlayback, releasePlayback } from './playback';
import { BITRATES, FORMATS, isLossless } from './saveFormats';
import { resultPcm, useToolSession } from './toolSession';
import type { ToolResult } from './types';
import { MiniWave } from './Waveform';

function usePersisted<T extends string | number>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = localStorage.getItem(key);
    if (saved === null) return initial;
    return (typeof initial === 'number' ? Number(saved) || initial : saved) as T;
  });
  return [value, (v) => {
    setValue(v);
    localStorage.setItem(key, String(v));
  }];
}

function Player({ result }: { result: ToolResult }) {
  const newRef = useRef<HTMLAudioElement | null>(null);
  const oldRef = useRef<HTMLAudioElement | null>(null);
  const [side, setSide] = useState<'new' | 'old'>('new');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const refs = { new: newRef, old: oldRef };
  const canCompare = Boolean(result.sourceUrl);
  const active = refs[side];

  useEffect(() => {
    const els = [newRef.current, oldRef.current];
    return () => els.forEach((el) => el && releasePlayback(el));
  }, []);

  const toggle = () => {
    const el = active.current;
    if (!el) return;
    if (el.paused) {
      claimPlayback(el);
      void el.play().catch(() => {});
    } else el.pause();
  };

  const swap = (to: 'new' | 'old') => {
    if (to === side) return;
    const from = refs[side].current;
    const next = refs[to].current;
    if (from && next) {
      const was = !from.paused;
      // Same moment of the song on both sides, even when the tempo changed
      const same = Math.abs(result.durationSec - result.sourceDurationSec) < 0.5;
      const lengths = { new: result.durationSec, old: result.sourceDurationSec };
      next.currentTime = same ? from.currentTime : (from.currentTime / Math.max(0.1, lengths[side])) * lengths[to];
      from.pause();
      if (was) {
        claimPlayback(next);
        void next.play().catch(() => {});
      }
    }
    setSide(to);
  };

  const events = (which: 'new' | 'old') => ({
    onPlay: () => setPlaying(true),
    onPause: () => {
      if (refs[which === 'new' ? 'old' : 'new'].current?.paused !== false) setPlaying(false);
    },
    onTimeUpdate: (e: { currentTarget: HTMLAudioElement }) => side === which && setTime(e.currentTarget.currentTime),
  });

  return (
    <div className="result-player">
      <audio ref={newRef} src={result.url} preload="auto" {...events('new')} />
      {canCompare && <audio ref={oldRef} src={result.sourceUrl!} preload="auto" {...events('old')} />}
      {result.peaks.length > 0 && (
        <MiniWave
          peaks={result.peaks}
          mediaRef={active}
          onSeek={(f) => {
            if (active.current) active.current.currentTime = f * (active.current.duration || result.durationSec);
          }}
        />
      )}
      <div className="tool-transport">
        <button type="button" className="tool-play" aria-label={playing ? 'Pause result' : 'Play result'} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <span className="tool-time">
          {formatTime(time, true)} <small>/ {formatTime(side === 'new' ? result.durationSec : result.sourceDurationSec)}</small>
        </span>
        {canCompare && (
          <div className="result-ab" role="radiogroup" aria-label="Compare">
            <button type="button" role="radio" aria-checked={side === 'old'} onClick={() => swap('old')}>Before</button>
            <button type="button" role="radio" aria-checked={side === 'new'} onClick={() => swap('new')}>After</button>
          </div>
        )}
      </div>
    </div>
  );
}

function FileList({ result }: { result: ToolResult }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urls = useRef<string[]>([]);
  const [playing, setPlaying] = useState<number | null>(null);
  const [zipping, setZipping] = useState(false);
  const files = result.files ?? [];
  useEffect(() => {
    const el = audioRef.current;
    const made = urls.current;
    return () => {
      if (el) releasePlayback(el);
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const play = (i: number) => {
    const el = audioRef.current;
    if (!el) return;
    if (playing === i) {
      el.pause();
      return;
    }
    const url = URL.createObjectURL(files[i].blob);
    urls.current.push(url);
    el.src = url;
    claimPlayback(el);
    setPlaying(i);
    void el.play().catch(() => setPlaying(null));
  };

  const saveAll = async () => {
    setZipping(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      for (const f of files) zip.file(f.name, f.blob);
      triggerBlobDownload(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), result.zipName ?? 'audio.zip');
    } finally {
      setZipping(false);
    }
  };

  return (
    <>
      <audio ref={audioRef} onPause={() => setPlaying(null)} />
      <button type="button" className="tool-btn" data-primary disabled={zipping} onClick={() => void saveAll()}>
        {zipping ? <Loader2 className="animate-spin" /> : <FolderArchive />} Save all {files.length} as ZIP
      </button>
      <ul className="result-files">
        {files.map((f, i) => (
          <li key={f.name}>
            <button type="button" className="tool-icon" aria-label={`${playing === i ? 'Stop' : 'Play'} ${f.name}`} onClick={() => play(i)}>
              {playing === i ? <Pause /> : <Play />}
            </button>
            <span>
              <strong>{f.name}</strong>
              <small>{f.durationSec ? `${formatTime(f.durationSec)}, ` : ''}{formatBytes(f.blob.size)}</small>
            </span>
            <button type="button" className="tool-icon" aria-label={`Save ${f.name}`} onClick={() => triggerBlobDownload(f.blob, f.name)}>
              <Download />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function SaveBar({ result }: { result: ToolResult }) {
  const navigate = useNavigate();
  const pushToast = useEditorStore((s) => s.pushToast);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const updateProject = useProjectStore((s) => s.updateProject);
  const { openFile, resultFile } = useToolSession.getState();
  const [format, setFormat] = usePersisted<AudioOutputFormat>('layamaya-save-format', 'mp3');
  const [bitrate, setBitrate] = usePersisted<number>('layamaya-save-bitrate', 320);
  const [depth, setDepth] = useState<16 | 24>(16);
  const [saving, setSaving] = useState<{ status: string; controller: AbortController } | null>(null);

  const build = async (): Promise<{ blob: Blob; name: string } | null> => {
    if (result.encoded) return { blob: result.blob, name: result.name };
    if (format === 'wav' && depth === 16) return { blob: result.blob, name: `${result.name}.wav` };
    const controller = new AbortController();
    setSaving({ status: 'Preparing', controller });
    try {
      const pcm = await resultPcm(result);
      const blob = await encodeAudio(pcm.channels, pcm.sampleRate, {
        format, bitrateKbps: bitrate, bitDepth: depth, signal: controller.signal,
        onProgress: (_, status) => setSaving({ status, controller }),
      });
      return { blob, name: `${result.name}.${format}` };
    } catch (err) {
      if (!controller.signal.aborted) pushToast({ kind: 'error', title: err instanceof Error ? err.message : 'Saving failed.' });
      return null;
    } finally {
      setSaving(null);
    }
  };

  const save = async () => {
    const out = await build();
    if (out) triggerBlobDownload(out.blob, out.name);
  };
  const share = async () => {
    const out = await build();
    if (!out) return;
    const res = await shareExportFile(out.blob, out.name, out.blob.type, result.name, '');
    if (res.error) pushToast({ kind: 'error', title: res.error });
  };
  const visualize = async () => {
    const file = resultFile(result.id);
    if (!file) return;
    const res = await uploadAudioFiles([file]);
    const track = res.added[0];
    if (!track) {
      pushToast({ kind: 'error', title: res.errors[0] ?? 'This file could not be added to your library.' });
      return;
    }
    updateProject((p) => ({ ...p, trackId: track.id }));
    navigate('/studio');
  };
  const continueIn = (toolId: string) => {
    const file = resultFile(result.id);
    if (!file) return;
    void openFile(file);
    navigate(toolPath(toolId));
  };
  const shareable = canShareExportFile(result.blob, `${result.name}.wav`, 'audio/wav').canShareFile;

  return (
    <div className="result-save">
      {!result.encoded && (
        <div className="tool-fields">
          <Pick label="Save as" value={format} options={FORMATS} onChange={setFormat} />
          {isLossless(format) ? (
            <Pick<16 | 24> label="Detail" value={depth} options={[[16, '16-bit, CD quality'], [24, '24-bit, for more editing']]} onChange={setDepth} />
          ) : (
            <Pick label="Quality" value={bitrate} options={BITRATES} onChange={setBitrate} />
          )}
        </div>
      )}
      {saving ? (
        <div className="tool-busy" role="status">
          <Loader2 className="animate-spin" />
          <span>{saving.status}</span>
          <button type="button" className="tool-link" onClick={() => saving.controller.abort(new DOMException('Stopped', 'AbortError'))}>Cancel</button>
        </div>
      ) : (
        <div className="result-actions">
          <button type="button" className="tool-btn" data-primary onClick={() => void save()}>
            <Download /> Save
          </button>
          {shareable && (
            <button type="button" className="tool-btn" onClick={() => void share()}>
              <Share2 /> Share
            </button>
          )}
          <button type="button" className="tool-btn" onClick={() => void visualize()}>
            <Sparkles /> Make a video
          </button>
        </div>
      )}
      <label className="tool-pick">
        <span>Keep working on it</span>
        <select value="" onChange={(e) => e.target.value && continueIn(e.target.value)}>
          <option value="">Open in another tool</option>
          {AUDIO_TOOL_CATEGORIES.filter((c) => c !== 'All').map((c) => {
            const tools = AUDIO_TOOL_LIST.filter((t) => t.category === c && t.takesSong);
            return tools.length ? (
              <optgroup key={c} label={c}>
                {tools.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
    </div>
  );
}

export function ResultPanel({ toolId, empty }: { toolId: string; empty: string }) {
  const results = useToolSession((s) => s.results);
  const resultId = useToolSession((s) => s.resultId);
  const { showResult, removeResult } = useToolSession.getState();
  const result = results.find((r) => r.id === resultId);
  const boxRef = useRef<HTMLElement | null>(null);
  const seen = useRef(resultId);

  useEffect(() => {
    if (resultId && resultId !== seen.current && window.matchMedia('(max-width: 1023px)').matches) {
      boxRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    seen.current = resultId;
  }, [resultId]);

  if (!result) {
    return (
      <section className="tool-card tool-result" aria-label="Result" data-empty>
        <h2>Result</h2>
        <p>{empty}</p>
      </section>
    );
  }
  const saved = result.encoded && result.sourceBytes > result.blob.size ? Math.round((1 - result.blob.size / result.sourceBytes) * 100) : 0;
  return (
    <section ref={boxRef} className="tool-card tool-result" aria-label="Result">
      <header>
        <h2>{result.toolId === toolId ? 'Result' : `Result from ${result.toolTitle}`}</h2>
        <button type="button" className="tool-icon" aria-label="Remove this result" onClick={() => removeResult(result.id)}>
          <X />
        </button>
      </header>
      <div className="result-name">
        <strong>{result.files ? `${result.files.length} files` : result.name.replace(/_/g, ' ')}</strong>
        <small>
          {formatTime(result.durationSec)}
          {result.encoded && !result.files && `, ${formatBytes(result.blob.size)}`}
          {saved > 0 && !result.files && `, ${saved}% smaller`}
        </small>
      </div>
      {result.note && <p className="tool-note">{result.note}</p>}
      {result.files ? <FileList key={result.id} result={result} /> : <Player key={result.id} result={result} />}
      {!result.files && <SaveBar key={`save-${result.id}`} result={result} />}
      {results.length > 1 && (
        <details className="result-history">
          <summary>Earlier results ({results.length - 1})</summary>
          <ul>
            {results.filter((r) => r.id !== result.id).map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => showResult(r.id)}>
                  <strong>{r.files ? `${r.files.length} files` : r.name.replace(/_/g, ' ')}</strong>
                  <small>{r.toolTitle}</small>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
