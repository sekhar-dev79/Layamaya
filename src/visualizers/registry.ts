import type { VisualizationCategory, VisualizationPlugin } from '@/types';
import { BAR_VISUALIZERS } from './bars';
import { RADIAL_VISUALIZERS } from './radial';
import { WAVEFORM_VISUALIZERS } from './waveform';
import { GRID_VISUALIZERS } from './grid';
import { PARTICLE_VISUALIZERS } from './particles';
import { THREE_D_VISUALIZERS } from './threeD';
import { SPECIAL_VISUALIZERS } from './special';
import { BEAT_PHYSICS_VISUALIZERS } from './beatPhysics';
import { COLOR_BEAT_VISUALIZERS } from './colorBeat';
import { LISSAJOUS_VISUALIZERS } from './lissajous';
import { INSTRUMENT_VISUALIZERS } from './instruments';
import { CRAFTED_VISUALIZERS } from './crafted';

/**
 * Master registry of every visualization plugin. New ones come first so they are easy to find.
 */
export const ALL_VISUALIZERS: VisualizationPlugin[] = [
  ...CRAFTED_VISUALIZERS,
  ...INSTRUMENT_VISUALIZERS,
  ...BAR_VISUALIZERS,
  ...RADIAL_VISUALIZERS,
  ...WAVEFORM_VISUALIZERS,
  ...LISSAJOUS_VISUALIZERS,
  ...GRID_VISUALIZERS,
  ...PARTICLE_VISUALIZERS,
  ...THREE_D_VISUALIZERS,
  ...SPECIAL_VISUALIZERS,
  ...BEAT_PHYSICS_VISUALIZERS,
  ...COLOR_BEAT_VISUALIZERS,
];

const visualizerMap = new Map<string, VisualizationPlugin>(
  ALL_VISUALIZERS.map((plugin) => [plugin.id, plugin]),
);

export function getVisualizerById(id: string): VisualizationPlugin {
  return visualizerMap.get(id) ?? visualizerMap.get('radial-circular-spectrum') ?? ALL_VISUALIZERS[0];
}

export function getVisualizersByCategory(category: VisualizationCategory): VisualizationPlugin[] {
  return ALL_VISUALIZERS.filter((v) => v.category === category);
}

export function searchVisualizers(query: string, category?: VisualizationCategory | 'all'): VisualizationPlugin[] {
  const q = query.trim().toLowerCase();
  return ALL_VISUALIZERS.filter((v) => {
    if (category && category !== 'all' && v.category !== category) return false;
    if (!q) return true;
    return (
      v.name.toLowerCase().includes(q) ||
      v.description.toLowerCase().includes(q) ||
      v.category.toLowerCase().includes(q) ||
      v.id.toLowerCase().includes(q)
    );
  });
}
