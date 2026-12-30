import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Sparkles,
  LayoutTemplate,
  Image as ImageIcon,
  Type,
  Shapes,
  Layers,
  SlidersHorizontal,
  Bookmark,
  Palette,
  Upload,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Copy,
  ChevronUp,
  ChevronDown,
  Search,
  Shuffle,
  Plus,
  Heart,
  FileText,
  Download,
  AlertTriangle,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle as ShuffleIcon,
  Repeat,
  Repeat1,
  GripVertical,
} from 'lucide-react';
import { endCanvasDrag, startCanvasDrag } from '@/utils/canvasDnd';
import { MULTILINGUAL_FONT_OPTIONS } from '@/config/app';
import { ALL_VISUALIZERS, searchVisualizers } from '@/visualizers/registry';
import { VISUALIZATION_CATEGORIES, type BackgroundStyle, type LayerBlendMode, type ShapeKind, type VisualizationCategory } from '@/types';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';
import { BUILTIN_TEMPLATES, makeImageLayer, makeTextLayer, makeVizLayer } from '@/templates/builtinTemplates';
import { MULTI_VIZ_COMBOS, instantiateComboLayers } from '@/templates/multiCombos';
import { ActiveRecipeBar } from '@/components/editor/ActiveRecipeBar';
import { useEditorStore, type LeftSidebarTab } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';
import { BackgroundPreview, TemplatePreview } from '@/components/visualizer/CompositionPreview';
import { SequencePanel } from '@/components/editor/SequencePanel';
import { DEFAULT_SEQUENCE } from '@/engines/composition/vizSequence';
import { Button, IconButton, SectionTitle, SliderRow, SwitchRow, SelectRow, Badge, cn } from '@/components/common/ui';
import { AudioFxDialog } from '@/components/audio/AudioFxPopover';
import { formatTime, formatBytes } from '@/utils/format';
import { playbackEngine, type PlaybackSnapshot } from '@/engines/playback/playbackEngine';
import { cycleRepeatMode, playNextTrack, playPreviousTrack } from '@/engines/playback/playerQueue';
import { createId } from '@/utils/random';
import { extractPaletteFromImage, isLightColor } from '@/utils/color';
import { buildLyricsFromPlainText, exportLrc, exportSrt, parseLrc, parseSrt } from '@/engines/timeline/lyricsEngine';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { DEFAULT_AUDIO_REACTIVITY, DEFAULT_EFFECT_SETTINGS } from '@/types';

const TABS: Array<{ id: LeftSidebarTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'styles', label: 'Styles', icon: Sparkles },
  { id: 'presets', label: 'Themes', icon: Bookmark },
  { id: 'background', label: 'BG', icon: Palette },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'elements', label: 'Shapes', icon: Shapes },
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'effects', label: 'Effects', icon: SlidersHorizontal },
];

export function LeftSidebar({ hideRailAndRecipe = false }: { hideRailAndRecipe?: boolean } = {}) {
  const leftTab = useEditorStore((s) => s.leftTab);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);

  return (
    <div className={cn('flex h-full overflow-hidden bg-[var(--bg-surface)]', !hideRailAndRecipe && 'border-r border-[var(--border-subtle)]')}>
      {/* Slim Vertical Icon Rail (hidden inside mobile sheet where quick pills already exist) */}
      {!hideRailAndRecipe && (
        <nav
          aria-label="Studio tools"
          className="flex w-14 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-app)] py-2"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = leftTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setLeftTab(t.id)}
                className={cn(
                  'flex w-12 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[9px] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--accent)]/18 text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Active Tool Panel */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!hideRailAndRecipe && <ActiveRecipeBar />}
        <div className={cn('flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2', hideRailAndRecipe && 'hidden')}>
          <h2 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
            {TABS.find((t) => t.id === leftTab)?.label}
          </h2>
          {leftTab === 'styles' && (
            <Badge variant="accent">{ALL_VISUALIZERS.length} styles</Badge>
          )}
          {leftTab === 'templates' && (
            <Badge variant="accent">{BUILTIN_TEMPLATES.length}+</Badge>
          )}
          {leftTab === 'presets' && (
            <Badge variant="accent">{VISUALIZATION_THEMES.length} themes</Badge>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {leftTab === 'audio' && <AudioPanel />}
          {leftTab === 'styles' && <StylesPanel />}
          {leftTab === 'templates' && <TemplatesPanel />}
          {leftTab === 'background' && <BackgroundPanel />}
          {leftTab === 'images' && <ImagesPanel />}
          {leftTab === 'text' && <TextAndLyricsPanel />}
          {leftTab === 'elements' && <ElementsPanel />}
          {leftTab === 'layers' && <LayersPanel />}
          {leftTab === 'effects' && <EffectsPanel />}
          {leftTab === 'presets' && <ThemesAndPresetsPanel />}
        </div>
      </div>
    </div>
  );
}

function AudioPanel() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const tracks = useLibraryStore((s) => s.tracks);
  const linkedFolders = useLibraryStore((s) => s.linkedFolders);
  const linkingFolder = useLibraryStore((s) => s.linkingFolder);
  const needsFolderReconnect = useLibraryStore((s) => s.needsFolderReconnect);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const selectTrack = useLibraryStore((s) => s.selectTrack);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const linkLocalFolder = useLibraryStore((s) => s.linkLocalFolder);
  const linkLocalFolderFromInput = useLibraryStore((s) => s.linkLocalFolderFromInput);
  const reconnectSavedFolders = useLibraryStore((s) => s.reconnectSavedFolders);
  const unlinkFolder = useLibraryStore((s) => s.unlinkFolder);
  const uploading = useLibraryStore((s) => s.uploading);
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata);
  const toggleFavoriteTrack = useLibraryStore((s) => s.toggleFavoriteTrack);
  const updateProject = useProjectStore((s) => s.updateProject);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'uploaded' | 'folder'>('all');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [fxOpen, setFxOpen] = useState(false);
  const [pb, setPb] = useState<PlaybackSnapshot>(() => playbackEngine.getSnapshot());
  useEffect(() => playbackEngine.subscribe(setPb), []);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const res = await uploadAudioFiles(files);
    if (res.added.length > 0) {
      updateProject((p) => ({ ...p, trackId: res.added[0].id }));
      pushToast({ kind: 'success', title: `Imported ${res.added.length} track(s)` });
    }
    res.warnings.forEach((w) => pushToast({ kind: 'warning', title: 'Import notice', description: w }));
    res.errors.forEach((err) => pushToast({ kind: 'error', title: 'Import failed', description: err }));
  };

  const handleLinkFolder = async () => {
    const res = await linkLocalFolder();
    if (res.usedFallback) {
      folderInputRef.current?.click();
      return;
    }
    if (res.cancelled) return;
    if (res.error) {
      pushToast({ kind: 'warning', title: 'Music folder', description: res.error });
    } else if (res.folder) {
      pushToast({
        kind: 'success',
        title: `Linked "${res.folder.name}"`,
        description: `Ready to play ${res.addedCount.toLocaleString()} songs directly from disk (zero copying).`,
      });
    }
  };

  const handleFolderFallback = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const res = linkLocalFolderFromInput(files);
    if (res.error) {
      pushToast({ kind: 'warning', title: 'Music folder', description: res.error });
    } else if (res.folder) {
      pushToast({
        kind: 'success',
        title: `Loaded "${res.folder.name}"`,
        description: `${res.addedCount.toLocaleString()} songs ready to stream directly (zero copying).`,
      });
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = tracks.filter((t) => {
    if (sourceFilter === 'uploaded' && t.isLocalRef) return false;
    if (sourceFilter === 'folder' && !t.isLocalRef) return false;
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.metadata.artist.toLowerCase().includes(q) ||
      t.metadata.album.toLowerCase().includes(q) ||
      (t.relativePath?.toLowerCase().includes(q) ?? false)
    );
  });
  const shown = filtered.slice(0, visibleLimit);
  const localCount = tracks.filter((t) => t.isLocalRef).length;

  return (
    <div className="space-y-2.5">
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm,.aiff"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          handleFolderFallback(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="grid grid-cols-2 gap-1.5">
        <Button
          variant="primary"
          size="xs"
          disabled={linkingFolder}
          onClick={() => void handleLinkFolder()}
          title="Play thousands of local songs directly without copying into browser storage (add multiple folders)"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          {linkingFolder ? 'Scanning...' : linkedFolders.length > 0 ? '+ Add Folder' : 'Music Folder'}
        </Button>
        <Button
          variant="secondary"
          size="xs"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          title="Save specific audio files into browser storage"
        >
          <Upload className="h-3.5 w-3.5" />
          {uploading ? 'Importing...' : 'Upload'}
        </Button>
      </div>

      {/* Compact integrated Music Player controls right inside Audio tab */}
      <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1">
        <IconButton
          size="xs"
          label={pb.shuffle ? 'Shuffle: On' : 'Shuffle: Off'}
          active={pb.shuffle}
          onClick={() => playbackEngine.toggleShuffle()}
        >
          <ShuffleIcon className="h-3 w-3" />
        </IconButton>
        <IconButton size="xs" label="Previous song" onClick={() => void playPreviousTrack(true)}>
          <SkipBack className="h-3.5 w-3.5" />
        </IconButton>
        <button
          type="button"
          aria-label={pb.isPlaying ? 'Pause song' : 'Play song'}
          onClick={() => void playbackEngine.togglePlay()}
          className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer hover:bg-[var(--accent-hover)]"
        >
          {pb.isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 translate-x-[0.5px]" />}
        </button>
        <IconButton size="xs" label="Next song" onClick={() => void playNextTrack(false, true)}>
          <SkipForward className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton
          size="xs"
          label={`Repeat: ${pb.repeatMode === 'track' ? 'One' : pb.repeatMode === 'playlist' ? 'All' : 'Off'}`}
          active={pb.repeatMode !== 'off'}
          onClick={() => cycleRepeatMode()}
        >
          {pb.repeatMode === 'track' ? <Repeat1 className="h-3 w-3" /> : <Repeat className="h-3 w-3" />}
        </IconButton>
        <IconButton
          size="xs"
          label="Audio EQ & Advanced Options"
          active={fxOpen}
          onClick={() => setFxOpen(true)}
        >
          <SlidersHorizontal className="h-3 w-3" />
        </IconButton>
      </div>
      <AudioFxDialog open={fxOpen} onClose={() => setFxOpen(false)} />

      {/* 1-click reconnect banner for saved desktop Chrome/Edge folder handles */}
      {needsFolderReconnect && (
        <button
          type="button"
          onClick={() => {
            void reconnectSavedFolders().then((res) => {
              if (res.reconnected > 0) {
                pushToast({
                  kind: 'success',
                  title: `Reconnected ${res.reconnected} folder(s)`,
                  description: `${res.trackCount.toLocaleString()} songs ready to play.`,
                });
              }
            });
          }}
          className="flex w-full items-center justify-between gap-2 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-1.5 text-left text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20 cursor-pointer"
        >
          <span className="truncate">Reconnect saved music folder(s)</span>
          <RefreshCw className="h-3 w-3 shrink-0" />
        </button>
      )}

      {/* Linked folders chips */}
      {linkedFolders.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {linkedFolders.map((fld) => (
            <div
              key={fld.id}
              className="flex max-w-full items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[9px] text-[var(--text-secondary)]"
            >
              <HardDrive className="h-2.5 w-2.5 shrink-0 text-[var(--accent)]" />
              <span className="truncate max-w-[100px]">{fld.name}</span>
              <span className="font-mono opacity-70">{fld.trackCount}</span>
              <button
                type="button"
                aria-label={`Unlink folder ${fld.name}`}
                onClick={() => void unlinkFolder(fld.id)}
                className="ml-0.5 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Source filter pills when linked songs exist */}
      {localCount > 0 && (
        <div className="flex gap-1 text-[10px]">
          {([
            ['all', `All (${tracks.length})`],
            ['folder', `Folder (${localCount})`],
            ['uploaded', `Saved (${tracks.length - localCount})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSourceFilter(key);
                setVisibleLimit(80);
              }}
              className={cn(
                'rounded px-2 py-0.5 font-medium cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
                sourceFilter === key
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setVisibleLimit(80);
          }}
          placeholder={`Search ${tracks.length} tracks, artist, folder...`}
          className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 pr-2 pl-8 text-xs focus:border-[var(--accent)] focus:outline-none"
        />
      </div>

      <div className="space-y-1.5">
        {shown.map((tr) => {
          const active = tr.id === activeTrackId;
          return (
            <div
              key={tr.id}
              draggable
              onDragStart={(e) => startCanvasDrag(e, { kind: 'audio-track', trackId: tr.id, name: tr.metadata.displayTitle })}
              onDragEnd={endCanvasDrag}
              onClick={() => {
                void selectTrack(tr.id, false);
                updateProject((p) => ({ ...p, trackId: tr.id }));
              }}
              className={cn(
                'rounded-md border p-2 transition-colors cursor-pointer active:cursor-grabbing',
                active
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/10'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 hover:bg-[var(--bg-hover)]',
              )}
            >
              <div className="flex items-start justify-between gap-1.5">
                <button
                  type="button"
                  aria-label={`Play ${tr.metadata.displayTitle}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void selectTrack(tr.id, true);
                    updateProject((p) => ({ ...p, trackId: tr.id }));
                  }}
                  className={cn(
                    'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full cursor-pointer',
                    active ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--accent)] hover:text-white',
                  )}
                >
                  <Play className="h-2.5 w-2.5 translate-x-[0.5px]" />
                </button>
                <div className="min-w-0 flex-1">
                  {editingId === tr.id ? (
                    <input
                      autoFocus
                      value={draftName}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={() => {
                        if (draftName.trim()) {
                          void updateTrackMetadata(tr.id, { name: draftName.trim(), displayTitle: draftName.trim() });
                        }
                        setEditingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="w-full rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] border border-[var(--accent)]"
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingId(tr.id);
                        setDraftName(tr.metadata.displayTitle);
                      }}
                      title="Double-click to rename"
                      className="truncate text-xs font-medium text-[var(--text-primary)]"
                    >
                      {tr.metadata.displayTitle}
                    </div>
                  )}
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    {tr.metadata.durationSec > 0 && <span className="font-mono">{formatTime(tr.metadata.durationSec)}</span>}
                    {tr.metadata.durationSec > 0 && <span>·</span>}
                    <span>{tr.metadata.format}</span>
                    {tr.metadata.sizeBytes > 0 && (
                      <>
                        <span>·</span>
                        <span>{formatBytes(tr.metadata.sizeBytes)}</span>
                      </>
                    )}
                    {tr.isDemo && <Badge>Demo</Badge>}
                    {tr.isLocalRef && <Badge variant="accent">Disk</Badge>}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Favorite track"
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleFavoriteTrack(tr.id);
                  }}
                  className={cn(
                    'p-1 cursor-pointer',
                    tr.favorite ? 'text-rose-400' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Heart className="h-3.5 w-3.5" fill={tr.favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length > visibleLimit && (
          <Button
            variant="outline"
            size="xs"
            className="w-full"
            onClick={() => setVisibleLimit((n) => n + 100)}
          >
            Show more ({(filtered.length - visibleLimit).toLocaleString()} remaining)
          </Button>
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
        Add multiple folders (e.g., Music, Downloads) to build one local player library with zero copying. Browsers block silent full-drive scanning for privacy.
      </p>
    </div>
  );
}

function StylesPanel() {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<VisualizationCategory | 'all'>('all');
  const [showCombos, setShowCombos] = useState(false);
  const project = useProjectStore((s) => s.project);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const addLayer = useProjectStore((s) => s.addLayer);
  const removeLayer = useProjectStore((s) => s.removeLayer);
  const applyMultiCombo = useProjectStore((s) => s.applyMultiCombo);
  const autoArrangeVisualizers = useProjectStore((s) => s.autoArrangeVisualizers);
  const selectedIds = useEditorStore((s) => s.selectedLayerIds);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const pushToast = useEditorStore((s) => s.pushToast);

  const vizLayers = project.layers.filter((l) => l.type === 'visualization');
  const activeVizLayer =
    vizLayers.find((l) => selectedIds.includes(l.id)) ?? vizLayers[0];

  const plugins = searchVisualizers(query, cat);

  const applyPlugin = (pluginId: string) => {
    const found = ALL_VISUALIZERS.find((v) => v.id === pluginId);
    if (!found) return;
    if (activeVizLayer && activeVizLayer.type === 'visualization' && activeVizLayer.sequence?.enabled) {
      // Building a beat sequence: tapping a style adds it, tapping it again takes it out
      updateLayer(activeVizLayer.id, (l) => {
        if (l.type !== 'visualization') return l;
        const sequence = l.sequence ?? DEFAULT_SEQUENCE;
        if (found.id === l.pluginId) return l;
        const has = sequence.items.some((i) => i.pluginId === found.id);
        const items = has
          ? sequence.items.filter((i) => i.pluginId !== found.id)
          : [...sequence.items, { pluginId: found.id, config: { ...found.defaultConfig } }];
        return { ...l, sequence: { ...sequence, items } };
      });
      return;
    }
    if (activeVizLayer && activeVizLayer.type === 'visualization') {
      updateLayer(activeVizLayer.id, (l) =>
        l.type === 'visualization'
          ? { ...l, pluginId: found.id, name: found.name, config: { ...found.defaultConfig } }
          : l,
      );
      selectLayer(activeVizLayer.id);
    } else {
      const layer = makeVizLayer(createId('layer'), found.name, found.id);
      addLayer(layer);
      selectLayer(layer.id);
    }
  };

  const stackPlugin = (pluginId: string) => {
    const found = ALL_VISUALIZERS.find((v) => v.id === pluginId);
    if (!found) return;
    const layer = makeVizLayer(createId('layer'), found.name, found.id, {
      blendMode: 'screen',
      transform: {
        x: 0.5,
        y: 0.48,
        width: 0.94,
        height: 0.62,
        scale: 1,
        rotation: 0,
        opacity: 0.88,
        anchor: 'center',
        flipX: false,
        flipY: false,
        lockAspectRatio: false,
      },
    });
    addLayer(layer);
    selectLayer(layer.id);
    pushToast({ kind: 'success', title: `Layered "${found.name}" on canvas`, description: 'Use Auto-Arrange or drag to position.' });
  };

  return (
    <div className="space-y-2.5">
      {activeVizLayer?.type === 'visualization' && <SequencePanel layer={activeVizLayer} />}

      {/* Active visualizer layers on canvas */}
      {vizLayers.length > 0 && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold text-[var(--text-primary)]">
              On Canvas ({vizLayers.length})
            </span>
            {vizLayers.length >= 2 && (
              <div className="flex gap-1">
                <button type="button" onClick={() => autoArrangeVisualizers('stacked')} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] hover:bg-[var(--bg-hover)] cursor-pointer">Stack</button>
                <button type="button" onClick={() => autoArrangeVisualizers('side-by-side')} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] hover:bg-[var(--bg-hover)] cursor-pointer">Split</button>
                <button type="button" onClick={() => autoArrangeVisualizers('top-bottom')} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] hover:bg-[var(--bg-hover)] cursor-pointer">Rows</button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {vizLayers.map((vl) => {
              const sel = selectedIds.includes(vl.id);
              return (
                <div
                  key={vl.id}
                  onClick={() => selectLayer(vl.id)}
                  className={cn(
                    'flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] cursor-pointer',
                    sel ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--accent)]' : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]',
                  )}
                >
                  <span className="truncate max-w-[120px]">{vl.name}</span>
                  {vizLayers.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${vl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLayer(vl.id);
                      }}
                      className="text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Visualizer Combos drawer toggle */}
      <Button
        size="xs"
        variant={showCombos ? 'primary' : 'outline'}
        className="w-full"
        onClick={() => setShowCombos((v) => !v)}
      >
        <Layers className="h-3 w-3" /> {showCombos ? 'Hide' : 'Show'} Multi-Visualizer Combos ({MULTI_VIZ_COMBOS.length})
      </Button>

      {showCombos && (
        <div className="grid grid-cols-1 gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-app)]/70 p-2">
          {MULTI_VIZ_COMBOS.map((combo) => (
            <button
              key={combo.id}
              type="button"
              onClick={() => {
                const layers = instantiateComboLayers(combo);
                applyMultiCombo(layers);
                if (layers[0]) selectLayer(layers[0].id);
                pushToast({ kind: 'success', title: `Loaded "${combo.name}"`, description: `${layers.length} visualizers layered on canvas.` });
              }}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left hover:border-[var(--accent)]/70 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-semibold text-[var(--text-primary)]">{combo.name}</span>
                <Badge variant="accent">{combo.layers.length}×</Badge>
              </div>
              <div className="mt-0.5 text-[9px] text-[var(--text-muted)]">{combo.description}</div>
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${ALL_VISUALIZERS.length} styles...`}
          className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 pr-2 pl-8 text-xs focus:border-[var(--accent)] focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCat('all')}
          className={cn(
            'rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5',
            cat === 'all' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
          )}
        >
          All
        </button>
        {VISUALIZATION_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCat(c.id)}
            className={cn(
              'rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5',
              cat === c.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
            )}
          >
            {c.shortLabel}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {plugins.map((plugin) => {
          const isMain = activeVizLayer?.type === 'visualization' && activeVizLayer.pluginId === plugin.id;
          const sequence = activeVizLayer?.type === 'visualization' && activeVizLayer.sequence?.enabled ? activeVizLayer.sequence : null;
          const place = !sequence ? 0 : isMain ? 1 : sequence.items.findIndex((i) => i.pluginId === plugin.id) + 2;
          const inSequence = place > (isMain ? 0 : 1);
          const isCurrent = isMain || inSequence;
          return (
            <div
              key={plugin.id}
              draggable
              onDragStart={(e) => startCanvasDrag(e, { kind: 'style', pluginId: plugin.id, name: plugin.name })}
              onDragEnd={endCanvasDrag}
              onClick={() => applyPlugin(plugin.id)}
              role="button"
              tabIndex={0}
              title={`Click to swap, + to layer, or drag "${plugin.name}" straight onto canvas`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') applyPlugin(plugin.id);
              }}
              className={cn(
                'group overflow-hidden rounded-md border text-left transition-all cursor-grab active:cursor-grabbing',
                isCurrent
                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/50'
                  : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
              )}
            >
              <div className="relative aspect-video w-full bg-black">
                <VisualizerMiniPreview
                  plugin={plugin}
                  palette={project.palette}
                  width={160}
                  height={90}
                  className="h-full w-full block"
                />
                {inSequence && (
                  <span className="absolute bottom-1 left-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-xs font-bold text-[var(--accent-fg)]">
                    {place}
                  </span>
                )}
                {plugin.is3D && (
                  <span className="absolute top-1 left-1 rounded bg-black/75 px-1 py-0.5 text-[8px] font-bold text-cyan-300">
                    3D
                  </span>
                )}
                {!sequence && <button
                  type="button"
                  title={`Stack "${plugin.name}" as extra visualizer`}
                  aria-label={`Add ${plugin.name} layer`}
                  onClick={(e) => {
                    e.stopPropagation();
                    stackPlugin(plugin.id);
                  }}
                  className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded bg-black/75 text-white hover:bg-[var(--accent)] cursor-pointer transition-colors"
                >
                  <Plus className="h-3 w-3" />
                </button>}
              </div>
              <div className="bg-[var(--bg-elevated)] px-1.5 py-1">
                <div className="truncate text-[10px] font-medium text-[var(--text-primary)]">{plugin.name}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TemplatesPanel() {
  const activeTemplateId = useProjectStore((s) => s.project.templateId);
  const customTemplates = useProjectStore((s) => s.customTemplates);
  const applyTemplate = useProjectStore((s) => s.applyTemplate);
  const saveCustomTemplate = useProjectStore((s) => s.saveCustomTemplate);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('All');
  const [keepStyle, setKeepStyle] = useState(false);
  const [keepTheme, setKeepTheme] = useState(false);

  const all = [...customTemplates, ...BUILTIN_TEMPLATES];
  const categories = ['All', ...Array.from(new Set(all.map((t) => t.category)))];
  const filtered = all.filter((t) => {
    if (cat !== 'All' && t.category !== cat) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-2.5">
      <div className="rounded-md border border-cyan-500/20 bg-cyan-500/8 px-2 py-1.5 space-y-1.5 text-[10px] text-[var(--text-secondary)]">
        <div>Choose a layout template. Toggle below to keep your chosen Style or Color Theme:</div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setKeepStyle((v) => !v)}
            className={cn(
              'rounded-full border px-2 py-0.5 font-medium cursor-pointer transition-colors',
              keepStyle
                ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]',
            )}
          >
            {keepStyle ? '✓ Keep Style' : 'Replace Style'}
          </button>
          <button
            type="button"
            onClick={() => setKeepTheme((v) => !v)}
            className={cn(
              'rounded-full border px-2 py-0.5 font-medium cursor-pointer transition-colors',
              keepTheme
                ? 'border-[var(--accent-secondary)] bg-[var(--accent-secondary)]/20 text-[var(--accent-secondary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]',
            )}
          >
            {keepTheme ? '✓ Keep Theme' : 'Replace Theme'}
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${all.length} templates...`}
          className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 pr-2 pl-8 text-xs focus:border-[var(--accent)] focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap gap-1">
        {categories.slice(0, 10).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={cn(
              'rounded px-1.5 py-0.5 text-[9px] font-medium cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
              cat === c ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
            )}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Save current as template..."
          className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 text-xs"
        />
        <Button
          size="xs"
          variant="primary"
          onClick={() => {
            if (!name.trim()) return;
            void saveCustomTemplate(name.trim(), 'Custom', 'Saved studio composition.');
            setName('');
            pushToast({ kind: 'success', title: 'Template saved' });
          }}
        >
          Save
        </Button>
      </div>
      <div className="space-y-2">
        {filtered.map((tpl) => {
          const isActive = activeTemplateId === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              draggable
              onDragStart={(e) => startCanvasDrag(e, { kind: 'template', templateId: tpl.id, name: tpl.name, keepStyle, keepTheme })}
              onDragEnd={endCanvasDrag}
              title={`Click or drag "${tpl.name}" onto canvas`}
              onClick={() => {
                applyTemplate(tpl, { keepStyle, keepTheme });
                pushToast({
                  kind: 'info',
                  title: `Applied "${tpl.name}"`,
                  description: `${keepStyle ? 'Style kept' : 'Style updated'} · ${keepTheme ? 'Theme kept' : 'Theme updated'} (Undo: Ctrl+Z).`,
                });
              }}
              className={cn(
                'w-full overflow-hidden rounded-md border bg-[var(--bg-elevated)] text-left transition-colors cursor-grab active:cursor-grabbing',
                isActive ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/45' : 'border-[var(--border-subtle)] hover:border-[var(--accent)]/60',
              )}
            >
              <TemplatePreview template={tpl} />
              <div className="p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">{tpl.name}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {isActive && <Badge variant="accent">Active</Badge>}
                    <Badge>{tpl.recommendedAspectRatioId}</Badge>
                  </div>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[10px] text-[var(--text-muted)]">{tpl.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SOCIAL_BG_SWATCHES: Array<{ style: BackgroundStyle; label: string; polarity: 'dark' | 'light' }> = [
  { style: 'concert-haze-dark', label: 'Concert Haze', polarity: 'dark' },
  { style: 'vinyl-grooves-dark', label: 'Vinyl Grooves', polarity: 'dark' },
  { style: 'sheet-music-dark', label: 'Sheet Music', polarity: 'dark' },
  { style: 'temple-glow-dark', label: 'Temple Glow', polarity: 'dark' },
  { style: 'neon-rain-dark', label: 'Neon Rain', polarity: 'dark' },
  { style: 'studio-foam-dark', label: 'Studio Foam', polarity: 'dark' },
  { style: 'light-sheet-music', label: 'Score Paper', polarity: 'light' },
  { style: 'light-raga-dawn', label: 'Raga Dawn', polarity: 'light' },
  { style: 'obsidian-liquid-gold', label: 'Liquid Gold', polarity: 'dark' },
  { style: 'holographic-silk-dark', label: 'Holo Silk', polarity: 'dark' },
  { style: 'prism-refraction-dark', label: 'Prism Rays', polarity: 'dark' },
  { style: 'cyber-tunnel-grid', label: 'Cyber Matrix', polarity: 'dark' },
  { style: 'chromatic-smoke-dark', label: 'Chroma Smoke', polarity: 'dark' },
  { style: 'midnight-voronoi-dark', label: 'Crystal Mesh', polarity: 'dark' },
  { style: 'cyber-circuit', label: 'Cyber Circuit', polarity: 'dark' },
  { style: 'liquid-marble-dark', label: 'Liquid Marble', polarity: 'dark' },
  { style: 'glass-prism-dark', label: 'Glass Prisms', polarity: 'dark' },
  { style: 'stage-horizon-dark', label: 'Sunset Horizon', polarity: 'dark' },
  { style: 'velvet-nebula', label: 'Velvet Nebula', polarity: 'dark' },
  { style: 'carbon-weave', label: 'Carbon Weave', polarity: 'dark' },
  { style: 'light-liquid-marble', label: 'Liquid Marble', polarity: 'light' },
  { style: 'light-prism-crystal', label: 'Prism Glass', polarity: 'light' },
  { style: 'light-cyber-blueprint', label: 'Cyber Grid', polarity: 'light' },
  { style: 'light-holo-pearl', label: 'Holo Pearl', polarity: 'light' },
  { style: 'light-terrazzo-modern', label: 'Terrazzo', polarity: 'light' },
  { style: 'light-golden-silk', label: 'Golden Silk', polarity: 'light' },
  { style: 'light-alabaster', label: 'Silk Alabaster', polarity: 'light' },
  { style: 'light-pastel-aurora', label: 'Pastel Aurora', polarity: 'light' },
  { style: 'light-editorial-grid', label: 'Editorial Grid', polarity: 'light' },
  { style: 'light-marble-paper', label: 'Marble Paper', polarity: 'light' },
  { style: 'light-sunburst', label: 'Soft Sunburst', polarity: 'light' },
  { style: 'light-minimal-waves', label: 'Minimal Waves', polarity: 'light' },
];

function BackgroundPanel() {
  const project = useProjectStore((s) => s.project);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const updateProject = useProjectStore((s) => s.updateProject);
  const uploadAsset = useLibraryStore((s) => s.uploadAsset);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [swatchFilter, setSwatchFilter] = useState<'all' | 'dark' | 'light'>('all');
  const imgInput = useRef<HTMLInputElement | null>(null);
  const vidInput = useRef<HTMLInputElement | null>(null);

  const bg = project.layers.find((l) => l.type === 'background');
  if (!bg || bg.type !== 'background') {
    return <p className="text-xs text-[var(--text-muted)]">No background layer present.</p>;
  }

  const isCurrentlyLight =
    bg.style.startsWith('light-') ||
    (bg.style === 'solid' && isLightColor(bg.solidColor)) ||
    ((bg.style === 'linear-gradient' || bg.style === 'radial-gradient') &&
      bg.gradient.stops.length > 0 &&
      bg.gradient.stops.every((s) => isLightColor(s.color)));

  const patchBg = (patch: Partial<typeof bg>, key?: string) => {
    updateLayer(bg.id, (l) => (l.type === 'background' ? { ...l, ...patch } : l), key);
  };

  const applyBgStyleWithPolarity = (style: BackgroundStyle) => {
    const nextLight = style.startsWith('light-');
    const switchingPolarity = nextLight !== isCurrentlyLight && (nextLight || isCurrentlyLight);
    if (switchingPolarity && style !== 'solid' && style !== 'transparent' && style !== 'image' && style !== 'video' && style !== 'artwork' && style !== 'blurred-artwork') {
      const targetBg = nextLight ? '#f7f4fb' : '#050507';
      const targetInk = nextLight ? '#1a1523' : '#f8fafc';
      updateProject((p) => ({
        ...p,
        palette: { ...p.palette, background: targetBg, text: targetInk },
        layers: p.layers.map((l) => {
          if (l.id === bg.id && l.type === 'background') {
            return { ...l, style, solidColor: targetBg, vignette: nextLight ? 0 : Math.max(l.vignette, 0.25) };
          }
          if ((l.type === 'text' || l.type === 'watermark') && !l.useGradient) {
            if (nextLight && isLightColor(l.color)) return { ...l, color: '#1a1523' };
            if (!nextLight && !isLightColor(l.color)) return { ...l, color: '#f8fafc' };
          }
          return l;
        }),
      }));
      return;
    }
    patchBg({ style });
  };

  const setCanvasPolarity = (polarity: 'dark' | 'light') => {
    const wantLight = polarity === 'light';
    const nextStyle: BackgroundStyle = wantLight
      ? (bg.style.startsWith('light-') ? bg.style : 'light-pastel-aurora')
      : (bg.style.startsWith('light-') ? 'stage-horizon-dark' : bg.style === 'solid' && isLightColor(bg.solidColor) ? 'solid' : bg.style);
    const targetBg = wantLight ? '#f7f4fb' : '#050507';
    const targetInk = wantLight ? '#1a1523' : '#f8fafc';
    updateProject((p) => ({
      ...p,
      palette: { ...p.palette, background: targetBg, text: targetInk },
      layers: p.layers.map((l) => {
        if (l.id === bg.id && l.type === 'background') {
          return { ...l, style: nextStyle, solidColor: targetBg, vignette: wantLight ? 0 : 0.28 };
        }
        if ((l.type === 'text' || l.type === 'watermark') && !l.useGradient) {
          return { ...l, color: wantLight ? (isLightColor(l.color) ? '#1a1523' : l.color) : (!isLightColor(l.color) ? '#f8fafc' : l.color) };
        }
        return l;
      }),
    }));
  };

  return (
    <div className="space-y-3">
      {/* Dark / Light Canvas Polarity Switch */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
          <span className="font-medium">Canvas Tone</span>
          <span className="text-[9px] text-[var(--text-muted)]">Auto-adapts text &amp; glow</span>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5">
          <button
            type="button"
            onClick={() => setCanvasPolarity('dark')}
            className={cn(
              'rounded px-2 py-1 text-[10px] font-semibold cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
              !isCurrentlyLight ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
            )}
          >
            Dark Mode BG
          </button>
          <button
            type="button"
            onClick={() => setCanvasPolarity('light')}
            className={cn(
              'rounded px-2 py-1 text-[10px] font-semibold cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
              isCurrentlyLight ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
            )}
          >
            Light Mode BG
          </button>
        </div>
      </div>

      {/* Curated Social-Media Quick Swatches */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] font-semibold text-[var(--text-secondary)]">Backgrounds ({SOCIAL_BG_SWATCHES.length})</span>
          <div className="flex gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[9px]">
            {(['all', 'dark', 'light'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSwatchFilter(f)}
                className={cn(
                  'rounded px-1.5 py-0.5 font-medium capitalize cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
                  swatchFilter === f ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                )}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1.5 pr-0.5">
          {SOCIAL_BG_SWATCHES.filter((sw) => swatchFilter === 'all' || sw.polarity === swatchFilter).map((sw) => {
            const active = bg.style === sw.style;
            return (
              <button
                key={sw.style}
                type="button"
                draggable
                onDragStart={(e) => startCanvasDrag(e, { kind: 'background', bgStyle: sw.style, name: sw.label })}
                onDragEnd={endCanvasDrag}
                title={`Click or drag "${sw.label}" background onto canvas`}
                onClick={() => applyBgStyleWithPolarity(sw.style)}
                className={cn(
                  'group relative overflow-hidden rounded-md border text-left cursor-grab active:cursor-grabbing',
                  active ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/60' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
                )}
              >
                <BackgroundPreview style={sw.style} palette={project.palette} />
                <div
                  className={cn(
                    'truncate px-1 py-0.5 text-[9px] font-medium',
                    sw.polarity === 'light' ? 'bg-white/90 text-slate-800' : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]',
                  )}
                >
                  {sw.label}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <SelectRow<BackgroundStyle>
        label="Background Style"
        value={bg.style}
        options={[
          { label: 'Solid Color', value: 'solid' },
          { label: 'Transparent (WebM / PNG)', value: 'transparent' },
          { label: 'Linear Gradient', value: 'linear-gradient' },
          { label: 'Radial Gradient', value: 'radial-gradient' },
          { label: 'Animated Gradient', value: 'animated-gradient' },
          { label: 'Audio-Reactive Gradient', value: 'audio-reactive' },
          { label: 'Album Artwork', value: 'artwork' },
          { label: 'Blurred Artwork', value: 'blurred-artwork' },
          { label: 'Uploaded Image', value: 'image' },
          { label: 'Uploaded Video (Muted)', value: 'video' },
          { label: 'Dark · Concert Haze', value: 'concert-haze-dark' },
          { label: 'Dark · Vinyl Grooves', value: 'vinyl-grooves-dark' },
          { label: 'Dark · Sheet Music', value: 'sheet-music-dark' },
          { label: 'Dark · Temple Glow', value: 'temple-glow-dark' },
          { label: 'Dark · Neon Rain', value: 'neon-rain-dark' },
          { label: 'Dark · Studio Foam', value: 'studio-foam-dark' },
          { label: 'Light · Score Paper', value: 'light-sheet-music' },
          { label: 'Light · Raga Dawn', value: 'light-raga-dawn' },
          { label: 'Dark · Liquid Gold Marble', value: 'obsidian-liquid-gold' },
          { label: 'Dark · Holographic Silk', value: 'holographic-silk-dark' },
          { label: 'Dark · Prism Refraction Rays', value: 'prism-refraction-dark' },
          { label: 'Dark · Cyber Matrix Tunnel', value: 'cyber-tunnel-grid' },
          { label: 'Dark · Chromatic Smoke', value: 'chromatic-smoke-dark' },
          { label: 'Dark · Crystal Voronoi Mesh', value: 'midnight-voronoi-dark' },
          { label: 'Dark · Cyber Circuit', value: 'cyber-circuit' },
          { label: 'Dark · Liquid Marble', value: 'liquid-marble-dark' },
          { label: 'Dark · Glass Prisms', value: 'glass-prism-dark' },
          { label: 'Dark · Sunset Horizon', value: 'stage-horizon-dark' },
          { label: 'Dark · Velvet Nebula', value: 'velvet-nebula' },
          { label: 'Dark · Carbon Weave', value: 'carbon-weave' },
          { label: 'Dark · Starfield', value: 'starfield' },
          { label: 'Dark · Bokeh Glow', value: 'bokeh' },
          { label: 'Dark · Geometric Grid', value: 'geometric' },
          { label: 'Dark · Aurora Mesh (Animated)', value: 'aurora-mesh' },
          { label: 'Dark · Dot Grid Pattern', value: 'dot-grid' },
          { label: 'Dark · Diagonal Lines', value: 'diagonal-lines' },
          { label: 'Dark · Radial Rays', value: 'radial-rays' },
          { label: 'Dark · Wave Mesh Lines', value: 'wave-mesh' },
          { label: 'Dark · 3D Floor Grid (Stage)', value: 'floor-grid' },
          { label: 'Dark · Spotlight Beams', value: 'spotlight-beams' },
          { label: 'Dark · Concentric Beat Rings', value: 'concentric-rings' },
          { label: 'Dark · Honeycomb Hex Pattern', value: 'hex-pattern' },
          { label: 'Dark · Floating Particles', value: 'particles' },
          { label: 'Dark · Noise Texture', value: 'noise' },
          { label: 'Light · Liquid Marble', value: 'light-liquid-marble' },
          { label: 'Light · Prism Glass', value: 'light-prism-crystal' },
          { label: 'Light · Cyber Blueprint Grid', value: 'light-cyber-blueprint' },
          { label: 'Light · Holographic Pearl', value: 'light-holo-pearl' },
          { label: 'Light · Modern Terrazzo', value: 'light-terrazzo-modern' },
          { label: 'Light · Golden Silk', value: 'light-golden-silk' },
          { label: 'Light · Silk Alabaster', value: 'light-alabaster' },
          { label: 'Light · Pastel Aurora', value: 'light-pastel-aurora' },
          { label: 'Light · Editorial Grid', value: 'light-editorial-grid' },
          { label: 'Light · Marble Paper', value: 'light-marble-paper' },
          { label: 'Light · Soft Sunburst', value: 'light-sunburst' },
          { label: 'Light · Minimal Waves', value: 'light-minimal-waves' },
        ]}
        onChange={applyBgStyleWithPolarity}
      />

      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">Base Color</span>
        <input
          type="color"
          value={bg.solidColor}
          onChange={(e) => {
            const hex = e.target.value;
            const light = isLightColor(hex);
            updateProject((p) => ({
              ...p,
              palette: { ...p.palette, background: hex, text: light ? '#1a1523' : '#f8fafc' },
              layers: p.layers.map((l) => (l.id === bg.id && l.type === 'background' ? { ...l, solidColor: hex } : l)),
            }), 'bg-color');
          }}
          className="h-7 w-12 cursor-pointer rounded border border-[var(--border-subtle)] bg-transparent"
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <input
          ref={imgInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const res = await uploadAsset(f, 'image');
            if (res.asset) {
              patchBg({ style: 'image', assetId: res.asset.id });
              pushToast({ kind: 'success', title: 'Background image loaded' });
            } else if (res.error) pushToast({ kind: 'error', title: res.error });
          }}
        />
        <input
          ref={vidInput}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const res = await uploadAsset(f, 'video');
            if (res.asset) {
              patchBg({ style: 'video', assetId: res.asset.id, videoMuted: true });
              pushToast({ kind: 'success', title: 'Background video loaded (audio muted)' });
            } else if (res.error) pushToast({ kind: 'error', title: res.error });
          }}
        />
        <Button size="xs" onClick={() => imgInput.current?.click()}>
          <Upload className="h-3 w-3" /> Image
        </Button>
        <Button size="xs" onClick={() => vidInput.current?.click()}>
          <Upload className="h-3 w-3" /> Video
        </Button>
      </div>

      <SelectRow
        label="Fit Mode"
        value={bg.fitMode}
        options={[
          { label: 'Cover', value: 'cover' },
          { label: 'Contain', value: 'contain' },
          { label: 'Stretch', value: 'stretch' },
          { label: 'Original', value: 'original' },
        ]}
        onChange={(fitMode) => patchBg({ fitMode })}
      />

      <SectionTitle>Adjustments</SectionTitle>
      <SliderRow label="Blur" value={bg.blur} min={0} max={50} step={1} unit="px" defaultValue={0} onChange={(blur) => patchBg({ blur }, 'bg-blur')} />
      <SliderRow label="Brightness" value={bg.brightness} min={0.1} max={2} step={0.05} defaultValue={1} onChange={(brightness) => patchBg({ brightness }, 'bg-bright')} />
      <SliderRow label="Contrast" value={bg.contrast} min={0.2} max={2} step={0.05} defaultValue={1} onChange={(contrast) => patchBg({ contrast }, 'bg-contrast')} />
      <SliderRow label="Saturation" value={bg.saturation} min={0} max={2} step={0.05} defaultValue={1} onChange={(saturation) => patchBg({ saturation }, 'bg-sat')} />
      <SliderRow label="Hue Rotate" value={bg.hue} min={-180} max={180} step={1} unit="°" defaultValue={0} onChange={(hue) => patchBg({ hue }, 'bg-hue')} />
      <SliderRow label="Audio Pulse" value={bg.audioPulse} min={0} max={1} step={0.05} defaultValue={0.4} onChange={(audioPulse) => patchBg({ audioPulse }, 'bg-pulse')} />
      <SliderRow label="Overlay Dim" value={bg.overlayOpacity} min={0} max={0.95} step={0.02} defaultValue={0} onChange={(overlayOpacity) => patchBg({ overlayOpacity }, 'bg-dim')} />
      <SliderRow label="Vignette" value={bg.vignette} min={0} max={1} step={0.02} defaultValue={0.3} onChange={(vignette) => patchBg({ vignette }, 'bg-vig')} />
    </div>
  );
}

function ImagesPanel() {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const assets = useLibraryStore((s) => s.assets).filter((a) => a.kind === 'image');
  const uploadAsset = useLibraryStore((s) => s.uploadAsset);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata);
  const addLayer = useProjectStore((s) => s.addLayer);
  const applyPalette = useProjectStore((s) => s.applyPalette);
  const project = useProjectStore((s) => s.project);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const pushToast = useEditorStore((s) => s.pushToast);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const res = await uploadAsset(file, 'image');
    if (res.asset) {
      const layer = makeImageLayer(createId('layer'), res.asset.name.slice(0, 20), {
        source: 'asset',
        assetId: res.asset.id,
        mask: 'circle',
      });
      addLayer(layer);
      selectLayer(layer.id);
      pushToast({ kind: 'success', title: 'Added image layer' });
    } else if (res.error) pushToast({ kind: 'error', title: res.error });
  };

  const setAsArtwork = async (file: File | undefined) => {
    if (!file || !activeTrackId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      await updateTrackMetadata(activeTrackId, { artworkDataUrl: dataUrl });
      // Auto-offer color palette extraction
      const img = new Image();
      img.onload = () => {
        const colors = extractPaletteFromImage(img);
        if (colors.length >= 2) {
          pushToast({
            kind: 'success',
            title: 'Album artwork updated',
            description: 'Click "Match Colors to Artwork" anytime to sync the palette.',
          });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const matchArtworkColors = () => {
    const tr = useLibraryStore.getState().tracks.find((t) => t.id === activeTrackId);
    if (!tr?.metadata.artworkDataUrl) {
      pushToast({ kind: 'warning', title: 'No artwork found on active track' });
      return;
    }
    const img = new Image();
    img.onload = () => {
      const cols = extractPaletteFromImage(img);
      applyPalette({
        ...project.palette,
        id: createId('pal'),
        name: 'Artwork Palette',
        primary: cols[0],
        secondary: cols[1] ?? cols[0],
        accent: cols[2] ?? cols[0],
        gradient: cols.slice(0, 4).map((c, i, arr) => ({
          offset: i / Math.max(1, arr.length - 1),
          color: c,
        })),
      });
      pushToast({ kind: 'success', title: 'Matched palette to album artwork' });
    };
    img.src = tr.metadata.artworkDataUrl;
  };

  return (
    <div className="space-y-2.5">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          void handleUpload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button variant="primary" className="w-full" onClick={() => fileRef.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> Add Image Layer
      </Button>
      <label className="block">
        <span className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)]">
          <ImageIcon className="h-3.5 w-3.5" /> Set Track Album Artwork
        </span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            void setAsArtwork(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      <Button variant="outline" className="w-full" onClick={matchArtworkColors}>
        <Palette className="h-3.5 w-3.5" /> Match Colors to Artwork
      </Button>
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => {
          const l = makeImageLayer(createId('layer'), 'Album Artwork Layer', { source: 'artwork', mask: 'circle' });
          addLayer(l);
          selectLayer(l.id);
        }}
      >
        <Plus className="h-3.5 w-3.5" /> Add Floating Artwork Layer
      </Button>

      {assets.length > 0 && (
        <>
          <SectionTitle>Uploaded Images</SectionTitle>
          <div className="space-y-1">
            {assets.map((a) => (
              <button
                key={a.id}
                type="button"
                draggable
                onDragStart={(e) => startCanvasDrag(e, { kind: 'image-asset', assetId: a.id, name: a.name })}
                onDragEnd={endCanvasDrag}
                title={`Click or drag "${a.name}" onto canvas`}
                onClick={() => {
                  const l = makeImageLayer(createId('layer'), a.name.slice(0, 20), { source: 'asset', assetId: a.id });
                  addLayer(l);
                  selectLayer(l.id);
                }}
                className="flex w-full items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[11px] hover:bg-[var(--bg-hover)] cursor-grab active:cursor-grabbing"
              >
                <span className="truncate">{a.name}</span>
                <span className="text-[10px] text-[var(--text-muted)]">+</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function TextAndLyricsPanel() {
  const project = useProjectStore((s) => s.project);
  const addLayer = useProjectStore((s) => s.addLayer);
  const updateProject = useProjectStore((s) => s.updateProject);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const uploadAsset = useLibraryStore((s) => s.uploadAsset);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [lyricDraft, setLyricDraft] = useState('');
  const fontRef = useRef<HTMLInputElement | null>(null);
  const lrcRef = useRef<HTMLInputElement | null>(null);

  const quickAdd = (source: 'track-title' | 'artist-name' | 'custom' | 'watermark' | 'timestamp' | 'lyrics', label: string, text: string, y: number) => {
    const layer = makeTextLayer(createId('layer'), label, source, text, {
      fontFamily: MULTILINGUAL_FONT_OPTIONS[0].value,
      fontSize: source === 'watermark' ? 2.4 : source === 'timestamp' ? 2.8 : 4.2,
      transform: {
        x: 0.5,
        y,
        width: 0.85,
        height: 0.08,
        scale: 1,
        rotation: 0,
        opacity: source === 'watermark' ? 0.6 : 1,
        anchor: 'center',
        flipX: false,
        flipY: false,
        lockAspectRatio: false,
      },
    });
    addLayer(layer);
    selectLayer(layer.id);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5">
        {([
          ['track-title', 'Track Title', 'Track Title', 0.78, '+ Track Title'],
          ['artist-name', 'Artist Name', 'Artist', 0.84, '+ Artist'],
          ['custom', 'Custom Text', 'Your Text Here', 0.2, '+ Custom Text'],
          ['watermark', 'Watermark', '@yourhandle', 0.94, '+ Watermark'],
          ['timestamp', 'Timestamp', '0:00', 0.9, '+ Timestamp'],
          ['lyrics', 'Lyrics Line', '', 0.7, '+ Lyrics Layer'],
        ] as const).map(([src, label, defaultText, y, btnLabel]) => (
          <Button
            key={src}
            size="xs"
            draggable
            onDragStart={(e) => startCanvasDrag(e, { kind: 'text', source: src, label, defaultText })}
            onDragEnd={endCanvasDrag}
            title={`Click or drag "${label}" directly onto canvas`}
            className="cursor-grab active:cursor-grabbing"
            onClick={() => quickAdd(src, label, defaultText, y)}
          >
            {btnLabel}
          </Button>
        ))}
      </div>

      <input
        ref={fontRef}
        type="file"
        accept=".woff2,.woff,.ttf,.otf"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const res = await uploadAsset(f, 'font');
          if (res.asset) pushToast({ kind: 'success', title: `Loaded font "${res.asset.fontFamily}"` });
          else if (res.error) pushToast({ kind: 'error', title: res.error });
        }}
      />
      <Button variant="outline" size="xs" className="w-full" onClick={() => fontRef.current?.click()}>
        <Upload className="h-3 w-3" /> Upload Custom Font (TTF/OTF/WOFF2)
      </Button>

      <SectionTitle action={
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => triggerBlobDownload(new Blob([exportLrc(project.lyrics)], { type: 'text/plain' }), 'lyrics.lrc')}
            disabled={project.lyrics.length === 0}
            className="text-[10px] text-[var(--accent-secondary)] disabled:opacity-40 cursor-pointer"
          >
            LRC
          </button>
          <button
            type="button"
            onClick={() => triggerBlobDownload(new Blob([exportSrt(project.lyrics)], { type: 'text/plain' }), 'lyrics.srt')}
            disabled={project.lyrics.length === 0}
            className="text-[10px] text-[var(--accent-secondary)] disabled:opacity-40 cursor-pointer"
          >
            SRT
          </button>
        </div>
      }>
        Synchronized Lyrics ({project.lyrics.length})
      </SectionTitle>

      <input
        ref={lrcRef}
        type="file"
        accept=".lrc,.srt,.txt"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const text = await f.text();
          const parsed = f.name.toLowerCase().endsWith('.srt')
            ? parseSrt(text)
            : f.name.toLowerCase().endsWith('.lrc')
              ? parseLrc(text)
              : buildLyricsFromPlainText(text, 0, 3.5);
          updateProject((p) => ({ ...p, lyrics: parsed }));
          pushToast({ kind: 'success', title: `Imported ${parsed.length} lyric lines` });
        }}
      />
      <Button size="xs" variant="secondary" className="w-full" onClick={() => lrcRef.current?.click()}>
        <FileText className="h-3 w-3" /> Import LRC / SRT / TXT
      </Button>

      <textarea
        value={lyricDraft}
        onChange={(e) => setLyricDraft(e.target.value)}
        rows={3}
        placeholder="Paste lyrics (multilingual Unicode supported: తెలుగు, हिन्दी, தமிழ்...)"
        className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2 text-xs focus:border-[var(--accent)] focus:outline-none"
      />
      <Button
        size="xs"
        variant="primary"
        className="w-full"
        onClick={() => {
          if (!lyricDraft.trim()) return;
          const lines = buildLyricsFromPlainText(lyricDraft, 0, 3.5);
          updateProject((p) => ({ ...p, lyrics: lines }));
          setLyricDraft('');
          pushToast({ kind: 'info', title: `Added ${lines.length} manual lyric lines`, description: 'Adjust timestamps below.' });
        }}
      >
        Replace Lyrics Lines
      </Button>

      <div className="max-h-48 space-y-1.5 overflow-y-auto">
        {project.lyrics.map((l, idx) => (
          <div key={l.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1.5 space-y-1">
            <input
              value={l.text}
              onChange={(e) =>
                updateProject((p) => ({
                  ...p,
                  lyrics: p.lyrics.map((item) => (item.id === l.id ? { ...item, text: e.target.value } : item)),
                }))
              }
              className="w-full bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <input
                type="number"
                step={0.1}
                value={l.startTime}
                onChange={(e) =>
                  updateProject((p) => ({
                    ...p,
                    lyrics: p.lyrics.map((it) => (it.id === l.id ? { ...it, startTime: Number(e.target.value) || 0 } : it)),
                  }))
                }
                className="w-12 rounded bg-[var(--bg-elevated)] px-1 font-mono"
              />
              <span>–</span>
              <input
                type="number"
                step={0.1}
                value={l.endTime}
                onChange={(e) =>
                  updateProject((p) => ({
                    ...p,
                    lyrics: p.lyrics.map((it) => (it.id === l.id ? { ...it, endTime: Number(e.target.value) || 0 } : it)),
                  }))
                }
                className="w-12 rounded bg-[var(--bg-elevated)] px-1 font-mono"
              />
              <button
                type="button"
                aria-label={`Remove lyric ${idx + 1}`}
                onClick={() => updateProject((p) => ({ ...p, lyrics: p.lyrics.filter((it) => it.id !== l.id) }))}
                className="text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ElementsPanel() {
  const addLayer = useProjectStore((s) => s.addLayer);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const palette = useProjectStore((s) => s.project.palette);

  const addShape = (shape: ShapeKind, label: string) => {
    const id = createId('layer');
    addLayer({
      id,
      name: label,
      type: 'shape',
      visible: true,
      locked: false,
      blendMode: 'source-over',
      transform: { x: 0.5, y: 0.5, width: 0.35, height: 0.25, scale: 1, rotation: 0, opacity: 0.85, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: true },
      reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
      keyframes: [],
      shape,
      fillColor: palette.primary,
      fillOpacity: shape === 'ring' || shape === 'line' ? 0 : 0.25,
      strokeColor: palette.secondary,
      strokeWidth: 3,
      borderRadius: 0.12,
      pulseWithBeat: 0.6,
    });
    selectLayer(id);
  };

  return (
    <div className="space-y-2.5">
      <SectionTitle>Shapes (Click or Drag)</SectionTitle>
      <div className="grid grid-cols-2 gap-1.5">
        {([
          ['ring', 'Pulse Ring', '+ Ring'],
          ['circle', 'Circle', '+ Circle'],
          ['rect', 'Rounded Frame', '+ Frame'],
          ['hexagon', 'Hexagon', '+ Hexagon'],
          ['diamond', 'Diamond', '+ Diamond'],
          ['triangle', 'Triangle', '+ Triangle'],
          ['line', 'Divider Line', '+ Line'],
        ] as const).map(([kind, label, btnLabel]) => (
          <Button
            key={kind}
            size="xs"
            draggable
            onDragStart={(e) => startCanvasDrag(e, { kind: 'shape', shapeKind: kind, name: label })}
            onDragEnd={endCanvasDrag}
            className="cursor-grab active:cursor-grabbing"
            onClick={() => addShape(kind, label)}
          >
            {btnLabel}
          </Button>
        ))}
      </div>

      <SectionTitle>Particle Overlays</SectionTitle>
      <Button
        size="xs"
        variant="secondary"
        className="w-full"
        onClick={() => {
          const id = createId('layer');
          addLayer({
            id,
            name: 'Ambient Dust',
            type: 'particles',
            visible: true,
            locked: false,
            blendMode: 'screen',
            transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 0.75, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
            reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
            keyframes: [],
            count: 54,
            size: 3,
            speed: 0.85,
            spread: 1,
            shape: 'circle',
            color: palette.secondary,
            beatEmission: true,
            seed: Math.floor(Math.random() * 10000),
          });
          selectLayer(id);
        }}
      >
        + Floating Particle Dust
      </Button>

      <SectionTitle>Overlays</SectionTitle>
      <Button
        size="xs"
        variant="secondary"
        className="w-full"
        onClick={() => {
          const id = createId('layer');
          addLayer({
            id,
            name: 'Border Frame',
            type: 'overlay',
            visible: true,
            locked: false,
            blendMode: 'source-over',
            transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 0.7, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
            reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
            keyframes: [],
            overlayKind: 'border-frame',
            intensity: 0.65,
            color: palette.primary,
          });
          selectLayer(id);
        }}
      >
        + Cinematic Border Frame
      </Button>
    </div>
  );
}

function LayersPanel() {
  const layers = useProjectStore((s) => s.project.layers);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const reorderLayer = useProjectStore((s) => s.reorderLayer);
  const moveLayerOrder = useProjectStore((s) => s.moveLayerOrder);
  const duplicateLayer = useProjectStore((s) => s.duplicateLayer);
  const removeLayer = useProjectStore((s) => s.removeLayer);
  const selectedIds = useEditorStore((s) => s.selectedLayerIds);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  // Display top-most layer first matching standard editor convention
  const reversed = [...layers].reverse();

  return (
    <div className="space-y-1.5">
      <div className="text-[10px] text-[var(--text-muted)]">
        Drag rows by the grip handle to reorder layer stacking.
      </div>
      {reversed.map((layer) => {
        const selected = selectedIds.includes(layer.id);
        const isOver = overId === layer.id && draggingId && draggingId !== layer.id;
        return (
          <div
            key={layer.id}
            draggable={layer.type !== 'background'}
            onDragStart={(e) => {
              setDraggingId(layer.id);
              e.dataTransfer.setData('text/x-layamaya-layer-id', layer.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!draggingId || draggingId === layer.id) return;
              e.preventDefault();
              setOverId(layer.id);
            }}
            onDragLeave={() => {
              if (overId === layer.id) setOverId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const srcId = draggingId || e.dataTransfer.getData('text/x-layamaya-layer-id');
              setDraggingId(null);
              setOverId(null);
              if (!srcId || srcId === layer.id) return;
              const fromIdx = layers.findIndex((l) => l.id === srcId);
              const toIdx = layers.findIndex((l) => l.id === layer.id);
              if (fromIdx >= 0 && toIdx >= 0) reorderLayer(fromIdx, toIdx);
            }}
            onDragEnd={() => {
              setDraggingId(null);
              setOverId(null);
            }}
            onClick={(e) => selectLayer(layer.id, e.shiftKey)}
            className={cn(
              'rounded-md border px-2 py-1.5 transition-colors cursor-pointer',
              selected
                ? 'border-[var(--accent)] bg-[var(--accent)]/12'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:bg-[var(--bg-hover)]',
              isOver && 'border-t-2 border-t-[var(--accent-secondary)]',
              draggingId === layer.id && 'opacity-55',
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              {layer.type !== 'background' && (
                <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] cursor-grab" />
              )}
              <div className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                {layer.name}
              </div>
              <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                <IconButton
                  label={layer.visible ? 'Hide layer' : 'Show layer'}
                  size="xs"
                  onClick={() => updateLayer(layer.id, (l) => ({ ...l, visible: !l.visible }))}
                >
                  {layer.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 opacity-50" />}
                </IconButton>
                <IconButton
                  label={layer.locked ? 'Unlock layer' : 'Lock layer'}
                  size="xs"
                  onClick={() => updateLayer(layer.id, (l) => ({ ...l, locked: !l.locked }))}
                >
                  {layer.locked ? <Lock className="h-3 w-3 text-amber-400" /> : <Unlock className="h-3 w-3" />}
                </IconButton>
              </div>
            </div>
            <div className="mt-1 flex items-center justify-between gap-1 pl-0.5" onClick={(e) => e.stopPropagation()}>
              <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">{layer.type}</span>
              <div className="flex items-center gap-0.5">
                <IconButton label="Move up" size="xs" onClick={() => moveLayerOrder(layer.id, 'up')}>
                  <ChevronUp className="h-3 w-3" />
                </IconButton>
                <IconButton label="Move down" size="xs" onClick={() => moveLayerOrder(layer.id, 'down')}>
                  <ChevronDown className="h-3 w-3" />
                </IconButton>
                <IconButton label="Duplicate layer" size="xs" onClick={() => duplicateLayer(layer.id)}>
                  <Copy className="h-3 w-3" />
                </IconButton>
                <IconButton
                  label="Delete layer"
                  size="xs"
                  disabled={layers.length <= 1 || layer.type === 'background'}
                  onClick={() => removeLayer(layer.id)}
                >
                  <Trash2 className="h-3 w-3" />
                </IconButton>
              </div>
            </div>
            {selected && (
              <div className="mt-1.5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-1.5" onClick={(e) => e.stopPropagation()}>
                <select
                  aria-label="Blend mode"
                  value={layer.blendMode}
                  onChange={(e) => updateLayer(layer.id, (l) => ({ ...l, blendMode: e.target.value as LayerBlendMode }))}
                  className="flex-1 rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] border border-[var(--border-subtle)]"
                >
                  <option value="source-over">Normal</option>
                  <option value="screen">Screen</option>
                  <option value="lighter">Additive</option>
                  <option value="overlay">Overlay</option>
                  <option value="multiply">Multiply</option>
                  <option value="soft-light">Soft Light</option>
                  <option value="hard-light">Hard Light</option>
                  <option value="difference">Difference</option>
                  <option value="darken">Darken</option>
                  <option value="lighten">Lighten</option>
                </select>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EffectsPanel() {
  const fx = useProjectStore((s) => s.project.effects);
  const updateEffects = useProjectStore((s) => s.updateEffects);
  const settings = useSettingsStore((s) => s.settings);

  return (
    <div className="space-y-2.5">
      <SelectRow
        label="Effect Response Mode"
        value={fx.mode}
        options={[
          { label: 'Static', value: 'static' },
          { label: 'Audio-Reactive', value: 'audio-reactive' },
          { label: 'Beat-Triggered', value: 'beat-triggered' },
          { label: 'Time-Based', value: 'time-based' },
        ]}
        onChange={(mode) => updateEffects({ mode })}
      />

      <SectionTitle>Glow & Atmosphere</SectionTitle>
      <SliderRow label="Bloom" value={fx.bloom} min={0} max={1} step={0.02} defaultValue={0.16} onChange={(bloom) => updateEffects({ bloom }, 'fx-bloom')} />
      <SliderRow label="Motion Trails" value={fx.motionTrails} min={0} max={0.92} step={0.02} defaultValue={0} onChange={(motionTrails) => updateEffects({ motionTrails }, 'fx-trails')} />
      <SliderRow label="Vignette" value={fx.vignette} min={0} max={1} step={0.02} defaultValue={0.32} onChange={(vignette) => updateEffects({ vignette }, 'fx-vig')} />
      <SliderRow label="Film Grain" value={fx.filmGrain} min={0} max={1} step={0.02} defaultValue={0} onChange={(filmGrain) => updateEffects({ filmGrain }, 'fx-grain')} />
      <SliderRow label="Scanlines" value={fx.scanlines} min={0} max={1} step={0.02} defaultValue={0} onChange={(scanlines) => updateEffects({ scanlines }, 'fx-scan')} />
      <SliderRow label="Lens Flare" value={fx.lensFlare} min={0} max={1} step={0.02} defaultValue={0} onChange={(lensFlare) => updateEffects({ lensFlare }, 'fx-flare')} />
      <SliderRow label="Light Streaks" value={fx.lightStreaks} min={0} max={1} step={0.02} defaultValue={0} onChange={(lightStreaks) => updateEffects({ lightStreaks }, 'fx-streak')} />
      <SliderRow label="Reflection" value={fx.reflection} min={0} max={1} step={0.02} defaultValue={0} onChange={(reflection) => updateEffects({ reflection }, 'fx-ref')} />

      <SectionTitle>Stylize</SectionTitle>
      <SliderRow label="RGB Split / Chroma" value={fx.chromaticAberration} min={0} max={1} step={0.02} defaultValue={0} onChange={(chromaticAberration) => updateEffects({ chromaticAberration }, 'fx-chroma')} />
      <SliderRow label="Shockwave" value={fx.shockwave} min={0} max={1} step={0.02} defaultValue={0} onChange={(shockwave) => updateEffects({ shockwave }, 'fx-shock')} />
      <SliderRow label="Ripple" value={fx.ripple} min={0} max={1} step={0.02} defaultValue={0} onChange={(ripple) => updateEffects({ ripple }, 'fx-ripple')} />
      <SliderRow label="Pixelation" value={fx.pixelation} min={0} max={1} step={0.02} defaultValue={0} onChange={(pixelation) => updateEffects({ pixelation }, 'fx-pixel')} />

      <div className="rounded border border-amber-500/25 bg-amber-500/10 p-2 text-[10px] text-amber-200">
        <div className="flex items-center gap-1 font-semibold">
          <AlertTriangle className="h-3 w-3" /> Photosensitive Effects
        </div>
        <p className="mt-0.5 text-amber-200/80">
          Glitch is disabled when "Disable flashing effects" is active in Settings ({settings.disableFlashingEffects ? 'currently ON' : 'OFF'}).
        </p>
      </div>
      <SliderRow label="Glitch Intensity" value={fx.glitch} min={0} max={1} step={0.02} defaultValue={0} onChange={(glitch) => updateEffects({ glitch }, 'fx-glitch')} />

      <SectionTitle>Color Grading</SectionTitle>
      <SliderRow label="Contrast" value={fx.contrast} min={0.5} max={1.8} step={0.02} defaultValue={1} onChange={(contrast) => updateEffects({ contrast }, 'fx-con')} />
      <SliderRow label="Saturation" value={fx.saturation} min={0} max={2} step={0.02} defaultValue={1} onChange={(saturation) => updateEffects({ saturation }, 'fx-sat')} />
      <SliderRow label="Exposure" value={fx.exposure} min={0.5} max={1.6} step={0.02} defaultValue={1} onChange={(exposure) => updateEffects({ exposure }, 'fx-exp')} />
      <SliderRow label="Hue Rotate" value={fx.hueRotate} min={-180} max={180} step={1} unit="°" defaultValue={0} onChange={(hueRotate) => updateEffects({ hueRotate }, 'fx-hue')} />
      <Button size="xs" variant="ghost" className="w-full" onClick={() => updateEffects({ ...DEFAULT_EFFECT_SETTINGS })}>
        Reset All Effects
      </Button>
    </div>
  );
}

function ThemesAndPresetsPanel() {
  const project = useProjectStore((s) => s.project);
  const applyTheme = useProjectStore((s) => s.applyTheme);
  const randomizeComposition = useProjectStore((s) => s.randomizeComposition);
  const userPresets = useProjectStore((s) => s.userPresets);
  const savePreset = useProjectStore((s) => s.savePreset);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [presetName, setPresetName] = useState('');
  const [themeCat, setThemeCat] = useState('All');
  const [locks, setLocks] = useState({ background: true, aspect: true, text: true, style: false });
  const themeCategories = ['All', ...Array.from(new Set(VISUALIZATION_THEMES.map((t) => t.category)))];
  const filteredThemes = themeCat === 'All' ? VISUALIZATION_THEMES : VISUALIZATION_THEMES.filter((t) => t.category === themeCat);

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-pink-500/20 bg-pink-500/8 px-2 py-1.5 text-[10px] text-[var(--text-secondary)]">
        Updates only the <strong className="text-[var(--text-primary)]">color theme &amp; glow</strong> — keeps your active Template &amp; Visualization Style.
      </div>
      <SectionTitle>Visualization Themes ({VISUALIZATION_THEMES.length})</SectionTitle>
      <div className="flex flex-wrap gap-1">
        {themeCategories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setThemeCat(c)}
            className={cn(
              'rounded px-1.5 py-0.5 text-[9px] font-medium cursor-pointer max-lg:min-h-9 max-lg:rounded-full max-lg:px-3.5 max-lg:text-xs',
              themeCat === c ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {filteredThemes.map((theme) => (
          <button
            key={theme.id}
            type="button"
            draggable
            onDragStart={(e) => startCanvasDrag(e, { kind: 'theme', themeId: theme.id, name: theme.name })}
            onDragEnd={endCanvasDrag}
            title={`Click or drag "${theme.name}" theme onto canvas`}
            onClick={() => applyTheme(theme.id)}
            className={cn(
              'overflow-hidden rounded-md border text-left transition-colors cursor-grab active:cursor-grabbing',
              project.themeId === theme.id
                ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/50'
                : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
            )}
          >
            <div
              className="h-5 w-full"
              style={{
                background: `linear-gradient(90deg, ${theme.palette.primary}, ${theme.palette.accent}, ${theme.palette.secondary})`,
              }}
            />
            <div className="bg-[var(--bg-elevated)] px-1.5 py-1 text-[10px] truncate">{theme.name}</div>
          </button>
        ))}
      </div>

      <SectionTitle>Seeded Randomizer</SectionTitle>
      <div className="space-y-1">
        <SwitchRow label="Lock Background" checked={locks.background} onChange={(background) => setLocks({ ...locks, background })} />
        <SwitchRow label="Lock Text & Title" checked={locks.text} onChange={(text) => setLocks({ ...locks, text })} />
        <SwitchRow label="Lock Style Pattern" checked={locks.style} onChange={(style) => setLocks({ ...locks, style })} />
      </div>
      <Button
        variant="outline"
        size="xs"
        className="w-full"
        onClick={() => {
          randomizeComposition(locks);
          pushToast({ kind: 'info', title: 'Generated seeded variation' });
        }}
      >
        <Shuffle className="h-3 w-3" /> Randomize Composition
      </Button>

      <SectionTitle>Save Preset</SectionTitle>
      <div className="flex gap-1.5">
        <input
          value={presetName}
          onChange={(e) => setPresetName(e.target.value)}
          placeholder="Preset name..."
          className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 text-xs"
        />
        <Button
          size="xs"
          variant="primary"
          onClick={() => {
            if (!presetName.trim()) return;
            void savePreset({
              name: presetName.trim(),
              kind: 'visualization',
              data: { palette: project.palette, effects: project.effects, themeId: project.themeId },
            });
            setPresetName('');
            pushToast({ kind: 'success', title: 'Preset saved' });
          }}
        >
          Save
        </Button>
      </div>
      {userPresets.slice(0, 6).map((pr) => (
        <div key={pr.id} className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px]">
          <span className="truncate">{pr.name}</span>
          <button
            type="button"
            onClick={() => triggerBlobDownload(new Blob([JSON.stringify(pr, null, 2)], { type: 'application/json' }), `${pr.name}.json`)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Download className="h-3 w-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
