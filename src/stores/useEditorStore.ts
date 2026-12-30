import { create } from 'zustand';
import { createId } from '@/utils/random';

export type LeftSidebarTab =
  | 'audio'
  | 'styles'
  | 'templates'
  | 'background'
  | 'images'
  | 'text'
  | 'elements'
  | 'layers'
  | 'effects'
  | 'presets';

export type MobileTab = 'audio' | 'templates' | 'styles' | 'themes' | 'canvas' | 'layers' | 'design' | 'export';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
}

interface EditorState {
  selectedLayerIds: string[];
  leftTab: LeftSidebarTab;
  mobileTab: MobileTab;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomCollapsed: boolean;
  leftWidth: number;
  rightWidth: number;
  canvasZoom: number | 'fit';
  previewQuality: 0.5 | 0.75 | 1;
  fullscreenPreview: boolean;
  exportDialogOpen: boolean;
  shortcutsDialogOpen: boolean;
  paletteOpen: boolean;
  projectDialogOpen: boolean;
  currentTimeDisplay: number;
  durationDisplay: number;
  isPlaying: boolean;
  estimatedBpm: number;
  liveFps: number;
  toasts: ToastMessage[];

  selectLayer: (id: string, multi?: boolean, revealInspector?: boolean) => void;
  setSelectedLayerIds: (ids: string[]) => void;
  clearSelection: () => void;
  setRightCollapsed: (collapsed: boolean) => void;
  setLeftTab: (tab: LeftSidebarTab) => void;
  setMobileTab: (tab: MobileTab) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  toggleBottom: () => void;
  setLeftWidth: (w: number) => void;
  setRightWidth: (w: number) => void;
  resetLayout: () => void;
  setCanvasZoom: (zoom: number | 'fit') => void;
  setPreviewQuality: (scale: 0.5 | 0.75 | 1) => void;
  setFullscreenPreview: (open: boolean) => void;
  setExportDialogOpen: (open: boolean) => void;
  setShortcutsDialogOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setProjectDialogOpen: (open: boolean) => void;
  setPlaybackTelemetry: (t: { currentTime?: number; duration?: number; isPlaying?: boolean; estimatedBpm?: number; liveFps?: number }) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

/** Wide screens have room for longer names in the left panel */
const LEFT_WIDTH = typeof window !== 'undefined' && window.innerWidth >= 1360 ? 336 : 304;

export const useEditorStore = create<EditorState>((set, get) => ({
  selectedLayerIds: ['layer_viz_main'],
  leftTab: 'styles',
  mobileTab: 'styles',
  leftCollapsed: false,
  rightCollapsed: false,
  bottomCollapsed: false,
  leftWidth: LEFT_WIDTH,
  rightWidth: 296,
  canvasZoom: 'fit',
  previewQuality: 1,
  fullscreenPreview: false,
  exportDialogOpen: false,
  shortcutsDialogOpen: false,
  paletteOpen: false,
  projectDialogOpen: false,
  currentTimeDisplay: 0,
  durationDisplay: 0,
  isPlaying: false,
  estimatedBpm: 0,
  liveFps: 60,
  toasts: [],

  selectLayer: (id, multi = false, revealInspector = false) =>
    set((s) => {
      const nextRight = revealInspector ? false : s.rightCollapsed;
      if (!multi) return { selectedLayerIds: [id], rightCollapsed: nextRight };
      const exists = s.selectedLayerIds.includes(id);
      return {
        selectedLayerIds: exists
          ? s.selectedLayerIds.filter((x) => x !== id)
          : [...s.selectedLayerIds, id],
        rightCollapsed: nextRight,
      };
    }),
  setSelectedLayerIds: (ids) => set({ selectedLayerIds: ids }),
  clearSelection: () => set({ selectedLayerIds: [] }),
  setRightCollapsed: (collapsed) => set({ rightCollapsed: collapsed }),
  setLeftTab: (tab) => set({ leftTab: tab, leftCollapsed: false }),
  setMobileTab: (tab) => set({ mobileTab: tab }),
  toggleLeft: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
  toggleRight: () => set((s) => ({ rightCollapsed: !s.rightCollapsed })),
  toggleBottom: () => set((s) => ({ bottomCollapsed: !s.bottomCollapsed })),
  setLeftWidth: (w) => set({ leftWidth: Math.max(220, Math.min(420, w)) }),
  setRightWidth: (w) => set({ rightWidth: Math.max(240, Math.min(440, w)) }),
  resetLayout: () =>
    set({
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
      leftWidth: LEFT_WIDTH,
      rightWidth: 296,
      canvasZoom: 'fit',
    }),
  setCanvasZoom: (zoom) => set({ canvasZoom: zoom }),
  setPreviewQuality: (scale) => set({ previewQuality: scale }),
  setFullscreenPreview: (open) => set({ fullscreenPreview: open }),
  setExportDialogOpen: (open) => set({ exportDialogOpen: open }),
  setShortcutsDialogOpen: (open) => set({ shortcutsDialogOpen: open }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setProjectDialogOpen: (open) => set({ projectDialogOpen: open }),
  setPlaybackTelemetry: (t) =>
    set((s) => ({
      currentTimeDisplay: t.currentTime ?? s.currentTimeDisplay,
      durationDisplay: t.duration ?? s.durationDisplay,
      isPlaying: t.isPlaying ?? s.isPlaying,
      estimatedBpm: t.estimatedBpm ?? s.estimatedBpm,
      liveFps: t.liveFps ?? s.liveFps,
    })),

  pushToast: (toast) => {
    const id = createId('toast');
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, toast.kind === 'error' ? 7000 : 4200);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
