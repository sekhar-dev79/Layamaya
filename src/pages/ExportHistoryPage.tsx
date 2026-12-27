import { Trash2, Film } from 'lucide-react';
import { useProjectStore } from '@/stores/useProjectStore';
import { formatBytes, formatDate, formatTime } from '@/utils/format';
import { Badge, Button } from '@/components/common/ui';

export function ExportHistoryPage() {
  const history = useProjectStore((s) => s.exportHistory);
  const deleteExportHistory = useProjectStore((s) => s.deleteExportHistory);
  const clearExportHistory = useProjectStore((s) => s.clearExportHistory);

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold">Export History</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Log of verified local video and snapshot exports generated on this device.
            </p>
          </div>
          {history.length > 0 && (
            <Button variant="danger" onClick={() => void clearExportHistory()}>
              <Trash2 className="h-3.5 w-3.5" /> Clear History
            </Button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-12 text-center">
            <Film className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              No exports yet. Open the Studio and click Export to render your first video.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">File</th>
                  <th className="px-4 py-2.5">Format</th>
                  <th className="px-4 py-2.5">Resolution</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-4 py-2.5">Size</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {history.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-medium">{e.filename}</td>
                    <td className="px-4 py-2.5 uppercase font-mono text-[11px]">{e.container}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      {e.width}×{e.height} {e.fps > 0 ? `@ ${e.fps}fps` : ''}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge>{e.modeUsed}</Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      {formatBytes(e.sizeBytes)}
                      {e.durationSec > 0 && ` · ${formatTime(e.durationSec)}`}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--text-muted)]">{formatDate(e.createdAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Button variant="ghost" size="xs" onClick={() => void deleteExportHistory(e.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
