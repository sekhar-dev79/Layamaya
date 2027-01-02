import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { APP_THEMES } from '@/config/appThemes';
import { AUDIO_TOOL_LIST, toolPath } from '@/config/audioTools';
import { rankItems, type PaletteItem } from '@/components/layout/paletteItems';
import { cn } from '@/components/common/ui';
import { saveProject } from '@/hooks/useAutosave';
import { applyStyleToProject } from '@/stores/lookActions';
import { useEditorStore } from '@/stores/useEditorStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';
import { VISUALIZATION_CATEGORIES } from '@/types';
import { ALL_VISUALIZERS } from '@/visualizers/registry';

const PAGES: Array<[to: string, title: string, words: string]> = [
  ['/', 'Home', 'start'],
  ['/studio', 'Studio', 'editor canvas video'],
  ['/tools', 'Audio tools', 'convert cut trim mix master'],
  ['/library', 'Songs', 'audio library music upload folder playlist'],
  ['/gallery', 'Visualizer styles', 'gallery'],
  ['/templates', 'Templates', 'layouts looks'],
  ['/projects', 'My projects', 'saved import backup'],
  ['/presets', 'Colors and presets', 'palettes'],
  ['/exports', 'Exports', 'history videos'],
  ['/settings', 'Settings', 'options preferences storage'],
  ['/help', 'Help', 'guide questions'],
];

export function PalettePanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const tracks = useLibraryStore((s) => s.tracks);
  const projects = useProjectStore((s) => s.savedProjects);
  const customTemplates = useProjectStore((s) => s.customTemplates);

  const items = useMemo<PaletteItem[]>(() => {
    const project = useProjectStore.getState;
    const editor = useEditorStore.getState;
    const inStudio = (change: () => void) => () => {
      change();
      navigate('/studio');
    };
    return [
      ...PAGES.map(([to, title, words]): PaletteItem => ({ id: `page:${to}`, group: 'Go to', title, words, run: () => navigate(to) })),
      { id: 'do:new', group: 'Do', title: 'Start a new project', words: 'create blank', run: inStudio(() => project().newProject()) },
      { id: 'do:save', group: 'Do', title: 'Save this project', note: 'Ctrl+S', run: () => void saveProject(true) },
      { id: 'do:export', group: 'Do', title: 'Export a video', note: 'Ctrl+E', words: 'render download mp4 webm gif', run: inStudio(() => editor().setExportDialogOpen(true)) },
      { id: 'do:keys', group: 'Do', title: 'See keyboard shortcuts', words: 'keys', run: () => editor().setShortcutsDialogOpen(true) },
      ...AUDIO_TOOL_LIST.map((t): PaletteItem => ({
        id: `tool:${t.id}`,
        group: 'Audio tools',
        title: t.title,
        note: t.shortDesc,
        words: `${t.keywords} ${t.category}`,
        run: () => navigate(toolPath(t.id)),
      })),
      ...tracks.slice(0, 3000).map((t): PaletteItem => ({
        id: `song:${t.id}`,
        group: 'Songs',
        title: t.metadata.displayTitle,
        note: t.metadata.artist,
        words: t.metadata.album,
        run: inStudio(() => {
          void useLibraryStore.getState().selectTrack(t.id, true);
          project().updateProject((p) => ({ ...p, trackId: t.id }));
        }),
      })),
      ...projects.map((p): PaletteItem => ({
        id: `project:${p.id}`,
        group: 'My projects',
        title: p.name,
        colors: [p.palette.primary, p.palette.secondary],
        run: () => void project().openProjectById(p.id).then(() => navigate('/studio')),
      })),
      ...ALL_VISUALIZERS.map((v): PaletteItem => ({
        id: `style:${v.id}`,
        group: 'Styles',
        title: v.name,
        note: VISUALIZATION_CATEGORIES.find((c) => c.id === v.category)?.label,
        words: v.description,
        run: inStudio(() => applyStyleToProject(v.id)),
      })),
      ...[...customTemplates, ...BUILTIN_TEMPLATES].map((t): PaletteItem => ({
        id: `template:${t.id}`,
        group: 'Templates',
        title: t.name,
        note: t.recommendedAspectRatioId,
        words: `${t.category} ${t.description}`,
        run: inStudio(() => {
          project().applyTemplate(t);
          editor().pushToast({ kind: 'success', title: `Now using ${t.name}`, description: 'Press Ctrl+Z to go back.' });
        }),
      })),
      ...VISUALIZATION_THEMES.map((t): PaletteItem => ({
        id: `theme:${t.id}`,
        group: 'Video colors',
        title: t.name,
        note: t.category,
        words: 'theme palette',
        colors: [t.palette.background, t.palette.primary, t.palette.secondary],
        run: inStudio(() => {
          project().applyTheme(t.id);
          editor().pushToast({ kind: 'success', title: `Now using the ${t.name} colors` });
        }),
      })),
      ...APP_THEMES.map((t): PaletteItem => ({
        id: `app:${t.id}`,
        group: 'App look',
        title: t.label,
        note: t.hint,
        words: `${t.tone} mode theme interface`,
        colors: [t.colors[0], t.colors[2], t.colors[3]],
        run: () => useSettingsStore.getState().updateSettings({ appTheme: t.id }),
      })),
    ];
  }, [navigate, tracks, projects, customTemplates]);

  const shown = useMemo(
    () => (query.trim() ? rankItems(items, query, 6) : [...items.filter((i) => i.group === 'Do'), ...items.filter((i) => i.group === 'Go to')]),
    [items, query],
  );
  const current = Math.min(picked, shown.length - 1);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, shown]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] px-4 sm:px-5">
        <Search className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[current] ? `palette-${current}` : undefined}
          aria-label="Search the app"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !shown.length) return;
            if (e.key === 'ArrowDown') setPicked((current + 1) % shown.length);
            else if (e.key === 'ArrowUp') setPicked((current - 1 + shown.length) % shown.length);
            else if (e.key === 'Enter') run(shown[current]);
            else return;
            e.preventDefault();
          }}
          placeholder="Search tools, styles, templates, colors and songs"
          className="h-16 min-w-0 flex-1 bg-transparent !text-base !outline-none placeholder:text-[var(--text-muted)]"
        />
        <button type="button" aria-label="Close search" onClick={onClose} className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        {shown.length === 0 && (
          <p className="px-3 py-12 text-center text-sm text-[var(--text-secondary)]">Nothing found for “{query.trim()}”. Try a shorter or different word.</p>
        )}
        {shown.map((item, i) => (
          <div key={item.id} role="presentation">
            {(i === 0 || shown[i - 1].group !== item.group) && (
              <div role="presentation" className="px-3 pt-3 pb-1.5 text-xs font-semibold text-[var(--text-muted)] first:pt-2">{item.group}</div>
            )}
            <div
              id={`palette-${i}`}
              role="option"
              aria-selected={i === current}
              onPointerMove={() => i !== current && setPicked(i)}
              onClick={() => run(item)}
              className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm', i === current && 'bg-[var(--accent)]/15')}
            >
              {item.colors && (
                <span className="flex h-5 w-9 shrink-0 overflow-hidden rounded-md border border-[var(--border-strong)]" aria-hidden="true">
                  {item.colors.map((c, n) => <span key={n} className="flex-1" style={{ background: c }} />)}
                </span>
              )}
              <span className="flex min-w-0 items-baseline gap-3 max-sm:flex-col max-sm:gap-0 max-sm:py-1.5">
                <span className="shrink-0 font-medium text-[var(--text-primary)]">{item.title}</span>
                {item.note && <span className="min-w-0 max-w-full truncate text-[13px] text-[var(--text-secondary)]">{item.note}</span>}
              </span>
              {i === current && <CornerDownLeft className="ml-auto h-4 w-4 shrink-0 text-[var(--text-muted)] max-sm:hidden" />}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
