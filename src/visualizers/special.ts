import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  drawCoverImageInCircle,
  drawRoundedRect,
  getBool,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';
import { formatTime } from '@/utils/format';

function makeSpecialPlugin(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  drawFn: (rc: VisualizerRenderContext) => void,
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'special',
    description,
    is3D: false,
    performanceTier: 'low',
    defaultConfig,
    controls,
    createRenderer: () => ({
      init: () => {},
      render: drawFn,
      resize: () => {},
      reset: () => {},
      dispose: () => {},
    }),
  };
}

export const SPECIAL_VISUALIZERS: VisualizationPlugin[] = [
  // 63. Vinyl Record Visualizer
  makeSpecialPlugin(
    'special-vinyl',
    'Vinyl Record Player',
    'Spinning LP turntable disc with concentric grooves, center album label, and bass halo.',
    { discScale: 0.74, rpm: 33, showSpectrum: true },
    [
      sliderControl('discScale', 'Disc Size', 0.4, 0.9, 0.02, 0.74, 'Layout'),
      sliderControl('rpm', 'Spin Speed', 0, 78, 1, 33, 'Animation', 'RPM'),
      toggleControl('showSpectrum', 'Outer Spectrum Ring', true, 'Style'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r = minDim * 0.36 * getNum(rc.config, 'discScale', 0.74) * (1 + analysis.beatIntensity * 0.03);
      const rpm = getNum(rc.config, 'rpm', 33);
      const angle = rc.reducedMotion ? 0 : rc.time * (rpm / 60) * Math.PI * 0.9;

      // Outer subtle spectrum ring
      if (getBool(rc.config, 'showSpectrum', true)) {
        const count = 72;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        for (let i = 0; i < count; i++) {
          const val = sampleBin(analysis.bins, Math.abs((i / count) * 2 - 1));
          const a = (i / count) * Math.PI * 2;
          const len = val * minDim * 0.085;
          ctx.strokeStyle = resolveColor(rc, i / count, val);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * (r + 10), cy + Math.sin(a) * (r + 10));
          ctx.lineTo(cx + Math.cos(a) * (r + 10 + len), cy + Math.sin(a) * (r + 10 + len));
          ctx.stroke();
        }
      }

      // Vinyl platter
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = '#0c0d10';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Grooves
      for (let g = 0.42; g < 0.97; g += 0.035) {
        ctx.strokeStyle = g > 0.7 && g < 0.74 ? hexToRgba('#ffffff', 0.14) : hexToRgba('#ffffff', 0.055);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, r * g, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Specular vinyl reflection wedges
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.96, -0.3, 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.96, Math.PI - 0.3, Math.PI + 0.35);
      ctx.closePath();
      ctx.fill();

      // Label / artwork
      const labelR = r * 0.38;
      if (rc.artwork) {
        drawCoverImageInCircle(ctx, rc.artwork, 0, 0, labelR);
      } else {
        ctx.fillStyle = rc.palette.primary;
        ctx.beginPath();
        ctx.arc(0, 0, labelR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.85);
      ctx.lineWidth = 2;
      ctx.stroke();

      // Center spindle hole
      ctx.fillStyle = '#111215';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Minimal tonearm
      ctx.save();
      const pivotX = cx + r * 0.98;
      const pivotY = cy - r * 0.88;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY);
      ctx.lineTo(cx + r * 0.62, cy + r * 0.16);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  ),

  // 64. Cassette Tape Visualizer
  makeSpecialPlugin(
    'special-cassette',
    'Retro Cassette Tape',
    'Analog audio cassette deck with twin spinning reels and live mini level meter.',
    { reelSpeed: 1 },
    [sliderControl('reelSpeed', 'Reel Speed', 0, 3, 0.1, 1, 'Animation')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cw = minDim * 0.82;
      const ch = cw * 0.62;
      const x = (width - cw) * 0.5;
      const y = (height - ch) * 0.5;
      const spd = getNum(rc.config, 'reelSpeed', 1);

      // Shell
      ctx.fillStyle = '#16181f';
      drawRoundedRect(ctx, x, y, cw, ch, 16);
      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.7);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(x, y, cw, ch, 16);
      ctx.stroke();

      // Label window
      ctx.fillStyle = hexToRgba(rc.palette.primary, 0.22);
      drawRoundedRect(ctx, x + cw * 0.08, y + ch * 0.12, cw * 0.84, ch * 0.54, 10);

      // Tape window
      const wx = x + cw * 0.22;
      const wy = y + ch * 0.34;
      const ww = cw * 0.56;
      const wh = ch * 0.22;
      ctx.fillStyle = '#090a0d';
      drawRoundedRect(ctx, wx, wy, ww, wh, 8);

      // Twin spinning spools
      const reelR = wh * 0.38;
      const spin = rc.reducedMotion ? 0 : rc.time * 2.2 * spd;
      const drawReel = (rx: number, ry: number) => {
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(spin);
        ctx.strokeStyle = rc.palette.text;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, reelR, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * reelR * 0.4, Math.sin(a) * reelR * 0.4);
          ctx.lineTo(Math.cos(a) * reelR * 0.95, Math.sin(a) * reelR * 0.95);
          ctx.stroke();
        }
        ctx.restore();
      };
      drawReel(wx + ww * 0.24, wy + wh * 0.5);
      drawReel(wx + ww * 0.76, wy + wh * 0.5);

      // Audio-reactive VU mini bars at label bottom
      const bars = 24;
      const bw = (cw * 0.7) / bars;
      for (let i = 0; i < bars; i++) {
        const val = sampleBin(analysis.bins, i / bars);
        const bh = Math.max(3, val * ch * 0.14);
        ctx.fillStyle = resolveColor(rc, i / bars, val);
        drawRoundedRect(ctx, x + cw * 0.15 + i * bw, y + ch * 0.86 - bh, bw * 0.72, bh, 2);
      }

      // Label text
      ctx.fillStyle = rc.palette.text;
      ctx.font = `600 ${Math.round(cw * 0.042)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText((rc.trackInfo?.title || 'SIDE A · 90').slice(0, 26), width * 0.5, y + ch * 0.25);
      ctx.textAlign = 'left';
    },
  ),

  // 65. Album Cover Pulse
  makeSpecialPlugin(
    'special-album-pulse',
    'Album Cover Pulse',
    'Framed album artwork pulsing rhythmically with concentric glowing beat shockwaves.',
    { cardScale: 0.56, showRing: true },
    [
      sliderControl('cardScale', 'Card Size', 0.35, 0.78, 0.02, 0.56, 'Layout'),
      toggleControl('showRing', 'Beat Shockwave', true, 'Animation'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.46;
      const baseSize = minDim * getNum(rc.config, 'cardScale', 0.56);
      const size = baseSize * (1 + analysis.beatIntensity * 0.065);

      if (getBool(rc.config, 'showRing', true)) {
        for (let i = 0; i < 3; i++) {
          const pad = (i + 1) * 18 + analysis.beatIntensity * 28 * (i + 1) * 0.4;
          ctx.strokeStyle = hexToRgba(resolveColor(rc, i * 0.35, analysis.rms), (0.35 - i * 0.09) * (0.5 + analysis.energy));
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.roundRect(cx - size * 0.5 - pad, cy - size * 0.5 - pad, size + pad * 2, size + pad * 2, 24 + i * 8);
          ctx.stroke();
        }
      }

      ctx.save();
      ctx.shadowColor = rc.palette.primary;
      ctx.shadowBlur = 24 + analysis.beatIntensity * 30;
      ctx.beginPath();
      ctx.roundRect(cx - size * 0.5, cy - size * 0.5, size, size, 18);
      ctx.clip();

      if (rc.artwork) {
        ctx.drawImage(rc.artwork, cx - size * 0.5, cy - size * 0.5, size, size);
      } else {
        const g = ctx.createLinearGradient(cx - size * 0.5, cy - size * 0.5, cx + size * 0.5, cy + size * 0.5);
        g.addColorStop(0, rc.palette.primary);
        g.addColorStop(1, rc.palette.secondary);
        ctx.fillStyle = g;
        ctx.fillRect(cx - size * 0.5, cy - size * 0.5, size, size);
      }
      ctx.restore();
    },
  ),

  // 66. Minimal Music Player
  makeSpecialPlugin(
    'special-minimal-player',
    'Minimal Music Player',
    'Sleek translucent player widget featuring cover badge, progress bar, and compact equalizer.',
    { barCount: 28 },
    [sliderControl('barCount', 'Mini Bars', 12, 48, 2, 28, 'Style')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cardW = Math.min(width * 0.86, 620);
      const cardH = cardW * 0.34;
      const x = (width - cardW) * 0.5;
      const y = (height - cardH) * 0.5;

      ctx.fillStyle = hexToRgba(rc.palette.background, 0.72);
      drawRoundedRect(ctx, x, y, cardW, cardH, 20);
      ctx.strokeStyle = hexToRgba(rc.palette.text, 0.14);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 20);
      ctx.stroke();

      // Square thumb
      const thumb = cardH * 0.72;
      const tx = x + cardH * 0.14;
      const ty = y + cardH * 0.14;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(tx, ty, thumb, thumb, 12);
      ctx.clip();
      if (rc.artwork) ctx.drawImage(rc.artwork, tx, ty, thumb, thumb);
      else {
        const g = ctx.createLinearGradient(tx, ty, tx + thumb, ty + thumb);
        g.addColorStop(0, rc.palette.primary);
        g.addColorStop(1, rc.palette.secondary);
        ctx.fillStyle = g;
        ctx.fillRect(tx, ty, thumb, thumb);
      }
      ctx.restore();

      const infoX = tx + thumb + 18;
      const infoW = x + cardW - infoX - 20;
      ctx.fillStyle = rc.palette.text;
      ctx.font = `600 ${Math.round(cardH * 0.13)}px "Inter", sans-serif`;
      ctx.fillText((rc.trackInfo?.title || 'Now Playing').slice(0, 26), infoX, ty + cardH * 0.18);
      ctx.fillStyle = hexToRgba(rc.palette.text, 0.65);
      ctx.font = `400 ${Math.round(cardH * 0.085)}px "Inter", sans-serif`;
      ctx.fillText((rc.trackInfo?.artist || 'Layamaya').slice(0, 28), infoX, ty + cardH * 0.31);

      // Compact equalizer bars
      const bars = Math.round(getNum(rc.config, 'barCount', 28));
      const bw = infoW / bars;
      for (let i = 0; i < bars; i++) {
        const v = sampleBin(analysis.bins, i / bars);
        const bh = Math.max(3, v * cardH * 0.22);
        ctx.fillStyle = resolveColor(rc, i / bars, v);
        drawRoundedRect(ctx, infoX + i * bw, ty + cardH * 0.62 - bh, Math.max(2, bw * 0.65), bh, 2);
      }

      // Progress track
      const dur = rc.trackInfo?.duration || 1;
      const prog = Math.max(0, Math.min(1, (rc.trackInfo?.currentTime || 0) / dur));
      ctx.fillStyle = hexToRgba(rc.palette.text, 0.15);
      drawRoundedRect(ctx, infoX, ty + thumb - 6, infoW, 4, 2);
      ctx.fillStyle = rc.palette.primary;
      drawRoundedRect(ctx, infoX, ty + thumb - 6, infoW * prog, 4, 2);
    },
  ),

  // 67. Cinematic BGM Visualizer
  makeSpecialPlugin(
    'special-cinematic-bgm',
    'Cinematic BGM Frame',
    'Widescreen letterbox aura with subtle center hairline spectrum and atmospheric light beams.',
    { barCount: 64 },
    [sliderControl('barCount', 'Spectrum Resolution', 24, 128, 4, 64, 'Style')],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cy = height * 0.56;
      const beamH = height * (0.28 + analysis.energy * 0.22);
      const beam = ctx.createRadialGradient(width * 0.5, cy, 10, width * 0.5, cy, width * 0.55);
      beam.addColorStop(0, hexToRgba(rc.palette.primary, 0.34));
      beam.addColorStop(0.55, hexToRgba(rc.palette.secondary, 0.1));
      beam.addColorStop(1, 'transparent');
      ctx.fillStyle = beam;
      ctx.fillRect(0, cy - beamH, width, beamH * 2);

      // Hairline centered spectrum
      const count = Math.round(getNum(rc.config, 'barCount', 64));
      const spanW = width * 0.72;
      const startX = (width - spanW) * 0.5;
      const slot = spanW / count;
      for (let i = 0; i < count; i++) {
        const half = Math.abs((i / count) * 2 - 1);
        const v = sampleBin(analysis.bins, half * 0.85);
        const h = Math.max(2, v * height * 0.14);
        ctx.fillStyle = hexToRgba(resolveColor(rc, half, v), 0.78);
        ctx.fillRect(startX + i * slot, cy - h, Math.max(1.5, slot * 0.48), h * 2);
      }

      // Film letterbox bars
      const barH = height * 0.08;
      ctx.fillStyle = 'rgba(0,0,0,0.88)';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    },
  ),

  // 68. Retro Music Player
  makeSpecialPlugin(
    'special-retro-player',
    'Retro Stereo Receiver',
    'Classic 80s boombox / hi-fi deck faceplate with glowing twin analog VU needles.',
    {},
    [],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const w = Math.min(width * 0.88, 660);
      const h = w * 0.46;
      const x = (width - w) * 0.5;
      const y = (height - h) * 0.5;

      ctx.fillStyle = '#18181b';
      drawRoundedRect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.65);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 14);
      ctx.stroke();

      // Twin VU analog meters
      const drawMeter = (mx: number, my: number, mw: number, mh: number, level: number, label: string) => {
        ctx.fillStyle = '#252116';
        drawRoundedRect(ctx, mx, my, mw, mh, 8);
        ctx.strokeStyle = hexToRgba('#facc15', 0.45);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(mx, my, mw, mh, 8);
        ctx.stroke();

        // Scale arc
        const pivotX = mx + mw * 0.5;
        const pivotY = my + mh * 0.92;
        const arcR = mh * 0.72;
        ctx.strokeStyle = hexToRgba('#fef08a', 0.5);
        ctx.beginPath();
        ctx.arc(pivotX, pivotY, arcR, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();

        const needleA = Math.PI * 1.18 + Math.min(1, level * 1.2) * (Math.PI * 0.64);
        ctx.strokeStyle = level > 0.7 ? '#ef4444' : '#facc15';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pivotX, pivotY);
        ctx.lineTo(pivotX + Math.cos(needleA) * arcR * 1.05, pivotY + Math.sin(needleA) * arcR * 1.05);
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = `600 ${Math.round(mh * 0.14)}px "JetBrains Mono", monospace`;
        ctx.fillText(label, mx + 10, my + mh - 10);
      };

      const lLevel = analysis.rms * (1 - analysis.stereoBalance * 0.4);
      const rLevel = analysis.rms * (1 + analysis.stereoBalance * 0.4);
      drawMeter(x + w * 0.06, y + h * 0.16, w * 0.4, h * 0.44, lLevel, 'VU L');
      drawMeter(x + w * 0.54, y + h * 0.16, w * 0.4, h * 0.44, rLevel, 'VU R');

      // Time LCD strip
      ctx.fillStyle = '#090b0f';
      drawRoundedRect(ctx, x + w * 0.06, y + h * 0.7, w * 0.88, h * 0.18, 6);
      ctx.fillStyle = rc.palette.secondary;
      ctx.font = `600 ${Math.round(h * 0.09)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      const tc = `${formatTime(rc.trackInfo?.currentTime || 0)} / ${formatTime(rc.trackInfo?.duration || 0)}`;
      ctx.fillText(tc, width * 0.5, y + h * 0.82);
      ctx.textAlign = 'left';
    },
  ),

  // 69. Devotional Mandala Visualizer
  makeSpecialPlugin(
    'special-devotional-mandala',
    'Devotional Golden Mandala',
    'Sacred temple lotus geometry with warm radiant rays suited for devotional & classical tracks.',
    { petals: 16, rotationSpeed: 0.08 },
    [
      sliderControl('petals', 'Lotus Petals', 8, 24, 2, 16, 'Style'),
      sliderControl('rotationSpeed', 'Rotation Speed', -0.5, 0.5, 0.02, 0.08, 'Animation'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const petals = Math.round(getNum(rc.config, 'petals', 16));
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.08);
      const outerR = minDim * (0.36 + analysis.beatIntensity * 0.04);

      // Warm aura
      const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, outerR * 1.25);
      aura.addColorStop(0, hexToRgba(rc.palette.secondary, 0.42));
      aura.addColorStop(0.55, hexToRgba(rc.palette.primary, 0.16));
      aura.addColorStop(1, 'transparent');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 1.25, 0, Math.PI * 2);
      ctx.fill();

      // Sunburst rays
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      for (let i = 0; i < petals * 2; i++) {
        const a = (i / (petals * 2)) * Math.PI * 2;
        const val = sampleBin(analysis.bins, (i % petals) / petals);
        ctx.strokeStyle = hexToRgba(resolveColor(rc, i / (petals * 2), val), 0.35 + val * 0.5);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * outerR * 0.5, Math.sin(a) * outerR * 0.5);
        ctx.lineTo(Math.cos(a) * (outerR * (0.88 + val * 0.25)), Math.sin(a) * (outerR * (0.88 + val * 0.25)));
        ctx.stroke();
      }

      // Outer lotus tier
      for (let tier = 0; tier < 2; tier++) {
        const tr = outerR * (tier === 0 ? 0.85 : 0.56);
        const energy = tier === 0 ? analysis.bands.bass : analysis.bands.mid;
        ctx.rotate(tier === 1 ? Math.PI / petals : 0);
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(tr * 0.25, 0);
          ctx.bezierCurveTo(tr * 0.55, -tr * 0.22, tr * 0.8, -tr * 0.14, tr + energy * 16, 0);
          ctx.bezierCurveTo(tr * 0.8, tr * 0.14, tr * 0.55, tr * 0.22, tr * 0.25, 0);
          ctx.fillStyle = hexToRgba(tier === 0 ? rc.palette.primary : rc.palette.secondary, 0.2 + energy * 0.24);
          ctx.fill();
          ctx.strokeStyle = resolveColor(rc, tier * 0.4 + i / petals, energy);
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();

      // Center jewel or artwork
      const innerR = minDim * 0.11;
      if (rc.artwork) drawCoverImageInCircle(ctx, rc.artwork, cx, cy, innerR);
      else {
        ctx.fillStyle = rc.palette.secondary;
        ctx.beginPath();
        ctx.arc(cx, cy, innerR * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  ),

  // 70. Lo-fi Music Visualizer
  makeSpecialPlugin(
    'special-lofi',
    'Lo-fi Dusk Window',
    'Cozy warm dusk skyline with drifting rain streaks and gentle low-energy waveform.',
    {},
    [],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const horizon = height * 0.62;

      // Soft warm moon
      const moonX = width * 0.72;
      const moonY = height * 0.28;
      const moonR = Math.min(width, height) * 0.095 * (1 + analysis.beatIntensity * 0.05);
      const mg = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, moonR * 2.2);
      mg.addColorStop(0, hexToRgba(rc.palette.text, 0.85));
      mg.addColorStop(0.42, hexToRgba(rc.palette.primary, 0.36));
      mg.addColorStop(1, 'transparent');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Distant silhouetted hills
      ctx.fillStyle = hexToRgba('#0e0b14', 0.92);
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const y = horizon - Math.sin(t * Math.PI * 2.3 + 0.5) * height * 0.08 - Math.cos(t * 7) * 14;
        ctx.lineTo(t * width, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();

      // Gentle falling rain streaks
      ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.22);
      ctx.lineWidth = 1;
      for (let i = 0; i < 42; i++) {
        const rx = ((i * 73.1 + rc.time * 40) % (width + 60)) - 30;
        const ry = ((i * 127.7 + rc.time * (220 + analysis.energy * 120)) % (height + 40)) - 20;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 20);
        ctx.stroke();
      }

      // Cozy calm sine wave along lower third
      const wy = height * 0.78;
      ctx.strokeStyle = resolveColor(rc, 0.3, analysis.rms);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = i / 96;
        const v = sampleBin(analysis.bins, t * 0.65);
        const y = wy + Math.sin(t * Math.PI * 4 + rc.time * 2) * v * height * 0.085;
        if (i === 0) ctx.moveTo(t * width, y);
        else ctx.lineTo(t * width, y);
      }
      ctx.stroke();
    },
  ),

  // 86. Holographic CD Disc Player
  makeSpecialPlugin(
    'special-cd-disc',
    'Holographic CD Disc',
    'Spinning iridescent optical compact disc flashing rainbow sheen across radial mini spectrum bars.',
    { discScale: 0.72, rpm: 40 },
    [
      sliderControl('discScale', 'Disc Size', 0.4, 0.9, 0.02, 0.72, 'Layout'),
      sliderControl('rpm', 'Spin Speed', 0, 90, 2, 40, 'Animation', 'RPM'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.48;
      const r = minDim * 0.34 * getNum(rc.config, 'discScale', 0.72) * (1 + analysis.beatIntensity * 0.035);
      const rot = rc.reducedMotion ? 0 : rc.time * (getNum(rc.config, 'rpm', 40) / 60) * Math.PI * 1.1;

      const count = 64;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const val = sampleBin(analysis.bins, Math.abs((i / count) * 2 - 1));
        const a = (i / count) * Math.PI * 2;
        ctx.strokeStyle = resolveColor(rc, i / count, val);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r + 8), cy + Math.sin(a) * (r + 8));
        ctx.lineTo(cx + Math.cos(a) * (r + 10 + val * minDim * 0.075), cy + Math.sin(a) * (r + 10 + val * minDim * 0.075));
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      const body = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      body.addColorStop(0, '#cbd5e1');
      body.addColorStop(0.55, '#e2e8f0');
      body.addColorStop(1, '#94a3b8');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      const hues = [rc.palette.primary, rc.palette.secondary, rc.palette.accent, '#ffffff'];
      for (let i = 0; i < 4; i++) {
        const a0 = i * (Math.PI * 0.5);
        ctx.fillStyle = hexToRgba(hues[i], 0.36);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r * 0.98, a0, a0 + 0.55);
        ctx.closePath();
        ctx.fill();
      }

      if (rc.artwork) {
        drawCoverImageInCircle(ctx, rc.artwork, 0, 0, r * 0.48);
      }

      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rc.palette.background || '#050507';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  ),
];
