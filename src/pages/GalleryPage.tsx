import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Sparkles, Plus } from 'lucide-react';
import { ALL_VISUALIZERS, searchVisualizers } from '@/visualizers/registry';
import { VISUALIZATION_CATEGORIES, type VisualizationCategory } from '@/types';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';
import { makeVizLayer } from '@/templates/builtinTemplates';
import { createId } from '@/utils/random';
import { Badge, Button, cn } from '@/components/common/ui';

export function GalleryPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<VisualizationCategory | 'all'>('all');
  const [only3D, setOnly3D] = useState(false);

  const project = useProjectStore((s) => s.project);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const addLayer = useProjectStore((s) => s.addLayer);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const pushToast = useEditorStore((s) => s.pushToast);

  const isPlaying = playbackEngine.isPlayingNow();
  const filtered = searchVisualizers(query, cat).filter((v) => (!only3D ? true : v.is3D));

  const applyStyle = (pluginId: string) => {
    const plugin = ALL_VISUALIZERS.find((v) => v.id === pluginId);
    if (!plugin) return;
    const existing = project.layers.find((l) => l.type === 'visualization');
    if (existing) {
      updateLayer(existing.id, (l) =>
        l.type === 'visualization' ? { ...l, pluginId: plugin.id, name: plugin.name, config: { ...plugin.defaultConfig }, sequence: undefined } : l,
      );
      selectLayer(existing.id);
    } else {
      const layer = makeVizLayer(createId('layer'), plugin.name, plugin.id);
      addLayer(layer);
      selectLayer(layer.id);
    }
    pushToast({ kind: 'success', title: `Applied "${plugin.name}"` });
    navigate('/studio');
  };

  const addLayerToCanvas = (pluginId: string) => {
    const plugin = ALL_VISUALIZERS.find((v) => v.id === pluginId);
    if (!plugin) return;
    const layer = makeVizLayer(createId('layer'), plugin.name, plugin.id, { blendMode: 'screen' });
    addLayer(layer);
    selectLayer(layer.id);
    pushToast({ kind: 'success', title: `Stacked "${plugin.name}" on canvas`, description: 'Arrange or blend in Studio.' });
    navigate('/studio');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-7xl space-y-5 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Visualization Gallery</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {ALL_VISUALIZERS.length} distinct real-time algorithms across 7 categories. Selecting one keeps your current Template &amp; Color Theme.{' '}
              {isPlaying
                ? 'Reacting to your active audio track.'
                : 'Showing clearly labeled synthetic Demo Signal previews until audio plays.'}
            </p>
          </div>
          <Badge variant="accent">{isPlaying ? 'Live Audio Input' : 'Demo Signal'}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search visualizers by name or category..."
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-8 text-xs"
            />
          </div>
          <Button variant={only3D ? 'primary' : 'secondary'} onClick={() => setOnly3D((v) => !v)}>
            3D Only
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCat('all')}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
              cat === 'all' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
            )}
          >
            All ({ALL_VISUALIZERS.length})
          </button>
          {VISUALIZATION_CATEGORIES.map((c) => {
            const count = ALL_VISUALIZERS.filter((v) => v.category === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
                  cat === c.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                )}
              >
                {c.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((plugin) => (
            <div
              key={plugin.id}
              className="group flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--accent)]/60"
            >
              <div className="relative aspect-video bg-black">
                <VisualizerMiniPreview
                  plugin={plugin}
                  palette={project.palette}
                  width={300}
                  height={168}
                  className="block h-full w-full"
                />
                <div className="absolute top-2 right-2 flex gap-1">
                  {plugin.is3D && <Badge variant="accent">3D WebGL</Badge>}
                  <Badge>{plugin.performanceTier}</Badge>
                </div>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">{plugin.name}</h2>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">{plugin.description}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button variant="primary" size="xs" className="flex-1" onClick={() => applyStyle(plugin.id)}>
                    <Sparkles className="h-3 w-3" /> Use
                  </Button>
                  <Button variant="secondary" size="xs" onClick={() => addLayerToCanvas(plugin.id)} title="Stack on top of existing visualizers">
                    <Plus className="h-3 w-3" /> Layer
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
