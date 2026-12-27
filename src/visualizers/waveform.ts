import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  createLinearGradientFromContext,
  getBool,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';

const COMMON_WAVE_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('amplitude', 'Wave Amplitude', 0.08, 0.5, 0.01, 0.28, 'Style'),
  sliderControl('lineWidth', 'Line Thickness', 1, 10, 0.5, 3, 'Style', 'px'),
  sliderControl('layers', 'Layer Count', 1, 7, 1, 3, 'Style'),
  toggleControl('fill', 'Fill Area', true, 'Style'),
];

function makeWavePlugin(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  drawFn: (rc: VisualizerRenderContext) => void,
  performanceTier: 'low' | 'medium' | 'high' = 'low',
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'waveform',
    description,
    is3D: false,
    performanceTier,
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

export const WAVEFORM_VISUALIZERS: VisualizationPlugin[] = [
  // 25. Classic Waveform
  makeWavePlugin(
    'wave-classic',
    'Classic Waveform',
    'Crisp real-time time-domain waveform line across the full frame width.',
    { amplitude: 0.34, lineWidth: 3, fill: false },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const wf = analysis.waveform;
      const amp = getNum(rc.config, 'amplitude', 0.34) * height;
      const lineW = getNum(rc.config, 'lineWidth', 3);
      const fill = getBool(rc.config, 'fill', false);
      const cy = height * 0.5;

      ctx.beginPath();
      for (let i = 0; i < wf.length; i++) {
        const x = (i / (wf.length - 1)) * width;
        const y = cy + wf[i] * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = createLinearGradientFromContext(rc, 0, cy, width, cy);
      ctx.lineWidth = lineW;
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (fill) {
        ctx.lineTo(width, cy);
        ctx.lineTo(0, cy);
        ctx.closePath();
        ctx.save();
        ctx.globalAlpha *= 0.22;
        ctx.fillStyle = createLinearGradientFromContext(rc, 0, cy - amp, 0, cy + amp);
        ctx.fill();
        ctx.restore();
      }
    },
  ),

  // 26. Mirrored Waveform
  makeWavePlugin(
    'wave-mirrored',
    'Mirrored Waveform',
    'Symmetric top-and-bottom filled audio envelope resembling a studio mastering scope.',
    { amplitude: 0.32, lineWidth: 2, fill: true },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const bins = analysis.bins;
      const amp = getNum(rc.config, 'amplitude', 0.32) * height;
      const lineW = getNum(rc.config, 'lineWidth', 2);
      const cy = height * 0.5;
      const pts = 96;

      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const x = (i / (pts - 1)) * width;
        const val = sampleBin(bins, Math.abs((i / (pts - 1)) * 2 - 1));
        const y = cy - Math.max(2, val * amp);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = pts - 1; i >= 0; i--) {
        const x = (i / (pts - 1)) * width;
        const val = sampleBin(bins, Math.abs((i / (pts - 1)) * 2 - 1));
        ctx.lineTo(x, cy + Math.max(2, val * amp));
      }
      ctx.closePath();
      const grad = createLinearGradientFromContext(rc, 0, cy, width, cy);
      ctx.save();
      ctx.globalAlpha *= 0.45;
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = grad;
      ctx.lineWidth = lineW;
      ctx.stroke();
    },
  ),

  // 27. Smooth Sine-Style Waveform
  makeWavePlugin(
    'wave-smooth-sine',
    'Smooth Sine Waveform',
    'Silky harmonic sine wave modulated cleanly by bass, midrange, and treble energy.',
    { amplitude: 0.24, lineWidth: 3.5, layers: 4 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const layers = Math.round(getNum(rc.config, 'layers', 4));
      const amp = getNum(rc.config, 'amplitude', 0.24) * height;
      const lineW = getNum(rc.config, 'lineWidth', 3.5);
      const cy = height * 0.5;
      const steps = 140;

      for (let l = 0; l < layers; l++) {
        const energy = l === 0 ? analysis.bands.bass : l === 1 ? analysis.bands.mid : analysis.bands.treble;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = t * width;
          const env = Math.sin(t * Math.PI);
          const y =
            cy +
            Math.sin(t * Math.PI * (2.5 + l * 1.1) + rc.time * (2.2 + l * 0.7)) *
              env *
              amp *
              (0.28 + energy * 1.05);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexToRgba(resolveColor(rc, l / Math.max(1, layers - 1), energy), 0.85 - l * 0.14);
        ctx.lineWidth = Math.max(1.2, lineW - l * 0.5);
        ctx.stroke();
      }
    },
  ),

  // 28. Neon Waveform
  makeWavePlugin(
    'wave-neon',
    'Neon Waveform',
    'High-contrast glowing oscilloscope filament with bright incandescent center stroke.',
    { amplitude: 0.3, lineWidth: 3.5 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const wf = analysis.waveform;
      const amp = getNum(rc.config, 'amplitude', 0.3) * height;
      const lineW = getNum(rc.config, 'lineWidth', 3.5);
      const cy = height * 0.5;
      const col = resolveColor(rc, 0.3, analysis.rms);

      const drawPath = () => {
        ctx.beginPath();
        for (let i = 0; i < wf.length; i += 2) {
          const x = (i / (wf.length - 1)) * width;
          const y = cy + wf[i] * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      drawPath();
      ctx.strokeStyle = hexToRgba(col, 0.22 + analysis.beatIntensity * 0.16);
      ctx.lineWidth = lineW * 3.8;
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = lineW * 1.5;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, lineW * 0.5);
      ctx.stroke();
      ctx.restore();
    },
    'medium',
  ),

  // 29. Multi-Layer Waveform
  makeWavePlugin(
    'wave-multi-layer',
    'Multi-Layer Stacked Waves',
    'Depth-stacked translucent acoustic waves shifting through the active color palette.',
    { amplitude: 0.22, layers: 5, lineWidth: 2, fill: true },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const layers = Math.round(getNum(rc.config, 'layers', 5));
      const amp = getNum(rc.config, 'amplitude', 0.22) * height;
      const fill = getBool(rc.config, 'fill', true);
      const lineW = getNum(rc.config, 'lineWidth', 2);
      const baseSpan = height * 0.55;
      const steps = 84;

      for (let l = 0; l < layers; l++) {
        const lt = l / Math.max(1, layers - 1);
        const baselineY = height * 0.35 + lt * baseSpan * 0.65;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const v = sampleBin(analysis.bins, clamp01(t * 0.8 + lt * 0.2));
          const x = t * width;
          const y = baselineY - v * amp * (1 - lt * 0.25) - Math.sin(t * 10 + rc.time * (1.8 + lt)) * 6;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const col = resolveColor(rc, lt, analysis.rms);
        ctx.strokeStyle = col;
        ctx.lineWidth = lineW;
        ctx.stroke();
        if (fill) {
          ctx.lineTo(width, height);
          ctx.lineTo(0, height);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(col, 0.16);
          ctx.fill();
        }
      }
    },
  ),

  // 30. Ribbon Waveform
  makeWavePlugin(
    'wave-ribbon',
    'Silk Ribbon Waveform',
    'Flowing twisting silk ribbon shaped between mirrored phase-shifted audio curves.',
    { amplitude: 0.24, lineWidth: 1.5 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const amp = getNum(rc.config, 'amplitude', 0.24) * height;
      const cy = height * 0.5;
      const count = 90;

      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const x = t * width;
        const binVal = sampleBin(analysis.bins, Math.abs(t * 2 - 1));
        const waveA = Math.sin(t * Math.PI * 5 + rc.time * 2.4) * (0.25 + binVal * 0.9) * amp;
        const waveB = Math.sin(t * Math.PI * 5 + rc.time * 2.4 + 1.15) * (0.25 + binVal * 0.9) * amp;
        ctx.strokeStyle = hexToRgba(resolveColor(rc, t, binVal), 0.72);
        ctx.lineWidth = Math.max(1.5, getNum(rc.config, 'lineWidth', 1.5));
        ctx.beginPath();
        ctx.moveTo(x, cy + waveA);
        ctx.lineTo(x, cy + waveB);
        ctx.stroke();
      }
    },
  ),

  // 31. Stereo Waveform
  makeWavePlugin(
    'wave-stereo',
    'Stereo L/R Waveform',
    'Independent upper Left and lower Right channel waveforms reflecting stereo panning.',
    { amplitude: 0.2, lineWidth: 2.5 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const amp = getNum(rc.config, 'amplitude', 0.2) * height;
      const lineW = getNum(rc.config, 'lineWidth', 2.5);
      const yL = height * 0.34;
      const yR = height * 0.66;

      const drawTrack = (samples: Float32Array, cy: number, color: string, label: string) => {
        ctx.strokeStyle = hexToRgba(color, 0.2);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(width, cy);
        ctx.stroke();

        ctx.strokeStyle = color;
        ctx.lineWidth = lineW;
        ctx.beginPath();
        for (let i = 0; i < samples.length; i++) {
          const x = (i / (samples.length - 1)) * width;
          const y = cy + samples[i] * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.fillStyle = hexToRgba(rc.palette.text, 0.55);
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(label, 14, cy - amp * 0.55 - 8);
      };

      drawTrack(analysis.waveformLeft, yL, rc.palette.primary, 'L');
      drawTrack(analysis.waveformRight, yR, rc.palette.secondary, 'R');
    },
  ),

  // 32. Oscilloscope
  makeWavePlugin(
    'wave-oscilloscope',
    'Studio Oscilloscope',
    'Precision phosphor oscilloscope display with calibrated reticle grid and trigger lock.',
    { amplitude: 0.34, lineWidth: 2.5 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cy = height * 0.5;
      const amp = getNum(rc.config, 'amplitude', 0.34) * height;
      const lineW = getNum(rc.config, 'lineWidth', 2.5);

      // Subtle CRT reticle grid
      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.14);
      ctx.lineWidth = 1;
      for (let gx = 1; gx < 10; gx++) {
        ctx.beginPath();
        ctx.moveTo((gx / 10) * width, 0);
        ctx.lineTo((gx / 10) * width, height);
        ctx.stroke();
      }
      for (let gy = 1; gy < 8; gy++) {
        ctx.beginPath();
        ctx.moveTo(0, (gy / 8) * height);
        ctx.lineTo(width, (gy / 8) * height);
        ctx.stroke();
      }

      // Zero-crossing trigger index for steady scope trace
      const wf = analysis.waveform;
      let start = 0;
      for (let i = 1; i < wf.length / 2; i++) {
        if (wf[i - 1] <= 0 && wf[i] > 0) {
          start = i;
          break;
        }
      }

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const span = Math.floor(wf.length * 0.5);
      for (let i = 0; i < span; i++) {
        const x = (i / (span - 1)) * width;
        const y = cy + wf[start + i] * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = hexToRgba(rc.palette.accent, 0.25);
      ctx.lineWidth = lineW * 3.2;
      ctx.stroke();
      ctx.strokeStyle = resolveColor(rc, 0.5, analysis.rms);
      ctx.lineWidth = lineW;
      ctx.stroke();
      ctx.restore();
    },
  ),

  // 33. Lissajous Stereo Pattern
  makeWavePlugin(
    'wave-lissajous',
    'Lissajous Stereo Scope',
    'X-Y stereo phase vectorscope plotting Left vs Right channels in glowing harmonic curves.',
    { amplitude: 0.38, lineWidth: 2 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r = getNum(rc.config, 'amplitude', 0.38) * Math.min(width, height);
      const l = analysis.waveformLeft;
      const ri = analysis.waveformRight;

      ctx.strokeStyle = hexToRgba(rc.palette.text, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < l.length; i++) {
        // Rotate 45 deg for standard stereo M/S orientation
        const x = cx + (l[i] - ri[i]) * r * 0.72;
        const y = cy - (l[i] + ri[i]) * r * 0.72;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.28);
      ctx.lineWidth = getNum(rc.config, 'lineWidth', 2) * 3.2;
      ctx.stroke();
      ctx.strokeStyle = resolveColor(rc, 0.4, analysis.energy);
      ctx.lineWidth = getNum(rc.config, 'lineWidth', 2);
      ctx.stroke();
      ctx.restore();
    },
  ),

  // 34. Frequency Mountain Landscape
  makeWavePlugin(
    'wave-mountain-landscape',
    'Frequency Mountain Landscape',
    'Layered Joy-Division-inspired topographic frequency ridges marching toward the viewer.',
    { amplitude: 0.16, layers: 7, lineWidth: 2 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const ridges = Math.round(getNum(rc.config, 'layers', 7));
      const amp = getNum(rc.config, 'amplitude', 0.16) * height;
      const lineW = getNum(rc.config, 'lineWidth', 2);
      const pts = 72;

      for (let r = 0; r < ridges; r++) {
        const depth = r / Math.max(1, ridges - 1);
        const baseY = height * (0.3 + depth * 0.56);
        const scale = 0.55 + depth * 0.6;
        const col = resolveColor(rc, depth, analysis.rms);

        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let i = 0; i < pts; i++) {
          const t = i / (pts - 1);
          const centerEnv = Math.pow(Math.sin(t * Math.PI), 1.4);
          const v = sampleBin(analysis.bins, Math.abs(t * 2 - 1) * 0.85 + depth * 0.1);
          const jitter = Math.sin(t * 18 + r * 2.1 + rc.time * 0.8) * 0.08;
          const y = baseY - (v * 0.95 + jitter) * amp * centerEnv * scale;
          ctx.lineTo(t * width, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();

        ctx.fillStyle = hexToRgba(rc.palette.background, 0.88);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(col, 0.45 + depth * 0.55);
        ctx.lineWidth = lineW * (0.7 + depth * 0.5);
        ctx.stroke();
      }
    },
  ),

  // 79. Symmetric DNA Helix Wave
  makeWavePlugin(
    'wave-dual-ribbon',
    'DNA Helix Waveform',
    'Intertwining audio-reactive twin double-helix strands linked by shimmering frequency rungs.',
    { amplitude: 0.24, lineWidth: 2.5 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const amp = getNum(rc.config, 'amplitude', 0.24) * height;
      const lineW = getNum(rc.config, 'lineWidth', 2.5);
      const cy = height * 0.5;
      const rungs = 40;

      for (let i = 0; i < rungs; i++) {
        const t = i / (rungs - 1);
        const x = width * (0.04 + t * 0.92);
        const v = sampleBin(analysis.bins, Math.abs(t * 2 - 1));
        const phase = t * Math.PI * 4 + rc.time * 2.4;
        const y1 = cy + Math.sin(phase) * amp * (0.35 + v * 0.8);
        const y2 = cy + Math.sin(phase + Math.PI) * amp * (0.35 + v * 0.8);

        ctx.strokeStyle = hexToRgba(resolveColor(rc, t, v), 0.38 + v * 0.5);
        ctx.lineWidth = Math.max(1.2, lineW * 0.7);
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, y2);
        ctx.stroke();

        ctx.fillStyle = rc.palette.primary;
        ctx.beginPath();
        ctx.arc(x, y1, 3 + v * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rc.palette.secondary;
        ctx.beginPath();
        ctx.arc(x, y2, 3 + v * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  ),

  // 80. Mirror Horizon Pulse
  makeWavePlugin(
    'wave-filled-horizon',
    'Mirror Horizon Pulse',
    'Soft glowing filled acoustic mountain reflected symmetrically across a calm glass horizon.',
    { amplitude: 0.28, lineWidth: 2 },
    COMMON_WAVE_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const amp = getNum(rc.config, 'amplitude', 0.28) * height;
      const cy = height * 0.52;
      const pts = 88;
      const drawHalf = (sign: 1 | -1, alpha: number) => {
        ctx.beginPath();
        ctx.moveTo(0, cy);
        for (let i = 0; i < pts; i++) {
          const t = i / (pts - 1);
          const env = Math.sin(t * Math.PI);
          const v = sampleBin(analysis.bins, Math.abs(t * 2 - 1) * 0.85);
          ctx.lineTo(t * width, cy + sign * (4 + v * amp * env));
        }
        ctx.lineTo(width, cy);
        ctx.closePath();
        const g = createLinearGradientFromContext(rc, 0, cy, width, cy);
        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = g;
        ctx.lineWidth = sign === -1 ? getNum(rc.config, 'lineWidth', 2) : 1;
        ctx.stroke();
      };
      drawHalf(-1, 0.72);
      drawHalf(1, 0.3);
      ctx.fillStyle = hexToRgba('#ffffff', 0.5);
      ctx.fillRect(0, cy - 0.75, width, 1.5);
    },
  ),
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
