import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import { hexToRgba, sliderControl, toggleControl } from './shared/helpers';
import type { ThreeDRendererInstance } from './threeDImpl';

const THREE_D_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('objectScale', 'Object Scale', 0.4, 2, 0.05, 1, '3D'),
  sliderControl('rotationSpeed', 'Rotation Speed', -1.5, 1.5, 0.05, 0.4, '3D'),
  sliderControl('fov', 'Field of View', 30, 85, 1, 50, '3D', '°'),
  sliderControl('lightIntensity', 'Light Intensity', 1, 10, 0.2, 4.2, '3D'),
  sliderControl('ambient', 'Ambient Light', 0.1, 1.5, 0.05, 0.55, '3D'),
  sliderControl('metalness', 'Metallic', 0, 1, 0.05, 0.65, '3D'),
  sliderControl('roughness', 'Roughness', 0.05, 1, 0.05, 0.25, '3D'),
  toggleControl('wireframe', 'Wireframe Mode', false, '3D'),
];

let cachedThreeDMod: typeof import('./threeDImpl') | null = null;
let loadingPromise: Promise<typeof import('./threeDImpl')> | null = null;

/**
 * Preloads the lazy Three.js module so offline video exports render real 3D geometry
 * starting from frame 0 instead of showing the loading ring fallback.
 */
export async function preloadThreeD(): Promise<void> {
  if (cachedThreeDMod) return;
  if (!loadingPromise) {
    loadingPromise = import('./threeDImpl').then((mod) => {
      cachedThreeDMod = mod;
      return mod;
    });
  }
  await loadingPromise;
}

function makeLazy3DPlugin(
  id: string,
  name: string,
  description: string,
  defaultWireframe = false,
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'three-dimensional',
    description,
    is3D: true,
    performanceTier: 'high',
    defaultConfig: {
      objectScale: 1,
      rotationSpeed: 0.4,
      fov: 50,
      lightIntensity: 4.2,
      ambient: 0.55,
      metalness: 0.65,
      roughness: 0.25,
      wireframe: defaultWireframe,
    },
    controls: THREE_D_CONTROLS,
    createRenderer: () => {
      let instance: ThreeDRendererInstance | null = null;
      let loading = false;
      let disposed = false;

      const ensureLoaded = () => {
        if (instance || disposed) return;
        if (cachedThreeDMod) {
          instance = cachedThreeDMod.createThreeDInstance(id);
          return;
        }
        if (loading) return;
        loading = true;
        void preloadThreeD()
          .then(() => {
            if (!disposed && !instance && cachedThreeDMod) {
              instance = cachedThreeDMod.createThreeDInstance(id);
            }
          })
          .catch(() => {
            loading = false;
          });
      };

      return {
        init: () => ensureLoaded(),
        render: (rc: VisualizerRenderContext) => {
          ensureLoaded();
          if (instance) {
            instance.render(rc);
          } else {
            // Brief loading ring while lazy Three.js chunk finishes downloading
            const cx = rc.width * 0.5;
            const cy = rc.height * 0.5;
            const r = Math.min(rc.width, rc.height) * 0.16 * (1 + rc.analysis.beatIntensity * 0.12);
            rc.ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.5);
            rc.ctx.lineWidth = 2;
            rc.ctx.beginPath();
            rc.ctx.arc(cx, cy, r, rc.time * 2, rc.time * 2 + Math.PI * 1.4);
            rc.ctx.stroke();
          }
        },
        resize: () => {},
        reset: () => {},
        dispose: () => {
          disposed = true;
          instance?.dispose();
          instance = null;
        },
      };
    },
  };
}

export const THREE_D_VISUALIZERS: VisualizationPlugin[] = [
  makeLazy3DPlugin('3d-reactive-sphere', '3D Reactive Sphere', 'Displaced icosahedron mesh morphing vertices and glowing bright on every beat (Three.js).', true),
  makeLazy3DPlugin('3d-frequency-terrain', '3D Frequency Terrain', 'Perspective WebGL wireframe landscape sculpted dynamically and lit by every beat.', true),
  makeLazy3DPlugin('3d-equalizer-landscape', '3D Equalizer Landscape', 'Multi-row lit 3D bar matrix rising, tilting, and flaring bright on every beat.', false),
  makeLazy3DPlugin('3d-particle-galaxy', '3D Particle Galaxy', 'Three-dimensional swirling spiral starfield flaring luminosity on every beat.', false),
  makeLazy3DPlugin('3d-audio-tunnel', '3D Audio Tunnel', 'Infinite 3D torus tunnel speeding forward and illuminating brightly on beats.', false),
  makeLazy3DPlugin('3d-reactive-torus', '3D Reactive Torus Knot', 'Metallic sculpted torus knot catching vivid beat-flaring point lights.', false),
  makeLazy3DPlugin('3d-wireframe-globe', '3D Wireframe Globe', 'Dual concentric geodesic wireframes pulsing bright & dim on every beat.', true),
  makeLazy3DPlugin('3d-geometric-sculpture', '3D Geometric Sculpture', 'Gyroscopic metallic core surrounded by counter-rotating beat-lit orbital rings.', false),
  // +8 New 3D WebGL Beat & Color Light Styles (Total: 16 3D plugins)
  makeLazy3DPlugin('3d-beat-ball-stage', '3D Bouncing Beat Sphere', 'Glossy 3D sphere bouncing on a perspective lit stage floor with beat shadow & emissive flash.', false),
  makeLazy3DPlugin('3d-color-cube-matrix', '3D Beat Color Cubes', 'Floating 3D matrix of lit cubes scaling and brightening from dim to radiant on every beat.', false),
  makeLazy3DPlugin('3d-ribbon-helix', '3D Luminous DNA Helix', 'Twisting double-helix of glowing 3D spheres surging bright with every frequency band.', false),
  makeLazy3DPlugin('3d-crystal-cluster', '3D Crystal Prism Cluster', 'Faceted crystal polyhedrons erupting upward and glowing bright inside dark space.', false),
  makeLazy3DPlugin('3d-orbital-atoms', '3D Atomic Beat Core', 'Radiant pulsating nucleus surrounded by multi-axis tilted luminous electron rings.', false),
  makeLazy3DPlugin('3d-sound-ripple-disc', '3D Ripple Wave Disc', 'Concentric 3D rings rippling outward smoothly across a glossy horizontal sound disc.', false),
  makeLazy3DPlugin('3d-neon-city', '3D Neon City Blocks', 'Perspective 3D skyline columns glowing brighter from dusk to incandescent on every beat.', false),
  makeLazy3DPlugin('3d-star-vortex', '3D Color Warp Vortex', 'Swirling 3D conical particle vortex pulsing brightness and speed on every beat.', false),
];
