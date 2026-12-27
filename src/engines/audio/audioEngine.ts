import type { AudioAnalysisFrame, AudioReactivityConfig, FftSize } from '@/types';
import { AudioMetricsProcessor } from '@/engines/analysis/audioMetrics';
import { extractWaveformPeaks } from '@/engines/analysis/offlineAnalyzer';
import { getFileExtension, isSupportedAudioExtension } from '@/utils/sanitization';

const elementSourceMap = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

export const EQ_BANDS = [
  { freq: 60, label: '60 Hz', short: 'Bass', type: 'lowshelf' as BiquadFilterType },
  { freq: 230, label: '230 Hz', short: 'Low', type: 'peaking' as BiquadFilterType },
  { freq: 910, label: '910 Hz', short: 'Mid', type: 'peaking' as BiquadFilterType },
  { freq: 3600, label: '3.6 kHz', short: 'Vocal', type: 'peaking' as BiquadFilterType },
  { freq: 14000, label: '14 kHz', short: 'Air', type: 'highshelf' as BiquadFilterType },
] as const;

export const EQ_PRESETS: Array<{ id: string; name: string; gains: [number, number, number, number, number] }> = [
  { id: 'flat', name: 'Flat', gains: [0, 0, 0, 0, 0] },
  { id: 'bass-boost', name: 'Bass Boost', gains: [7, 4, 0, 1, 2] },
  { id: 'vocal', name: 'Vocal', gains: [-2, 0, 4, 5, 2] },
  { id: 'edm', name: 'EDM / Club', gains: [6, 2, -1, 3, 5] },
  { id: 'classical', name: 'Devotional', gains: [2, 1, 3, 3, 4] },
  { id: 'lofi-warm', name: 'Lo-fi Warm', gains: [4, 3, 0, -2, -4] },
  { id: 'night-soft', name: 'Night Soft', gains: [-2, 1, 2, 0, -3] },
  { id: 'treble-crisp', name: 'Crisp Air', gains: [0, 0, 1, 4, 7] },
];

export interface AudioDspState {
  eqGains: [number, number, number, number, number];
  presetId: string;
  stereoPan: number; // -1..+1
  preamp: number; // 0.4..1.8
  normalizer: boolean;
}

const DSP_STORAGE_KEY = 'layamaya_audio_dsp_v1';

function loadInitialDsp(): AudioDspState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DSP_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioDspState>;
      if (Array.isArray(parsed.eqGains) && parsed.eqGains.length === 5) {
        return {
          eqGains: parsed.eqGains.map((v) => Math.max(-12, Math.min(12, Number(v) || 0))) as [number, number, number, number, number],
          presetId: typeof parsed.presetId === 'string' ? parsed.presetId : 'custom',
          stereoPan: Math.max(-1, Math.min(1, Number(parsed.stereoPan) || 0)),
          preamp: Math.max(0.4, Math.min(1.8, Number(parsed.preamp) || 1)),
          normalizer: Boolean(parsed.normalizer),
        };
      }
    }
  } catch {
    // ignore storage error
  }
  return { eqGains: [0, 0, 0, 0, 0], presetId: 'flat', stereoPan: 0, preamp: 1, normalizer: false };
}

/**
 * Singleton Web Audio engine guaranteeing:
 * - One AudioContext across the entire app lifecycle
 * - Zero duplicate MediaElementAudioSourceNode connections
 * - Real 5-band Graphic EQ, Preamp, Dynamics Normalizer, and Stereo Panning
 * - Proper user-gesture resume handling
 * - Stereo channel split analysis (main + L + R Analysers)
 * - Optional MediaStreamAudioDestinationNode tap for MediaRecorder export
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private mainAnalyser: AnalyserNode | null = null;
  private leftAnalyser: AnalyserNode | null = null;
  private rightAnalyser: AnalyserNode | null = null;
  private preampGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private panner: StereoPannerNode | null = null;
  private masterGain: GainNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private dsp: AudioDspState = loadInitialDsp();
  private dspListeners = new Set<(s: AudioDspState) => void>();

  private connectedElement: HTMLAudioElement | null = null;
  private fftSize: FftSize = 2048;
  private processor = new AudioMetricsProcessor(48000);

  private freqBuf = new Uint8Array(1024);
  private specFloat = new Float32Array(1024);
  private monoWave = new Float32Array(2048);
  private leftWave = new Float32Array(1024);
  private rightWave = new Float32Array(1024);

  getContext(): AudioContext | null {
    return this.ctx;
  }

  ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const AudioCtx = window.AudioContext || w.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }
    this.ctx = new AudioCtx();
    this.preampGain = this.ctx.createGain();
    this.eqFilters = EQ_BANDS.map((band, i) => {
      const f = this.ctx!.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = band.freq;
      f.Q.value = band.type === 'peaking' ? 1.15 : 0.7;
      f.gain.value = this.dsp.eqGains[i] ?? 0;
      return f;
    });
    this.compressor = this.ctx.createDynamicsCompressor();
    this.applyCompressorParams();
    this.panner = typeof this.ctx.createStereoPanner === 'function' ? this.ctx.createStereoPanner() : null;
    if (this.panner) this.panner.pan.value = this.dsp.stereoPan;
    this.preampGain.gain.value = this.dsp.preamp;

    this.masterGain = this.ctx.createGain();
    this.mainAnalyser = this.ctx.createAnalyser();
    this.leftAnalyser = this.ctx.createAnalyser();
    this.rightAnalyser = this.ctx.createAnalyser();
    this.splitter = this.ctx.createChannelSplitter(2);

    this.applyFftSize(this.fftSize);
    this.mainAnalyser.smoothingTimeConstant = 0; // We handle custom attack/release in AudioMetricsProcessor
    this.leftAnalyser.smoothingTimeConstant = 0;
    this.rightAnalyser.smoothingTimeConstant = 0;
    this.mainAnalyser.minDecibels = -96;
    this.mainAnalyser.maxDecibels = -16;

    // Chain DSP graph: preamp -> 5-band EQ -> compressor -> stereo pan -> master -> speakers
    let tail: AudioNode = this.preampGain;
    for (const f of this.eqFilters) {
      tail.connect(f);
      tail = f;
    }
    tail.connect(this.compressor);
    tail = this.compressor;
    if (this.panner) {
      tail.connect(this.panner);
      tail = this.panner;
    }
    tail.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Tap analysers post-EQ so Bass Boost / EQ visibly reacts in visualizers too!
    tail.connect(this.mainAnalyser);
    tail.connect(this.splitter);
    this.splitter.connect(this.leftAnalyser, 0);
    this.splitter.connect(this.rightAnalyser, 1);

    return this.ctx;
  }

  async resumeIfSuspended(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  attachMediaElement(el: HTMLAudioElement): void {
    const ctx = this.ensureContext();
    if (this.connectedElement === el && elementSourceMap.has(el)) {
      return;
    }

    let source = elementSourceMap.get(el);
    if (!source) {
      source = ctx.createMediaElementSource(el);
      elementSourceMap.set(el, source);
    }

    if (this.preampGain) {
      try {
        source.disconnect();
      } catch {
        // ignore if fresh
      }
      source.connect(this.preampGain);

      if (this.streamDest) {
        source.connect(this.streamDest);
      }
    }
    this.connectedElement = el;
  }

  private applyCompressorParams(): void {
    if (!this.compressor || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.dsp.normalizer) {
      this.compressor.threshold.setTargetAtTime(-22, t, 0.02);
      this.compressor.knee.setTargetAtTime(24, t, 0.02);
      this.compressor.ratio.setTargetAtTime(5.5, t, 0.02);
      this.compressor.attack.setTargetAtTime(0.008, t, 0.02);
      this.compressor.release.setTargetAtTime(0.22, t, 0.02);
    } else {
      // Effectively bypassed cleanly
      this.compressor.threshold.setTargetAtTime(0, t, 0.02);
      this.compressor.ratio.setTargetAtTime(1, t, 0.02);
    }
  }

  private persistAndEmitDsp(): void {
    this.dsp = { ...this.dsp, eqGains: [...this.dsp.eqGains] as [number, number, number, number, number] };
    try {
      localStorage.setItem(DSP_STORAGE_KEY, JSON.stringify(this.dsp));
    } catch {
      // ignore
    }
    for (const fn of this.dspListeners) fn(this.dsp);
  }

  getDspState(): AudioDspState {
    return this.dsp;
  }

  subscribeDsp(listener: (s: AudioDspState) => void): () => void {
    this.dspListeners.add(listener);
    listener(this.dsp);
    return () => {
      this.dspListeners.delete(listener);
    };
  }

  setEqBand(index: number, gainDb: number): void {
    if (index < 0 || index >= 5) return;
    const clamped = Math.max(-12, Math.min(12, gainDb));
    this.dsp.eqGains[index] = clamped;
    this.dsp.presetId = 'custom';
    const filter = this.eqFilters[index];
    if (filter && this.ctx) filter.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    this.persistAndEmitDsp();
  }

  applyEqPreset(presetId: string): void {
    const preset = EQ_PRESETS.find((p) => p.id === presetId) ?? EQ_PRESETS[0];
    this.dsp.eqGains = [...preset.gains] as [number, number, number, number, number];
    this.dsp.presetId = preset.id;
    this.eqFilters.forEach((f, i) => {
      if (this.ctx) f.gain.setTargetAtTime(this.dsp.eqGains[i], this.ctx.currentTime, 0.02);
    });
    this.persistAndEmitDsp();
  }

  setStereoPan(pan: number): void {
    const clamped = Math.max(-1, Math.min(1, pan));
    this.dsp.stereoPan = clamped;
    if (this.panner && this.ctx) this.panner.pan.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    this.persistAndEmitDsp();
  }

  setPreamp(value: number): void {
    const clamped = Math.max(0.4, Math.min(1.8, value));
    this.dsp.preamp = clamped;
    if (this.preampGain && this.ctx) this.preampGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    this.persistAndEmitDsp();
  }

  setNormalizerEnabled(enabled: boolean): void {
    this.dsp.normalizer = enabled;
    this.applyCompressorParams();
    this.persistAndEmitDsp();
  }

  resetDsp(): void {
    this.dsp = { eqGains: [0, 0, 0, 0, 0], presetId: 'flat', stereoPan: 0, preamp: 1, normalizer: false };
    this.eqFilters.forEach((f) => {
      if (this.ctx) f.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    });
    if (this.panner && this.ctx) this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    if (this.preampGain && this.ctx) this.preampGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.02);
    this.applyCompressorParams();
    this.persistAndEmitDsp();
  }

  getCaptureStream(el: HTMLAudioElement): MediaStream | null {
    const ctx = this.ensureContext();
    this.attachMediaElement(el);
    if (!this.streamDest) {
      this.streamDest = ctx.createMediaStreamDestination();
      const source = elementSourceMap.get(el);
      if (source) {
        source.connect(this.streamDest);
      }
    }
    return this.streamDest.stream;
  }

  setFftSize(size: FftSize): void {
    this.fftSize = size;
    this.applyFftSize(size);
  }

  private applyFftSize(size: FftSize): void {
    if (!this.mainAnalyser) return;
    try {
      this.mainAnalyser.fftSize = size;
      const lrSize = Math.min(2048, size) as FftSize;
      if (this.leftAnalyser) this.leftAnalyser.fftSize = Math.max(256, lrSize);
      if (this.rightAnalyser) this.rightAnalyser.fftSize = Math.max(256, lrSize);

      const binCount = this.mainAnalyser.frequencyBinCount;
      this.freqBuf = new Uint8Array(binCount);
      this.specFloat = new Float32Array(binCount);
      this.monoWave = new Float32Array(Math.min(2048, size));
      this.leftWave = new Float32Array(Math.min(1024, Math.max(256, lrSize)));
      this.rightWave = new Float32Array(Math.min(1024, Math.max(256, lrSize)));
    } catch {
      // Fallback to safe FFT size if browser restricts 32768
      this.mainAnalyser.fftSize = 2048;
      this.freqBuf = new Uint8Array(1024);
      this.specFloat = new Float32Array(1024);
      this.monoWave = new Float32Array(2048);
    }
  }

  setMasterGain(value: number): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, value)), this.ctx.currentTime, 0.015);
    }
  }

  resetAnalysis(): void {
    this.processor.reset();
  }

  sampleAnalysis(
    playbackTime: number,
    reactivity: AudioReactivityConfig,
    dt: number,
  ): AudioAnalysisFrame {
    const sampleRate = this.ctx?.sampleRate ?? 48000;
    if (!this.mainAnalyser) {
      return this.processor.frame;
    }

    this.mainAnalyser.getByteFrequencyData(this.freqBuf);
    for (let i = 0; i < this.freqBuf.length; i++) {
      this.specFloat[i] = this.freqBuf[i] / 255;
    }

    this.mainAnalyser.getFloatTimeDomainData(this.monoWave);
    if (this.leftAnalyser && this.rightAnalyser) {
      this.leftAnalyser.getFloatTimeDomainData(this.leftWave);
      this.rightAnalyser.getFloatTimeDomainData(this.rightWave);
    }

    return this.processor.process(
      playbackTime,
      sampleRate,
      this.specFloat,
      this.monoWave,
      this.leftWave,
      this.rightWave,
      reactivity,
      dt,
    );
  }

  getCurrentFrame(): AudioAnalysisFrame {
    return this.processor.frame;
  }

  async decodeBlob(blob: Blob): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    const arrayBuffer = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  async inspectAudioFile(file: File): Promise<{
    durationSec: number;
    sampleRate: number;
    channels: number;
    format: string;
    peaks: number[];
    artworkDataUrl?: string;
    artist?: string;
    title?: string;
    album?: string;
  }> {
    const ext = getFileExtension(file.name);
    const isMimeAudio = file.type.startsWith('audio/') || file.type === 'video/webm';
    if (!isMimeAudio && !isSupportedAudioExtension(file.name)) {
      throw new Error(`Unsupported audio file format (.${ext || 'unknown'}). Please choose MP3, WAV, AAC, M4A, OGG, FLAC, Opus, or WebM.`);
    }

    const arrayBuffer = await file.arrayBuffer();
    const tempTags = parseBasicId3Tags(arrayBuffer);

    let audioBuffer: AudioBuffer;
    try {
      const ctx = this.ensureContext();
      audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      throw new Error(
        `Could not decode "${file.name}". The file may be corrupted or use a codec unsupported by this browser.`,
      );
    }

    const left = audioBuffer.getChannelData(0);
    const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
    const peaks = extractWaveformPeaks(left, right, 900);

    return {
      durationSec: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      format: (ext || file.type.split('/')[1] || 'audio').toUpperCase(),
      peaks,
      ...tempTags,
    };
  }
}

/**
 * Lightweight, safe ID3v2 text/APIC cover parser (read-only, bounds-checked).
 */
function parseBasicId3Tags(buffer: ArrayBuffer): {
  title?: string;
  artist?: string;
  album?: string;
  artworkDataUrl?: string;
} {
  const result: { title?: string; artist?: string; album?: string; artworkDataUrl?: string } = {};
  if (buffer.byteLength < 10) return result;
  const view = new DataView(buffer);
  const id =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2));
  if (id !== 'ID3') return result;

  const version = view.getUint8(3);
  if (version < 3 || version > 4) return result;

  const tagSize =
    ((view.getUint8(6) & 0x7f) << 21) |
    ((view.getUint8(7) & 0x7f) << 14) |
    ((view.getUint8(8) & 0x7f) << 7) |
    (view.getUint8(9) & 0x7f);
  const limit = Math.min(buffer.byteLength, 10 + tagSize, 8 * 1024 * 1024);

  let offset = 10;
  const decoderUtf8 = new TextDecoder('utf-8', { fatal: false });
  const decoderUtf16 = new TextDecoder('utf-16', { fatal: false });
  const decoderLatin = new TextDecoder('iso-8859-1', { fatal: false });

  const decodeText = (bytes: Uint8Array, encoding: number): string => {
    const raw =
      encoding === 1 || encoding === 2
        ? decoderUtf16.decode(bytes)
        : encoding === 3
          ? decoderUtf8.decode(bytes)
          : decoderLatin.decode(bytes);
    return raw.replace(/\0/g, '').trim();
  };

  while (offset + 10 < limit) {
    const frameId =
      String.fromCharCode(view.getUint8(offset)) +
      String.fromCharCode(view.getUint8(offset + 1)) +
      String.fromCharCode(view.getUint8(offset + 2)) +
      String.fromCharCode(view.getUint8(offset + 3));
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version === 4
        ? ((view.getUint8(offset + 4) & 0x7f) << 21) |
          ((view.getUint8(offset + 5) & 0x7f) << 14) |
          ((view.getUint8(offset + 6) & 0x7f) << 7) |
          (view.getUint8(offset + 7) & 0x7f)
        : view.getUint32(offset + 4, false);

    if (frameSize <= 0 || offset + 10 + frameSize > limit) break;
    const body = new Uint8Array(buffer, offset + 10, frameSize);

    if (frameId === 'TIT2' && body.length > 1) {
      result.title = decodeText(body.subarray(1), body[0]);
    } else if (frameId === 'TPE1' && body.length > 1) {
      result.artist = decodeText(body.subarray(1), body[0]);
    } else if (frameId === 'TALB' && body.length > 1) {
      result.album = decodeText(body.subarray(1), body[0]);
    } else if (frameId === 'APIC' && body.length > 16 && body.length < 4 * 1024 * 1024) {
      const encoding = body[0];
      let p = 1;
      while (p < body.length && body[p] !== 0) p++;
      const mime = decoderLatin.decode(body.subarray(1, p)) || 'image/jpeg';
      p += 2; // skip null + picture type
      if (encoding === 1 || encoding === 2) {
        while (p + 1 < body.length && !(body[p] === 0 && body[p + 1] === 0)) p += 2;
        p += 2;
      } else {
        while (p < body.length && body[p] !== 0) p++;
        p += 1;
      }
      if (p < body.length && /^image\/(jpeg|jpg|png|webp)$/i.test(mime)) {
        const imgBytes = body.subarray(p);
        let binary = '';
        const chunk = 8192;
        for (let i = 0; i < imgBytes.length; i += chunk) {
          binary += String.fromCharCode(...imgBytes.subarray(i, i + chunk));
        }
        result.artworkDataUrl = `data:${mime};base64,${btoa(binary)}`;
      }
    }

    offset += 10 + frameSize;
  }

  return result;
}

export const audioEngine = new AudioEngine();
