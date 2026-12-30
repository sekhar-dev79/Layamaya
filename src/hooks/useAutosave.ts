import { useEffect } from 'react';
import { useEditorStore } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';

const RETRY_SEC = 30;

/** Saves the open project and says so plainly when the browser refuses. */
export async function saveProject(announce: boolean): Promise<boolean> {
  const { pushToast } = useEditorStore.getState();
  try {
    await useProjectStore.getState().saveCurrentProject();
    if (announce) pushToast({ kind: 'success', title: 'Project saved' });
    return true;
  } catch (err) {
    const full = err instanceof Error && /quota/i.test(`${err.name} ${err.message}`);
    pushToast({
      kind: 'error',
      title: 'Your project could not be saved',
      description: full
        ? 'This browser is out of space. Remove songs or projects you no longer need, then save again.'
        : 'This browser is not letting the app store data. Download the project from the Projects page to keep it.',
    });
    return false;
  }
}

/** Keeps edits safe: every few seconds, and at once when the page is hidden or closed. */
export function useAutosave(everySec: number) {
  const dirty = useProjectStore((s) => s.dirty);

  useEffect(() => {
    if (!dirty || everySec <= 0) return;
    let timer = 0;
    const run = async (first: boolean) => {
      const saved = first ? await saveProject(false) : await useProjectStore.getState().saveCurrentProject().then(() => true, () => false);
      // Still unsaved: it failed, or the project was edited while it was being written
      if (useProjectStore.getState().dirty) timer = window.setTimeout(() => void run(saved), (saved ? everySec : RETRY_SEC) * 1000);
    };
    timer = window.setTimeout(() => void run(true), everySec * 1000);
    return () => window.clearTimeout(timer);
  }, [dirty, everySec]);

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden' && useProjectStore.getState().dirty) {
        void useProjectStore.getState().saveCurrentProject().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);
}
