import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2, Download, Plus, LayoutTemplate } from 'lucide-react';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { Badge, Button, cn } from '@/components/common/ui';

export function TemplatesPage() {
  const navigate = useNavigate();
  const [cat, setCat] = useState('All');
  const [newName, setNewName] = useState('');

  const customTemplates = useProjectStore((s) => s.customTemplates);
  const activeTemplateId = useProjectStore((s) => s.project.templateId);
  const applyTemplate = useProjectStore((s) => s.applyTemplate);
  const saveCustomTemplate = useProjectStore((s) => s.saveCustomTemplate);
  const deleteCustomTemplate = useProjectStore((s) => s.deleteCustomTemplate);
  const pushToast = useEditorStore((s) => s.pushToast);
  const [keepStyle, setKeepStyle] = useState(false);
  const [keepTheme, setKeepTheme] = useState(false);

  const all = [...customTemplates, ...BUILTIN_TEMPLATES];
  const categories = ['All', ...Array.from(new Set(all.map((t) => t.category)))];
  const filtered = cat === 'All' ? all : all.filter((t) => t.category === cat);

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Templates ({all.length})</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Pick any template layout — then freely swap its Visualization Style and Color Theme inside Studio.
            </p>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              void saveCustomTemplate(newName.trim(), 'Custom', 'User-saved studio composition.');
              setNewName('');
              pushToast({ kind: 'success', title: 'Saved current project as template' });
            }}
          >
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Save current as template..."
              className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
            />
            <Button type="submit" variant="primary">
              <Plus className="h-3.5 w-3.5" /> Save Template
            </Button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--text-secondary)]">When applying template:</span>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={keepStyle} onChange={(e) => setKeepStyle(e.target.checked)} className="accent-[var(--accent)]" />
            <span>Keep my current Style</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={keepTheme} onChange={(e) => setKeepTheme(e.target.checked)} className="accent-[var(--accent)]" />
            <span>Keep my current Color Theme</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
                cat === c ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
              )}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((tpl) => (
            <div key={tpl.id} className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="relative h-28 w-full" style={{ background: tpl.previewGradient }}>
                <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                  <LayoutTemplate className="h-7 w-7 text-white/80" />
                </div>
                <div className="absolute top-2 right-2 flex gap-1">
                  {activeTemplateId === tpl.id && <Badge variant="accent">Active</Badge>}
                  <Badge>{tpl.recommendedAspectRatioId}</Badge>
                  {tpl.isCustom && <Badge variant="accent">Custom</Badge>}
                </div>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-3 p-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tpl.name}</h2>
                  <div className="text-[10px] text-[var(--text-muted)]">{tpl.category}</div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{tpl.description}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="primary"
                    size="xs"
                    className="flex-1"
                    onClick={() => {
                      applyTemplate(tpl, { keepStyle, keepTheme });
                      pushToast({
                        kind: 'success',
                        title: `Applied "${tpl.name}"`,
                        description: keepStyle || keepTheme ? 'Kept your selected style/theme.' : 'Undo available (Ctrl+Z).',
                      });
                      navigate('/studio');
                    }}
                  >
                    Apply Template
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      triggerBlobDownload(
                        new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' }),
                        `${tpl.name}.template.json`,
                      )
                    }
                  >
                    <Download className="h-3 w-3" />
                  </Button>
                  {tpl.isCustom && (
                    <Button variant="danger" size="xs" onClick={() => void deleteCustomTemplate(tpl.id)}>
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
