import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FlipHorizontal,
  FlipVertical,
  Pipette,
  Plus,
  Trash2,
} from 'lucide-react';
import { MULTILINGUAL_FONT_OPTIONS } from '@/config/app';
import { getVisualizerById } from '@/visualizers/registry';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import type {
  AudioBandKey,
  ColorMode,
  DynamicTextSource,
  ImageAnimation,
  ImageMaskShape,
  KeyframeEasing,
  KeyframeProperty,
  ResponseCurve,
  TextAnimation,
} from '@/types';
import { Button, IconButton, SectionTitle, SelectRow, SliderRow, SwitchRow, cn } from '@/components/common/ui';
import { LAYER_TYPE_LABELS } from '@/config/layerTypes';
import { createId } from '@/utils/random';
import { hexToRgb, isValidHex, rgbToHsl } from '@/utils/color';

type InspectorTab = 'style' | 'color' | 'transform' | 'audio' | 'keyframes';

export function PropertyInspector() {
  const [tab, setTab] = useState<InspectorTab>('style');
  const project = useProjectStore((s) => s.project);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const updateLayerTransform = useProjectStore((s) => s.updateLayerTransform);
  const applyPalette = useProjectStore((s) => s.applyPalette);
  const selectedIds = useEditorStore((s) => s.selectedLayerIds);
  const customFonts = useLibraryStore((s) => s.assets).filter((a) => a.kind === 'font' && a.fontFamily);
  const currentTime = useEditorStore((s) => s.currentTimeDisplay);

  const selected =
    project.layers.find((l) => selectedIds.includes(l.id)) ??
    project.layers.find((l) => l.type === 'visualization') ??
    project.layers[0];

  if (!selected) {
    return (
      <div className="flex h-full items-center justify-center border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-muted)]">
        Select a layer to inspect properties.
      </div>
    );
  }

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'style', label: 'Style' },
    { id: 'color', label: 'Color' },
    { id: 'transform', label: 'Transform' },
    { id: 'audio', label: 'Audio' },
    { id: 'keyframes', label: 'Keys' },
  ];

  const openEyeDropper = async (onPick: (hex: string) => void) => {
    const w = window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } };
    if (!w.EyeDropper) return;
    try {
      const res = await new w.EyeDropper().open();
      if (res?.sRGBHex) onPick(res.sRGBHex);
    } catch {
      // user cancelled
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Header */}
      <div className="border-b border-[var(--border-subtle)] px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <input
            aria-label="Layer name"
            value={selected.name}
            onChange={(e) => updateLayer(selected.id, (l) => ({ ...l, name: e.target.value }), 'layer-rename')}
            className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:underline"
          />
          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {LAYER_TYPE_LABELS[selected.type]}
          </span>
        </div>
        <div className="mt-2 flex gap-0.5 rounded-md bg-[var(--bg-input)] p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex-1 rounded py-1 text-[10px] font-medium transition-colors cursor-pointer',
                tab === t.id
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'style' && selected.type === 'visualization' && (() => {
          const plugin = getVisualizerById(selected.pluginId);
          return (
            <div className="space-y-3">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">{plugin.name}</div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">{plugin.description}</div>
              </div>
              <SliderRow
                label="Glow Intensity"
                value={selected.glowIntensity}
                min={0}
                max={1}
                step={0.02}
                defaultValue={0.42}
                onChange={(glowIntensity) =>
                  updateLayer(selected.id, (l) => (l.type === 'visualization' ? { ...l, glowIntensity } : l), 'viz-glow')
                }
              />
              {plugin.controls.length > 0 && <SectionTitle>Shape and motion</SectionTitle>}
              {plugin.controls.map((ctrl) => {
                const rawVal = selected.config[ctrl.key] ?? ctrl.defaultValue;
                if (ctrl.type === 'slider' || ctrl.type === 'number') {
                  return (
                    <SliderRow
                      key={ctrl.key}
                      label={ctrl.label}
                      value={Number(rawVal)}
                      min={ctrl.min ?? 0}
                      max={ctrl.max ?? 100}
                      step={ctrl.step ?? 1}
                      unit={ctrl.unit}
                      tooltip={ctrl.tooltip}
                      defaultValue={Number(ctrl.defaultValue)}
                      onChange={(val) =>
                        updateLayer(
                          selected.id,
                          (l) => (l.type === 'visualization' ? { ...l, config: { ...l.config, [ctrl.key]: val } } : l),
                          `viz-${ctrl.key}`,
                        )
                      }
                    />
                  );
                }
                if (ctrl.type === 'toggle') {
                  return (
                    <SwitchRow
                      key={ctrl.key}
                      label={ctrl.label}
                      checked={Boolean(rawVal)}
                      onChange={(val) =>
                        updateLayer(selected.id, (l) =>
                          l.type === 'visualization' ? { ...l, config: { ...l.config, [ctrl.key]: val } } : l,
                        )
                      }
                    />
                  );
                }
                if (ctrl.type === 'select' && ctrl.options) {
                  return (
                    <SelectRow
                      key={ctrl.key}
                      label={ctrl.label}
                      value={String(rawVal)}
                      options={ctrl.options.map((o) => ({ label: o.label, value: String(o.value) }))}
                      onChange={(val) =>
                        updateLayer(selected.id, (l) =>
                          l.type === 'visualization' ? { ...l, config: { ...l.config, [ctrl.key]: val } } : l,
                        )
                      }
                    />
                  );
                }
                return null;
              })}
            </div>
          );
        })()}

        {tab === 'style' && (selected.type === 'text' || selected.type === 'watermark') && (
          <div className="space-y-2.5">
            <SelectRow<DynamicTextSource>
              label="Text Source"
              value={selected.source}
              options={[
                { label: 'Custom Text', value: 'custom' },
                { label: 'Track Title (Dynamic)', value: 'track-title' },
                { label: 'Artist Name (Dynamic)', value: 'artist-name' },
                { label: 'Album Name (Dynamic)', value: 'album-name' },
                { label: 'Channel Name', value: 'channel-name' },
                { label: 'Social Handle', value: 'username' },
                { label: 'Watermark', value: 'watermark' },
                { label: 'Timestamp', value: 'timestamp' },
                { label: 'Synced Lyrics', value: 'lyrics' },
              ]}
              onChange={(source) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, source } : l))
              }
            />
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Fallback / Custom Text</span>
              <textarea
                rows={2}
                value={selected.text}
                onChange={(e) =>
                  updateLayer(
                    selected.id,
                    (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, text: e.target.value } : l),
                    'text-edit',
                  )
                }
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1.5 text-xs focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <SelectRow
              label="Font"
              value={selected.fontFamily}
              options={[
                ...MULTILINGUAL_FONT_OPTIONS.map((f) => ({ label: f.label, value: f.value })),
                ...customFonts.map((f) => ({ label: `${f.fontFamily} (Custom)`, value: `"${f.fontFamily}", sans-serif` })),
              ]}
              onChange={(fontFamily) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, fontFamily } : l))
              }
            />
            <SliderRow
              label="Font Size"
              value={selected.fontSize}
              min={1.2}
              max={16}
              step={0.1}
              defaultValue={4.8}
              onChange={(fontSize) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, fontSize } : l), 'text-size')
              }
            />
            <SliderRow
              label="Weight"
              value={selected.fontWeight}
              min={400}
              max={800}
              step={100}
              defaultValue={700}
              onChange={(fontWeight) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, fontWeight } : l), 'text-weight')
              }
            />
            <SliderRow
              label="Letter Spacing"
              value={selected.letterSpacing}
              min={-2}
              max={16}
              step={0.5}
              unit="px"
              defaultValue={1}
              onChange={(letterSpacing) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, letterSpacing } : l), 'text-ls')
              }
            />
            <div className="flex items-center gap-1">
              <IconButton
                label="Align left"
                active={selected.align === 'left'}
                onClick={() => updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, align: 'left' } : l))}
              >
                <AlignLeft className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton
                label="Align center"
                active={selected.align === 'center'}
                onClick={() => updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, align: 'center' } : l))}
              >
                <AlignCenter className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton
                label="Align right"
                active={selected.align === 'right'}
                onClick={() => updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, align: 'right' } : l))}
              >
                <AlignRight className="h-3.5 w-3.5" />
              </IconButton>
            </div>
            <SliderRow
              label="Stroke Width"
              value={selected.strokeWidth}
              min={0}
              max={8}
              step={0.5}
              unit="px"
              defaultValue={0}
              onChange={(strokeWidth) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, strokeWidth } : l), 'text-stroke')
              }
            />
            <SliderRow
              label="Glow"
              value={selected.glowIntensity}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.15}
              onChange={(glowIntensity) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, glowIntensity } : l), 'text-glow')
              }
            />
            <SliderRow
              label="Box behind the text"
              value={selected.backgroundOpacity}
              min={0}
              max={0.95}
              step={0.02}
              defaultValue={0}
              onChange={(backgroundOpacity) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, backgroundOpacity } : l), 'text-bg')
              }
            />
            <SelectRow<TextAnimation>
              label="Text Animation"
              value={selected.animation}
              options={[
                { label: 'None', value: 'none' },
                { label: 'Beat Pulse', value: 'beat-pulse' },
                { label: 'Glow Pulse', value: 'glow-pulse' },
                { label: 'Floating', value: 'floating' },
                { label: 'Fade In', value: 'fade-in' },
                { label: 'Fade Out', value: 'fade-out' },
                { label: 'Scale In', value: 'scale-in' },
                { label: 'Typewriter', value: 'typewriter' },
              ]}
              onChange={(animation) =>
                updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, animation } : l))
              }
            />
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Text Color</span>
              <input
                type="color"
                value={selected.color}
                onChange={(e) =>
                  updateLayer(selected.id, (l) => (l.type === 'text' || l.type === 'watermark' ? { ...l, color: e.target.value } : l), 'text-color')
                }
                className="h-7 w-12 cursor-pointer rounded border border-[var(--border-subtle)] bg-transparent"
              />
            </div>
          </div>
        )}

        {tab === 'style' && selected.type === 'image' && (
          <div className="space-y-2.5">
            <SelectRow<ImageMaskShape>
              label="Image Mask"
              value={selected.mask}
              options={[
                { label: 'Circle', value: 'circle' },
                { label: 'Square', value: 'square' },
                { label: 'Rounded Square', value: 'rounded-square' },
                { label: 'Rectangle', value: 'rectangle' },
                { label: 'Hexagon', value: 'hexagon' },
                { label: 'Diamond', value: 'diamond' },
                { label: 'Triangle', value: 'triangle' },
                { label: 'None', value: 'none' },
              ]}
              onChange={(mask) => updateLayer(selected.id, (l) => (l.type === 'image' ? { ...l, mask } : l))}
            />
            <SelectRow<ImageAnimation>
              label="Moves with the song"
              value={selected.animation}
              options={[
                { label: 'None', value: 'none' },
                { label: 'Beat Pulse', value: 'beat-pulse' },
                { label: 'Bass Pulse', value: 'bass-pulse' },
                { label: 'Smooth Scale', value: 'smooth-scale' },
                { label: 'Slow Rotation', value: 'rotation' },
                { label: 'Floating', value: 'floating' },
                { label: 'Glow Pulse', value: 'glow-pulse' },
                { label: 'Opacity Pulse', value: 'opacity-pulse' },
                { label: 'Subtle Shake', value: 'subtle-shake' },
              ]}
              onChange={(animation) => updateLayer(selected.id, (l) => (l.type === 'image' ? { ...l, animation } : l))}
            />
            <SliderRow
              label="Animation Intensity"
              value={selected.animationIntensity}
              min={0}
              max={2}
              step={0.05}
              defaultValue={0.85}
              onChange={(animationIntensity) => updateLayer(selected.id, (l) => (l.type === 'image' ? { ...l, animationIntensity } : l), 'img-anim')}
            />
            <SliderRow
              label="Border Width"
              value={selected.borderWidth}
              min={0}
              max={16}
              step={1}
              unit="px"
              defaultValue={3}
              onChange={(borderWidth) => updateLayer(selected.id, (l) => (l.type === 'image' ? { ...l, borderWidth } : l), 'img-bw')}
            />
            <SliderRow
              label="Glow"
              value={selected.glowIntensity}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.35}
              onChange={(glowIntensity) => updateLayer(selected.id, (l) => (l.type === 'image' ? { ...l, glowIntensity } : l), 'img-glow')}
            />
          </div>
        )}

        {tab === 'style' && selected.type === 'shape' && (
          <div className="space-y-2.5">
            <SliderRow label="Fill Opacity" value={selected.fillOpacity} min={0} max={1} step={0.02} onChange={(fillOpacity) => updateLayer(selected.id, (l) => (l.type === 'shape' ? { ...l, fillOpacity } : l), 'shp-fo')} />
            <SliderRow label="Stroke Width" value={selected.strokeWidth} min={0} max={16} step={1} unit="px" onChange={(strokeWidth) => updateLayer(selected.id, (l) => (l.type === 'shape' ? { ...l, strokeWidth } : l), 'shp-sw')} />
            <SliderRow label="Beat Pulse" value={selected.pulseWithBeat} min={0} max={2} step={0.05} onChange={(pulseWithBeat) => updateLayer(selected.id, (l) => (l.type === 'shape' ? { ...l, pulseWithBeat } : l), 'shp-bp')} />
          </div>
        )}

        {tab === 'color' && (
          <div className="space-y-3">
            {selected.type === 'visualization' && (
              <>
                <SelectRow<ColorMode>
                  label="Color Mode"
                  value={selected.colorMode}
                  options={[
                    { label: 'Palette Gradient', value: 'palette' },
                    { label: 'Solid Color', value: 'solid' },
                    { label: 'Linear Gradient', value: 'linear-gradient' },
                    { label: 'Radial Gradient', value: 'radial-gradient' },
                    { label: 'Rainbow Cycle', value: 'rainbow' },
                    { label: 'Frequency Mapped', value: 'frequency' },
                    { label: 'Amplitude Mapped', value: 'amplitude' },
                    { label: 'Beat Triggered', value: 'beat' },
                  ]}
                  onChange={(colorMode) => updateLayer(selected.id, (l) => (l.type === 'visualization' ? { ...l, colorMode } : l))}
                />
                {selected.colorMode === 'solid' && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span>Solid Color</span>
                    <input
                      type="color"
                      value={selected.solidColor}
                      onChange={(e) => updateLayer(selected.id, (l) => (l.type === 'visualization' ? { ...l, solidColor: e.target.value } : l), 'viz-solid')}
                      className="h-7 w-12 rounded cursor-pointer"
                    />
                  </div>
                )}
                <SliderRow
                  label="Gradient Speed"
                  value={selected.gradientSpeed}
                  min={0}
                  max={2}
                  step={0.05}
                  defaultValue={0.25}
                  onChange={(gradientSpeed) => updateLayer(selected.id, (l) => (l.type === 'visualization' ? { ...l, gradientSpeed } : l), 'viz-gs')}
                />
              </>
            )}

            <SectionTitle
              action={
                typeof (window as unknown as { EyeDropper?: unknown }).EyeDropper === 'function' ? (
                  <button
                    type="button"
                    onClick={() => void openEyeDropper((hex) => applyPalette({ ...project.palette, primary: hex }))}
                    className="flex items-center gap-1 text-[10px] text-[var(--accent-secondary)] cursor-pointer"
                  >
                    <Pipette className="h-3 w-3" /> Pick
                  </button>
                ) : undefined
              }
            >
              Project Palette
            </SectionTitle>

            {(['primary', 'secondary', 'accent', 'background', 'text'] as const).map((key) => {
              const hex = project.palette[key];
              const rgb = hexToRgb(hex);
              const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
              return (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="capitalize text-[var(--text-secondary)]">{key}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        value={hex}
                        onChange={(e) => {
                          if (isValidHex(e.target.value)) {
                            const val = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
                            applyPalette({ ...project.palette, [key]: val });
                          }
                        }}
                        className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 font-mono text-[10px]"
                      />
                      <input
                        type="color"
                        value={hex}
                        onChange={(e) => applyPalette({ ...project.palette, [key]: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-[var(--border-subtle)] bg-transparent"
                      />
                    </div>
                  </div>
                  <div className="font-mono text-[9px] text-[var(--text-muted)]">
                    RGB({rgb.r}, {rgb.g}, {rgb.b}) · HSL({hsl.h}°, {hsl.s}%, {hsl.l}%)
                  </div>
                </div>
              );
            })}

            <SectionTitle>Colors of the gradient</SectionTitle>
            <div
              className="h-5 w-full rounded border border-[var(--border-subtle)]"
              style={{
                background: `linear-gradient(90deg, ${project.palette.gradient
                  .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
                  .join(', ')})`,
              }}
            />
            <div className="space-y-1.5">
              {project.palette.gradient.map((stop, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="color"
                    value={stop.color}
                    onChange={(e) => {
                      const next = project.palette.gradient.map((s, i) => (i === idx ? { ...s, color: e.target.value } : s));
                      applyPalette({ ...project.palette, gradient: next });
                    }}
                    className="h-6 w-8 rounded cursor-pointer"
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={stop.offset}
                    onChange={(e) => {
                      const next = project.palette.gradient.map((s, i) => (i === idx ? { ...s, offset: Number(e.target.value) } : s));
                      applyPalette({ ...project.palette, gradient: next });
                    }}
                    className="flex-1 accent-[var(--accent)]"
                  />
                  {project.palette.gradient.length > 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = project.palette.gradient.filter((_, i) => i !== idx);
                        applyPalette({ ...project.palette, gradient: next });
                      }}
                      className="text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
              <Button
                size="xs"
                variant="outline"
                className="w-full"
                onClick={() =>
                  applyPalette({
                    ...project.palette,
                    gradient: [...project.palette.gradient, { offset: 1, color: '#ec4899' }],
                  })
                }
              >
                <Plus className="h-3 w-3" /> Add Gradient Stop
              </Button>
            </div>
          </div>
        )}

        {tab === 'transform' && (
          <div className="space-y-2.5">
            <SliderRow label="Position X" value={selected.transform.x} min={0} max={1} step={0.005} defaultValue={0.5} onChange={(x) => updateLayerTransform(selected.id, { x }, 'tr-x')} />
            <SliderRow label="Position Y" value={selected.transform.y} min={0} max={1} step={0.005} defaultValue={0.5} onChange={(y) => updateLayerTransform(selected.id, { y }, 'tr-y')} />
            <SliderRow label="Width" value={selected.transform.width} min={0.05} max={1.5} step={0.01} defaultValue={0.9} onChange={(width) => updateLayerTransform(selected.id, { width }, 'tr-w')} />
            <SliderRow label="Height" value={selected.transform.height} min={0.05} max={1.5} step={0.01} defaultValue={0.6} onChange={(height) => updateLayerTransform(selected.id, { height }, 'tr-h')} />
            <SliderRow label="Scale" value={selected.transform.scale} min={0.1} max={3} step={0.02} defaultValue={1} onChange={(scale) => updateLayerTransform(selected.id, { scale }, 'tr-s')} />
            <SliderRow label="Rotation" value={selected.transform.rotation} min={-180} max={180} step={1} unit="°" defaultValue={0} onChange={(rotation) => updateLayerTransform(selected.id, { rotation }, 'tr-r')} />
            <SliderRow label="Opacity" value={selected.transform.opacity} min={0} max={1} step={0.02} defaultValue={1} onChange={(opacity) => updateLayerTransform(selected.id, { opacity }, 'tr-o')} />

            <SectionTitle>Align and flip</SectionTitle>
            <div className="flex flex-wrap gap-1">
              <Button size="xs" onClick={() => updateLayerTransform(selected.id, { x: 0.5 })}>Center H</Button>
              <Button size="xs" onClick={() => updateLayerTransform(selected.id, { y: 0.5 })}>Center V</Button>
              <IconButton label="Flip horizontal" active={selected.transform.flipX} onClick={() => updateLayerTransform(selected.id, { flipX: !selected.transform.flipX })}>
                <FlipHorizontal className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton label="Flip vertical" active={selected.transform.flipY} onClick={() => updateLayerTransform(selected.id, { flipY: !selected.transform.flipY })}>
                <FlipVertical className="h-3.5 w-3.5" />
              </IconButton>
            </div>
          </div>
        )}

        {tab === 'audio' && (
          <div className="space-y-2.5">
            <SelectRow<AudioBandKey>
              label="Follows this part of the sound"
              value={selected.reactivity.band}
              options={[
                { label: 'Full Spectrum', value: 'all' },
                { label: 'Combined Energy', value: 'energy' },
                { label: 'Sub-bass (20–60 Hz)', value: 'subBass' },
                { label: 'Bass (60–250 Hz)', value: 'bass' },
                { label: 'Low Mids (250–500 Hz)', value: 'lowMid' },
                { label: 'Midrange (500–2000 Hz)', value: 'mid' },
                { label: 'Upper Mids (2–4 kHz)', value: 'upperMid' },
                { label: 'Presence (4–6 kHz)', value: 'presence' },
                { label: 'Treble (6–20 kHz)', value: 'treble' },
              ]}
              onChange={(band) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, band } }))}
            />
            <SelectRow<ResponseCurve>
              label="Response"
              value={selected.reactivity.responseCurve}
              options={[
                { label: 'Square Root (Balanced)', value: 'sqrt' },
                { label: 'Linear', value: 'linear' },
                { label: 'Exponential (Punchy)', value: 'exponential' },
                { label: 'S-Curve', value: 's-curve' },
              ]}
              onChange={(responseCurve) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, responseCurve } }))}
            />
            <SliderRow label="Overall Sensitivity" value={selected.reactivity.overallSensitivity} min={0.2} max={3.5} step={0.05} defaultValue={1.25} onChange={(overallSensitivity) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, overallSensitivity } }), 'aud-os')} />
            <SliderRow label="Bass Sensitivity" value={selected.reactivity.bassSensitivity} min={0.2} max={3} step={0.05} defaultValue={1.3} onChange={(bassSensitivity) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, bassSensitivity } }), 'aud-bs')} />
            <SliderRow label="Mid Sensitivity" value={selected.reactivity.midSensitivity} min={0.2} max={3} step={0.05} defaultValue={1.1} onChange={(midSensitivity) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, midSensitivity } }), 'aud-ms')} />
            <SliderRow label="Treble Sensitivity" value={selected.reactivity.trebleSensitivity} min={0.2} max={3} step={0.05} defaultValue={1.2} onChange={(trebleSensitivity) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, trebleSensitivity } }), 'aud-ts')} />
            <SliderRow label="Attack Speed" value={selected.reactivity.attack} min={0.05} max={1} step={0.02} defaultValue={0.55} onChange={(attack) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, attack } }), 'aud-atk')} />
            <SliderRow label="Release Speed" value={selected.reactivity.release} min={0.02} max={0.8} step={0.02} defaultValue={0.14} onChange={(release) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, release } }), 'aud-rel')} />
            <SliderRow label="Noise Threshold" value={selected.reactivity.noiseThreshold} min={0} max={0.4} step={0.01} defaultValue={0.02} onChange={(noiseThreshold) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, noiseThreshold } }), 'aud-nt')} />
            <SliderRow label="Beat Intensity" value={selected.reactivity.beatIntensity} min={0} max={2} step={0.05} defaultValue={1} onChange={(beatIntensity) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, beatIntensity } }), 'aud-bi')} />
            <SwitchRow label="Spread low notes wider" checked={selected.reactivity.logarithmic} onChange={(logarithmic) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, logarithmic } }))} />
            <SwitchRow label="Even out quiet and loud parts" checked={selected.reactivity.dynamicNormalization} onChange={(dynamicNormalization) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, dynamicNormalization } }))} />
            <SwitchRow label="Hold the peaks" checked={selected.reactivity.peakHold} onChange={(peakHold) => updateLayer(selected.id, (l) => ({ ...l, reactivity: { ...l.reactivity, peakHold } }))} />
          </div>
        )}

        {tab === 'keyframes' && (
          <KeyframesPanel
            layerId={selected.id}
            keyframes={selected.keyframes}
            currentTime={currentTime}
            defaultScale={selected.transform.scale}
          />
        )}
      </div>
    </div>
  );
}

function KeyframesPanel({
  layerId,
  keyframes,
  currentTime,
  defaultScale,
}: {
  layerId: string;
  keyframes: Array<{ id: string; time: number; property: KeyframeProperty; value: number; easing: KeyframeEasing }>;
  currentTime: number;
  defaultScale: number;
}) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const [prop, setProp] = useState<KeyframeProperty>('scale');
  const [easing, setEasing] = useState<KeyframeEasing>('ease-in-out');
  const [value, setValue] = useState<number>(defaultScale);
  const [time, setTime] = useState<number>(Number(currentTime.toFixed(1)));

  return (
    <div className="space-y-2.5">
      <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
        Keyframes evaluate before audio-reactive modulation. Add two or more keyframes for the same property to animate smoothly.
      </p>
      <SelectRow<KeyframeProperty>
        label="Property"
        value={prop}
        options={[
          { label: 'Scale', value: 'scale' },
          { label: 'Opacity', value: 'opacity' },
          { label: 'Position X', value: 'x' },
          { label: 'Position Y', value: 'y' },
          { label: 'Rotation (°)', value: 'rotation' },
          { label: 'Glow Intensity', value: 'glowIntensity' },
        ]}
        onChange={setProp}
      />
      <SelectRow<KeyframeEasing>
        label="Easing"
        value={easing}
        options={[
          { label: 'Linear', value: 'linear' },
          { label: 'Ease In', value: 'ease-in' },
          { label: 'Ease Out', value: 'ease-out' },
          { label: 'Ease In-Out', value: 'ease-in-out' },
          { label: 'Hold', value: 'hold' },
        ]}
        onChange={setEasing}
      />
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <label className="space-y-1">
          <span className="text-[var(--text-secondary)]">Time (s)</span>
          <input
            type="number"
            step={0.1}
            min={0}
            value={time}
            onChange={(e) => setTime(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[var(--text-secondary)]">Value</span>
          <input
            type="number"
            step={0.05}
            value={value}
            onChange={(e) => setValue(Number(e.target.value) || 0)}
            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono"
          />
        </label>
      </div>
      <Button
        size="xs"
        variant="primary"
        className="w-full"
        onClick={() =>
          updateLayer(layerId, (l) => ({
            ...l,
            keyframes: [...l.keyframes, { id: createId('kf'), time, property: prop, value, easing }].sort((a, b) => a.time - b.time),
          }))
        }
      >
        <Plus className="h-3 w-3" /> Add Keyframe
      </Button>

      <div className="space-y-1">
        {keyframes.map((k) => (
          <div key={k.id} className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 text-[10px] font-mono">
            <span>{k.time.toFixed(1)}s · {k.property}={k.value} ({k.easing})</span>
            <button
              type="button"
              onClick={() => updateLayer(layerId, (l) => ({ ...l, keyframes: l.keyframes.filter((x) => x.id !== k.id) }))}
              className="text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
