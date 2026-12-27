import { ChevronRight, LayoutTemplate, Palette, Sparkles } from 'lucide-react';
import { BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { getVisualizerById } from '@/visualizers/registry';
import { getThemeById } from '@/themes/visualizationThemes';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { cn } from '@/components/common/ui';

/**
 * Compact 3-pillar recipe strip keeping Template -> Visualization Style -> Color Theme
 * crystal clear at all times. Clicking any chip jumps straight to that layer's picker.
 */
export function ActiveRecipeBar({ compact = false }: { compact?: boolean }) {
  const project = useProjectStore((s) => s.project);
  const customTemplates = useProjectStore((s) => s.customTemplates);
  const leftTab = useEditorStore((s) => s.leftTab);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);

  const tplName =
    [...customTemplates, ...BUILTIN_TEMPLATES].find((t) => t.id === project.templateId)?.name ?? 'Custom Layout';
  const vizLayers = project.layers.filter((l) => l.type === 'visualization' && l.visible);
  const firstViz = vizLayers[0];
  const styleName =
    vizLayers.length > 1
      ? `${vizLayers.length} Styles Stacked`
      : firstViz && firstViz.type === 'visualization'
        ? getVisualizerById(firstViz.pluginId).name
        : 'None';
  const theme = getThemeById(project.themeId);

  const items = [
    {
      tab: 'templates' as const,
      label: 'Template',
      value: tplName,
      icon: LayoutTemplate,
      dot: null as string | null,
    },
    {
      tab: 'styles' as const,
      label: 'Style',
      value: styleName,
      icon: Sparkles,
      dot: null as string | null,
    },
    {
      tab: 'presets' as const,
      label: 'Theme',
      value: theme.name,
      icon: Palette,
      dot: `linear-gradient(135deg, ${project.palette.primary}, ${project.palette.secondary})`,
    },
  ];

  return (
    <div
      className={cn(
        'border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/70',
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2',
      )}
    >
      {!compact && (
        <div className="mb-1 flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <span>Active Recipe (Independent Layers)</span>
        </div>
      )}
      <div className="grid grid-cols-3 gap-1">
        {items.map((item, idx) => {
          const Icon = item.icon;
          const active = leftTab === item.tab;
          return (
            <button
              key={item.tab}
              type="button"
              onClick={() => setLeftTab(item.tab)}
              title={`${item.label}: ${item.value} (click to change)`}
              className={cn(
                'relative flex min-w-0 flex-col rounded-md border px-1.5 py-1 text-left transition-colors cursor-pointer',
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)]/12'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 hover:border-[var(--border-strong)]',
              )}
            >
              <span className="flex items-center gap-1 text-[8px] font-semibold uppercase tracking-normal text-[var(--text-muted)]">
                {item.dot ? (
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.dot }} />
                ) : compact ? (
                  <Icon className="h-2.5 w-2.5 shrink-0" />
                ) : null}
                <span>{item.label}</span>
              </span>
              <span className="mt-0.5 truncate text-[10px] font-medium text-[var(--text-primary)]">
                {item.value}
              </span>
              {idx < items.length - 1 && (
                <ChevronRight className="pointer-events-none absolute top-1/2 -right-2 z-10 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]/60" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
