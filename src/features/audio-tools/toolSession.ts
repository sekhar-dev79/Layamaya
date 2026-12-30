import { create } from 'zustand';
import { runCancellableJob } from '@/engines/audio/audioJobClient';
import { decodeMediaFile, encodeChannelsToWavBlob } from '@/engines/audio/audioToolsEngine';
import { sanitizeFilename } from '@/utils/format';
import { loadAudio, newId, peaksOf, replacePart, slicePcm, toPcm } from './pcm';
import type { AnyToolSpec, Lane, LoadedAudio, Pcm, TimeRange, ToolOutput, ToolResult } from './types';

export const MAX_LANES = 8;
const MAX_RESULTS = 6;
export const PREVIEW_SEC = 10;

interface RunningJob {
  toolId: string;
  preview: boolean;
  pct: number | null;
  status: string;
  controller: AbortController;
}

interface ToolSession {
  source: LoadedAudio | null;
  range: TimeRange;
  selectionOnly: boolean;
  lanes: Lane[];
  /** What is being opened right now */
  opening: string | null;
  job: RunningJob | null;
  error: string | null;
  results: ToolResult[];
  resultId: string | null;
  preview: { url: string; toolId: string } | null;
  reports: Record<string, { sourceId: string; data: unknown }>;

  openFile: (file: File, allowHuge?: boolean) => Promise<void>;
  closeFile: () => void;
  setRange: (start: number, end: number) => void;
  setSelectionOnly: (on: boolean) => void;
  addLanes: (files: File[]) => Promise<void>;
  updateLane: (id: string, patch: Partial<Lane>) => void;
  moveLane: (id: string, by: -1 | 1) => void;
  removeLane: (id: string) => void;
  run: (tool: { id: string; title: string }, spec: AnyToolSpec, params: Record<string, unknown>, previewAt?: number) => Promise<void>;
  cancel: () => void;
  publish: (tool: { id: string; title: string }, out: ToolOutput) => void;
  setError: (error: string | null) => void;
  showResult: (id: string) => void;
  removeResult: (id: string) => void;
  resultFile: (id: string) => File | null;
}

let openTicket = 0;
let opener: AbortController | null = null;

const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Something went wrong. Try again.');
const EMPTY: LoadedAudio = { id: '', name: 'layamaya', file: new File([], ''), url: '', buffer: null, peaks: [] };

export const useToolSession = create<ToolSession>((set, get) => ({
  source: null,
  range: { start: 0, end: 0 },
  selectionOnly: false,
  lanes: [],
  opening: null,
  job: null,
  error: null,
  results: [],
  resultId: null,
  preview: null,
  reports: {},

  openFile: async (file, allowHuge) => {
    // A newer pick always wins, even when an older file finishes loading later
    const ticket = ++openTicket;
    opener?.abort();
    opener = new AbortController();
    const fresh = () => ticket === openTicket;
    set({ opening: `Opening ${file.name}`, error: null });
    try {
      const loaded = await loadAudio(file, {
        allowHuge,
        signal: opener.signal,
        onStatus: (status) => fresh() && set({ opening: status }),
      });
      if (!fresh()) {
        URL.revokeObjectURL(loaded.url);
        return;
      }
      get().closeFile();
      set({ source: loaded, range: { start: 0, end: loaded.buffer?.duration ?? 0 }, selectionOnly: false });
    } catch (err) {
      if (fresh()) set({ error: message(err) });
    } finally {
      if (fresh()) set({ opening: null });
    }
  },

  closeFile: () => {
    const { source, results, preview } = get();
    // A result may still compare itself with this song
    if (source && !results.some((r) => r.sourceUrl === source.url)) URL.revokeObjectURL(source.url);
    if (preview) URL.revokeObjectURL(preview.url);
    set({ source: null, range: { start: 0, end: 0 }, selectionOnly: false, preview: null, reports: {}, error: null });
  },

  setRange: (start, end) => {
    const total = get().source?.buffer?.duration ?? 0;
    if (total <= 0) return;
    const gap = Math.min(0.05, total);
    const from = Math.max(0, Math.min(total - gap, Math.min(start, end)));
    set({ range: { start: from, end: Math.max(from + gap, Math.min(total, Math.max(start, end))) } });
  },

  setSelectionOnly: (selectionOnly) => set({ selectionOnly }),

  addLanes: async (files) => {
    const room = MAX_LANES - get().lanes.length;
    const problems = files.length > room ? [`Only ${MAX_LANES} files fit here, so the rest were left out.`] : [];
    const controller = new AbortController();
    set({ error: null });
    for (const [i, file] of files.slice(0, room).entries()) {
      set({ opening: `Opening ${i + 1} of ${Math.min(room, files.length)}: ${file.name}` });
      try {
        const audio = await loadAudio(file, { signal: controller.signal });
        const lane = { ...audio, volume: 1, pan: 0, delaySec: 0 } as Lane;
        set((s) => ({ lanes: [...s.lanes, lane] }));
      } catch (err) {
        // One broken file must not lose the good ones
        problems.push(message(err));
      }
    }
    set({ opening: null, error: problems.length ? problems.join(' ') : null });
  },

  updateLane: (id, patch) => set((s) => ({ lanes: s.lanes.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),

  moveLane: (id, by) =>
    set((s) => {
      const from = s.lanes.findIndex((l) => l.id === id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= s.lanes.length) return s;
      const lanes = [...s.lanes];
      [lanes[from], lanes[to]] = [lanes[to], lanes[from]];
      return { lanes };
    }),

  removeLane: (id) => {
    const lane = get().lanes.find((l) => l.id === id);
    if (lane) URL.revokeObjectURL(lane.url);
    set((s) => ({ lanes: s.lanes.filter((l) => l.id !== id) }));
  },

  run: async (tool, spec, params, previewAt) => {
    const { source, lanes, range, selectionOnly, job } = get();
    if (job) return;
    const controller = new AbortController();
    const { signal } = controller;
    const preview = previewAt !== undefined;
    const update = (patch: Partial<RunningJob>) =>
      set((s) => (s.job?.controller === controller ? { job: { ...s.job, ...patch } } : s));
    set({ job: { toolId: tool.id, preview, pct: null, status: 'Working on it', controller }, error: null });
    try {
      const needsSource = spec.input === 'single' || spec.input === 'video';
      if (needsSource && !source) throw new Error('Choose a file first.');
      if ((spec.input === 'lanes' || spec.input === 'duck') && lanes.length < (spec.minLanes ?? 2)) {
        throw new Error(`Add at least ${spec.minLanes ?? 2} files.`);
      }
      const whole: Pcm | null = needsSource && source?.buffer ? toPcm(source.buffer) : null;
      const total = source?.buffer?.duration ?? 0;
      const partial = selectionOnly && (spec.selection === 'effect' || spec.selection === 'export') && range.end - range.start < total - 0.02;
      const part = previewAt !== undefined ? { start: Math.min(previewAt, Math.max(0, total - PREVIEW_SEC)), end: Math.min(total, previewAt + PREVIEW_SEC) } : range;
      const cut = whole && (preview || partial) ? slicePcm(whole, part) : whole;
      // Lets the screen show the progress bar before any work on this thread starts
      await new Promise((r) => setTimeout(r, 20));
      const out = await spec.run(
        {
          get input() {
            if (!cut) throw new Error('This file is too large to edit here. Shrink it first with Compress & Convert.');
            return cut;
          },
          source: source ?? EMPTY,
          lanes,
          range: needsSource && (partial || spec.selection === 'always') ? range : { start: 0, end: total },
          signal,
          job: (name, ...args) => runCancellableJob(signal, name, ...args),
          progress: (pct, status) => update({ pct, status }),
        },
        params,
      );
      signal.throwIfAborted();
      if (preview && out.kind === 'audio') {
        const old = get().preview;
        if (old) URL.revokeObjectURL(old.url);
        set({ preview: { url: URL.createObjectURL(encodeChannelsToWavBlob(out.channels, out.sampleRate)), toolId: tool.id } });
      } else if (out.kind === 'audio' && partial && spec.selection === 'effect' && whole) {
        const body = Math.min(out.body ?? out.channels[0].length, out.channels[0].length);
        get().publish(tool, { ...out, channels: replacePart(whole, range, out.channels, body) });
      } else if (out.kind === 'report') {
        set((s) => ({ reports: { ...s.reports, [tool.id]: { sourceId: source?.id ?? '', data: out.data } } }));
      } else get().publish(tool, out);
    } catch (err) {
      if (!signal.aborted) set({ error: message(err) });
    } finally {
      if (get().job?.controller === controller) set({ job: null });
    }
  },

  cancel: () => {
    get().job?.controller.abort(new DOMException('Stopped', 'AbortError'));
    set({ job: null });
  },

  publish: (tool, out) => {
    if (out.kind === 'report') return;
    const { source, lanes } = get();
    const lanesBytes = lanes.reduce((n, l) => n + l.file.size, 0);
    const usesSource = !['mix', 'merge', 'ducking', 'tone-gen', 'metronome', 'recorder', 'batch'].includes(tool.id);
    const base = {
      id: newId(),
      toolId: tool.id,
      toolTitle: tool.title,
      note: out.note,
      sourceId: usesSource ? (source?.id ?? null) : null,
      sourceUrl: usesSource && source?.buffer ? source.url : null,
      sourceDurationSec: usesSource ? (source?.buffer?.duration ?? 0) : 0,
      sourceBytes: usesSource ? (source?.file.size ?? 0) : ['mix', 'merge', 'ducking'].includes(tool.id) ? lanesBytes : 0,
    };
    let result: ToolResult;
    if (out.kind === 'audio') {
      const { channels, sampleRate } = out;
      const blob = encodeChannelsToWavBlob(channels, sampleRate);
      const stem = out.name ?? source?.name ?? 'layamaya';
      result = {
        ...base,
        name: sanitizeFilename(out.suffix ? `${stem} ${out.suffix}` : stem),
        blob,
        url: URL.createObjectURL(blob),
        peaks: peaksOf(channels),
        durationSec: channels[0].length / sampleRate,
        encoded: false,
        pcm: { channels, sampleRate },
      };
    } else {
      const files = out.kind === 'files' ? out.files : [out.file];
      result = {
        ...base,
        name: files[0].name,
        blob: files[0].blob,
        url: URL.createObjectURL(files[0].blob),
        peaks: [],
        durationSec: files.reduce((n, f) => n + (f.durationSec ?? 0), 0),
        encoded: true,
        ...(out.kind === 'files' ? { files, zipName: out.zipName } : {}),
      };
    }
    set((s) => ({ results: [result, ...s.results.map(({ pcm: _, ...r }) => r)], resultId: result.id }));
    for (const old of get().results.slice(MAX_RESULTS)) get().removeResult(old.id);
  },

  setError: (error) => set({ error }),
  showResult: (resultId) => set({ resultId }),

  removeResult: (id) => {
    const gone = get().results.find((r) => r.id === id);
    if (!gone) return;
    URL.revokeObjectURL(gone.url);
    set((s) => {
      const results = s.results.filter((r) => r.id !== id);
      return { results, resultId: s.resultId === id ? (results[0]?.id ?? null) : s.resultId };
    });
    const { source, results } = get();
    if (gone.sourceUrl && gone.sourceUrl !== source?.url && !results.some((r) => r.sourceUrl === gone.sourceUrl)) {
      URL.revokeObjectURL(gone.sourceUrl);
    }
  },

  resultFile: (id) => {
    const r = get().results.find((x) => x.id === id);
    if (!r) return null;
    return new File([r.blob], r.encoded ? r.name : `${r.name}.wav`, { type: r.blob.type });
  },
}));

/** The samples of a result: from memory for the newest one, decoded again for older ones. */
export async function resultPcm(result: ToolResult): Promise<Pcm> {
  return result.pcm ?? toPcm(await decodeMediaFile(result.blob));
}
