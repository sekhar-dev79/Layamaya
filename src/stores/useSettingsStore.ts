import { create } from 'zustand';
import {
  DEFAULT_USER_SETTINGS,
  type AppThemeId,
  type UserSettings,
} from '@/types';
import { loadSettingsFromDb, saveSettingsToDb } from '@/services/storage/db';

function applyThemeAttributes(settings: UserSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const resolved: Exclude<AppThemeId, 'system'> =
    settings.appTheme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: light)').matches
        ? 'layamaya-light'
        : 'layamaya-dark'
      : settings.appTheme;
  root.setAttribute('data-theme', resolved);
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
