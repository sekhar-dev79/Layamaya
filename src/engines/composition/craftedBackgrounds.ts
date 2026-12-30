import type { BackgroundStyle } from '@/types';
import type { MusicBackgroundInput } from '@/engines/composition/musicBackgrounds';
import { hexWithAlpha, mixHex, sampleGradientColor } from '@/utils/color';

const TAU = Math.PI * 2;
const hash = (n: number) => {
  const s = Math.sin(n * 78.233 + 2.7) * 43758.5453;
  return s - Math.floor(s);
};

function verticalFill({ ctx, w, h }: MusicBackgroundInput, ...colors: string[]): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glowSpot({ ctx, w, h }: MusicBackgroundInput, x: number, y: number, r: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, hexWithAlpha(color, alpha));
  g.addColorStop(0.5, hexWithAlpha(color, alpha * 0.38));
  g.addColorStop(1, hexWithAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Folded velvet on both sides, a lit stage floor in the middle */
function stageCurtain(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  const cloth = mixHex('#14040a', palette.primary, 0.42);
  verticalFill(i, '#050307', '#0a0609');
  const folds = Math.round(Math.max(11, (w / h) * 17));
  const fw = w / folds;
  for (let k = 0; k < folds; k++) {
    const u = (k + 0.5) / folds;
    const sway = Math.sin(time * 0.35 + k * 0.55) * fw * 0.1;
    const edge = Math.abs(u - 0.5) * 2;
    const g = ctx.createLinearGradient(k * fw + sway, 0, (k + 1) * fw + sway, 0);
    const lit = 0.34 + edge * 0.38;
    g.addColorStop(0, mixHex('#050206', cloth, lit * 0.3));
    g.addColorStop(0.42, mixHex('#050206', cloth, Math.min(1, lit * 1.15)));
    g.addColorStop(0.55, mixHex(cloth, '#ffffff', 0.05 + edge * 0.06));
    g.addColorStop(1, mixHex('#050206', cloth, lit * 0.2));
    ctx.fillStyle = g;
    ctx.fillRect(k * fw + sway - 1, 0, fw + 2, h);
  }
  // Scalloped top border
  const drop = h * 0.075;
  const swags = Math.max(4, Math.round((w / h) * 6));
  const sw = w / swags;
  for (let k = 0; k < swags; k++) {
    const g = ctx.createRadialGradient((k + 0.5) * sw, 0, drop * 0.1, (k + 0.5) * sw, 0, sw * 0.62);
    g.addColorStop(0, mixHex('#050206', cloth, 0.5));
    g.addColorStop(1, mixHex(cloth, '#ffffff', 0.08));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(k * sw, 0);
    ctx.quadraticCurveTo((k + 0.5) * sw, drop * 2.3, (k + 1) * sw, 0);
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(palette.accent, 0.5);
    ctx.lineWidth = Math.max(1, h * 0.0022);
    ctx.stroke();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const spot = ctx.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, Math.hypot(w, h) * 0.42);
  spot.addColorStop(0, hexWithAlpha(mixHex(palette.accent, '#fff4dc', 0.6), 0.3 + a.beatIntensity * 0.12));
  spot.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const floor = ctx.createLinearGradient(0, h * 0.84, 0, h);
  floor.addColorStop(0, 'rgba(0,0,0,0)');
  floor.addColorStop(1, 'rgba(0,0,0,0.8)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.84, w, h * 0.16);
}

function moonlitSea(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  const unit = Math.min(w, h);
  const horizon = h * 0.58;
  const deep = mixHex('#04060d', palette.primary, 0.12);
  verticalFill(i, '#04050b', mixHex(deep, palette.primary, 0.16), deep, '#03040a');
  for (let k = 0; k < 70; k++) {
    const x = hash(k) * w;
    const y = hash(k * 3) * horizon * 0.92;
    ctx.fillStyle = `rgba(255,255,255,${(0.15 + 0.4 * hash(k * 5) * (0.6 + 0.4 * Math.sin(time * 1.4 + k))).toFixed(3)})`;
    const s = unit * (0.0012 + hash(k * 7) * 0.0016);
    ctx.fillRect(x, y, s, s);
  }
  const mr = unit * 0.115;
  const my = h * 0.3;
  const moon = mixHex(palette.accent, '#fffaf0', 0.72);
  glowSpot(i, w / 2, my, mr * 5, moon, 0.32 + a.beatIntensity * 0.1);
  ctx.fillStyle = moon;
  ctx.beginPath();
  ctx.arc(w / 2, my, mr, 0, TAU);
  ctx.fill();
  const sea = ctx.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, mixHex(deep, palette.primary, 0.26));
  sea.addColorStop(1, '#03040a');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, w, h - horizon);
  // The moon's path breaks into strips that widen toward the viewer
  const strips = 44;
  for (let k = 0; k < strips; k++) {
    const t = k / strips;
    const y = horizon + Math.pow(t, 1.6) * (h - horizon);
    const wide = mr * (0.5 + t * 3.1) * (0.45 + 0.55 * hash(k * 3 + Math.floor(time * 1.6 + hash(k) * 4))) * (1 + a.bands.bass * 0.25);
    const off = Math.sin(time * (0.7 + hash(k) * 0.7) + k * 1.7) * mr * 0.3 * (0.3 + t);
    ctx.fillStyle = hexWithAlpha(moon, 0.5 * (1 - t * 0.75));
    ctx.fillRect(w / 2 - wide + off, y, wide * 2, Math.max(1, unit * (0.0018 + t * 0.006)));
  }
  for (let k = 0; k < 26; k++) {
    const t = (k + 0.5) / 26;
    const y = horizon + Math.pow(t, 1.5) * (h - horizon);
    ctx.fillStyle = hexWithAlpha(palette.secondary, 0.09);
    ctx.fillRect(((hash(k * 9) + time * 0.006 * (1 + t)) % 1.2 - 0.1) * w, y, w * (0.05 + t * 0.12), Math.max(1, unit * 0.002));
  }
}

/** A carved stone screen: eight-pointed stars with light behind them */
function lattice(i: MusicBackgroundInput, stone: string, line: string, light: (x: number, y: number) => string): void {
  const { ctx, w, h } = i;
  const size = Math.min(w, h) / 5;
  const cols = Math.ceil(w / size / 2) * 2 + 1;
  const rows = Math.ceil(h / size / 2) * 2 + 1;
  const ox = (w - cols * size) / 2;
  const oy = (h - rows * size) / 2;
  ctx.fillStyle = stone;
  ctx.fillRect(0, 0, w, h);
  const star = (cx: number, cy: number, r: number, points: number, inner: number, turn: number) => {
    ctx.beginPath();
    for (let k = 0; k < points * 2; k++) {
      const t = (k / (points * 2)) * TAU + turn;
      const q = k % 2 ? r * inner : r;
      if (k) ctx.lineTo(cx + Math.cos(t) * q, cy + Math.sin(t) * q);
      else ctx.moveTo(cx + Math.cos(t) * q, cy + Math.sin(t) * q);
    }
    ctx.closePath();
  };
  ctx.lineWidth = Math.max(1, size * 0.018);
  ctx.strokeStyle = line;
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      const cx = ox + (x + 0.5) * size;
      const cy = oy + (y + 0.5) * size;
      ctx.fillStyle = light(cx / w, cy / h);
      star(cx, cy, size * 0.45, 8, 0.72, 0);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = stone;
      star(cx, cy, size * 0.17, 8, 0.6, Math.PI / 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = light((cx + size / 2) / w, (cy + size / 2) / h);
      star(cx + size / 2, cy + size / 2, size * 0.2, 4, 0.52, 0);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function jaaliDark(i: MusicBackgroundInput): void {
  const { palette, analysis: a, time } = i;
  const stone = mixHex('#0b0809', palette.primary, 0.1);
  const warm = mixHex(palette.accent, palette.primary, 0.3);
  const gx = 0.5 + Math.sin(time * 0.14) * 0.16;
  lattice(i, stone, hexWithAlpha(palette.accent, 0.16), (x, y) => {
    const near = Math.max(0, 1 - Math.hypot(x - gx, (y - 0.5) * 0.9) * 1.35);
    return mixHex('#0a0708', warm, Math.min(0.85, near * near * (0.62 + a.beatIntensity * 0.2)));
  });
  const { ctx, w, h } = i;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function jaaliLight(i: MusicBackgroundInput): void {
  const { palette, time } = i;
  const gx = 0.5 + Math.sin(time * 0.14) * 0.16;
  lattice(i, '#fbf8f2', 'rgba(120,96,64,0.24)', (x, y) => {
    const near = Math.max(0, 1 - Math.hypot(x - gx, y - 0.45) * 1.1);
    return mixHex('#eee6d9', mixHex('#fff3df', palette.primary, 0.16), near);
  });
}

function inkMountains(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  const unit = Math.min(w, h);
  verticalFill(i, mixHex('#0b0d13', palette.secondary, 0.1), '#0a0b10');
  const sun = palette.primary;
  glowSpot(i, w * 0.5, h * 0.36, unit * 0.6, sun, 0.24 + a.beatIntensity * 0.08);
  ctx.fillStyle = hexWithAlpha(sun, 0.8);
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.36, unit * 0.12, 0, TAU);
  ctx.fill();
  const layers = 6;
  for (let l = 0; l < layers; l++) {
    const f = l / (layers - 1);
    const base = h * (0.42 + f * 0.42);
    const tall = h * (0.2 - f * 0.055);
    const shift = time * 0.004 * (1 + f * 2);
    const ridge = (u: number) => {
      const x = u * (2.1 + f * 1.4) + l * 3.7 + shift;
      const peak = (p: number) => 1 - Math.abs(Math.sin(p));
      return base - tall * (peak(x * 1.7) * 0.62 + peak(x * 3.9 + 1) * 0.26 + peak(x * 9.1) * 0.08 + peak(x * 21) * 0.03);
    };
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let s = 0; s <= 110; s++) ctx.lineTo((s / 110) * w, ridge(s / 110));
    ctx.lineTo(w, h);
    ctx.closePath();
    const tone = mixHex(mixHex('#3a4152', palette.secondary, 0.28), '#07080c', 0.2 + f * 0.72);
    const g = ctx.createLinearGradient(0, base - tall, 0, base + h * 0.18);
    g.addColorStop(0, tone);
    g.addColorStop(1, mixHex(tone, '#8b93a8', 0.24 * (1 - f)));
    ctx.fillStyle = g;
    ctx.fill();
  }
  for (let k = 0; k < 4; k++) {
    const y = h * (0.52 + k * 0.1);
    const x = (hash(k * 3) + time * 0.006 * (k % 2 ? 1 : -1) + 2) % 1;
    const g = ctx.createRadialGradient(x * w, y * 5, 0, x * w, y * 5, w * 0.55);
    g.addColorStop(0, 'rgba(190,200,220,0.1)');
    g.addColorStop(1, 'rgba(190,200,220,0)');
    ctx.save();
    ctx.scale(1, 0.2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h * 5);
    ctx.restore();
  }
}

/** Long grain lines that bend around a few knots, as on the face of an instrument */
function woodGrain(i: MusicBackgroundInput, base: string[], grain: string, alpha: number, wild: number): void {
  const { ctx, w, h } = i;
  verticalFill(i, ...base);
  const across = Math.max(w, h * 0.7);
  const lines = 120;
  ctx.strokeStyle = grain;
  for (let k = 0; k < lines; k++) {
    const u = k / lines;
    ctx.globalAlpha = alpha * (0.25 + hash(k * 3.1) * 0.75);
    ctx.lineWidth = Math.max(0.6, across * (0.0008 + hash(k * 5.3) * 0.0042));
    ctx.beginPath();
    for (let s = 0; s <= 36; s++) {
      const v = s / 36;
      const bend = Math.sin(v * 3.1 + u * 5) * 0.024 + Math.sin(v * 7.3 + u * 11) * 0.007;
      const pull = Math.exp(-Math.pow((v - 0.3) * 4.2, 2)) * Math.sin(Math.min(1, Math.abs(u - 0.32) * 5) * Math.PI) * Math.sign(u - 0.32) * 0.035;
      const x = (u + (bend + pull) * wild) * (w * 1.08) - w * 0.04;
      if (s) ctx.lineTo(x, v * h);
      else ctx.moveTo(x, 0);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function rosewood(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  woodGrain(i, ['#2a120b', '#3a1a10', '#210d08'], '#0d0403', 0.62, 1.5);
  const x = w * (0.5 + Math.sin(time * 0.18) * 0.32);
  const g = ctx.createLinearGradient(x - w * 0.3, 0, x + w * 0.3, h * 0.25);
  g.addColorStop(0, 'rgba(255,190,120,0)');
  g.addColorStop(0.5, hexWithAlpha(mixHex('#ffbe78', palette.accent, 0.35), 0.13 + a.beatIntensity * 0.05));
  g.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function brushedMetal(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  verticalFill(i, '#17181c', '#202228', '#101114');
  const lines = Math.min(420, Math.round(h / 2));
  for (let k = 0; k < lines; k++) {
    const v = hash(k * 1.9);
    ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${((v - 0.5) * 0.085).toFixed(3)})` : `rgba(0,0,0,${((0.5 - v) * 0.3).toFixed(3)})`;
    ctx.fillRect(0, (k / lines) * h, w, h / lines + 0.5);
  }
  const x = w * (0.5 + Math.sin(time * 0.22) * 0.42);
  const g = ctx.createLinearGradient(x - w * 0.45, 0, x + w * 0.45, 0);
  const shine = mixHex('#dfe6f2', palette.primary, 0.35);
  g.addColorStop(0, hexWithAlpha(shine, 0));
  g.addColorStop(0.5, hexWithAlpha(shine, 0.2 + a.beatIntensity * 0.08));
  g.addColorStop(1, hexWithAlpha(shine, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Large soft areas of the theme's own colors that slide through each other */
function colorFields(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, analysis: a, time } = i;
  ctx.fillStyle = mixHex(palette.background, '#050507', 0.4);
  ctx.fillRect(0, 0, w, h);
  const R = Math.hypot(w, h);
  ctx.save();
  for (let k = 0; k < 6; k++) {
    const t = time * (0.07 + k * 0.012) + k * 1.9;
    const col = sampleGradientColor(palette.gradient, k / 6);
    glowSpot(i, w * (0.5 + Math.cos(t) * 0.44), h * (0.5 + Math.sin(t * 1.27 + k) * 0.44), R * (0.36 + hash(k) * 0.12), mixHex(col, '#050507', 0.22), 0.62 + a.energy * 0.12);
  }
  ctx.restore();
}

function halftone(i: MusicBackgroundInput, back: string[], dot: (t: number) => string, from: 'bottom' | 'corner'): void {
  const { ctx, w, h, analysis: a, time } = i;
  verticalFill(i, ...back);
  const step = Math.min(w, h) / 26;
  const rows = Math.ceil(h / (step * 0.5)) + 1;
  const cols = Math.ceil(w / step) + 1;
  const inks = Array.from({ length: 33 }, (_, k) => dot(k / 32));
  for (let r = 0; r < rows; r++) {
    const y = r * step * 0.5;
    for (let c = 0; c < cols; c++) {
      const x = (c + (r % 2) * 0.5) * step;
      const u = x / w;
      const v = y / h;
      const far = from === 'bottom' ? v + Math.sin(u * 4 + time * 0.4) * 0.07 : (u + v) / 2 + Math.sin((u - v) * 3 + time * 0.4) * 0.05;
      const size = (far - 0.42) * 1.35 + a.bands.bass * 0.06;
      if (size <= 0.03) continue;
      ctx.fillStyle = inks[Math.round(Math.min(1, u) * 32)];
      ctx.beginPath();
      ctx.arc(x, y, step * 0.5 * Math.min(1.02, size), 0, TAU);
      ctx.fill();
    }
  }
}

function watercolor(i: MusicBackgroundInput): void {
  const { ctx, w, h, palette, time } = i;
  verticalFill(i, '#fffdf8', '#faf5ea');
  const unit = Math.min(w, h);
  for (let k = 0; k < 7; k++) {
    const col = mixHex(sampleGradientColor(palette.gradient, k / 7), '#ffffff', 0.34);
    const cx = w * (0.14 + hash(k * 3.1) * 0.72) + Math.sin(time * 0.11 + k) * unit * 0.03;
    const cy = h * ((k + 0.5) / 7) + Math.cos(time * 0.09 + k * 2) * unit * 0.03;
    const r = unit * (0.24 + hash(k * 5.7) * 0.16);
    // Several thin washes leave the darker rim that wet paint dries with
    for (let wash = 0; wash < 4; wash++) {
      ctx.beginPath();
      for (let s = 0; s <= 48; s++) {
        const t = (s / 48) * TAU;
        const rough = 1 + Math.sin(t * 3 + k * 2 + wash) * 0.09 + Math.sin(t * 7 + k * 5 - wash) * 0.045 + Math.sin(t * 13 + wash * 3) * 0.02;
        const q = r * rough * (1 - wash * 0.05);
        const x = cx + Math.cos(t) * q * 1.25;
        const y = cy + Math.sin(t) * q;
        if (s) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = hexWithAlpha(col, 0.13);
      ctx.fill();
      if (wash === 0) {
        ctx.strokeStyle = hexWithAlpha(col, 0.3);
        ctx.lineWidth = Math.max(1, unit * 0.003);
        ctx.stroke();
      }
    }
  }
  for (let k = 0; k < 60; k++) {
    ctx.fillStyle = `rgba(120,100,70,${(0.02 + hash(k) * 0.035).toFixed(3)})`;
    ctx.fillRect(hash(k * 3) * w, hash(k * 7) * h, unit * 0.012 * hash(k * 9), Math.max(1, unit * 0.0012));
  }
}

const DRAW: Partial<Record<BackgroundStyle, (i: MusicBackgroundInput) => void>> = {
  'stage-curtain-dark': stageCurtain,
  'moonlit-sea-dark': moonlitSea,
  'jaali-dark': jaaliDark,
  'ink-mountains-dark': inkMountains,
  'rosewood-dark': rosewood,
  'brushed-metal-dark': brushedMetal,
  'color-fields-dark': colorFields,
  'halftone-fade-dark': (i) => halftone(i, ['#08080c', mixHex('#0b0b12', i.palette.primary, 0.12)], (t) => hexWithAlpha(sampleGradientColor(i.palette.gradient, t), 0.62), 'bottom'),
  'light-jaali': jaaliLight,
  'light-spruce': (i) => woodGrain(i, ['#f3dcb2', '#f0d3a2', '#ecc994'], '#a8743c', 0.34, 0.55),
  'light-watercolor': watercolor,
  'light-halftone': (i) => halftone(i, ['#fffaf0', '#fff4e0'], (t) => hexWithAlpha(mixHex(sampleGradientColor(i.palette.gradient, t), '#ffffff', 0.25), 0.8), 'corner'),
};

/** Backgrounds drawn from materials and places. Returns false for any other style. */
export function renderCraftedBackground(style: BackgroundStyle, input: MusicBackgroundInput): boolean {
  const draw = DRAW[style];
  if (!draw) return false;
  input.ctx.save();
  draw(input);
  input.ctx.restore();
  return true;
}
