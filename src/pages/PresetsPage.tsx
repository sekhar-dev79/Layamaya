import { useRef, useState } from 'react';
import { Trash2, Download, Upload } from 'lucide-react';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { validatePaletteImport, validatePresetImport } from '@/schemas/projectSchema';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { BUILTIN_COLOR_PALETTES } from '@/presets/palettes';
import { createId } from '@/utils/random';
import { ConfirmIconButton, EmptyState, Page, PictureTag, SearchField } from '@/components/common/Page';
import { Button, IconButton, cn } from '@/components/common/ui';

export function PresetsPage() {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [palName, setPalName] = useState('');
  const [search, setSearch] = useState('');

  const project = useProjectStore((s) => s.project);
  const userPresets = useProjectStore((s) => s.userPresets);
  const customPalettes = useProjectStore((s) => s.customPalettes);
  const applyPalette = useProjectStore((s) => s.applyPalette);
  const saveCustomPalette = useProjectStore((s) => s.saveCustomPalette);
  const deleteCustomPalette = useProjectStore((s) => s.deleteCustomPalette);
  const deletePreset = useProjectStore((s) => s.deletePreset);
  const savePreset = useProjectStore((s) => s.savePreset);
  const pushToast = useEditorStore((s) => s.pushToast);

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text()) as unknown;
      const pal = validatePaletteImport(json);
      if (pal.ok && pal.palette) {
        await saveCustomPalette({ ...pal.palette, id: createId('pal') });
        pushToast({ kind: 'success', title: `Added the ${pal.palette.name} colors` });
        return;
      }
      const pre = validatePresetImport(json);
      if (pre.ok && pre.preset) {
        await savePreset({ name: pre.preset.name, kind: pre.preset.kind, data: pre.preset.data });
        pushToast({ kind: 'success', title: `Added the preset ${pre.preset.name}` });
        return;
      }
      pushToast({ kind: 'error', title: 'This is not a preset or palette file' });
    } catch {
      pushToast({ kind: 'error', title: 'This file could not be read' });
    }
  };

  const palettes = [...customPalettes, ...BUILTIN_COLOR_PALETTES];
  const wanted = search.trim().toLowerCase();
  const found = palettes.filter((p) => p.name.toLowerCase().includes(wanted));

  return (
    <Page
      title="Colors and presets"
      intro="Recolor the open project with one click, or keep colors of your own for the next one."
      actions={
        <>
          <input ref={importRef} type="file" accept=".json" className="hidden" onChange={(e) => { void handleImport(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="outline" size="lg" onClick={() => importRef.current?.click()}>
            <Upload className="h-4 w-4" /> Open a preset file
          </Button>
        </>
      }
    >
      <section className="space-y-4" aria-labelledby="palettes">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="palettes" className="font-display text-lg font-semibold">Color palettes</h2>
          <form
            className="flex w-full gap-2 sm:w-auto"
            onSubmit={(e) => {
              e.preventDefault();
              if (!palName.trim()) return;
              void saveCustomPalette({ ...project.palette, id: createId('pal'), name: palName.trim(), isCustom: true });
              setPalName('');
              pushToast({ kind: 'success', title: 'These colors are saved' });
            }}
          >
            <input
              type="text"
              value={palName}
              onChange={(e) => setPalName(e.target.value)}
              aria-label="Name for the colors of your project"
              placeholder="Name your current colors"
              className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm focus:border-[var(--accent)] focus:outline-none sm:w-56"
            />
            <Button type="submit" variant="outline" size="lg" disabled={!palName.trim()}>Save colors</Button>
          </form>
        </div>
        <SearchField value={search} onChange={setSearch} placeholder={`Search ${palettes.length} palettes`} />
        {found.length === 0 ? (
          <EmptyState title="No palette has that name">Try a shorter word.</EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {found.map((pal) => {
              const active = project.palette.id === pal.id;
              return (
                <article key={pal.id} className={cn('relative overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition-colors hover:border-[var(--border-strong)]', active ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]')}>
                  <button
                    type="button"
                    aria-label={`Use the ${pal.name} colors`}
                    aria-pressed={active}
                    onClick={() => { applyPalette(pal); pushToast({ kind: 'success', title: `Now using ${pal.name}`, description: 'Press Ctrl+Z in the studio to go back.' }); }}
                    className="block w-full cursor-pointer text-left focus-visible:outline-offset-[-2px]"
                  >
                    <span className="flex h-16 items-end gap-1 px-3" style={{ background: pal.background }} aria-hidden="true">
                      {[0.4, 0.75, 0.55, 1, 0.8, 0.45, 0.65, 0.35].map((h, i) => {
                        const stop = pal.gradient[Math.min(pal.gradient.length - 1, Math.floor((i / 8) * pal.gradient.length))];
                        return <span key={i} className="flex-1 rounded-t-sm" style={{ height: `${h * 74}%`, background: stop?.color ?? pal.primary }} />;
                      })}
                    </span>
                    <span className={cn('block truncate px-3 py-2.5 text-[13px] font-medium', pal.isCustom && 'pr-20')}>{pal.name}</span>
                  </button>
                  {active && <span className="pointer-events-none absolute top-2 right-2"><PictureTag>In use</PictureTag></span>}
                  {pal.isCustom && (
                    <div className="absolute right-1 bottom-1 flex">
                      <IconButton label="Save as a file" onClick={() => triggerBlobDownload(new Blob([JSON.stringify(pal, null, 2)], { type: 'application/json' }), `${pal.name}.palette.json`)}>
                        <Download className="h-3.5 w-3.5" />
                      </IconButton>
                      <ConfirmIconButton label="Delete these colors" confirmLabel="Delete" onConfirm={() => void deleteCustomPalette(pal.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </ConfirmIconButton>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="presets">
        <h2 id="presets" className="font-display text-lg font-semibold">My presets</h2>
        {userPresets.length === 0 ? (
          <EmptyState title="No presets yet">Save one from Themes in the studio, or open a preset file.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {userPresets.map((pr) => (
              <li key={pr.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{pr.name}</div>
                  <div className="text-xs text-[var(--text-muted)] first-letter:uppercase">{pr.kind}</div>
                </div>
                <div className="flex gap-0.5">
                  <IconButton label="Save as a file" size="md" onClick={() => triggerBlobDownload(new Blob([JSON.stringify(pr, null, 2)], { type: 'application/json' }), `${pr.name}.preset.json`)}>
                    <Download className="h-4 w-4" />
                  </IconButton>
                  <ConfirmIconButton label="Delete preset" confirmLabel="Delete it" onConfirm={() => void deletePreset(pr.id)}>
                    <Trash2 className="h-4 w-4" />
                  </ConfirmIconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
