import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  getBool,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';

const LISSAJOUS_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('amplitude', 'Scope Scale', 0.14, 0.48, 0.01, 0.36, 'Style'),
  sliderControl('lineWidth', 'Line Thickness', 1, 8, 0.5, 2.2, 'Style', 'px'),
  sliderControl('phaseShift', 'Stereo Phase Spread', 0.05, 0.9, 0.01, 0.25, 'Style'),
  sliderControl('symmetry', 'Echo / Symmetry', 2, 10, 1, 6, 'Style'),
  toggleControl('showGrid', 'Scope Reticle', true, 'Style'),
];

/**
 * Computes soft per-frame stereo peak gain so quiet BGM/verses still fill the Lissajous
 * scope gracefully while true silence stays calm and centered (zero fake energy).
 */
function computeStereoAutoGain(l: Float32Array, r: Float32Array): { gain: number; hasSignal: boolean } {
  let peak = 0;
  const stride = Math.max(1, Math.floor(l.length / 96));
  for (let i = 0; i < l.length; i += stride) {
    const al = Math.abs(l[i] || 0);
    const ar = Math.abs(r[i] || 0);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  if (peak < 0.008) return { gain: 1, hasSignal: false };
  const target = 0.82;
  const rawGain = target / peak;
  const gain = Math.max(1, Math.min(3.2, rawGain));
  return { gain, hasSignal: true };
}

/**
 * Helper: samples stereo X-Y phase coordinates with graceful phase-offset coupling
 * so mono or near-mono tracks still produce sculptural looping Lissajous curves.
 */
function sampleStereoXY(
  l: Float32Array,
  r: Float32Array,
  idx: number,
  phaseSamples: number,
  mode: 'ms' | 'xy' = 'ms',
  gain = 1,
): [number, number] {
  const len = Math.max(1, l.length);
  const lv = Math.max(-1.15, Math.min(1.15, (l[idx % len] || 0) * gain));
  const rRaw = Math.max(-1.15, Math.min(1.15, (r[idx % len] || 0) * gain));
  const rDel = Math.max(-1.15, Math.min(1.15, (r[(idx + phaseSamples) % len] || 0) * gain));
  const rv = Math.abs(rRaw - lv) < 0.04 ? rDel : rRaw * 0.65 + rDel * 0.35;
  if (mode === 'ms') {
    return [(lv - rv) * 0.72, -(lv + rv) * 0.72];
  }
  return [lv, -rv];
}

function drawReticle(rc: VisualizerRenderContext, cx: number, cy: number, r: number, alpha = 0.14): void {
  if (!getBool(rc.config, 'showGrid', true)) return;
  const { ctx, palette } = rc;
  ctx.save();
  ctx.strokeStyle = hexToRgba(palette.text, alpha);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  // Diagonal M/S phase reference axes
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = hexToRgba(palette.text, alpha * 0.65);
  const d = r * 0.66;
  ctx.beginPath();
  ctx.moveTo(cx - d, cy - d);
  ctx.lineTo(cx + d, cy + d);
  ctx.moveTo(cx + d, cy - d);
  ctx.lineTo(cx - d, cy + d);
  ctx.stroke();
  ctx.restore();
}

export const LISSAJOUS_VISUALIZERS: VisualizationPlugin[] = [
  // 115. Lissajous Phosphor Echo (CRT analog vectorscope trail buffer)
  {
    id: 'lissajous-phosphor-echo',
    name: 'Lissajous Phosphor Echo',
    category: 'waveform',
    description: 'Analog CRT stereo vectorscope with lingering phosphor-persistence echo trails reacting to every beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { amplitude: 0.38, lineWidth: 2.2, phaseShift: 0.22, symmetry: 7, showGrid: true },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => {
      const history: Array<Float32Array> = [];
      let maxHist = 7;
      return {
        init: () => {
          history.length = 0;
        },
        reset: () => {
          history.length = 0;
        },
        resize: () => {},
        dispose: () => {
          history.length = 0;
        },
        render: (rc) => {
          const { ctx, width, height, analysis } = rc;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const r = getNum(rc.config, 'amplitude', 0.38) * Math.min(width, height);
          const lineW = getNum(rc.config, 'lineWidth', 2.2);
          maxHist = Math.max(2, Math.min(10, Math.round(getNum(rc.config, 'symmetry', 7))));

          drawReticle(rc, cx, cy, r);

          const l = analysis.waveformLeft;
          const ri = analysis.waveformRight;
          const { gain } = computeStereoAutoGain(l, ri);
          const step = Math.max(1, Math.floor(l.length / 180));
          const phaseSamples = Math.max(4, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.22) * 0.25));
          const ptsCount = Math.floor(l.length / step);
          const frame = new Float32Array(ptsCount * 2);

          for (let k = 0; k < ptsCount; k++) {
            const [sx, sy] = sampleStereoXY(l, ri, k * step, phaseSamples, 'ms', gain);
            const swell = 1 + analysis.beatIntensity * 0.16;
            frame[k * 2] = cx + sx * r * swell;
            frame[k * 2 + 1] = cy + sy * r * swell;
          }

          history.push(frame);
          while (history.length > maxHist) history.shift();

          ctx.save();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          for (let h = 0; h < history.length; h++) {
            const buf = history[h];
            const age = (h + 1) / history.length;
            const col = resolveColor(rc, age * 0.85, analysis.energy);
            const alpha = Math.pow(age, 1.8) * (0.78 + analysis.beatIntensity * 0.22);
            ctx.beginPath();
            for (let k = 0; k < buf.length; k += 2) {
              if (k === 0) ctx.moveTo(buf[k], buf[k + 1]);
              else ctx.lineTo(buf[k], buf[k + 1]);
            }
            ctx.strokeStyle = hexToRgba(col, alpha * (h === history.length - 1 ? 1 : 0.6));
            ctx.lineWidth = lineW * (0.45 + age * 0.75);
            ctx.stroke();

            if (h === history.length - 1) {
              ctx.strokeStyle = hexToRgba('#ffffff', 0.35 + analysis.beatIntensity * 0.5);
              ctx.lineWidth = Math.max(0.8, lineW * 0.38);
              ctx.stroke();
            }
          }
          ctx.restore();
        },
      };
    },
  },

  // 116. Lissajous Neon Knot (Multi-pass angle-colored incandescent knot)
  {
    id: 'lissajous-neon-knot',
    name: 'Lissajous Neon Knot',
    category: 'waveform',
    description: 'High-contrast glowing Lissajous stereo knot colored dynamically along its curve with incandescent beat flares.',
    is3D: false,
    performanceTier: 'medium',
    defaultConfig: { amplitude: 0.38, lineWidth: 2.8, phaseShift: 0.32, symmetry: 3, showGrid: false },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = getNum(rc.config, 'amplitude', 0.38) * Math.min(width, height) * (1 + analysis.beatIntensity * 0.1);
        const lineW = getNum(rc.config, 'lineWidth', 2.8);
        drawReticle(rc, cx, cy, r, 0.1);

        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;
        const { gain } = computeStereoAutoGain(l, ri);
        const step = Math.max(1, Math.floor(l.length / 192));
        const phaseSamples = Math.max(6, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.32) * 0.25));
        const rot = rc.time * 0.25;
        const cRot = Math.cos(rot);
        const sRot = Math.sin(rot);

        const count = Math.floor(l.length / step);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        let prevX = 0;
        let prevY = 0;
        for (let k = 0; k < count; k++) {
          const [rawX, rawY] = sampleStereoXY(l, ri, k * step, phaseSamples, 'xy', gain);
          const x = cx + (rawX * cRot - rawY * sRot) * r * 0.85;
          const y = cy + (rawX * sRot + rawY * cRot) * r * 0.85;
          if (k > 0) {
            const t = k / count;
            const col = resolveColor(rc, t, analysis.energy);
            ctx.beginPath();
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(x, y);
            ctx.strokeStyle = hexToRgba(col, 0.24 + analysis.beatIntensity * 0.22);
            ctx.lineWidth = lineW * 3.4;
            ctx.stroke();

            ctx.strokeStyle = hexToRgba(col, 0.92);
            ctx.lineWidth = lineW;
            ctx.stroke();

            ctx.strokeStyle = hexToRgba('#ffffff', 0.28 + analysis.beatIntensity * 0.45);
            ctx.lineWidth = Math.max(0.8, lineW * 0.34);
            ctx.stroke();
          }
          prevX = x;
          prevY = y;
        }
        ctx.restore();
      },
    }),
  },

  // 117. Harmonic Rose Vectorscope (Parametric Rhodonea + stereo modulation)
  {
    id: 'lissajous-harmonic-rose',
    name: 'Harmonic Rose Vectorscope',
    category: 'waveform',
    description: 'Sculptural Lissajous-rose curve combining harmonic sine ratios with live stereo audio modulation.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { amplitude: 0.37, lineWidth: 2, phaseShift: 0.28, symmetry: 5, showGrid: false },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = getNum(rc.config, 'amplitude', 0.37) * Math.min(width, height);
        const lineW = getNum(rc.config, 'lineWidth', 2);
        const petals = Math.max(2, Math.round(getNum(rc.config, 'symmetry', 5)));
        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;

        drawReticle(rc, cx, cy, r, 0.1);

        const layers = 3;
        const steps = 220;
        ctx.save();
        ctx.lineJoin = 'round';
        for (let ly = 0; ly < layers; ly++) {
          const lt = ly / (layers - 1);
          const pFreq = petals + ly;
          const qFreq = Math.max(2, petals - 1 + ly);
          const phase = rc.time * (0.45 + ly * 0.2) + lt * getNum(rc.config, 'phaseShift', 0.28) * Math.PI * 2;
          const col = resolveColor(rc, lt, analysis.bands.bass);

          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const ang = t * Math.PI * 2;
            const audioIdx = Math.floor(t * (l.length - 1));
            const mod = (l[audioIdx] * 0.5 + ri[audioIdx] * 0.5) * 0.34;
            const binMod = sampleBin(analysis.bins, Math.abs(Math.sin(ang * 2))) * 0.24;
            const env = 0.58 + binMod + mod + analysis.beatIntensity * 0.16;
            const px = cx + Math.sin(pFreq * ang + phase) * env * r;
            const py = cy + Math.sin(qFreq * ang + phase * 0.5) * env * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = hexToRgba(col, 0.2 + analysis.beatIntensity * 0.16);
          ctx.lineWidth = lineW * 2.8;
          ctx.stroke();

          ctx.strokeStyle = hexToRgba(col, 0.72 + (1 - lt) * 0.25);
          ctx.lineWidth = Math.max(1, lineW - ly * 0.35);
          ctx.stroke();
        }
        ctx.restore();
      },
    }),
  },

  // 118. Stereo Phase Ribbon (Twisted Möbius Lissajous silk chords)
  {
    id: 'lissajous-phase-ribbon',
    name: 'Stereo Phase Ribbon',
    category: 'waveform',
    description: 'Sculptural twisted silk ribbon connecting twin phase-shifted stereo Lissajous vectorscope traces.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { amplitude: 0.38, lineWidth: 1.6, phaseShift: 0.35, symmetry: 4, showGrid: false },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = getNum(rc.config, 'amplitude', 0.38) * Math.min(width, height) * (1 + analysis.beatIntensity * 0.08);
        const lineW = getNum(rc.config, 'lineWidth', 1.6);
        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;
        const { gain } = computeStereoAutoGain(l, ri);
        const phaseA = Math.max(6, Math.floor(l.length * 0.08));
        const phaseB = Math.max(14, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.35) * 0.35));
        const samples = 132;
        const step = Math.max(1, Math.floor(l.length / samples));
        const rot = rc.time * 0.18;
        const cR = Math.cos(rot);
        const sR = Math.sin(rot);

        ctx.save();
        for (let i = 0; i < samples; i++) {
          const idx = i * step;
          const [ax, ay] = sampleStereoXY(l, ri, idx, phaseA, 'ms', gain);
          const [bx, by] = sampleStereoXY(l, ri, idx, phaseB, 'ms', gain);
          const x1 = cx + (ax * cR - ay * sR) * r;
          const y1 = cy + (ax * sR + ay * cR) * r;
          const x2 = cx + (bx * cR - by * sR) * r * 1.06;
          const y2 = cy + (bx * sR + by * cR) * r * 1.06;
          const t = i / samples;
          const col = resolveColor(rc, t, analysis.rms);
          ctx.strokeStyle = hexToRgba(col, 0.32 + analysis.beatIntensity * 0.25);
          ctx.lineWidth = Math.max(1, lineW * 0.85);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        // Highlight outer rails
        const strokeRail = (shift: number, colIdx: number, mult: number) => {
          ctx.beginPath();
          for (let i = 0; i < samples; i++) {
            const [ax, ay] = sampleStereoXY(l, ri, i * step, shift, 'ms', gain);
            const x = cx + (ax * cR - ay * sR) * r * mult;
            const y = cy + (ax * sR + ay * cR) * r * mult;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = resolveColor(rc, colIdx, analysis.energy);
          ctx.lineWidth = lineW * 1.2;
          ctx.stroke();
        };
        strokeRail(phaseA, 0.15, 1);
        strokeRail(phaseB, 0.82, 1.06);
        ctx.restore();
      },
    }),
  },

  // 119. Lissajous Particle Cloud (Luminous constellation phase plot)
  {
    id: 'lissajous-orbital-dots',
    name: 'Lissajous Particle Cloud',
    category: 'waveform',
    description: 'Glowing constellation of audio-reactive stereo phase dots linked by delicate transient filaments.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { amplitude: 0.4, lineWidth: 2, phaseShift: 0.26, symmetry: 6, showGrid: true },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = getNum(rc.config, 'amplitude', 0.4) * Math.min(width, height);
        const dotBase = getNum(rc.config, 'lineWidth', 2);
        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;
        const { gain } = computeStereoAutoGain(l, ri);
        const phaseSamples = Math.max(5, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.26) * 0.25));
        const count = 110;
        const step = Math.max(1, Math.floor(l.length / count));

        drawReticle(rc, cx, cy, r, 0.12);

        const pts: Array<{ x: number; y: number; e: number }> = [];
        for (let i = 0; i < count; i++) {
          const [sx, sy] = sampleStereoXY(l, ri, i * step, phaseSamples, 'ms', gain);
          const e = Math.min(1, Math.hypot(sx, sy) * 1.15);
          pts.push({ x: cx + sx * r * 0.96, y: cy + sy * r * 0.96, e });
        }

        // Faint connecting vectorscope thread
        ctx.save();
        ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.22 + analysis.beatIntensity * 0.2);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
          else ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();

        // Glowing phase dots pulsing with energy & beat
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const t = i / pts.length;
          const col = resolveColor(rc, t, p.e);
          const rad = dotBase * (0.9 + p.e * 1.45 + analysis.beatIntensity * 0.9);
          ctx.fillStyle = hexToRgba(col, 0.24);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad * 2.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = hexToRgba(col, 0.92);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      },
    }),
  },

  // 120. Polar Vectorscope Bloom (Kaleidoscopic radial Lissajous mandala)
  {
    id: 'lissajous-polar-bloom',
    name: 'Polar Vectorscope Bloom',
    category: 'waveform',
    description: 'Kaleidoscopic radial mandala mirroring the live stereo Lissajous vectorscope curve around 360°.',
    is3D: false,
    performanceTier: 'medium',
    defaultConfig: { amplitude: 0.36, lineWidth: 2, phaseShift: 0.24, symmetry: 6, showGrid: false },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = getNum(rc.config, 'amplitude', 0.36) * Math.min(width, height) * (1 + analysis.beatIntensity * 0.12);
        const lineW = getNum(rc.config, 'lineWidth', 2);
        const sym = Math.max(2, Math.min(10, Math.round(getNum(rc.config, 'symmetry', 6))));
        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;
        const { gain } = computeStereoAutoGain(l, ri);
        const phaseSamples = Math.max(5, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.24) * 0.25));
        const samples = 96;
        const step = Math.max(1, Math.floor(l.length / samples));

        const localPts: Array<[number, number]> = [];
        for (let i = 0; i < samples; i++) {
          const [sx, sy] = sampleStereoXY(l, ri, i * step, phaseSamples, 'ms', gain);
          localPts.push([sx * r * 0.88, sy * r * 0.88]);
        }

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rc.time * 0.14);
        ctx.lineJoin = 'round';
        for (let s = 0; s < sym; s++) {
          const ang = (s / sym) * Math.PI * 2;
          const col = resolveColor(rc, s / sym, analysis.energy);
          ctx.save();
          ctx.rotate(ang);
          ctx.beginPath();
          for (let i = 0; i < localPts.length; i++) {
            const [x, y] = localPts[i];
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexToRgba(col, 0.24 + analysis.beatIntensity * 0.18);
          ctx.lineWidth = lineW * 2.5;
          ctx.stroke();
          ctx.strokeStyle = hexToRgba(col, 0.85);
          ctx.lineWidth = lineW;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      },
    }),
  },

  // 121. Lissajous 3D Echo Tunnel (Receding perspective corridor of stereo curves)
  {
    id: 'lissajous-depth-tunnel',
    name: 'Lissajous Echo Tunnel',
    category: 'waveform',
    description: 'Receding perspective corridor of fading stereo Lissajous vectorscope frames rushing outward on beats.',
    is3D: false,
    performanceTier: 'medium',
    defaultConfig: { amplitude: 0.42, lineWidth: 2, phaseShift: 0.28, symmetry: 9, showGrid: false },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => {
      const rings: Array<{ pts: Float32Array; age: number; hueT: number }> = [];
      let accum = 0;
      return {
        init: () => {
          rings.length = 0;
          accum = 0;
        },
        reset: () => {
          rings.length = 0;
          accum = 0;
        },
        resize: () => {},
        dispose: () => {
          rings.length = 0;
        },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const r = getNum(rc.config, 'amplitude', 0.42) * Math.min(width, height);
          const lineW = getNum(rc.config, 'lineWidth', 2);
          const maxRings = Math.max(3, Math.min(12, Math.round(getNum(rc.config, 'symmetry', 9))));

          const l = analysis.waveformLeft;
          const ri = analysis.waveformRight;
          const { gain } = computeStereoAutoGain(l, ri);
          const samples = 96;
          const step = Math.max(1, Math.floor(l.length / samples));
          const phaseSamples = Math.max(6, Math.floor(l.length * getNum(rc.config, 'phaseShift', 0.28) * 0.25));

          accum += dt;
          if (accum >= 0.055 || rings.length === 0) {
            accum = 0;
            const buf = new Float32Array(samples * 2);
            for (let i = 0; i < samples; i++) {
              const [sx, sy] = sampleStereoXY(l, ri, i * step, phaseSamples, 'ms', gain);
              buf[i * 2] = sx;
              buf[i * 2 + 1] = sy;
            }
            rings.push({ pts: buf, age: 0, hueT: (rc.time * 0.16) % 1 });
            while (rings.length > maxRings) rings.shift();
          }

          ctx.save();
          ctx.lineJoin = 'round';
          for (let h = 0; h < rings.length; h++) {
            const ring = rings[h];
            ring.age += dt * (0.65 + analysis.beatIntensity * 0.9);
            const t = (h + 1) / rings.length;
            const depthScale = 0.24 + Math.pow(t, 1.35) * 1.05;
            const col = resolveColor(rc, (ring.hueT + t * 0.35) % 1, analysis.energy);
            const alpha = Math.min(1, 0.22 + t * 0.72 + analysis.beatIntensity * 0.22);

            ctx.beginPath();
            for (let i = 0; i < ring.pts.length; i += 2) {
              const x = cx + ring.pts[i] * r * depthScale;
              const y = cy + ring.pts[i + 1] * r * depthScale;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = hexToRgba(col, alpha);
            ctx.lineWidth = lineW * (0.55 + t * 0.85);
            ctx.stroke();

            if (h === rings.length - 1) {
              ctx.strokeStyle = hexToRgba('#ffffff', 0.35 + analysis.beatIntensity * 0.45);
              ctx.lineWidth = Math.max(0.8, lineW * 0.4);
              ctx.stroke();
            }
          }
          ctx.restore();
        },
      };
    },
  },

  // 122. Dual Lissajous Harmonic Matrix (2x2 studio scope bank)
  {
    id: 'lissajous-harmonic-grid',
    name: 'Lissajous Harmonic Matrix',
    category: 'waveform',
    description: 'Studio 2×2 bank of calibrated harmonic Lissajous scopes (1:1, 1:2, 2:3, 3:4 ratios) coupled to real audio bands.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { amplitude: 0.36, lineWidth: 2, phaseShift: 0.25, symmetry: 4, showGrid: true },
    controls: LISSAJOUS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const ratios: Array<[number, number, string, number]> = [
          [1, 1, '1:1 SUB', analysis.bands.bass],
          [1, 2, '1:2 MID', analysis.bands.lowMid],
          [2, 3, '2:3 PRES', analysis.bands.mid],
          [3, 4, '3:4 AIR', analysis.bands.treble],
        ];
        const cellW = width * 0.5;
        const cellH = height * 0.5;
        const pad = Math.min(cellW, cellH) * 0.1;
        const r = Math.min(cellW, cellH) * getNum(rc.config, 'amplitude', 0.36) * 0.95;
        const lineW = getNum(rc.config, 'lineWidth', 2);
        const l = analysis.waveformLeft;
        const ri = analysis.waveformRight;

        ctx.save();
        ratios.forEach(([a, b, label, energy], idx) => {
          const colIdx = idx % 2;
          const rowIdx = Math.floor(idx / 2);
          const cx = colIdx * cellW + cellW * 0.5;
          const cy = rowIdx * cellH + cellH * 0.5;
          const col = resolveColor(rc, idx / 3, energy);

          // Calibrated mini-scope frame
          if (getBool(rc.config, 'showGrid', true)) {
            ctx.strokeStyle = hexToRgba(rc.palette.text, 0.14);
            ctx.lineWidth = 1;
            ctx.strokeRect(colIdx * cellW + pad, rowIdx * cellH + pad, cellW - pad * 2, cellH - pad * 2);
            ctx.beginPath();
            ctx.moveTo(cx - r, cy);
            ctx.lineTo(cx + r, cy);
            ctx.moveTo(cx, cy - r);
            ctx.lineTo(cx, cy + r);
            ctx.stroke();

            ctx.fillStyle = hexToRgba(rc.palette.text, 0.55);
            ctx.font = '600 10px "JetBrains Mono", monospace';
            ctx.fillText(label, colIdx * cellW + pad + 8, rowIdx * cellH + pad + 16);
          }

          const steps = 140;
          const phase = rc.time * (0.8 + idx * 0.35) + getNum(rc.config, 'phaseShift', 0.25) * Math.PI * 2;
          const swell = 0.62 + energy * 0.45 + analysis.beatIntensity * 0.14;
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const ang = t * Math.PI * 2;
            const wfIdx = Math.floor(t * (l.length - 1));
            const audioX = (l[wfIdx] || 0) * 0.32;
            const audioY = (ri[wfIdx] || 0) * 0.32;
            const x = cx + (Math.sin(a * ang + phase) * swell + audioX) * r * 0.85;
            const y = cy + (Math.sin(b * ang) * swell + audioY) * r * 0.85;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexToRgba(col, 0.25 + analysis.beatIntensity * 0.18);
          ctx.lineWidth = lineW * 2.5;
          ctx.stroke();
          ctx.strokeStyle = hexToRgba(col, 0.92);
          ctx.lineWidth = lineW;
          ctx.stroke();
        });
        ctx.restore();
      },
    }),
  },
];
