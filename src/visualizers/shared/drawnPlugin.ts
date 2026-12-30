import type {
  PerformanceTier,
  VisualizationCategory,
  VisualizationControlSchema,
  VisualizationPlugin,
  VisualizerRenderContext,
} from '@/types';
import { getNum, sliderControl } from './helpers';

const BASE_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('size', 'Size', 0.5, 1.4, 0.02, 1, 'Layout'),
  sliderControl('energy', 'Movement', 0.3, 2, 0.05, 1, 'Animation'),
];

export type Draw = (rc: VisualizerRenderContext, o: { size: number; energy: number }) => void;

/** A canvas style described by one draw function. `makeDraw` holds the moving state and runs again on every reset. */
export function drawnPlugin(
  id: string,
  name: string,
  category: VisualizationCategory,
  description: string,
  makeDraw: () => Draw,
  options: { controls?: VisualizationControlSchema[]; tier?: PerformanceTier } = {},
): VisualizationPlugin {
  const controls = [...BASE_CONTROLS, ...(options.controls ?? [])];
  return {
    id,
    name,
    category,
    description,
    is3D: false,
    performanceTier: options.tier ?? 'low',
    defaultConfig: Object.fromEntries(controls.map((c) => [c.key, c.defaultValue])) as VisualizationPlugin['defaultConfig'],
    controls,
    createRenderer: () => {
      let draw = makeDraw();
      return {
        init: () => {},
        resize: () => {},
        reset: () => {
          draw = makeDraw();
        },
        dispose: () => {},
        render: (rc) => {
          rc.ctx.save();
          rc.ctx.lineCap = 'round';
          rc.ctx.lineJoin = 'round';
          draw(rc, { size: getNum(rc.config, 'size', 1), energy: getNum(rc.config, 'energy', 1) });
          rc.ctx.restore();
        },
      };
    },
  };
}

export const TAU = Math.PI * 2;

/** Eases quickly up to a hit and slowly back down, like a real drum skin or needle. */
export const follow = (now: number, target: number, up: number, down: number) => now + (target - now) * (target > now ? up : down);

/** The same easing in seconds, so the motion is identical at 30 and 60 frames per second. */
export const settle = (now: number, target: number, dt: number, upSec: number, downSec: number) =>
  now + (target - now) * (1 - Math.exp(-dt / (target > now ? upSec : downSec)));

export const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
