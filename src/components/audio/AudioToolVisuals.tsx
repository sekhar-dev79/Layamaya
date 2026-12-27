import { useEffect, useRef } from 'react';
import { EQ_BANDS_HZ } from '@/engines/audio/advancedAudioTools';

/** Interactive live frequency-response curve preview for the 10-Band EQ & Master tool. */
export function EqCurvePreview({ bandsDb }: { bandsDb: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 560;
    const height = 130;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = '#090910';
    ctx.fillRect(0, 0, width, height);

    // dB grid lines (+12, +6, 0, -6, -12)
    ctx.font = '10px ui-monospace, monospace';
    for (const db of [12, 6, 0, -6, -12]) {
      const y = height / 2 - (db / 14) * (height / 2);
      ctx.strokeStyle = db === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      if (db !== 12 && db !== -12) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 6, y - 3);
      }
    }

    const padX = 28;
    const usableW = width - padX * 2;
    const pts = EQ_BANDS_HZ.map((hz, i) => ({
      x: padX + (i / (EQ_BANDS_HZ.length - 1)) * usableW,
      y: height / 2 - ((bandsDb[i] ?? 0) / 14) * (height / 2),
      hz,
      db: bandsDb[i] ?? 0,
    }));

    // Gradient fill beneath curve
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(139,92,246,0.45)');
    grad.addColorStop(0.5, 'rgba(34,211,238,0.18)');
    grad.addColorStop(1, 'rgba(139,92,246,0.05)');

    ctx.beginPath();
    ctx.moveTo(pts[0].x, height / 2);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) * 0.5;
      const yc = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(last.x, height / 2);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Stroke curve
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) * 0.5;
      const yc = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Band dots & labels
    for (const p of pts) {
      ctx.fillStyle = p.db > 0.2 ? '#a78bfa' : p.db < -0.2 ? '#f472b6' : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.textAlign = 'center';
      ctx.fillText(p.hz >= 1000 ? `${p.hz / 1000}k` : String(p.hz), p.x, height - 6);
    }
  }, [bandsDb]);

  return (
    <canvas
      ref={canvasRef}
      className="h-32 w-full rounded-lg border border-[var(--border-subtle)] bg-[#090910]"
    />
  );
}

/** Live top-down rotating head-orbit indicator for 8D / 16D Binaural HRTF Spatial Audio. */
export function SpatialOrbitRadar({
  orbitHz,
  panDepth,
  elevation,
  currentTimeSec,
  isPlaying,
}: {
  orbitHz: number;
  panDepth: number;
  elevation: number;
  currentTimeSec: number;
  isPlaying: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(currentTimeSec);
  timeRef.current = currentTimeSec;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    let localStart = performance.now();

    const draw = () => {
      const size = 160;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const r = 56;
      const t = isPlaying ? timeRef.current : (performance.now() - localStart) / 1000;
      const theta = 2 * Math.PI * orbitHz * t;

      // Orbit ring
      ctx.strokeStyle = 'rgba(56,189,248,0.28)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * panDepth, r, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Cardinal labels
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FRONT', cx, 14);
      ctx.fillText('BACK', cx, size - 6);
      ctx.fillText('L', 12, cy + 3);
      ctx.fillText('R', size - 12, cy + 3);

      // Listener head circle + nose triangle
      ctx.fillStyle = '#1e1b4b';
      ctx.strokeStyle = 'rgba(167,139,250,0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a78bfa';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx - 5, cy - 14);
      ctx.lineTo(cx + 5, cy - 14);
      ctx.closePath();
      ctx.fill();

      // Orbiting sound source dot
      const sx = cx + Math.sin(theta) * r * panDepth;
      const sy = cy - Math.cos(theta) * r;
      const elevScale = 1 + Math.sin(theta * 2) * elevation * 0.45;
      const backGlow = Math.max(0, -Math.cos(theta));

      ctx.strokeStyle = 'rgba(56,189,248,0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      const dotR = 7 * elevScale;
      const g = ctx.createRadialGradient(sx, sy, 1, sx, sy, dotR * 2.2);
      g.addColorStop(0, backGlow > 0.5 ? '#c084fc' : '#22d3ee');
      g.addColorStop(1, 'rgba(34,211,238,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, dotR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = backGlow > 0.5 ? '#e879f9' : '#67e8f9';
      ctx.beginPath();
      ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
      ctx.fill();

      raf = requestAnimationFrame(draw);
    };

    localStart = performance.now();
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [orbitHz, panDepth, elevation, isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      className="h-40 w-40 shrink-0 rounded-xl border border-cyan-500/30 bg-[#090910]"
    />
  );
}

/** Compact mini waveform preview inside Multi-Track Mixer & Merge lanes. */
export function MiniLaneWaveform({ peaks, color = '#8b5cf6' }: { peaks: number[]; color?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;
    const width = 260;
    const height = 28;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;
    const mid = height / 2;
    let maxP = 0.01;
    for (let i = 0; i < peaks.length; i++) if (peaks[i] > maxP) maxP = peaks[i];
    const step = width / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const h = Math.max(1.5, (peaks[i] / maxP) * (height * 0.44));
      ctx.fillRect(i * step, mid - h, Math.max(1, step * 0.72), h * 2);
    }
  }, [peaks, color]);

  return <canvas ref={canvasRef} className="h-7 w-full rounded bg-black/55" />;
}
