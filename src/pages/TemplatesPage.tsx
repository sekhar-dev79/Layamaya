import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, SearchX, Trash2 } from 'lucide-react';
import { TemplatePreview } from '@/components/visualizer/CompositionPreview';
import { ConfirmIconButton, EmptyState, FilterRow, LookCard, Page, PictureTag, SearchField, StickyBar } from '@/components/common/Page';
import { Button, IconButton } from '@/components/common/ui';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { useEditorStore } from '@/stores/useEditorStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';

export function TemplatesPage() {
  const navigate = useNavigate();
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [keepStyle, setKeepStyle] = useState(false);
  const [keepTheme, setKeepTheme] = useState(false);

  const customTemplates = useProjectStore((s) => s.customTemplates);
  const activeTemplateId = useProjectStore((s) => s.project.templateId);
  const applyTemplate = useProjectStore((s) => s.applyTemplate);
  const saveCustomTemplate = useProjectStore((s) => s.saveCustomTemplate);
  const deleteCustomTemplate = useProjectStore((s) => s.deleteCustomTemplate);
  const pushToast = useEditorStore((s) => s.pushToast);

  const all = useMemo(() => [...customTemplates, ...BUILTIN_TEMPLATES], [customTemplates]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of all) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return [{ id: 'All', label: 'All', count: all.length }, ...[...counts].map(([id, count]) => ({ id, label: id, count }))];
  }, [all]);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((t) => {
      if (category !== 'All' && t.category !== category) return false;
      const text = `${t.name} ${t.category} ${t.description} ${t.recommendedAspectRatioId}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [all, category, query]);

  return (
    <Page
      title="Templates"
      intro={`${all.length} finished looks for Reels, Shorts, posts and YouTube. Everything in them can be changed later.`}
      actions={
        <form
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            void saveCustomTemplate(newName.trim(), 'My templates', 'Saved from your own project.');
            setNewName('');
            pushToast({ kind: 'success', title: 'Your project is saved as a template' });
          }}
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-label="Name for a template made from your project"
            placeholder="Name your current project"
            className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none sm:w-56"
          />
          <Button type="submit" variant="outline" size="lg" disabled={!newName.trim()}>Save as template</Button>
        </form>
      }
    >
      <StickyBar>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <SearchField value={query} onChange={setQuery} placeholder="Search templates, like “temple”" />
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[var(--text-secondary)]">
            <label className="flex min-h-6 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={keepStyle} onChange={(e) => setKeepStyle(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
              Keep my style
            </label>
            <label className="flex min-h-6 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={keepTheme} onChange={(e) => setKeepTheme(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
              Keep my colors
            </label>
          </div>
        </div>
        <FilterRow label="Kind of template" choices={categories} value={category} onChange={setCategory} />
      </StickyBar>
      {found.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No template matches that"
          action={<Button variant="secondary" size="md" onClick={() => { setQuery(''); setCategory('All'); }}>Show all templates</Button>}
        >
          Try a shorter word, or look in another group.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {found.map((tpl) => (
            <LookCard
              key={tpl.id}
              title={tpl.name}
              note={tpl.description}
              useLabel="Use this template"
              active={activeTemplateId === tpl.id}
              tags={
                <>
                  {activeTemplateId === tpl.id && <PictureTag>In use</PictureTag>}
                  <PictureTag>{tpl.recommendedAspectRatioId}</PictureTag>
                </>
              }
              preview={() => <TemplatePreview template={tpl} />}
              onUse={() => {
                applyTemplate(tpl, { keepStyle, keepTheme });
                pushToast({
                  kind: 'success',
                  title: `Now using ${tpl.name}`,
                  description: keepStyle && keepTheme ? 'Your style and colors stayed.' : keepStyle ? 'Your style stayed.' : keepTheme ? 'Your colors stayed.' : 'Press Ctrl+Z to go back.',
                });
                navigate('/studio');
              }}
              actions={
                tpl.isCustom && (
                  <>
                    <IconButton
                      label="Save as a file"
                      size="md"
                      onClick={() => triggerBlobDownload(new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' }), `${tpl.name}.template.json`)}
                    >
                      <Download className="h-4 w-4" />
                    </IconButton>
                    <ConfirmIconButton label="Delete this template" confirmLabel="Delete it" onConfirm={() => void deleteCustomTemplate(tpl.id)}>
                      <Trash2 className="h-4 w-4" />
                    </ConfirmIconButton>
                  </>
                )
              }
            />
          ))}
        </div>
      )}
    </Page>
  );
}
