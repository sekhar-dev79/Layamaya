import { useEffect, useRef, useState } from 'react';
import type { ColorPalette, VisualizationPlugin } from '@/types';
import { createEmptyAnalysisFrame } from '@/engines/analysis/audioMetrics';
import { fillDemoSignalFrame } from '@/engines/analysis/demoSignal';
import { audioEngine } from '@/engines/audio/audioEngine';
import { playbackEngine } from '@/engines/playback/playbackEngine';

interface Props {
  plugin: VisualizationPlugin;
  palette: ColorPalette;
  width?: number;
  height?: number;
  animate?: boolean;
  className?: string;
}

/**
 * Lazy, viewport-aware mini preview canvas.
 * Pauses completely outside the viewport via IntersectionObserver.
 * Uses real audio FFT when playing; otherwise renders a clearly labeled synthetic demo signal.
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
    let lastTime = performance.now();

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;
      const playing = playbackEngine.isPlayingNow();
      const timeSec = playing ? playbackEngine.getExactTime() : now / 1000;
      const analysis = playing
        ? audioEngine.getCurrentFrame()
        : fillDemoSignalFrame(demoFrame, animate ? timeSec : 1.35, 7);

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
        time: animate ? timeSec : 1.35,
        dt,
        seed: 42,
        qualityScale: 0.6,
        reducedMotion: false,
        isExport: false,
      });

      if (animate) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(lastTime);
    // For 3D lazy-loaded renderers, schedule one extra render once chunk finishes
    let retryTimer = 0;
    if (plugin.is3D && !animate) {
      retryTimer = window.setTimeout(() => drawFrame(performance.now()), 450);
    }

    return () => {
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
