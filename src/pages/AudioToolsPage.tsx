import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  FileAudio,
  Upload,
  Download,
  Sparkles,
  Plus,
  Trash2,
  Music,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Play,
  Square,
  Headphones,
  Copy,
} from 'lucide-react';
import {
  AUDIO_TOOL_CATEGORIES,
  AUDIO_TOOL_LIST,
  type AudioToolCategory,
  type AudioToolId,
} from '@/config/audioTools';
import {
  audioBufferToWavBlob,
  boostNormalizeReverse,
  computeCompressionPercent,
  createRingtoneClip,
  decodeMediaFile,
  encodeChannelsToWavBlob,
  extractBufferPeaks,
  mergeAudioBuffers,
  mixAudioTracks,
  processVocalAndBass,
  resampleAudioBuffer,
  transformSpatial8D,
  transformSpeedAndReverb,
  trimAudioBuffer,
} from '@/engines/audio/audioToolsEngine';
import {
  EQ_BANDS_HZ,
  EQ_PRESETS,
  analyzeAudioMetrics,
  applyCreativeFxRack,
  cutOutAudioRange,
  detectSilences,
  pitchAndTempoShift,
  processStereoUtility,
  processTenBandEqMaster,
  reduceNoiseClean,
  removeSilences,
  splitFrequencyBands,
  type AudioMetricsReport,
} from '@/engines/audio/advancedAudioTools';
import { detectStereoProfile } from '@/engines/audio/spectralDsp';
import { convertOrExtractAudioWithFfmpeg, type AudioOutputFormat } from '@/engines/export/ffmpegAudio';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { formatBytes, formatTime, sanitizeFilename } from '@/utils/format';
import { getFileExtension } from '@/utils/sanitization';
import { Badge, Button, SliderRow, SwitchRow, SelectRow, cn } from '@/components/common/ui';
import { WaveformRangeEditor, type WaveformRangeMode } from '@/components/audio/WaveformRangeEditor';
import { EqCurvePreview, MiniLaneWaveform, SpatialOrbitRadar } from '@/components/audio/AudioToolVisuals';

interface ProcessedResult {
  blob: Blob;
  url: string;
  filename: string;
  toolTitle: string;
  durationSec: number;
  beforeBytes: number;
  afterBytes: number;
  note?: string;
}

interface StemOutput {
  id: string;
  label: string;
  rangeLabel: string;
  blob: Blob;
  url: string;
  filename: string;
}

interface MixLane {
  id: string;
  file: File;
  url: string;
  buffer: AudioBuffer;
  peaks: number[];
  volume: number;
  pan: number;
  delaySec: number;
}

const KEY_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function formatBaseName(name: string): string {
  return sanitizeFilename(name.replace(/\.[^/.]+$/, '').trim()) || 'layamaya_audio';
}

function sliceAudioBuffer(source: AudioBuffer, startSec: number, endSec: number): AudioBuffer {
  const sr = source.sampleRate;
  const s = Math.max(0, Math.min(source.length - 1, Math.floor(startSec * sr)));
  const e = Math.max(s + 1, Math.min(source.length, Math.ceil(endSec * sr)));
  const out = new AudioBuffer({ length: e - s, numberOfChannels: source.numberOfChannels, sampleRate: sr });
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    out.getChannelData(ch).set(source.getChannelData(ch).subarray(s, e));
  }
  return out;
}

export function AudioToolsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawTool = searchParams.get('tool') as AudioToolId | null;
  const activeTool: AudioToolId = AUDIO_TOOL_LIST.some((t) => t.id === rawTool) ? rawTool! : 'trim';

  const [category, setCategory] = useState<AudioToolCategory>('All');
  const visibleTools =
    category === 'All' ? AUDIO_TOOL_LIST : AUDIO_TOOL_LIST.filter((t) => t.category === category);

  const setActiveTool = (id: AudioToolId) => {
    setSearchParams({ tool: id });
    setError(null);
  };

  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const tracks = useLibraryStore((s) => s.tracks);
  const getTrackBlob = useLibraryStore((s) => s.getTrackBlob);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const updateProject = useProjectStore((s) => s.updateProject);
  const pushToast = useEditorStore((s) => s.pushToast);

  const activeTrack = tracks.find((t) => t.id === activeTrackId);

  // Shared single-file input + live preview URL + range
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceTime, setSourceTime] = useState(0);
  const [sourcePlaying, setSourcePlaying] = useState(false);
  const [previewingClip, setPreviewingClip] = useState(false);
  const sourceMediaRef = useRef<HTMLMediaElement | null>(null);
  const [singleBuf, setSingleBuf] = useState<AudioBuffer | null>(null);
  const [singlePeaks, setSinglePeaks] = useState<number[]>([]);
  const [loadingFile, setLoadingFile] = useState(false);
  const [useSelectionOnly, setUseSelectionOnly] = useState(false);

  // Multi-file state (mix & merge) with per-lane waveforms & previews
  const [lanes, setLanes] = useState<MixLane[]>([]);
  const [playingLaneId, setPlayingLaneId] = useState<string | null>(null);
  const laneAudioRef = useRef<HTMLAudioElement | null>(null);
  const lanesRef = useRef<MixLane[]>([]);
  lanesRef.current = lanes;

  // Processing & A/B result state
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const [stems, setStems] = useState<StemOutput[]>([]);
  const [metrics, setMetrics] = useState<AudioMetricsReport | null>(null);
  const [compareMode, setCompareMode] = useState<'processed' | 'original'>('processed');
  const [outputPlaying, setOutputPlaying] = useState(false);
  const [outputTime, setOutputTime] = useState(0);
  const lastUrlRef = useRef<string | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const stemUrlsRef = useRef<string[]>([]);

  // Trim / Cut & Ringtone parameters
  const [trimMode, setTrimMode] = useState<'keep' | 'cut'>('keep');
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(15);
  const [fadeIn, setFadeIn] = useState(0.4);
  const [fadeOut, setFadeOut] = useState(0.8);
  const [trimGain, setTrimGain] = useState(1);
  const [trimFormat, setTrimFormat] = useState<'wav' | 'mp3' | 'm4a'>('wav');
  const [seamlessLoop, setSeamlessLoop] = useState(true);
  const [loopCrossfade, setLoopCrossfade] = useState(0.8);

  // Merge / Convert / Video-to-Audio
  const [crossfade, setCrossfade] = useState(1.2);
  const [outFormat, setOutFormat] = useState<AudioOutputFormat>('mp3');
  const [bitrate, setBitrate] = useState(128);
  const [sampleRate, setSampleRate] = useState(44100);
  const [channels, setChannels] = useState<1 | 2>(2);

  // Slowed + Reverb
  const [speed, setSpeed] = useState(0.84);
  const [reverbMix, setReverbMix] = useState(0.38);
  const [warmthHz, setWarmthHz] = useState(7500);

  // Boost / Reverse
  const [boostDb, setBoostDb] = useState(3);
  const [normalizePeak, setNormalizePeak] = useState(true);
  const [softLimit, setSoftLimit] = useState(true);
  const [reverseAudio, setReverseAudio] = useState(false);

  // Pro STFT Karaoke & Vocal state
  const [vocalMode, setVocalMode] = useState<'karaoke' | 'isolate' | 'enhance'>('karaoke');
  const [vocalAlgo, setVocalAlgo] = useState<'auto-stft' | 'mid-side' | 'formant-mono'>('auto-stft');
  const [vocalSuppress, setVocalSuppress] = useState(0.96);
  const [vocalPan, setVocalPan] = useState(0);
  const [focusSharpness, setFocusSharpness] = useState(3.2);
  const [keepBassHz, setKeepBassHz] = useState(140);
  const [vocalHighHz, setVocalHighHz] = useState(7500);
  const [guideVocal, setGuideVocal] = useState(0);
  const [stereoWidth, setStereoWidth] = useState(0.35);
  const [semitones, setSemitones] = useState(0);
  const [karaokeReverb, setKaraokeReverb] = useState(0.06);
  const [bassDb, setBassDb] = useState(2.5);
  const [clarityDb, setClarityDb] = useState(0.5);
  const [trebleDb, setTrebleDb] = useState(1.0);

  // 8D / 16D HRTF Binaural Spatial Audio state
  const [orbitHz, setOrbitHz] = useState(0.25);
  const [panDepth, setPanDepth] = useState(1.0);
  const [elevation, setElevation] = useState(0);
  const [spatialDist, setSpatialDist] = useState(2.1);
  const [spatialReverb, setSpatialReverb] = useState(0.18);
  const [spatialBassDb, setSpatialBassDb] = useState(3.0);

  // 10-Band Graphic EQ & Mastering state
  const [eqBands, setEqBands] = useState<number[]>([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const [eqWidth, setEqWidth] = useState(1.1);
  const [eqComp, setEqComp] = useState(true);
  const [eqCeiling, setEqCeiling] = useState(-0.5);

  // Noise Reducer state
  const [noiseUseSample, setNoiseUseSample] = useState(false);
  const [noiseStrength, setNoiseStrength] = useState(0.75);
  const [noiseFloorDb, setNoiseFloorDb] = useState(-24);
  const [rumbleCutHz, setRumbleCutHz] = useState(80);
  const [humNotchHz, setHumNotchHz] = useState<0 | 50 | 60>(0);
  const [deEsser, setDeEsser] = useState(0.3);
  const [voiceClarity, setVoiceClarity] = useState(2.0);

  // Pitch & Tempo (WSOLA)
  const [ptSemitones, setPtSemitones] = useState(2);
  const [ptTempo, setPtTempo] = useState(1.0);

  // Creative FX Rack
  const [fxDelayMs, setFxDelayMs] = useState(280);
  const [fxDelayFb, setFxDelayFb] = useState(0.42);
  const [fxDelayMix, setFxDelayMix] = useState(0.32);
  const [fxChorus, setFxChorus] = useState(0.35);
  const [fxTremoloHz, setFxTremoloHz] = useState(0);
  const [fxTremoloDepth, setFxTremoloDepth] = useState(0.5);
  const [fxLofi, setFxLofi] = useState(0);
  const [fxTone, setFxTone] = useState<'full' | 'radio' | 'telephone' | 'underwater'>('full');

  // Auto Silence Remover
  const [silThreshDb, setSilThreshDb] = useState(-36);
  const [silMinSec, setSilMinSec] = useState(0.4);
  const [silPadSec, setSilPadSec] = useState(0.06);

  // Stereo Utility
  const [stereoMode, setStereoMode] = useState<'stereo' | 'swap' | 'mono' | 'left-only' | 'right-only' | 'invert-phase'>('stereo');
  const [stereoBalance, setStereoBalance] = useState(0);

  const singleInputRef = useRef<HTMLInputElement | null>(null);
  const multiInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      for (const u of stemUrlsRef.current) URL.revokeObjectURL(u);
      for (const lane of lanesRef.current) URL.revokeObjectURL(lane.url);
      laneAudioRef.current?.pause();
    };
  }, []);

  // Derived stereo profile for honest Karaoke feedback
  const stereoProfile = useMemo(() => {
    if (!singleBuf) return null;
    const l = singleBuf.getChannelData(0);
    const r = singleBuf.numberOfChannels > 1 ? singleBuf.getChannelData(1) : null;
    return detectStereoProfile(l, r);
  }, [singleBuf]);

  // Derived silence regions (drawn directly in red over waveform!)
  const silenceRegions = useMemo(() => {
    if (activeTool !== 'silence-trim' || !singleBuf) return [];
    const chs: Float32Array[] = [];
    for (let c = 0; c < singleBuf.numberOfChannels; c++) chs.push(singleBuf.getChannelData(c));
    return detectSilences(chs, singleBuf.sampleRate, { thresholdDb: silThreshDb, minDurationSec: silMinSec });
  }, [activeTool, singleBuf, silThreshDb, silMinSec]);

  const stopClipPreview = () => {
    setPreviewingClip(false);
    sourceMediaRef.current?.pause();
  };

  const handleSourceTimeUpdate = () => {
    const el = sourceMediaRef.current;
    if (!el) return;
    setSourceTime(el.currentTime);
    if (previewingClip && el.currentTime >= trimEnd) {
      el.currentTime = trimStart;
    }
  };

  const seekSource = (sec: number) => {
    setSourceTime(sec);
    if (sourceMediaRef.current) {
      sourceMediaRef.current.currentTime = sec;
    }
  };

  const togglePreviewClip = () => {
    const el = sourceMediaRef.current;
    if (!el || !singleBuf) return;
    if (previewingClip && !el.paused) {
      stopClipPreview();
      return;
    }
    el.currentTime = Math.max(0, Math.min(trimStart, singleBuf.duration - 0.1));
    setPreviewingClip(true);
    void el.play().catch(() => setPreviewingClip(false));
  };

  const toggleLanePreview = (lane: MixLane) => {
    if (playingLaneId === lane.id) {
      laneAudioRef.current?.pause();
      setPlayingLaneId(null);
      return;
    }
    if (!laneAudioRef.current) {
      laneAudioRef.current = new Audio();
      laneAudioRef.current.onended = () => setPlayingLaneId(null);
    }
    laneAudioRef.current.pause();
    laneAudioRef.current.src = lane.url;
    setPlayingLaneId(lane.id);
    void laneAudioRef.current.play().catch(() => setPlayingLaneId(null));
  };

  const removeLane = (laneId: string) => {
    const match = lanes.find((l) => l.id === laneId);
    if (match) URL.revokeObjectURL(match.url);
    if (playingLaneId === laneId) {
      laneAudioRef.current?.pause();
      setPlayingLaneId(null);
    }
    setLanes((prev) => prev.filter((l) => l.id !== laneId));
  };

  const clearStems = () => {
    for (const u of stemUrlsRef.current) URL.revokeObjectURL(u);
    stemUrlsRef.current = [];
    setStems([]);
  };

  const publishResult = (
    blob: Blob,
    filename: string,
    durationSec: number,
    beforeBytes: number,
    note?: string,
  ) => {
    if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
    const url = URL.createObjectURL(blob);
    lastUrlRef.current = url;
    const toolTitle = AUDIO_TOOL_LIST.find((t) => t.id === activeTool)?.title ?? activeTool;
    setResult({ blob, url, filename, toolTitle, durationSec, beforeBytes, afterBytes: blob.size, note });
    setCompareMode('processed');
    setOutputTime(0);
    setOutputPlaying(false);
    pushToast({ kind: 'success', title: 'Audio processed locally!', description: filename });
  };

  const loadSingleFile = async (file: File) => {
    setError(null);
    setLoadingFile(true);
    stopClipPreview();
    setMetrics(null);
    clearStems();
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    const nextUrl = URL.createObjectURL(file);
    sourceUrlRef.current = nextUrl;
    setSourceUrl(nextUrl);
    setSourceTime(0);
    setSingleFile(file);
    try {
      if (activeTool === 'video-to-audio') {
        setSingleBuf(null);
        setSinglePeaks([]);
        try {
          const decoded = await decodeMediaFile(file);
          setSingleBuf(decoded);
          setSinglePeaks(extractBufferPeaks(decoded, 280));
          setTrimStart(0);
          setTrimEnd(Number(Math.max(0.5, decoded.duration).toFixed(2)));
        } catch {
          // Non-browser-native video codecs extract seamlessly via FFmpeg.wasm
        }
      } else {
        const decoded = await decodeMediaFile(file);
        setSingleBuf(decoded);
        setSinglePeaks(extractBufferPeaks(decoded, 320));
        setTrimStart(0);
        const defaultEnd =
          activeTool === 'ringtone' ? Math.min(30, decoded.duration) : decoded.duration;
        setTrimEnd(Number(Math.max(0.5, defaultEnd).toFixed(2)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decode this media file in the browser.');
      setSingleBuf(null);
      setSinglePeaks([]);
    } finally {
      setLoadingFile(false);
    }
  };

  const loadActiveStudioTrack = async () => {
    if (!activeTrack) return;
    const blob = await getTrackBlob(activeTrack.id);
    if (!blob) {
      setError('Could not load active track data. Select or upload a track first.');
      return;
    }
    const ext = activeTrack.metadata.format.toLowerCase() || 'wav';
    const file = new File([blob], activeTrack.metadata.originalFilename || `${activeTrack.name}.${ext}`, {
      type: activeTrack.metadata.mimeType || 'audio/wav',
    });
    if (activeTool === 'mix' || activeTool === 'merge') {
      await addLaneFiles([file]);
    } else {
      await loadSingleFile(file);
    }
  };

  const addLaneFiles = async (files: FileList | File[]) => {
    setError(null);
    setLoadingFile(true);
    try {
      const added: MixLane[] = [];
      for (const file of Array.from(files)) {
        if (lanes.length + added.length >= 6) break;
        const buf = await decodeMediaFile(file);
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          url: URL.createObjectURL(file),
          buffer: buf,
          peaks: extractBufferPeaks(buf, 110),
          volume: 0.9,
          pan: 0,
          delaySec: 0,
        });
      }
      setLanes((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decode one of the selected audio files.');
    } finally {
      setLoadingFile(false);
    }
  };

  const applyKaraokePreset = (preset: 'balanced' | 'ultra' | 'isolate' | 'bass-rich' | 'podcast') => {
    if (preset === 'balanced') {
      setVocalMode('karaoke'); setVocalAlgo('auto-stft'); setVocalSuppress(0.96); setVocalPan(0); setFocusSharpness(3.2); setKeepBassHz(140); setVocalHighHz(7500); setGuideVocal(0); setStereoWidth(0.35); setKaraokeReverb(0.06); setBassDb(2.5); setClarityDb(0.5); setTrebleDb(1.0);
    } else if (preset === 'ultra') {
      setVocalMode('karaoke'); setVocalAlgo('auto-stft'); setVocalSuppress(1.0); setVocalPan(0); setFocusSharpness(1.6); setKeepBassHz(120); setVocalHighHz(9500); setGuideVocal(0); setStereoWidth(0.5); setKaraokeReverb(0.08); setBassDb(3.5); setClarityDb(-1.5); setTrebleDb(1.5);
    } else if (preset === 'isolate') {
      setVocalMode('isolate'); setVocalAlgo('auto-stft'); setVocalSuppress(0.96); setVocalPan(0); setFocusSharpness(3.6); setKeepBassHz(150); setVocalHighHz(7200); setGuideVocal(0); setStereoWidth(0); setKaraokeReverb(0.04); setBassDb(-3); setClarityDb(3.5); setTrebleDb(1.5);
    } else if (preset === 'bass-rich') {
      setVocalMode('karaoke'); setVocalAlgo('auto-stft'); setVocalSuppress(0.94); setVocalPan(0); setFocusSharpness(2.8); setKeepBassHz(210); setVocalHighHz(7000); setGuideVocal(0); setStereoWidth(0.38); setKaraokeReverb(0.06); setBassDb(5.5); setClarityDb(0); setTrebleDb(1);
    } else {
      setVocalMode('enhance'); setVocalSuppress(0); setKaraokeReverb(0); setBassDb(-2.5); setClarityDb(4.5); setTrebleDb(2.5);
    }
  };

  const applySpatialPreset = (preset: '8d' | '16d' | 'club' | 'cinema') => {
    if (preset === '8d') { setOrbitHz(0.25); setPanDepth(1.0); setElevation(0); setSpatialDist(2.1); setSpatialReverb(0.18); setSpatialBassDb(3.0); }
    else if (preset === '16d') { setOrbitHz(0.28); setPanDepth(1.0); setElevation(0.75); setSpatialDist(1.9); setSpatialReverb(0.22); setSpatialBassDb(3.5); }
    else if (preset === 'club') { setOrbitHz(0.42); setPanDepth(1.0); setElevation(0.25); setSpatialDist(1.6); setSpatialReverb(0.14); setSpatialBassDb(4.5); }
    else { setOrbitHz(0.14); setPanDepth(0.95); setElevation(0.15); setSpatialDist(2.8); setSpatialReverb(0.28); setSpatialBassDb(2.0); }
  };

  const applyFxPreset = (preset: 'radio' | 'echo' | '8bit' | 'underwater' | 'tremolo') => {
    if (preset === 'radio') { setFxTone('radio'); setFxDelayMix(0); setFxChorus(0); setFxTremoloHz(0); setFxLofi(0.2); }
    else if (preset === 'echo') { setFxTone('full'); setFxDelayMs(340); setFxDelayFb(0.5); setFxDelayMix(0.42); setFxChorus(0.25); setFxTremoloHz(0); setFxLofi(0); }
    else if (preset === '8bit') { setFxTone('full'); setFxDelayMix(0); setFxChorus(0); setFxTremoloHz(0); setFxLofi(0.72); }
    else if (preset === 'underwater') { setFxTone('underwater'); setFxDelayMix(0.2); setFxChorus(0.45); setFxTremoloHz(0); setFxLofi(0); }
    else { setFxTone('full'); setFxDelayMix(0); setFxChorus(0.15); setFxTremoloHz(5.2); setFxTremoloDepth(0.8); setFxLofi(0); }
  };

  const getTargetBuffer = (): AudioBuffer => {
    if (!singleBuf) throw new Error('Load an audio file first.');
    if (useSelectionOnly && trimEnd - trimStart < singleBuf.duration - 0.2) {
      return sliceAudioBuffer(singleBuf, trimStart, trimEnd);
    }
    return singleBuf;
  };

  const handleRun = async () => {
    setError(null);
    setBusy(true);
    setProgressPct(10);
    setStatusMsg('Processing audio locally...');
    try {
      // Yield 1 tick so React paints spinner before synchronous STFT passes
      await new Promise((r) => setTimeout(r, 15));

      if (activeTool === 'trim') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const out =
          trimMode === 'cut'
            ? cutOutAudioRange(singleBuf, { startSec: trimStart, endSec: trimEnd, crossfadeMs: 40 })
            : trimAudioBuffer(singleBuf, { startSec: trimStart, endSec: trimEnd, fadeInSec: fadeIn, fadeOutSec: fadeOut, gain: trimGain });
        const wavBlob = encodeChannelsToWavBlob(out.channels, out.sampleRate, { bitDepth: 16 });
        const tag = trimMode === 'cut' ? 'cutout' : 'trimmed';
        if (trimFormat === 'wav') {
          publishResult(wavBlob, `${formatBaseName(singleFile.name)}_${tag}.wav`, out.durationSec, singleFile.size);
        } else {
          const enc = await convertOrExtractAudioWithFfmpeg({
            inputBlob: wavBlob, inputExt: 'wav', outputFormat: trimFormat,
            bitrateKbps: 192, sampleRate: out.sampleRate, channels: out.channels.length === 1 ? 1 : 2,
            onProgress: (p, s) => { setProgressPct(p); setStatusMsg(s); },
          });
          publishResult(enc.blob, `${formatBaseName(singleFile.name)}_${tag}.${enc.ext}`, out.durationSec, singleFile.size);
        }
      } else if (activeTool === 'ringtone') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const clip = createRingtoneClip(singleBuf, {
          startSec: trimStart, endSec: trimEnd, fadeInSec: fadeIn, fadeOutSec: fadeOut,
          seamlessLoop, loopCrossfadeSec: loopCrossfade,
        });
        const wavBlob = encodeChannelsToWavBlob(clip.channels, clip.sampleRate, { bitDepth: 16 });
        if (trimFormat === 'wav') {
          publishResult(wavBlob, `${formatBaseName(singleFile.name)}_ringtone.wav`, clip.durationSec, singleFile.size);
        } else {
          const enc = await convertOrExtractAudioWithFfmpeg({
            inputBlob: wavBlob, inputExt: 'wav', outputFormat: trimFormat,
            bitrateKbps: 192, sampleRate: clip.sampleRate, channels: clip.channels.length === 1 ? 1 : 2,
            onProgress: (p, s) => { setProgressPct(p); setStatusMsg(s); },
          });
          publishResult(enc.blob, `${formatBaseName(singleFile.name)}_ringtone.${enc.ext}`, clip.durationSec, singleFile.size);
        }
      } else if (activeTool === 'vocal-eq') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        setStatusMsg(vocalMode === 'isolate' ? 'Running STFT vocal isolation...' : 'Running STFT spectral karaoke DSP...');
        setProgressPct(35);
        await new Promise((r) => setTimeout(r, 15));
        const res = await processVocalAndBass(srcBuf, {
          mode: vocalMode, algorithm: vocalAlgo, vocalSuppress, vocalPan,
          keepBassHz, vocalHighHz, guideVocal, stereoWidth, focusSharpness,
          semitones, reverbMix: karaokeReverb, bassDb, clarityDb, trebleDb,
        });
        const wav = audioBufferToWavBlob(res.buffer, { bitDepth: 16 });
        const tag = vocalMode === 'isolate' ? 'vocals' : vocalMode === 'karaoke' ? 'karaoke' : 'enhanced';
        const note = res.usedFallback
          ? 'Source is mono / narrow stereo — applied spectral formant-band attenuation fallback.'
          : `STFT processed (${res.profile.label}). Switch A/B above to compare!`;
        publishResult(wav, `${formatBaseName(singleFile.name)}_${tag}.wav`, res.buffer.duration, singleFile.size, note);
      } else if (activeTool === 'spatial-8d') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        setStatusMsg('Rendering true binaural HRTF 3D head orbit...');
        const out = await transformSpatial8D(srcBuf, {
          orbitHz, panDepth, elevation, distance: spatialDist,
          reverbMix: spatialReverb, bassBoostDb: spatialBassDb,
        });
        const wav = audioBufferToWavBlob(out, { bitDepth: 16 });
        const tag = elevation > 0.25 ? '16d_hrtf' : '8d_hrtf';
        publishResult(wav, `${formatBaseName(singleFile.name)}_${tag}.wav`, out.duration, singleFile.size, 'Wear stereo headphones to hear the full 360° orbit.');
      } else if (activeTool === 'eq-master') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        setStatusMsg('Applying 10-band EQ & mastering limiter...');
        const out = await processTenBandEqMaster(srcBuf, { bandsDb: eqBands, stereoWidth: eqWidth, compress: eqComp, ceilingDb: eqCeiling });
        publishResult(audioBufferToWavBlob(out, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_mastered.wav`, out.duration, singleFile.size);
      } else if (activeTool === 'noise-reduce') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        setStatusMsg('Learning noise floor & running STFT spectral subtraction...');
        const out = await reduceNoiseClean(singleBuf, {
          strength: noiseStrength, noiseFloorDb, rumbleCutHz, humNotchHz, deEsser, voiceClarity,
          ...(noiseUseSample ? { noiseStartSec: trimStart, noiseEndSec: trimEnd } : {}),
        });
        publishResult(audioBufferToWavBlob(out, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_denoised.wav`, out.duration, singleFile.size);
      } else if (activeTool === 'pitch-tempo') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        setStatusMsg('Running granular overlap-add pitch/tempo shift...');
        const out = pitchAndTempoShift(srcBuf, { semitones: ptSemitones, tempo: ptTempo });
        publishResult(encodeChannelsToWavBlob(out.channels, out.sampleRate, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_p${ptSemitones}_t${Math.round(ptTempo * 100)}.wav`, out.durationSec, singleFile.size);
      } else if (activeTool === 'stem-splitter') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        clearStems();
        const srcBuf = getTargetBuffer();
        setStatusMsg('Splitting into 4 Linkwitz-Riley frequency stems...');
        const bands = await splitFrequencyBands(srcBuf);
        const built: StemOutput[] = bands.map((b) => {
          const blob = audioBufferToWavBlob(b.buffer, { bitDepth: 16 });
          const url = URL.createObjectURL(blob);
          stemUrlsRef.current.push(url);
          return {
            id: b.id, label: b.label, rangeLabel: b.rangeLabel, blob, url,
            filename: `${formatBaseName(singleFile.name)}_${b.id}.wav`,
          };
        });
        setStems(built);
        publishResult(built[2].blob, built[2].filename, srcBuf.duration, singleFile.size, 'All 4 frequency-band stems ready below — preview or download each stem!');
      } else if (activeTool === 'fx-studio') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        setStatusMsg('Rendering creative FX rack...');
        const out = await applyCreativeFxRack(srcBuf, {
          delayMs: fxDelayMs, delayFeedback: fxDelayFb, delayMix: fxDelayMix,
          chorusDepth: fxChorus, tremoloHz: fxTremoloHz, tremoloDepth: fxTremoloDepth,
          lofiCrush: fxLofi, toneMode: fxTone,
        });
        publishResult(audioBufferToWavBlob(out, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_fx.wav`, out.duration, singleFile.size);
      } else if (activeTool === 'silence-trim') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const chs: Float32Array[] = [];
        for (let c = 0; c < singleBuf.numberOfChannels; c++) chs.push(singleBuf.getChannelData(c));
        const res = removeSilences(chs, singleBuf.sampleRate, silenceRegions, silPadSec);
        publishResult(
          encodeChannelsToWavBlob(res.channels, res.sampleRate, { bitDepth: 16 }),
          `${formatBaseName(singleFile.name)}_no_silence.wav`,
          res.durationSec,
          singleFile.size,
          `Removed ${res.removedSec.toFixed(2)}s across ${silenceRegions.length} silent gap(s).`,
        );
      } else if (activeTool === 'bpm-key') {
        if (!singleBuf) throw new Error('Load an audio file first.');
        setStatusMsg('Computing FFT chromagram key, BPM & loudness...');
        setMetrics(analyzeAudioMetrics(singleBuf));
      } else if (activeTool === 'stereo-util') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        const out = processStereoUtility(srcBuf, { channelMode: stereoMode, balance: stereoBalance, fadeInSec: fadeIn, fadeOutSec: fadeOut });
        publishResult(encodeChannelsToWavBlob(out.channels, out.sampleRate, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_${stereoMode}.wav`, out.durationSec, singleFile.size);
      } else if (activeTool === 'mix') {
        if (lanes.length < 2) throw new Error('Add at least 2 audio tracks to mix.');
        const mixed = await mixAudioTracks(lanes);
        const totalIn = lanes.reduce((sum, l) => sum + l.file.size, 0);
        publishResult(audioBufferToWavBlob(mixed, { bitDepth: 16 }), `layamaya_mix_${lanes.length}tracks.wav`, mixed.duration, totalIn);
      } else if (activeTool === 'merge') {
        if (lanes.length < 2) throw new Error('Add at least 2 audio tracks to merge.');
        const merged = mergeAudioBuffers(lanes.map((l) => l.buffer), crossfade);
        const totalIn = lanes.reduce((sum, l) => sum + l.file.size, 0);
        publishResult(encodeChannelsToWavBlob(merged.channels, merged.sampleRate, { bitDepth: 16 }), `layamaya_merged_${lanes.length}tracks.wav`, merged.durationSec, totalIn);
      } else if (activeTool === 'video-to-audio') {
        if (!singleFile) throw new Error('Select a video file (MP4, WebM, MOV, MKV) first.');
        if (outFormat === 'wav' && singleBuf) {
          const srcBuf = getTargetBuffer();
          publishResult(audioBufferToWavBlob(srcBuf, { bitDepth: 16, mono: channels === 1 }), `${formatBaseName(singleFile.name)}_audio.wav`, srcBuf.duration, singleFile.size);
        } else {
          const res = await convertOrExtractAudioWithFfmpeg({
            inputBlob: singleFile, inputExt: getFileExtension(singleFile.name) || 'mp4',
            outputFormat: outFormat, bitrateKbps: bitrate, sampleRate, channels,
            ...(singleBuf && useSelectionOnly ? { trimStartSec: trimStart, trimEndSec: trimEnd } : {}),
            onProgress: (p, s) => { setProgressPct(p); setStatusMsg(s); },
          });
          publishResult(res.blob, `${formatBaseName(singleFile.name)}_audio.${res.ext}`, singleBuf?.duration ?? 0, singleFile.size);
        }
      } else if (activeTool === 'compress') {
        if (!singleFile) throw new Error('Load an audio file to compress or convert.');
        if (outFormat === 'wav' && singleBuf) {
          const srcBuf = getTargetBuffer();
          const resampled = await resampleAudioBuffer(srcBuf, sampleRate, channels === 1);
          publishResult(audioBufferToWavBlob(resampled, { bitDepth: 16, mono: channels === 1 }), `${formatBaseName(singleFile.name)}_${Math.round(sampleRate / 1000)}k.wav`, resampled.duration, singleFile.size);
        } else {
          const res = await convertOrExtractAudioWithFfmpeg({
            inputBlob: singleFile, inputExt: getFileExtension(singleFile.name) || 'mp3',
            outputFormat: outFormat, bitrateKbps: bitrate, sampleRate, channels,
            ...(singleBuf && useSelectionOnly ? { trimStartSec: trimStart, trimEndSec: trimEnd } : {}),
            onProgress: (p, s) => { setProgressPct(p); setStatusMsg(s); },
          });
          publishResult(res.blob, `${formatBaseName(singleFile.name)}_${bitrate}k.${res.ext}`, singleBuf?.duration ?? 0, singleFile.size);
        }
      } else if (activeTool === 'speed-reverb') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        const transformed = await transformSpeedAndReverb(srcBuf, { speed, reverbMix, warmthLowpassHz: warmthHz });
        const suffix = speed < 0.96 ? 'slowed_reverb' : speed > 1.04 ? 'sped_up' : 'reverb';
        publishResult(audioBufferToWavBlob(transformed, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_${suffix}.wav`, transformed.duration, singleFile.size);
      } else if (activeTool === 'boost') {
        if (!singleFile || !singleBuf) throw new Error('Load an audio file first.');
        const srcBuf = getTargetBuffer();
        const out = await boostNormalizeReverse(srcBuf, { gainDb: boostDb, normalizePeak, reverse: reverseAudio, compress: softLimit });
        publishResult(audioBufferToWavBlob(out, { bitDepth: 16 }), `${formatBaseName(singleFile.name)}_${reverseAudio ? 'reversed' : 'boosted'}.wav`, out.duration, singleFile.size);
      }
      setProgressPct(100);
      setStatusMsg('Done!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Processing failed.');
    } finally {
      setBusy(false);
    }
  };

  const sendResultToStudio = async () => {
    if (!result) return;
    const f = new File([result.blob], result.filename, { type: result.blob.type || 'audio/wav' });
    const res = await uploadAudioFiles([f]);
    if (res.added[0]) {
      updateProject((p) => ({ ...p, trackId: res.added[0].id }));
      pushToast({ kind: 'success', title: 'Sent to Studio Visualizer', description: result.filename });
      navigate('/studio');
    } else if (res.errors[0]) {
      pushToast({ kind: 'error', title: res.errors[0] });
    }
  };

  const isMulti = activeTool === 'mix' || activeTool === 'merge';
  const activeDef = AUDIO_TOOL_LIST.find((t) => t.id === activeTool)!;
  const savingsPct = result ? computeCompressionPercent(result.beforeBytes, result.afterBytes) : 0;

  const waveformMode: WaveformRangeMode =
    activeTool === 'trim'
      ? trimMode
      : activeTool === 'noise-reduce' && noiseUseSample
        ? 'noise'
        : activeTool === 'silence-trim' || activeTool === 'bpm-key'
          ? 'view'
          : 'keep';

  const supportsRangeSlice =
    !isMulti &&
    activeTool !== 'trim' &&
    activeTool !== 'ringtone' &&
    activeTool !== 'noise-reduce' &&
    activeTool !== 'silence-trim' &&
    activeTool !== 'bpm-key';

  const actionLabel =
    activeTool === 'bpm-key'
      ? 'Analyze BPM, Key & Loudness'
      : activeTool === 'stem-splitter'
        ? 'Split Into 4 Frequency Stems'
        : activeTool === 'silence-trim'
          ? `Remove ${silenceRegions.length} Silent Gap(s)`
          : activeTool === 'trim' && trimMode === 'cut'
            ? 'Delete Selected Middle & Export'
            : 'Process & Generate Audio';

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6 pb-24">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Audio Tools Suite</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {AUDIO_TOOL_LIST.length} local-first audio editing, visual cut, STFT karaoke, HRTF 8D/16D &amp; mastering tools — zero uploads.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate('/studio')}>
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" /> Open Visualizer Studio
          </Button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {AUDIO_TOOL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                category === cat
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
              )}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Tool selector grid */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {visibleTools.map((tool) => {
            const Icon = tool.icon;
            const active = tool.id === activeTool;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate text-[11px] font-semibold">{tool.title}</span>
              </button>
            );
          })}
        </div>

        {/* Active tool workspace */}
        <div className="grid gap-5 lg:grid-cols-[1.35fr_0.82fr]">
          {/* Left: Inputs, Visual Waveform Cut Editor & Controls */}
          <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">{activeDef.title}</h2>
                  <Badge variant="accent">{activeDef.badge}</Badge>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{activeDef.shortDesc}</p>
              </div>
              {activeTool !== 'video-to-audio' && activeTrack && (
                <Button size="xs" variant="outline" onClick={() => void loadActiveStudioTrack()}>
                  <Music className="h-3 w-3" /> Use Active Track
                </Button>
              )}
            </div>

            <input
              ref={singleInputRef}
              type="file"
              accept={activeTool === 'video-to-audio' ? 'video/*,.mp4,.webm,.mov,.mkv,.avi' : 'audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm'}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadSingleFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={multiInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void addLaneFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {!isMulti ? (
              <div className="space-y-2.5">
                <div
                  onClick={() => singleInputRef.current?.click()}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-elevated)]/50 px-4 py-3 hover:border-[var(--accent)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <Upload className="h-4 w-4 text-[var(--accent)]" />
                      <span className="truncate">
                        {singleFile ? singleFile.name : activeTool === 'video-to-audio' ? 'Select Video File (MP4, WebM, MOV, MKV)' : 'Select Audio File (MP3, WAV, M4A, FLAC, OGG)'}
                      </span>
                    </div>
                    {singleFile && (
                      <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                        {formatBytes(singleFile.size)}
                        {singleBuf ? ` · ${formatTime(singleBuf.duration, true)} · ${singleBuf.sampleRate} Hz · ${singleBuf.numberOfChannels}ch` : activeTool === 'video-to-audio' ? ' · Ready for FFmpeg audio extraction' : ''}
                      </div>
                    )}
                  </div>
                  <Button size="xs" variant="secondary">
                    {loadingFile ? <Loader2 className="h-3 w-3 animate-spin" /> : singleFile ? 'Change File' : 'Choose File'}
                  </Button>
                </div>

                {/* Live Source Player */}
                {sourceUrl && (
                  <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-2.5">
                    <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                      <span className="font-semibold uppercase tracking-wider">Source Preview (Original)</span>
                      <span className="font-mono tabular-nums">
                        {formatTime(sourceTime, true)} / {formatTime(singleBuf?.duration ?? 0, true)}
                      </span>
                    </div>
                    {activeTool === 'video-to-audio' ? (
                      <video
                        ref={sourceMediaRef as React.RefObject<HTMLVideoElement>}
                        controls
                        src={sourceUrl}
                        onTimeUpdate={handleSourceTimeUpdate}
                        onPlay={() => setSourcePlaying(true)}
                        onPause={() => { setSourcePlaying(false); setPreviewingClip(false); }}
                        className="max-h-48 w-full rounded bg-black"
                      />
                    ) : (
                      <audio
                        ref={sourceMediaRef as React.RefObject<HTMLAudioElement>}
                        controls
                        src={sourceUrl}
                        onTimeUpdate={handleSourceTimeUpdate}
                        onPlay={() => setSourcePlaying(true)}
                        onPause={() => { setSourcePlaying(false); setPreviewingClip(false); }}
                        className="h-9 w-full"
                      />
                    )}
                  </div>
                )}

                {/* Universal Visual Waveform Cut Editor on EVERY single-file tool! */}
                {singleBuf && singlePeaks.length > 0 && (
                  <div className="space-y-2">
                    <WaveformRangeEditor
                      peaks={singlePeaks}
                      durationSec={singleBuf.duration}
                      currentTimeSec={sourceTime}
                      startSec={trimStart}
                      endSec={trimEnd}
                      mode={waveformMode}
                      silenceRegions={silenceRegions}
                      isPreviewingSelection={previewingClip}
                      stereoLabel={activeTool === 'vocal-eq' ? stereoProfile?.label : undefined}
                      stereoOk={activeTool === 'vocal-eq' ? !stereoProfile?.isNearlyMono : true}
                      onChangeStart={setTrimStart}
                      onChangeEnd={setTrimEnd}
                      onChangeRange={(s, e) => { setTrimStart(s); setTrimEnd(e); }}
                      onSeek={seekSource}
                      onTogglePreviewSelection={togglePreviewClip}
                    />
                    {supportsRangeSlice && (
                      <SwitchRow
                        label="Apply effect only to dragged vertical-line selection"
                        checked={useSelectionOnly}
                        onChange={setUseSelectionOnly}
                      />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Tracks ({lanes.length} / 6)</span>
                  <Button size="xs" variant="secondary" disabled={loadingFile || lanes.length >= 6} onClick={() => multiInputRef.current?.click()}>
                    <Plus className="h-3 w-3" /> Add Audio Track(s)
                  </Button>
                </div>
                {lanes.length === 0 ? (
                  <div
                    onClick={() => multiInputRef.current?.click()}
                    className="cursor-pointer rounded-lg border border-dashed border-[var(--border-strong)] p-5 text-center text-xs text-[var(--text-muted)] hover:border-[var(--accent)]"
                  >
                    Add 2 or more audio files (or click &ldquo;Use Active Track&rdquo;) to {activeTool === 'mix' ? 'mix together' : 'merge end-to-end'}.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {lanes.map((lane, i) => {
                      const isPlaying = playingLaneId === lane.id;
                      return (
                        <div key={lane.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <button
                                type="button"
                                aria-label={isPlaying ? `Stop ${lane.file.name}` : `Play ${lane.file.name}`}
                                onClick={() => toggleLanePreview(lane)}
                                className={cn(
                                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full cursor-pointer',
                                  isPlaying ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-white',
                                )}
                              >
                                {isPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3 translate-x-[0.5px]" />}
                              </button>
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {i + 1}. {lane.file.name}
                                </div>
                                <div className="text-[10px] text-[var(--text-muted)]">
                                  {formatTime(lane.buffer.duration, true)} · {formatBytes(lane.file.size)}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${lane.file.name}`}
                              onClick={() => removeLane(lane.id)}
                              className="p-1 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <MiniLaneWaveform peaks={lane.peaks} color={i % 2 === 0 ? '#a78bfa' : '#22d3ee'} />
                          {activeTool === 'mix' && (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <SliderRow label="Vol" value={lane.volume} min={0} max={1.8} step={0.05} onChange={(volume) => setLanes((prev) => prev.map((l) => (l.id === lane.id ? { ...l, volume } : l)))} />
                              <SliderRow label="Pan" value={lane.pan} min={-1} max={1} step={0.05} onChange={(pan) => setLanes((prev) => prev.map((l) => (l.id === lane.id ? { ...l, pan } : l)))} />
                              <SliderRow label="Delay" value={lane.delaySec} min={0} max={60} step={0.25} unit="s" onChange={(delaySec) => setLanes((prev) => prev.map((l) => (l.id === lane.id ? { ...l, delaySec } : l)))} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tool-specific controls */}
            {activeTool === 'trim' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTrimMode('keep')}
                    className={cn('rounded py-1.5 font-semibold cursor-pointer', trimMode === 'keep' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]')}
                  >
                    Keep Selection (Trim)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrimMode('cut')}
                    className={cn('rounded py-1.5 font-semibold cursor-pointer', trimMode === 'cut' ? 'bg-red-500 text-white' : 'text-[var(--text-secondary)]')}
                  >
                    Cut Out Selection (Delete Middle)
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SliderRow label="Start Cut Line" value={trimStart} min={0} max={Math.max(1, (singleBuf?.duration ?? 60) - 0.2)} step={0.1} unit="s" onChange={(v) => setTrimStart(Math.min(v, trimEnd - 0.2))} />
                  <SliderRow label="End Cut Line" value={trimEnd} min={0.2} max={Math.max(1, singleBuf?.duration ?? 60)} step={0.1} unit="s" onChange={(v) => setTrimEnd(Math.max(v, trimStart + 0.2))} />
                  {trimMode === 'keep' && (
                    <>
                      <SliderRow label="Fade In" value={fadeIn} min={0} max={10} step={0.1} unit="s" onChange={setFadeIn} />
                      <SliderRow label="Fade Out" value={fadeOut} min={0} max={10} step={0.1} unit="s" onChange={setFadeOut} />
                      <SliderRow label="Volume Gain" value={trimGain} min={0.2} max={2} step={0.05} onChange={setTrimGain} />
                    </>
                  )}
                  <SelectRow<'wav' | 'mp3' | 'm4a'>
                    label="Output Format"
                    value={trimFormat}
                    options={[
                      { label: 'WAV (Instant Offline)', value: 'wav' },
                      { label: 'MP3 (FFmpeg · Smaller)', value: 'mp3' },
                      { label: 'M4A / AAC (FFmpeg)', value: 'm4a' },
                    ]}
                    onChange={setTrimFormat}
                  />
                </div>
              </div>
            )}

            {activeTool === 'vocal-eq' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => applyKaraokePreset('balanced')}>Balanced Karaoke</Button>
                  <Button size="xs" variant="outline" onClick={() => applyKaraokePreset('ultra')}>Ultra Vocal Cut</Button>
                  <Button size="xs" variant="outline" onClick={() => applyKaraokePreset('isolate')}>Isolate Vocal</Button>
                  <Button size="xs" variant="outline" onClick={() => applyKaraokePreset('bass-rich')}>Bass-Rich</Button>
                  <Button size="xs" variant="outline" onClick={() => applyKaraokePreset('podcast')}>Podcast Clean</Button>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[10px]">
                  {([
                    ['karaoke', 'Karaoke (Remove Vocal)'],
                    ['isolate', 'Isolate Vocal'],
                    ['enhance', 'Bass & Tone EQ'],
                  ] as const).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setVocalMode(m)}
                      className={cn(
                        'rounded py-1.5 font-semibold cursor-pointer',
                        vocalMode === m ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {vocalMode !== 'enhance' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SelectRow<'auto-stft' | 'mid-side' | 'formant-mono'>
                      label="DSP Algorithm"
                      value={vocalAlgo}
                      options={[
                        { label: 'STFT Spectral Pro (Best · Auto)', value: 'auto-stft' },
                        { label: 'Classic Mid/Side (L − R Fast)', value: 'mid-side' },
                        { label: 'Formant Vocal Dip (Mono-Safe)', value: 'formant-mono' },
                      ]}
                      onChange={setVocalAlgo}
                    />
                    <SliderRow label={vocalMode === 'isolate' ? 'Isolation Strength' : 'Vocal Removal Strength'} value={vocalSuppress} min={0} max={1} step={0.01} onChange={setVocalSuppress} />
                    <SliderRow label="Vocal Pan Offset (L↔R)" value={vocalPan} min={-0.6} max={0.6} step={0.02} tooltip="Adjust if lead vocals are slightly panned left or right instead of dead center." onChange={setVocalPan} />
                    <SliderRow label="Azimuth Focus Sharpness" value={focusSharpness} min={1} max={6} step={0.2} tooltip="Lower removes slightly wider/reverberant vocals; higher keeps more backing instruments." onChange={setFocusSharpness} />
                    <SliderRow label="Keep Bass Below" value={keepBassHz} min={60} max={280} step={10} unit=" Hz" onChange={setKeepBassHz} />
                    <SliderRow label="Upper Vocal Limit" value={vocalHighHz} min={4500} max={12000} step={250} unit=" Hz" onChange={setVocalHighHz} />
                    {vocalMode === 'karaoke' && (
                      <>
                        <SliderRow label="Guide Vocal Bleed" value={guideVocal} min={0} max={0.4} step={0.02} onChange={setGuideVocal} />
                        <SliderRow label="Stereo Widener" value={stereoWidth} min={0} max={1} step={0.05} onChange={setStereoWidth} />
                      </>
                    )}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <SliderRow label="Hall Reverb" value={karaokeReverb} min={0} max={0.4} step={0.02} onChange={setKaraokeReverb} />
                  <SliderRow label="Key Shift (semitones)" value={semitones} min={-4} max={4} step={1} unit=" st" onChange={setSemitones} />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <SliderRow label="Bass (120 Hz)" value={bassDb} min={-8} max={10} step={0.5} unit=" dB" onChange={setBassDb} />
                  <SliderRow label="Clarity (2.8 kHz)" value={clarityDb} min={-6} max={8} step={0.5} unit=" dB" onChange={setClarityDb} />
                  <SliderRow label="Air (9.5 kHz)" value={trebleDb} min={-6} max={8} step={0.5} unit=" dB" onChange={setTrebleDb} />
                </div>

                <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-[10px] text-[var(--text-secondary)]">
                  Uses 2048-pt STFT frequency-domain azimuth masking (up to −38 dB on centered vocals while protecting bass &amp; panned instruments). Pure mono tracks automatically fall back to spectral formant-band attenuation. Note: studio neural AI stem separation cannot run offline in lightweight JS.
                </p>
              </div>
            )}

            {activeTool === 'spatial-8d' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => applySpatialPreset('8d')}>8D Circle (4s)</Button>
                  <Button size="xs" variant="outline" onClick={() => applySpatialPreset('16d')}>16D Elevated Wave</Button>
                  <Button size="xs" variant="outline" onClick={() => applySpatialPreset('club')}>Fast Club Orbit</Button>
                  <Button size="xs" variant="outline" onClick={() => applySpatialPreset('cinema')}>Slow Cinema</Button>
                </div>
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <SpatialOrbitRadar
                    orbitHz={orbitHz}
                    panDepth={panDepth}
                    elevation={elevation}
                    currentTimeSec={compareMode === 'processed' && result ? outputTime : sourceTime}
                    isPlaying={compareMode === 'processed' ? outputPlaying : sourcePlaying}
                  />
                  <div className="flex-1 w-full space-y-2.5">
                    <div className="flex items-center gap-2 rounded-md border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-[10px] text-cyan-200">
                      <Headphones className="h-4 w-4 shrink-0" />
                      <span>True HRTF binaural orbit + rear-of-head pinna darkening. Put on stereo headphones!</span>
                    </div>
                    <SliderRow label="Orbit Speed" value={orbitHz} min={0.08} max={0.6} step={0.01} unit=" Hz" onChange={setOrbitHz} />
                    <SliderRow label="Pan Depth (L↔R)" value={panDepth} min={0.3} max={1.0} step={0.02} onChange={setPanDepth} />
                    <SliderRow label="3D Elevation Wave (16D)" value={elevation} min={0} max={1.0} step={0.05} onChange={setElevation} />
                    <div className="grid gap-2 sm:grid-cols-3">
                      <SliderRow label="Room Radius" value={spatialDist} min={1.4} max={4.0} step={0.1} unit="m" onChange={setSpatialDist} />
                      <SliderRow label="Reverb" value={spatialReverb} min={0} max={0.65} step={0.02} onChange={setSpatialReverb} />
                      <SliderRow label="Warm Bass" value={spatialBassDb} min={0} max={8} step={0.5} unit=" dB" onChange={setSpatialBassDb} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTool === 'eq-master' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {Object.keys(EQ_PRESETS).map((name) => (
                    <Button key={name} size="xs" variant="outline" onClick={() => setEqBands([...EQ_PRESETS[name]])}>{name}</Button>
                  ))}
                </div>
                <EqCurvePreview bandsDb={eqBands} />
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {EQ_BANDS_HZ.map((hz, idx) => (
                    <SliderRow
                      key={hz}
                      label={hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}
                      value={eqBands[idx]}
                      min={-12}
                      max={12}
                      step={0.5}
                      unit=" dB"
                      onChange={(v) => setEqBands((prev) => prev.map((b, i) => (i === idx ? v : b)))}
                    />
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <SliderRow label="Stereo Width" value={eqWidth} min={0} max={2} step={0.05} onChange={setEqWidth} />
                  <SliderRow label="Limiter Ceiling" value={eqCeiling} min={-4} max={0} step={0.1} unit=" dB" onChange={setEqCeiling} />
                  <div className="flex items-end"><SwitchRow label="Bus Compressor" checked={eqComp} onChange={setEqComp} /></div>
                </div>
              </div>
            )}

            {activeTool === 'noise-reduce' && (
              <div className="space-y-3">
                <SwitchRow
                  label="Sample noise profile from dragged amber cut lines on waveform"
                  checked={noiseUseSample}
                  onChange={setNoiseUseSample}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <SliderRow label="Denoise Strength" value={noiseStrength} min={0} max={1} step={0.02} onChange={setNoiseStrength} />
                  <SliderRow label="Noise Floor" value={noiseFloorDb} min={-40} max={-8} step={1} unit=" dB" onChange={setNoiseFloorDb} />
                  <SliderRow label="Rumble High-Pass Cut" value={rumbleCutHz} min={0} max={160} step={10} unit=" Hz" onChange={setRumbleCutHz} />
                  <SelectRow<0 | 50 | 60>
                    label="Mains Hum Notch"
                    value={humNotchHz}
                    options={[
                      { label: 'Off', value: 0 },
                      { label: '50 Hz + Harmonics (IN/EU)', value: 50 },
                      { label: '60 Hz + Harmonics (US)', value: 60 },
                    ]}
                    onChange={setHumNotchHz}
                  />
                  <SliderRow label="De-Esser (6.5 kHz)" value={deEsser} min={0} max={1} step={0.05} onChange={setDeEsser} />
                  <SliderRow label="Voice Clarity Lift" value={voiceClarity} min={0} max={6} step={0.5} unit=" dB" onChange={setVoiceClarity} />
                </div>
              </div>
            )}

            {activeTool === 'pitch-tempo' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => { setPtSemitones(-2); setPtTempo(1.0); }}>−2 st (Lower Key)</Button>
                  <Button size="xs" variant="outline" onClick={() => { setPtSemitones(2); setPtTempo(1.0); }}>+2 st (Higher Key)</Button>
                  <Button size="xs" variant="outline" onClick={() => { setPtSemitones(0); setPtTempo(0.75); }}>Practice 0.75×</Button>
                  <Button size="xs" variant="outline" onClick={() => { setPtSemitones(0); setPtTempo(1.25); }}>Speed 1.25×</Button>
                </div>
                <SliderRow label="Pitch Shift (Independent Key)" value={ptSemitones} min={-12} max={12} step={1} unit=" st" onChange={setPtSemitones} />
                <SliderRow label="Tempo Speed (Keeps Pitch!)" value={ptTempo} min={0.5} max={2.0} step={0.02} unit="×" onChange={setPtTempo} />
              </div>
            )}

            {activeTool === 'stem-splitter' && (
              <div className="space-y-2.5 text-xs text-[var(--text-secondary)]">
                <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                  Splits the audio using phase-coherent 4th-order Linkwitz-Riley crossovers into 4 playable stems: <strong>Sub &amp; Bass</strong> (20–200 Hz), <strong>Body &amp; Instruments</strong> (200 Hz–1 kHz), <strong>Lead / Vocal Range</strong> (1–4.5 kHz), and <strong>Air / Hats / Shimmer</strong> (4.5–20 kHz).
                </p>
                {stems.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {stems.map((s) => (
                      <div key={s.id} className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">{s.label}</div>
                            <div className="text-[10px] text-[var(--text-muted)]">{s.rangeLabel}</div>
                          </div>
                          <Button size="xs" variant="outline" onClick={() => triggerBlobDownload(s.blob, s.filename)}>
                            <Download className="h-3 w-3" /> WAV
                          </Button>
                        </div>
                        <audio controls src={s.url} className="h-8 w-full" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTool === 'fx-studio' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => applyFxPreset('echo')}>Dreamy Echo</Button>
                  <Button size="xs" variant="outline" onClick={() => applyFxPreset('radio')}>Radio Vintage</Button>
                  <Button size="xs" variant="outline" onClick={() => applyFxPreset('8bit')}>8-Bit Retro</Button>
                  <Button size="xs" variant="outline" onClick={() => applyFxPreset('underwater')}>Underwater</Button>
                  <Button size="xs" variant="outline" onClick={() => applyFxPreset('tremolo')}>Tremolo Pulse</Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectRow<'full' | 'radio' | 'telephone' | 'underwater'>
                    label="Tone Filter"
                    value={fxTone}
                    options={[
                      { label: 'Full Range', value: 'full' },
                      { label: 'Vintage Radio', value: 'radio' },
                      { label: 'Telephone Call', value: 'telephone' },
                      { label: 'Underwater Muffled', value: 'underwater' },
                    ]}
                    onChange={setFxTone}
                  />
                  <SliderRow label="Lo-Fi Bitcrusher" value={fxLofi} min={0} max={1} step={0.05} onChange={setFxLofi} />
                  <SliderRow label="Echo Delay Time" value={fxDelayMs} min={40} max={900} step={10} unit=" ms" onChange={setFxDelayMs} />
                  <SliderRow label="Echo Mix" value={fxDelayMix} min={0} max={0.85} step={0.02} onChange={setFxDelayMix} />
                  <SliderRow label="Echo Feedback" value={fxDelayFb} min={0} max={0.78} step={0.02} onChange={setFxDelayFb} />
                  <SliderRow label="Chorus Depth" value={fxChorus} min={0} max={1} step={0.05} onChange={setFxChorus} />
                  <SliderRow label="Tremolo Speed (0 = off)" value={fxTremoloHz} min={0} max={14} step={0.2} unit=" Hz" onChange={setFxTremoloHz} />
                  <SliderRow label="Tremolo Depth" value={fxTremoloDepth} min={0} max={1} step={0.05} onChange={setFxTremoloDepth} />
                </div>
              </div>
            )}

            {activeTool === 'silence-trim' && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <SliderRow label="Threshold" value={silThreshDb} min={-64} max={-12} step={1} unit=" dB" onChange={setSilThreshDb} />
                  <SliderRow label="Min Gap" value={silMinSec} min={0.15} max={3} step={0.05} unit="s" onChange={setSilMinSec} />
                  <SliderRow label="Keep Pad" value={silPadSec} min={0} max={0.3} step={0.01} unit="s" onChange={setSilPadSec} />
                </div>
                <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  Detected <strong className="text-red-300">{silenceRegions.length}</strong> silent gap(s) (highlighted red directly on the waveform above).
                </p>
              </div>
            )}

            {activeTool === 'bpm-key' && metrics && (
              <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">Track Analysis Report</span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const txt = `BPM: ${metrics.estimatedBpm} | Key: ${metrics.estimatedKey} | Peak: ${metrics.peakDb} dBFS | RMS: ${metrics.rmsDb} dBFS | Crest: ${metrics.crestDb} dB | Centroid: ${metrics.spectralCentroidHz} Hz | Stereo Corr: ${metrics.stereoCorrelation}`;
                      void navigator.clipboard?.writeText(txt);
                      pushToast({ kind: 'success', title: 'Analysis report copied!' });
                    }}
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-center">
                  <div className="rounded bg-[var(--bg-app)] p-2"><div className="text-[10px] text-[var(--text-muted)]">Est. BPM</div><div className="font-mono text-lg font-bold text-[var(--accent)]">{metrics.estimatedBpm}</div></div>
                  <div className="rounded bg-[var(--bg-app)] p-2"><div className="text-[10px] text-[var(--text-muted)]">Est. Key</div><div className="font-mono text-lg font-bold text-cyan-300">{metrics.estimatedKey}</div></div>
                  <div className="rounded bg-[var(--bg-app)] p-2"><div className="text-[10px] text-[var(--text-muted)]">Peak / RMS</div><div className="font-mono text-sm font-semibold">{metrics.peakDb} / {metrics.rmsDb} dB</div></div>
                  <div className="rounded bg-[var(--bg-app)] p-2"><div className="text-[10px] text-[var(--text-muted)]">Dynamic Crest</div><div className="font-mono text-sm font-semibold">{metrics.crestDb} dB</div></div>
                </div>
                <div className="space-y-1">
                  <div className="text-[10px] text-[var(--text-muted)]">12-Note Pitch Class Chromagram</div>
                  <div className="grid h-14 grid-cols-12 items-end gap-1 rounded bg-black/50 p-1.5">
                    {metrics.chroma.map((v, i) => (
                      <div key={KEY_LABELS[i]} className="flex h-full flex-col items-center justify-end gap-0.5">
                        <div style={{ height: `${Math.max(6, v * 85)}%` }} className="w-full rounded-sm bg-[var(--accent)]" />
                        <span className="font-mono text-[8px] text-[var(--text-muted)]">{KEY_LABELS[i]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTool === 'ringtone' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {[15, 30, 40, 60].map((sec) => (
                    <Button key={sec} size="xs" variant="outline" onClick={() => {
                      const dur = singleBuf?.duration ?? 60;
                      const s = Math.min(trimStart, Math.max(0, dur - sec));
                      setTrimStart(Number(s.toFixed(2)));
                      setTrimEnd(Number(Math.min(dur, s + sec).toFixed(2)));
                    }}>{sec}s Clip</Button>
                  ))}
                </div>
                <SwitchRow label="Seamless Loop Crossfade (Repeat-friendly)" checked={seamlessLoop} onChange={setSeamlessLoop} />
                {seamlessLoop ? (
                  <SliderRow label="Loop Crossfade Tail" value={loopCrossfade} min={0.1} max={3} step={0.1} unit="s" onChange={setLoopCrossfade} />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SliderRow label="Fade In" value={fadeIn} min={0} max={5} step={0.1} unit="s" onChange={setFadeIn} />
                    <SliderRow label="Fade Out" value={fadeOut} min={0} max={5} step={0.1} unit="s" onChange={setFadeOut} />
                  </div>
                )}
                <SelectRow<'wav' | 'mp3' | 'm4a'> label="Ringtone Format" value={trimFormat} options={[{ label: 'WAV (Instant)', value: 'wav' }, { label: 'MP3 (Android)', value: 'mp3' }, { label: 'M4A (iPhone-ready)', value: 'm4a' }]} onChange={setTrimFormat} />
              </div>
            )}

            {activeTool === 'merge' && <SliderRow label="Crossfade Overlap" value={crossfade} min={0} max={5} step={0.1} unit="s" onChange={setCrossfade} />}

            {(activeTool === 'video-to-audio' || activeTool === 'compress') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectRow<AudioOutputFormat> label="Output Format" value={outFormat} options={[{ label: 'MP3 (Universal)', value: 'mp3' }, { label: 'M4A / AAC', value: 'm4a' }, { label: 'OGG Vorbis', value: 'ogg' }, { label: 'Opus (Tiny)', value: 'opus' }, { label: 'WAV (Instant Lossless)', value: 'wav' }, { label: 'FLAC (Lossless)', value: 'flac' }]} onChange={setOutFormat} />
                <SelectRow<number> label="Bitrate" value={bitrate} options={[{ label: '64 kbps', value: 64 }, { label: '96 kbps', value: 96 }, { label: '128 kbps', value: 128 }, { label: '192 kbps', value: 192 }, { label: '256 kbps', value: 256 }, { label: '320 kbps', value: 320 }]} onChange={setBitrate} />
                <SelectRow<number> label="Sample Rate" value={sampleRate} options={[{ label: '22050 Hz', value: 22050 }, { label: '44100 Hz', value: 44100 }, { label: '48000 Hz', value: 48000 }]} onChange={setSampleRate} />
                <SelectRow<1 | 2> label="Channels" value={channels} options={[{ label: 'Stereo (2 ch)', value: 2 }, { label: 'Mono (1 ch)', value: 1 }]} onChange={setChannels} />
              </div>
            )}

            {activeTool === 'speed-reverb' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {[['Slowed + Reverb', 0.84, 0.42, 7200], ['Deep Slowed', 0.72, 0.56, 5200], ['Nightcore', 1.24, 0.12, 16000], ['Lo-fi Warm', 0.9, 0.25, 3600]].map(([label, sp, rv, hz]) => (
                    <Button key={String(label)} size="xs" variant="outline" onClick={() => { setSpeed(Number(sp)); setReverbMix(Number(rv)); setWarmthHz(Number(hz)); }}>{label}</Button>
                  ))}
                </div>
                <SliderRow label="Speed / Pitch" value={speed} min={0.5} max={1.8} step={0.01} unit="×" onChange={setSpeed} />
                <SliderRow label="Reverb Hall Mix" value={reverbMix} min={0} max={1} step={0.02} onChange={setReverbMix} />
                <SliderRow label="Warmth Low-Pass" value={warmthHz} min={1500} max={18000} step={250} unit=" Hz" onChange={setWarmthHz} />
              </div>
            )}

            {activeTool === 'boost' && (
              <div className="space-y-3">
                <SliderRow label="Volume Gain" value={boostDb} min={-6} max={12} step={0.5} unit=" dB" onChange={setBoostDb} />
                <SwitchRow label="Peak Normalize (−0.5 dBFS)" checked={normalizePeak} onChange={setNormalizePeak} />
                <SwitchRow label="Soft Limiter / Compressor" checked={softLimit} onChange={setSoftLimit} />
                <SwitchRow label="Reverse Audio" checked={reverseAudio} onChange={setReverseAudio} />
              </div>
            )}

            {activeTool === 'stereo-util' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectRow<'stereo' | 'swap' | 'mono' | 'left-only' | 'right-only' | 'invert-phase'>
                  label="Channel Operation"
                  value={stereoMode}
                  options={[
                    { label: 'Keep Stereo', value: 'stereo' },
                    { label: 'Swap Left ↔ Right', value: 'swap' },
                    { label: 'Mono Sum (L + R)', value: 'mono' },
                    { label: 'Left Channel Only', value: 'left-only' },
                    { label: 'Right Channel Only', value: 'right-only' },
                    { label: 'Invert Phase (180°)', value: 'invert-phase' },
                  ]}
                  onChange={setStereoMode}
                />
                <SliderRow label="L / R Balance" value={stereoBalance} min={-1} max={1} step={0.05} onChange={setStereoBalance} />
                <SliderRow label="Auto Fade In" value={fadeIn} min={0} max={10} step={0.1} unit="s" onChange={setFadeIn} />
                <SliderRow label="Auto Fade Out" value={fadeOut} min={0} max={10} step={0.1} unit="s" onChange={setFadeOut} />
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button variant="primary" size="md" className="w-full" disabled={busy || loadingFile} onClick={() => void handleRun()}>
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> {statusMsg || `Processing ${progressPct}%`}
                </>
              ) : (
                actionLabel
              )}
            </Button>

            {busy && (
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div style={{ width: `${Math.max(8, progressPct)}%` }} className="h-full bg-[var(--accent)] transition-all" />
              </div>
            )}
          </div>

          {/* Right: Output Preview & A/B Compare */}
          <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 h-fit lg:sticky lg:top-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Output Preview</h3>
                {result && result.toolTitle !== activeDef.title && (
                  <p className="text-[10px] text-[var(--text-muted)]">Last export from: {result.toolTitle}</p>
                )}
              </div>
              {result && sourceUrl && !isMulti && activeTool !== 'video-to-audio' && (
                <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[10px]">
                  <button type="button" onClick={() => setCompareMode('original')} className={cn('rounded px-2 py-0.5 font-semibold cursor-pointer', compareMode === 'original' ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]')}>A · Original</button>
                  <button type="button" onClick={() => setCompareMode('processed')} className={cn('rounded px-2 py-0.5 font-semibold cursor-pointer', compareMode === 'processed' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-muted)]')}>B · Processed</button>
                </div>
              )}
            </div>

            {result ? (
              <div className="space-y-3.5">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">Ready: {result.filename}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] opacity-90">
                    <span>Before: {formatBytes(result.beforeBytes)}</span>
                    <span>→</span>
                    <span>After: {formatBytes(result.afterBytes)}</span>
                    {result.durationSec > 0 && <span>· {formatTime(result.durationSec, true)}</span>}
                    {savingsPct > 0 && <Badge variant="success">−{savingsPct}% smaller</Badge>}
                  </div>
                  {result.note && <p className="mt-1.5 text-[10px] text-emerald-200/90">{result.note}</p>}
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    Listening to: {compareMode === 'original' ? 'Original Source (A)' : 'Processed Output (B)'}
                  </div>
                  <audio
                    key={compareMode === 'original' ? sourceUrl : result.url}
                    controls
                    src={compareMode === 'original' && sourceUrl ? sourceUrl : result.url}
                    onPlay={() => setOutputPlaying(true)}
                    onPause={() => setOutputPlaying(false)}
                    onTimeUpdate={(e) => setOutputTime((e.currentTarget as HTMLAudioElement).currentTime)}
                    className="w-full"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button variant="primary" size="md" onClick={() => triggerBlobDownload(result.blob, result.filename)}>
                    <Download className="h-4 w-4" /> Download
                  </Button>
                  <Button variant="outline" size="md" onClick={() => void sendResultToStudio()}>
                    <Sparkles className="h-4 w-4 text-[var(--accent)]" /> Visualize in Studio
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                <FileAudio className="mb-2 h-8 w-8 opacity-45" />
                <p>Upload a track, drag the <strong className="text-emerald-300">vertical</strong> <strong className="text-cyan-300">cut lines</strong> on the waveform, listen live, then click <strong className="text-[var(--text-secondary)]">Process</strong>.</p>
                <p className="mt-1.5 text-[10px]">All STFT, HRTF &amp; FFmpeg processing runs locally on your device.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
