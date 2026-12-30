import { create } from 'zustand';
import { APP_CONFIG } from '@/config/app';
import type {
  AspectRatioRemapMode,
  ColorPalette,
  EffectSettings,
  ExportHistoryEntry,
  Layer,
  LayerTransform,
  Project,
  ProjectTemplate,
  UserPreset,
} from '@/types';
import {
  BUILTIN_TEMPLATES,
  createDefaultProject, backdropStops } from '@/templates/builtinTemplates';
import { getThemeById } from '@/themes/visualizationThemes';
import { db, getLastActiveProjectId, setLastActiveProjectId } from '@/services/storage/db';
import { createId, createSeededRandom, randomSeed } from '@/utils/random';
import { computeAspectPresetDimensions } from '@/utils/dimensions';

const MAX_HISTORY = 50;

function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

interface ProjectState {
  project: Project;
  savedProjects: Project[];
  customTemplates: ProjectTemplate[];
  userPresets: UserPreset[];
  customPalettes: ColorPalette[];
  exportHistory: ExportHistoryEntry[];
  dirty: boolean;
  lastSavedAt: number | null;
  hydrated: boolean;

  undoStack: Project[];
  redoStack: Project[];
  lastCoalesceKey: string | null;
  lastCoalesceTime: number;

  hydrate: (fallbackTrackId?: string, fallbackTitle?: string) => Promise<void>;
  setProject: (project: Project, recordHistory?: boolean) => void;
  newProject: (trackId?: string, trackTitle?: string) => void;
  openProjectById: (id: string) => Promise<void>;
  saveCurrentProject: () => Promise<void>;
  renameProject: (name: string) => void;
  duplicateProject: (id: string) => Promise<Project | null>;
  deleteProject: (id: string) => Promise<void>;
  toggleFavoriteProject: (id: string) => Promise<void>;

  updateProject: (updater: (p: Project) => Project, coalesceKey?: string) => void;
  updateLayer: (id: string, updater: (l: Layer) => Layer, coalesceKey?: string) => void;
  updateLayerTransform: (id: string, patch: Partial<LayerTransform>, coalesceKey?: string) => void;
  addLayer: (layer: Layer) => void;
  removeLayer: (id: string) => void;
  duplicateLayer: (id: string) => Layer | null;
  reorderLayer: (fromIndex: number, toIndex: number) => void;
  moveLayerOrder: (id: string, direction: 'up' | 'down' | 'front' | 'back') => void;
  applyTheme: (themeId: string, includeEffects?: boolean) => void;
  applyPalette: (palette: ColorPalette) => void;
  applyTemplate: (template: ProjectTemplate, options?: { keepStyle?: boolean; keepTheme?: boolean }) => void;
  applyMultiCombo: (vizLayers: Layer[]) => void;
  autoArrangeVisualizers: (mode: 'stacked' | 'side-by-side' | 'top-bottom') => void;
  changeAspectRatio: (aspectRatioId: string, width: number, height: number, remapMode?: AspectRatioRemapMode) => void;
  updateEffects: (patch: Partial<EffectSettings>, coalesceKey?: string) => void;
  randomizeComposition: (locks: { background: boolean; aspect: boolean; text: boolean; style: boolean }) => void;

  undo: () => void;
  redo: () => void;

  savePreset: (preset: Omit<UserPreset, 'id' | 'createdAt' | 'updatedAt'>) => Promise<UserPreset>;
  deletePreset: (id: string) => Promise<void>;
  saveCustomPalette: (palette: ColorPalette) => Promise<void>;
  deleteCustomPalette: (id: string) => Promise<void>;
  saveCustomTemplate: (name: string, category: string, description: string) => Promise<ProjectTemplate>;
  deleteCustomTemplate: (id: string) => Promise<void>;
  addExportHistory: (entry: ExportHistoryEntry) => Promise<void>;
  deleteExportHistory: (id: string) => Promise<void>;
  clearExportHistory: () => Promise<void>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: createDefaultProject(),
  savedProjects: [],
  customTemplates: [],
  userPresets: [],
  customPalettes: [],
  exportHistory: [],
  dirty: false,
  lastSavedAt: null,
  hydrated: false,
  undoStack: [],
  redoStack: [],
  lastCoalesceKey: null,
  lastCoalesceTime: 0,

  hydrate: async (fallbackTrackId, fallbackTitle) => {
    try {
      const [savedProjects, customTemplates, userPresets, customPalettes, exportHistory, lastId] =
        await Promise.all([
          db.projects.orderBy('updatedAt').reverse().toArray(),
          db.templates.toArray(),
          db.presets.orderBy('updatedAt').reverse().toArray(),
          db.palettes.toArray(),
          db.exportHistory.orderBy('createdAt').reverse().toArray(),
          getLastActiveProjectId(),
        ]);

      let active = lastId ? savedProjects.find((p) => p.id === lastId) : savedProjects[0];
      if (!active) {
        active = createDefaultProject(fallbackTrackId, fallbackTitle);
        await db.projects.put(active);
        savedProjects.unshift(active);
        await setLastActiveProjectId(active.id);
      } else if (!active.trackId && fallbackTrackId) {
        active = { ...active, trackId: fallbackTrackId };
      }

      set({
        project: active,
        savedProjects,
        customTemplates,
        userPresets,
        customPalettes,
        exportHistory,
        dirty: false,
        lastSavedAt: active.updatedAt,
        hydrated: true,
        undoStack: [],
        redoStack: [],
      });
    } catch {
      set({
        project: createDefaultProject(fallbackTrackId, fallbackTitle),
        hydrated: true,
      });
    }
  },

  setProject: (next, recordHistory = true) => {
    const cur = get();
    set({
      project: next,
      dirty: true,
      undoStack: recordHistory ? [...cur.undoStack.slice(-(MAX_HISTORY - 1)), cloneProject(cur.project)] : cur.undoStack,
      redoStack: recordHistory ? [] : cur.redoStack,
    });
    void setLastActiveProjectId(next.id);
  },

  newProject: (trackId, trackTitle) => {
    if (get().dirty) void get().saveCurrentProject().catch(() => {});
    const p = createDefaultProject(trackId, trackTitle);
    set({
      project: p,
      dirty: true,
      undoStack: [],
      redoStack: [],
    });
    void db.projects
      .put(p)
      .then(async () => {
        await setLastActiveProjectId(p.id);
        const savedProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
        set((s) => (s.project === p ? { savedProjects, dirty: false, lastSavedAt: Date.now() } : { savedProjects }));
      })
      // It stays marked as unsaved, so the autosave tries again and reports it
      .catch(() => {});
  },

  openProjectById: async (id) => {
    // Edits made since the last autosave would be lost with the switch
    if (get().dirty) await get().saveCurrentProject().catch(() => {});
    const found = await db.projects.get(id);
    if (!found) return;
    await setLastActiveProjectId(found.id);
    set({
      project: found,
      dirty: false,
      lastSavedAt: found.updatedAt,
      undoStack: [],
      redoStack: [],
    });
  },

  saveCurrentProject: async () => {
    const now = Date.now();
    const saving = get().project;
    const updated: Project = {
      ...saving,
      schemaVersion: APP_CONFIG.schemaVersion,
      updatedAt: now,
    };
    await db.projects.put(updated);
    if (get().project.id === updated.id) await setLastActiveProjectId(updated.id);
    const savedProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
    // The project may have been edited or switched while it was being written: never put the older one back
    if (get().project === saving) set({ project: updated, savedProjects, dirty: false, lastSavedAt: now });
    else set({ savedProjects, lastSavedAt: now });
  },

  renameProject: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    get().updateProject((p) => ({ ...p, name: trimmed, updatedAt: Date.now() }));
  },

  duplicateProject: async (id) => {
    const orig = await db.projects.get(id);
    if (!orig) return null;
    const now = Date.now();
    const copy: Project = {
      ...cloneProject(orig),
      id: createId('proj'),
      name: `${orig.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(copy);
    const savedProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
    set({ savedProjects });
    return copy;
  },

  deleteProject: async (id) => {
    await db.projects.delete(id);
    const savedProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
    const isCurrent = get().project.id === id;
    if (isCurrent) {
      const next = savedProjects[0] ?? createDefaultProject();
      set({ project: next, savedProjects, undoStack: [], redoStack: [] });
      await setLastActiveProjectId(next.id);
    } else {
      set({ savedProjects });
    }
  },

  toggleFavoriteProject: async (id) => {
    const orig = await db.projects.get(id);
    if (!orig) return;
    const updated = { ...orig, favorite: !orig.favorite };
    await db.projects.put(updated);
    const savedProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
    set((s) => ({
      savedProjects,
      project: s.project.id === id ? { ...s.project, favorite: updated.favorite } : s.project,
    }));
  },

  updateProject: (updater, coalesceKey) => {
    const s = get();
    const now = Date.now();
    const shouldCoalesce =
      Boolean(coalesceKey) &&
      s.lastCoalesceKey === coalesceKey &&
      now - s.lastCoalesceTime < 650;

    const next = updater(s.project);
    set({
      project: { ...next, updatedAt: now },
      dirty: true,
      undoStack: shouldCoalesce
        ? s.undoStack
        : [...s.undoStack.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)],
      redoStack: [],
      lastCoalesceKey: coalesceKey ?? null,
      lastCoalesceTime: now,
    });
  },

  updateLayer: (id, updater, coalesceKey) => {
    get().updateProject(
      (p) => ({
        ...p,
        layers: p.layers.map((l) => (l.id === id ? updater(l) : l)),
      }),
      coalesceKey,
    );
  },

  updateLayerTransform: (id, patch, coalesceKey) => {
    get().updateLayer(
      id,
      (l) => ({ ...l, transform: { ...l.transform, ...patch } }),
      coalesceKey,
    );
  },

  addLayer: (layer) => {
    get().updateProject((p) => ({ ...p, layers: [...p.layers, layer] }));
  },

  removeLayer: (id) => {
    get().updateProject((p) => {
      if (p.layers.length <= 1) return p;
      return { ...p, layers: p.layers.filter((l) => l.id !== id) };
    });
  },

  duplicateLayer: (id) => {
    const p = get().project;
    const orig = p.layers.find((l) => l.id === id);
    if (!orig) return null;
    const copy: Layer = {
      ...(JSON.parse(JSON.stringify(orig)) as Layer),
      id: createId('layer'),
      name: `${orig.name} Copy`,
      transform: { ...orig.transform, x: Math.min(0.95, orig.transform.x + 0.03), y: Math.min(0.95, orig.transform.y + 0.03) },
    };
    get().updateProject((curr) => ({ ...curr, layers: [...curr.layers, copy] }));
    return copy;
  },

  reorderLayer: (fromIndex, toIndex) => {
    get().updateProject((p) => {
      const next = [...p.layers];
      if (fromIndex < 0 || fromIndex >= next.length || toIndex < 0 || toIndex >= next.length) return p;
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...p, layers: next };
    });
  },

  moveLayerOrder: (id, direction) => {
    const layers = get().project.layers;
    const idx = layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    if (direction === 'up' && idx < layers.length - 1) get().reorderLayer(idx, idx + 1);
    else if (direction === 'down' && idx > 0) get().reorderLayer(idx, idx - 1);
    else if (direction === 'front') get().reorderLayer(idx, layers.length - 1);
    else if (direction === 'back') get().reorderLayer(idx, 0);
  },

  applyTheme: (themeId, includeEffects = true) => {
    const theme = getThemeById(themeId);
    get().updateProject((p) => ({
      ...p,
      themeId: theme.id,
      palette: { ...theme.palette },
      // Preserve user's background image & layout unless changing palette colors
      layers: p.layers.map((l) => {
        if (l.type === 'visualization') {
          return {
            ...l,
            glowIntensity: theme.glowIntensity,
            glowColor: theme.glowColor,
            gradientAngle: theme.gradientAngle,
            gradientSpeed: theme.gradientSpeed,
            paletteOverride: undefined,
          };
        }
        return l;
      }),
      effects: includeEffects
        ? {
            ...p.effects,
            vignette: theme.defaultEffects.vignette,
            filmGrain: theme.defaultEffects.grain,
            bloom: theme.defaultEffects.bloom,
            scanlines: theme.defaultEffects.scanlines,
          }
        : p.effects,
    }));
  },

  applyPalette: (palette) => {
    get().updateProject((p) => ({
      ...p,
      palette: { ...palette, gradient: palette.gradient.map((g) => ({ ...g })) },
      layers: p.layers.map((l) => (l.type === 'visualization' ? { ...l, paletteOverride: undefined } : l)),
    }));
  },

  applyTemplate: (template, options) => {
    const keepStyle = options?.keepStyle ?? false;
    const keepTheme = options?.keepTheme ?? false;
    get().updateProject((p) => {
      const dims = computeAspectPresetDimensions(template.recommendedAspectRatioId, 1080);
      const currentViz = p.layers.find((l) => l.type === 'visualization');
      const nextPalette = keepTheme
        ? (JSON.parse(JSON.stringify(p.palette)) as ColorPalette)
        : (JSON.parse(JSON.stringify(template.palette)) as ColorPalette);

      const nextLayers = (JSON.parse(JSON.stringify(template.layers)) as Layer[]).map((l) => {
        const cloned: Layer = { ...l, id: createId('layer') };
        if (cloned.type === 'visualization') {
          if (keepStyle && currentViz && currentViz.type === 'visualization') {
            cloned.pluginId = currentViz.pluginId;
            cloned.name = currentViz.name;
            cloned.config = JSON.parse(JSON.stringify(currentViz.config)) as Record<string, string | number | boolean>;
            cloned.colorMode = currentViz.colorMode;
            cloned.sequence = currentViz.sequence
              ? (JSON.parse(JSON.stringify(currentViz.sequence)) as typeof currentViz.sequence)
              : undefined;
          }
          if (keepTheme && currentViz && currentViz.type === 'visualization') {
            cloned.glowIntensity = currentViz.glowIntensity;
            cloned.glowColor = currentViz.glowColor;
            cloned.paletteOverride = undefined;
          }
        }
        if (cloned.type === 'background' && keepTheme) {
          cloned.solidColor = nextPalette.background;
          cloned.gradient = { ...cloned.gradient, stops: backdropStops(nextPalette) };
        }
        if ((cloned.type === 'text' || cloned.type === 'watermark') && keepTheme && cloned.source === 'track-title') {
          cloned.color = nextPalette.text;
        }
        return cloned;
      });

      return {
        ...p,
        templateId: template.id,
        themeId: keepTheme ? p.themeId : template.themeId,
        palette: nextPalette,
        layers: nextLayers,
        effects: keepTheme ? { ...p.effects } : { ...template.effects },
        canvas: {
          ...p.canvas,
          aspectRatioId: template.recommendedAspectRatioId,
          width: dims.width,
          height: dims.height,
        },
        exportConfig: {
          ...p.exportConfig,
          width: dims.width,
          height: dims.height,
        },
      };
    });
  },

  applyMultiCombo: (vizLayers) => {
    get().updateProject((p) => {
      // Replace only visualization layers; keep background, text, artwork, aspect ratio & color theme intact
      const bgIdx = p.layers.findIndex((l) => l.type === 'background');
      const nonViz = p.layers.filter((l) => l.type !== 'visualization');
      const insertAt = bgIdx >= 0 ? bgIdx + 1 : 0;
      const merged = [
        ...nonViz.slice(0, insertAt),
        ...vizLayers,
        ...nonViz.slice(insertAt),
      ];
      return { ...p, layers: merged };
    });
  },

  autoArrangeVisualizers: (mode) => {
    get().updateProject((p) => {
      const vizIndices = p.layers
        .map((l, idx) => (l.type === 'visualization' && l.visible ? idx : -1))
        .filter((idx) => idx >= 0);
      const count = vizIndices.length;
      if (count < 2) return p;
      const next = [...p.layers];
      vizIndices.forEach((layerIdx, k) => {
        const l = next[layerIdx];
        if (mode === 'stacked') {
          next[layerIdx] = {
            ...l,
            transform: { ...l.transform, x: 0.5, y: 0.46, width: 0.94, height: 0.66 },
          };
        } else if (mode === 'side-by-side') {
          const w = Math.max(0.28, 0.94 / count);
          const x = 0.03 + w * (k + 0.5);
          next[layerIdx] = {
            ...l,
            transform: { ...l.transform, x, y: 0.48, width: w * 0.96, height: 0.56 },
          };
        } else {
          const span = 0.64;
          const h = Math.max(0.2, span / count);
          const y = 0.14 + h * (k + 0.5);
          next[layerIdx] = {
            ...l,
            transform: { ...l.transform, x: 0.5, y, width: 0.94, height: h * 0.96 },
          };
        }
      });
      return { ...p, layers: next };
    });
  },

  changeAspectRatio: (aspectRatioId, width, height, remapMode = 'preserve-relative') => {
    get().updateProject((p) => {
      const nextLayers =
        remapMode === 'recenter'
          ? p.layers.map((l) =>
              l.type === 'background' || l.type === 'effect'
                ? l
                : { ...l, transform: { ...l.transform, x: 0.5 } },
            )
          : remapMode === 'fit'
            ? p.layers.map((l) =>
                l.type === 'visualization'
                  ? { ...l, transform: { ...l.transform, width: 0.86, height: 0.65, x: 0.5, y: 0.45 } }
                  : l,
              )
            : p.layers;

      return {
        ...p,
        canvas: { ...p.canvas, aspectRatioId, width, height },
        exportConfig: { ...p.exportConfig, width, height },
        layers: nextLayers,
      };
    });
  },

  updateEffects: (patch, coalesceKey) => {
    get().updateProject((p) => ({ ...p, effects: { ...p.effects, ...patch } }), coalesceKey);
  },

  randomizeComposition: (locks) => {
    const seed = randomSeed();
    const rng = createSeededRandom(seed);
    const tpl = BUILTIN_TEMPLATES[Math.floor(rng() * BUILTIN_TEMPLATES.length)];
    const hueBase = Math.floor(rng() * 360);
    const c1 = `hsl(${hueBase}, 85%, 60%)`;
    const c2 = `hsl(${(hueBase + 135) % 360}, 85%, 56%)`;
    const c3 = `hsl(${(hueBase + 65) % 360}, 90%, 64%)`;
    // Convert hsl to hex cleanly using temp canvas or reuse template palette
    void c1; void c2; void c3;

    get().updateProject((p) => {
      const nextPalette = tpl.palette;
      const nextLayers = p.layers.map((l) => {
        if (l.type === 'background' && !locks.background) {
          return {
            ...l,
            gradient: { ...l.gradient, stops: nextPalette.gradient },
          };
        }
        if (l.type === 'visualization' && !locks.style) {
          const vizTpl = tpl.layers.find((x) => x.type === 'visualization');
          if (vizTpl && vizTpl.type === 'visualization') {
            return { ...l, pluginId: vizTpl.pluginId, config: { ...vizTpl.config }, seed };
          }
        }
        return l;
      });
      return {
        ...p,
        seed,
        palette: nextPalette,
        themeId: tpl.themeId,
        layers: nextLayers,
        effects: {
          ...p.effects,
          glow: 0.2 + rng() * 0.45,
          bloom: 0.1 + rng() * 0.28,
        },
      };
    });
  },

  undo: () => {
    const s = get();
    if (s.undoStack.length === 0) return;
    const previous = s.undoStack[s.undoStack.length - 1];
    set({
      project: previous,
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)],
      dirty: true,
      lastCoalesceKey: null,
    });
  },

  redo: () => {
    const s = get();
    if (s.redoStack.length === 0) return;
    const next = s.redoStack[s.redoStack.length - 1];
    set({
      project: next,
      undoStack: [...s.undoStack.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)],
      redoStack: s.redoStack.slice(0, -1),
      dirty: true,
      lastCoalesceKey: null,
    });
  },

  savePreset: async (input) => {
    const now = Date.now();
    const preset: UserPreset = {
      id: createId('preset'),
      createdAt: now,
      updatedAt: now,
      ...input,
    };
    await db.presets.put(preset);
    const userPresets = await db.presets.orderBy('updatedAt').reverse().toArray();
    set({ userPresets });
    return preset;
  },

  deletePreset: async (id) => {
    await db.presets.delete(id);
    const userPresets = await db.presets.orderBy('updatedAt').reverse().toArray();
    set({ userPresets });
  },

  saveCustomPalette: async (palette) => {
    const custom: ColorPalette = { ...palette, isCustom: true };
    await db.palettes.put(custom);
    const customPalettes = await db.palettes.toArray();
    set({ customPalettes });
  },

  deleteCustomPalette: async (id) => {
    await db.palettes.delete(id);
    const customPalettes = await db.palettes.toArray();
    set({ customPalettes });
  },

  saveCustomTemplate: async (name, category, description) => {
    const p = get().project;
    const tpl: ProjectTemplate = {
      id: createId('tpl'),
      name: name.trim() || 'Custom Template',
      category: category || 'Custom',
      description: description || 'User saved composition template.',
      isCustom: true,
      previewGradient: `linear-gradient(135deg, ${p.palette.primary}, ${p.palette.secondary})`,
      recommendedAspectRatioId: p.canvas.aspectRatioId,
      themeId: p.themeId,
      palette: JSON.parse(JSON.stringify(p.palette)) as ColorPalette,
      layers: JSON.parse(JSON.stringify(p.layers)) as Layer[],
      effects: { ...p.effects },
    };
    await db.templates.put(tpl);
    const customTemplates = await db.templates.toArray();
    set({ customTemplates });
    return tpl;
  },

  deleteCustomTemplate: async (id) => {
    await db.templates.delete(id);
    const customTemplates = await db.templates.toArray();
    set({ customTemplates });
  },

  addExportHistory: async (entry) => {
    await db.exportHistory.put(entry);
    const exportHistory = await db.exportHistory.orderBy('createdAt').reverse().toArray();
    set({ exportHistory });
  },

  deleteExportHistory: async (id) => {
    await db.exportHistory.delete(id);
    const exportHistory = await db.exportHistory.orderBy('createdAt').reverse().toArray();
    set({ exportHistory });
  },

  clearExportHistory: async () => {
    await db.exportHistory.clear();
    set({ exportHistory: [] });
  },
}));
