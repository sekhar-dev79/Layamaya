import type { AppThemeId } from '@/types';

export type ResolvedAppTheme = Exclude<AppThemeId, 'system'>;

export interface AppThemeInfo {
  id: ResolvedAppTheme;
  label: string;
  hint: string;
  tone: 'dark' | 'light';
  /** Background, surface, main color, second color. Mirrors index.css. */
  colors: [string, string, string, string];
}

/** App color themes. Every one is named for a sound or a place where music happens. */
export const APP_THEMES: AppThemeInfo[] = [
  { id: 'raga-night', label: 'Raga Night', hint: 'Violet and gold', tone: 'dark', colors: ['#0d0b14', '#1c182c', '#9d6bff', '#f5a524'] },
  { id: 'temple-bells', label: 'Temple Bells', hint: 'Saffron and brass', tone: 'dark', colors: ['#120c08', '#241911', '#f97316', '#fbbf24'] },
  { id: 'monsoon-melody', label: 'Monsoon Melody', hint: 'Rain green and rose', tone: 'dark', colors: ['#071214', '#14262a', '#14b8a6', '#f472b6'] },
  { id: 'jazz-club', label: 'Jazz Club', hint: 'Brass on midnight blue', tone: 'dark', colors: ['#0a0e17', '#192234', '#e0ac52', '#7fa8e0'] },
  { id: 'synthwave', label: 'Synthwave', hint: 'Hot pink and cyan', tone: 'dark', colors: ['#120a20', '#271840', '#ff5cb8', '#3fe0ff'] },
  { id: 'vinyl-noir', label: 'Vinyl Noir', hint: 'True black, red label', tone: 'dark', colors: ['#000000', '#141414', '#ff5a4f', '#f2e3c4'] },
  { id: 'tube-amp', label: 'Tube Amp', hint: 'Warm valve glow', tone: 'dark', colors: ['#14100c', '#2a211a', '#ff9a4d', '#ffd9a0'] },
  { id: 'main-stage', label: 'Main Stage', hint: 'Festival lime and blue', tone: 'dark', colors: ['#07090f', '#161c2a', '#b8f03c', '#4db5ff'] },
  { id: 'opera-house', label: 'Opera House', hint: 'Wine and gilded gold', tone: 'dark', colors: ['#120709', '#27141a', '#e0b15a', '#e0526b'] },
  { id: 'radio-nights', label: 'Radio Nights', hint: 'Graphite and signal blue', tone: 'dark', colors: ['#0b0c0f', '#1b1e25', '#6ea8ff', '#ffb454'] },
  { id: 'raga-dawn', label: 'Raga Dawn', hint: 'Ivory and violet', tone: 'light', colors: ['#f7f4fb', '#ffffff', '#7c3aed', '#d97706'] },
  { id: 'sheet-music', label: 'Sheet Music', hint: 'Paper and ink', tone: 'light', colors: ['#faf7ef', '#ffffff', '#1f3a5f', '#b3261e'] },
  { id: 'acoustic', label: 'Acoustic', hint: 'Spruce and rosewood', tone: 'light', colors: ['#fbf6ee', '#fffdfa', '#c2410c', '#7c5a1e'] },
  { id: 'morning-flute', label: 'Morning Flute', hint: 'Peacock and pearl', tone: 'light', colors: ['#f0f9f8', '#ffffff', '#0f766e', '#db2777'] },
  { id: 'gramophone', label: 'Gramophone', hint: 'Soft grey and wine red', tone: 'light', colors: ['#f4f4f5', '#ffffff', '#9b1c3f', '#0f6f86'] },
  { id: 'conservatory', label: 'Conservatory', hint: 'Glasshouse green and white', tone: 'light', colors: ['#f3f7f2', '#ffffff', '#17633f', '#b4581a'] },
];

const LEGACY: Record<string, ResolvedAppTheme> = {
  'layamaya-dark': 'raga-night',
  'layamaya-light': 'raga-dawn',
  'layamaya-saffron-dark': 'temple-bells',
  'layamaya-saffron-light': 'acoustic',
  'layamaya-lotus-dark': 'monsoon-melody',
  'layamaya-lotus-light': 'morning-flute',
  graphite: 'jazz-club',
  dark: 'raga-night',
  amoled: 'vinyl-noir',
  midnight: 'jazz-club',
  'warm-neutral': 'tube-amp',
  light: 'raga-dawn',
};

/** Maps themes saved by earlier versions onto the closest music theme. */
export function normalizeAppTheme(saved: string): AppThemeId {
  if (saved === 'system' || APP_THEMES.some((t) => t.id === saved)) return saved as AppThemeId;
  return LEGACY[saved] ?? 'raga-night';
}

export function resolveAppTheme(theme: AppThemeId): AppThemeInfo {
  const id =
    theme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: light)').matches
        ? 'raga-dawn'
        : 'raga-night'
      : theme;
  return APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0];
}
