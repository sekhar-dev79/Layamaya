import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, ChevronDown, Copy, Download, Film, Globe, Image as ImageIcon, Repeat, Share2, X, type LucideIcon } from 'lucide-react';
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
import { playbackEngine } from '@/engines/playback/playbackEngine';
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
import { getVisualizerById } from '@/visualizers/registry';
import { getThemeById } from '@/themes/visualizationThemes';
import { Button, SelectRow, SliderRow, SwitchRow, cn } from '@/components/common/ui';

const KINDS: Array<{ value: ExportContainer; title: string; note: string; icon: LucideIcon }> = [
  { value: 'mp4', title: 'MP4', note: 'For all apps', icon: Film },
  { value: 'webm', title: 'WebM', note: 'For websites', icon: Globe },
  { value: 'gif', title: 'GIF', note: 'Short, no sound', icon: Repeat },
  { value: 'png', title: 'Picture', note: 'This moment', icon: ImageIcon },
];

/** 1080p, 4K and so on, by the shorter side */
function shortSize(width: number, height: number): string {
  const side = Math.min(width, height);
  return side >= 2160 ? '4K' : `${side}p`;
}

function Segments<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: Array<{ value: T; label: string; note?: string }>; onChange: (value: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">{legend}</legend>
      <div className="flex gap-1 rounded-xl bg-[var(--bg-input)] p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-10 min-w-0 flex-1 cursor-pointer rounded-lg px-1.5 py-1.5 text-[13px] font-medium transition-colors',
              value === o.value ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <span className="block truncate">{o.label}</span>
            {o.note && <span className="block truncate text-[11px] font-normal text-[var(--text-muted)] tabular-nums max-sm:hidden">{o.note}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Note({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-elevated)] px-4 py-3 text-[13px] text-[var(--text-secondary)]">
      <div className="min-w-0 flex-1 basis-56">{children}</div>
      {action}
    </div>
  );
}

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

  const activeTrack = tracks.find((t) => t.id === activeTrackId);
  const activeVizLayer = project.layers.find((l) => l.type === 'visualization');
  const activeStyleName =
    activeVizLayer && activeVizLayer.type === 'visualization'
      ? getVisualizerById(activeVizLayer.pluginId).name
      : 'Picture and text';
  const activeThemeName = getThemeById(project.themeId).name;
  const totalDur = Math.max(1, activeTrack?.metadata.durationSec || 24);
  const trimStart = Math.max(0, Math.min(totalDur - 0.2, project.timeline.trimStart || 0));
  const trimEnd = project.timeline.trimEnd > trimStart ? Math.min(totalDur, project.timeline.trimEnd) : totalDur;
  const exportDur = Math.max(0.2, trimEnd - trimStart);

  const [config, setConfig] = useState<ExportConfig>(project.exportConfig);
  const [codecStatus, setCodecStatus] = useState<{ checking: boolean; ok: boolean; label: string }>({
    checking: false,
    ok: true,
    label: '',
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
      setCodecStatus({ checking: false, ok: true, label: '' });
      return;
    }
    let cancelled = false;
    setCodecStatus({ checking: true, ok: true, label: '' });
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
          label: [res.videoCodecString, res.audioCodecString].filter(Boolean).join(' and '),
        });
      } else {
        setCodecStatus({
          checking: false,
          ok: false,
          label: res.reason ?? '',
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, config.container, config.videoCodec, config.audioCodec, config.width, config.height, config.fps, config.videoBitrateMbps, config.audioSampleRate, config.audioChannels, config.audioBitrateKbps]);

  // Leaving the page would throw the unfinished video away
  useEffect(() => {
    if (!exporting) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [exporting]);

  // A finished video can be hundreds of megabytes: let go of it once it is no longer shown
  const resultUrl = result?.objectUrl;
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const isPicture = config.container === 'png' || config.container === 'jpeg' || config.container === 'webp';
  const setSize = (w: number, h: number) =>
    setConfig((prev) => ({
      ...prev,
      width: w,
      height: h,
      filename: prev.filename.replace(/\d+x\d+/, `${w}x${h}`),
      videoBitrateMbps: getRecommendedBitrateMbps(w, h, prev.fps),
    }));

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
    playbackEngine.pause();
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
        stillTime: playbackEngine.getExactTime(),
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      if (msg !== 'Export cancelled.') setError(msg);
    } finally {
      setExporting(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const canShare = result?.blob ? canShareExportFile(result.blob, result.filename, result.mimeType) : { canShareFile: false };

  const sizes = [
    ...aspectPreset.resolutions,
    ...(aspectPreset.resolutions.some((r) => r.width === project.canvas.width && r.height === project.canvas.height)
      ? []
      : [{ label: 'As in the project', width: project.canvas.width, height: project.canvas.height }]),
  ];
  const big = config.width * config.height >= 2160 * 2160 * 1.1;
  const middle = aspectPreset.resolutions.filter((r) => Math.max(r.width, r.height) <= 1920).at(-1);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!exporting) setOpen(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          onInteractOutside={(e) => exporting && e.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl focus:outline-none sm:top-1/2 sm:bottom-auto sm:max-h-[90dvh] sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-xl font-semibold">{result ? (isPicture ? 'Your picture is ready' : 'Your video is ready') : 'Export'}</Dialog.Title>
              <p className="mt-0.5 truncate text-[13px] text-[var(--text-secondary)]">
                {result
                  ? `${result.filename}, ${formatBytes(result.sizeBytes)}`
                  : `${activeStyleName} in ${activeThemeName}, ${isPicture ? `at ${formatTime(playbackEngine.getExactTime())}` : `${formatTime(trimStart)} to ${formatTime(trimEnd)}`}`}
              </p>
            </div>
            <Dialog.Close disabled={exporting} asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 pt-1 pb-5">
            {!result && !exporting && (
              <>
                <fieldset>
                  <legend className="mb-2 text-[13px] font-medium">What do you need?</legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {KINDS.map(({ value, title, note, icon: Icon }) => {
                      const active = config.container === value || (value === 'png' && isPicture);
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setConfig({ ...config, container: value })}
                          className={cn(
                            'flex min-h-20 cursor-pointer flex-col items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors',
                            active ? 'border-[var(--accent)] bg-[var(--accent)]/12' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
                          )}
                        >
                          <Icon className={cn('h-5 w-5', active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]')} />
                          <span>
                            <span className="block text-sm font-semibold">{title}</span>
                            <span className="block text-xs text-[var(--text-secondary)]">{note}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <Segments
                  legend="Size"
                  value={`${config.width}x${config.height}`}
                  options={sizes.map((r) => ({ value: `${r.width}x${r.height}`, label: shortSize(r.width, r.height), note: `${r.width}×${r.height}` }))}
                  onChange={(val) => {
                    const [w, h] = val.split('x').map(Number);
                    if (w && h) setSize(w, h);
                  }}
                />

                {!isPicture && (
                  <Segments<ExportQualityPreset>
                    legend="Quality"
                    value={config.qualityPreset}
                    options={[
                      { label: 'Draft', value: 'draft' },
                      { label: 'Normal', value: 'standard' },
                      { label: 'High', value: 'high' },
                      { label: 'Higher', value: 'very-high' },
                      { label: 'Best', value: 'max' },
                    ]}
                    onChange={applyQualityPreset}
                  />
                )}

                <label className="block">
                  <span className="mb-2 block text-[13px] font-medium">File name</span>
                  <span className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] pr-3 focus-within:border-[var(--accent)]">
                    <input
                      type="text"
                      value={config.filename}
                      onChange={(e) => setConfig({ ...config, filename: e.target.value })}
                      className="h-11 min-w-0 flex-1 bg-transparent px-3 text-sm !outline-none"
                    />
                    <span className="text-sm text-[var(--text-muted)]">.{config.container}</span>
                  </span>
                </label>

                <details className="group border-t border-[var(--border-subtle)]">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[13px] font-medium [&::-webkit-details-marker]:hidden">
                    More options
                    <ChevronDown className="h-4 w-4 text-[var(--text-muted)] transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-4 pt-1 pb-2">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <SelectRow<ExportContainer>
                        label="File type"
                        value={config.container}
                        options={[
                          { label: 'MP4 video', value: 'mp4' },
                          { label: 'WebM video', value: 'webm' },
                          { label: 'MOV video', value: 'mov' },
                          { label: 'GIF, no sound', value: 'gif' },
                          { label: 'PNG picture', value: 'png' },
                          { label: 'JPEG picture', value: 'jpeg' },
                          { label: 'WebP picture', value: 'webp' },
                        ]}
                        onChange={(container) => setConfig({ ...config, container })}
                      />
                      {!isPicture && (
                        <>
                          <SelectRow<24 | 25 | 30 | 50 | 60>
                            label="Frames per second"
                            value={config.fps}
                            options={APP_CONFIG.fpsOptions.map((f) => ({ label: `${f}`, value: f }))}
                            onChange={(fps) => setConfig({ ...config, fps, videoBitrateMbps: getRecommendedBitrateMbps(config.width, config.height, fps) })}
                          />
                          <SelectRow<VideoCodecChoice>
                            label="Video format"
                            value={config.videoCodec}
                            options={[
                              { label: 'H.264, plays everywhere', value: 'h264' },
                              { label: 'VP9', value: 'vp9' },
                              { label: 'VP8', value: 'vp8' },
                              { label: 'AV1, smallest', value: 'av1' },
                            ]}
                            onChange={(videoCodec) => setConfig({ ...config, videoCodec })}
                          />
                          <SelectRow<ExportMode>
                            label="How it is made"
                            value={config.mode}
                            options={[
                              { label: 'Automatic', value: 'auto' },
                              { label: 'Frame by frame', value: 'webcodecs-offline' },
                              { label: 'Recorded while playing', value: 'mediarecorder-realtime' },
                            ]}
                            onChange={(mode) => setConfig({ ...config, mode })}
                          />
                          <SelectRow<AudioCodecChoice>
                            label="Sound"
                            value={config.container === 'gif' ? 'none' : config.audioCodec}
                            options={[
                              { label: 'AAC, best for MP4', value: 'aac' },
                              { label: 'Opus, best for WebM', value: 'opus' },
                              { label: 'No sound', value: 'none' },
                            ]}
                            onChange={(audioCodec) => setConfig({ ...config, audioCodec })}
                          />
                          <SelectRow<96 | 128 | 192 | 256 | 320>
                            label="Sound quality"
                            value={config.audioBitrateKbps}
                            options={APP_CONFIG.audioBitratesKbps.map((b) => ({ label: `${b} kbps`, value: b }))}
                            onChange={(audioBitrateKbps) => setConfig({ ...config, audioBitrateKbps })}
                          />
                        </>
                      )}
                    </div>
                    {!isPicture && (
                      <SliderRow
                        label="Data per second of video"
                        value={config.videoBitrateMbps}
                        min={1}
                        max={80}
                        step={0.5}
                        unit="Mbps"
                        defaultValue={getRecommendedBitrateMbps(config.width, config.height, config.fps)}
                        onChange={(videoBitrateMbps) => setConfig({ ...config, videoBitrateMbps, qualityPreset: 'custom' })}
                      />
                    )}
                    {config.container === 'webm' && (
                      <SwitchRow
                        label="See-through background"
                        description="To lay the video over another one. Needs VP9 or VP8."
                        checked={config.transparentBackground}
                        onChange={(transparentBackground) => setConfig({ ...config, transparentBackground })}
                      />
                    )}
                    {!isPicture && codecStatus.ok && codecStatus.label && (
                      <p className="text-xs text-[var(--text-muted)]">Uses {codecStatus.label}.</p>
                    )}
                  </div>
                </details>

                {!isPicture && !codecStatus.ok && (
                  <Note
                    action={
                      config.container === 'mp4' && (
                        <Button variant="outline" onClick={() => setConfig({ ...config, container: 'webm' })}>Use WebM</Button>
                      )
                    }
                  >
                    This browser records the video while it plays, so it takes {formatTime(exportDur)}. Keep this tab open and the screen on.
                    {config.container === 'mp4' && ' WebM is usually faster here.'}
                  </Note>
                )}
                {config.container === 'gif' && <Note>A GIF has no sound and gets large quickly. It works best for less than 15 seconds.</Note>}
                {big && !isPicture && (
                  <Note
                    action={
                      middle && (
                        <Button variant="outline" onClick={() => setSize(middle.width, middle.height)}>
                          Use {shortSize(middle.width, middle.height)}
                        </Button>
                      )
                    }
                  >
                    {caps.fileSystemAccess && config.container === 'mp4'
                      ? '4K needs a lot of memory. You choose where to save it first, so it can be written there as it is made.'
                      : '4K needs a lot of memory. Keep it short, or choose a smaller size.'}
                  </Note>
                )}
              </>
            )}

            {exporting && (
              <div className="py-6" role="status">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm font-medium">{progress?.message ?? 'Getting ready'}</span>
                  <span className="font-display text-3xl font-semibold tabular-nums">{Math.round((progress?.progress ?? 0) * 100)}%</span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                  <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150" style={{ width: `${Math.round((progress?.progress ?? 0) * 100)}%` }} />
                </div>
                <p className="mt-3 text-[13px] text-[var(--text-secondary)] tabular-nums">
                  {progress?.etaMs ? `About ${formatDurationMs(progress.etaMs)} left. ` : ''}Keep this tab open.
                </p>
              </div>
            )}

            {error && !exporting && (
              <div role="alert" className="flex gap-3 rounded-xl bg-[var(--danger)]/12 p-4 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
                <div>
                  <div className="font-semibold">The export did not finish</div>
                  <div className="mt-0.5 text-[var(--text-secondary)]">{error}</div>
                </div>
              </div>
            )}

            {result && (
              <>
                {result.objectUrl && (
                  <div className="overflow-hidden rounded-xl bg-black">
                    {result.mimeType.startsWith('video/') ? (
                      <video src={result.objectUrl} controls playsInline className="mx-auto max-h-[46dvh] w-full" />
                    ) : (
                      <img src={result.objectUrl} alt="What you exported" className="mx-auto max-h-[46dvh] object-contain" />
                    )}
                  </div>
                )}
                {!result.objectUrl && <Note>It is already saved where you chose.</Note>}

                {result.modeUsed === 'mediarecorder-realtime' && result.container === 'mp4' && result.blob && (
                  <Note
                    action={
                      <Button
                        variant="outline"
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
                            setResult({
                              ...result,
                              modeUsed: 'ffmpeg-convert',
                              sizeBytes: conv.blob.size,
                              blob: conv.blob,
                              objectUrl: URL.createObjectURL(conv.blob),
                            });
                            pushToast({ kind: 'success', title: 'Fixed', description: 'This file now plays in every phone gallery.' });
                          } catch (err) {
                            pushToast({
                              kind: 'error',
                              title: 'That did not work',
                              description: err instanceof Error ? err.message : 'This needs an internet connection the first time.',
                            });
                          } finally {
                            setRemuxing(false);
                          }
                        }}
                      >
                        {remuxing ? `Fixing, ${Math.round((progress?.progress ?? 0) * 100)}%` : 'Fix for phones'}
                      </Button>
                    }
                  >
                    Does your phone show only the first few seconds of it? The quality stays the same.
                  </Note>
                )}

                <div className="flex flex-wrap gap-2">
                  {result.blob && (
                    <Button variant="primary" size="lg" className="max-sm:flex-1" onClick={() => result.blob && triggerBlobDownload(result.blob, result.filename)}>
                      <Download className="h-4 w-4" /> Download
                    </Button>
                  )}
                  {canShare.canShareFile && result.blob && (
                    <Button
                      variant="outline"
                      size="lg"
                      className="max-sm:flex-1"
                      onClick={() => void shareExportFile(result.blob!, result.filename, result.mimeType, project.name, `Made with ${APP_CONFIG.name}`)}
                    >
                      <Share2 className="h-4 w-4" /> Share
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      const artist = activeTrack?.metadata.artist;
                      const caption = `${activeTrack?.metadata.displayTitle || project.name}${artist ? ` by ${artist}` : ''} #visualizer #music`;
                      void Promise.resolve(navigator.clipboard?.writeText(caption)).then(
                        () => pushToast({ kind: 'success', title: 'Caption copied', description: caption }),
                        () => pushToast({ kind: 'error', title: 'The browser did not allow copying' }),
                      );
                    }}
                  >
                    <Copy className="h-4 w-4" /> Copy a caption
                  </Button>
                </div>

                <details className="group border-t border-[var(--border-subtle)]">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[13px] font-medium [&::-webkit-details-marker]:hidden">
                    How to post it
                    <ChevronDown className="h-4 w-4 text-[var(--text-muted)] transition-transform group-open:rotate-180" />
                  </summary>
                  <dl className="space-y-3 pb-2 text-[13px]">
                    {SOCIAL_SHARE_GUIDES.map((g) => (
                      <div key={g.id}>
                        <dt className="font-medium">{g.name} <span className="font-normal text-[var(--text-muted)]">{g.aspect}</span></dt>
                        <dd className="text-[var(--text-secondary)]">{g.steps}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 border-t border-[var(--border-subtle)] px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
            {exporting ? (
              <Button variant="outline" size="lg" className="ml-auto" onClick={() => abortRef.current?.abort()}>Stop</Button>
            ) : result ? (
              <>
                <Button variant="ghost" size="lg" onClick={() => setResult(null)}>Export another</Button>
                <Button variant="outline" size="lg" className="ml-auto" onClick={() => setOpen(false)}>Back to the studio</Button>
              </>
            ) : (
              <>
                <span className="text-[13px] text-[var(--text-secondary)] tabular-nums">
                  {isPicture || config.container === 'gif' ? '' : `${formatTime(exportDur)} long, about ${formatBytes(estimatedBytes)}`}
                </span>
                <Button variant="primary" size="lg" className="ml-auto px-6" disabled={codecStatus.checking || !config.filename.trim()} onClick={() => void handleStart()}>
                  {isPicture ? 'Save picture' : 'Export video'}
                </Button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
