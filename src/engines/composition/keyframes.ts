import type { Keyframe, KeyframeEasing, KeyframeProperty } from '@/types';

export function applyEasing(t: number, easing: KeyframeEasing): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'hold':
      return x >= 1 ? 1 : 0;
    case 'ease-in':
      return x * x * x;
    case 'ease-out':
      return 1 - Math.pow(1 - x, 3);
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'linear':
    default:
      return x;
  }
}

export function evaluateKeyframes(
  keyframes: Keyframe[],
  property: KeyframeProperty,
  time: number,
  fallbackValue: number,
): number {
  if (!keyframes || keyframes.length === 0) return fallbackValue;
  const matching = keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.time - b.time);

  if (matching.length === 0) return fallbackValue;
  if (time <= matching[0].time) return matching[0].value;
  const last = matching[matching.length - 1];
  if (time >= last.time) return last.value;

  for (let i = 0; i < matching.length - 1; i++) {
    const a = matching[i];
    const b = matching[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time;
      if (span <= 1e-6) return b.value;
      const eased = applyEasing((time - a.time) / span, a.easing);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return fallbackValue;
}
