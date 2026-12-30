import { useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Loader2, Plus, Trash2, TriangleAlert, Upload } from 'lucide-react';
import type { AudioToolDef } from '@/config/audioTools';
import { audioKind, readTags, writeTags } from '@/engines/audio/audioTags';
import { runCancellableJob } from '@/engines/audio/audioJobClient';
import { encodeAudio } from '@/engines/export/audioEncoder';
import type { AudioOutputFormat } from '@/engines/export/ffmpegAudio';
import { formatBytes, sanitizeFilename } from '@/utils/format';
import { Choice, Fields, Pick, Toggle } from '../controls';
import { baseName, loadAudio, newId, toPcm, uniqueName } from '../pcm';
import { ResultPanel } from '../ResultPanel';
import { BITRATES, FORMATS, isLossless } from '../saveFormats';
import { useToolSession } from '../toolSession';
import type { AnyToolSpec, NamedFile } from '../types';
import { useToolParams } from '../useToolParams';

const LIMIT = 100;
const AUDIO_NAME = /\.(mp3|wav|aac|m4a|ogg|oga|flac|opus|webm|amr|aiff?|wma|caf|mp4|mov|mkv|m4v|3gp)$/i;

interface Item {
  id: string;
  file: File;
  state: 'waiting' | 'working' | 'done' | 'failed';
  note?: string;
}

interface BatchParams {
  format: AudioOutputFormat;
  bitrate: number;
  level: 'keep' | 'stream' | 'loud';
  mono: boolean;
}

const SPEC = {
  input: 'batch',
  defaults: { format: 'mp3', bitrate: 192, level: 'keep', mono: false } satisfies BatchParams,
  action: '',
  run: () => Promise.reject(new Error('unused')),
} as unknown as AnyToolSpec;

export function BatchConverter({ def }: { def: AudioToolDef }) {
  const store = useToolParams(def.id, SPEC);
  const p = store.params as unknown as BatchParams;
  const set = store.set as (patch: Partial<BatchParams>) => void;
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(new DOMException('Stopped', 'AbortError')), []);

  const add = (files: File[]) => {
    const fresh = files.filter((f) => f.type.startsWith('audio/') || f.type.startsWith('video/') || AUDIO_NAME.test(f.name));
    setItems((old) => [...old, ...fresh.map((file): Item => ({ id: newId(), file, state: 'waiting' }))].slice(0, LIMIT));
  };
  const patch = (id: string, change: Partial<Item>) => setItems((old) => old.map((x) => (x.id === id ? { ...x, ...change } : x)));

  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setBusy(true);
    setItems((old) => old.map((x) => ({ ...x, state: 'waiting', note: undefined })));
    const files: NamedFile[] = [];
    const taken = new Set<string>();
    try {
      // One at a time: decoding several long songs together would run phones out of memory
      for (const item of items) {
        signal.throwIfAborted();
        patch(item.id, { state: 'working' });
        try {
          const audio = await loadAudio(item.file, { signal });
          URL.revokeObjectURL(audio.url);
          const { sampleRate, channels: decoded } = toPcm(audio.buffer!);
          let channels = decoded;
          if (p.mono && channels.length > 1) {
            const [l, r] = channels;
            channels = [l.map((v, i) => (v + r[i]) * 0.5)];
          }
          if (p.level !== 'keep') ({ channels } = await runCancellableJob(signal, 'normalizeLoudness', channels, sampleRate, p.level === 'loud' ? -10 : -14, -1));
          let blob = await encodeAudio(channels, sampleRate, { format: p.format, bitrateKbps: p.bitrate, signal });
          if (p.format === 'mp3' || p.format === 'wav') {
            // Title, artist and cover travel along from the old file
            const bytes = new Uint8Array(await item.file.slice(0, 12 * 1024 * 1024).arrayBuffer());
            const { tags, cover } = audioKind(bytes) === 'other' ? { tags: null, cover: null } : readTags(bytes);
            if (tags && (tags.title || tags.artist || cover)) blob = new Blob([writeTags(new Uint8Array(await blob.arrayBuffer()), tags, cover) as BlobPart], { type: blob.type });
          }
          files.push({ name: uniqueName(`${sanitizeFilename(baseName(item.file.name))}.${p.format}`, taken), blob, durationSec: audio.buffer!.duration });
          patch(item.id, { state: 'done', note: `${formatBytes(item.file.size)} to ${formatBytes(blob.size)}` });
        } catch (err) {
          if (signal.aborted) throw err;
          patch(item.id, { state: 'failed', note: err instanceof Error ? err.message : 'Could not be converted' });
        }
      }
    } catch {
      setItems((old) => old.map((x) => (x.state === 'working' ? { ...x, state: 'waiting' } : x)));
    } finally {
      setBusy(false);
      // Stopping early still keeps what was finished
      if (files.length) {
        const missed = items.length - files.length;
        useToolSession.getState().publish(def, {
          kind: 'files', files, zipName: `layamaya_${p.format}.zip`, note: missed ? `${missed} ${missed === 1 ? 'file was' : 'files were'} not converted.` : undefined,
        });
      }
    }
  };

  const done = items.filter((x) => x.state === 'done' || x.state === 'failed').length;
  const inputs = (
    <>
      <label className="tool-btn" data-primary={items.length === 0}>
        <input type="file" multiple className="sr-only" disabled={busy} accept="audio/*,video/*,.flac,.opus,.m4a,.ogg,.wma,.aiff,.amr" onChange={(e) => {
          add(Array.from(e.target.files ?? []));
          e.target.value = '';
        }} />
        <Plus /> Add files
      </label>
      <label className="tool-btn batch-folder">
        <input type="file" multiple className="sr-only" disabled={busy} {...{ webkitdirectory: '' }} onChange={(e) => {
          add(Array.from(e.target.files ?? []));
          e.target.value = '';
        }} />
        <FolderOpen /> Add a folder
      </label>
    </>
  );
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(false);
      if (!busy) add(Array.from(e.dataTransfer.files));
    },
  };

  return (
    <div className="tool-workspace">
      {items.length === 0 ? (
        <div className="tool-drop" data-over={over} {...dropProps}>
          <Upload aria-hidden="true" className="tool-drop-icon" />
          <strong>Drop songs here</strong>
          <p>Up to {LIMIT} files at once. They stay on this device.</p>
          <div className="tool-drop-actions">{inputs}</div>
        </div>
      ) : (
        <section className="tool-source" aria-label="Your files" {...dropProps}>
          <ul className="batch-list">
            {items.map((x) => (
              <li key={x.id} data-state={x.state}>
                <span className="batch-state">
                  {x.state === 'working' ? <Loader2 className="animate-spin" aria-label="Working" /> : x.state === 'done' ? <Check aria-label="Done" /> : x.state === 'failed' ? <TriangleAlert aria-label="Failed" /> : null}
                </span>
                <span>
                  <strong>{x.file.name}</strong>
                  <small>{x.note ?? formatBytes(x.file.size)}</small>
                </span>
                <button type="button" className="tool-icon" disabled={busy} aria-label={`Remove ${x.file.name}`} onClick={() => setItems((old) => old.filter((y) => y.id !== x.id))}><Trash2 /></button>
              </li>
            ))}
          </ul>
          <div className="tool-transport">
            {inputs}
            <button type="button" className="tool-link" disabled={busy} onClick={() => setItems([])}>Remove all</button>
          </div>
        </section>
      )}
      <div className="tool-columns">
        <section className="tool-card" aria-label="Settings">
          <header><h2>Settings</h2></header>
          <fieldset disabled={busy}>
            <Fields>
              <Pick label="Format" value={p.format} options={FORMATS} onChange={(format) => set({ format })} />
              {!isLossless(p.format) && <Pick label="Quality" value={p.bitrate} options={BITRATES} onChange={(bitrate) => set({ bitrate })} />}
            </Fields>
            <Choice label="Loudness" value={p.level} options={[['keep', 'Leave as it is'], ['stream', 'Even, like Spotify'], ['loud', 'Even and loud']]} onChange={(level) => set({ level })} />
            <Toggle label="Mix to mono" hint="Half the data, good for speech" checked={p.mono} onChange={(mono) => set({ mono })} />
          </fieldset>
          <div className="tool-run">
            {busy ? (
              <div className="tool-busy" role="status">
                <Loader2 className="animate-spin" />
                <span>{done} of {items.length} finished</span>
                <button type="button" className="tool-btn" onClick={() => abort.current?.abort(new DOMException('Stopped', 'AbortError'))}>Stop</button>
                <i className="tool-progress" style={{ width: `${(done / Math.max(1, items.length)) * 100}%` }} />
              </div>
            ) : (
              <button type="button" className="tool-btn" data-primary disabled={!items.length} onClick={() => void start()}>
                {items.length ? `Convert ${items.length} ${items.length === 1 ? 'file' : 'files'}` : 'Convert'}
              </button>
            )}
          </div>
        </section>
        <ResultPanel toolId={def.id} empty="Finished files appear here. Save them one by one or all together in a ZIP." />
      </div>
    </div>
  );
}
