import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FilePlus2,
  FolderOpen,
  Copy,
  Trash2,
  Star,
  Download,
  Upload,
  Package,
  Search,
} from 'lucide-react';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import {
  exportPortableProjectZip,
  importProjectFile,
  serializeLightweightProject,
} from '@/services/projects/portableProject';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { formatDate, sanitizeFilename } from '@/utils/format';
import { Badge, Button, IconButton } from '@/components/common/ui';

export function ProjectsPage() {
  const navigate = useNavigate();
  const importRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [zippingId, setZippingId] = useState<string | null>(null);

  const project = useProjectStore((s) => s.project);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const newProject = useProjectStore((s) => s.newProject);
  const openProjectById = useProjectStore((s) => s.openProjectById);
  const setProject = useProjectStore((s) => s.setProject);
  const duplicateProject = useProjectStore((s) => s.duplicateProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const toggleFavoriteProject = useProjectStore((s) => s.toggleFavoriteProject);
  const saveCurrentProject = useProjectStore((s) => s.saveCurrentProject);
  const pushToast = useEditorStore((s) => s.pushToast);

  const filtered = savedProjects.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    const res = await importProjectFile(file);
    if (!res.ok || !res.project) {
      pushToast({ kind: 'error', title: 'Import failed', description: res.error });
      return;
    }
    setProject(res.project, false);
    await saveCurrentProject();
    if (res.missingAssets.length > 0) {
      pushToast({
        kind: 'warning',
        title: 'Project imported with missing assets',
        description: res.missingAssets.join(', '),
      });
    } else {
      pushToast({ kind: 'success', title: `Imported "${res.project.name}"` });
    }
    navigate('/studio');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">My Projects</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Save, restore, duplicate, or bundle projects into portable .vstudio.zip archives.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              ref={importRef}
              type="file"
              accept=".json,.zip"
              className="hidden"
              onChange={(e) => {
                void handleImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={() => importRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Import JSON / ZIP
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                newProject();
                navigate('/studio');
              }}
            >
              <FilePlus2 className="h-3.5 w-3.5" /> New Project
            </Button>
          </div>
        </div>

        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-8 text-xs"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const isCurrent = p.id === project.id;
            return (
              <div
                key={p.id}
                className={`flex flex-col overflow-hidden rounded-lg border bg-[var(--bg-surface)] ${
                  isCurrent ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'
                }`}
              >
                <div
                  className="flex h-24 items-end justify-between p-3"
                  style={{
                    background: `linear-gradient(135deg, ${p.palette.primary}66, ${p.palette.secondary}44, ${p.palette.background})`,
                  }}
                >
                  <Badge>{p.canvas.aspectRatioId} · {p.canvas.width}×{p.canvas.height}</Badge>
                  {isCurrent && <Badge variant="accent">Active</Badge>}
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{p.name}</h2>
                      <IconButton
                        label="Favorite project"
                        active={p.favorite}
                        size="xs"
                        onClick={() => void toggleFavoriteProject(p.id)}
                      >
                        <Star className="h-3.5 w-3.5" fill={p.favorite ? 'currentColor' : 'none'} />
                      </IconButton>
                    </div>
                    <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                      Updated {formatDate(p.updatedAt)} · {p.layers.length} layers
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => {
                        void openProjectById(p.id).then(() => navigate('/studio'));
                      }}
                    >
                      <FolderOpen className="h-3 w-3" /> Open
                    </Button>
                    <IconButton label="Export lightweight JSON" onClick={() => triggerBlobDownload(serializeLightweightProject(p), `${sanitizeFilename(p.name)}.project.json`)}>
                      <Download className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton
                      label="Export portable ZIP package"
                      disabled={zippingId === p.id}
                      onClick={async () => {
                        setZippingId(p.id);
                        try {
                          const res = await exportPortableProjectZip(p);
                          triggerBlobDownload(res.blob, res.filename);
                          pushToast({ kind: 'success', title: `Exported ${res.filename}` });
                        } catch (err) {
                          pushToast({ kind: 'error', title: 'ZIP export failed', description: err instanceof Error ? err.message : '' });
                        } finally {
                          setZippingId(null);
                        }
                      }}
                    >
                      <Package className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Duplicate project" onClick={() => void duplicateProject(p.id)}>
                      <Copy className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Delete project" onClick={() => void deleteProject(p.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
