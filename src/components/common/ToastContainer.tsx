import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { useEditorStore } from '@/stores/useEditorStore';
import { AnimatePresence, motion } from 'motion/react';

export function ToastContainer() {
  const toasts = useEditorStore((s) => s.toasts);
  const dismiss = useEditorStore((s) => s.dismissToast);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-3 bottom-20 left-3 z-[90] flex flex-col gap-2 sm:right-4 sm:left-auto sm:w-full sm:max-w-xs"
    >
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon =
            t.kind === 'success'
              ? CheckCircle2
              : t.kind === 'error'
                ? AlertCircle
                : t.kind === 'warning'
                  ? AlertTriangle
                  : Info;
          const color =
            t.kind === 'success'
              ? 'text-[var(--success)]'
              : t.kind === 'error'
                ? 'text-[var(--danger)]'
                : t.kind === 'warning'
                  ? 'text-[var(--warning)]'
                  : 'text-[var(--accent-secondary)]';
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5 shadow-xl"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</div>
                {t.description && (
                  <div className="mt-0.5 text-[13px] leading-snug [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                    {t.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismiss(t.id)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
