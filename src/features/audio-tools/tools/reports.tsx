import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, Image, Pause, Play } from 'lucide-react';
import { countUntil } from '@/engines/analysis/beatGrid';
import { camelot, transposeName, type ChordSpan } from '@/engines/analysis/chords';
import { encodeChannelsToWavBlob } from '@/engines/audio/audioToolsEngine';
import type { LoudnessReport } from '@/engines/audio/loudness';
import { notesToMidi, renderNotes } from '@/engines/audio/midiFile';
import { midiName, NOTE_NAMES, type MelodyNote } from '@/engines/audio/pitchTrack';
import type { Spectrogram } from '@/engines/audio/spectrogram';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { useEditorStore } from '@/stores/useEditorStore';
import { formatTime, sanitizeFilename } from '@/utils/format';
import { Fields, Pick, Slider } from '../controls';
import { LoudnessTimeline } from '../graphs';
import { claimPlayback, releasePlayback, sourceMedia } from '../playback';
import type { LoadedAudio } from '../types';

/** Calls back with the song's position while a report is on screen */
function useSourceTime(): number {
  const [time, setTime] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = sourceMedia.current?.currentTime ?? 0;
      setTime((old) => (Math.abs(old - t) > 0.04 ? t : old));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return time;
}

const jumpTo = (sec: number) => {
  const el = sourceMedia.current;
  if (!el) return;
  el.currentTime = sec;
  if (el.paused) {
    claimPlayback(el);
    void el.play().catch(() => {});
  }
};

export interface SongFacts {
  bpm: number;
  key: string;
  loud: LoudnessReport;
  crestDb: number;
  stereo: string;
  correlation: number;
  chroma: number[];
}

const lufs = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : 'silent');

export function FactsReport({ data, source }: { data: SongFacts; source: LoadedAudio }) {
  const pushToast = useEditorStore((s) => s.pushToast);
  const code = camelot(data.key);
  const minor = code.endsWith('A');
  const n = parseInt(code, 10);
  const wrap = (v: number) => ((v + 11) % 12) + 1;
  const matches = code ? [`${wrap(n - 1)}${code.slice(-1)}`, `${wrap(n + 1)}${code.slice(-1)}`, `${n}${minor ? 'B' : 'A'}`] : [];
  const facts: Array<[string, string, string]> = [
    ['Tempo', `${Math.round(data.bpm * 10) / 10}`, `BPM. Half time ${Math.round(data.bpm / 2)}, double ${Math.round(data.bpm * 2)}`],
    ['Key', data.key, code ? `Camelot ${code}. Mixes well with ${matches.join(', ')}` : ''],
    ['Loudness', lufs(data.loud.integrated), 'LUFS. Spotify and YouTube play at -14'],
    ['Highest peak', data.loud.truePeakDb.toFixed(1), data.loud.truePeakDb > -0.1 ? 'dBTP. This may distort on some players' : 'dBTP'],
    ['Loudness range', data.loud.range.toFixed(1), data.loud.range < 5 ? 'LU. Stays at one level' : data.loud.range < 11 ? 'LU. A normal song' : 'LU. Very quiet and very loud parts'],
    ['Punch', data.crestDb.toFixed(1), 'dB between the average and the peaks'],
    ['Stereo', data.stereo, `Left and right match by ${Math.round(data.correlation * 100)}%`],
  ];
  const copy = () => {
    const text = [source.name, ...facts.map(([label, value, note]) => `${label}: ${value} ${note}`)].join('\n');
    navigator.clipboard.writeText(text).then(
      () => pushToast({ kind: 'success', title: 'Report copied' }),
      () => pushToast({ kind: 'error', title: 'Your browser did not allow copying.' }),
    );
  };
  return (
    <section className="tool-card tool-report" aria-label="Report">
      <header>
        <h2>About this song</h2>
        <button type="button" className="tool-link" onClick={copy}><Copy /> Copy</button>
      </header>
      <dl className="report-facts">
        {facts.map(([label, value, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong> <small>{note}</small></dd>
          </div>
        ))}
      </dl>
      {data.loud.timeline.length > 1 && <LoudnessTimeline values={data.loud.timeline} target={-14} />}
      <figure className="report-chroma">
        <div>
          {data.chroma.map((v, i) => (
            <span key={NOTE_NAMES[i]}>
              <i style={{ height: `${Math.max(3, v * 100)}%` }} />
              {NOTE_NAMES[i]}
            </span>
          ))}
        </div>
        <figcaption>How much of each note is in the song</figcaption>
      </figure>
    </section>
  );
}

export interface ChordData {
  key: string;
  bpm: number;
  chords: ChordSpan[];
}

export function ChordReport({ data, source }: { data: ChordData; source: LoadedAudio }) {
  const [shift, setShift] = useState(0);
  const [capo, setCapo] = useState(0);
  const time = useSourceTime();
  const now = Math.max(0, countUntil(data.chords.map((c) => c.start), time) - 1);
  const listRef = useRef<HTMLDivElement | null>(null);
  const shape = (name: string) => transposeName(name, shift - capo) || 'No chord';
  const used = useMemo(() => {
    const total = new Map<string, number>();
    for (const c of data.chords) if (c.name) total.set(c.name, (total.get(c.name) ?? 0) + c.end - c.start);
    return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => name);
  }, [data.chords]);

  useEffect(() => {
    const box = listRef.current;
    const el = box?.children[now] as HTMLElement | undefined;
    // Scrolls only the list, never the page
    if (box && el) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }, [now]);

  const save = () => {
    const lines = [`${source.name}`, `Key: ${transposeName(data.key, shift)}   Tempo: ${Math.round(data.bpm)} BPM${capo ? `   Capo: ${capo}` : ''}`, ''];
    for (const c of data.chords) lines.push(`${formatTime(c.start).padStart(6)}  ${shape(c.name)}`);
    triggerBlobDownload(new Blob([lines.join('\n')], { type: 'text/plain' }), `${sanitizeFilename(source.name)}_chords.txt`);
  };
  const current = data.chords[now];
  return (
    <section className="tool-card tool-report" aria-label="Chords">
      <header>
        <h2>Chords</h2>
        <button type="button" className="tool-link" onClick={save}><Download /> Save as text</button>
      </header>
      <div className="chord-now" aria-live="off">
        <strong>{current ? shape(current.name) : ''}</strong>
        <span>Next: {data.chords[now + 1] ? shape(data.chords[now + 1].name) : 'end'}</span>
      </div>
      <Fields>
        <Slider label="Transpose" value={shift} min={-6} max={6} step={1} unit="st" onChange={setShift} />
        <Slider label="Guitar capo" value={capo} min={0} max={9} step={1} unit="fret" onChange={setCapo} />
      </Fields>
      <p className="tool-note">
        Key {transposeName(data.key, shift)}, {Math.round(data.bpm)} BPM. Chords used: {used.map(shape).join(', ')}.
        {shift !== 0 && ' Transpose changes only the names. To change the sound, use Pitch & Tempo.'}
      </p>
      <div className="chord-list" ref={listRef} role="group" aria-label="All chords. Press one to jump there">
        {data.chords.map((c, i) => (
          <button key={c.start} type="button" data-on={i === now} aria-label={`${shape(c.name)} at ${formatTime(c.start)}`} onClick={() => jumpTo(c.start)}>
            <strong>{c.name ? shape(c.name) : '–'}</strong>
            <small>{formatTime(c.start)}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

export interface MelodyData {
  notes: MelodyNote[];
  bpm: number;
  seconds: number;
  program: number;
}

function PianoRoll({ notes, seconds }: { notes: MelodyNote[]; seconds: number }) {
  const low = Math.min(...notes.map((n) => n.midi)) - 1;
  const high = Math.max(...notes.map((n) => n.midi)) + 1;
  const rows = Array.from({ length: high - low + 1 }, (_, i) => high - i);
  const row = 100 / rows.length;
  return (
    <div className="piano-roll">
      <div className="piano-keys" aria-hidden="true">
        {rows.map((m) => <span key={m} data-black={[1, 3, 6, 8, 10].includes(m % 12)}>{rows.length <= 16 || m % 12 === 0 ? midiName(m) : ''}</span>)}
      </div>
      <div className="piano-scroll">
        <div className="piano-notes" style={{ minWidth: `${Math.max(100, (seconds / 20) * 100)}%` }}>
          {rows.map((m, i) => <i key={m} data-black={[1, 3, 6, 8, 10].includes(m % 12)} style={{ top: `${i * row}%`, height: `${row}%` }} />)}
          {notes.map((n) => (
            <button
              key={n.start}
              type="button"
              tabIndex={-1}
              title={`${midiName(n.midi)} at ${formatTime(n.start, true)}`}
              aria-hidden="true"
              onClick={() => jumpTo(n.start)}
              style={{
                left: `${(n.start / seconds) * 100}%`, width: `${Math.max(0.3, ((n.end - n.start) / seconds) * 100)}%`,
                top: `${(high - n.midi) * row}%`, height: `${row}%`, opacity: 0.5 + n.velocity * 0.5,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function MelodyReport({ data, source }: { data: MelodyData; source: LoadedAudio }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const url = useMemo(() => URL.createObjectURL(encodeChannelsToWavBlob(renderNotes(data.notes, data.seconds, 22050), 22050)), [data]);
  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el) releasePlayback(el);
      URL.revokeObjectURL(url);
    };
  }, [url]);
  const names = [...new Set(data.notes.map((n) => midiName(n.midi)))];
  return (
    <section className="tool-card tool-report" aria-label="Melody">
      <header><h2>{data.notes.length} notes</h2></header>
      <audio ref={ref} src={url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <PianoRoll notes={data.notes} seconds={data.seconds} />
      <p className="tool-note">Notes used: {names.slice(0, 18).join(', ')}{names.length > 18 ? ' and more' : ''}.</p>
      <div className="result-actions">
        <button
          type="button" className="tool-btn" data-primary
          onClick={() => triggerBlobDownload(new Blob([notesToMidi(data.notes, data.bpm, data.program) as BlobPart], { type: 'audio/midi' }), `${sanitizeFilename(source.name)}.mid`)}
        >
          <Download /> Save MIDI file
        </button>
        <button
          type="button" className="tool-btn"
          onClick={() => {
            const el = ref.current;
            if (!el) return;
            if (el.paused) {
              claimPlayback(el);
              void el.play().catch(() => {});
            } else el.pause();
          }}
        >
          {playing ? <Pause /> : <Play />} Hear the notes
        </button>
      </div>
    </section>
  );
}

type Rgb = readonly [number, number, number];
const MAPS: Record<string, Rgb[]> = {
  Ember: [[4, 3, 12], [58, 12, 92], [168, 36, 92], [240, 112, 50], [252, 232, 150]],
  Ocean: [[3, 8, 20], [10, 48, 92], [18, 122, 142], [90, 206, 168], [240, 252, 214]],
  Paper: [[255, 255, 255], [214, 210, 222], [140, 130, 158], [70, 58, 92], [16, 10, 26]],
};

function paint(canvas: HTMLCanvasElement, spec: Spectrogram, map: Rgb[], contrast: number) {
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(spec.width, spec.height);
  const table = Array.from({ length: 256 }, (_, v) => {
    const t = Math.pow(v / 255, contrast) * (map.length - 1);
    const i = Math.min(map.length - 2, Math.floor(t));
    return map[i].map((c, k) => c + (map[i + 1][k] - c) * (t - i));
  });
  for (let i = 0; i < spec.pixels.length; i++) {
    const c = table[spec.pixels[i]];
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

const HZ_MARKS = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000];
const hzName = (hz: number) => (hz >= 1000 ? `${Number((hz / 1000).toFixed(1))} kHz` : `${Math.round(hz)} Hz`);

export function SpectrogramReport({ data, source }: { data: Spectrogram; source: LoadedAudio }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const headRef = useRef<HTMLSpanElement | null>(null);
  const [map, setMap] = useState('Ember');
  const [contrast, setContrast] = useState(1.3);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const total = source.buffer?.duration ?? 1;
  const time = useSourceTime();
  useEffect(() => {
    if (ref.current) paint(ref.current, data, MAPS[map], contrast);
  }, [data, map, contrast]);
  const top = (hz: number) => (Math.log(data.maxHz / hz) / Math.log(data.maxHz / data.minHz)) * 100;
  const hzAt = (y: number) => data.maxHz * Math.pow(data.minHz / data.maxHz, y);
  return (
    <section className="tool-card tool-report" aria-label="Spectrogram">
      <header>
        <h2>Spectrogram</h2>
        <button type="button" className="tool-link" onClick={() => ref.current?.toBlob((b) => b && triggerBlobDownload(b, `${sanitizeFilename(source.name)}_spectrogram.png`))}>
          <Image /> Save picture
        </button>
      </header>
      <div className="spectrogram">
        <div
          className="spectrogram-view"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setAt({ x: (e.clientX - box.left) / box.width, y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)) });
          }}
          onPointerLeave={() => setAt(null)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            jumpTo(((e.clientX - box.left) / box.width) * total);
          }}
        >
          <canvas ref={ref} role="img" aria-label="Frequencies over time. Low sounds are at the bottom, high sounds at the top." />
          <span ref={headRef} className="wave-head" style={{ left: `${(time / total) * 100}%` }} />
        </div>
        <div className="spectrogram-scale" aria-hidden="true">
          {HZ_MARKS.filter((hz) => hz > data.minHz * 1.1 && hz < data.maxHz * 0.95).map((hz) => <span key={hz} style={{ top: `${top(hz)}%` }}>{hzName(hz)}</span>)}
        </div>
      </div>
      <p className="tool-note">
        {at ? `${formatTime(at.x * total, true)}, ${hzName(hzAt(at.y))}` : 'Point at the picture to read a time and pitch. Press to play from there.'}
      </p>
      <Fields>
        <Pick label="Colors" value={map} options={Object.keys(MAPS).map((m) => [m, m] as const)} onChange={setMap} />
        <Slider label="Contrast" value={contrast} min={0.5} max={3} step={0.1} onChange={setContrast} />
      </Fields>
    </section>
  );
}
