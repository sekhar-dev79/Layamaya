import type { AudioBandKey, LayerBlendMode, VisualizationLayer } from '@/types';
import { makeVizLayer } from '@/templates/builtinTemplates';
import { createId } from '@/utils/random';

export interface MultiVizCombo {
  id: string;
  name: string;
  description: string;
  layers: Array<{
    pluginId: string;
    name: string;
    blendMode: LayerBlendMode;
    band: AudioBandKey;
    x: number;
    y: number;
    width: number;
    height: number;
    opacity: number;
  }>;
}

export const MULTI_VIZ_COMBOS: MultiVizCombo[] = [
  {
    id: 'combo-tree-birds',
    name: 'Blossom Tree + Starlings',
    description: 'A blossoming tree with a flock turning in the sky behind it.',
    layers: [
      { pluginId: 'particles-murmuration', name: 'Starling Flock', blendMode: 'source-over', band: 'treble', x: 0.5, y: 0.3, width: 1, height: 0.5, opacity: 0.75 },
      { pluginId: 'special-blossom-tree', name: 'Blossom Tree', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.52, width: 0.96, height: 0.7, opacity: 1 },
    ],
  },
  {
    id: 'combo-temple-lanterns',
    name: 'Temple Towers + Lanterns',
    description: 'Temple towers light up while paper lanterns rise behind them.',
    layers: [
      { pluginId: 'particles-sky-lanterns', name: 'Sky Lanterns', blendMode: 'screen', band: 'treble', x: 0.5, y: 0.42, width: 1, height: 0.84, opacity: 0.7 },
      { pluginId: 'bars-gopuram', name: 'Temple Towers', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.56, width: 0.96, height: 0.7, opacity: 1 },
    ],
  },
  {
    id: 'combo-moire-ferro',
    name: 'Moiré + Ferrofluid',
    description: 'Shimmering rings around a spiked drop of liquid metal.',
    layers: [
      { pluginId: 'radial-moire', name: 'Moiré Rings', blendMode: 'screen', band: 'mid', x: 0.5, y: 0.46, width: 1, height: 0.8, opacity: 0.5 },
      { pluginId: 'special-ferrofluid', name: 'Ferrofluid', blendMode: 'source-over', band: 'bass', x: 0.5, y: 0.46, width: 0.9, height: 0.6, opacity: 1 },
    ],
  },
  {
    id: 'combo-map-title',
    name: 'Contour Map + Big Title',
    description: 'Moving map lines behind your stretched song title.',
    layers: [
      { pluginId: 'wave-topographic', name: 'Contour Map', blendMode: 'source-over', band: 'bass', x: 0.5, y: 0.5, width: 1, height: 1, opacity: 0.45 },
      { pluginId: 'special-kinetic-title', name: 'Kinetic Title', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.46, width: 0.96, height: 0.5, opacity: 1 },
    ],
  },
  {
    id: 'combo-ball-floor-bars',
    name: 'Beat Ball + Stage Bars',
    description: 'Bouncing glossy ball paired with mirrored stage reflection bars.',
    layers: [
      { pluginId: 'bars-floor-reflection', name: 'Stage Bars', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.6, width: 0.96, height: 0.44, opacity: 0.72 },
      { pluginId: 'special-beat-ball-floor', name: 'Bouncing Beat Ball', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.46, width: 0.92, height: 0.68, opacity: 1 },
    ],
  },
  {
    id: 'combo-ring-burst',
    name: 'Ring + Beat Shockwave + Burst',
    description: 'Circular spectrum pulsing inside expanding shockwave rings & particle bursts.',
    layers: [
      { pluginId: 'particles-shockwave-rings', name: 'Beat Shockwaves', blendMode: 'screen', band: 'subBass', x: 0.5, y: 0.46, width: 1, height: 0.72, opacity: 0.55 },
      { pluginId: 'particles-explosion', name: 'Beat Particles', blendMode: 'lighter', band: 'treble', x: 0.5, y: 0.46, width: 0.95, height: 0.72, opacity: 0.7 },
      { pluginId: 'radial-circular-spectrum', name: 'Circular Spectrum', blendMode: 'source-over', band: 'mid', x: 0.5, y: 0.46, width: 0.9, height: 0.58, opacity: 1 },
    ],
  },
  {
    id: 'combo-ball-wave-fireflies',
    name: 'Beat Ball + Neon Wave + Dust',
    description: 'Single floor-bouncing sphere framed by neon oscilloscope wave & drifting fireflies.',
    layers: [
      { pluginId: 'particles-fireflies', name: 'Fireflies', blendMode: 'screen', band: 'treble', x: 0.5, y: 0.5, width: 1, height: 1, opacity: 0.6 },
      { pluginId: 'wave-neon', name: 'Neon Wave', blendMode: 'screen', band: 'mid', x: 0.5, y: 0.52, width: 0.96, height: 0.28, opacity: 0.68 },
      { pluginId: 'special-beat-ball-floor', name: 'Beat Ball', blendMode: 'source-over', band: 'bass', x: 0.5, y: 0.48, width: 0.92, height: 0.68, opacity: 1 },
    ],
  },
  {
    id: 'combo-skyline-halo-embers',
    name: 'Skyline + Halo + Embers',
    description: 'City skyline horizon lit by an eclipse halo & ascending spark embers.',
    layers: [
      { pluginId: 'radial-halo', name: 'Sky Halo', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.34, width: 0.72, height: 0.46, opacity: 0.75 },
      { pluginId: 'particles-ember-rain', name: 'Ember Sparks', blendMode: 'lighter', band: 'treble', x: 0.5, y: 0.5, width: 1, height: 1, opacity: 0.62 },
      { pluginId: 'bars-city-skyline', name: 'City Skyline', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.58, width: 0.98, height: 0.52, opacity: 0.95 },
    ],
  },
  {
    id: 'combo-3d-bars-stars',
    name: '3D Sphere + Stars + Bars',
    description: 'Lazy-loaded 3D reactive icosahedron floating over warp starfield & base spectrum.',
    layers: [
      { pluginId: 'particles-starfield', name: 'Warp Stars', blendMode: 'screen', band: 'subBass', x: 0.5, y: 0.5, width: 1, height: 1, opacity: 0.72 },
      { pluginId: '3d-reactive-sphere', name: '3D Sphere', blendMode: 'source-over', band: 'mid', x: 0.5, y: 0.42, width: 0.85, height: 0.52, opacity: 1 },
      { pluginId: 'bars-rounded', name: 'Bottom Capsule Bars', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.74, width: 0.9, height: 0.16, opacity: 0.85 },
    ],
  },
  {
    id: 'combo-mandala-rings-dust',
    name: 'Mandala + Concentric Rings',
    description: 'Golden lotus mandala spinning within expanding frequency rings.',
    layers: [
      { pluginId: 'radial-concentric-rings', name: 'Concentric Rings', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.46, width: 0.96, height: 0.66, opacity: 0.6 },
      { pluginId: 'special-devotional-mandala', name: 'Sacred Mandala', blendMode: 'source-over', band: 'mid', x: 0.5, y: 0.46, width: 0.88, height: 0.58, opacity: 1 },
    ],
  },
  {
    id: 'combo-twin-balls-floor',
    name: 'Stereo Balls + Disco Floor',
    description: 'Dual L/R bouncing spheres hovering over a glowing club dancefloor matrix.',
    layers: [
      { pluginId: 'grid-floor-tiles', name: 'Dancefloor Tiles', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.58, width: 1, height: 0.68, opacity: 0.65 },
      { pluginId: 'special-twin-beat-balls', name: 'Stereo Beat Balls', blendMode: 'source-over', band: 'all', x: 0.5, y: 0.48, width: 0.96, height: 0.68, opacity: 1 },
    ],
  },
  {
    id: 'combo-vinyl-mist-bars',
    name: 'Vinyl + Mist + Mirrored Bars',
    description: 'Spinning LP turntable surrounded by warm mist plumes and bottom equalizer bars.',
    layers: [
      { pluginId: 'particles-smoke', name: 'Mist Plumes', blendMode: 'screen', band: 'lowMid', x: 0.5, y: 0.5, width: 1, height: 1, opacity: 0.52 },
      { pluginId: 'special-vinyl', name: 'Vinyl Player', blendMode: 'source-over', band: 'mid', x: 0.5, y: 0.42, width: 0.84, height: 0.52, opacity: 1 },
      { pluginId: 'bars-mirrored', name: 'Mirrored Bars', blendMode: 'screen', band: 'bass', x: 0.5, y: 0.72, width: 0.92, height: 0.14, opacity: 0.78 },
    ],
  },
];

export function instantiateComboLayers(combo: MultiVizCombo): VisualizationLayer[] {
  return combo.layers.map((spec) =>
    makeVizLayer(createId('layer'), spec.name, spec.pluginId, {
      blendMode: spec.blendMode,
      reactivity: {
        ...makeVizLayer('tmp', 'tmp', spec.pluginId).reactivity,
        band: spec.band,
      },
      transform: {
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        scale: 1,
        rotation: 0,
        opacity: spec.opacity,
        anchor: 'center',
        flipX: false,
        flipY: false,
        lockAspectRatio: false,
      },
    }),
  );
}
