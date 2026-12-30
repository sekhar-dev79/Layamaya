import { create } from 'zustand';
import { runAudioJob } from '@/engines/audio/audioJobClient';
import { audioBufferToWavBlob, encodeChannelsToWavBlob } from '@/engines/audio/audioToolsEngine';
import type { MixerState, StemPcm } from '@/engines/audio/stemMixerCore';
import { renderStemMix, stemPlayer } from '@/engines/audio/stemPlayer';
import { MODEL_RATE, type SeparationQuality, type StemId } from '@/engines/audio/stemSeparation';
import {
  listSavedStemSongs,
  loadStemSong,
  removeStemSong,
  saveStemSong,
  type SavedStemSong,
} from '@/services/storage/stemCache';
import { sha256ShortFingerprint } from '@/utils/sanitization';

export type StemPhase =
  | 'idle'
  | 'decoding'
  | 'downloading'
  | 'preparing'
  | 'splitting'
  | 'analyzing'
  | 'ready';

export type StemPreset = 'karaoke' | 'vocals' | 'no-drums' | 'no-bass' | 'full';

export interface StemLane {
  id: StemId;
  gain: number;
  muted: boolean;
  solo: boolean;
  /** The song barely contains this instrument */
  quiet: boolean;
}

interface StemState {
  phase: StemPhase;
  progress: number;
  etaSec: number | null;
  backend: 'webgpu' | 'wasm' | null;
  error: string | null;
  song: SavedStemSong | null;
  saved: SavedStemSong[];
  lanes: StemLane[];
  playing: boolean;
  position: number;
  levels: number[];
  tempo: number;
  semitones: number;
  metronome: boolean;
  loop: { start: number; end: number } | null;
  rendering: number | null;

  separate: (file: File, options: { quality: SeparationQuality; quick?: boolean; preset: StemPreset }) => Promise<void>;
  openSaved: (key: string, preset: StemPreset) => Promise<void>;
  removeSaved: (key: string) => Promise<void>;
  cancel: () => void;
  close: () => void;
  togglePlay: () => void;
  seek: (sec: number) => void;
  patchLane: (id: StemId, patch: Partial<Pick<StemLane, 'gain' | 'muted' | 'solo'>>) => void;
  applyPreset: (preset: StemPreset) => void;
  setTempo: (tempo: number) => void;
  setSemitones: (semitones: number) => void;
  setMetronome: (on: boolean) => void;
  setLoop: (loop: { start: number; end: number } | null) => void;
  renderMix: () => Promise<{ blob: Blob; durationSec: number; channels: Float32Array[]; sampleRate: number } | null>;
  renderLane: (id: StemId) => Blob | null;
}

// Audio data is large, so it lives outside React state
let pcm: StemPcm[] = [];
let worker: Worker | null = null;
let runId = 0;
let releaseScreen: (() => void) | null = null;

const MAX_MINUTES = 15;

const laneGains = (lanes: StemLane[]) => {
  const anySolo = lanes.some((l) => l.solo);
  return lanes.map((l) => ((anySolo ? l.solo : !l.muted) ? l.gain * l.gain : 0));
};

const presetLanes = (lanes: StemLane[], preset: StemPreset): StemLane[] =>
  lanes.map((l) => ({
    ...l,
    gain: 1,
    solo: false,
    muted:
      preset === 'karaoke'
        ? l.id === 'vocals'
        : preset === 'vocals'
          ? l.id !== 'vocals'
          : preset === 'no-drums'
            ? l.id === 'drums'
            : preset === 'no-bass'
              ? l.id === 'bass'
              : false,
  }));

async function keepScreenOn(): Promise<void> {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    releaseScreen = () => void lock?.release().catch(() => undefined);
  } catch {
    releaseScreen = null;
  }
}

function measure(stem: StemPcm): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < stem.left.length; i += 37) {
    const v = stem.left[i] / 32768;
    sum += v * v;
    n++;
  }
  return Math.sqrt(sum / Math.max(1, n));
}

function toFloat(ids: StemId[], pick: (id: StemId) => boolean): Float32Array[] {
  const len = pcm[0]?.left.length ?? 0;
  const mono = new Float32Array(len);
  pcm.forEach((stem, s) => {
    if (!pick(ids[s])) return;
    for (let i = 0; i < len; i++) mono[i] += (stem.left[i] + stem.right[i]) / 65536;
  });
  return [mono];
}

export const useStemStore = create<StemState>((set, get) => {
  const mixerState = (): MixerState => {
    const s = get();
    return {
      gains: laneGains(s.lanes),
      tempo: s.tempo,
      semitones: s.semitones,
      clickLevel: s.metronome ? 0.7 : 0,
      loop: s.loop,
    };
  };
  const sync = () => stemPlayer.set(mixerState());

  stemPlayer.onTick((tick) => {
    set({ position: tick.position, levels: tick.levels, ...(tick.ended ? { playing: false } : {}) });
    if (tick.ended) {
      stemPlayer.seek(0);
      set({ position: 0 });
    }
  });

  const openMixer = async (song: SavedStemSong, stems: StemPcm[], preset: StemPreset) => {
    pcm = stems;
    const loudness = stems.map(measure);
    const loudest = Math.max(1e-6, ...loudness);
    const lanes = presetLanes(
      song.stemIds.map((id, i) => ({ id, gain: 1, muted: false, solo: false, quiet: loudness[i] < loudest * 0.02 })),
      preset,
    );
    set({
      song,
      lanes,
      phase: 'ready',
      progress: 1,
      etaSec: null,
      position: 0,
      playing: false,
      tempo: 1,
      semitones: 0,
      metronome: false,
      loop: null,
      levels: [],
      saved: listSavedStemSongs(),
    });
    const beats = song.grid?.beats ?? [];
    await stemPlayer.load(stems, MODEL_RATE, beats.slice(song.grid?.downbeat ?? 0), 4);
    sync();
  };

  const stopWork = () => {
    runId++;
    worker?.terminate();
    worker = null;
    releaseScreen?.();
    releaseScreen = null;
  };

  return {
    phase: 'idle',
    progress: 0,
    etaSec: null,
    backend: null,
    error: null,
    song: null,
    saved: listSavedStemSongs(),
    lanes: [],
    playing: false,
    position: 0,
    levels: [],
    tempo: 1,
    semitones: 0,
    metronome: false,
    loop: null,
    rendering: null,

    separate: async (file, { quality, quick = false, preset }) => {
      stopWork();
      const id = runId;
      const current = () => id === runId;
      stemPlayer.pause();
      set({ phase: 'decoding', progress: 0, etaSec: null, error: null, playing: false, backend: null });
      try {
        const key = `${await sha256ShortFingerprint(file)}-${quick ? 'quick' : quality}`;
        const known = await loadStemSong(key);
        if (!current()) return;
        if (known) {
          await openMixer(known.song, known.stems, preset);
          return;
        }

        const ctx = new AudioContext({ sampleRate: MODEL_RATE });
        let decoded: AudioBuffer;
        try {
          decoded = await ctx.decodeAudioData(await file.arrayBuffer());
        } catch {
          throw new Error('This file could not be read as audio. Try an MP3, M4A, WAV or FLAC file.');
        } finally {
          void ctx.close();
        }
        if (!current()) return;
        if (decoded.duration > MAX_MINUTES * 60) {
          throw new Error(`Songs up to ${MAX_MINUTES} minutes can be separated. Trim this one first with Cut & Trim.`);
        }
        const left = new Float32Array(decoded.getChannelData(0));
        const right = new Float32Array(decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0));
        await keepScreenOn();

        let stemIds: StemId[];
        let stems: StemPcm[];
        if (quick) {
          set({ phase: 'splitting', progress: 0.3 });
          const parts = await runAudioJob('quickSplit', left, right, MODEL_RATE);
          stemIds = ['vocals', 'other'];
          stems = [parts.vocals, parts.other];
        } else {
          const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
          const wanted: StemId[] = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'];
          stemIds = memory <= 3 ? wanted.filter((s) => s !== 'guitar' && s !== 'piano') : wanted;
          stems = await new Promise<StemPcm[]>((resolve, reject) => {
            const w = new Worker(new URL('../workers/stems.worker.ts', import.meta.url), { type: 'module' });
            worker = w;
            let splitStart = 0;
            w.onmessage = (event: MessageEvent) => {
              if (!current()) return;
              const msg = event.data as
                | { type: 'progress'; phase: 'downloading' | 'preparing' | 'splitting'; done: number; total: number }
                | { type: 'backend'; backend: 'webgpu' | 'wasm' }
                | { type: 'done'; stems: StemPcm[] }
                | { type: 'error'; message: string };
              if (msg.type === 'progress') {
                if (msg.phase === 'splitting' && msg.done === 0) splitStart = performance.now();
                const etaSec =
                  msg.phase === 'splitting' && msg.done > 0
                    ? ((performance.now() - splitStart) / 1000 / msg.done) * (msg.total - msg.done)
                    : null;
                set({ phase: msg.phase, progress: msg.done / Math.max(1, msg.total), etaSec });
              } else if (msg.type === 'backend') set({ backend: msg.backend });
              else if (msg.type === 'done') resolve(msg.stems);
              else reject(new Error(msg.message));
            };
            w.onerror = () =>
              reject(new Error('This device ran out of memory while separating. Try a shorter part, or the quick method.'));
            w.postMessage({ left, right, quality, keep: stemIds });
          });
          worker?.terminate();
          worker = null;
        }
        if (!current()) return;

        pcm = stems;
        set({ phase: 'analyzing', progress: 0.5, etaSec: null });
        const hasDrums = stemIds.includes('drums');
        const grid = await runAudioJob(
          'beatGrid',
          hasDrums ? toFloat(stemIds, (s) => s === 'drums' || s === 'bass') : [left, right],
          MODEL_RATE,
        ).catch(() => null);
        const harmony = await runAudioJob(
          'harmony',
          toFloat(stemIds, (s) => s !== 'drums' && s !== 'vocals'),
          MODEL_RATE,
          grid?.beats ?? [],
        ).catch(() => null);
        if (!current()) return;

        const song: SavedStemSong = {
          key,
          title: file.name.replace(/\.[^/.]+$/, ''),
          durationSec: decoded.duration,
          method: quick ? 'quick' : 'ai',
          stemIds,
          grid,
          harmony,
          savedAt: Date.now(),
        };
        releaseScreen?.();
        releaseScreen = null;
        await openMixer(song, stems, preset);
        if (!quick && (await saveStemSong(song, stems)) && current()) set({ saved: listSavedStemSongs() });
      } catch (err) {
        if (!current()) return;
        stopWork();
        set({ phase: 'idle', progress: 0, etaSec: null, error: err instanceof Error ? err.message : 'Separation failed.' });
      }
    },

    openSaved: async (key, preset) => {
      stopWork();
      set({ phase: 'decoding', progress: 0.5, error: null });
      const found = await loadStemSong(key).catch(() => null);
      if (found) await openMixer(found.song, found.stems, preset);
      else set({ phase: 'idle', error: 'That song is no longer saved here. Separate it again.', saved: listSavedStemSongs() });
    },

    removeSaved: async (key) => {
      await removeStemSong(key);
      set({ saved: listSavedStemSongs() });
    },

    cancel: () => {
      stopWork();
      set({ phase: 'idle', progress: 0, etaSec: null });
    },

    close: () => {
      stopWork();
      void stemPlayer.unload();
      pcm = [];
      set({ phase: 'idle', song: null, lanes: [], playing: false, position: 0, error: null, saved: listSavedStemSongs() });
    },

    togglePlay: () => {
      const playing = !get().playing;
      if (playing) void stemPlayer.play();
      else stemPlayer.pause();
      set({ playing });
    },

    seek: (sec) => {
      const to = Math.max(0, Math.min(get().song?.durationSec ?? 0, sec));
      stemPlayer.seek(to);
      set({ position: to });
    },

    patchLane: (id, patch) => {
      set((s) => ({ lanes: s.lanes.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
      sync();
    },

    applyPreset: (preset) => {
      set((s) => ({ lanes: presetLanes(s.lanes, preset) }));
      sync();
    },

    setTempo: (tempo) => {
      set({ tempo: Math.round(Math.max(0.5, Math.min(1.5, tempo)) * 100) / 100 });
      sync();
    },

    setSemitones: (semitones) => {
      set({ semitones: Math.max(-12, Math.min(12, Math.round(semitones))) });
      sync();
    },

    setMetronome: (metronome) => {
      set({ metronome });
      sync();
    },

    setLoop: (loop) => {
      set({ loop });
      sync();
    },

    renderMix: async () => {
      if (pcm.length === 0 || get().rendering !== null) return null;
      set({ rendering: 0 });
      try {
        const channels = await renderStemMix(pcm, MODEL_RATE, mixerState(), (rendering) => set({ rendering }));
        const limited = await runAudioJob('limit', channels, MODEL_RATE, -0.5);
        return {
          blob: encodeChannelsToWavBlob(limited, MODEL_RATE), durationSec: limited[0].length / MODEL_RATE,
          channels: limited, sampleRate: MODEL_RATE,
        };
      } finally {
        set({ rendering: null });
      }
    },

    renderLane: (id) => {
      const stem = pcm[get().lanes.findIndex((l) => l.id === id)];
      if (!stem) return null;
      const buffer = new AudioBuffer({ length: stem.left.length, numberOfChannels: 2, sampleRate: MODEL_RATE });
      for (const [c, data] of [stem.left, stem.right].entries()) {
        const out = buffer.getChannelData(c);
        for (let i = 0; i < data.length; i++) out[i] = data[i] / 32768;
      }
      return audioBufferToWavBlob(buffer);
    },
  };
});

