import type { ColorPalette } from '@/types';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';

export const BUILTIN_COLOR_PALETTES: ColorPalette[] = VISUALIZATION_THEMES.map((t) => ({
  ...t.palette,
  isCustom: false,
}));

export const DEFAULT_PALETTE: ColorPalette = {
  id: 'default-purple-cyan',
  name: 'Purple & Cyan',
  primary: '#8b5cf6',
  secondary: '#06b6d4',
  accent: '#a855f7',
  background: '#050507',
  text: '#f8fafc',
  gradient: [
    { offset: 0, color: '#8b5cf6' },
    { offset: 0.52, color: '#6366f1' },
    { offset: 1, color: '#06b6d4' },
  ],
};
