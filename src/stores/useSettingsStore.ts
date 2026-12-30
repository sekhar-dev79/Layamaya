import { create } from 'zustand';
import {
  DEFAULT_USER_SETTINGS,
  type UserSettings,
} from '@/types';
import { normalizeAppTheme, resolveAppTheme } from '@/config/appThemes';
import { loadSettingsFromDb, saveSettingsToDb } from '@/services/storage/db';

function applyThemeAttributes(settings: UserSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const theme = resolveAppTheme(settings.appTheme);
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-tone', theme.tone);
  // Keeps the phone's status bar the same color as the app
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.colors[0]);
  try {
    localStorage.setItem('layamaya-theme', theme.id);
  } catch {
    // Private mode: the theme is still applied, just not remembered before settings load
  }
  root.setAttribute('data-high-contrast', String(settings.highContrast));
  root.setAttribute('data-large-text', String(settings.largeText));
}

interface SettingsState {
  settings: UserSettings;
  loaded: boolean;
  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => void;
  resetSettings: () => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: { ...DEFAULT_USER_SETTINGS },
  loaded: false,

  hydrate: async () => {
    const saved = await loadSettingsFromDb();
    const merged: UserSettings = { ...DEFAULT_USER_SETTINGS, ...(saved ?? {}) };
    merged.appTheme = normalizeAppTheme(merged.appTheme);
    applyThemeAttributes(merged);
    set({ settings: merged, loaded: true });
  },

  updateSettings: (patch) => {
    const next: UserSettings = { ...get().settings, ...patch };
    applyThemeAttributes(next);
    set({ settings: next });
    void saveSettingsToDb(next);
  },

  resetSettings: () => {
    const next = { ...DEFAULT_USER_SETTINGS };
    applyThemeAttributes(next);
    set({ settings: next });
    void saveSettingsToDb(next);
  },
}));
