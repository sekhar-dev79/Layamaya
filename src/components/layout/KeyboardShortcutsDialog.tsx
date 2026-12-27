import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';
import { useEditorStore } from '@/stores/useEditorStore';

const SHORTCUTS = [
  { key: 'Space', desc: 'Play / Pause audio preview' },
  { key: '← / →', desc: 'Seek ±5s (or move selected layer when canvas focused)' },
  { key: 'Shift + Arrows', desc: 'Nudge selected layer in larger steps' },
  { key: 'Ctrl / Cmd + S', desc: 'Save project to IndexedDB' },
  { key: 'Ctrl / Cmd + Z', desc: 'Undo last edit' },
  { key: 'Ctrl / Cmd + Shift + Z', desc: 'Redo edit' },
  { key: 'Ctrl / Cmd + D', desc: 'Duplicate selected layer' },
  { key: 'Delete / Backspace', desc: 'Delete selected layer' },
  { key: 'Ctrl / Cmd + E', desc: 'Open Export dialog' },
  { key: 'F', desc: 'Toggle fullscreen preview' },
  { key: 'Escape', desc: 'Deselect layer or close active dialog / fullscreen' },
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
              <Dialog.Title className="text-sm font-semibold">Keyboard Shortcuts</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close shortcuts" className="rounded p-1 hover:bg-[var(--bg-hover)] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="space-y-1.5">
            {SHORTCUTS.map((s) => (
              <div key={s.key} className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 py-1.5 text-xs">
                <span className="text-[var(--text-secondary)]">{s.desc}</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]">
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
