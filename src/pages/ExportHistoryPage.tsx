import { useNavigate } from 'react-router-dom';
import { Trash2, Film } from 'lucide-react';
import { useProjectStore } from '@/stores/useProjectStore';
import { formatBytes, formatDate, formatTime } from '@/utils/format';
import { ConfirmButton, EmptyState, Page } from '@/components/common/Page';
import { Button, IconButton } from '@/components/common/ui';

export function ExportHistoryPage() {
  const navigate = useNavigate();
  const history = useProjectStore((s) => s.exportHistory);
  const deleteExportHistory = useProjectStore((s) => s.deleteExportHistory);
  const clearExportHistory = useProjectStore((s) => s.clearExportHistory);

  return (
    <Page
      title="Exports"
      intro="What you have exported in this browser. The files themselves are where your browser saves downloads."
      actions={
        history.length > 0 && (
          <ConfirmButton variant="outline" size="lg" confirmLabel="Clear the list" onConfirm={() => void clearExportHistory()}>
            <Trash2 className="h-4 w-4" /> Clear list
          </ConfirmButton>
        )
      }
    >
      {history.length === 0 ? (
        <EmptyState
          icon={<Film />}
          title="Nothing exported yet"
          action={<Button variant="primary" size="lg" onClick={() => navigate('/studio')}>Open the studio</Button>}
        >
          Make a video in the studio and choose Export. It is then listed here.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {history.map((e) => (
            <li key={e.id} className="flex items-center gap-4 px-4 py-3">
              <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--text-secondary)] uppercase">{e.container}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{e.filename}</div>
                <div className="mt-0.5 text-[13px] text-[var(--text-secondary)] tabular-nums">
                  {[`${e.width}×${e.height}`, e.fps > 0 && `${e.fps} fps`, e.durationSec > 0 && formatTime(e.durationSec), formatBytes(e.sizeBytes)].filter(Boolean).join(', ')}
                </div>
              </div>
              <time className="hidden shrink-0 text-[13px] text-[var(--text-muted)] sm:block" dateTime={new Date(e.createdAt).toISOString()}>{formatDate(e.createdAt)}</time>
              <IconButton label="Remove from this list" size="md" onClick={() => void deleteExportHistory(e.id)}>
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
