import { useEffect, useMemo, useRef, useState } from 'react';
import type { BackgroundStyle, ColorPalette, Project, ProjectTemplate } from '@/types';
import { CompositionEngine } from '@/engines/composition/compositor';
import { createDefaultProject, makeBackgroundLayer } from '@/templates/builtinTemplates';
import { createEmptyAnalysisFrame } from '@/engines/analysis/audioMetrics';
import { fillDemoSignalFrame } from '@/engines/analysis/demoSignal';
import { enqueuePreview } from '@/components/visualizer/previewQueue';

const base = createDefaultProject();
/** A real rendered thumbnail of a composition, using the same engine as the studio and export. */
function CompositionPreview({ project, width, height, warmUp }: { project: Project; width: number; height: number; warmUp: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const obs = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { rootMargin: '150px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    return enqueuePreview(() => {
      const ctx = ref.current?.getContext('2d');
      if (!ctx) return;
      const engine = new CompositionEngine();
      const frame = createEmptyAnalysisFrame(0);
      // Moving styles need a short run-up before they look like themselves
      for (let i = 0; i <= warmUp; i++) {
        const time = 1.55 + (i - warmUp) * 0.05;
        engine.render({
          ctx,
          width,
          height,
          project,
          analysis: fillDemoSignalFrame(frame, Math.max(0, time), 7),
          time: Math.max(0, time),
          dt: 0.05,
          trackMeta: { title: 'Your song', artist: 'Artist', album: '', duration: 180 },
          media: { artwork: null, images: new Map(), videos: new Map() },
          qualityScale: 0.6,
          reducedMotion: false,
          isExport: false,
        });
      }
      engine.dispose();
    });
  }, [seen, project, width, height, warmUp]);

  return <canvas ref={ref} width={width} height={height} className="block h-full w-full object-contain" aria-hidden="true" />;
}

export function TemplatePreview({ template }: { template: ProjectTemplate }) {
  const project = useMemo<Project>(
    () => ({ ...base, palette: template.palette, layers: template.layers, effects: { ...template.effects, motionTrails: 0 } }),
    [template],
  );
  const [rw, rh] = template.recommendedAspectRatioId.split(':').map(Number);
  const ratio = rw > 0 && rh > 0 ? rw / rh : 1;
  const height = ratio >= 1 ? Math.round(300 / ratio) : 300;
  return (
    <div className="aspect-[4/3] w-full overflow-hidden" style={{ background: template.palette.background }}>
      <CompositionPreview project={project} width={Math.round(height * ratio)} height={height} warmUp={14} />
    </div>
  );
}

/** The first look of a saved project. Its pictures and videos are not loaded, only what can be drawn. */
export function ProjectPreview({ project }: { project: Project }) {
  const ratio = project.canvas.width > 0 && project.canvas.height > 0 ? project.canvas.width / project.canvas.height : 1;
  const height = ratio >= 1 ? Math.round(300 / ratio) : 300;
  const still = useMemo<Project>(() => ({ ...project, effects: { ...project.effects, motionTrails: 0 } }), [project]);
  return (
    <div className="aspect-[16/9] w-full overflow-hidden" style={{ background: project.palette.background }}>
      <CompositionPreview project={still} width={Math.max(64, Math.round(height * ratio))} height={Math.max(64, height)} warmUp={14} />
    </div>
  );
}

export function BackgroundPreview({ style, palette }: { style: BackgroundStyle; palette: ColorPalette }) {
  const project = useMemo<Project>(() => {
    const light = style.startsWith('light-');
    const color = light ? '#f7f4fb' : '#050507';
    return {
      ...base,
      palette: { ...palette, background: color },
      layers: [makeBackgroundLayer('preview', style, color, palette.gradient)],
      effects: { ...base.effects, vignette: 0, bloom: 0, glow: 0 },
    };
  }, [style, palette]);
  return (
    <div className="aspect-[4/3] w-full">
      <CompositionPreview project={project} width={176} height={132} warmUp={0} />
    </div>
  );
}
