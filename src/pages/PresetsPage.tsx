import { useRef, useState } from 'react';
import { Trash2, Download, Upload, Plus } from 'lucide-react';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { validatePaletteImport, validatePresetImport } from '@/schemas/projectSchema';
import { triggerBlobDownload } from '@/services/sharing/shareService';
import { BUILTIN_COLOR_PALETTES } from '@/presets/palettes';
import { createId } from '@/utils/random';
import { Badge, Button } from '@/components/common/ui';

export function PresetsPage() {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [palName, setPalName] = useState('');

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
        pushToast({ kind: 'success', title: `Imported palette "${pal.palette.name}"` });
        return;
      }
      const pre = validatePresetImport(json);
      if (pre.ok && pre.preset) {
        await savePreset({ name: pre.preset.name, kind: pre.preset.kind, data: pre.preset.data });
        pushToast({ kind: 'success', title: `Imported preset "${pre.preset.name}"` });
        return;
      }
      pushToast({ kind: 'error', title: 'Invalid preset or palette JSON' });
    } catch {
      pushToast({ kind: 'error', title: 'Failed to read JSON file' });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">My Presets & Color Palettes</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Create, reuse, import, and export custom palettes and visualization presets.
            </p>
          </div>
          <div>
            <input ref={importRef} type="file" accept=".json" className="hidden" onChange={(e) => { void handleImport(e.target.files?.[0]); e.target.value = ''; }} />
            <Button variant="secondary" onClick={() => importRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Import JSON
            </Button>
          </div>
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Custom Color Palettes</h2>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!palName.trim()) return;
                void saveCustomPalette({ ...project.palette, id: createId('pal'), name: palName.trim(), isCustom: true });
                setPalName('');
                pushToast({ kind: 'success', title: 'Saved current palette' });
              }}
            >
              <input
                value={palName}
                onChange={(e) => setPalName(e.target.value)}
                placeholder="Save current palette as..."
                className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
              />
              <Button type="submit" variant="primary"><Plus className="h-3.5 w-3.5" /> Save</Button>
            </form>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[...customPalettes, ...BUILTIN_COLOR_PALETTES.slice(0, 8)].map((pal) => (
              <div key={pal.id} className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div
                  className="h-12 w-full"
                  style={{
                    background: `linear-gradient(90deg, ${pal.gradient.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`,
                  }}
                />
                <div className="flex items-center justify-between gap-1 p-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium">{pal.name}</div>
                    {pal.isCustom && <Badge variant="accent">Custom</Badge>}
                  </div>
                  <div className="flex gap-1">
                    <Button size="xs" onClick={() => { applyPalette(pal); pushToast({ kind: 'info', title: `Applied "${pal.name}"` }); }}>
                      Use
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => triggerBlobDownload(new Blob([JSON.stringify(pal, null, 2)], { type: 'application/json' }), `${pal.name}.palette.json`)}>
                      <Download className="h-3 w-3" />
                    </Button>
                    {pal.isCustom && (
                      <Button size="xs" variant="danger" onClick={() => void deleteCustomPalette(pal.id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Saved Presets ({userPresets.length})</h2>
          {userPresets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-8 text-center text-xs text-[var(--text-muted)]">
              No saved presets yet. Save one from the Studio &rarr; Themes panel or import a JSON file.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {userPresets.map((pr) => (
                <div key={pr.id} className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <div>
                    <div className="text-xs font-semibold">{pr.name}</div>
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">{pr.kind}</div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="xs" variant="ghost" onClick={() => triggerBlobDownload(new Blob([JSON.stringify(pr, null, 2)], { type: 'application/json' }), `${pr.name}.preset.json`)}>
                      <Download className="h-3 w-3" />
                    </Button>
                    <Button size="xs" variant="danger" onClick={() => void deletePreset(pr.id)}>
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
