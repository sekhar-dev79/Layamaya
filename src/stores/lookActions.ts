import { makeVizLayer } from '@/templates/builtinTemplates';
import { useEditorStore } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { createId } from '@/utils/random';
import { ALL_VISUALIZERS } from '@/visualizers/registry';

/** Swaps the main style of the open project, or adds one if it has none. */
export function applyStyleToProject(pluginId: string): void {
  const plugin = ALL_VISUALIZERS.find((v) => v.id === pluginId);
  if (!plugin) return;
  const { project, updateLayer, addLayer } = useProjectStore.getState();
  const { selectLayer, pushToast } = useEditorStore.getState();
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
  pushToast({ kind: 'success', title: `Now using ${plugin.name}` });
}

/** Puts a style on top of the ones already there. */
export function stackStyleOnProject(pluginId: string): void {
  const plugin = ALL_VISUALIZERS.find((v) => v.id === pluginId);
  if (!plugin) return;
  const { selectLayer, pushToast } = useEditorStore.getState();
  const layer = makeVizLayer(createId('layer'), plugin.name, plugin.id, { blendMode: 'screen' });
  useProjectStore.getState().addLayer(layer);
  selectLayer(layer.id);
  pushToast({ kind: 'success', title: `Added ${plugin.name} on top`, description: 'Move or blend it in the studio.' });
}
