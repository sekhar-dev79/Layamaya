import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, ShieldCheck, CheckCircle2, XCircle } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import type { FftSize, PerformanceMode } from '@/types';
import { BackupSection } from '@/components/common/BackupSection';
import { ThemePicker } from '@/components/common/ThemePicker';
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
import { ConfirmButton, Page } from '@/components/common/Page';
import { Badge, Button, SelectRow, SliderRow, SwitchRow } from '@/components/common/ui';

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
    <Page
      narrow
      title="Settings"
      intro="Changes are saved right away, in this browser."
      actions={
        <ConfirmButton variant="outline" size="lg" confirmLabel="Yes, reset them all" onConfirm={() => { resetSettings(); pushToast({ kind: 'info', title: 'All settings are back to normal' }); }}>
          <RotateCcw className="h-4 w-4" /> Reset all
        </ConfirmButton>
      }
    >
        <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2>Look and start</h2>
          <ThemePicker value={settings.appTheme} onChange={(appTheme) => updateSettings({ appTheme })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectRow<24 | 25 | 30 | 50 | 60>
              label="Frames per second for new exports"
              value={settings.defaultExportFps}
              options={APP_CONFIG.fpsOptions.map((f) => ({ label: `${f} FPS`, value: f }))}
              onChange={(defaultExportFps) => updateSettings({ defaultExportFps })}
            />
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">Name of exported files</span>
            <input
              value={settings.defaultFilenamePattern}
              onChange={(e) => updateSettings({ defaultFilenamePattern: e.target.value })}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs"
            />
          </label>
          <SwitchRow
            label="Open my last project"
            description="Start with the project you worked on last."
            checked={settings.restorePreviousSession}
            onChange={(restorePreviousSession) => updateSettings({ restorePreviousSession })}
          />
        </section>

        <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2>Sound</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectRow<FftSize>
              label="Detail of the sound analysis"
              value={settings.fftSize}
              options={APP_CONFIG.fftSizes.map((s) => ({ label: s === 2048 ? `${s} (normal)` : `${s}`, value: s }))}
              onChange={(fftSize) => {
                updateSettings({ fftSize });
                audioEngine.setFftSize(fftSize);
              }}
            />
            <SliderRow
              label="Volume at start"
              value={settings.defaultVolume}
              min={0}
              max={1}
              step={0.05}
              onChange={(defaultVolume) => updateSettings({ defaultVolume })}
            />
          </div>
        </section>

        <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2>Speed</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectRow<PerformanceMode>
              label="Quality while editing"
              value={settings.performanceMode}
              options={[
                { label: 'Automatic', value: 'auto' },
                { label: 'Low, saves battery', value: 'low' },
                { label: 'Balanced', value: 'balanced' },
                { label: 'High', value: 'high' },
                { label: 'Highest', value: 'max' },
              ]}
              onChange={(performanceMode) => updateSettings({ performanceMode })}
            />
            <SelectRow<30 | 60>
              label="Smoothness of the preview"
              value={settings.previewFpsLimit}
              options={[
                { label: '60 per second', value: 60 },
                { label: '30 per second, saves battery', value: 30 },
              ]}
              onChange={(previewFpsLimit) => updateSettings({ previewFpsLimit })}
            />
            <SelectRow<0.5 | 0.75 | 1>
              label="Sharpness of the preview"
              value={settings.previewResolutionScale}
              options={[
                { label: 'Full', value: 1 },
                { label: '75%', value: 0.75 },
                { label: '50%, fastest', value: 0.5 },
              ]}
              onChange={(previewResolutionScale) => updateSettings({ previewResolutionScale })}
            />
          </div>
        </section>

        <section className="settings-block space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2>Accessibility</h2>
          <SwitchRow label="Less motion" description="Slows spinning and fast movement." checked={settings.reducedMotion} onChange={(reducedMotion) => updateSettings({ reducedMotion })} />
          <SwitchRow label="No flashing effects" description="Recommended if flashing light is a problem for you." checked={settings.disableFlashingEffects} onChange={(disableFlashingEffects) => updateSettings({ disableFlashingEffects })} />
          <SwitchRow label="Stronger outlines" checked={settings.highContrast} onChange={(highContrast) => updateSettings({ highContrast })} />
          <SwitchRow label="Bigger text" checked={settings.largeText} onChange={(largeText) => updateSettings({ largeText })} />
        </section>

        <BackupSection onRestored={() => void getStorageBreakdown().then(setStorage)} />

        <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>Saved in this browser</h2>
            {storage && !storage.persisted && (
              <Button
                variant="outline"
                onClick={async () => {
                  const ok = await requestPersistentStorage();
                  pushToast({
                    kind: ok ? 'success' : 'warning',
                    title: ok ? 'The browser will keep your data' : 'The browser did not allow this',
                    description: ok ? undefined : 'Download a backup now and then, so your work also exists outside the browser.',
                  });
                  setStorage(await getStorageBreakdown());
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Protect my data
              </Button>
            )}
          </div>
          {storage ? (
            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3.5">
                <div className="text-[var(--text-muted)]">Space used</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{formatBytes(storage.usageBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">of {storage.quotaBytes ? formatBytes(storage.quotaBytes) : 'Unknown'}</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3.5">
                <div className="text-[var(--text-muted)]">Songs</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{formatBytes(storage.audioBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{storage.trackCount} {storage.trackCount === 1 ? 'song' : 'songs'}</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-elevated)] p-3.5">
                <div className="text-[var(--text-muted)]">Projects and pictures</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{formatBytes(storage.assetBytes)}</div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {storage.projectCount} {storage.projectCount === 1 ? 'project' : 'projects'}{storage.persisted ? ', protected' : ''}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)]">Looking at the space used…</div>
          )}
          <p className="text-[10px] text-[var(--text-muted)]">
            Clearing your browser's data deletes everything here. Download a backup first.
          </p>
        </section>

        <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2>What this browser can do</h2>
          <div className="grid grid-cols-1 gap-x-8 text-xs sm:grid-cols-2">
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
              <div key={String(label)} className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2">
                <span className="truncate text-[11px]">{String(label)}</span>
                {ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" /> : <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />}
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
    </Page>
  );
}
