import type { LayerType } from '@/types';

/** What each kind of layer is called in the studio */
export const LAYER_TYPE_LABELS: Record<LayerType, string> = {
  background: 'Background',
  visualization: 'Style',
  image: 'Picture',
  video: 'Video',
  text: 'Text',
  shape: 'Shape',
  particles: 'Particles',
  overlay: 'Overlay',
  watermark: 'Watermark',
  effect: 'Effect',
};
