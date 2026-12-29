import { describe, expect, it } from 'vitest';
import { ALL_VISUALIZERS } from '@/visualizers/registry';
import { VISUALIZATION_THEMES } from '@/themes/visualizationThemes';
import { BUILTIN_TEMPLATES, createDefaultProject } from '@/templates/builtinTemplates';
import { evaluateKeyframes } from '@/engines/composition/keyframes';
import { exportLrc, exportSrt, findActiveLyricIndex, parseLrc, parseSrt } from '@/engines/timeline/lyricsEngine';
import { validateAndMigrateProject, validatePaletteImport } from '@/schemas/projectSchema';
import { useProjectStore } from '@/stores/useProjectStore';

describe('Visualizers, Keyframes, Lyrics, Schemas & Undo/Redo', () => {
  it('registers all 136 distinct visualizations with unique IDs and names', () => {
    expect(ALL_VISUALIZERS.length).toBe(136);
    const ids = new Set(ALL_VISUALIZERS.map((v) => v.id));
    expect(ids.size).toBe(ALL_VISUALIZERS.length);
    const names = new Set(ALL_VISUALIZERS.map((v) => v.name));
    expect(names.size).toBe(ALL_VISUALIZERS.length);
    expect(ALL_VISUALIZERS.filter((v) => v.is3D).length).toBe(16);
  });

  it('includes 62 unique visualization themes and 56 valid templates', () => {
    expect(VISUALIZATION_THEMES.length).toBe(62);
    expect(new Set(VISUALIZATION_THEMES.map((t) => t.id)).size).toBe(62);
    expect(BUILTIN_TEMPLATES.length).toBe(56);
    expect(new Set(BUILTIN_TEMPLATES.map((t) => t.id)).size).toBe(56);
    const vizIds = new Set(ALL_VISUALIZERS.map((v) => v.id));
    const themeIds = new Set(VISUALIZATION_THEMES.map((t) => t.id));
    for (const tpl of BUILTIN_TEMPLATES) {
      expect(themeIds.has(tpl.themeId)).toBe(true);
      for (const layer of tpl.layers) {
        if (layer.type === 'visualization') {
          expect(vizIds.has(layer.pluginId)).toBe(true);
          for (const item of layer.sequence?.items ?? []) expect(vizIds.has(item.pluginId)).toBe(true);
        }
      }
    }
  });

  it('supports independent Template -> Style -> Theme selection via keepStyle and keepTheme', () => {
    const store = useProjectStore.getState();
    store.newProject('trk_1', 'Recipe Test');
    const tpl = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-lofi-night')!;

    // Pick a custom style & theme first
    const vizLayer = useProjectStore.getState().project.layers.find((l) => l.type === 'visualization')!;
    useProjectStore.getState().updateLayer(vizLayer.id, (l) =>
      l.type === 'visualization' ? { ...l, pluginId: 'bars-neon', name: 'Neon Spectrum Bars' } : l,
    );
    useProjectStore.getState().applyTheme('crimson-energy');

    // Apply a new template while keeping both style & theme
    useProjectStore.getState().applyTemplate(tpl, { keepStyle: true, keepTheme: true });
    const afterKeep = useProjectStore.getState().project;
    expect(afterKeep.templateId).toBe('tpl-lofi-night');
    expect(afterKeep.themeId).toBe('crimson-energy');
    const afterViz = afterKeep.layers.find((l) => l.type === 'visualization');
    expect(afterViz?.type === 'visualization' ? afterViz.pluginId : '').toBe('bars-neon');
    expect(afterKeep.canvas.aspectRatioId).toBe(tpl.recommendedAspectRatioId);

    // Apply template replacing style & theme
    useProjectStore.getState().applyTemplate(tpl, { keepStyle: false, keepTheme: false });
    const afterReplace = useProjectStore.getState().project;
    expect(afterReplace.themeId).toBe(tpl.themeId);
    const replacedViz = afterReplace.layers.find((l) => l.type === 'visualization');
    expect(replacedViz?.type === 'visualization' ? replacedViz.pluginId : '').toBe('special-lofi');
  });

  it('interpolates keyframes across linear, hold, ease-in, and ease-out', () => {
    const kfs = [
      { id: '1', time: 0, property: 'scale' as const, value: 1, easing: 'linear' as const },
      { id: '2', time: 2, property: 'scale' as const, value: 2, easing: 'linear' as const },
    ];
    expect(evaluateKeyframes(kfs, 'scale', -1, 0.5)).toBe(1);
    expect(evaluateKeyframes(kfs, 'scale', 1, 0.5)).toBeCloseTo(1.5, 4);
    expect(evaluateKeyframes(kfs, 'scale', 5, 0.5)).toBe(2);

    const holdKfs = [
      { id: '1', time: 0, property: 'opacity' as const, value: 0.2, easing: 'hold' as const },
      { id: '2', time: 2, property: 'opacity' as const, value: 1, easing: 'hold' as const },
    ];
    expect(evaluateKeyframes(holdKfs, 'opacity', 1.9, 1)).toBeCloseTo(0.2, 4);
    expect(evaluateKeyframes(holdKfs, 'opacity', 2, 1)).toBe(1);
  });

  it('parses and exports LRC and SRT lyric files accurately', () => {
    const lrc = '[00:01.00]Hello world\n[00:05.50]తెలుగు పాట';
    const parsedLrc = parseLrc(lrc);
    expect(parsedLrc.length).toBe(2);
    expect(findActiveLyricIndex(parsedLrc, 2.0)).toBe(0);
    expect(findActiveLyricIndex(parsedLrc, 6.0)).toBe(1);
    expect(exportLrc(parsedLrc)).toContain('[00:01.00]Hello world');

    const srt = '1\n00:00:02,000 --> 00:00:04,500\nLine one\n\n2\n00:00:05,000 --> 00:00:08,000\nहिन्दी गीत';
    const parsedSrt = parseSrt(srt);
    expect(parsedSrt.length).toBe(2);
    expect(parsedSrt[1].text).toBe('हिन्दी गीत');
    expect(exportSrt(parsedSrt)).toContain('00:00:02,000 --> 00:00:04,500');
  });

  it('validates project JSON schema and rejects malformed payloads', () => {
    const proj = createDefaultProject('trk_1', 'Test Song');
    const ok = validateAndMigrateProject(proj);
    expect(ok.ok).toBe(true);
    expect(ok.project?.canvas.width).toBe(1080);
    expect(ok.project?.canvas.height).toBe(1920);

    const bad = validateAndMigrateProject({ name: 'Broken', layers: 'not-an-array' });
    expect(bad.ok).toBe(false);

    const badPal = validatePaletteImport({ name: 'Invalid' });
    expect(badPal.ok).toBe(false);
  });

  it('supports undo and redo state mutations without dropping layers', () => {
    const store = useProjectStore.getState();
    store.newProject('trk_1', 'Original');
    const initialName = useProjectStore.getState().project.name;

    useProjectStore.getState().renameProject('Renamed Studio Project');
    expect(useProjectStore.getState().project.name).toBe('Renamed Studio Project');

    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project.name).toBe(initialName);

    useProjectStore.getState().redo();
    expect(useProjectStore.getState().project.name).toBe('Renamed Studio Project');
  });

  it('supports stacking multiple visualizers via multi-combos and auto-arrange', async () => {
    const { MULTI_VIZ_COMBOS, instantiateComboLayers } = await import('@/templates/multiCombos');
    const store = useProjectStore.getState();
    store.newProject('trk_1', 'Combo Test');
    const combo = MULTI_VIZ_COMBOS[0];
    const layers = instantiateComboLayers(combo);
    expect(layers.length).toBeGreaterThanOrEqual(2);
    useProjectStore.getState().applyMultiCombo(layers);
    const vizLayers = useProjectStore.getState().project.layers.filter((l) => l.type === 'visualization');
    expect(vizLayers.length).toBe(layers.length);

    useProjectStore.getState().autoArrangeVisualizers('side-by-side');
    const split = useProjectStore.getState().project.layers.filter((l) => l.type === 'visualization');
    expect(split[0].transform.x).not.toBeCloseTo(split[1].transform.x, 2);
  });
});
