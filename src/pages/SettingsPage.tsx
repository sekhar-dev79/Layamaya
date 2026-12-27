import { useEffect, useMemo, useState } from 'react';
import { HardDrive, RotateCcw, ShieldCheck, CheckCircle2, XCircle } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import type { AppThemeId, FftSize, PerformanceMode } from '@/types';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { audioEngine } from '@/engines/audio/audioEngine';
import { detectBrowserCapabilities } from '@/services/capabilities/browserCapabilities';
import {
  getStorageBreakdown,
  requestPersistentStorage,
  type StorageUsageBreakdown,
} from '@/services/storage/db';
import { formatBytes } from '@/utils/format';
import { Badge, Button, SectionTitle, SelectRow, SliderRow, SwitchRow } from '@/components/common/ui';

export function SettingsPage() {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const resetSettings = useSettingsStore((s) => s.resetSettings);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [storage, setStorage] = useState<StorageUsageBreakdown | null>(null);
  const caps = useMemo(() => detectBrowserCapabilities(), []);

  useEffect(() => {
    void getStorageBreakdown().then(setStorage);
  }, []);

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-4xl space-y-6 p-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold">Settings</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Configure interface theme, audio analysis quality, performance, accessibility, and local storage.
            </p>
          </div>
          <Button variant="outline" onClick={() => { resetSettings(); pushToast({ kind: 'info', title: 'Settings restored to defaults' }); }}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
          </Button>
        </div>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <SectionTitle>General</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectRow<AppThemeId>
              label="Application UI Theme"
              value={settings.appTheme}
              options={[
                { label: 'Layamaya Dark — Dusk Violet (Default)', value: 'layamaya-dark' },
                { label: 'Layamaya Light — Ivory & Violet', value: 'layamaya-light' },
                { label: 'Layamaya Saffron — Night Temple (Dark)', value: 'layamaya-saffron-dark' },
                { label: 'Layamaya Dawn — Cream & Saffron (Light)', value: 'layamaya-saffron-light' },
                { label: 'Layamaya Lotus — Deep Teal (Dark)', value: 'layamaya-lotus-dark' },
                { label: 'Layamaya Mist — Pearl & Peacock (Light)', value: 'layamaya-lotus-light' },
                { label: 'Graphite', value: 'graphite' },
                { label: 'Dark', value: 'dark' },
                { label: 'AMOLED Black', value: 'amoled' },
                { label: 'Midnight Blue', value: 'midnight' },
                { label: 'Warm Neutral', value: 'warm-neutral' },
                { label: 'Light', value: 'light' },
                { label: 'System Default', value: 'system' },
              ]}
              onChange={(appTheme) => updateSettings({ appTheme })}
            />
            <SelectRow<24 | 25 | 30 | 50 | 60>
              label="Default Export FPS"
              value={settings.defaultExportFps}
              options={APP_CONFIG.fpsOptions.map((f) => ({ label: `${f} FPS`, value: f }))}
              onChange={(defaultExportFps) => updateSettings({ defaultExportFps })}
            />
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">Default Export Filename Pattern</span>
            <input
              value={settings.defaultFilenamePattern}
              onChange={(e) => updateSettings({ defaultFilenamePattern: e.target.value })}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs"
            />
          </label>
          <SwitchRow
            label="Restore Previous Session"
            description="Automatically reopen your last edited project on startup."
            checked={settings.restorePreviousSession}
            onChange={(restorePreviousSession) => updateSettings({ restorePreviousSession })}
          />
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <SectionTitle>Audio Analysis</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectRow<FftSize>
              label="FFT Size (Frequency Resolution)"
              value={settings.fftSize}
              options={APP_CONFIG.fftSizes.map((s) => ({ label: `${s} bins`, value: s }))}
              onChange={(fftSize) => {
                updateSettings({ fftSize });
                audioEngine.setFftSize(fftSize);
              }}
            />
            <SliderRow
              label="Default Volume"
              value={settings.defaultVolume}
              min={0}
              max={1}
              step={0.05}
              onChange={(defaultVolume) => updateSettings({ defaultVolume })}
            />
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <SectionTitle>Performance</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectRow<PerformanceMode>
              label="Performance Mode"
              value={settings.performanceMode}
              options={[
                { label: 'Automatic', value: 'auto' },
                { label: 'Low (Battery Saver)', value: 'low' },
                { label: 'Balanced', value: 'balanced' },
                { label: 'High Quality', value: 'high' },
                { label: 'Maximum Quality', value: 'max' },
              ]}
              onChange={(performanceMode) => updateSettings({ performanceMode })}
            />
            <SelectRow<30 | 60>
              label="Preview FPS Limit"
              value={settings.previewFpsLimit}
              options={[
                { label: '60 FPS', value: 60 },
                { label: '30 FPS', value: 30 },
              ]}
              onChange={(previewFpsLimit) => updateSettings({ previewFpsLimit })}
            />
            <SelectRow<0.5 | 0.75 | 1>
              label="Preview Resolution Scale"
              value={settings.previewResolutionScale}
              options={[
                { label: 'Full (100%)', value: 1 },
                { label: 'Balanced (75%)', value: 0.75 },
                { label: 'Fast (50%)', value: 0.5 },
              ]}
              onChange={(previewResolutionScale) => updateSettings({ previewResolutionScale })}
            />
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
          <SectionTitle>Accessibility</SectionTitle>
          <SwitchRow label="Reduced Motion" description="Slows spinning animations and limits rapid motion." checked={settings.reducedMotion} onChange={(reducedMotion) => updateSettings({ reducedMotion })} />
          <SwitchRow label="Disable Flashing / Glitch Effects" description="Recommended safeguard against photosensitive visuals." checked={settings.disableFlashingEffects} onChange={(disableFlashingEffects) => updateSettings({ disableFlashingEffects })} />
          <SwitchRow label="High Contrast Borders" checked={settings.highContrast} onChange={(highContrast) => updateSettings({ highContrast })} />
          <SwitchRow label="Larger Interface Text" checked={settings.largeText} onChange={(largeText) => updateSettings({ largeText })} />
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <SectionTitle
            action={
              <Button
                size="xs"
                variant="outline"
                onClick={async () => {
                  const ok = await requestPersistentStorage();
                  pushToast({
                    kind: ok ? 'success' : 'warning',
                    title: ok ? 'Persistent storage granted' : 'Browser declined persistent storage',
                  });
                  setStorage(await getStorageBreakdown());
                }}
              >
                <ShieldCheck className="h-3 w-3" /> Request Persistent Storage
              </Button>
            }
          >
            Local Storage (IndexedDB)
          </SectionTitle>
          {storage ? (
            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]"><HardDrive className="h-3.5 w-3.5" /> Used / Quota</div>
                <div className="mt-1 font-mono text-sm font-semibold">{formatBytes(storage.usageBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">Quota: {storage.quotaBytes ? formatBytes(storage.quotaBytes) : 'Unknown'}</div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[var(--text-muted)]">Audio Library</div>
                <div className="mt-1 font-mono text-sm font-semibold">{formatBytes(storage.audioBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{storage.trackCount} track(s)</div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[var(--text-muted)]">Projects & Assets</div>
                <div className="mt-1 font-mono text-sm font-semibold">{formatBytes(storage.assetBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {storage.projectCount} project(s) · {storage.persisted ? 'Persistent' : 'Best-effort'}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)]">Inspecting local storage...</div>
          )}
          <p className="text-[10px] text-[var(--text-muted)]">
            Browser storage can be cleared by you or browser eviction policies. Use portable .vstudio.zip backups on the Projects page for important work.
          </p>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <SectionTitle>Detected Browser Capabilities</SectionTitle>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-xs">
            {[
              ['Web Audio API', caps.webAudio],
              ['OfflineAudioContext', caps.offlineAudioContext],
              ['WebGL 2 (3D)', caps.webgl2],
              ['WebCodecs Video', caps.webCodecsVideo],
              ['WebCodecs Audio', caps.webCodecsAudio],
              ['MediaRecorder', caps.mediaRecorder],
              ['captureStream()', caps.captureStream],
              ['OffscreenCanvas', caps.offscreenCanvas],
              ['Web Workers', caps.webWorkers],
              ['IndexedDB', caps.indexedDb],
              ['File System Access', caps.fileSystemAccess],
              ['Web Share (Files)', caps.webShareFiles],
              ['SharedArrayBuffer', caps.sharedArrayBuffer],
              ['Cross-Origin Isolated', caps.crossOriginIsolated],
              ['EyeDropper', caps.eyeDropper],
            ].map(([label, ok]) => (
              <div key={String(label)} className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
                <span className="truncate text-[11px]">{String(label)}</span>
                {ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />}
              </div>
            ))}
          </div>
          {caps.supportedMediaRecorderMimeTypes.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {caps.supportedMediaRecorderMimeTypes.slice(0, 6).map((m) => (
                <Badge key={m}>{m}</Badge>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
