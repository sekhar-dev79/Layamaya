import { countUntil, type BeatGrid } from '@/engines/analysis/beatGrid';
import type { VisualizationLayer, VizSequence } from '@/types';

export const DEFAULT_SEQUENCE: VizSequence = {
  enabled: true,
  items: [],
  trigger: 'beats',
  every: 4,
  order: 'in-order',
  transition: 'zoom',
};

export interface SequenceMoment {
  /** Position in [layer style, ...sequence.items] */
  index: number;
  previous: number;
  /** 0 just after a change, 1 once the new style has fully arrived */
  blend: number;
}

const TRANSITION_SEC = 0.22;

function pick(step: number, count: number, order: VizSequence['order']): number {
  if (count <= 1) return 0;
  if (order === 'back-and-forth') {
    const cycle = (count - 1) * 2;
    const at = step % cycle;
    return at < count ? at : cycle - at;
  }
  if (order === 'shuffle') {
    // Repeatable shuffle that never shows the same style twice in a row
    let index = 0;
    for (let s = 1; s <= step; s++) {
      const h = Math.abs(Math.sin(s * 127.1 + 31.7) * 43758.5453) % 1;
      index = (index + 1 + Math.floor(h * (count - 1))) % count;
    }
    return index;
  }
  return step % count;
}

/**
 * Which style is showing at `time`. It depends only on the song and the time, never on earlier
 * frames, so scrubbing, looping, the live preview and the exported video always agree.
 */
export function resolveSequence(seq: VizSequence, time: number, grid: BeatGrid | null): SequenceMoment {
  const count = seq.items.length + 1;
  if (!seq.enabled || count < 2) return { index: 0, previous: 0, blend: 1 };
  const t = Math.max(0, time);
  const every = Math.max(1, Math.round(seq.every));
  let step: number;
  let changedAt: number;

  if (seq.trigger === 'seconds') {
    step = Math.floor(t / every);
    changedAt = step * every;
  } else if (grid && grid.beats.length > 3) {
    if (seq.trigger === 'big-hits') {
      const hits = countUntil(grid.accents, t);
      step = Math.floor(hits / every);
      changedAt = step > 0 ? grid.accents[step * every - 1] : 0;
    } else {
      // Count from the first bar so changes land on the "one"
      const beats = countUntil(grid.beats, t) - grid.downbeat;
      step = Math.max(0, Math.floor((beats - 1) / every));
      changedAt = step > 0 ? grid.beats[step * every + grid.downbeat] : 0;
    }
  } else {
    // No beat information (for example while paused): show the idea at 120 BPM
    const span = (seq.trigger === 'big-hits' ? 4 : 1) * every * 0.5;
    step = Math.floor(t / span);
    changedAt = step * span;
  }
  if (step === 0) return { index: 0, previous: 0, blend: 1 };
  return {
    index: pick(step, count, seq.order),
    previous: pick(step - 1, count, seq.order),
    blend: seq.transition === 'cut' ? 1 : Math.min(1, Math.max(0, (t - changedAt) / TRANSITION_SEC)),
  };
}

export function usesSequence(layer: VisualizationLayer): layer is VisualizationLayer & { sequence: VizSequence } {
  return Boolean(layer.sequence?.enabled && layer.sequence.items.length > 0);
}
