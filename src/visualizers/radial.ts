import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  createRadialGradientFromContext,
  drawCoverImageInCircle,
  getBool,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';

const COMMON_RADIAL_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('radius', 'Inner Radius', 0.1, 0.42, 0.01, 0.24, 'Layout'),
  sliderControl('barLength', 'Response Length', 0.06, 0.45, 0.01, 0.22, 'Style'),
  sliderControl('count', 'Element Count', 24, 180, 2, 96, 'Style'),
  sliderControl('thickness', 'Thickness', 1, 12, 0.5, 3.5, 'Style', 'px'),
  sliderControl('rotationSpeed', 'Rotation Speed', -2, 2, 0.05, 0.18, 'Animation'),
  toggleControl('showArtwork', 'Center Artwork', true, 'Layout'),
];

function makeRadialPlugin(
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
    category: 'radial',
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

function drawCenterArt(rc: VisualizerRenderContext, cx: number, cy: number, r: number): void {
  if (!getBool(rc.config, 'showArtwork', true)) return;
  const beatScale = 1 + rc.analysis.beatIntensity * 0.055;
  const artR = r * beatScale;
  if (rc.artwork) {
    drawCoverImageInCircle(rc.ctx, rc.artwork, cx, cy, artR);
  } else {
    const grad = rc.ctx.createRadialGradient(cx - artR * 0.25, cy - artR * 0.25, artR * 0.05, cx, cy, artR);
    grad.addColorStop(0, hexToRgba(rc.palette.primary, 0.42));
    grad.addColorStop(1, hexToRgba(rc.palette.background, 0.92));
    rc.ctx.fillStyle = grad;
    rc.ctx.beginPath();
    rc.ctx.arc(cx, cy, artR, 0, Math.PI * 2);
    rc.ctx.fill();
  }
  rc.ctx.strokeStyle = hexToRgba(rc.palette.accent, 0.65);
  rc.ctx.lineWidth = 2;
  rc.ctx.beginPath();
  rc.ctx.arc(cx, cy, artR, 0, Math.PI * 2);
  rc.ctx.stroke();
}

export const RADIAL_VISUALIZERS: VisualizationPlugin[] = [
  // 13. Circular Frequency Spectrum
  makeRadialPlugin(
    'radial-circular-spectrum',
    'Circular Frequency Spectrum',
    'Symmetrical full-circle spectrum bars wrapping cleanly around optional center artwork.',
    { radius: 0.25, barLength: 0.22, count: 96, thickness: 3.5, rotationSpeed: 0.14, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const pulse = 1 + analysis.beatIntensity * 0.06;
      const innerR = getNum(rc.config, 'radius', 0.25) * minDim * pulse;
      const maxLen = getNum(rc.config, 'barLength', 0.22) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 96));
      const thickness = getNum(rc.config, 'thickness', 3.5);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.14);

      drawCenterArt(rc, cx, cy, innerR * 0.92);

      ctx.lineCap = 'round';
      ctx.lineWidth = thickness;
      for (let i = 0; i < count; i++) {
        // Mirror around vertical axis so top/bottom look balanced
        const half = Math.abs((i / count) * 2 - 1);
        const val = sampleBin(analysis.bins, half * 0.9);
        const angle = (i / count) * Math.PI * 2 - Math.PI * 0.5 + rot;
        const len = Math.max(4, val * maxLen);
        const x1 = cx + Math.cos(angle) * innerR;
        const y1 = cy + Math.sin(angle) * innerR;
        const x2 = cx + Math.cos(angle) * (innerR + len);
        const y2 = cy + Math.sin(angle) * (innerR + len);

        ctx.strokeStyle = resolveColor(rc, i / count, val);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    },
  ),

  // 14. Radial Outward Bars
  makeRadialPlugin(
    'radial-outward',
    'Radial Outward Sunburst',
    'Wide tapered sunburst rays flaring outward from the central core on high-energy beats.',
    { radius: 0.18, barLength: 0.28, count: 64, thickness: 4, rotationSpeed: 0.25, showArtwork: false },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.18) * minDim;
      const maxLen = getNum(rc.config, 'barLength', 0.28) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 64));
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.25);
      const step = (Math.PI * 2) / count;

      for (let i = 0; i < count; i++) {
        const val = sampleBin(analysis.bins, (i / count) % 0.85);
        const r1 = r0 + Math.max(8, val * maxLen);
        const a0 = i * step + rot;
        const a1 = a0 + step * 0.62;
        ctx.fillStyle = resolveColor(rc, i / count, val);
        ctx.beginPath();
        ctx.arc(cx, cy, r1, a0, a1);
        ctx.arc(cx, cy, r0, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    },
  ),

  // 15. Radial Inward Bars
  makeRadialPlugin(
    'radial-inward',
    'Radial Inward Aperture',
    'Outer stadium ring sending frequency blades inward toward the pulsing center.',
    { radius: 0.42, barLength: 0.24, count: 72, thickness: 3, rotationSpeed: -0.15, showArtwork: false },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const outerR = getNum(rc.config, 'radius', 0.42) * minDim;
      const maxLen = getNum(rc.config, 'barLength', 0.24) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 72));
      const thick = getNum(rc.config, 'thickness', 3);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', -0.15);

      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.35);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = thick;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const val = sampleBin(analysis.bins, Math.abs((i / count) * 2 - 1));
        const a = (i / count) * Math.PI * 2 + rot;
        const innerR = Math.max(8, outerR - val * maxLen);
        ctx.strokeStyle = resolveColor(rc, i / count, val);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
        ctx.lineTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
        ctx.stroke();
      }
    },
  ),

  // 16. Double Circular Spectrum
  makeRadialPlugin(
    'radial-double',
    'Double Circular Spectrum',
    'Counter-rotating inner and outer dual spectrum rings reacting to bass and treble separately.',
    { radius: 0.24, barLength: 0.17, count: 80, thickness: 3, rotationSpeed: 0.2, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const midR = getNum(rc.config, 'radius', 0.24) * minDim;
      const maxLen = getNum(rc.config, 'barLength', 0.17) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 80));
      const thick = getNum(rc.config, 'thickness', 3);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.2);

      drawCenterArt(rc, cx, cy, midR * 0.65);

      ctx.lineWidth = thick;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const outerVal = sampleBin(analysis.bins, t * 0.6);
        const innerVal = sampleBin(analysis.bins, 0.3 + t * 0.7);
        const ao = t * Math.PI * 2 + rot;
        const ai = t * Math.PI * 2 - rot * 1.4;

        ctx.strokeStyle = resolveColor(rc, t, outerVal);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ao) * (midR + 4), cy + Math.sin(ao) * (midR + 4));
        ctx.lineTo(cx + Math.cos(ao) * (midR + 4 + outerVal * maxLen), cy + Math.sin(ao) * (midR + 4 + outerVal * maxLen));
        ctx.stroke();

        ctx.strokeStyle = resolveColor(rc, (t + 0.5) % 1, innerVal);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ai) * (midR - 4), cy + Math.sin(ai) * (midR - 4));
        ctx.lineTo(cx + Math.cos(ai) * Math.max(midR * 0.68, midR - 4 - innerVal * maxLen * 0.55), cy + Math.sin(ai) * Math.max(midR * 0.68, midR - 4 - innerVal * maxLen * 0.55));
        ctx.stroke();
      }
    },
  ),

  // 17. Rotating Audio Ring
  makeRadialPlugin(
    'radial-rotating-ring',
    'Rotating Audio Ring',
    'Organic liquid ring formed by smooth closed spline vertices displaced by audio spectrum.',
    { radius: 0.26, barLength: 0.14, count: 96, thickness: 3.5, rotationSpeed: 0.3, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.26) * minDim;
      const amp = getNum(rc.config, 'barLength', 0.14) * minDim;
      const thick = getNum(rc.config, 'thickness', 3.5);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.3);
      const pts = 72;

      drawCenterArt(rc, cx, cy, r0 * 0.85);

      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        for (let i = 0; i <= pts; i++) {
          const t = (i % pts) / pts;
          const mirror = Math.abs(t * 2 - 1);
          const val = sampleBin(analysis.bins, mirror * 0.8);
          const a = t * Math.PI * 2 + rot * (layer % 2 === 0 ? 1 : -1) + layer * 0.5;
          const r = r0 + val * amp * (0.65 + layer * 0.35) + Math.sin(a * 5 + rc.time * 2) * 5;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = hexToRgba(resolveColor(rc, layer * 0.33, analysis.energy), 0.9 - layer * 0.24);
        ctx.lineWidth = Math.max(1.2, thick - layer * 0.8);
        ctx.stroke();
      }
    },
  ),

  // 18. Pulsating Concentric Rings
  makeRadialPlugin(
    'radial-concentric-rings',
    'Pulsating Concentric Rings',
    'Seven frequency-mapped concentric rings echoing sub-bass through sparkling treble.',
    { radius: 0.08, barLength: 0.36, thickness: 4, count: 7 },
    [
      sliderControl('radius', 'Core Radius', 0.04, 0.2, 0.01, 0.08, 'Layout'),
      sliderControl('barLength', 'Outer Spread', 0.18, 0.45, 0.01, 0.36, 'Layout'),
      sliderControl('thickness', 'Stroke Width', 1.5, 16, 0.5, 4, 'Style', 'px'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const innerR = getNum(rc.config, 'radius', 0.08) * minDim;
      const spread = getNum(rc.config, 'barLength', 0.36) * minDim;
      const thick = getNum(rc.config, 'thickness', 4);
      const bands = [
        analysis.bands.subBass,
        analysis.bands.bass,
        analysis.bands.lowMid,
        analysis.bands.mid,
        analysis.bands.upperMid,
        analysis.bands.presence,
        analysis.bands.treble,
      ];

      for (let i = 0; i < bands.length; i++) {
        const energy = bands[i];
        const baseR = innerR + (i / (bands.length - 1)) * spread;
        const r = baseR + energy * minDim * 0.045;
        const col = resolveColor(rc, i / (bands.length - 1), energy);
        ctx.strokeStyle = hexToRgba(col, 0.28 + energy * 0.72);
        ctx.lineWidth = thick * (0.65 + energy * 1.4);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Active frequency arc highlight
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, thick * 0.7);
        const startA = rc.time * (0.6 + i * 0.22) * (i % 2 === 0 ? 1 : -1);
        ctx.beginPath();
        ctx.arc(cx, cy, r + thick * 0.5, startA, startA + Math.PI * (0.2 + energy * 1.4));
        ctx.stroke();
      }
    },
  ),

  // 19. Circular Dot Spectrum
  makeRadialPlugin(
    'radial-dot-spectrum',
    'Circular Dot Spectrum',
    'Floating orbital dot beads arranged in radial frequency columns.',
    { radius: 0.22, barLength: 0.24, count: 48, thickness: 4, rotationSpeed: 0.12, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.22) * minDim;
      const maxLen = getNum(rc.config, 'barLength', 0.24) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 48));
      const dotR = getNum(rc.config, 'thickness', 4);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.12);

      drawCenterArt(rc, cx, cy, r0 * 0.88);

      for (let i = 0; i < count; i++) {
        const val = sampleBin(analysis.bins, Math.abs((i / count) * 2 - 1));
        const a = (i / count) * Math.PI * 2 + rot;
        const dots = Math.max(1, Math.round(val * 9));
        for (let d = 0; d < dots; d++) {
          const dist = r0 + 8 + (d / 9) * maxLen;
          ctx.fillStyle = hexToRgba(resolveColor(rc, (i / count + d * 0.08) % 1, val), 0.35 + (d / dots) * 0.65);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, dotR * (0.6 + (d / 9) * 0.6), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  ),

  // 20. Orbital Frequency Particles
  makeRadialPlugin(
    'radial-orbital-particles',
    'Orbital Frequency Particles',
    'Planetary frequency rings of glowing particles orbiting at band-modulated speeds.',
    { radius: 0.2, barLength: 0.24, count: 84, thickness: 4, rotationSpeed: 0.45 },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const baseR = getNum(rc.config, 'radius', 0.2) * minDim;
      const spread = getNum(rc.config, 'barLength', 0.24) * minDim;
      const count = Math.round(getNum(rc.config, 'count', 84));
      const size = getNum(rc.config, 'thickness', 4);
      const spd = getNum(rc.config, 'rotationSpeed', 0.45);

      // Core glow
      const coreGrad = createRadialGradientFromContext(rc, cx, cy, 4, baseR * (0.9 + analysis.beatIntensity * 0.35));
      ctx.save();
      ctx.globalAlpha *= 0.35 + analysis.bands.bass * 0.35;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      for (let i = 0; i < count; i++) {
        const ringIdx = i % 4;
        const val = sampleBin(analysis.bins, (i * 0.618) % 1);
        const orbitR = baseR + (ringIdx / 3) * spread + val * minDim * 0.06;
        const dir = ringIdx % 2 === 0 ? 1 : -1;
        const angle = (i / count) * Math.PI * 2 + rc.time * spd * dir * (0.6 + ringIdx * 0.28);
        const px = cx + Math.cos(angle) * orbitR;
        const py = cy + Math.sin(angle) * orbitR;
        const pr = Math.max(1.5, size * (0.5 + val * 1.2));

        ctx.fillStyle = resolveColor(rc, ringIdx * 0.25 + val * 0.3, val);
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  ),

  // 21. Audio-Reactive Mandala
  makeRadialPlugin(
    'radial-mandala',
    'Audio-Reactive Mandala',
    'Symmetric lotus mandala petals unfolding harmonically with live audio spectrum energy.',
    { radius: 0.22, barLength: 0.2, count: 12, thickness: 2, rotationSpeed: 0.1 },
    [
      sliderControl('count', 'Symmetry Petals', 6, 24, 2, 12, 'Style'),
      sliderControl('radius', 'Base Radius', 0.12, 0.34, 0.01, 0.22, 'Layout'),
      sliderControl('barLength', 'Petal Bloom', 0.08, 0.32, 0.01, 0.2, 'Style'),
      sliderControl('rotationSpeed', 'Rotation Speed', -1, 1, 0.05, 0.1, 'Animation'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const petals = Math.round(getNum(rc.config, 'count', 12));
      const baseR = getNum(rc.config, 'radius', 0.22) * minDim;
      const bloom = getNum(rc.config, 'barLength', 0.2) * minDim;
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.1);

      for (let ring = 0; ring < 3; ring++) {
        const energy = ring === 0 ? analysis.bands.bass : ring === 1 ? analysis.bands.mid : analysis.bands.treble;
        const r = baseR * (0.55 + ring * 0.42) + energy * bloom;
        const spread = (Math.PI / petals) * (0.8 + energy * 0.35);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot * (ring % 2 === 0 ? 1 : -0.7) + (ring * Math.PI) / petals);
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2;
          const col = resolveColor(rc, (ring * 0.3 + i / petals) % 1, energy);
          ctx.save();
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(r * 0.55, -r * Math.sin(spread) * 0.85, r, 0);
          ctx.quadraticCurveTo(r * 0.55, r * Math.sin(spread) * 0.85, 0, 0);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(col, 0.16 + energy * 0.28);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    },
  ),

  // 22. Circular Waveform
  makeRadialPlugin(
    'radial-circular-waveform',
    'Circular Waveform',
    'Continuous time-domain audio waveform wrapped seamlessly around a glowing central ring.',
    { radius: 0.26, barLength: 0.18, thickness: 3, rotationSpeed: 0.08, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.26) * minDim;
      const amp = getNum(rc.config, 'barLength', 0.18) * minDim;
      const thick = getNum(rc.config, 'thickness', 3);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.08);
      const wf = analysis.waveform;

      drawCenterArt(rc, cx, cy, r0 * 0.78);

      ctx.beginPath();
      const samples = 256;
      for (let i = 0; i <= samples; i++) {
        const idx = Math.floor(((i % samples) / samples) * (wf.length - 1));
        const val = wf[idx];
        const a = (i / samples) * Math.PI * 2 + rot;
        const r = r0 + val * amp;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = resolveColor(rc, 0.25, analysis.rms);
      ctx.lineWidth = thick;
      ctx.stroke();

      ctx.fillStyle = hexToRgba(rc.palette.primary, 0.1);
      ctx.fill();
    },
  ),

  // 23. Spiral Spectrum
  makeRadialPlugin(
    'radial-spiral-spectrum',
    'Spiral Spectrum',
    'Logarithmic Archimedes spiral pulsing along its arms with mapped spectrum bands.',
    { radius: 0.06, barLength: 0.38, count: 140, thickness: 3, rotationSpeed: 0.35 },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const count = Math.round(getNum(rc.config, 'count', 140));
      const maxR = getNum(rc.config, 'barLength', 0.38) * minDim;
      const thick = getNum(rc.config, 'thickness', 3);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.35);

      ctx.lineWidth = thick;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const val = sampleBin(analysis.bins, t);
        const angle = t * Math.PI * 6 + rot;
        const r = minDim * 0.04 + t * maxR;
        const len = 4 + val * minDim * 0.095;
        ctx.strokeStyle = resolveColor(rc, t, val);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
        ctx.lineTo(cx + Math.cos(angle) * (r + len), cy + Math.sin(angle) * (r + len));
        ctx.stroke();
      }
    },
  ),

  // 24. Audio-Reactive Halo
  makeRadialPlugin(
    'radial-halo',
    'Audio-Reactive Halo',
    'Ethereal layered eclipse halo blooming with warm atmospheric audio corona.',
    { radius: 0.24, barLength: 0.22, thickness: 4, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.24) * minDim;
      const boost = getNum(rc.config, 'barLength', 0.22) * minDim * (0.45 + analysis.energy * 0.8 + analysis.beatIntensity * 0.3);

      // Multi-layered soft radial corona
      const haloGrad = ctx.createRadialGradient(cx, cy, r0 * 0.78, cx, cy, r0 + boost);
      haloGrad.addColorStop(0, hexToRgba(rc.palette.text, 0.7));
      haloGrad.addColorStop(0.18, hexToRgba(rc.palette.primary, 0.65));
      haloGrad.addColorStop(0.55, hexToRgba(rc.palette.secondary, 0.28));
      haloGrad.addColorStop(1, 'transparent');

      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r0 + boost, 0, Math.PI * 2);
      ctx.fill();

      // Subtle orbiting shimmer flares
      for (let i = 0; i < 6; i++) {
        const a = rc.time * (0.35 + i * 0.08) + i * ((Math.PI * 2) / 6);
        const fx = cx + Math.cos(a) * r0;
        const fy = cy + Math.sin(a) * r0;
        const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, 36 + analysis.bands.mid * 50);
        fg.addColorStop(0, hexToRgba(resolveColor(rc, i / 6, analysis.rms), 0.55));
        fg.addColorStop(1, 'transparent');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(fx, fy, 36 + analysis.bands.mid * 50, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eclipse core / artwork
      ctx.fillStyle = rc.palette.background;
      ctx.beginPath();
      ctx.arc(cx, cy, r0 * 0.94, 0, Math.PI * 2);
      ctx.fill();
      drawCenterArt(rc, cx, cy, r0 * 0.92);
    },
  ),

  // 75. Harmonic Rose Flower
  makeRadialPlugin(
    'radial-sound-flower',
    'Harmonic Rose Flower',
    'Flowing mathematical rose curve blooming symmetrically in glowing translucent layers.',
    { radius: 0.24, barLength: 0.2, count: 8, thickness: 2.5, rotationSpeed: 0.16 },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const petals = Math.max(3, Math.round(getNum(rc.config, 'count', 8)));
      const baseR = getNum(rc.config, 'radius', 0.24) * minDim;
      const amp = getNum(rc.config, 'barLength', 0.2) * minDim;
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.16);
      const thick = getNum(rc.config, 'thickness', 2.5);

      for (let layer = 0; layer < 4; layer++) {
        const energy = layer === 0 ? analysis.bands.bass : layer === 1 ? analysis.bands.lowMid : layer === 2 ? analysis.bands.mid : analysis.bands.treble;
        const col = resolveColor(rc, layer * 0.28, energy);
        ctx.beginPath();
        for (let i = 0; i <= 180; i++) {
          const a = (i / 180) * Math.PI * 2;
          const rose = Math.abs(Math.cos(a * (petals * 0.5) + rot * (layer % 2 === 0 ? 1 : -0.8)));
          const r = baseR * (0.42 + layer * 0.16) + rose * amp * (0.35 + energy * 1.15);
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = hexToRgba(col, 0.08 + energy * 0.12);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(col, 0.55 + energy * 0.45);
        ctx.lineWidth = Math.max(1.2, thick - layer * 0.3);
        ctx.stroke();
      }
    },
  ),

  // 76. Segmented Arc Gauge
  makeRadialPlugin(
    'radial-segmented-ring',
    'Segmented Arc Gauge',
    'High-precision futuristic HUD dial with rotating frequency-segmented arc brackets.',
    { radius: 0.25, barLength: 0.18, count: 16, thickness: 6, rotationSpeed: 0.22, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.25) * minDim;
      const count = Math.max(6, Math.round(getNum(rc.config, 'count', 16)));
      const thick = getNum(rc.config, 'thickness', 6);
      const rot = rc.reducedMotion ? 0 : rc.time * getNum(rc.config, 'rotationSpeed', 0.22);

      drawCenterArt(rc, cx, cy, r0 * 0.78);

      const segSpan = (Math.PI * 2) / count;
      for (let i = 0; i < count; i++) {
        const val = sampleBin(analysis.bins, i / count);
        const start = i * segSpan + rot;
        const sweep = segSpan * (0.28 + val * 0.52);
        ctx.strokeStyle = resolveColor(rc, i / count, val);
        ctx.lineWidth = thick * (0.7 + val * 1.4);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.arc(cx, cy, r0 + 8 + val * minDim * 0.04, start, start + sweep);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(resolveColor(rc, (i / count + 0.5) % 1, val), 0.35 + val * 0.5);
        ctx.lineWidth = Math.max(2, thick * 0.45);
        ctx.beginPath();
        ctx.arc(cx, cy, r0 + minDim * 0.095, -start, -start + sweep * 0.75);
        ctx.stroke();
      }
    },
  ),

  // 77. Twin Orbit Eclipse
  makeRadialPlugin(
    'radial-neon-eclipse',
    'Twin Orbit Eclipse',
    'Tilted elliptical gyroscopic orbital rings slicing around a beating center sphere.',
    { radius: 0.28, count: 3, thickness: 3, rotationSpeed: 0.35, showArtwork: true },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const r0 = getNum(rc.config, 'radius', 0.28) * minDim * (1 + analysis.beatIntensity * 0.08);
      const thick = getNum(rc.config, 'thickness', 3);
      const spd = rc.reducedMotion ? 0 : getNum(rc.config, 'rotationSpeed', 0.35);

      const coreG = ctx.createRadialGradient(cx, cy, 4, cx, cy, r0 * 0.85);
      coreG.addColorStop(0, hexToRgba(rc.palette.primary, 0.5 + analysis.bands.bass * 0.35));
      coreG.addColorStop(1, 'transparent');
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, r0 * 0.85, 0, Math.PI * 2);
      ctx.fill();

      drawCenterArt(rc, cx, cy, r0 * 0.52);

      for (let i = 0; i < 4; i++) {
        const energy = i === 0 ? analysis.bands.bass : i === 1 ? analysis.bands.mid : analysis.bands.treble;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i * Math.PI) / 4 + rc.time * spd * (i % 2 === 0 ? 1 : -0.8));
        ctx.strokeStyle = resolveColor(rc, i / 4, energy);
        ctx.lineWidth = thick * (0.7 + energy * 1.1);
        ctx.beginPath();
        ctx.ellipse(0, 0, r0 * (0.9 + energy * 0.22), r0 * (0.32 + energy * 0.16), 0, 0, Math.PI * 2);
        ctx.stroke();

        // Orbiting glowing bead
        const beadA = rc.time * (1.8 + i * 0.5);
        const bx = Math.cos(beadA) * r0 * (0.9 + energy * 0.22);
        const by = Math.sin(beadA) * r0 * (0.32 + energy * 0.16);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 4 + energy * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    },
  ),

  // 78. Radar Sonar Sweep
  makeRadialPlugin(
    'radial-radar-sweep',
    'Radar Sonar Sweep',
    'Sweeping phosphor sonar beam illuminating audio frequency blips across concentric range rings.',
    { radius: 0.38, count: 48, thickness: 2, rotationSpeed: 0.85 },
    COMMON_RADIAL_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = getNum(rc.config, 'radius', 0.38) * minDim;
      const sweepA = rc.reducedMotion ? 0 : (rc.time * getNum(rc.config, 'rotationSpeed', 0.85)) % (Math.PI * 2);

      // Range circles & crosshairs
      ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.24);
      ctx.lineWidth = 1;
      for (let k = 1; k <= 4; k++) {
        ctx.beginPath();
        ctx.arc(cx, cy, (maxR * k) / 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - maxR, cy);
      ctx.lineTo(cx + maxR, cy);
      ctx.moveTo(cx, cy - maxR);
      ctx.lineTo(cx, cy + maxR);
      ctx.stroke();

      // Sweep fan
      const steps = 16;
      for (let s = 0; s < steps; s++) {
        const a0 = sweepA - (s / steps) * 0.65;
        const a1 = sweepA - ((s + 1) / steps) * 0.65;
        ctx.fillStyle = hexToRgba(rc.palette.secondary, ((steps - s) / steps) * 0.22);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a1, a0);
        ctx.closePath();
        ctx.fill();
      }

      // Live audio frequency blips
      const blips = Math.round(getNum(rc.config, 'count', 48));
      for (let i = 0; i < blips; i++) {
        const t = i / blips;
        const val = sampleBin(analysis.bins, t);
        if (val < 0.08) continue;
        const a = t * Math.PI * 2;
        const r = maxR * (0.18 + val * 0.8);
        const diff = (sweepA - a + Math.PI * 4) % (Math.PI * 2);
        const ping = Math.max(0.25, 1 - diff / (Math.PI * 2));
        ctx.fillStyle = hexToRgba(resolveColor(rc, t, val), ping * 0.95);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.5 + val * 4.5 * ping, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  ),
];
