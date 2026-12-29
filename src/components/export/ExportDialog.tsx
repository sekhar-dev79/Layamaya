import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Download,
  Film,
  Share2,
  X,
  CheckCircle2,
  AlertTriangle,
  Copy,
  RefreshCw,
} from 'lucide-react';
import {
  APP_CONFIG,
  ASPECT_RATIO_PRESETS,
  getRecommendedBitrateMbps,
} from '@/config/app';
import type {
  AudioCodecChoice,
  ExportConfig,
  ExportContainer,
  ExportMode,
  ExportProgress,
  ExportQualityPreset,
  ExportResult,
  VideoCodecChoice,
} from '@/types';
import { useEditorStore } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { runVideoExport } from '@/engines/export/exportEngine';
import { convertWithFfmpeg } from '@/engines/export/ffmpegConverter';
import type { CompositionMediaCache } from '@/engines/composition/compositor';
import {
  detectBrowserCapabilities,
  probeWebCodecsConfig,
} from '@/services/capabilities/browserCapabilities';
import {
  SOCIAL_SHARE_GUIDES,
  canShareExportFile,
  shareExportFile,
  triggerBlobDownload,
} from '@/services/sharing/shareService';
import {
  buildExportFilename,
  estimateExportBytes,
  formatBytes,
  formatDurationMs,
  formatTime,
} from '@/utils/format';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { getVisualizerById } from '@/visualizers/registry';
import { getThemeById } from '@/themes/visualizationThemes';
import { Badge, Button, SelectRow, SliderRow, SwitchRow } from '@/components/common/ui';

export function ExportDialog({ mediaCache }: { mediaCache: CompositionMediaCache | null }) {
  const open = useEditorStore((s) => s.exportDialogOpen);
  const setOpen = useEditorStore((s) => s.setExportDialogOpen);
  const pushToast = useEditorStore((s) => s.pushToast);

  const project = useProjectStore((s) => s.project);
  const updateProject = useProjectStore((s) => s.updateProject);
  const addExportHistory = useProjectStore((s) => s.addExportHistory);
  const tracks = useLibraryStore((s) => s.tracks);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const getTrackBlob = useLibraryStore((s) => s.getTrackBlob);
  const settings = useSettingsStore((s) => s.settings);

  const customTemplates = useProjectStore((s) => s.customTemplates);
  const activeTrack = tracks.find((t) => t.id === activeTrackId);
  const activeTplName =
    [...customTemplates, ...BUILTIN_TEMPLATES].find((t) => t.id === project.templateId)?.name ?? 'Custom Layout';
  const activeVizLayer = project.layers.find((l) => l.type === 'visualization');
  const activeStyleName =
    activeVizLayer && activeVizLayer.type === 'visualization'
      ? getVisualizerById(activeVizLayer.pluginId).name
      : 'None';
  const activeThemeName = getThemeById(project.themeId).name;
  const totalDur = Math.max(1, activeTrack?.metadata.durationSec || 24);
  const trimStart = Math.max(0, Math.min(totalDur - 0.2, project.timeline.trimStart || 0));
  const trimEnd = project.timeline.trimEnd > trimStart ? Math.min(totalDur, project.timeline.trimEnd) : totalDur;
  const exportDur = Math.max(0.2, trimEnd - trimStart);

  const [config, setConfig] = useState<ExportConfig>(project.exportConfig);
  const [codecStatus, setCodecStatus] = useState<{ checking: boolean; ok: boolean; label: string }>({
    checking: false,
    ok: true,
    label: 'Checking codec support...',
  });
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [remuxing, setRemuxing] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const caps = useMemo(() => detectBrowserCapabilities(), []);
  const aspectPreset = ASPECT_RATIO_PRESETS.find((a) => a.id === project.canvas.aspectRatioId) ?? ASPECT_RATIO_PRESETS[0];

  const wasOpenRef = useRef(false);
  // Sync fresh defaults and reset stale completed result whenever dialog opens
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened && !exporting) {
      setResult(null);
      setError(null);
      setProgress(null);
      const w = project.canvas.width;
      const h = project.canvas.height;
      const autoName = buildExportFilename(settings.defaultFilenamePattern, {
        trackName: activeTrack?.metadata.displayTitle || project.name,
        projectName: project.name,
        width: w,
        height: h,
        fps: project.exportConfig.fps,
      });
      setConfig({
        ...project.exportConfig,
        width: w,
        height: h,
        filename: autoName,
        videoBitrateMbps: getRecommendedBitrateMbps(w, h, project.exportConfig.fps),
      });
    }
  }, [open, exporting, project, activeTrack, settings.defaultFilenamePattern]);

  // Live probe WebCodecs support whenever key parameters change
  useEffect(() => {
    if (!open) return;
    if (config.container === 'png' || config.container === 'jpeg' || config.container === 'webp') {
      setCodecStatus({ checking: false, ok: true, label: `Native Canvas ${config.container.toUpperCase()} snapshot` });
      return;
    }
    let cancelled = false;
    setCodecStatus({ checking: true, ok: true, label: 'Checking codec support...' });
    void probeWebCodecsConfig({
      videoCodec: config.container === 'webm' && config.videoCodec === 'h264' ? 'vp9' : config.videoCodec,
      audioCodec: config.container === 'gif' ? 'none' : config.container === 'webm' && config.audioCodec === 'aac' ? 'opus' : config.audioCodec,
      width: config.width,
      height: config.height,
      fps: config.fps,
      videoBitrateBps: Math.round(config.videoBitrateMbps * 1_000_000),
      audioSampleRate: config.audioSampleRate,
      audioChannels: config.audioChannels,
      audioBitrateBps: config.audioBitrateKbps * 1000,
    }).then((res) => {
      if (cancelled) return;
      if (res.supported) {
        setCodecStatus({
          checking: false,
          ok: true,
          label: `Offline WebCodecs ready (${res.videoCodecString}${res.audioCodecString ? ` + ${res.audioCodecString}` : ''})`,
        });
      } else {
        setCodecStatus({
          checking: false,
          ok: false,
          label: `${res.reason ?? 'WebCodecs unsupported'} — will fall back to Real-Time MediaRecorder`,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, config.container, config.videoCodec, config.audioCodec, config.width, config.height, config.fps, config.videoBitrateMbps, config.audioSampleRate, config.audioChannels, config.audioBitrateKbps]);

  const applyQualityPreset = (preset: ExportQualityPreset) => {
    const rec = getRecommendedBitrateMbps(config.width, config.height, config.fps);
    const mult =
      preset === 'draft' ? 0.5 : preset === 'standard' ? 0.8 : preset === 'high' ? 1 : preset === 'very-high' ? 1.4 : preset === 'max' ? 1.9 : 1;
    setConfig((c) => ({ ...c, qualityPreset: preset, videoBitrateMbps: Number((rec * mult).toFixed(1)) }));
  };

  const estimatedBytes = estimateExportBytes(
    config.videoBitrateMbps,
    config.audioBitrateKbps,
    exportDur,
    config.container !== 'gif' && config.audioCodec !== 'none',
  );

  const handleStart = async () => {
    setError(null);
    setResult(null);
    setExporting(true);
    updateProject((p) => ({ ...p, exportConfig: config }));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let fileHandle: FileSystemFileHandle | null = null;
      const w = window as Window & {
        showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
      };
      // Stream directly to disk for QHD/4K (both landscape 3840x2160 and portrait 2160x3840!)
      const highResPixels = config.width * config.height;
      if (highResPixels >= 2560 * 1440 && config.container === 'mp4' && typeof w.showSaveFilePicker === 'function') {
        try {
          fileHandle = await w.showSaveFilePicker({
            suggestedName: `${config.filename}.mp4`,
            types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } }],
          });
        } catch {
          // User declined picker; proceed with in-memory mux
          fileHandle = null;
        }
      }

      const audioBlob = activeTrackId ? await getTrackBlob(activeTrackId) : null;
      const res = await runVideoExport({
        project,
        audioBlob,
        trackId: activeTrackId,
        trackMeta: {
          title: activeTrack?.metadata.displayTitle || project.name,
          artist: activeTrack?.metadata.artist || '',
          album: activeTrack?.metadata.album || '',
          duration: totalDur,
        },
        media: mediaCache ?? { artwork: null, images: new Map(), videos: new Map() },
        config,
        reducedMotion: settings.reducedMotion,
        disableFlashing: settings.disableFlashingEffects,
        fftSize: settings.fftSize,
        signal: controller.signal,
        onProgress: setProgress,
        fileHandle,
      });

      setResult(res);
      await addExportHistory({
        id: res.id,
        projectId: res.projectId,
        projectName: res.projectName,
        filename: res.filename,
        container: res.container,
        mimeType: res.mimeType,
        modeUsed: res.modeUsed,
        width: res.width,
        height: res.height,
        fps: res.fps,
        durationSec: res.durationSec,
        sizeBytes: res.sizeBytes,
        createdAt: res.createdAt,
      });
      pushToast({ kind: 'success', title: 'Export complete', description: `${res.filename} (${formatBytes(res.sizeBytes)})` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      setError(msg);
      if (msg !== 'Export cancelled.') {
        pushToast({ kind: 'error', title: 'Export failed', description: msg });
      }
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const canShare = result?.blob ? canShareExportFile(result.blob, result.filename, result.mimeType) : { canShareFile: false };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!exporting) setOpen(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Film className="h-4 w-4 text-[var(--accent)]" />
              <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">
                Export Composition
              </Dialog.Title>
              <Badge variant="accent">{config.width}×{config.height}</Badge>
            </div>
            <Dialog.Close disabled={exporting} asChild>
              <button
                type="button"
                aria-label="Close export dialog"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {!result && (
              <>
                {/* Active composition recipe summary */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 px-3 py-2 text-[11px]">
                  <span className="text-[var(--text-muted)]">Exporting:</span>
                  <Badge>{activeTplName}</Badge>
                  <span className="text-[var(--text-muted)]">·</span>
                  <Badge variant="accent">{activeStyleName}</Badge>
                  <span className="text-[var(--text-muted)]">·</span>
                  <Badge>{activeThemeName}</Badge>
                </div>

                {/* Codec / Capability banner */}
                <div
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                    codecStatus.ok
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  {codecStatus.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div>{codecStatus.label}</div>
                    <div className="mt-0.5 text-[10px] opacity-80">
                      Range: {formatTime(trimStart)} – {formatTime(trimEnd)} ({formatTime(exportDur)}) · Est. size:{' '}
                      <strong className="font-mono">{formatBytes(estimatedBytes)}</strong> (approximate)
                    </div>
                    {!codecStatus.ok && (
                      <div className="mt-0.5 text-[10px] opacity-90">
                        {typeof window !== 'undefined' && !window.isSecureContext
                          ? 'Using Live Recording Mode because this page is opened over HTTP LAN. For fastest standard MP4 export, open via HTTPS (e.g. Vercel) or localhost. Keep this screen open until recording completes.'
                          : 'Keep this tab open and screen awake while real-time recording runs.'}
                      </div>
                    )}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Output Filename</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={config.filename}
                      onChange={(e) => setConfig({ ...config, filename: e.target.value })}
                      className="flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs font-mono"
                    />
                    <span className="text-xs font-mono text-[var(--text-muted)]">.{config.container}</span>
                  </div>
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <SelectRow<ExportContainer>
                    label="Container / Format"
                    value={config.container}
                    options={[
                      { label: 'MP4 (Best Social Compatibility)', value: 'mp4' },
                      { label: 'WebM (VP9/VP8 + Opus)', value: 'webm' },
                      { label: 'MOV (via optional FFmpeg.wasm)', value: 'mov' },
                      { label: 'GIF Animation (Silent — No Audio)', value: 'gif' },
                      { label: 'PNG Snapshot (Current Frame)', value: 'png' },
                      { label: 'JPEG Snapshot', value: 'jpeg' },
                      { label: 'WebP Snapshot', value: 'webp' },
                    ]}
                    onChange={(container) => setConfig({ ...config, container })}
                  />

                  <SelectRow
                    label="Resolution"
                    value={`${config.width}x${config.height}`}
                    options={[
                      ...aspectPreset.resolutions.map((r) => ({
                        label: `${r.label} (${r.width}×${r.height})`,
                        value: `${r.width}x${r.height}`,
                      })),
                      { label: `Canvas (${project.canvas.width}×${project.canvas.height})`, value: `${project.canvas.width}x${project.canvas.height}` },
                    ]}
                    onChange={(val) => {
                      const [w, h] = val.split('x').map(Number);
                      if (w && h) {
                        setConfig((prev) => ({
                          ...prev,
                          width: w,
                          height: h,
                          filename: prev.filename.replace(/\d+x\d+/, `${w}x${h}`),
                          videoBitrateMbps: getRecommendedBitrateMbps(w, h, prev.fps),
                        }));
                      }
                    }}
                  />

                  <SelectRow<VideoCodecChoice>
                    label="Video Codec"
                    value={config.videoCodec}
                    options={[
                      { label: 'H.264 (AVC)', value: 'h264' },
                      { label: 'VP9', value: 'vp9' },
                      { label: 'VP8', value: 'vp8' },
                      { label: 'AV1 (where supported)', value: 'av1' },
                    ]}
                    onChange={(videoCodec) => setConfig({ ...config, videoCodec })}
                  />

                  <SelectRow<24 | 25 | 30 | 50 | 60>
                    label="Frame Rate (FPS)"
                    value={config.fps}
                    options={APP_CONFIG.fpsOptions.map((f) => ({ label: `${f} FPS`, value: f }))}
                    onChange={(fps) => setConfig({ ...config, fps, videoBitrateMbps: getRecommendedBitrateMbps(config.width, config.height, fps) })}
                  />

                  <SelectRow<ExportQualityPreset>
                    label="Quality Preset"
                    value={config.qualityPreset}
                    options={[
                      { label: 'Draft', value: 'draft' },
                      { label: 'Standard', value: 'standard' },
                      { label: 'High', value: 'high' },
                      { label: 'Very High', value: 'very-high' },
                      { label: 'Maximum Supported', value: 'max' },
                      { label: 'Custom Bitrate', value: 'custom' },
                    ]}
                    onChange={applyQualityPreset}
                  />

                  <SelectRow<ExportMode>
                    label="Export Mode"
                    value={config.mode}
                    options={[
                      { label: 'Auto (Offline WebCodecs preferred)', value: 'auto' },
                      { label: 'Offline Frame-by-Frame (WebCodecs)', value: 'webcodecs-offline' },
                      { label: 'Real-Time Recording (MediaRecorder)', value: 'mediarecorder-realtime' },
                    ]}
                    onChange={(mode) => setConfig({ ...config, mode })}
                  />

                  <SelectRow<AudioCodecChoice>
                    label="Audio Codec"
                    value={config.container === 'gif' ? 'none' : config.audioCodec}
                    options={[
                      { label: 'AAC (Best MP4 support)', value: 'aac' },
                      { label: 'Opus (Best WebM support)', value: 'opus' },
                      { label: 'No Audio (Silent)', value: 'none' },
                    ]}
                    onChange={(audioCodec) => setConfig({ ...config, audioCodec })}
                  />

                  <SelectRow<96 | 128 | 192 | 256 | 320>
                    label="Audio Bitrate"
                    value={config.audioBitrateKbps}
                    options={APP_CONFIG.audioBitratesKbps.map((b) => ({ label: `${b} kbps`, value: b }))}
                    onChange={(audioBitrateKbps) => setConfig({ ...config, audioBitrateKbps })}
                  />
                </div>

                {config.container !== 'png' && config.container !== 'jpeg' && config.container !== 'webp' && (
                  <SliderRow
                    label="Video Bitrate"
                    value={config.videoBitrateMbps}
                    min={1}
                    max={80}
                    step={0.5}
                    unit="Mbps"
                    defaultValue={getRecommendedBitrateMbps(config.width, config.height, config.fps)}
                    onChange={(videoBitrateMbps) => setConfig({ ...config, videoBitrateMbps, qualityPreset: 'custom' })}
                  />
                )}

                {config.container === 'gif' && (
                  <div className="rounded border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                    GIF does not support audio tracks. Conversion runs locally via lazy-loaded FFmpeg.wasm (best for short clips under 15s).
                  </div>
                )}

                {config.container === 'webm' && (
                  <SwitchRow
                    label="Transparent Background (Alpha)"
                    description="Only available on VP9/VP8 WebM where supported by your encoder."
                    checked={config.transparentBackground}
                    onChange={(transparentBackground) => setConfig({ ...config, transparentBackground })}
                  />
                )}

                {config.width * config.height >= 2160 * 2160 * 1.1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                    <span>
                      <strong>4K / High-Res tip:</strong> Uses tight frame-queue backpressure.{' '}
                      {caps.fileSystemAccess
                        ? 'When prompted, pick a save file to stream directly to disk and prevent out-of-memory errors.'
                        : 'Your browser cannot stream directly to disk — keep clips short or use 1080p for guaranteed stability.'}
                    </span>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        const fallback =
                          aspectPreset.resolutions.find((r) => Math.max(r.width, r.height) === 1920) ??
                          aspectPreset.resolutions.find((r) => Math.max(r.width, r.height) <= 1920) ??
                          aspectPreset.resolutions[0];
                        if (fallback) {
                          setConfig((prev) => ({
                            ...prev,
                            width: fallback.width,
                            height: fallback.height,
                            filename: prev.filename.replace(/\d+x\d+/, `${fallback.width}x${fallback.height}`),
                            videoBitrateMbps: getRecommendedBitrateMbps(fallback.width, fallback.height, prev.fps),
                          }));
                        }
                      }}
                    >
                      Use {aspectPreset.resolutions.some((r) => Math.max(r.width, r.height) === 1920) ? '1080p' : 'Safer Res'}
                    </Button>
                  </div>
                )}

                {exporting && progress && (
                  <div className="space-y-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">{progress.message}</span>
                      <span className="font-mono text-[var(--accent)]">{Math.round(progress.progress * 100)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-150"
                        style={{ width: `${Math.round(progress.progress * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                      <span>
                        Frames: {progress.framesRendered} / {progress.totalFrames}
                      </span>
                      <span>
                        Elapsed: {formatDurationMs(progress.elapsedMs)}
                        {progress.etaMs ? ` · ETA: ${formatDurationMs(progress.etaMs)}` : ''}
                      </span>
                    </div>
                  </div>
                )}

                {error && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                    {error}
                  </div>
                )}
              </>
            )}

            {/* Post-export preview & actions */}
            {result && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Valid output verified: <strong>{result.filename}</strong> ({formatBytes(result.sizeBytes)} · {result.width}×{result.height} · {result.modeUsed})
                  </span>
                </div>

                {result.objectUrl && (
                  <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-black">
                    {result.mimeType.startsWith('video/') ? (
                      <video src={result.objectUrl} controls className="mx-auto max-h-72 w-full" />
                    ) : (
                      <img src={result.objectUrl} alt="Export preview" className="mx-auto max-h-72 object-contain" />
                    )}
                  </div>
                )}

                {result.modeUsed === 'mediarecorder-realtime' && result.container === 'mp4' && result.blob && (
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 space-y-2">
                    <div>
                      <strong>Phone gallery note:</strong> Real-time MP4 recording saves fragmented MP4 (duration header patched automatically). If your phone gallery or WhatsApp still shows only a few seconds, tap below to losslessly convert it to a standard universal MP4.
                    </div>
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={remuxing}
                      onClick={async () => {
                        if (!result.blob) return;
                        setRemuxing(true);
                        const ctrl = new AbortController();
                        try {
                          const conv = await convertWithFfmpeg({
                            inputBlob: result.blob,
                            inputExt: 'mp4',
                            outputContainer: 'mp4',
                            durationSec: result.durationSec,
                            streamCopy: true,
                            signal: ctrl.signal,
                            onProgress: (p) => setProgress(p),
                          });
                          if (result.objectUrl) URL.revokeObjectURL(result.objectUrl);
                          setResult({
                            ...result,
                            modeUsed: 'ffmpeg-convert',
                            sizeBytes: conv.blob.size,
                            blob: conv.blob,
                            objectUrl: URL.createObjectURL(conv.blob),
                          });
                          pushToast({ kind: 'success', title: 'Standard MP4 ready', description: 'Remuxed with faststart for all mobile players.' });
                        } catch (err) {
                          pushToast({
                            kind: 'error',
                            title: 'Remux failed',
                            description: err instanceof Error ? err.message : 'Internet is required once to load FFmpeg.wasm.',
                          });
                        } finally {
                          setRemuxing(false);
                        }
                      }}
                    >
                      {remuxing ? 'Remuxing MP4...' : 'Fix Phone Compatibility (Fast Remux)'}
                    </Button>
                    {remuxing && progress && (
                      <div className="text-[10px] text-amber-100/90">
                        {progress.message} ({Math.round(progress.progress * 100)}%)
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    onClick={() => result.blob && triggerBlobDownload(result.blob, result.filename)}
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                  {canShare.canShareFile && result.blob && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void shareExportFile(
                          result.blob!,
                          result.filename,
                          result.mimeType,
                          project.name,
                          `Made with ${APP_CONFIG.name}`,
                        )
                      }
                    >
                      <Share2 className="h-3.5 w-3.5" /> Share via Device
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      const caption = `${activeTrack?.metadata.displayTitle || project.name}${activeTrack?.metadata.artist ? ` — ${activeTrack.metadata.artist}` : ''} #visualizer #music`;
                      void navigator.clipboard?.writeText(caption);
                      pushToast({ kind: 'success', title: 'Caption copied to clipboard' });
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy Caption
                  </Button>
                  <Button variant="ghost" onClick={() => setResult(null)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Export Again
                  </Button>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                    Sharing to Social Platforms
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {SOCIAL_SHARE_GUIDES.slice(0, 4).map((g) => (
                      <div key={g.id} className="text-[10px] text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-primary)]">{g.name}</strong> ({g.aspect}): {g.steps}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
            {exporting ? (
              <Button variant="danger" onClick={() => abortRef.current?.abort()}>
                Cancel Export
              </Button>
            ) : result ? (
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Return to Editor
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => void handleStart()}>
                  <Download className="h-3.5 w-3.5" /> Start Export
                </Button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
