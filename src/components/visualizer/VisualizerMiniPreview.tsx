import { useEffect, useRef, useState } from 'react';
import type { ColorPalette, VisualizationPlugin } from '@/types';
import { createEmptyAnalysisFrame } from '@/engines/analysis/audioMetrics';
import { fillDemoSignalFrame } from '@/engines/analysis/demoSignal';
import { audioEngine } from '@/engines/audio/audioEngine';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { enqueuePreview } from '@/components/visualizer/previewQueue';

/** Where a still preview stops, and how long the style runs unseen before that */
const STILL_AT = 4.35;
const RUN_UP = 2.4;
const STEP = 0.06;

interface Props {
  plugin: VisualizationPlugin;
  palette: ColorPalette;
  width?: number;
  height?: number;
  animate?: boolean;
  className?: string;
}

/**
 * A small picture of one style. It is drawn only while on screen, and moves when `animate` is on:
 * with your own song if that is playing, otherwise with a built-in demo beat.
 */
export function VisualizerMiniPreview({
  plugin,
  palette,
  width = 240,
  height = 135,
  animate = false,
  className = '',
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.1 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderer = plugin.createRenderer();
    renderer.init(width, height, 42);
    const demoFrame = createEmptyAnalysisFrame(1.4);
    let rafId = 0;

    const draw = (timeSec: number, dt: number) => {
      const analysis = animate && playbackEngine.isPlayingNow() ? audioEngine.getCurrentFrame() : fillDemoSignalFrame(demoFrame, timeSec, 7);
      ctx.fillStyle = palette.background || '#06070b';
      ctx.fillRect(0, 0, width, height);
      renderer.render({
        ctx,
        width,
        height,
        analysis,
        palette,
        colorMode: 'palette',
        solidColor: palette.primary,
        gradientAngle: 135,
        gradientSpeed: 0.25,
        config: plugin.defaultConfig,
        time: timeSec,
        dt,
        seed: 42,
        qualityScale: 0.6,
        reducedMotion: false,
        isExport: false,
      });
    };
    // Styles that grow, settle or fly need a short run-up before they look like themselves
    const settle = () => {
      if (!plugin.is3D) for (let t = STILL_AT - RUN_UP; t < STILL_AT; t += STEP) draw(t, STEP);
      draw(STILL_AT, STEP);
    };

    let retryTimer = 0;
    let cancel = () => {};
    if (animate) {
      settle();
      const started = performance.now();
      let lastTime = started;
      const loop = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
        lastTime = now;
        draw(playbackEngine.isPlayingNow() ? playbackEngine.getExactTime() : STILL_AT + (now - started) / 1000, dt);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    } else {
      cancel = enqueuePreview(settle);
      // 3D styles load their engine first, so they are drawn once more when it is there
      if (plugin.is3D) retryTimer = window.setTimeout(settle, 700);
    }

    return () => {
      cancel();
      cancelAnimationFrame(rafId);
      clearTimeout(retryTimer);
      renderer.dispose();
    };
  }, [inView, plugin, palette, width, height, animate]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      aria-label={`${plugin.name} preview`}
    />
  );
}
