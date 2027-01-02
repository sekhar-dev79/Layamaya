import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Download,
  Settings,
  PanelLeft,
  PanelRight,
  FolderOpen,
  FilePlus2,
  Keyboard,
  Maximize2,
  Search,
  Sun,
  Moon,
} from 'lucide-react';
import { APP_CONFIG, ASPECT_RATIO_PRESETS } from '@/config/app';
import type { AppThemeId } from '@/types';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { saveProject } from '@/hooks/useAutosave';
import { computeAspectPresetDimensions } from '@/utils/dimensions';
import { resolveAppTheme } from '@/config/appThemes';
import { LayamayaMark } from '@/components/common/LayamayaLogo';
import { Button, IconButton, cn } from '@/components/common/ui';

const NAV_LINKS = [
  { to: '/studio', label: 'Studio' },
  { to: '/library', label: 'Songs' },
  { to: '/tools', label: 'Audio tools' },
  { to: '/gallery', label: 'Styles' },
  { to: '/templates', label: 'Templates' },
  { to: '/presets', label: 'Colors' },
  { to: '/projects', label: 'Projects' },
  { to: '/exports', label: 'Exports' },
  { to: '/help', label: 'Help' },
];

const IS_APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function TopToolbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const isStudio = location.pathname === '/studio';
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');

  const project = useProjectStore((s) => s.project);
  const dirty = useProjectStore((s) => s.dirty);
  const undoStackLen = useProjectStore((s) => s.undoStack.length);
  const redoStackLen = useProjectStore((s) => s.redoStack.length);
  const newProject = useProjectStore((s) => s.newProject);
  const renameProject = useProjectStore((s) => s.renameProject);
  const changeAspectRatio = useProjectStore((s) => s.changeAspectRatio);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);

  const leftCollapsed = useEditorStore((s) => s.leftCollapsed);
  const rightCollapsed = useEditorStore((s) => s.rightCollapsed);
  const toggleLeft = useEditorStore((s) => s.toggleLeft);
  const toggleRight = useEditorStore((s) => s.toggleRight);
  const previewQuality = useEditorStore((s) => s.previewQuality);
  const setPreviewQuality = useEditorStore((s) => s.setPreviewQuality);
  const setExportDialogOpen = useEditorStore((s) => s.setExportDialogOpen);
  const setFullscreenPreview = useEditorStore((s) => s.setFullscreenPreview);
  const setPaletteOpen = useEditorStore((s) => s.setPaletteOpen);
  const setShortcutsDialogOpen = useEditorStore((s) => s.setShortcutsDialogOpen);
  const pushToast = useEditorStore((s) => s.pushToast);
  const appTheme = useSettingsStore((s) => s.settings.appTheme);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const isLightUi = resolveAppTheme(appTheme).tone === 'light';
  const toggleQuickTheme = () => {
    const next: AppThemeId = isLightUi ? 'raga-night' : 'raga-dawn';
    updateSettings({ appTheme: next });
  };

  return (
    <header className="relative z-40 flex h-14 shrink-0 lg:h-12 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 sm:px-3">
      {/* Left: Brand + Nav / Studio Project Controls */}
      <div className="flex min-w-0 items-center gap-2">
        {isStudio && (
          <Link to="/" aria-label="Back to home" className="flex h-11 w-9 shrink-0 items-center justify-center lg:hidden">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <Link
          to="/"
          aria-label="Layamaya home"
          className={cn('group flex shrink-0 items-center gap-2 text-[var(--text-primary)] no-underline', isStudio && 'max-lg:hidden')}
        >
          <LayamayaMark size={28} className="transition-transform group-hover:scale-105" />
          <span className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)] lg:text-[15px]">
            {APP_CONFIG.name}
          </span>
        </Link>

        <div className="mx-1 hidden h-5 w-px bg-[var(--border-subtle)] lg:block" />

        {/* Editable Project Name (in Studio) */}
        {isStudio ? (
          <div className="flex min-w-0 items-center gap-1">
            {editingName ? (
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => {
                  if (draftName.trim()) renameProject(draftName.trim());
                  setEditingName(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setEditingName(false);
                }}
                className="w-36 rounded border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 text-xs font-medium sm:w-44"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftName(project.name);
                  setEditingName(true);
                }}
                title="Click to rename project"
                className="max-w-[140px] truncate rounded px-1.5 py-2 text-base font-medium text-[var(--text-primary)] lg:py-0.5 lg:text-xs hover:bg-[var(--bg-hover)] cursor-pointer sm:max-w-[200px]"
              >
                {project.name}
                {dirty && <span className="ml-1 text-[var(--accent)]">*</span>}
              </button>
            )}
          </div>
        ) : (
          <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Primary navigation">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium no-underline transition-colors',
                  (location.pathname === link.to || location.pathname.startsWith(`${link.to}/`))
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {/* Center: Studio quick toolbar */}
      {isStudio && (
        <div className="hidden items-center gap-1 lg:flex">
          <IconButton label="Toggle left panel" active={!leftCollapsed} onClick={toggleLeft}>
            <PanelLeft className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="New project" onClick={() => {
            newProject();
            pushToast({ kind: 'info', title: 'Created new project' });
          }}>
            <FilePlus2 className="h-3.5 w-3.5" />
          </IconButton>
          <Link to="/projects">
            <IconButton label="Open projects">
              <FolderOpen className="h-3.5 w-3.5" />
            </IconButton>
          </Link>
          <IconButton label="Save project (Ctrl+S)" onClick={() => void saveProject(true)}>
            <Save className="h-3.5 w-3.5" />
          </IconButton>
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <IconButton label="Undo (Ctrl+Z)" disabled={undoStackLen === 0} onClick={undo}>
            <Undo2 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" disabled={redoStackLen === 0} onClick={redo}>
            <Redo2 className="h-3.5 w-3.5" />
          </IconButton>
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <select
            aria-label="Aspect ratio"
            value={project.canvas.aspectRatioId}
            onChange={(e) => {
              const id = e.target.value;
              const dims = computeAspectPresetDimensions(id, 1080);
              changeAspectRatio(id, dims.width, dims.height, 'fit');
            }}
            className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
          >
            {ASPECT_RATIO_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <select
            aria-label="Preview quality"
            value={previewQuality}
            onChange={(e) => setPreviewQuality(Number(e.target.value) as 0.5 | 0.75 | 1)}
            className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 text-[11px] text-[var(--text-secondary)]"
          >
            <option value={1}>Full Preview</option>
            <option value={0.75}>75% Preview</option>
            <option value={0.5}>50% Fast</option>
          </select>
          <IconButton label="Fullscreen preview (F)" onClick={() => setFullscreenPreview(true)}>
            <Maximize2 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Toggle inspector" active={!rightCollapsed} onClick={toggleRight}>
            <PanelRight className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      )}

      {/* Right: Navigation drawer trigger + Mobile Undo/Save + Shortcuts + Settings + Export */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {isStudio && (
          <div className="flex items-center gap-0.5 lg:hidden">
            <IconButton label="Undo" size="xs" disabled={undoStackLen === 0} onClick={undo}>
              <Undo2 className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton label="Save project" size="xs" onClick={() => void saveProject(true)}>
              <Save className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        )}
        {isStudio && (
          <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Workspace pages">
            <Link to="/" className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">Home</Link>
            <Link to="/gallery" className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">Styles</Link>
            <Link to="/templates" className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">Templates</Link>
            <Link to="/library" className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">Songs</Link>
          </nav>
        )}

        {!isStudio && (
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-8 w-52 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-left text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] xl:flex"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="flex-1">Search the app</span>
            <kbd className="font-sans text-[11px] text-[var(--text-muted)]">{IS_APPLE ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        )}
        <IconButton label="Search the app (Ctrl+K)" onClick={() => setPaletteOpen(true)} className={cn(!isStudio && 'xl:hidden')}>
          <Search className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton label="Keyboard shortcuts" className="hidden lg:inline-flex" onClick={() => setShortcutsDialogOpen(true)}>
          <Keyboard className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton label={isLightUi ? 'Switch to dark theme' : 'Switch to light theme'} onClick={toggleQuickTheme} className={cn(isStudio && 'max-lg:hidden')}>
          {isLightUi ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        </IconButton>
        <Link to="/settings" className="max-lg:hidden">
          <IconButton label="Settings">
            <Settings className="h-3.5 w-3.5" />
          </IconButton>
        </Link>
        <Button
          variant="primary"
          size="sm"
          className={cn(!isStudio && 'max-lg:hidden')}
          onClick={() => {
            setExportDialogOpen(true);
            if (!isStudio) navigate('/studio');
          }}
        >
          <Download className="h-3.5 w-3.5" />
          Export
        </Button>
      </div>
    </header>
  );
}
