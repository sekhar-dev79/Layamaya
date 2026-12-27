import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  drawRoundedRect,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
} from './shared/helpers';

const COLOR_BEAT_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('dimLevel', 'Idle Dim Floor', 0.05, 0.5, 0.05, 0.14, 'Color'),
  sliderControl('flashBoost', 'Beat Brightness', 0.4, 1.8, 0.05, 1.15, 'Animation'),
  sliderControl('speed', 'Color Shift Speed', 0, 2, 0.05, 0.45, 'Animation'),
];

function makeColorPlugin(
  id: string,
  name: string,
  description: string,
  render: (rc: VisualizerRenderContext) => void,
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'particles',
    description,
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { dimLevel: 0.14, flashBoost: 1.15, speed: 0.45 },
    controls: COLOR_BEAT_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render,
    }),
  };
}

/**
 * Beat-synced Color Brightness & Light-Wash Visualizers:
 * Smoothly transition from dim moody velvet shadows between beats
 * to vivid luminous glowing color peaks right on every single beat.
 */
export const COLOR_BEAT_VISUALIZERS: VisualizationPlugin[] = [
  // 109. Beat Color Aura Field
  makeColorPlugin(
    'color-beat-aura',
    'Beat Color Aura Field',
    'Full-frame multi-zone luminous aura lamps dimming deeply between beats and flaring vividly bright on every kick, snare & note.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const beat = analysis.beatIntensity;

      const zones = [
        { x: 0.25, y: 0.34, energy: Math.max(analysis.bands.bass, beat * 0.9), colorT: 0.0 },
        { x: 0.75, y: 0.36, energy: Math.max(analysis.bands.treble, beat * 0.7), colorT: 0.52 },
        { x: 0.5, y: 0.66, energy: Math.max(analysis.bands.mid, beat), colorT: 0.82 },
      ];
      for (const z of zones) {
        const bright = Math.min(1, dim + z.energy * boost * 0.88);
        const r = Math.hypot(width, height) * (0.28 + z.energy * 0.28);
        const col = resolveColor(rc, z.colorT, bright);
        const g = ctx.createRadialGradient(z.x * width, z.y * height, 0, z.x * width, z.y * height, r);
        g.addColorStop(0, hexToRgba('#ffffff', bright * 0.36));
        g.addColorStop(0.28, hexToRgba(col, bright * 0.85));
        g.addColorStop(0.7, hexToRgba(col, bright * 0.24));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
    },
  ),

  // 110. Concert Light Wash
  makeColorPlugin(
    'color-stage-strobe-wash',
    'Concert Light Wash',
    'Sweeping stage spotlight washes that dim gracefully between beats and flare bright across the venue on every single beat.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const speed = getNum(rc.config, 'speed', 0.45);
      const beat = analysis.beatIntensity;
      const lamps = 5;

      for (let i = 0; i < lamps; i++) {
        const t = i / (lamps - 1);
        const band = i === 0 || i === 4 ? analysis.bands.bass : i === 2 ? analysis.bands.mid : analysis.bands.treble;
        const bright = Math.min(1, dim + Math.max(band, beat * 0.85) * boost * 0.82);
        const ox = width * (0.1 + t * 0.8);
        const sway = Math.sin(rc.time * (0.9 + speed) + i * 1.4) * width * 0.22;
        const col = resolveColor(rc, t, bright);
        const g = ctx.createLinearGradient(ox, 0, ox + sway, height);
        g.addColorStop(0, hexToRgba('#ffffff', bright * 0.55));
        g.addColorStop(0.25, hexToRgba(col, bright * 0.72));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(ox - width * 0.03, 0);
        ctx.lineTo(ox + width * 0.03, 0);
        ctx.lineTo(ox + sway + width * 0.18, height);
        ctx.lineTo(ox + sway - width * 0.18, height);
        ctx.closePath();
        ctx.fill();
      }
    },
  ),

  // 111. Lightwall Spectrum Panels
  makeColorPlugin(
    'color-spectrum-panels',
    'Lightwall Spectrum Panels',
    'Frosted architectural light panels fading smoothly from dark shadow to bright incandescent glow matching every frequency beat.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const cols = 8;
      const rows = 5;
      const pad = 8;
      const cw = (width - pad * (cols + 1)) / cols;
      const ch = (height - pad * (rows + 1)) / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const t = (c / (cols - 1)) * 0.7 + (r / (rows - 1)) * 0.3;
          const v = sampleBin(analysis.bins, t);
          const bright = Math.min(1, dim + v * boost * 0.8 + analysis.beatIntensity * 0.25);
          const x = pad + c * (cw + pad);
          const y = pad + r * (ch + pad);
          const col = resolveColor(rc, t, bright);
          ctx.fillStyle = hexToRgba(col, bright * 0.88);
          drawRoundedRect(ctx, x, y, cw, ch, 10);
          if (bright > 0.55) {
            ctx.fillStyle = hexToRgba('#ffffff', (bright - 0.55) * 0.55);
            drawRoundedRect(ctx, x + 6, y + 6, cw - 12, ch - 12, 8);
          }
        }
      }
    },
  ),

  // 112. Neon Color Halo Lamps
  makeColorPlugin(
    'color-breathing-rings',
    'Neon Color Halo Lamps',
    'Layered radial halo rings dimming softly between beats and lighting intensely outward from sub-bass to treble.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(width, height) * 0.48;
      const bands = [
        analysis.bands.subBass,
        analysis.bands.bass,
        analysis.bands.lowMid,
        analysis.bands.mid,
        analysis.bands.upperMid,
        analysis.bands.presence,
        analysis.bands.treble,
      ];

      for (let i = bands.length - 1; i >= 0; i--) {
        const bright = Math.min(1, dim + Math.max(bands[i], analysis.beatIntensity * 0.55) * boost * 0.85);
        const r = maxR * (0.2 + (i / (bands.length - 1)) * 0.8) * (1 + analysis.beatIntensity * 0.06);
        const col = resolveColor(rc, i / (bands.length - 1), bright);
        ctx.strokeStyle = hexToRgba(col, bright * 0.35);
        ctx.lineWidth = Math.max(8, maxR * 0.08);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(bright > 0.65 ? '#ffffff' : col, bright * 0.92);
        ctx.lineWidth = Math.max(2, maxR * 0.018);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
  ),

  // 113. Prism Beat Kaleidoscope
  makeColorPlugin(
    'color-prism-kaleidoscope',
    'Prism Beat Kaleidoscope',
    'Symmetrical jewel-toned stained glass facets rotating slowly while brightening and dimming in vivid harmony on every beat.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const speed = getNum(rc.config, 'speed', 0.45);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.hypot(width, height) * 0.52;
      const facets = 12;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rc.reducedMotion ? 0 : rc.time * 0.18 * speed);
      for (let i = 0; i < facets; i++) {
        const t = i / facets;
        const v = sampleBin(analysis.bins, t);
        const bright = Math.min(1, dim + Math.max(v, analysis.beatIntensity * 0.7) * boost * 0.82);
        const a0 = t * Math.PI * 2;
        const a1 = ((i + 1) / facets) * Math.PI * 2;
        const col = resolveColor(rc, t, bright);
        ctx.fillStyle = hexToRgba(col, bright * 0.62);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, maxR * (0.65 + v * 0.35), a0, a1);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexToRgba('#ffffff', bright * 0.48);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    },
  ),

  // 114. Beat Mood Color Horizon
  makeColorPlugin(
    'color-mood-horizon',
    'Beat Mood Color Horizon',
    'Layered cinematic color-grading bands fading from deep moody dark to bright radiant glow synchronized to every single beat.',
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const dim = getNum(rc.config, 'dimLevel', 0.14);
      const boost = getNum(rc.config, 'flashBoost', 1.15);
      const beat = analysis.beatIntensity;
      const bands = 6;
      const bandH = height / bands;

      for (let i = 0; i < bands; i++) {
        const t = i / (bands - 1);
        const v = sampleBin(analysis.bins, t);
        const bright = Math.min(1, dim + Math.max(v * 0.85, beat * 0.82) * boost * 0.8);
        const col = resolveColor(rc, t, bright);
        const y = i * bandH;
        const g = ctx.createLinearGradient(0, y, 0, y + bandH * 1.4);
        g.addColorStop(0, hexToRgba(col, bright * 0.18));
        g.addColorStop(0.5, hexToRgba(col, bright * 0.85));
        g.addColorStop(1, hexToRgba(col, bright * 0.18));
        ctx.fillStyle = g;
        ctx.fillRect(0, y, width, bandH * 1.4);
      }

      // Bright horizon flash line on beats
      const hY = height * 0.52;
      const hg = ctx.createLinearGradient(0, hY - 30, 0, hY + 30);
      hg.addColorStop(0, 'transparent');
      hg.addColorStop(0.5, hexToRgba('#ffffff', Math.min(0.85, dim * 0.3 + beat * 0.78)));
      hg.addColorStop(1, 'transparent');
      ctx.fillStyle = hg;
      ctx.fillRect(0, hY - 30, width, 60);
    },
  ),
];
