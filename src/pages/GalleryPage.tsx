import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, SearchX } from 'lucide-react';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';
import { EmptyState, FilterRow, LookCard, Page, PictureTag, SearchField, StickyBar, type Choice } from '@/components/common/Page';
import { Button, IconButton } from '@/components/common/ui';
import { applyStyleToProject, stackStyleOnProject } from '@/stores/lookActions';
import { useProjectStore } from '@/stores/useProjectStore';
import { VISUALIZATION_CATEGORIES, type VisualizationCategory } from '@/types';
import { ALL_VISUALIZERS, searchVisualizers } from '@/visualizers/registry';

type Filter = VisualizationCategory | 'all';

const FILTERS: Choice<Filter>[] = [
  { id: 'all', label: 'All', count: ALL_VISUALIZERS.length },
  ...VISUALIZATION_CATEGORIES.map((c) => ({ id: c.id, label: c.label, count: ALL_VISUALIZERS.filter((v) => v.category === c.id).length })),
];

export function GalleryPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const palette = useProjectStore((s) => s.project.palette);
  const inUse = useProjectStore((s) => s.project.layers.find((l) => l.type === 'visualization')?.pluginId);
  const found = useMemo(() => searchVisualizers(query, filter), [query, filter]);

  return (
    <Page
      title="Visualizer styles"
      intro={
        <>
          {ALL_VISUALIZERS.length} styles that move with your song, shown in your project&apos;s colors.
          <span className="[@media(hover:none)]:hidden"> Point at one to see it play.</span>
        </>
      }
    >
      <StickyBar>
        <SearchField value={query} onChange={setQuery} placeholder="Search styles, like “peacock”" />
        <FilterRow label="Kind of style" choices={FILTERS} value={filter} onChange={setFilter} />
      </StickyBar>
      {found.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No style matches that"
          action={<Button variant="secondary" size="md" onClick={() => { setQuery(''); setFilter('all'); }}>Show all styles</Button>}
        >
          Try a shorter word, or look in another group.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {found.map((plugin) => (
            <LookCard
              key={plugin.id}
              title={plugin.name}
              note={plugin.description}
              useLabel="Use this style"
              active={plugin.id === inUse}
              tags={
                <>
                  {plugin.id === inUse && <PictureTag>In use</PictureTag>}
                  {plugin.is3D && <PictureTag>3D</PictureTag>}
                </>
              }
              preview={(live) => (
                <span className="block aspect-video bg-black">
                  <VisualizerMiniPreview plugin={plugin} palette={palette} width={320} height={180} animate={live} className="block h-full w-full" />
                </span>
              )}
              onUse={() => {
                applyStyleToProject(plugin.id);
                navigate('/studio');
              }}
              actions={
                <IconButton
                  label="Add on top of the current style"
                  size="md"
                  onClick={() => {
                    stackStyleOnProject(plugin.id);
                    navigate('/studio');
                  }}
                >
                  <Layers className="h-4 w-4" />
                </IconButton>
              }
            />
          ))}
        </div>
      )}
    </Page>
  );
}
