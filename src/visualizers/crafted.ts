import type { VisualizationPlugin, VisualizerRenderContext } from '@/types';
import { mixHex } from '@/utils/color';
import { createSeededRandom } from '@/utils/random';
import { drawnPlugin, hash, settle, TAU } from './shared/drawnPlugin';
import {
  createLinearGradientFromContext,
  drawCoverImageInCircle,
  getBool,
  getNum,
  getStr,
  hexToRgba,
  resolveColor,
  sampleBin,
  selectControl,
  sliderControl,
  toggleControl,
} from './shared/helpers';

const clamp01 = (v: number) => (v > 0 ? Math.min(1, v) : 0);
/** Soft everywhere and never repeating, for drifting shapes that must look the same in every export */
const drift = (x: number, y: number, t: number) =>
  Math.sin(x * 1.7 + t) * 0.5 + Math.sin(y * 2.1 - t * 0.7 + x * 0.6) * 0.32 + Math.sin((x + y) * 3.3 + t * 0.4) * 0.18;
const speedOf = (rc: VisualizerRenderContext) => (rc.reducedMotion ? 0.25 : 1);

/** Wave shapes a metal plate can ring in */
const PLATE_MODES: Array<[number, number]> = [[1, 4], [2, 3], [3, 5], [1, 6], [4, 5], [2, 7], [3, 8], [5, 7], [4, 9], [6, 9]];

function cymatics() {
  let x: Float32Array | null = null;
  let y = new Float32Array(0);
  let rng = createSeededRandom(1);
  let mode = 1;
  let wait = 0;
  let shake = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const count = Math.round(getNum(rc.config, 'grains', 3200));
    if (!x || x.length !== count) {
      rng = createSeededRandom(rc.seed + 11);
      x = Float32Array.from({ length: count }, () => rng());
      y = Float32Array.from({ length: count }, () => rng());
    }
    // A new note makes the plate ring in another shape
    wait -= rc.dt;
    if (a.beat && wait <= 0) {
      const next = Math.floor(clamp01(a.spectralCentroid * 1.6) * (PLATE_MODES.length - 1));
      mode = next === mode ? (mode + 1) % PLATE_MODES.length : next;
      shake = 1;
      wait = 1.2 / o.energy;
    }
    shake = settle(shake, 0, rc.dt, 0.1, 0.35);
    const [n, m] = PLATE_MODES[mode];
    const S = Math.min(w, h) * 0.8 * o.size;
    const left = w / 2 - S / 2;
    const top = h / 2 - S / 2;
    const round = getStr(rc.config, 'plate', 'round') === 'round';

    ctx.beginPath();
    if (round) ctx.arc(w / 2, h / 2, S / 2, 0, TAU);
    else ctx.roundRect(left, top, S, S, S * 0.03);
    const plate = ctx.createLinearGradient(left, top, left + S, top + S);
    plate.addColorStop(0, hexToRgba(rc.palette.primary, 0.16));
    plate.addColorStop(0.5, hexToRgba(rc.palette.primary, 0.05));
    plate.addColorStop(1, hexToRgba(rc.palette.secondary, 0.16));
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.lineWidth = Math.max(1, S * 0.004);
    ctx.strokeStyle = hexToRgba(resolveColor(rc, 0.2, 0.5), 0.35 + a.beatIntensity * 0.4);
    ctx.stroke();
    ctx.clip();

    const pull = Math.min(0.5, rc.dt * 0.9);
    const jitter = (0.0018 + a.energy * 0.006 + shake * 0.03) * o.energy * speedOf(rc) * Math.sqrt(rc.dt * 60);
    const buckets: number[][] = [[], [], [], []];
    const PI = Math.PI;
    for (let i = 0; i < count; i++) {
      let px = x[i];
      let py = y[i];
      const cnx = Math.cos(n * PI * px);
      const cmy = Math.cos(m * PI * py);
      const cmx = Math.cos(m * PI * px);
      const cny = Math.cos(n * PI * py);
      const f = cnx * cmy - cmx * cny;
      const fx = PI * (-n * Math.sin(n * PI * px) * cmy + m * Math.sin(m * PI * px) * cny);
      const fy = PI * (-m * cnx * Math.sin(m * PI * py) + n * cmx * Math.sin(n * PI * py));
      // Sand leaves the parts that move and rests on the still lines
      const g = (f * pull) / (fx * fx + fy * fy + 6);
      const loose = jitter * (0.25 + Math.min(1, Math.abs(f)));
      px += (rng() - 0.5) * loose - fx * g;
      py += (rng() - 0.5) * loose - fy * g;
      if (px < 0 || px > 1 || py < 0 || py > 1) {
        px = rng();
        py = rng();
      }
      x[i] = px;
      y[i] = py;
      buckets[i & 3].push(px, py);
    }
    const dot = Math.max(1, S * 0.005);
    buckets.forEach((b, k) => {
      ctx.fillStyle = hexToRgba(k === 3 ? rc.palette.text : resolveColor(rc, k / 3, 0.8), 0.92);
      for (let i = 0; i < b.length; i += 2) ctx.fillRect(left + b[i] * S, top + b[i + 1] * S, dot, dot);
    });
  };
}

function inkMarbling() {
  const POINTS = 110;
  type Drop = { points: Float32Array; cx: number; cy: number; r: number; target: number; tone: number };
  let drops: Drop[] = [];
  let born = 0;
  let wait = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const R = Math.min(w, h) * 0.46 * o.size;
    wait -= rc.dt;
    if ((born < 14 || a.beat || wait < -1) && wait <= 0) {
      const id = born++;
      // Several drops land on the same spot, so each one opens the last into a ring
      const spot = Math.floor(id / 5);
      const angle = hash(rc.seed) * TAU + spot * 2.4;
      const far = Math.sqrt(((spot % 7) + 0.4) / 7) * 0.72;
      const cx = Math.cos(angle) * far + (hash(id * 1.3) - 0.5) * 0.05;
      const cy = Math.sin(angle) * far + (hash(id * 1.7) - 0.5) * 0.05;
      const points = new Float32Array(POINTS * 2);
      for (let i = 0; i < POINTS; i++) {
        points[i * 2] = cx + Math.cos((i / POINTS) * TAU) * 0.004;
        points[i * 2 + 1] = cy + Math.sin((i / POINTS) * TAU) * 0.004;
      }
      drops.push({ points, cx, cy, r: 0.004, target: 0.1 + hash(id * 11) * 0.09 + a.beatIntensity * 0.05, tone: id });
      wait = (born < 14 ? 0.05 : 0.3) / o.energy;
      if (drops.length > 38) drops = drops.slice(-38);
    }
    // Every growing drop pushes the ink around it aside without mixing it
    for (const d of drops) {
      if (d.target - d.r < 0.001) continue;
      const r = settle(d.r, d.target, rc.dt, 0.4, 0.4);
      const area = r * r - d.r * d.r;
      for (const other of drops) {
        const p = other.points;
        for (let i = 0; i < p.length; i += 2) {
          const dx = p[i] - d.cx;
          const dy = p[i + 1] - d.cy;
          const k = Math.sqrt(1 + area / Math.max(1e-6, dx * dx + dy * dy));
          p[i] = d.cx + dx * k;
          p[i + 1] = d.cy + dy * k;
        }
        if (other !== d) {
          const dx = other.cx - d.cx;
          const dy = other.cy - d.cy;
          const k = Math.sqrt(1 + area / Math.max(1e-6, dx * dx + dy * dy));
          other.cx = d.cx + dx * k;
          other.cy = d.cy + dy * k;
        }
      }
      d.r = r;
    }
    // A slow comb through the water, stronger with the bass
    const flow = rc.dt * (0.012 + a.bands.bass * 0.05) * o.energy * speedOf(rc);
    for (const d of drops) {
      const p = d.points;
      d.cx += Math.sin(d.cy * 5 + rc.time * 0.3) * flow;
      d.cy += Math.sin(d.cx * 4 - rc.time * 0.23) * flow;
      for (let i = 0; i < p.length; i += 2) {
        const px = p[i];
        const py = p[i + 1];
        p[i] += Math.sin(py * 5 + rc.time * 0.3) * flow;
        p[i + 1] += Math.sin(px * 4 - rc.time * 0.23) * flow;
      }
    }
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, R, 0, TAU);
    ctx.fillStyle = hexToRgba(mixHex(rc.palette.background, rc.palette.primary, 0.16), 0.9);
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (const d of drops) {
      const p = d.points;
      const at = (i: number) => ((i + POINTS) % POINTS) * 2;
      ctx.beginPath();
      ctx.moveTo(w / 2 + ((p[at(-1)] + p[0]) / 2) * R, h / 2 + ((p[at(-1) + 1] + p[1]) / 2) * R);
      for (let i = 0; i < POINTS; i++) {
        const j = at(i + 1);
        const x = w / 2 + p[i * 2] * R;
        const y = h / 2 + p[i * 2 + 1] * R;
        ctx.quadraticCurveTo(x, y, w / 2 + ((p[i * 2] + p[j]) / 2) * R, h / 2 + ((p[i * 2 + 1] + p[j + 1]) / 2) * R);
      }
      ctx.fillStyle = d.tone % 2 ? mixHex(rc.palette.background, rc.palette.text, 0.1) : resolveColor(rc, hash(d.tone * 5) * 0.99, 0.7);
      ctx.fill();
      ctx.lineWidth = Math.max(0.75, R * 0.004);
      ctx.strokeStyle = hexToRgba(rc.palette.text, 0.28);
      ctx.stroke();
    }
    ctx.restore();
    const shine = ctx.createLinearGradient(w / 2 - R, h / 2 - R, w / 2 + R, h / 2 + R);
    shine.addColorStop(0, 'rgba(255,255,255,0.22)');
    shine.addColorStop(0.42, 'rgba(255,255,255,0)');
    shine.addColorStop(1, 'rgba(0,0,0,0.24)');
    ctx.fillStyle = shine;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, R, 0, TAU);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, R * 0.014);
    ctx.strokeStyle = hexToRgba(resolveColor(rc, 0.1, 0.6), 0.55 + a.beatIntensity * 0.35);
    ctx.stroke();
  };
}

function ferrofluid() {
  const SPIKES = 26;
  const level = new Float32Array(SPIKES);
  let swell = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const cx = w / 2;
    const cy = h / 2;
    const base = Math.min(w, h) * 0.2 * o.size;
    const sharp = getNum(rc.config, 'sharpness', 5);
    swell = settle(swell, a.bands.bass, rc.dt, 0.05, 0.25);
    for (let i = 0; i < SPIKES; i++) {
      const at = i < SPIKES / 2 ? i / (SPIKES / 2) : 2 - i / (SPIKES / 2);
      level[i] = settle(level[i], sampleBin(a.bins, 0.03 + at * 0.72), rc.dt, 0.03, 0.18);
    }
    const spin = rc.time * 0.16 * o.energy * speedOf(rc);
    const STEPS = SPIKES * 12;
    const radius = (s: number) => {
      const u = (s / STEPS) * SPIKES;
      const k = Math.round(u) % SPIKES;
      const near = 1 - Math.abs(u - Math.round(u)) * 2;
      const wobble = drift(Math.cos((s / STEPS) * TAU) * 1.4, Math.sin((s / STEPS) * TAU) * 1.4, rc.time * 0.7) * 0.05;
      return base * (1 + swell * 0.24 + wobble + Math.pow(near, sharp) * (0.07 + level[k] * 1.15 * o.energy));
    };
    const outline = (scale: number) => {
      ctx.beginPath();
      for (let s = 0; s <= STEPS; s++) {
        const t = (s / STEPS) * TAU + spin;
        const r = radius(s % STEPS) * scale;
        if (s) ctx.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
        else ctx.moveTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
      }
      ctx.closePath();
    };
    const halo = ctx.createRadialGradient(cx, cy, base * 0.8, cx, cy, base * 2.4);
    halo.addColorStop(0, hexToRgba(resolveColor(rc, 0.1, 0.8), 0.34 + a.beatIntensity * 0.3));
    halo.addColorStop(1, hexToRgba(resolveColor(rc, 0.1, 0.8), 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    outline(1);
    const body = ctx.createRadialGradient(cx - base * 0.4, cy - base * 0.5, base * 0.1, cx, cy, base * 2);
    body.addColorStop(0, '#3a3942');
    body.addColorStop(0.32, '#15151a');
    body.addColorStop(1, '#050507');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, base * 0.022);
    ctx.strokeStyle = createLinearGradientFromContext(rc, cx - base * 2, cy - base * 2, cx + base * 2, cy + base * 2);
    ctx.stroke();
    // Light caught along one side of every spike
    for (let k = 0; k < SPIKES; k++) {
      const t = (k / SPIKES) * TAU + spin;
      const tip = radius(k * 12);
      const lit = 0.25 + 0.75 * clamp01(Math.cos(t + 2.3));
      ctx.strokeStyle = hexToRgba(mixHex(resolveColor(rc, k / SPIKES, 0.8), '#ffffff', 0.45), lit * 0.8);
      ctx.lineWidth = Math.max(1, base * 0.026 * (0.5 + level[k]));
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(t - 0.06) * base * (0.82 + swell * 0.2), cy + Math.sin(t - 0.06) * base * (0.82 + swell * 0.2));
      ctx.lineTo(cx + Math.cos(t - 0.008) * tip * 0.93, cy + Math.sin(t - 0.008) * tip * 0.93);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.ellipse(cx - base * 0.34, cy - base * 0.42, base * 0.3, base * 0.13, -0.7, 0, TAU);
    ctx.fill();
  };
}

function peacock() {
  const level = new Float32Array(48);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const full = getStr(rc.config, 'spread', 'fan') === 'circle';
    const reach = (full ? Math.min(w, h) * 0.46 : Math.min(w * 0.49, h * 0.84)) * o.size;
    const cx = w / 2;
    const cy = full ? h / 2 : Math.min(h * 0.94, h / 2 + reach * 0.5);
    const rows = [{ n: full ? 22 : 17, len: 1 }, { n: full ? 18 : 14, len: 0.76 }, { n: full ? 13 : 10, len: 0.52 }];
    const eye = [resolveColor(rc, 0.02, 0.5), rc.palette.accent, resolveColor(rc, 0.75, 0.8), mixHex(rc.palette.primary, '#050510', 0.72)];
    let id = 0;
    for (const [r, row] of rows.entries()) {
      for (let k = 0; k < row.n; k++, id++) {
        const u = row.n === 1 ? 0.5 : (k + (full ? 0 : r % 2 ? 0.5 : 0)) / (full ? row.n : row.n - (r % 2 ? 0 : 1));
        const mirrored = Math.abs(u - 0.5) * 2;
        level[id] = settle(level[id], sampleBin(a.bins, 0.04 + mirrored * 0.7), rc.dt, 0.04, 0.22);
        const sway = Math.sin(rc.time * 1.1 + k * 0.5 + r) * 0.018 * o.energy * speedOf(rc);
        const angle = full ? -Math.PI / 2 + u * TAU + r * 0.12 + rc.time * 0.05 * speedOf(rc) : -Math.PI / 2 + (u - 0.5) * 2.75;
        const len = reach * row.len * (0.8 + Math.min(1, level[id]) * 0.2 * o.energy);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + sway + Math.PI / 2);
        const s = reach * 0.115 * (1.06 - r * 0.12);
        // Barbs
        ctx.strokeStyle = hexToRgba(resolveColor(rc, 0.25 + mirrored * 0.5, level[id]), 0.62);
        ctx.lineWidth = Math.max(0.9, reach * 0.0036);
        ctx.beginPath();
        for (let b = 0; b < 15; b++) {
          const t = 0.3 + b * 0.047;
          const spread = s * (0.35 + b * 0.055);
          for (const side of [-1, 1]) {
            ctx.moveTo(0, -len * t);
            ctx.quadraticCurveTo(side * spread * 0.7, -len * (t + 0.02), side * spread, -len * (t + 0.09));
          }
        }
        ctx.stroke();
        ctx.strokeStyle = hexToRgba(rc.palette.accent, 0.55);
        ctx.beginPath();
        ctx.moveTo(0, -reach * 0.06);
        ctx.lineTo(0, -len + s);
        ctx.stroke();
        // The eye opens with its own part of the sound
        const open = 0.78 + Math.min(1, level[id]) * 0.4;
        [[1, 1.25], [0.74, 0.95], [0.52, 0.66], [0.3, 0.36]].forEach(([ex, ey], i) => {
          ctx.beginPath();
          ctx.ellipse(0, -len + s * (0.55 + i * 0.07), s * 0.62 * ex * open, s * 0.7 * ey * open, 0, 0, TAU);
          ctx.fillStyle = i === 0 ? hexToRgba(eye[0], 0.72) : eye[i];
          ctx.fill();
        });
        ctx.restore();
      }
    }
    const core = reach * (0.075 + a.bands.bass * 0.03);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, core * 2.6);
    glow.addColorStop(0, hexToRgba(rc.palette.accent, 0.75));
    glow.addColorStop(1, hexToRgba(rc.palette.accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(cx - core * 3, cy - core * 3, core * 6, core * 6);
    ctx.fillStyle = eye[3];
    ctx.beginPath();
    ctx.arc(cx, cy, core, 0, TAU);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, core * 0.16);
    ctx.strokeStyle = rc.palette.accent;
    ctx.stroke();
  };
}

function handloom() {
  let rows: Float32Array[] = [];
  let woven = 0;
  let progress = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const cols = Math.max(20, Math.round(getNum(rc.config, 'threads', 56) / 2) * 2);
    const W = w * Math.min(1, 0.94 * o.size);
    const cell = W / cols;
    const left = (w - W) / 2;
    const visible = Math.ceil((h * 0.94) / cell);
    const weave = (level: (u: number) => number, n: number) => {
      const half = cols / 2;
      const row = new Float32Array(half);
      for (let i = 0; i < half; i++) {
        const u = i / half;
        // Diamonds that widen with the sound, the way ikat borders grow
        const diamond = 1 - Math.abs(((n + i) % 16) - 8) / 8 - Math.abs(((n - i + 1600) % 16) - 8) / 8;
        row[i] = level(u) * 0.95 + diamond * 0.3 - 0.12;
      }
      return row;
    };
    while (rows.length < visible) {
      const n = rows.length;
      rows.push(weave((u) => 0.35 + 0.3 * Math.sin(u * 9 + n * 0.35) * Math.cos(n * 0.13), n));
    }
    progress += rc.dt * (5 + a.energy * 9) * o.energy * speedOf(rc);
    while (progress >= 1) {
      progress -= 1;
      woven++;
      rows.unshift(weave((u) => Math.pow(sampleBin(a.bins, 0.02 + u * 0.8), 0.8), woven));
    }
    if (rows.length > visible + 1) rows = rows.slice(0, visible + 1);

    const top = h * 0.03;
    ctx.beginPath();
    ctx.rect(left, top, W, h * 0.94);
    ctx.clip();
    ctx.fillStyle = mixHex(rc.palette.background, rc.palette.primary, 0.22);
    ctx.fillRect(left, top, W, h * 0.94);
    const border = Math.round(cols * 0.09);
    const g = Math.max(0.6, cell * 0.1);
    // Mixing a color for every single thread would be the slowest part, so the yarns are dyed first
    const yarn = (color: string) => [color, mixHex(color, '#000000', 0.26)];
    const zari = [yarn(rc.palette.accent), yarn(mixHex(rc.palette.accent, rc.palette.background, 0.55))];
    const dyed = Array.from({ length: 25 }, (_, i) => {
      const v = i / 24;
      if (v > 0.62) return zari[0];
      return yarn(v > 0.24 ? resolveColor(rc, v * 0.9, v) : mixHex(rc.palette.background, rc.palette.primary, 0.3 + v * 0.6));
    });
    rows.forEach((row, r) => {
      const y = top + (r - 1 + progress) * cell;
      const n = woven - r;
      for (let c = 0; c < cols; c++) {
        const mirror = c < cols / 2 ? cols / 2 - 1 - c : c - cols / 2;
        const v = row[mirror] ?? 0;
        const edge = Math.min(c, cols - 1 - c);
        const over = (c + n) & 1;
        const stripe = (edge + Math.abs((((n % 12) + 12) % 12) - 6)) % 4 < 2;
        const tone = edge < border ? zari[stripe ? 0 : 1] : dyed[Math.round(clamp01(v) * 24)];
        ctx.fillStyle = tone[over ? 0 : 1];
        // Threads go over and under each other
        if (over) ctx.fillRect(left + c * cell, y + g, cell, cell - g * 2);
        else ctx.fillRect(left + c * cell + g, y, cell - g * 2, cell);
      }
    });
    const shade = ctx.createLinearGradient(0, top, 0, top + cell * 3);
    shade.addColorStop(0, hexToRgba(rc.palette.accent, 0.55 + a.beatIntensity * 0.4));
    shade.addColorStop(1, hexToRgba(rc.palette.accent, 0));
    ctx.fillStyle = shade;
    ctx.fillRect(left, top, W, cell * 3);
  };
}

function kineticTitle() {
  let sheet: HTMLCanvasElement | null = null;
  const level = new Float32Array(64);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const caps = getBool(rc.config, 'capitals', true);
    const lines = Math.round(getNum(rc.config, 'lines', 3));
    const name = (rc.trackInfo?.title || 'Layamaya').trim();
    const text = (caps ? name.toLocaleUpperCase() : name).slice(0, 32);
    for (let i = 0; i < level.length; i++) level[i] = settle(level[i], sampleBin(a.bins, 0.02 + (i / level.length) * 0.75), rc.dt, 0.04, 0.2);
    sheet ??= document.createElement('canvas');
    const sw = Math.max(64, Math.min(2048, Math.round(w)));
    const sh = Math.max(32, Math.round(sw * 0.34));
    if (sheet.width !== sw || sheet.height !== sh) {
      sheet.width = sw;
      sheet.height = sh;
    }
    const sctx = sheet.getContext('2d');
    if (!sctx) return;
    sctx.clearRect(0, 0, sw, sh);
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    const font = (px: number) => `900 ${px}px "Space Grotesk", "Inter", "Noto Sans Telugu", "Noto Sans Devanagari", "Noto Sans Tamil", "Noto Sans Kannada", "Noto Sans Malayalam", sans-serif`;
    sctx.font = font(100);
    const m = sctx.measureText(text);
    const inkH = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    const px = Math.max(8, Math.min((100 * sw * 0.96) / Math.max(1, m.width), (100 * sh * 0.92) / inkH));
    sctx.font = font(px);
    const ink = sctx.createLinearGradient(0, 0, sw, 0);
    for (let i = 0; i <= 4; i++) ink.addColorStop(i / 4, resolveColor(rc, (i / 4) * 0.99, 0.8));
    sctx.fillStyle = ink;
    const k = px / 100;
    sctx.fillText(text, sw / 2, sh / 2 + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2) * k);
    // Only the rows of pixels that hold letters are stretched
    const inkTop = Math.max(0, sh / 2 - (inkH * k) / 2 - 2);
    const inkBox = Math.min(sh, inkH * k + 4);

    // Whole words are drawn once and stretched in thin slices, so joined scripts keep their shape
    const slice = Math.max(1, Math.round(w / (lines > 3 ? 150 : 240)));
    const room = (h * 0.94) / lines;
    for (let l = 0; l < lines; l++) {
      const mid = h * 0.03 + room * (l + 0.5);
      const main = l === Math.floor(lines / 2);
      ctx.globalAlpha = main ? 1 : 0.34;
      for (let x = 0; x < w; x += slice) {
        const u = x / w;
        const at = (u + l * 0.21 + 1) % 1;
        const f = at * (level.length - 1);
        const lo = Math.floor(f);
        const v = level[lo] + ((level[lo + 1] ?? level[lo]) - level[lo]) * (f - lo);
        const wave = Math.sin(u * 7 + rc.time * 1.6 * speedOf(rc) + l * 1.4) * 0.5 + 0.5;
        const tall = Math.min(room * 0.95, room * o.size * (0.24 + wave * 0.3 + v * 0.85 * o.energy));
        ctx.drawImage(sheet, (x / w) * sw, inkTop, (slice / w) * sw, inkBox, x, mid - tall / 2, slice, tall);
      }
    }
    ctx.globalAlpha = 1;
  };
}

function topographic() {
  const bands = new Float32Array(5);
  let field = new Float32Array(0);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const b = a.bands;
    [b.bass, b.lowMid, b.mid, b.upperMid, b.treble].forEach((v, i) => (bands[i] = settle(bands[i], v, rc.dt, 0.08, 0.5)));
    const cols = 72;
    const cell = w / cols;
    const rows = Math.max(8, Math.min(140, Math.ceil(h / cell)));
    if (field.length !== (cols + 1) * (rows + 1)) field = new Float32Array((cols + 1) * (rows + 1));
    const t = rc.time * 0.14 * o.energy * speedOf(rc);
    const scale = 3.4 / o.size;
    const ratio = h / w;
    const hills = Array.from(bands, (v, i) => ({
      x: 0.5 + Math.cos(t * (0.8 + i * 0.13) + i * 1.9) * (0.1 + i * 0.075),
      y: ratio * (0.5 + Math.sin(t * (0.7 + i * 0.17) + i * 2.6) * (0.08 + i * 0.075)),
      v: 0.35 + v * 1.5,
    }));
    for (let r = 0, i = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++, i++) {
        const x = c / cols;
        const y = r / cols;
        let z = drift(x * scale, y * scale, t * 1.6) * 0.55 + 0.35;
        for (const hill of hills) {
          const dx = x - hill.x;
          const dy = y - hill.y;
          z += hill.v * Math.exp(-(dx * dx + dy * dy) * 22);
        }
        field[i] = z;
      }
    }
    const levels = Math.round(getNum(rc.config, 'contours', 14));
    for (let l = 0; l < levels; l++) {
      const iso = -0.1 + (l / levels) * 2.1;
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * (cols + 1) + c;
          const tl = field[i] - iso;
          const tr = field[i + 1] - iso;
          const bl = field[i + cols + 1] - iso;
          const br = field[i + cols + 2] - iso;
          const kind = (tl > 0 ? 8 : 0) | (tr > 0 ? 4 : 0) | (br > 0 ? 2 : 0) | (bl > 0 ? 1 : 0);
          if (kind === 0 || kind === 15) continue;
          const x = c * cell;
          const y = r * cell;
          const n = () => [x + (tl / (tl - tr)) * cell, y];
          const s = () => [x + (bl / (bl - br)) * cell, y + cell];
          const e = () => [x + cell, y + (tr / (tr - br)) * cell];
          const wst = () => [x, y + (tl / (tl - bl)) * cell];
          const line = (p: number[], q: number[]) => {
            ctx.moveTo(p[0], p[1]);
            ctx.lineTo(q[0], q[1]);
          };
          if (kind === 1 || kind === 14) line(wst(), s());
          else if (kind === 2 || kind === 13) line(s(), e());
          else if (kind === 3 || kind === 12) line(wst(), e());
          else if (kind === 4 || kind === 11) line(n(), e());
          else if (kind === 6 || kind === 9) line(n(), s());
          else if (kind === 7 || kind === 8) line(wst(), n());
          else {
            line(wst(), kind === 5 ? n() : s());
            line(kind === 5 ? s() : n(), e());
          }
        }
      }
      const high = l / levels;
      const major = l % 4 === 0;
      ctx.strokeStyle = hexToRgba(resolveColor(rc, high * 0.95, high), (major ? 0.95 : 0.5) + a.beatIntensity * 0.05);
      ctx.lineWidth = Math.max(0.8, Math.min(w, h) * (major ? 0.0042 : 0.0021));
      ctx.stroke();
    }
  };
}

function murmuration() {
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const count = Math.round(getNum(rc.config, 'birds', 1100) * (rc.qualityScale < 0.7 ? 0.6 : 1));
    const unit = Math.min(w, h);
    const reach = unit * 0.47 * o.size;
    const reachX = Math.min(w * 0.45, unit * 0.72) * o.size;
    const pulse = 1 + a.bands.bass * 0.22;
    const T = rc.time * 0.42 * o.energy * speedOf(rc);
    // Position depends only on time, so any frame of an export can be drawn on its own
    const place = (i: number, t: number): [number, number, number] => {
      const u = hash(i * 1.31 + rc.seed);
      const v = hash(i * 2.17 + 3);
      const q = hash(i * 3.71 + 9);
      const lag = u * 1.5;
      const angle = v * TAU + t * (0.9 + q * 0.25) + Math.sin(t * 0.8 - lag) * 1.4;
      const r = Math.sqrt(q) * (0.48 + 0.3 * Math.sin(t * 0.9 + v * 5));
      const x = Math.cos(angle) * r + Math.sin(t * 0.73 - lag) * 0.52 + Math.sin(t * 2.3 + v * 9) * 0.07;
      const y = Math.sin(angle * 1.13) * r * 0.62 + Math.sin(t * 1.07 - lag * 1.3) * 0.38 + Math.cos(t * 1.9 + u * 7) * 0.07;
      return [x, y, Math.sin(angle + t)];
    };
    const paths: number[][] = [[], [], [], []];
    for (let i = 0; i < count; i++) {
      const [x, y, z] = place(i, T);
      const [px, py] = place(i, T - 0.02);
      const depth = 0.55 + (z + 1) * 0.4;
      paths[Math.min(3, Math.floor(hash(i * 7.7) * 4))].push(w / 2 + x * reachX * pulse, h / 2 + y * reach * pulse, Math.atan2(y - py, x - px), unit * 0.0068 * depth, Math.sin(rc.time * 11 + i) * 0.5 + 0.5);
    }
    paths.forEach((p, k) => {
      ctx.fillStyle = hexToRgba(resolveColor(rc, k * 0.3, 0.7), 0.88);
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 5) {
        const [x, y, t, s, flap] = [p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4]];
        const c = Math.cos(t);
        const n = Math.sin(t);
        const wing = s * (0.45 + flap * 0.75);
        ctx.moveTo(x + c * s * 1.3, y + n * s * 1.3);
        ctx.lineTo(x - c * s * 0.8 - n * wing, y - n * s * 0.8 + c * wing);
        ctx.lineTo(x - c * s * 0.25, y - n * s * 0.25);
        ctx.lineTo(x - c * s * 0.8 + n * wing, y - n * s * 0.8 - c * wing);
      }
      ctx.fill();
    });
  };
}

function blossomTree() {
  const level = new Float32Array(16);
  type Petal = { x: number; y: number; vx: number; age: number; tone: number };
  let petals: Petal[] = [];
  let born = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    for (let i = 0; i < level.length; i++) level[i] = settle(level[i], sampleBin(a.bins, 0.03 + (i / level.length) * 0.78), rc.dt, 0.05, 0.3);
    const unit = Math.min(w, h * 0.92);
    const depth = Math.round(getNum(rc.config, 'branches', 9));
    const first = unit * 0.2 * o.size;
    const ground = Math.min(h * 0.97, h / 2 + first * 2.25);
    const layers: number[][] = Array.from({ length: depth }, () => []);
    const tips: number[] = [];
    const wind = (Math.sin(rc.time * 0.7) * 0.5 + Math.sin(rc.time * 1.63 + 1) * 0.3) * 0.05 * o.energy * speedOf(rc);
    const open = 0.4 + a.bands.bass * 0.1 * o.energy;
    const grow = (x: number, y: number, angle: number, len: number, d: number, id: number) => {
      const nx = x + Math.cos(angle) * len;
      const ny = y + Math.sin(angle) * len;
      layers[d].push(x, y, nx, ny);
      if (d === depth - 1) {
        tips.push(nx, ny, id);
        return;
      }
      const lean = wind * (d + 1) * 0.55;
      const shrink = 0.725 + hash(id * 1.9 + rc.seed) * 0.05;
      grow(nx, ny, angle - open * (0.8 + hash(id * 2.3) * 0.34) + lean, len * shrink, d + 1, id * 2);
      grow(nx, ny, angle + open * (0.8 + hash(id * 3.1) * 0.34) + lean, len * (1.5 - shrink), d + 1, id * 2 + 1);
    };
    grow(w / 2, ground, -Math.PI / 2 + wind * 0.4, first, 0, 1);
    const wood = mixHex(rc.palette.text, rc.palette.primary, 0.62);
    layers.forEach((seg, d) => {
      ctx.strokeStyle = d < 3 ? wood : mixHex(wood, resolveColor(rc, d / depth, 0.6), (d - 2) / depth);
      ctx.lineWidth = Math.max(0.7, first * 0.105 * Math.pow(0.66, d));
      ctx.beginPath();
      for (let i = 0; i < seg.length; i += 4) {
        ctx.moveTo(seg[i], seg[i + 1]);
        ctx.lineTo(seg[i + 2], seg[i + 3]);
      }
      ctx.stroke();
    });
    for (let tone = 0; tone < 8; tone++) {
      const v = Math.min(1, level[tone * 2]);
      ctx.fillStyle = hexToRgba(resolveColor(rc, tone / 8, v), 0.5 + v * 0.45);
      ctx.beginPath();
      for (let i = 0; i < tips.length; i += 3) {
        if (Math.floor(hash(tips[i + 2] * 1.7) * 8) !== tone) continue;
        const r = first * (0.022 + v * 0.055 * o.energy) * (0.7 + hash(tips[i + 2]) * 0.6);
        ctx.moveTo(tips[i] + r, tips[i + 1]);
        ctx.arc(tips[i], tips[i + 1], r, 0, TAU);
      }
      ctx.fill();
    }
    if (tips.length && (a.beat || a.onset > 0.5) && petals.length < 70) {
      for (let k = 0; k < 4; k++) {
        const id = born++;
        const at = Math.floor(hash(id * 4.3) * (tips.length / 3)) * 3;
        petals.push({ x: tips[at], y: tips[at + 1], vx: (hash(id * 5.1) - 0.4) * unit * 0.12, age: 0, tone: hash(id) });
      }
    }
    petals = petals.filter((p) => p.age < 4.5 && p.y < ground + first * 0.2);
    for (const p of petals) {
      p.age += rc.dt;
      p.y += unit * 0.09 * rc.dt * (0.7 + p.tone * 0.6);
      p.x += (p.vx + Math.sin(rc.time * 2.2 + p.tone * 20) * unit * 0.04) * rc.dt;
      ctx.fillStyle = hexToRgba(resolveColor(rc, p.tone, 0.8), Math.min(0.9, (4.5 - p.age) * 0.7));
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, first * 0.05, first * 0.026, p.age * 2 + p.tone * 6, 0, TAU);
      ctx.fill();
    }
  };
}

function halftoneCover() {
  const N = 64;
  let source: unknown = undefined;
  let tones: Float32Array | null = null;
  let colors: string[] = [];
  let spread = 0;
  const read = (art: NonNullable<VisualizerRenderContext['artwork']>) => {
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    const iw = art.width || N;
    const ih = art.height || N;
    const side = Math.min(iw, ih);
    try {
      g.drawImage(art, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      const t = new Float32Array(N * N);
      const list: string[] = [];
      for (let i = 0; i < N * N; i++) {
        const [r, gr, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
        t[i] = (r * 0.3 + gr * 0.59 + b * 0.11) / 255;
        list.push(`rgb(${r},${gr},${b})`);
      }
      tones = t;
      colors = list;
    } catch {
      tones = null;
    }
  };
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    if (rc.artwork !== source) {
      source = rc.artwork;
      tones = null;
      if (rc.artwork) read(rc.artwork);
    }
    spread = settle(spread, a.beatIntensity, rc.dt, 0.04, 0.3);
    const S = Math.min(w, h) * 0.92 * o.size;
    const n = Math.round(getNum(rc.config, 'dots', 44));
    const step = S / n;
    const own = tones && getBool(rc.config, 'coverColors', true);
    const light = Math.cos(rc.time * 0.4) * 0.16;
    // The dot rows lean 45 degrees, like a printed poster
    const diag = Math.ceil(n * 0.72);
    for (let i = -diag; i <= diag; i++) {
      for (let j = -diag; j <= diag; j++) {
        const u = 0.5 + ((i - j) * 0.7071) / n;
        const v = 0.5 + ((i + j) * 0.7071) / n;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const dist = Math.hypot(u - 0.5, v - 0.5);
        const at = Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N));
        const ripple = Math.sin(dist * 26 - rc.time * 4.5 * speedOf(rc)) * 0.5 + 0.5;
        const band = sampleBin(a.bins, 0.03 + dist * 1.1);
        let tone: number;
        if (tones) tone = 0.18 + tones[at] * 0.85;
        else {
          const ball = 1 - dist / 0.47;
          if (ball <= 0) continue;
          tone = Math.sqrt(ball) * (0.66 - (u - 0.5) * (0.7 + light) - (v - 0.5) * 0.7);
        }
        const r = step * 0.5 * clamp01(tone * (0.72 + band * 0.5 * o.energy) + ripple * (0.05 + spread * 0.3 * o.energy)) * 1.24;
        if (r < step * 0.05) continue;
        ctx.fillStyle = own ? colors[at] : resolveColor(rc, clamp01(dist * 1.5) * 0.95, band);
        ctx.beginPath();
        ctx.arc(w / 2 + (u - 0.5) * S, h / 2 + (v - 0.5) * S, r, 0, TAU);
        ctx.fill();
      }
    }
  };
}

function moireRings() {
  let push = 0;
  let turn = 0;
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    push = settle(push, a.bands.bass * 0.7 + a.beatIntensity * 0.3, rc.dt, 0.07, 0.45);
    turn += rc.dt * (0.25 + a.energy * 0.6) * o.energy * speedOf(rc);
    const R = Math.min(w, h) * 0.41 * o.size;
    const count = Math.round(getNum(rc.config, 'rings', 40));
    const gap = R / count;
    const offset = gap * (1.2 + push * 5.5 * o.energy);
    for (const side of [-1, 1]) {
      const cx = w / 2 + Math.cos(turn) * offset * side;
      const cy = h / 2 + Math.sin(turn) * offset * side;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      for (let i = 0; i <= 4; i++) g.addColorStop(i / 4, resolveColor(rc, ((side > 0 ? i / 4 : 1 - i / 4) * 0.98), 0.7));
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(0.8, gap * (0.4 + push * 0.14));
      ctx.beginPath();
      for (let k = 1; k <= count; k++) {
        const r = k * gap * (1 + (side > 0 ? 0.035 : 0));
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, TAU);
      }
      ctx.stroke();
    }
    if (rc.artwork && getBool(rc.config, 'showArtwork', false)) drawCoverImageInCircle(ctx, rc.artwork, w / 2, h / 2, R * 0.34);
  };
}

function gopuram() {
  const TIERS = 9;
  const level = new Float32Array(TIERS);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    for (let i = 0; i < TIERS; i++) level[i] = settle(level[i], sampleBin(a.bins, 0.02 + (i / TIERS) * 0.72), rc.dt, 0.04, 0.25);
    const wide = w > h * 1.25;
    const towers = wide ? [{ x: 0.2, s: 0.66 }, { x: 0.8, s: 0.66 }, { x: 0.5, s: 1 }] : [{ x: 0.5, s: 1 }];
    const tall = Math.min(h * 0.9, w * (wide ? 0.62 : 1.12)) * Math.min(1.08, o.size);
    const ground = Math.min(h * 0.97, h / 2 + tall * 0.52);
    const stone = mixHex(rc.palette.background, rc.palette.primary, 0.32);
    const halo = ctx.createRadialGradient(w / 2, ground - tall * 0.55, 0, w / 2, ground - tall * 0.55, tall * 0.62);
    halo.addColorStop(0, hexToRgba(resolveColor(rc, 0.3, 0.7), 0.22 + a.beatIntensity * 0.2));
    halo.addColorStop(1, hexToRgba(resolveColor(rc, 0.3, 0.7), 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    for (const tower of towers) {
      const cx = w * tower.x;
      const H = tall * tower.s;
      const baseW = H * 0.58;
      const tierH = (H * 0.8) / TIERS;
      for (let t = 0; t < TIERS; t++) {
        const lower = 1 - (t / TIERS) * 0.68;
        const upper = 1 - ((t + 0.78) / TIERS) * 0.68;
        const y = ground - t * tierH;
        const wl = baseW * lower;
        const wu = baseW * upper;
        const lit = Math.min(1, level[t] * 1.15 * o.energy);
        const col = resolveColor(rc, (t / TIERS) * 0.95, lit);
        ctx.beginPath();
        ctx.moveTo(cx - wl / 2, y);
        ctx.lineTo(cx + wl / 2, y);
        ctx.lineTo(cx + wu / 2, y - tierH * 0.78);
        ctx.lineTo(cx - wu / 2, y - tierH * 0.78);
        ctx.closePath();
        ctx.fillStyle = mixHex(stone, col, 0.12 + lit * 0.2);
        ctx.fill();
        // Cornice
        ctx.fillStyle = mixHex(stone, col, 0.35 + lit * 0.55);
        ctx.beginPath();
        ctx.roundRect(cx - wu / 2 - tierH * 0.16, y - tierH * 0.96, wu + tierH * 0.32, tierH * 0.2, tierH * 0.1);
        ctx.fill();
        const niches = Math.max(3, 11 - t) | 1;
        const nw = (wu * 0.94) / niches;
        for (let k = 0; k < niches; k++) {
          const nx = cx - wu * 0.47 + (k + 0.5) * nw;
          const mid = Math.abs(k - (niches - 1) / 2) / (niches / 2);
          const on = clamp01(lit * 1.7 - mid * 0.85);
          const r = nw * (k === (niches - 1) / 2 ? 0.4 : 0.29);
          ctx.fillStyle = on > 0.03 ? mixHex(mixHex(stone, '#000000', 0.4), mixHex(col, '#fff3d0', 0.35), on) : mixHex(stone, '#000000', 0.4);
          ctx.beginPath();
          ctx.moveTo(nx - r, y - tierH * 0.06);
          ctx.lineTo(nx - r, y - tierH * 0.42);
          ctx.arc(nx, y - tierH * 0.42, r, Math.PI, 0);
          ctx.lineTo(nx + r, y - tierH * 0.06);
          ctx.fill();
        }
      }
      // Barrel roof and the row of kalashas
      const topW = baseW * 0.36;
      const topY = ground - TIERS * tierH;
      const crown = resolveColor(rc, 0.95, 0.9);
      ctx.fillStyle = mixHex(stone, crown, 0.45 + a.beatIntensity * 0.3);
      ctx.beginPath();
      ctx.moveTo(cx - topW / 2, topY + tierH * 0.1);
      ctx.bezierCurveTo(cx - topW * 0.62, topY - H * 0.1, cx + topW * 0.62, topY - H * 0.1, cx + topW / 2, topY + tierH * 0.1);
      ctx.fill();
      ctx.fillStyle = mixHex(rc.palette.accent, '#ffffff', 0.2 + a.bands.treble * 0.4);
      for (let k = -2; k <= 2; k++) {
        const x = cx + (k * topW) / 6;
        const y = topY - H * 0.063 + Math.abs(k) * H * 0.0045;
        const r = H * 0.0095;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.moveTo(x - r * 0.4, y - r * 0.6);
        ctx.lineTo(x, y - r * (3 + a.bands.treble * 1.5));
        ctx.lineTo(x + r * 0.4, y - r * 0.6);
        ctx.fill();
      }
    }
  };
}

function paperCut() {
  const level = new Float32Array(6 * 24);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    const sheets = Math.round(getNum(rc.config, 'sheets', 6));
    const PER = 24;
    const t = rc.time * 0.12 * o.energy * speedOf(rc);
    const sunR = Math.min(w, h) * (0.13 + a.bands.bass * 0.025) * o.size;
    const sunY = h * 0.3;
    ctx.fillStyle = mixHex(rc.palette.accent, '#ffffff', 0.25);
    ctx.shadowColor = hexToRgba(rc.palette.accent, 0.5);
    ctx.shadowBlur = sunR * (0.35 + a.beatIntensity * 0.6);
    ctx.beginPath();
    ctx.arc(w * 0.5, sunY, sunR, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = Math.min(w, h) * 0.022;
    ctx.shadowOffsetY = -Math.min(w, h) * 0.007;
    for (let s = 0; s < sheets; s++) {
      const f = s / Math.max(1, sheets - 1);
      const y0 = h * (0.36 + f * 0.5);
      const ys: number[] = [];
      for (let k = 0; k < PER; k++) {
        const u = k / (PER - 1);
        const i = s * PER + k;
        const bin = sampleBin(a.bins, clamp01(0.62 - f * 0.55 + Math.abs(u - 0.5) * 0.36));
        level[i] = settle(level[i], bin, rc.dt, 0.06, 0.32);
        const hill = drift(u * (2.2 + s * 0.4) + s * 2.7, s * 1.9, t * (1 + f)) * h * 0.05;
        ys.push(y0 + hill - level[i] * h * 0.2 * o.size * (0.75 + 0.25 * Math.sin(k * 1.9 + s)));
      }
      ctx.beginPath();
      ctx.moveTo(-20, h + 40);
      ctx.lineTo(-20, ys[0]);
      for (let k = 0; k < PER - 1; k++) {
        const x = (k / (PER - 1)) * w;
        const nx = ((k + 1) / (PER - 1)) * w;
        ctx.quadraticCurveTo(x, ys[k], (x + nx) / 2, (ys[k] + ys[k + 1]) / 2);
      }
      ctx.lineTo(w + 20, ys[PER - 1]);
      ctx.lineTo(w + 20, h + 40);
      ctx.closePath();
      ctx.fillStyle = mixHex(resolveColor(rc, f * 0.95, 0.6), rc.palette.background, 0.08 + f * 0.42);
      ctx.fill();
    }
  };
}

function skyLanterns() {
  const glow = new Float32Array(8);
  return (rc: VisualizerRenderContext, o: { size: number; energy: number }) => {
    const { ctx, width: w, height: h, analysis: a } = rc;
    for (let i = 0; i < glow.length; i++) glow[i] = settle(glow[i], sampleBin(a.bins, 0.03 + (i / glow.length) * 0.75), rc.dt, 0.05, 0.35);
    const count = Math.round(getNum(rc.config, 'lanterns', 34));
    const unit = Math.min(w, h);
    for (let n = 0; n < count; n++) {
      const depth = n / count;
      const near = 0.3 + Math.pow(depth, 1.6) * 0.9;
      const speed = (0.018 + near * 0.034) * o.energy * speedOf(rc);
      const rise = hash(n * 3.3 + rc.seed) + rc.time * speed;
      const lap = Math.floor(rise);
      const y = h * (1.16 - (rise - lap) * 1.32);
      const x = w * hash(n * 5.9 + lap * 7.1) + Math.sin(rc.time * (0.3 + hash(n) * 0.3) + n) * unit * 0.035;
      const s = unit * 0.068 * near * o.size;
      const v = Math.min(1, glow[n % glow.length]);
      const flame = 0.55 + v * 0.45;
      const col = resolveColor(rc, hash(n * 1.7) * 0.95, v);
      const halo = ctx.createRadialGradient(x, y, s * 0.2, x, y, s * 3.1);
      halo.addColorStop(0, hexToRgba(col, 0.4 * flame));
      halo.addColorStop(1, hexToRgba(col, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(x - s * 3.1, y - s * 3.1, s * 6.2, s * 6.2);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(rc.time * 0.8 + n * 2) * 0.09);
      const paper = ctx.createLinearGradient(0, -s * 1.3, 0, s * 1.1);
      paper.addColorStop(0, mixHex(col, '#000000', 0.32));
      paper.addColorStop(0.62, col);
      paper.addColorStop(1, mixHex(col, '#fff6cf', 0.4 + v * 0.55));
      ctx.fillStyle = paper;
      ctx.beginPath();
      ctx.moveTo(-s * 0.56, s);
      ctx.bezierCurveTo(-s * 1.15, -s * 0.2, -s * 0.95, -s * 1.35, 0, -s * 1.38);
      ctx.bezierCurveTo(s * 0.95, -s * 1.35, s * 1.15, -s * 0.2, s * 0.56, s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,20,0,0.25)';
      ctx.lineWidth = Math.max(0.6, s * 0.03);
      ctx.beginPath();
      for (const k of [-0.42, 0, 0.42]) {
        ctx.moveTo(k * s * 0.6, s);
        ctx.quadraticCurveTo(k * s * 1.9, -s * 0.4, k * s * 0.7, -s * 1.3);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(255,244,206,${(0.55 + v * 0.45).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, s, s * 0.54, s * 0.13, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  };
}

export const CRAFTED_VISUALIZERS: VisualizationPlugin[] = [
  drawnPlugin('special-cymatics', 'Cymatics Plate', 'special', 'Sand jumps on a ringing plate and settles into a new pattern on the beat.', cymatics, {
    tier: 'medium',
    controls: [
      selectControl('plate', 'Plate', [{ label: 'Round', value: 'round' }, { label: 'Square', value: 'square' }], 'round'),
      sliderControl('grains', 'Sand', 800, 5000, 100, 3200, 'Style'),
    ],
  }),
  drawnPlugin('special-ink-marbling', 'Ink Marbling', 'special', 'Drops of ink spread on water and push each other into marbled paper patterns.', inkMarbling, { tier: 'medium' }),
  drawnPlugin('special-ferrofluid', 'Ferrofluid', 'special', 'A black magnetic liquid that grows sharp spikes for every part of the sound.', ferrofluid, {
    controls: [sliderControl('sharpness', 'Spike sharpness', 1.5, 9, 0.5, 5)],
  }),
  drawnPlugin('radial-peacock', 'Peacock Feathers', 'radial', 'A fan of feathers that open their eyes and sway with the melody.', peacock, {
    tier: 'medium',
    controls: [selectControl('spread', 'Spread', [{ label: 'Fan', value: 'fan' }, { label: 'Full circle', value: 'circle' }], 'fan')],
  }),
  drawnPlugin('grid-handloom', 'Handloom Weave', 'grid', 'The song is woven into cloth, thread by thread, with a bright ikat border.', handloom, {
    tier: 'medium',
    controls: [sliderControl('threads', 'Threads', 28, 96, 2, 56, 'Style')],
  }),
  drawnPlugin('special-kinetic-title', 'Kinetic Title', 'special', 'Your song title as giant type that stretches with the sound, in any script.', kineticTitle, {
    controls: [
      sliderControl('lines', 'Lines', 1, 7, 2, 3, 'Layout'),
      toggleControl('capitals', 'Capital letters', true),
    ],
  }),
  drawnPlugin('wave-topographic', 'Contour Map', 'waveform', 'Mountains rise under every part of the sound, drawn as map lines.', topographic, {
    tier: 'medium',
    controls: [sliderControl('contours', 'Lines', 6, 26, 1, 14, 'Style')],
  }),
  drawnPlugin('particles-murmuration', 'Starling Flock', 'particles', 'Hundreds of birds turn and fold through the air as one.', murmuration, {
    tier: 'medium',
    controls: [sliderControl('birds', 'Birds', 200, 1800, 50, 1100, 'Style')],
  }),
  drawnPlugin('special-blossom-tree', 'Blossom Tree', 'special', 'A tree that bends with the bass, blooms with the highs and drops petals on the beat.', blossomTree, {
    tier: 'medium',
    controls: [sliderControl('branches', 'Branches', 6, 11, 1, 9, 'Style')],
  }),
  drawnPlugin('grid-halftone-cover', 'Halftone Cover', 'grid', 'Your cover picture printed in dots that swell with the music.', halftoneCover, {
    tier: 'medium',
    controls: [
      sliderControl('dots', 'Dots across', 20, 72, 2, 44, 'Style'),
      toggleControl('coverColors', 'Use the colors of the cover', true, 'Color'),
    ],
  }),
  drawnPlugin('radial-moire', 'Moiré Rings', 'radial', 'Two sets of fine rings slide over each other and make shimmering patterns.', moireRings, {
    controls: [
      sliderControl('rings', 'Rings', 16, 70, 1, 40, 'Style'),
      toggleControl('showArtwork', 'Cover in the middle', false),
    ],
  }),
  drawnPlugin('bars-gopuram', 'Temple Towers', 'bars', 'A South Indian temple tower that lights up floor by floor with the spectrum.', gopuram),
  drawnPlugin('wave-paper-cut', 'Paper Cut Hills', 'waveform', 'Layers of cut paper that rise and fall like a landscape at sunset.', paperCut, {
    controls: [sliderControl('sheets', 'Sheets', 3, 6, 1, 6, 'Style')],
  }),
  drawnPlugin('particles-sky-lanterns', 'Sky Lanterns', 'particles', 'Paper lanterns drift upward and glow brighter with the song.', skyLanterns, {
    controls: [sliderControl('lanterns', 'Lanterns', 10, 70, 1, 34, 'Style')],
  }),
];
