import type { AudioAnalysisFrame, BackgroundStyle, ColorPalette } from '@/types';
import { hexWithAlpha, sampleGradientColor } from '@/utils/color';

const TAU = Math.PI * 2;
const hash = (n: number) => {
  const s = Math.sin(n * 91.7 + 4.1) * 43758.5453;
  return s - Math.floor(s);
};

export interface MusicBackgroundInput {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  palette: ColorPalette;
  analysis: AudioAnalysisFrame;
  time: number;
}

function fill(i: MusicBackgroundInput, top: string, bottom: string): void {
  const g = i.ctx.createLinearGradient(0, 0, 0, i.h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  i.ctx.fillStyle = g;
  i.ctx.fillRect(0, 0, i.w, i.h);
}

function staves(i: MusicBackgroundInput, ink: string, noteColor: (n: number) => string): void {
  const { ctx, w, h, time, analysis } = i;
  const gap = Math.min(w, h) * 0.017;
  const rows = Math.ceil(h / (gap * 13));
  for (let r = 0; r < rows; r++) {
    const y0 = gap * 4 + r * gap * 13;
    const wave = (x: number) => Math.sin((x / w) * 4 + time * 0.35 + r) * gap * 0.9;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1, gap * 0.09);
    for (let l = 0; l < 5; l++) {
      ctx.beginPath();
      for (let s = 0; s <= 40; s++) {
        const x = (s / 40) * w;
        if (s === 0) ctx.moveTo(x, y0 + l * gap + wave(x));
        else ctx.lineTo(x, y0 + l * gap + wave(x));
      }
      ctx.stroke();
    }
    const spacing = gap * 7;
    const drift = (time * gap * 1.4 * (r % 2 ? 1 : 0.8)) % spacing;
    const first = Math.floor((time * gap * 1.4 * (r % 2 ? 1 : 0.8)) / spacing);
    for (let n = -1; n < w / spacing + 1; n++) {
      const id = n + first + r * 57;
      if (hash(id) < 0.35) continue;
      const x = n * spacing - drift + spacing;
      const y = y0 + Math.floor(hash(id * 3) * 9) * gap * 0.5 + wave(x);
      const s = gap * (0.58 + analysis.beatIntensity * 0.1);
      ctx.fillStyle = noteColor(hash(id * 5));
      ctx.strokeStyle = ctx.fillStyle;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.35);
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 1.25, s * 0.85, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = Math.max(1, gap * 0.17);
      ctx.beginPath();
      ctx.moveTo(x + s * 1.1, y - s * 0.2);
      ctx.lineTo(x + s * 1.1, y - gap * 3.3);
      ctx.stroke();
    }
  }
}

/** Backgrounds built around music and performance. Returns false for any other style. */
export function renderMusicBackground(style: BackgroundStyle, i: MusicBackgroundInput): boolean {
  const { ctx, w, h, palette, analysis: a, time } = i;
  const unit = Math.min(w, h);

  if (style === 'concert-haze-dark') {
    fill(i, '#07060b', '#0d0a14');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 6; k++) {
      const x = w * (0.08 + k * 0.168);
      const sway = Math.sin(time * 0.45 + k * 1.3) * w * 0.2;
      const col = sampleGradientColor(palette.gradient, k / 5);
      const g = ctx.createLinearGradient(x, 0, x + sway, h);
      g.addColorStop(0, hexWithAlpha(col, 0.42 + a.beatIntensity * 0.22));
      g.addColorStop(0.75, hexWithAlpha(col, 0.05));
      g.addColorStop(1, hexWithAlpha(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.012, -4);
      ctx.lineTo(x + w * 0.012, -4);
      ctx.lineTo(x + sway + w * 0.15, h);
      ctx.lineTo(x + sway - w * 0.15, h);
      ctx.fill();
    }
    for (let k = 0; k < 5; k++) {
      const x = ((hash(k) + time * 0.012 * (k % 2 ? 1 : -1)) % 1) * w;
      const y = h * (0.62 + hash(k * 3) * 0.4);
      const r = unit * 0.55;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexWithAlpha(palette.primary, 0.09 + a.energy * 0.06));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
    return true;
  }

  if (style === 'vinyl-grooves-dark') {
    fill(i, '#0c0b0d', '#070608');
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.hypot(w, h) * 0.56;
    ctx.lineWidth = Math.max(1, unit * 0.0014);
    for (let k = 4; k < 74; k++) {
      ctx.strokeStyle = `rgba(255,255,255,${(k % 9 === 0 ? 0.085 : 0.035).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, (k / 74) * R, 0, TAU);
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(time * 0.35);
    for (let k = 0; k < 4; k++) {
      ctx.rotate(TAU / 4);
      const g = ctx.createLinearGradient(0, 0, 0, R);
      g.addColorStop(0, hexWithAlpha(k % 2 ? palette.primary : palette.secondary, 0.17 + a.beatIntensity * 0.08));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, Math.PI / 2 - 0.2, Math.PI / 2 + 0.2);
      ctx.fill();
    }
    ctx.restore();
    return true;
  }

  if (style === 'sheet-music-dark') {
    fill(i, '#0b0c12', '#0f1018');
    staves(i, 'rgba(255,255,255,0.13)', (n) => hexWithAlpha(sampleGradientColor(palette.gradient, n), 0.5));
    return true;
  }

  if (style === 'light-sheet-music') {
    fill(i, '#fdfaf2', '#f3ecdc');
    staves(i, 'rgba(60,46,30,0.22)', () => 'rgba(45,34,24,0.5)');
    return true;
  }

  if (style === 'temple-glow-dark') {
    fill(i, '#1a0a05', '#2c1006');
    const glow = ctx.createRadialGradient(w / 2, h * 0.74, 0, w / 2, h * 0.74, Math.hypot(w, h) * 0.55);
    glow.addColorStop(0, `rgba(255,168,64,${(0.46 + a.beatIntensity * 0.12).toFixed(3)})`);
    glow.addColorStop(0.5, 'rgba(190,74,20,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const arches = w > h ? 5 : 3;
    const aw = w / arches;
    ctx.fillStyle = '#120603';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    for (let k = 0; k < arches; k++) {
      const x = k * aw;
      const pad = aw * 0.09;
      const spring = h * 0.42;
      ctx.moveTo(x + pad, h + 2);
      ctx.lineTo(x + pad, spring);
      const lobes = 5;
      const span = aw - pad * 2;
      for (let l = 0; l < lobes; l++) {
        const t1 = (l + 1) / lobes;
        const arch = (t: number) => spring - Math.sin(Math.PI * t) * span * 0.52;
        ctx.quadraticCurveTo(x + pad + span * ((l + 0.5) / lobes), arch((l + 0.5) / lobes) - span * 0.15, x + pad + span * t1, arch(t1));
      }
      ctx.lineTo(x + aw - pad, h + 2);
      ctx.closePath();
    }
    ctx.fill('evenodd');
    for (let k = 0; k <= arches; k++) {
      const x = Math.min(w - aw * 0.02, Math.max(aw * 0.02, k * aw));
      const y = h * 0.3 + (k % 2) * h * 0.04;
      ctx.strokeStyle = 'rgba(255,190,96,0.35)';
      ctx.lineWidth = Math.max(1, unit * 0.0022);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, y);
      ctx.stroke();
      const f = ctx.createRadialGradient(x, y, 0, x, y, unit * 0.09);
      f.addColorStop(0, `rgba(255,214,140,${(0.75 + Math.sin(time * 5 + k * 2) * 0.12).toFixed(3)})`);
      f.addColorStop(1, 'rgba(255,150,50,0)');
      ctx.fillStyle = f;
      ctx.fillRect(x - unit * 0.09, y - unit * 0.09, unit * 0.18, unit * 0.18);
    }
    return true;
  }

  if (style === 'neon-rain-dark') {
    fill(i, '#070811', '#0b0a18');
    for (let k = 0; k < 20; k++) {
      const x = hash(k) * w;
      const y = h * (0.2 + hash(k * 3) * 0.75);
      const r = unit * (0.05 + hash(k * 5) * 0.12) * (1 + a.beatIntensity * 0.1);
      const col = sampleGradientColor(palette.gradient, hash(k * 7));
      const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
      g.addColorStop(0, hexWithAlpha(col, 0.3));
      g.addColorStop(0.8, hexWithAlpha(col, 0.16));
      g.addColorStop(1, hexWithAlpha(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.lineWidth = Math.max(1, unit * 0.0018);
    for (let k = 0; k < 90; k++) {
      const speed = 0.5 + hash(k * 11) * 0.7;
      const y = ((hash(k * 13) + time * speed) % 1.15) * h - h * 0.08;
      const x = hash(k * 17) * w;
      const len = h * 0.05 * speed;
      ctx.strokeStyle = `rgba(200,215,255,${(0.08 + hash(k) * 0.16).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.12, y + len);
      ctx.stroke();
    }
    return true;
  }

  if (style === 'studio-foam-dark') {
    fill(i, '#121116', '#0a090d');
    const size = unit / 6;
    for (let y = 0; y * size < h; y++) {
      for (let x = 0; x * size < w; x++) {
        const flip = (x + y) % 2 === 0;
        const lit = 0.5 + 0.5 * Math.sin(time * 0.5 - (x + y) * 0.7);
        for (let k = 0; k < 4; k++) {
          const s = size / 4;
          const px = x * size + (flip ? k * s : 0);
          const py = y * size + (flip ? 0 : k * s);
          const pw = flip ? s : size;
          const ph = flip ? size : s;
          const g = flip ? ctx.createLinearGradient(px, 0, px + s, 0) : ctx.createLinearGradient(0, py, 0, py + s);
          g.addColorStop(0, hexWithAlpha(palette.primary, 0.05 + lit * 0.08 + a.beatIntensity * 0.06));
          g.addColorStop(0.5, 'rgba(255,255,255,0.035)');
          g.addColorStop(1, 'rgba(0,0,0,0.45)');
          ctx.fillStyle = g;
          ctx.fillRect(px, py, pw, ph);
        }
      }
    }
    return true;
  }

  if (style === 'light-raga-dawn') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#fdf3e4');
    g.addColorStop(0.55, '#fcd9b8');
    g.addColorStop(1, '#f6b79b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = unit * (0.24 + a.beatIntensity * 0.012);
    const cy = h * 0.56;
    const sun = ctx.createRadialGradient(w / 2, cy, r * 0.4, w / 2, cy, r * 2.6);
    sun.addColorStop(0, 'rgba(255,246,214,0.95)');
    sun.addColorStop(0.36, 'rgba(255,214,140,0.55)');
    sun.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    ['rgba(214,120,96,0.28)', 'rgba(178,84,92,0.36)', 'rgba(122,56,84,0.46)'].forEach((col, l) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let s = 0; s <= 50; s++) {
        const t = s / 50;
        const y = h * (0.7 + l * 0.09) + Math.sin(t * 5.2 + l * 2.1 + time * 0.05) * h * 0.035 + Math.sin(t * 13 + l) * h * 0.012;
        ctx.lineTo(t * w, y);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    });
    return true;
  }

  return false;
}
