import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/common/ui';
import { saveProject } from '@/hooks/useAutosave';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { createBackup, restoreBackup } from '@/services/storage/backup';
import { useEditorStore } from '@/stores/useEditorStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { formatBytes } from '@/utils/format';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function BackupSection({ onRestored }: { onRestored: () => void }) {
  const pushToast = useEditorStore((s) => s.pushToast);
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<{ what: string; share: number } | null>(null);

  const run = async (what: string, failed: string, job: (progress: (share: number) => void) => Promise<void>) => {
    setBusy({ what, share: 0 });
    try {
      // Edits from the last seconds belong in the backup, and must not be lost by a restore
      if (useProjectStore.getState().dirty && !(await saveProject(false))) return;
      await job((share) => setBusy({ what, share }));
    } catch (err) {
      pushToast({ kind: 'error', title: failed, description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('Making the backup', 'The backup could not be made', async (progress) => {
      const { blob, filename } = await createBackup(progress);
      triggerBlobDownload(blob, filename);
      pushToast({ kind: 'success', title: 'Backup ready', description: `${filename}, ${formatBytes(blob.size)}. Keep it somewhere safe.` });
    });

  const restore = (file: File) =>
    run('Restoring', 'The backup could not be restored', async (progress) => {
      const r = await restoreBackup(file, progress);
      await useSettingsStore.getState().hydrate();
      await useLibraryStore.getState().hydrate();
      await useProjectStore.getState().hydrate();
      onRestored();
      const notes = [
        r.copies ? `${count(r.copies, 'project has', 'projects have')} a newer version here, so the one from the backup was added as a copy.` : '',
        r.skipped ? `${count(r.skipped, 'damaged item was', 'damaged items were')} left out.` : '',
      ].filter(Boolean);
      pushToast({
        kind: r.skipped ? 'warning' : 'success',
        title: r.projects + r.copies + r.songs === 0 ? 'Everything in this backup is already here' : `Restored ${count(r.projects + r.copies, 'project', 'projects')} and ${count(r.songs, 'song', 'songs')}`,
        description: notes.join(' ') || undefined,
      });
    });

  return (
    <section className="settings-block space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <h2>Backup</h2>
      <p className="max-w-prose text-sm leading-relaxed text-[var(--text-secondary)]">
        Save your projects, songs, pictures, presets and settings as one file. Open it here to bring everything back, or to move to another device. Restoring only adds: nothing in this browser is deleted.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" size="lg" disabled={busy !== null} onClick={() => void save()}>
          <Download className="h-4 w-4" /> Download a backup
        </Button>
        <input
          ref={input}
          type="file"
          className="hidden"
          aria-label="Backup file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void restore(file);
            e.target.value = '';
          }}
        />
        <Button variant="outline" size="lg" disabled={busy !== null} onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" /> Restore a backup
        </Button>
      </div>
      {busy && <p role="status" className="text-sm tabular-nums text-[var(--text-secondary)]">{busy.what}, {Math.round(busy.share * 100)}%. Keep this page open.</p>}
      <p className="text-xs text-[var(--text-secondary)]">Finished exports and songs from a connected folder are not in the file.</p>
    </section>
  );
}
