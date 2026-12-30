import { lazy, Suspense, useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { useEditorStore } from '@/stores/useEditorStore';

const PalettePanel = lazy(() => import('./PalettePanel').then((m) => ({ default: m.PalettePanel })));

/** Search for everything in the app: Ctrl+K or Cmd+K. Its list is loaded the first time it opens. */
export function CommandPalette() {
  const open = useEditorStore((s) => s.paletteOpen);
  const setOpen = useEditorStore((s) => s.setPaletteOpen);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const { paletteOpen, setPaletteOpen } = useEditorStore.getState();
        setPaletteOpen(!paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-0 z-[71] mx-auto flex h-dvh w-full flex-col overflow-hidden bg-[var(--bg-surface)] focus:outline-none sm:top-[11vh] sm:h-auto sm:max-h-[min(34rem,76vh)] sm:w-[calc(100vw-3rem)] sm:max-w-2xl sm:rounded-2xl sm:border sm:border-[var(--border-strong)] sm:shadow-2xl"
        >
          <Dialog.Title className="sr-only">Search the app</Dialog.Title>
          <ErrorBoundary>
            <Suspense fallback={<div className="h-16" />}>
              <PalettePanel onClose={() => setOpen(false)} />
            </Suspense>
          </ErrorBoundary>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
