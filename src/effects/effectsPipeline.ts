import type { AudioAnalysisFrame, EffectSettings } from '@/types';
import { hexWithAlpha } from '@/utils/color';
import { createSeededRandom } from '@/utils/random';

let grainCanvas: HTMLCanvasElement | null = null;
let fxScratchCanvas: HTMLCanvasElement | null = null;

/** Frees module-level scratch canvases immediately after high-res exports finish. */
export function disposeEffectsScratch(): void {
  if (fxScratchCanvas) {
    fxScratchCanvas.width = 0;
    fxScratchCanvas.height = 0;
    fxScratchCanvas = null;
  }
}

function ensureGrainPattern(): HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(128, 128);
    const rng = createSeededRandom(9911);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(rng() * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  grainCanvas = c;
  return c;
}

function getScratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!fxScratchCanvas) {
    fxScratchCanvas = document.createElement('canvas');
  }
  if (fxScratchCanvas.width !== w || fxScratchCanvas.height !== h) {
    fxScratchCanvas.width = w;
    fxScratchCanvas.height = h;
  }
  return fxScratchCanvas;
}

function resolveMultiplier(fx: EffectSettings, analysis: AudioAnalysisFrame, time: number): number {
  const s = fx.audioSensitivity;
  switch (fx.mode) {
    case 'audio-reactive':
      return 0.4 + analysis.energy * 1.15 * s;
    case 'beat-triggered':
      return 0.25 + analysis.beatIntensity * 1.35 * s;
    case 'time-based':
      return 0.55 + Math.sin(time * 2.2) * 0.45;
    case 'static':
    default:
      return 1;
  }
}

export function applyPostEffects(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: EffectSettings,
  analysis: AudioAnalysisFrame,
  time: number,
  options: { reducedMotion: boolean; disableFlashing: boolean; accentColor: string; isLightBg?: boolean },
): void {
  const mult = resolveMultiplier(fx, analysis, time);

  // Color grading via canvas filter copy only when needed
  const needsGrading =
    Math.abs(fx.contrast - 1) > 0.02 ||
    Math.abs(fx.saturation - 1) > 0.02 ||
    Math.abs(fx.exposure - 1) > 0.02 ||
    Math.abs(fx.hueRotate) > 1;
  if (needsGrading) {
    const scratch = getScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.filter = `contrast(${fx.contrast.toFixed(2)}) saturate(${fx.saturation.toFixed(2)}) brightness(${fx.exposure.toFixed(2)}) hue-rotate(${Math.round(fx.hueRotate)}deg)`;
      ctx.drawImage(scratch, 0, 0, width, height);
      ctx.restore();
    }
  }

  // Fast downsampled bloom pass (capped at 480px max edge; skipped on light backgrounds to prevent white washout)
  const bloom = Math.min(1, fx.bloom * mult);
  if (bloom > 0.04 && !options.isLightBg) {
    const scale = Math.min(0.25, 480 / Math.max(1, width, height));
    const bw = Math.max(32, Math.round(width * scale));
    const bh = Math.max(32, Math.round(height * scale));
    const scratch = getScratchCanvas(bw, bh);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, bw, bh);
      sctx.save();
      sctx.filter = `blur(${Math.max(2, Math.round(3 + bloom * 5))}px)`;
      sctx.drawImage(ctx.canvas, 0, 0, bw, bh);
      sctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = bloom * 0.3;
      ctx.drawImage(scratch, 0, 0, bw, bh, 0, 0, width, height);
      ctx.restore();
    }
  }

  // Pixelation effect
  if (fx.pixelation > 0.04) {
    const scale = Math.max(0.06, 1 - fx.pixelation * 0.88);
    const pw = Math.max(16, Math.round(width * scale));
    const ph = Math.max(16, Math.round(height * scale));
    const scratch = getScratchCanvas(pw, ph);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, pw, ph);
      sctx.drawImage(ctx.canvas, 0, 0, pw, ph);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(scratch, 0, 0, pw, ph, 0, 0, width, height);
      ctx.restore();
    }
  }

  // Chromatic aberration / RGB horizontal split
  const chroma = Math.min(1, fx.chromaticAberration * mult);
  if (chroma > 0.04 && !options.reducedMotion) {
    const shift = Math.round(chroma * 14);
    const scratch = getScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (sctx && shift > 0) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.28 * chroma;
      ctx.drawImage(scratch, shift, 0, width, height);
      ctx.drawImage(scratch, -shift, 0, width, height);
      ctx.restore();
    }
  }

  // Controlled glitch slices (disabled when photosensitive guard or reducedMotion is active)
  if (fx.glitch > 0.05 && !options.disableFlashing && !options.reducedMotion && analysis.onset > 0.25) {
    const scratch = getScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);
      const rng = createSeededRandom(Math.floor(time * 24));
      const slices = 3 + Math.round(fx.glitch * 6);
      for (let i = 0; i < slices; i++) {
        const sy = Math.floor(rng() * height);
        const sh = Math.floor(8 + rng() * 28);
        const dx = Math.floor((rng() - 0.5) * 40 * fx.glitch);
        ctx.drawImage(scratch, 0, sy, width, sh, dx, sy, width, sh);
      }
    }
  }

  // Expanding beat shockwave ring
  if (fx.shockwave > 0.05 && !options.reducedMotion) {
    const phase = (time * 1.4) % 1;
    const r = Math.min(width, height) * (0.12 + phase * 0.55);
    const alpha = (1 - phase) * fx.shockwave * (0.2 + analysis.beatIntensity * 0.45);
    if (alpha > 0.02) {
      ctx.save();
      ctx.strokeStyle = hexWithAlpha(options.accentColor, alpha);
      ctx.lineWidth = 2 + fx.shockwave * 4;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.5, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Ripple rings
  if (fx.ripple > 0.05) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const p = ((time * 0.7 + i * 0.33) % 1);
      ctx.strokeStyle = hexWithAlpha(options.accentColor, (1 - p) * fx.ripple * 0.25);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.5, p * Math.max(width, height) * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Soft lens flare glow
  if (fx.lensFlare > 0.04) {
    const fl = fx.lensFlare * (0.55 + analysis.energy * 0.45);
    const gx = width * (0.5 + Math.sin(time * 0.45) * 0.18);
    const gy = height * 0.24;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, width * 0.38);
    g.addColorStop(0, hexWithAlpha('#ffffff', fl * 0.35));
    g.addColorStop(0.25, hexWithAlpha(options.accentColor, fl * 0.2));
    g.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Light streaks
  if (fx.lightStreaks > 0.04) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const alpha = fx.lightStreaks * (0.14 + analysis.beatIntensity * 0.18);
    const g = ctx.createLinearGradient(0, height * 0.5, width, height * 0.5);
    g.addColorStop(0, 'transparent');
    g.addColorStop(0.5, hexWithAlpha(options.accentColor, alpha));
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(0, height * 0.47, width, height * 0.06);
    ctx.restore();
  }

  // Floor reflection approximation
  if (fx.reflection > 0.05) {
    const scratch = getScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);
      ctx.save();
      ctx.translate(0, height);
      ctx.scale(1, -0.25);
      ctx.globalAlpha = fx.reflection * 0.22;
      ctx.drawImage(scratch, 0, 0, width, height);
      ctx.restore();
    }
  }

  // Scanlines
  if (fx.scanlines > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${(fx.scanlines * 0.28).toFixed(3)})`;
    const step = Math.max(3, Math.round(height / 240));
    for (let y = 0; y < height; y += step * 2) {
      ctx.fillRect(0, y, width, step);
    }
    ctx.restore();
  }

  // Film grain
  if (fx.filmGrain > 0.02) {
    const patternCanvas = ensureGrainPattern();
    const ox = Math.floor(((time * 97) % 128));
    const oy = Math.floor(((time * 61) % 128));
    ctx.save();
    ctx.globalAlpha = fx.filmGrain * 0.14;
    ctx.globalCompositeOperation = 'overlay';
    const pat = ctx.createPattern(patternCanvas, 'repeat');
    if (pat) {
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pat;
      ctx.fillRect(ox, oy, width, height);
    }
    ctx.restore();
  }

  // Vignette (kept crisp and airy on light backgrounds unless explicitly boosted)
  if (fx.vignette > 0.02 && (!options.isLightBg || fx.vignette > 0.26)) {
    const r = Math.hypot(width, height) * 0.56;
    const g = ctx.createRadialGradient(width * 0.5, height * 0.5, r * 0.38, width * 0.5, height * 0.5, r);
    const vigAlpha = options.isLightBg
      ? Math.min(0.22, (fx.vignette - 0.25) * 0.28)
      : Math.min(0.92, fx.vignette * 0.85);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${vigAlpha.toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }
}
