import { useCallback, useRef, useState } from 'react';
import {
  Music,
  LayoutTemplate,
  Sparkles,
  Palette,
  RectangleHorizontal,
  Sliders,
  X,
  Pause,
  Play,
  Grid3x3,
  Shield,
} from 'lucide-react';
import { ASPECT_RATIO_PRESETS } from '@/config/app';
import { computeAspectPresetDimensions } from '@/utils/dimensions';
import { StudioCanvas } from '@/components/visualizer/StudioCanvas';
import { WaveformTimeline } from '@/components/audio/WaveformTimeline';
import { LeftSidebar } from '@/components/editor/LeftSidebar';
import { PropertyInspector } from '@/components/editor/PropertyInspector';
import { ExportDialog } from '@/components/export/ExportDialog';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import type { CompositionMediaCache } from '@/engines/composition/compositor';
import { useEditorStore, type LeftSidebarTab, type MobileTab } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { Button, cn } from '@/components/common/ui';

function MobileCanvasControls() {
  const project = useProjectStore((s) => s.project);
  const changeAspectRatio = useProjectStore((s) => s.changeAspectRatio);
  const updateProject = useProjectStore((s) => s.updateProject);
  const activePreset = ASPECT_RATIO_PRESETS.find((p) => p.id === project.canvas.aspectRatioId) ?? ASPECT_RATIO_PRESETS[0];

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-4">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Aspect Ratio</h3>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {project.canvas.width}×{project.canvas.height}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {ASPECT_RATIO_PRESETS.filter((p) => p.id !== 'custom').map((preset) => {
            const active = project.canvas.aspectRatioId === preset.id;
            const ratio = preset.ratioWidth / Math.max(1, preset.ratioHeight);
            const boxW = ratio >= 1 ? 26 : Math.max(12, Math.round(26 * ratio));
            const boxH = ratio >= 1 ? Math.max(12, Math.round(26 / ratio)) : 26;
            const shortDesc = preset.description.split('(')[0].trim();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  const dims = computeAspectPresetDimensions(preset.id, 1080);
                  changeAspectRatio(preset.id, dims.width, dims.height, 'fit');
                }}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2.5 text-center transition-colors cursor-pointer min-h-[68px]',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                )}
              >
                <span
                  style={{ width: boxW, height: boxH }}
                  className={cn(
                    'rounded-[2px] border-2',
                    active ? 'border-[var(--accent)] bg-[var(--accent)]/25' : 'border-current/60',
                  )}
                />
                <span className="text-[11px] font-semibold leading-none">{preset.id}</span>
                <span className="line-clamp-1 text-[9px] opacity-75">{shortDesc}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold text-[var(--text-primary)]">Size of the picture</h3>
        <div className="grid grid-cols-2 gap-1.5">
          {activePreset.resolutions.map((r) => {
            const active = project.canvas.width === r.width && project.canvas.height === r.height;
            return (
              <button
                key={`${r.width}x${r.height}`}
                type="button"
                onClick={() => changeAspectRatio(activePreset.id, r.width, r.height, 'preserve-relative')}
                className={cn(
                  'rounded-md border px-2.5 py-2 text-left text-[11px] cursor-pointer transition-colors',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                )}
              >
                <div className="font-semibold">{r.label}</div>
                <div className="font-mono text-[10px] opacity-80">{r.width}×{r.height}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant={project.canvas.showGrid ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => updateProject((p) => ({ ...p, canvas: { ...p.canvas, showGrid: !p.canvas.showGrid } }))}
        >
          <Grid3x3 className="h-3.5 w-3.5" /> Show grid
        </Button>
        <Button
          variant={project.canvas.showSafeArea ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => updateProject((p) => ({ ...p, canvas: { ...p.canvas, showSafeArea: !p.canvas.showSafeArea } }))}
        >
          <Shield className="h-3.5 w-3.5" /> Show safe area
        </Button>
      </div>
    </div>
  );
}

const SHEET_QUICK_TOOLS: Array<{ id: LeftSidebarTab | 'inspector'; label: string }> = [
  { id: 'audio', label: 'Audio' },
  { id: 'templates', label: 'Templates' },
  { id: 'styles', label: 'Styles' },
  { id: 'presets', label: 'Themes' },
  { id: 'background', label: 'Backdrop' },
  { id: 'images', label: 'Images' },
  { id: 'text', label: 'Text' },
  { id: 'elements', label: 'Shapes' },
  { id: 'layers', label: 'Layers' },
  { id: 'effects', label: 'Effects' },
  { id: 'inspector', label: 'Inspector' },
];

export function StudioPage() {
  useKeyboardShortcuts();
  const [mediaCache, setMediaCache] = useState<CompositionMediaCache | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const leftCollapsed = useEditorStore((s) => s.leftCollapsed);
  const rightCollapsed = useEditorStore((s) => s.rightCollapsed);
  const leftWidth = useEditorStore((s) => s.leftWidth);
  const rightWidth = useEditorStore((s) => s.rightWidth);
  const setLeftWidth = useEditorStore((s) => s.setLeftWidth);
  const setRightWidth = useEditorStore((s) => s.setRightWidth);
  const mobileTab = useEditorStore((s) => s.mobileTab);
  const setMobileTab = useEditorStore((s) => s.setMobileTab);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const leftTab = useEditorStore((s) => s.leftTab);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);

  const handleMediaReady = useCallback((cache: CompositionMediaCache) => {
    setMediaCache(cache);
  }, []);

  const handleOpenInspector = useCallback(() => {
    if (window.innerWidth < 1024) {
      setMobileTab('design');
      setMobileSheetOpen(true);
    }
  }, [setMobileTab]);

  const resizeRef = useRef<{ side: 'left' | 'right'; startX: number; startW: number } | null>(null);

  const startResize = (side: 'left' | 'right', e: React.PointerEvent) => {
    resizeRef.current = { side, startX: e.clientX, startW: side === 'left' ? leftWidth : rightWidth };
    const onMove = (ev: PointerEvent) => {
      if (!resizeRef.current) return;
      const dx = ev.clientX - resizeRef.current.startX;
      if (resizeRef.current.side === 'left') setLeftWidth(resizeRef.current.startW + dx);
      else setRightWidth(resizeRef.current.startW - dx);
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const openMobileTab = (tab: MobileTab) => {
    if (mobileSheetOpen && mobileTab === tab) {
      setMobileSheetOpen(false);
      return;
    }
    setMobileTab(tab);
    if (tab === 'audio') setLeftTab('audio');
    else if (tab === 'templates') setLeftTab('templates');
    else if (tab === 'styles') setLeftTab('styles');
    else if (tab === 'themes') setLeftTab('presets');
    else if (tab === 'layers') setLeftTab('layers');
    setMobileSheetOpen(true);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Main Multi-Panel Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Sidebar */}
        {!leftCollapsed && (
          <aside
            style={{ width: leftWidth }}
            className="relative hidden shrink-0 lg:block"
          >
            <ErrorBoundary fallbackTitle="Tools panel error">
              <LeftSidebar />
            </ErrorBoundary>
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={(e) => startResize('left', e)}
              className="absolute top-0 right-0 bottom-0 z-10 w-1 cursor-col-resize hover:bg-[var(--accent)]/60"
            />
          </aside>
        )}

        {/* Center Preview Canvas */}
        <main className={cn('flex min-w-0 flex-1 flex-col overflow-hidden', mobileSheetOpen && 'max-lg:pb-5 max-lg:[&_[data-canvas-bar]]:hidden')}>
          <ErrorBoundary fallbackTitle="Canvas preview error">
            <StudioCanvas onMediaCacheReady={handleMediaReady} onOpenInspector={handleOpenInspector} />
          </ErrorBoundary>
        </main>

        {/* Desktop Right Property Inspector */}
        {!rightCollapsed && (
          <aside
            style={{ width: rightWidth }}
            className="relative hidden shrink-0 lg:block"
          >
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={(e) => startResize('right', e)}
              className="absolute top-0 left-0 bottom-0 z-10 w-1 cursor-col-resize hover:bg-[var(--accent)]/60"
            />
            <ErrorBoundary fallbackTitle="Inspector error">
              <PropertyInspector />
            </ErrorBoundary>
          </aside>
        )}
      </div>

      {/* Bottom Audio Waveform Timeline */}
      <div className={cn(mobileSheetOpen && 'max-lg:hidden')}>
        <ErrorBoundary fallbackTitle="Timeline error">
          <WaveformTimeline />
        </ErrorBoundary>
      </div>

      {/* Phone editor sheet. It shares the screen with the canvas, so every change is visible as you make it */}
      {mobileSheetOpen && (
        <div className="relative z-40 -mt-5 flex h-[54dvh] shrink-0 flex-col overflow-hidden rounded-t-3xl border-t border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl lg:hidden">
          <div className="flex items-center justify-between pt-1 pr-1 pl-4">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold capitalize text-[var(--text-primary)]">{mobileTab}</span>
            </div>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={() => void playbackEngine.togglePlay()}
              className="ml-auto flex h-11 w-11 items-center justify-center rounded-full text-[var(--accent)] cursor-pointer"
            >
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <button
              type="button"
              aria-label="Close panel"
              onClick={() => setMobileSheetOpen(false)}
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/60 px-2 py-1.5">
            {SHEET_QUICK_TOOLS.map((tool) => {
              const active =
                (tool.id === 'inspector' && mobileTab === 'design') ||
                (mobileTab !== 'design' && mobileTab !== 'canvas' && leftTab === tool.id);
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    if (tool.id === 'inspector') {
                      setMobileTab('design');
                    } else {
                      setLeftTab(tool.id);
                      if (tool.id === 'templates') setMobileTab('templates');
                      else if (tool.id === 'styles') setMobileTab('styles');
                      else if (tool.id === 'presets') setMobileTab('themes');
                      else if (tool.id === 'audio') setMobileTab('audio');
                      else setMobileTab('layers');
                    }
                  }}
                  className={cn(
                    'min-h-9 shrink-0 rounded-full px-3.5 text-xs font-medium cursor-pointer transition-colors',
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                  )}
                >
                  {tool.label}
                </button>
              );
            })}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden flex flex-col">
            {mobileTab === 'canvas' ? (
              <MobileCanvasControls />
            ) : mobileTab === 'design' ? (
              <PropertyInspector />
            ) : (
              <LeftSidebar hideRailAndRecipe />
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile studio navigation"
        className="flex h-[calc(4.25rem+env(safe-area-inset-bottom))] shrink-0 items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {[
          { id: 'audio' as MobileTab, label: 'Audio', icon: Music },
          { id: 'templates' as MobileTab, label: 'Templates', icon: LayoutTemplate },
          { id: 'styles' as MobileTab, label: 'Styles', icon: Sparkles },
          { id: 'themes' as MobileTab, label: 'Themes', icon: Palette },
          { id: 'canvas' as MobileTab, label: 'Canvas', icon: RectangleHorizontal },
          { id: 'design' as MobileTab, label: 'Edit', icon: Sliders },
        ].map((item) => {
          const Icon = item.icon;
          const active = mobileSheetOpen && mobileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openMobileTab(item.id)}
              className={cn(
                'flex flex-1 flex-col items-center gap-1 text-xs font-medium cursor-pointer',
                active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]',
              )}
            >
              <span className={cn('flex h-8 w-13 items-center justify-center rounded-full', active && 'bg-[var(--accent)]/25 text-[var(--accent)]')}>
                <Icon className="h-5 w-5" />
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <ExportDialog mediaCache={mediaCache} />
    </div>
  );
}
