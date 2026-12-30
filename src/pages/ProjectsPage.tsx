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
import { ConfirmIconButton, EmptyState, LookCard, Page, PictureTag, SearchField } from '@/components/common/Page';
import { Button, IconButton } from '@/components/common/ui';
import { ProjectPreview } from '@/components/visualizer/CompositionPreview';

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
      pushToast({ kind: 'error', title: 'This file could not be opened', description: res.error });
      return;
    }
    setProject(res.project, false);
    await saveCurrentProject();
    if (res.missingAssets.length > 0) {
      pushToast({
        kind: 'warning',
        title: 'Opened, but some files are missing',
        description: res.missingAssets.join(', '),
      });
    } else {
      pushToast({ kind: 'success', title: `Opened ${res.project.name}` });
    }
    navigate('/studio');
  };

  return (
    <Page
      title="My projects"
      intro="Saved in this browser as you work. Download the ones that matter, so they also exist outside it."
      actions={
        <>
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
          <Button variant="outline" size="lg" onClick={() => importRef.current?.click()}>
            <Upload className="h-4 w-4" /> Open a project file
          </Button>
          <Button
            variant="primary"
            size="lg"
            onClick={() => {
              newProject();
              navigate('/studio');
            }}
          >
            <FilePlus2 className="h-4 w-4" /> New project
          </Button>
        </>
      }
    >
      {savedProjects.length > 3 && <SearchField value={search} onChange={setSearch} placeholder="Search your projects" />}
      {filtered.length === 0 ? (
        <EmptyState icon={<FolderOpen />} title={search ? 'No project has that name' : 'No projects yet'}>
          {search ? 'Try a shorter word.' : 'Start one, or open a project file you saved earlier.'}
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const isCurrent = p.id === project.id;
            return (
              <LookCard
                key={p.id}
                title={p.name}
                note={`${formatDate(p.updatedAt)}, ${p.layers.length} ${p.layers.length === 1 ? 'layer' : 'layers'}`}
                useLabel="Open project"
                active={isCurrent}
                tags={
                  <>
                    {isCurrent && <PictureTag>Open now</PictureTag>}
                    <PictureTag>{p.canvas.aspectRatioId}</PictureTag>
                  </>
                }
                preview={() => <ProjectPreview project={isCurrent ? project : p} />}
                onUse={() => void openProjectById(p.id).then(() => navigate('/studio'))}
                footer={
                  <>
                    <IconButton label={p.favorite ? 'Remove from favorites' : 'Add to favorites'} active={p.favorite} size="md" onClick={() => void toggleFavoriteProject(p.id)}>
                      <Star className="h-4 w-4" fill={p.favorite ? 'currentColor' : 'none'} />
                    </IconButton>
                    <IconButton label="Make a copy" size="md" onClick={() => void duplicateProject(p.id)}>
                      <Copy className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label="Download with its pictures and songs (ZIP)"
                      size="md"
                      disabled={zippingId === p.id}
                      onClick={async () => {
                        setZippingId(p.id);
                        try {
                          const res = await exportPortableProjectZip(p);
                          triggerBlobDownload(res.blob, res.filename);
                          pushToast({ kind: 'success', title: `Downloaded ${res.filename}` });
                        } catch (err) {
                          pushToast({ kind: 'error', title: 'The project could not be packed', description: err instanceof Error ? err.message : '' });
                        } finally {
                          setZippingId(null);
                        }
                      }}
                    >
                      <Package className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label="Download the project only (small file)"
                      size="md"
                      onClick={() => triggerBlobDownload(serializeLightweightProject(p), `${sanitizeFilename(p.name)}.project.json`)}
                    >
                      <Download className="h-4 w-4" />
                    </IconButton>
                    <span className="ml-auto">
                      <ConfirmIconButton label="Delete project" confirmLabel="Delete for good" onConfirm={() => void deleteProject(p.id)}>
                        <Trash2 className="h-4 w-4" />
                      </ConfirmIconButton>
                    </span>
                  </>
                }
              />
            );
          })}
        </div>
      )}
    </Page>
  );
}
