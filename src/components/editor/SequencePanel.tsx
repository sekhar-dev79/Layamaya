import { X } from 'lucide-react';
import type { VisualizationLayer, VizSequence } from '@/types';
import { DEFAULT_SEQUENCE } from '@/engines/composition/vizSequence';
import { getVisualizerById } from '@/visualizers/registry';
import { useProjectStore } from '@/stores/useProjectStore';
import { VisualizerMiniPreview } from '@/components/visualizer/VisualizerMiniPreview';
import { SelectRow, cn } from '@/components/common/ui';

const TIMING: Array<{ label: string; value: string; trigger: VizSequence['trigger']; every: number }> = [
  { label: 'Every beat', value: 'b1', trigger: 'beats', every: 1 },
  { label: 'Every 2 beats', value: 'b2', trigger: 'beats', every: 2 },
  { label: 'Every bar (4 beats)', value: 'b4', trigger: 'beats', every: 4 },
  { label: 'Every 2 bars', value: 'b8', trigger: 'beats', every: 8 },
  { label: 'Every 4 bars', value: 'b16', trigger: 'beats', every: 16 },
  { label: 'On every big hit', value: 'h1', trigger: 'big-hits', every: 1 },
  { label: 'On every 2nd big hit', value: 'h2', trigger: 'big-hits', every: 2 },
  { label: 'Every 5 seconds', value: 's5', trigger: 'seconds', every: 5 },
  { label: 'Every 10 seconds', value: 's10', trigger: 'seconds', every: 10 },
];

/** Switches a visualizer layer between one fixed style and a set that takes turns on the beat. */
export function SequencePanel({ layer }: { layer: VisualizationLayer }) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const palette = useProjectStore((s) => s.project.palette);
  const sequence = layer.sequence ?? DEFAULT_SEQUENCE;
  const on = Boolean(layer.sequence?.enabled);

  const patch = (change: Partial<VizSequence>) =>
    updateLayer(layer.id, (l) =>
      l.type === 'visualization' ? { ...l, sequence: { ...(l.sequence ?? DEFAULT_SEQUENCE), ...change } } : l,
    );

  const removeAt = (index: number) =>
    updateLayer(layer.id, (l) => {
      if (l.type !== 'visualization' || !l.sequence) return l;
      if (index > 0) return { ...l, sequence: { ...l.sequence, items: l.sequence.items.filter((_, i) => i !== index - 1) } };
      const [first, ...rest] = l.sequence.items;
      return first ? { ...l, pluginId: first.pluginId, config: first.config, sequence: { ...l.sequence, items: rest } } : l;
    });

  const styles = [layer.pluginId, ...sequence.items.map((i) => i.pluginId)];

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-input)] p-1" role="group" aria-label="Visualizer mode">
        {[
          { label: 'One style', value: false },
          { label: 'Change on beat', value: true },
        ].map((mode) => (
          <button
            key={mode.label}
            type="button"
            aria-pressed={on === mode.value}
            onClick={() => patch({ enabled: mode.value })}
            className={cn(
              'min-h-9 rounded-md px-2 text-xs font-semibold cursor-pointer',
              on === mode.value ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]',
            )}
          >
            {mode.label}
          </button>
        ))}
      </div>

      {on && (
        <>
          <p className="text-xs text-[var(--text-secondary)]">
            {sequence.items.length === 0
              ? 'Tap styles below to add them. Each one takes its turn in the same spot, in time with the song.'
              : `${styles.length} styles take turns. Tap a style below to add or remove it.`}
          </p>
          <ol className="flex gap-2 overflow-x-auto pb-1">
            {styles.map((id, i) => {
              const plugin = getVisualizerById(id);
              return (
                <li key={`${id}-${i}`} className="relative w-20 shrink-0">
                  <VisualizerMiniPreview
                    plugin={plugin}
                    palette={layer.paletteOverride ?? palette}
                    width={160}
                    height={90}
                    className="block w-full rounded-md"
                  />
                  <span className="mt-1 block truncate text-[11px] text-[var(--text-secondary)]">
                    {i + 1}. {plugin.name}
                  </span>
                  {styles.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${plugin.name}`}
                      onClick={() => removeAt(i)}
                      className="absolute top-0 right-0 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          <SelectRow
            label="When to change"
            value={`${sequence.trigger === 'beats' ? 'b' : sequence.trigger === 'big-hits' ? 'h' : 's'}${sequence.every}`}
            options={TIMING.map(({ label, value }) => ({ label, value }))}
            onChange={(value) => {
              const pick = TIMING.find((t) => t.value === value);
              if (pick) patch({ trigger: pick.trigger, every: pick.every });
            }}
          />
          <div className="grid grid-cols-2 gap-2">
            <SelectRow<VizSequence['order']>
              label="Order"
              value={sequence.order}
              options={[
                { label: 'In order', value: 'in-order' },
                { label: 'Shuffle', value: 'shuffle' },
                { label: 'Back and forth', value: 'back-and-forth' },
              ]}
              onChange={(order) => patch({ order })}
            />
            <SelectRow<VizSequence['transition']>
              label="Change with"
              value={sequence.transition}
              options={[
                { label: 'Zoom', value: 'zoom' },
                { label: 'Fade', value: 'fade' },
                { label: 'Hard cut', value: 'cut' },
              ]}
              onChange={(transition) => patch({ transition })}
            />
          </div>
        </>
      )}
    </div>
  );
}
