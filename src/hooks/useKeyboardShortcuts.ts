import { useEffect } from 'react';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { useEditorStore } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void useProjectStore.getState().saveCurrentProject().then(() => {
          useEditorStore.getState().pushToast({ kind: 'success', title: 'Project saved locally' });
        });
        return;
      }

      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        useEditorStore.getState().setExportDialogOpen(true);
        return;
      }

      if (isTyping) return;

      if (e.code === 'Space') {
        e.preventDefault();
        void playbackEngine.togglePlay();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        useProjectStore.getState().undo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        useProjectStore.getState().redo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const id = useEditorStore.getState().selectedLayerIds[0];
        if (id) {
          const copy = useProjectStore.getState().duplicateLayer(id);
          if (copy) useEditorStore.getState().selectLayer(copy.id);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = useEditorStore.getState().selectedLayerIds[0];
        if (!id) return;
        const layer = useProjectStore.getState().project.layers.find((l) => l.id === id);
        if (layer && layer.type !== 'background' && !layer.locked) {
          e.preventDefault();
          useProjectStore.getState().removeLayer(id);
          useEditorStore.getState().clearSelection();
        }
        return;
      }

      if (e.key === 'Escape') {
        const ed = useEditorStore.getState();
        if (ed.fullscreenPreview) ed.setFullscreenPreview(false);
        else ed.clearSelection();
        return;
      }

      if (e.key.toLowerCase() === 'f' && !mod) {
        const ed = useEditorStore.getState();
        ed.setFullscreenPreview(!ed.fullscreenPreview);
        return;
      }

      const selectedId = useEditorStore.getState().selectedLayerIds[0];
      const step = e.shiftKey ? 0.03 : 0.005;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        if (selectedId) {
          const layer = useProjectStore.getState().project.layers.find((l) => l.id === selectedId);
          if (layer && layer.type !== 'background' && !layer.locked) {
            e.preventDefault();
            const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            useProjectStore.getState().updateLayerTransform(
              selectedId,
              {
                x: Math.max(0, Math.min(1, layer.transform.x + dx)),
                y: Math.max(0, Math.min(1, layer.transform.y + dy)),
              },
              `nudge-${selectedId}`,
            );
            return;
          }
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          playbackEngine.seekBy(-5);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          playbackEngine.seekBy(5);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
