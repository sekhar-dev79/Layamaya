import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import type { AudioToolDef } from '@/config/audioTools';
import { audioKind, EMPTY_TAGS, readTags, writeTags, type CoverArt, type SongTags } from '@/engines/audio/audioTags';
import { encodeAudio } from '@/engines/export/audioEncoder';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { sanitizeFilename } from '@/utils/format';
import { toPcm } from '../pcm';
import { SourcePanel } from '../SourcePanel';
import { useToolSession } from '../toolSession';
import { defineTool, type LoadedAudio } from '../types';

const SPEC = defineTool({
  input: 'single', selection: 'none', wave: () => 'view', defaults: {}, action: '',
  run: () => Promise.reject(new Error('unused')),
});

const FIELDS: Array<[keyof SongTags, string]> = [
  ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album or film'], ['albumArtist', 'Album artist'],
  ['composer', 'Composer'], ['genre', 'Genre'], ['year', 'Year'], ['track', 'Track number'],
];

/** Square, at most 1000 px, always JPEG: what every player can show */
async function prepareCover(file: Blob): Promise<CoverArt> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This picture could not be opened. Use a JPG, PNG or WebP image.');
  });
  const side = Math.min(image.width, image.height);
  const size = Math.min(1000, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  image.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('This picture could not be prepared.');
  return { mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
}

function TagForm({ source }: { source: LoadedAudio }) {
  const [tags, setTags] = useState<SongTags | null>(null);
  const [cover, setCover] = useState<CoverArt | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [kind, setKind] = useState<'mp3' | 'wav' | 'other'>('mp3');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    void source.file.arrayBuffer().then((buf) => {
      if (!alive) return;
      const bytes = new Uint8Array(buf);
      const found = readTags(bytes);
      setKind(audioKind(bytes));
      setTags({ ...found.tags, title: found.tags.title || source.name });
      setCover(found.cover);
    }).catch(() => alive && setTags({ ...EMPTY_TAGS, title: source.name }));
    return () => {
      alive = false;
      abort.current?.abort();
    };
  }, [source]);

  useEffect(() => {
    if (!cover) {
      setCoverUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([cover.data as BlobPart], { type: cover.mime }));
    setCoverUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  if (!tags) return null;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    abort.current = new AbortController();
    const { signal } = abort.current;
    try {
      let bytes = new Uint8Array(await source.file.arrayBuffer());
      let ext: 'mp3' | 'wav' = kind === 'wav' ? 'wav' : 'mp3';
      if (kind === 'other') {
        if (!source.buffer) throw new Error('This file is too large to convert. Turn it into an MP3 with Compress & Convert first.');
        const pcm = toPcm(source.buffer);
        bytes = new Uint8Array(await (await encodeAudio(pcm.channels, pcm.sampleRate, { format: 'mp3', bitrateKbps: 320, signal })).arrayBuffer());
        ext = 'mp3';
      }
      const out = writeTags(bytes, tags, cover);
      const name = sanitizeFilename([tags.artist, tags.title].filter((s) => s.trim()).join(' - ') || source.name);
      triggerBlobDownload(new Blob([out as BlobPart], { type: ext === 'wav' ? 'audio/wav' : 'audio/mpeg' }), `${name}.${ext}`);
      setMessage({ text: `Saved as ${name}.${ext}.`, bad: false });
    } catch (err) {
      if (!signal.aborted) setMessage({ text: err instanceof Error ? err.message : 'The file could not be saved.', bad: true });
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      setCover(await prepareCover(file));
      setMessage(null);
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'This picture could not be opened.', bad: true });
    }
  };

  return (
    <form
      className="tool-card tag-form"
      aria-label="Song info"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="tag-cover">
        <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}>
          <input type="file" className="sr-only" accept="image/*" aria-label="Choose a cover picture" onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }} />
          {coverUrl ? <img src={coverUrl} alt="Cover" /> : <span><ImagePlus /> Add a cover</span>}
        </label>
        {cover && <button type="button" className="tool-link" onClick={() => setCover(null)}><Trash2 /> Remove cover</button>}
      </div>
      <div className="tag-fields">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="tool-text" data-wide={key === 'title' || key === 'artist'}>
            <span>{label}</span>
            <input value={tags[key]} maxLength={250} inputMode={key === 'year' ? 'numeric' : undefined} onChange={(e) => setTags({ ...tags, [key]: e.target.value })} />
          </label>
        ))}
        <label className="tool-text" data-wide>
          <span>Comment</span>
          <textarea rows={2} maxLength={2000} value={tags.comment} onChange={(e) => setTags({ ...tags, comment: e.target.value })} />
        </label>
        {message && (message.bad
          ? <div className="tool-error" role="alert"><AlertCircle /><p>{message.text}</p></div>
          : <p className="tool-note" role="status">{message.text}</p>)}
        <div className="tool-run">
          <button type="submit" className="tool-btn" data-primary disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Download />} {kind === 'other' ? 'Save as MP3 with this info' : 'Save song'}
          </button>
        </div>
        <p className="tool-note">
          {kind === 'other' ? 'This type of file cannot hold song info in every player, so it is saved as a 320 kbps MP3.' : 'The sound itself is not changed or compressed again.'}
        </p>
      </div>
    </form>
  );
}

export function TagEditor({ def }: { def: AudioToolDef }) {
  const source = useToolSession((s) => s.source);
  const error = useToolSession((s) => s.error);
  return (
    <div className="tool-workspace">
      <SourcePanel toolId={def.id} spec={SPEC} params={{}} />
      {error && <div className="tool-error" role="alert"><AlertCircle /><p>{error}</p></div>}
      {source && <TagForm key={source.id} source={source} />}
    </div>
  );
}
