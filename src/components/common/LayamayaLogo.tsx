import { useId } from 'react';
import { cn } from '@/components/common/ui';

export interface LayamayaLogoProps {
  size?: number;
  className?: string;
}

/**
 * Layamaya brand emblem — symmetrical 4-petal Lissajous harmonic knot.
 * Unites:
 * - "Laya" (rhythm): continuous harmonic frequency loops with woven over/under symmetry
 * - "Maya" (visual wonder): lotus-inspired geometric optical form matching the stereo vectorscope engine
 */
export function LayamayaMark({ size = 28, className }: LayamayaLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `lm-bg-${uid}`;
  const gAId = `lm-ga-${uid}`;
  const gBId = `lm-gb-${uid}`;
  const rimId = `lm-rim-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 select-none', className)}
    >
      <defs>
        <linearGradient id={bgId} x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#161127" />
          <stop offset="100%" stopColor="#09080F" />
        </linearGradient>
        <linearGradient id={gAId} x1="20" y1="28" x2="108" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C4B5FD" />
          <stop offset="48%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id={gBId} x1="20" y1="100" x2="108" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="52%" stopColor="#C084FC" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={rimId} x1="0" y1="0" x2="0" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.03" />
        </linearGradient>
      </defs>

      {/* Clean matte obsidian-violet squircle tile with subtle edge separation */}
      <rect width="128" height="128" rx="30" fill={`url(#${bgId})`} />
      <rect x="1" y="1" width="126" height="126" rx="29" stroke={`url(#${rimId})`} strokeWidth="1.5" />

      {/* Horizontal Lissajous infinity axis (left + right petals) */}
      <path
        d="M64 64 C 48 34, 21 34, 21 64 C 21 94, 48 94, 64 64"
        stroke={`url(#${gAId})`}
        strokeWidth="12"
        strokeLinecap="round"
      />
      <path
        d="M64 64 C 80 34, 107 34, 107 64 C 107 94, 80 94, 64 64"
        stroke={`url(#${gBId})`}
        strokeWidth="12"
        strokeLinecap="round"
      />

      {/* Subtle dark cutover halo at center so vertical petals weave cleanly over the horizontal wave */}
      <path
        d="M52 55 C 58 60, 70 68, 76 73"
        stroke="#0F0B1C"
        strokeWidth="17"
        strokeLinecap="round"
        strokeOpacity="0.88"
      />

      {/* Vertical Lissajous harmonic axis (top + bottom petals forming 4-petal lotus knot) */}
      <path
        d="M64 64 C 42 48, 42 21, 64 21 C 86 21, 86 48, 64 64"
        stroke={`url(#${gBId})`}
        strokeWidth="12"
        strokeLinecap="round"
      />
      <path
        d="M64 64 C 42 80, 42 107, 64 107 C 86 107, 86 80, 64 64"
        stroke={`url(#${gAId})`}
        strokeWidth="12"
        strokeLinecap="round"
      />

      {/* Crisp minimal center crossover specular accent */}
      <circle cx="64" cy="64" r="3.4" fill="#FFFFFF" fillOpacity="0.92" />
    </svg>
  );
}
