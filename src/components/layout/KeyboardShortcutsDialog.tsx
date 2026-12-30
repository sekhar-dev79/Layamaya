import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';
import { useEditorStore } from '@/stores/useEditorStore';

const SHORTCUTS = [
  { key: 'Ctrl / Cmd + K', desc: 'Search the whole app' },
  { key: 'Space', desc: 'Play or pause' },
  { key: '← / →', desc: 'Move the selected layer, or skip 5 seconds' },
  { key: 'Shift + Arrows', desc: 'Move the selected layer in bigger steps' },
  { key: 'Ctrl / Cmd + S', desc: 'Save the project' },
  { key: 'Ctrl / Cmd + Z', desc: 'Undo' },
  { key: 'Ctrl / Cmd + Shift + Z', desc: 'Redo' },
  { key: 'Ctrl / Cmd + D', desc: 'Copy the selected layer' },
  { key: 'Delete', desc: 'Remove the selected layer' },
  { key: 'Ctrl / Cmd + E', desc: 'Export a video' },
  { key: 'F', desc: 'Full screen preview' },
  { key: 'Escape', desc: 'Clear the selection, or close what is open' },
];

export function KeyboardShortcutsDialog() {
  const open = useEditorStore((s) => s.shortcutsDialogOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsDialogOpen);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-[var(--accent)]" />
              <Dialog.Title className="text-base font-semibold">Keyboard shortcuts</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close shortcuts" className="rounded p-1 hover:bg-[var(--bg-hover)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div>
            {SHORTCUTS.map((s) => (
              <div key={s.key} className="flex items-center justify-between border-b border-[var(--border-subtle)] py-2 text-[13px] last:border-0">
                <span className="text-[var(--text-secondary)]">{s.desc}</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
