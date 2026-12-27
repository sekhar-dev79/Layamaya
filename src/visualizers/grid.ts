import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  drawRoundedRect,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
} from './shared/helpers';
import { clamp } from '@/utils/format';

const COMMON_GRID_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('cols', 'Columns', 6, 40, 1, 16, 'Style'),
  sliderControl('rows', 'Rows', 6, 32, 1, 12, 'Style'),
  sliderControl('spacing', 'Cell Spacing', 0.05, 0.45, 0.02, 0.18, 'Style'),
];

function makeGridPlugin(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  createRendererFn: () => ReturnType<VisualizationPlugin['createRenderer']>,
  performanceTier: 'low' | 'medium' | 'high' = 'low',
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'grid',
    description,
    is3D: false,
    performanceTier,
    defaultConfig,
    controls,
    createRenderer: createRendererFn,
  };
}

function simpleGrid(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  render: (rc: VisualizerRenderContext) => void,
  tier: 'low' | 'medium' | 'high' = 'low',
): VisualizationPlugin {
  return makeGridPlugin(
    id,
    name,
    description,
    defaultConfig,
    controls,
    () => ({ init: () => {}, render, resize: () => {}, reset: () => {}, dispose: () => {} }),
    tier,
  );
}

export const GRID_VISUALIZERS: VisualizationPlugin[] = [
  // 35. Audio-Reactive Square Grid
  simpleGrid(
    'grid-squares',
    'Audio-Reactive Square Grid',
    'Balanced matrix of rounded square tiles scaling and glowing with spatial frequency mapping.',
    { cols: 14, rows: 10, spacing: 0.2 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 14));
      const rows = Math.round(getNum(rc.config, 'rows', 10));
      const gap = getNum(rc.config, 'spacing', 0.2);
      const cw = width / cols;
      const ch = height / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = (c + 0.5) / cols - 0.5;
          const ny = (r + 0.5) / rows - 0.5;
          const dist = clamp(Math.hypot(nx, ny) * 1.45, 0, 1);
          const val = sampleBin(analysis.bins, dist);
          const scale = clamp(0.2 + val * 0.9, 0.15, 1) * (1 - gap);
          const rw = cw * scale;
          const rh = ch * scale;
          ctx.fillStyle = hexToRgba(resolveColor(rc, dist, val), 0.18 + val * 0.82);
          drawRoundedRect(ctx, c * cw + (cw - rw) * 0.5, r * ch + (ch - rh) * 0.5, rw, rh, 4);
        }
      }
    },
  ),

  // 36. LED Dot Matrix
  simpleGrid(
    'grid-led-matrix',
    'LED Dot Matrix',
    'Studio hardware LED dot matrix displaying live column-mapped spectrum intensity.',
    { cols: 24, rows: 16, spacing: 0.26 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 24));
      const rows = Math.round(getNum(rc.config, 'rows', 16));
      const gap = getNum(rc.config, 'spacing', 0.26);
      const cw = width / cols;
      const ch = height / rows;
      const radius = Math.min(cw, ch) * 0.5 * (1 - gap);

      for (let c = 0; c < cols; c++) {
        const t = c / Math.max(1, cols - 1);
        const level = sampleBin(analysis.bins, t);
        const lit = Math.round(level * rows);
        for (let r = 0; r < rows; r++) {
          const inverted = rows - 1 - r;
          const isLit = inverted < lit;
          ctx.fillStyle = isLit
            ? resolveColor(rc, inverted / rows, level)
            : hexToRgba(rc.palette.text, 0.06);
          ctx.beginPath();
          ctx.arc(c * cw + cw * 0.5, r * ch + ch * 0.5, Math.max(1.5, radius), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  ),

  // 37. Hexagonal Grid
  simpleGrid(
    'grid-hexagons',
    'Hexagonal Honeycomb Grid',
    'Interlocking honeycomb hexagonal cells breathing outward from center bass energy.',
    { cols: 12, rows: 10, spacing: 0.14 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 12));
      const rHex = Math.max(14, (width / cols) * 0.58);
      const stepX = rHex * 1.75;
      const stepY = rHex * 1.52;
      const numRows = Math.ceil(height / stepY) + 1;
      const numCols = Math.ceil(width / stepX) + 1;

      for (let row = 0; row < numRows; row++) {
        for (let col = 0; col < numCols; col++) {
          const cx = col * stepX + (row % 2 === 1 ? stepX * 0.5 : 0);
          const cy = row * stepY;
          const dist = clamp(Math.hypot(cx - width * 0.5, cy - height * 0.5) / (Math.min(width, height) * 0.7), 0, 1);
          const val = sampleBin(analysis.bins, dist);
          const rr = rHex * (0.42 + val * 0.48);
          const color = resolveColor(rc, dist, val);

          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + Math.PI / 6;
            const px = cx + Math.cos(a) * rr;
            const py = cy + Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = hexToRgba(color, 0.1 + val * 0.52);
          ctx.fill();
          ctx.strokeStyle = hexToRgba(color, 0.3 + val * 0.65);
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    },
  ),

  // 38. Triangle Matrix
  simpleGrid(
    'grid-triangles',
    'Triangular Tessellation',
    'Geometric alternating triangle mosaic shimmering with mid and high frequency bands.',
    { cols: 14, rows: 10 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 14));
      const rows = Math.round(getNum(rc.config, 'rows', 10));
      const cw = width / cols;
      const ch = height / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * ch;
          const t1 = ((c * 3 + r * 5) % 23) / 23;
          const t2 = ((c * 7 + r * 2) % 23) / 23;
          const v1 = sampleBin(analysis.bins, t1);
          const v2 = sampleBin(analysis.bins, t2);

          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + cw, y);
          ctx.lineTo(x, y + ch);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(resolveColor(rc, t1, v1), 0.1 + v1 * 0.72);
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(x + cw, y);
          ctx.lineTo(x + cw, y + ch);
          ctx.lineTo(x, y + ch);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(resolveColor(rc, t2, v2), 0.08 + v2 * 0.68);
          ctx.fill();
        }
      }
    },
  ),

  // 39. Geometric Tunnel
  simpleGrid(
    'grid-tunnel',
    'Geometric Tunnel',
    'Infinite zooming polygon corridor warping speed and rotation with bass pulses.',
    { sides: 6, layers: 16, speed: 0.75 },
    [
      sliderControl('sides', 'Polygon Sides', 3, 12, 1, 6, 'Style'),
      sliderControl('layers', 'Tunnel Depth', 6, 28, 1, 16, 'Style'),
      sliderControl('speed', 'Zoom Speed', 0.1, 2.5, 0.05, 0.75, 'Animation'),
    ],
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const sides = Math.round(getNum(rc.config, 'sides', 6));
      const layers = Math.round(getNum(rc.config, 'layers', 16));
      const speed = getNum(rc.config, 'speed', 0.75);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.hypot(width, height) * 0.62;

      for (let i = 0; i < layers; i++) {
        const phase = ((i / layers) + (rc.reducedMotion ? 0 : rc.time * speed * 0.32)) % 1;
        const persp = phase * phase;
        const r = 12 + persp * maxR;
        const val = sampleBin(analysis.bins, phase);
        const rot = rc.time * 0.25 + phase * Math.PI * 0.65;
        const col = resolveColor(rc, phase, val);

        ctx.beginPath();
        for (let s = 0; s <= sides; s++) {
          const a = (s / sides) * Math.PI * 2 + rot;
          const x = cx + Math.cos(a) * r * (1 + val * 0.16);
          const y = cy + Math.sin(a) * r * (1 + val * 0.16);
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexToRgba(col, phase * (0.4 + val * 0.6));
        ctx.lineWidth = 1.2 + phase * (2 + analysis.beatIntensity * 3);
        ctx.stroke();
      }
    },
  ),

  // 40. Audio-Reactive Wireframe
  simpleGrid(
    'grid-wireframe',
    'Perspective Wireframe Grid',
    'Retro synthwave horizon mesh undulating vertically across live frequency bands.',
    { cols: 20, rows: 14 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 20));
      const rows = Math.round(getNum(rc.config, 'rows', 14));
      const horizonY = height * 0.36;
      const floorH = height * 0.64;

      ctx.strokeStyle = resolveColor(rc, 0.25, analysis.rms);
      ctx.lineWidth = 1.4;

      // Project grid lines
      const project = (nx: number, nz: number) => {
        const z = 0.22 + nz * 1.8;
        const x = width * 0.5 + (nx - 0.5) * width * (1.8 / z);
        const val = sampleBin(analysis.bins, Math.abs(nx - 0.5) * 1.7);
        const hill = Math.sin(nz * 6 - rc.time * 3) * 0.35 + val * 1.15;
        const bump = Math.pow(Math.abs(nx - 0.5) * 2, 1.4) * hill * 85;
        const y = horizonY + (floorH / z) * 0.78 - bump * (1 / z);
        return { x, y };
      };

      for (let r = 0; r < rows; r++) {
        const nz = (r + (rc.reducedMotion ? 0 : (rc.time * 1.2) % 1)) / rows;
        ctx.beginPath();
        ctx.strokeStyle = hexToRgba(resolveColor(rc, nz, analysis.bands.bass), 0.25 + nz * 0.7);
        for (let c = 0; c <= cols; c++) {
          const p = project(c / cols, 1 - nz);
          if (c === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }

      for (let c = 0; c <= cols; c++) {
        const nx = c / cols;
        ctx.beginPath();
        ctx.strokeStyle = hexToRgba(resolveColor(rc, nx, analysis.bands.mid), 0.45);
        for (let r = 0; r < rows; r++) {
          const p = project(nx, r / (rows - 1));
          if (r === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    },
  ),

  // 41. Frequency Heatmap
  makeGridPlugin(
    'grid-heatmap',
    'Frequency Heatmap',
    'Live thermal energy matrix painting historical frequency intensity across a crisp grid.',
    { cols: 32, rows: 16 },
    COMMON_GRID_CONTROLS,
    () => {
      const historyCols = 40;
      const binsPerCol = 28;
      let buffer: Float32Array[] = [];
      let accum = 0;
      let seeded = false;
      return {
        init: () => {
          buffer = Array.from({ length: historyCols }, () => new Float32Array(binsPerCol));
          accum = 0;
          seeded = false;
        },
        reset: () => {
          buffer = Array.from({ length: historyCols }, () => new Float32Array(binsPerCol));
          accum = 0;
          seeded = false;
        },
        resize: () => {},
        dispose: () => {
          buffer = [];
        },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          if (!seeded || buffer.length === 0) {
            seeded = true;
            buffer = Array.from({ length: historyCols }, (_, idx) => {
              const col = new Float32Array(binsPerCol);
              const fade = 0.22 + (idx / Math.max(1, historyCols - 1)) * 0.78;
              for (let b = 0; b < binsPerCol; b++) {
                col[b] = sampleBin(analysis.bins, b / (binsPerCol - 1)) * fade;
              }
              return col;
            });
          }
          accum += dt;
          if (accum >= 0.032) {
            accum = 0;
            const col = new Float32Array(binsPerCol);
            for (let b = 0; b < binsPerCol; b++) {
              col[b] = sampleBin(analysis.bins, b / (binsPerCol - 1));
            }
            buffer.push(col);
            if (buffer.length > historyCols) buffer.shift();
          }
          const cw = width / historyCols;
          const ch = height / binsPerCol;
          for (let x = 0; x < buffer.length; x++) {
            const col = buffer[x];
            for (let y = 0; y < binsPerCol; y++) {
              const v = col[binsPerCol - 1 - y];
              ctx.fillStyle = hexToRgba(resolveColor(rc, v, v), 0.1 + v * 0.9);
              ctx.fillRect(x * cw + 1, y * ch + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
            }
          }
        },
      };
    },
    'medium',
  ),

  // 42. Scrolling Spectrogram
  makeGridPlugin(
    'grid-spectrogram',
    'Scrolling Waterfall Spectrogram',
    'Continuous high-resolution acoustic spectrogram scrolling horizontally in real time.',
    {},
    [],
    () => {
      let offCanvas: HTMLCanvasElement | null = null;
      let offCtx: CanvasRenderingContext2D | null = null;
      let seeded = false;
      return {
        init: (w, h) => {
          offCanvas = document.createElement('canvas');
          offCanvas.width = Math.max(256, Math.min(800, Math.round(w)));
          offCanvas.height = Math.max(160, Math.min(512, Math.round(h)));
          offCtx = offCanvas.getContext('2d');
          seeded = false;
        },
        reset: () => {
          if (offCtx && offCanvas) offCtx.clearRect(0, 0, offCanvas.width, offCanvas.height);
          seeded = false;
        },
        resize: (w, h) => {
          if (!offCanvas) return;
          offCanvas.width = Math.max(256, Math.min(800, Math.round(w)));
          offCanvas.height = Math.max(160, Math.min(512, Math.round(h)));
          offCtx = offCanvas.getContext('2d');
          seeded = false;
        },
        dispose: () => {
          offCanvas = null;
          offCtx = null;
        },
        render: (rc) => {
          if (!offCanvas || !offCtx) {
            offCanvas = document.createElement('canvas');
            offCanvas.width = 480;
            offCanvas.height = 320;
            offCtx = offCanvas.getContext('2d');
            seeded = false;
          }
          if (!offCanvas || !offCtx) return;
          const sw = offCanvas.width;
          const sh = offCanvas.height;
          if (!seeded) {
            seeded = true;
            // Seed spectrogram horizontally so frame 0 shows a rich spectrum instead of a single 2px edge line
            for (let y = 0; y < sh; y += 3) {
              const freqT = 1 - y / sh;
              const v = sampleBin(rc.analysis.bins, freqT);
              const g = offCtx.createLinearGradient(0, y, sw, y);
              const col = resolveColor(rc, freqT * 0.6 + v * 0.4, v);
              g.addColorStop(0, hexToRgba(col, 0.04));
              g.addColorStop(1, hexToRgba(col, clamp(v * 0.95, 0.04, 1)));
              offCtx.fillStyle = g;
              offCtx.fillRect(0, y, sw, 3);
            }
          }
          const shiftPx = Math.max(2, Math.round(rc.dt * 110));

          offCtx.drawImage(offCanvas, -shiftPx, 0);
          for (let y = 0; y < sh; y += 2) {
            const freqT = 1 - y / sh;
            const v = sampleBin(rc.analysis.bins, freqT);
            offCtx.fillStyle = hexToRgba(resolveColor(rc, freqT * 0.6 + v * 0.4, v), clamp(v * 1.1, 0.04, 1));
            offCtx.fillRect(sw - shiftPx, y, shiftPx, 2);
          }

          rc.ctx.drawImage(offCanvas, 0, 0, rc.width, rc.height);
        },
      };
    },
    'medium',
  ),

  // 43. Pixel Spectrum
  simpleGrid(
    'grid-pixel-spectrum',
    'Pixel Art Spectrum',
    'Crisp retro pixel-block equalizer inspired by classic 8-bit arcade audio meters.',
    { cols: 20, rows: 16, spacing: 0.14 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 20));
      const rows = Math.round(getNum(rc.config, 'rows', 16));
      const gap = getNum(rc.config, 'spacing', 0.14);
      const cw = width / cols;
      const ch = height / rows;
      const pw = cw * (1 - gap);
      const ph = ch * (1 - gap);

      for (let c = 0; c < cols; c++) {
        const val = sampleBin(analysis.bins, c / Math.max(1, cols - 1));
        const blocks = Math.max(1, Math.round(val * rows));
        for (let b = 0; b < blocks; b++) {
          const y = height - (b + 1) * ch + ch * gap * 0.5;
          ctx.fillStyle = b >= rows - 2 ? '#ffffff' : resolveColor(rc, b / rows, val);
          ctx.fillRect(c * cw + cw * gap * 0.5, y, pw, ph);
        }
      }
    },
  ),

  // 44. Reactive Mosaic
  simpleGrid(
    'grid-mosaic',
    'Reactive Stained Mosaic',
    'Organic Voronoi-feel staggered tile mosaic shifting luminance and scale on beats.',
    { cols: 12, rows: 12, spacing: 0.12 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 12));
      const rows = Math.round(getNum(rc.config, 'rows', 12));
      const cw = width / cols;
      const ch = height / rows;
      const beat = analysis.beatIntensity;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = (r * 17 + c * 31 + rc.seed) % 97;
          const val = sampleBin(analysis.bins, idx / 97);
          const pad = Math.max(2, (1 - val * 0.65) * 6);
          const col = resolveColor(rc, idx / 97, val);
          const skew = Math.sin(rc.time * 1.4 + idx) * (2 + beat * 4);
          ctx.fillStyle = hexToRgba(col, 0.15 + val * 0.78);
          drawRoundedRect(ctx, c * cw + pad + skew * 0.3, r * ch + pad, Math.max(2, cw - pad * 2), Math.max(2, ch - pad * 2), 6);
        }
      }
    },
  ),

  // 81. Isometric Checkers
  simpleGrid(
    'grid-checker-pulse',
    'Checker Pulse Matrix',
    'Alternating phase-inverted checkerboard tiles flipping scale and glow on every beat.',
    { cols: 12, rows: 12, spacing: 0.16 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 12));
      const rows = Math.round(getNum(rc.config, 'rows', 12));
      const cw = width / cols;
      const ch = height / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const isEven = (r + c) % 2 === 0;
          const v = isEven ? analysis.bands.bass : analysis.bands.treble;
          const t = ((r * 0.12 + c * 0.08) + (isEven ? 0 : 0.45)) % 1;
          const scale = clamp(0.28 + sampleBin(analysis.bins, t) * 0.65 + v * 0.18, 0.2, 0.94);
          const rw = cw * scale;
          const rh = ch * scale;
          ctx.fillStyle = hexToRgba(resolveColor(rc, t, v), isEven ? 0.35 + v * 0.65 : 0.25 + v * 0.7);
          drawRoundedRect(ctx, c * cw + (cw - rw) * 0.5, r * ch + (ch - rh) * 0.5, rw, rh, 4);
        }
      }
    },
  ),

  // 82. Diamond Lattice Pulse
  simpleGrid(
    'grid-diamond-lattice',
    'Diamond Lattice Pulse',
    'Crisp rotated diamond lattice radiating concentric shockwave energy from the center.',
    { cols: 14, rows: 14 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const cols = Math.round(getNum(rc.config, 'cols', 14));
      const rows = Math.round(getNum(rc.config, 'rows', 14));
      const cw = width / cols;
      const ch = height / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = (c + 0.5) * cw;
          const cy = (r + 0.5) * ch;
          const dist = clamp(Math.hypot(cx - width * 0.5, cy - height * 0.5) / (Math.max(width, height) * 0.65), 0, 1);
          const val = sampleBin(analysis.bins, dist);
          const rx = cw * (0.18 + val * 0.42);
          const ry = ch * (0.18 + val * 0.42);
          ctx.strokeStyle = hexToRgba(resolveColor(rc, dist, val), 0.3 + val * 0.7);
          ctx.fillStyle = hexToRgba(resolveColor(rc, dist, val), val * 0.42);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx, cy - ry);
          ctx.lineTo(cx + rx, cy);
          ctx.lineTo(cx, cy + ry);
          ctx.lineTo(cx - rx, cy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    },
  ),

  // 83. Polar Radial Matrix
  simpleGrid(
    'grid-polar-matrix',
    'Polar Equalizer Matrix',
    'Concentric rings divided into crisp glowing LED wedges pulsing like a club soundstage.',
    { cols: 24, rows: 8 },
    COMMON_GRID_CONTROLS,
    (rc) => {
      const { ctx, width, height, analysis } = rc;
      const sectors = Math.max(8, Math.round(getNum(rc.config, 'cols', 24)));
      const rings = Math.max(4, Math.round(getNum(rc.config, 'rows', 8)));
      const cx = width * 0.5;
      const cy = height * 0.5;
      const innerR = Math.min(width, height) * 0.12;
      const stepR = (Math.min(width, height) * 0.36) / rings;
      const stepA = (Math.PI * 2) / sectors;

      for (let s = 0; s < sectors; s++) {
        const val = sampleBin(analysis.bins, Math.abs((s / sectors) * 2 - 1));
        const lit = Math.round(val * rings);
        const a0 = s * stepA + rc.time * 0.1;
        const a1 = a0 + stepA * 0.78;
        for (let r = 0; r < rings; r++) {
          const r0 = innerR + r * stepR;
          const r1 = r0 + stepR * 0.72;
          const isLit = r < lit;
          ctx.fillStyle = isLit
            ? resolveColor(rc, r / rings, val)
            : hexToRgba(rc.palette.text, 0.05);
          ctx.beginPath();
          ctx.arc(cx, cy, r1, a0, a1);
          ctx.arc(cx, cy, r0, a1, a0, true);
          ctx.closePath();
          ctx.fill();
        }
      }
    },
  ),
];
