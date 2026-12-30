import type {
  VisualizationCategory,
  VisualizationControlSchema,
  VisualizationPlugin,
  VisualizerRenderContext,
} from '@/types';
import { drawRoundedRect, getNum, hexToRgba, resolveColor, sampleBin, sliderControl } from './shared/helpers';

const TAU = Math.PI * 2;

const CONTROLS: VisualizationControlSchema[] = [
  sliderControl('size', 'Size', 0.5, 1.4, 0.02, 1, 'Layout'),
  sliderControl('energy', 'Movement', 0.3, 2, 0.05, 1, 'Animation'),
];

type Draw = (rc: VisualizerRenderContext, o: { size: number; energy: number }) => void;

function plugin(
  id: string,
  name: string,
  category: VisualizationCategory,
  description: string,
  makeDraw: () => Draw,
): VisualizationPlugin {
  return {
    id,
    name,
    category,
    description,
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { size: 1, energy: 1 },
    controls: CONTROLS,
    createRenderer: () => {
      let draw = makeDraw();
      return {
        init: () => {},
        resize: () => {},
        reset: () => {
          draw = makeDraw();
        },
        dispose: () => {},
        render: (rc) => {
          rc.ctx.save();
          rc.ctx.lineCap = 'round';
          rc.ctx.lineJoin = 'round';
          draw(rc, { size: getNum(rc.config, 'size', 1), energy: getNum(rc.config, 'energy', 1) });
          rc.ctx.restore();
        },
      };
    },
  };
}

const disc = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
};

/** Eases quickly up to a hit and slowly back down, like a real drum skin or needle. */
const follow = (now: number, target: number, up: number, down: number) => now + (target - now) * (target > now ? up : down);

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export const INSTRUMENT_VISUALIZERS: VisualizationPlugin[] = [
  plugin('special-tabla', 'Tabla Pair', 'special', 'Two drum heads that ring with every stroke: bass on the left, treble on the right.', () => {
    const level = [0, 0];
    const rings: Array<{ side: number; age: number; power: number }> = [];
    let wait = [0, 0];
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const r = Math.min(w * 0.23, h * 0.32) * o.size;
      const drive = [a.bands.bass * 0.7 + a.beatIntensity * 0.5, a.bands.upperMid * 0.8 + a.bands.treble * 0.6 + a.onset * 0.3];
      wait = wait.map((v) => v - rc.dt);
      drive.forEach((d, i) => {
        if (d > level[i] + 0.14 && wait[i] <= 0) {
          rings.push({ side: i, age: 0, power: Math.min(1, d) });
          wait[i] = 0.12;
        }
        level[i] = follow(level[i], Math.min(1, d), 0.6, 0.1);
      });
      if (rings.length > 14) rings.splice(0, rings.length - 14);
      const cy = h * 0.52;
      const xs = [w * 0.5 - r * 1.12, w * 0.5 + r * 1.02];
      const radii = [r * 1.06, r * 0.86];
      for (const ring of rings) {
        ring.age += rc.dt;
        const t = ring.age / 0.9;
        if (t >= 1) continue;
        ctx.strokeStyle = hexToRgba(resolveColor(rc, ring.side * 0.6, 0.8), (1 - t) * 0.6 * ring.power);
        ctx.lineWidth = 1 + (1 - t) * r * 0.05;
        disc(ctx, xs[ring.side], cy, radii[ring.side] * (1.02 + t * 0.75 * o.energy));
        ctx.stroke();
      }
      xs.forEach((x, i) => {
        const R = radii[i] * (1 + level[i] * 0.035 * o.energy);
        const col = resolveColor(rc, i * 0.6, 0.7);
        disc(ctx, x, cy, R);
        ctx.fillStyle = hexToRgba(col, 0.95);
        ctx.fill();
        ctx.save();
        ctx.setLineDash([R * 0.09, R * 0.06]);
        ctx.lineWidth = R * 0.07;
        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        disc(ctx, x, cy, R * 0.95);
        ctx.stroke();
        ctx.restore();
        const skin = ctx.createRadialGradient(x - R * 0.2, cy - R * 0.25, R * 0.1, x, cy, R * 0.88);
        skin.addColorStop(0, '#fff6e2');
        skin.addColorStop(1, '#cdae7e');
        disc(ctx, x, cy, R * 0.86);
        ctx.fillStyle = skin;
        ctx.fill();
        ctx.strokeStyle = 'rgba(80,50,20,0.28)';
        ctx.lineWidth = R * 0.02;
        disc(ctx, x, cy, R * 0.7);
        ctx.stroke();
        const ex = i === 0 ? x + R * 0.16 : x;
        disc(ctx, ex, cy, R * 0.36);
        ctx.fillStyle = '#17120f';
        ctx.fill();
        disc(ctx, ex, cy, R * 0.36 * level[i]);
        ctx.fillStyle = hexToRgba(col, 0.25 + level[i] * 0.6);
        ctx.fill();
      });
    };
  }),

  plugin('special-piano-roll', 'Piano Notes', 'special', 'Lit notes rise from a keyboard as each pitch range plays.', () => {
    const notes: Array<{ key: number; y: number; len: number; on: boolean; v: number }> = [];
    const KEYS = 28;
    const held = new Array<number>(KEYS).fill(0);
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const kh = h * 0.2 * o.size;
      const top = h - kh;
      const kw = w / KEYS;
      const speed = h * 0.34 * o.energy;
      for (let k = 0; k < KEYS; k++) {
        const t = 0.04 + (k / KEYS) * 0.72;
        const v = sampleBin(a.bins, t);
        const near = (sampleBin(a.bins, t - 0.03) + sampleBin(a.bins, t + 0.03)) / 2;
        const down = v > 0.32 && v > near * 1.02;
        const cur = notes.find((n) => n.key === k && n.on);
        if (down && !cur) notes.push({ key: k, y: 0, len: 2, on: true, v });
        else if (cur && v < 0.24) cur.on = false;
        else if (cur) cur.v = Math.max(cur.v * 0.98, v);
        held[k] = follow(held[k], cur ? v : 0, 0.6, 0.18);
      }
      for (const n of notes) {
        if (n.on) n.len += speed * rc.dt;
        else n.y += speed * rc.dt;
        const y = top - n.y - n.len;
        const fade = Math.max(0, 1 - n.y / top);
        const col = resolveColor(rc, n.key / KEYS, n.v);
        const g = ctx.createLinearGradient(0, y, 0, y + n.len);
        g.addColorStop(0, hexToRgba(col, 0.35 * fade));
        g.addColorStop(1, hexToRgba(col, fade));
        ctx.fillStyle = g;
        drawRoundedRect(ctx, n.key * kw + kw * 0.12, y, kw * 0.76, n.len, kw * 0.2);
        ctx.fill();
      }
      for (let i = notes.length - 1; i >= 0; i--) if (notes[i].y > top || notes[i].len > h * 1.5) notes.splice(i, 1);
      if (notes.length > 160) notes.splice(0, notes.length - 160);
      for (let k = 0; k < KEYS; k++) {
        ctx.fillStyle = '#f4f1ea';
        drawRoundedRect(ctx, k * kw + 0.75, top, kw - 1.5, kh, Math.min(5, kw * 0.14));
        ctx.fill();
        if (held[k] > 0.03) {
          const g = ctx.createLinearGradient(0, top, 0, h);
          const col = resolveColor(rc, k / KEYS, held[k]);
          g.addColorStop(0, hexToRgba(col, Math.min(1, held[k] * 1.6)));
          g.addColorStop(1, hexToRgba(col, held[k] * 0.4));
          ctx.fillStyle = g;
          ctx.fillRect(k * kw + 0.75, top, kw - 1.5, kh);
        }
      }
      ctx.fillStyle = '#141216';
      for (let k = 0; k < KEYS - 1; k++) {
        if (![0, 1, 3, 4, 5].includes(k % 7)) continue;
        drawRoundedRect(ctx, (k + 1) * kw - kw * 0.29, top, kw * 0.58, kh * 0.6, Math.min(4, kw * 0.12));
        ctx.fill();
      }
    };
  }),

  plugin('special-speaker-stack', 'Speaker Stack', 'special', 'Club speakers whose cones physically pump with the bass.', () => {
    let low = 0;
    let high = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      low = follow(low, Math.min(1, a.bands.subBass * 0.6 + a.bands.bass * 0.5 + a.beatIntensity * 0.35), 0.7, 0.16);
      high = follow(high, Math.min(1, a.bands.presence + a.bands.treble), 0.6, 0.2);
      const bh = Math.min(h * 0.92, w * 0.8) * o.size;
      const bw = bh * 0.56;
      const cone = (x: number, y: number, r: number, push: number, t: number) => {
        const col = resolveColor(rc, t, push);
        disc(ctx, x, y, r * 1.12);
        ctx.fillStyle = '#0a090c';
        ctx.fill();
        ctx.lineWidth = r * 0.05;
        ctx.strokeStyle = hexToRgba(col, 0.35 + push * 0.65);
        ctx.stroke();
        const p = 1 + push * 0.07 * o.energy;
        for (let i = 0; i < 4; i++) {
          const rr = r * (1 - i * 0.17) * (i === 0 ? 1 : p);
          const g = ctx.createRadialGradient(x - rr * 0.3, y - rr * 0.35, 0, x, y, rr);
          g.addColorStop(0, i % 2 ? '#3d3945' : '#2c2932');
          g.addColorStop(1, '#151318');
          disc(ctx, x, y, rr);
          ctx.fillStyle = g;
          ctx.fill();
        }
        const cap = r * 0.33 * (1 + push * 0.24 * o.energy);
        const g = ctx.createRadialGradient(x - cap * 0.35, y - cap * 0.4, 0, x, y, cap);
        g.addColorStop(0, hexToRgba(col, 0.95));
        g.addColorStop(1, hexToRgba(col, 0.25 + push * 0.4));
        disc(ctx, x, y, cap);
        ctx.fillStyle = g;
        ctx.fill();
      };
      for (const s of [-1, 1]) {
        const x = w / 2 + s * bw * 0.56;
        const y = h / 2;
        const g = ctx.createLinearGradient(x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2);
        g.addColorStop(0, '#29262f');
        g.addColorStop(1, '#100f13');
        ctx.fillStyle = g;
        drawRoundedRect(ctx, x - bw / 2, y - bh / 2, bw, bh, bw * 0.07);
        ctx.fill();
        cone(x, y - bh * 0.31, bw * 0.17, high, 0.85);
        cone(x, y + bh * 0.13, bw * 0.37, low, s < 0 ? 0.05 : 0.45);
      }
    };
  }),

  plugin('special-vu-meters', 'Analog VU Meters', 'special', 'Warm studio needles for the left and right channels.', () => {
    const needle = [0, 0];
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const stacked = h > w * 1.1;
      const mw = (stacked ? Math.min(w * 0.82, h * 0.7) : Math.min(w * 0.46, h * 1.2)) * o.size;
      const mh = mw * 0.62;
      [a.waveformLeft, a.waveformRight].forEach((wave, i) => {
        let sum = 0;
        for (let k = 0; k < wave.length; k++) sum += wave[k] * wave[k];
        const target = Math.min(1.05, Math.sqrt(sum / Math.max(1, wave.length)) * 2.1 * o.energy + a.beatIntensity * 0.08);
        needle[i] = follow(needle[i], target, 0.22, 0.08);
        const s = i === 0 ? -1 : 1;
        const cx = stacked ? w / 2 : w / 2 + s * mw * 0.53;
        const cy = stacked ? h / 2 + s * mh * 0.56 : h / 2;
        const x = cx - mw / 2;
        const y = cy - mh / 2;
        const face = ctx.createLinearGradient(0, y, 0, y + mh);
        face.addColorStop(0, '#fbeccb');
        face.addColorStop(1, '#e2bd7c');
        ctx.fillStyle = '#17151a';
        drawRoundedRect(ctx, x, y, mw, mh, mw * 0.045);
        ctx.fill();
        ctx.fillStyle = face;
        drawRoundedRect(ctx, x + mw * 0.03, y + mw * 0.03, mw * 0.94, mh - mw * 0.06, mw * 0.03);
        ctx.fill();
        const px = cx;
        const py = y + mh * 1.02;
        const R = mh * 0.72;
        const at = (t: number) => -Math.PI / 2 + (t - 0.5) * 1.5;
        ctx.lineWidth = mw * 0.009;
        ctx.strokeStyle = '#2b2219';
        ctx.beginPath();
        ctx.arc(px, py, R, at(0), at(0.74));
        ctx.stroke();
        ctx.strokeStyle = '#c2321f';
        ctx.lineWidth = mw * 0.02;
        ctx.beginPath();
        ctx.arc(px, py, R, at(0.74), at(1));
        ctx.stroke();
        for (let k = 0; k <= 20; k++) {
          const ang = at(k / 20);
          const len = k % 5 === 0 ? 0.1 : 0.05;
          ctx.strokeStyle = k > 14 ? '#c2321f' : '#2b2219';
          ctx.lineWidth = mw * 0.006;
          ctx.beginPath();
          ctx.moveTo(px + Math.cos(ang) * R, py + Math.sin(ang) * R);
          ctx.lineTo(px + Math.cos(ang) * R * (1 + len), py + Math.sin(ang) * R * (1 + len));
          ctx.stroke();
        }
        const ang = at(needle[i]);
        ctx.strokeStyle = '#17110c';
        ctx.lineWidth = mw * 0.009;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(ang) * mh * 0.12, py + Math.sin(ang) * mh * 0.12);
        ctx.lineTo(px + Math.cos(ang) * R * 1.06, py + Math.sin(ang) * R * 1.06);
        ctx.stroke();
        ctx.fillStyle = '#17151a';
        ctx.fillRect(x + mw * 0.03, y + mh * 0.84, mw * 0.94, mh * 0.1);
        ctx.fillStyle = hexToRgba(resolveColor(rc, i * 0.6, 0.8), needle[i] > 0.74 ? 1 : 0.25);
        disc(ctx, x + mw * 0.9, y + mh * 0.17, mw * 0.018);
        ctx.fill();
      });
    };
  }),

  plugin('special-headphones', 'Headphone Pulse', 'special', 'Headphones with the live waveform running between the ears.', () => {
    let beat = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      beat = follow(beat, a.beatIntensity, 0.6, 0.12);
      const r = Math.min(w * 0.34, h * 0.34) * o.size;
      const cx = w / 2;
      const cy = h * 0.5;
      const grad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
      grad.addColorStop(0, resolveColor(rc, 0, 0.7));
      grad.addColorStop(0.5, resolveColor(rc, 0.5, 0.7));
      grad.addColorStop(1, resolveColor(rc, 0.95, 0.7));
      ctx.strokeStyle = grad;
      ctx.lineWidth = r * 0.12;
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI * 1.02, Math.PI * 1.98);
      ctx.stroke();
      const cupH = r * 0.74 * (1 + beat * 0.05 * o.energy);
      for (const s of [-1, 1]) {
        const x = cx + s * r;
        for (let k = 3; k > 0; k--) {
          ctx.strokeStyle = hexToRgba(resolveColor(rc, s < 0 ? 0 : 0.95, 0.8), (beat * 0.5) / k);
          ctx.lineWidth = r * 0.025;
          ctx.beginPath();
          ctx.arc(x, cy + r * 0.2, cupH * (0.62 + k * 0.17 * (0.6 + beat)), s < 0 ? Math.PI * 0.72 : -Math.PI * 0.28, s < 0 ? Math.PI * 1.28 : Math.PI * 0.28);
          ctx.stroke();
        }
        ctx.fillStyle = resolveColor(rc, s < 0 ? 0 : 0.95, 0.7);
        drawRoundedRect(ctx, x - r * 0.15, cy + r * 0.2 - cupH / 2, r * 0.3, cupH, r * 0.14);
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        drawRoundedRect(ctx, x - s * r * 0.15 - r * 0.045, cy + r * 0.2 - cupH * 0.38, r * 0.09, cupH * 0.76, r * 0.04);
        ctx.fill();
      }
      const from = cx - r * 0.76;
      const span = r * 1.52;
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(2, r * 0.028);
      ctx.beginPath();
      const n = 72;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const v = a.waveform[Math.floor(t * (a.waveform.length - 1))] || 0;
        const y = cy + r * 0.2 + v * r * 0.55 * o.energy * Math.sin(Math.PI * t);
        if (i === 0) ctx.moveTo(from, y);
        else ctx.lineTo(from + t * span, y);
      }
      ctx.stroke();
    };
  }),

  plugin('special-diya-row', 'Diya Lamps', 'special', 'A row of oil lamps. Each flame leans and grows with its own part of the music.', () => {
    const flame = new Array<number>(9).fill(0);
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const n = w > h * 1.2 ? 9 : 5;
      const gap = (w * 0.94) / n;
      const u = Math.min(gap * 0.42, h * 0.16) * o.size;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const mirror = Math.abs(t - 0.5) * 2;
        flame[i] = follow(flame[i], Math.min(1, sampleBin(a.bins, 0.05 + mirror * 0.6) * 0.8 + a.beatIntensity * 0.3), 0.45, 0.12);
        const x = w * 0.03 + gap * (i + 0.5);
        const y = h * 0.66 + Math.pow(mirror, 2) * -h * 0.1;
        const fh = u * (1.1 + flame[i] * 1.9 * o.energy);
        const lean = Math.sin(rc.time * 2.3 + i * 1.7) * u * 0.14 + Math.sin(rc.time * 5.1 + i) * u * 0.05;
        const halo = ctx.createRadialGradient(x, y - fh * 0.5, 0, x, y - fh * 0.5, u * 3.6);
        halo.addColorStop(0, hexToRgba('#ffb347', 0.2 + flame[i] * 0.3));
        halo.addColorStop(1, 'rgba(255,150,50,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(x - u * 3.6, y - fh * 0.5 - u * 3.6, u * 7.2, u * 7.2);
        const tongue = (scale: number, color: string | CanvasGradient) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x - u * 0.44 * scale, y - fh * 0.28 * scale, x - u * 0.14 * scale + lean * 0.4, y - fh * 0.62 * scale, x + lean, y - fh * scale);
          ctx.bezierCurveTo(x + u * 0.16 * scale + lean * 0.4, y - fh * 0.6 * scale, x + u * 0.44 * scale, y - fh * 0.28 * scale, x, y);
          ctx.fill();
        };
        const g = ctx.createLinearGradient(0, y - fh, 0, y);
        g.addColorStop(0, hexToRgba('#ff7a1a', 0.75));
        g.addColorStop(0.55, '#ffb52e');
        g.addColorStop(1, '#ffe9a8');
        tongue(1, g);
        tongue(0.52, 'rgba(255,252,232,0.95)');
        const bowl = ctx.createLinearGradient(0, y, 0, y + u * 0.8);
        bowl.addColorStop(0, resolveColor(rc, t, 0.6));
        bowl.addColorStop(1, '#3a1608');
        ctx.fillStyle = bowl;
        ctx.beginPath();
        ctx.moveTo(x - u, y + u * 0.02);
        ctx.quadraticCurveTo(x, y + u * 0.22, x + u, y + u * 0.02);
        ctx.quadraticCurveTo(x + u * 0.62, y + u * 0.82, x, y + u * 0.82);
        ctx.quadraticCurveTo(x - u * 0.62, y + u * 0.82, x - u, y + u * 0.02);
        ctx.fill();
      }
    };
  }),

  plugin('radial-kolam', 'Kolam Loops', 'radial', 'A dot-and-loop kolam that draws itself and glows on every beat.', () => {
    let glow = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      glow = follow(glow, a.beatIntensity, 0.6, 0.1);
      const R = Math.min(w, h) * 0.42 * o.size;
      ctx.translate(w / 2, h / 2);
      const curve = (k: number, m: number, scale: number, t0: number, width: number, alpha: number) => {
        ctx.beginPath();
        const steps = 360;
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * TAU;
          const wob = 1 + 0.05 * o.energy * sampleBin(a.bins, ((i * 4) % steps) / steps * 0.6);
          const r = R * scale * wob * (0.72 + 0.28 * Math.cos(k * t));
          const ang = t + m * 0.16 * Math.sin(k * t);
          const x = Math.cos(ang) * r;
          const y = Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = hexToRgba(resolveColor(rc, t0, 0.6 + glow * 0.4), alpha);
        ctx.lineWidth = Math.max(1.5, R * width);
        ctx.stroke();
      };
      const pulse = 1 + glow * 0.05 * o.energy;
      ctx.scale(pulse, pulse);
      curve(8, 1.6, 1, 0, 0.016, 0.95);
      curve(8, -1.6, 1, 0.35, 0.016, 0.95);
      curve(8, 1.2, 0.62, 0.6, 0.013, 0.9);
      curve(8, -1.2, 0.62, 0.85, 0.013, 0.9);
      curve(4, 0.9, 0.3, 0.2, 0.012, 0.9);
      for (let ring = 0; ring < 4; ring++) {
        const n = ring === 0 ? 1 : 8;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * TAU + (ring % 2 ? TAU / 16 : 0);
          const rr = [0, 0.3, 0.56, 0.86][ring] * R;
          const v = sampleBin(a.bins, 0.05 + ring * 0.18 + (i / n) * 0.1);
          ctx.fillStyle = hexToRgba('#fffaf0', 0.6 + v * 0.4);
          disc(ctx, Math.cos(ang) * rr, Math.sin(ang) * rr, R * (0.012 + v * 0.022 * o.energy));
          ctx.fill();
        }
      }
    };
  }),

  plugin('radial-record-grooves', 'Record Grooves', 'radial', 'The song is carved into a spinning record as it plays.', () => {
    const history: number[] = [];
    let since = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      since += rc.dt;
      if (since > 0.022 || history.length === 0) {
        history.unshift(Math.min(1, a.rms * 1.1 + a.beatIntensity * 0.4));
        since = 0;
        if (history.length > 900) history.pop();
      }
      const R = Math.min(w, h) * 0.46 * o.size;
      ctx.translate(w / 2, h / 2);
      disc(ctx, 0, 0, R);
      ctx.fillStyle = '#0c0b0e';
      ctx.fill();
      const turn = 150;
      ctx.lineWidth = Math.max(1, R * 0.011);
      let px = 0;
      let py = 0;
      for (let i = 0; i < history.length; i += 2) {
        const t = i / 900;
        const base = R * (0.95 - t * 0.58);
        const ang = -Math.PI / 2 - (i / turn) * TAU;
        const r = base + (history[i] - 0.35) * R * 0.05 * o.energy;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i > 0) {
          ctx.strokeStyle = hexToRgba(resolveColor(rc, t, history[i]), (1 - t * 0.75) * (0.3 + history[i] * 0.7));
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        px = x;
        py = y;
      }
      ctx.save();
      ctx.rotate(rc.time * 1.6);
      ctx.globalAlpha *= 0.1;
      for (const s of [0, Math.PI]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, s, s + 0.32);
        ctx.fill();
      }
      ctx.restore();
      disc(ctx, 0, 0, R * 0.32);
      ctx.fillStyle = resolveColor(rc, 0.1, 0.7);
      ctx.fill();
      disc(ctx, 0, 0, R * 0.32 * (0.6 + a.beatIntensity * 0.18));
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = R * 0.012;
      ctx.stroke();
      disc(ctx, 0, 0, R * 0.03);
      ctx.fillStyle = '#0c0b0e';
      ctx.fill();
    };
  }),

  plugin('radial-synth-sun', 'Synth Sunset', 'radial', 'A striped retro sun rising over a spectrum horizon.', () => {
    let swell = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      swell = follow(swell, a.bands.bass * 0.6 + a.beatIntensity * 0.4, 0.5, 0.1);
      const horizon = h * 0.7;
      const R = Math.min(w * 0.34, h * 0.38) * o.size * (1 + swell * 0.06 * o.energy);
      const cy = horizon - R * 0.62;
      ctx.save();
      disc(ctx, w / 2, cy, R);
      ctx.clip();
      const g = ctx.createLinearGradient(0, cy - R, 0, cy + R);
      g.addColorStop(0, resolveColor(rc, 0.95, 0.9));
      g.addColorStop(1, resolveColor(rc, 0.05, 0.9));
      ctx.fillStyle = g;
      ctx.fillRect(w / 2 - R, cy - R, R * 2, R * 2);
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 7; i++) {
        const p = (i + ((rc.time * 0.35) % 1)) / 7;
        ctx.fillRect(w / 2 - R, cy - R * 0.1 + p * R * 1.15, R * 2, R * 0.015 + p * R * 0.085);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizon, w, h - horizon);
      ctx.clip();
      ctx.clearRect(0, horizon, w, h - horizon);
      ctx.strokeStyle = hexToRgba(resolveColor(rc, 0.3, 0.7), 0.7);
      ctx.lineWidth = Math.max(1, h * 0.003);
      for (let i = -12; i <= 12; i++) {
        ctx.beginPath();
        ctx.moveTo(w / 2 + i * w * 0.03, horizon);
        ctx.lineTo(w / 2 + i * w * 0.2, h);
        ctx.stroke();
      }
      for (let i = 0; i < 9; i++) {
        const p = Math.pow((i + ((rc.time * 0.9 * o.energy) % 1)) / 9, 2.2);
        ctx.beginPath();
        ctx.moveTo(0, horizon + p * (h - horizon));
        ctx.lineTo(w, horizon + p * (h - horizon));
        ctx.stroke();
      }
      ctx.restore();
      const n = 64;
      ctx.fillStyle = resolveColor(rc, 0.5, 0.8);
      ctx.beginPath();
      ctx.moveTo(0, horizon);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const v = sampleBin(a.bins, 0.02 + Math.abs(t - 0.5) * 1.5);
        ctx.lineTo(t * w, horizon - v * h * 0.13 * o.energy);
      }
      ctx.lineTo(w, horizon);
      ctx.closePath();
      ctx.globalAlpha *= 0.85;
      ctx.fill();
    };
  }),

  plugin('wave-voice-note', 'Voice Note Wave', 'waveform', 'Rounded bars that scroll by like a voice message, perfect for vocals and podcasts.', () => {
    const history: number[] = [];
    let since = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const n = Math.max(18, Math.round(w / Math.max(12, Math.min(w, h) * 0.034)));
      while (history.length < n + 2) history.push(0.06 + hash(history.length) * 0.12);
      since += rc.dt;
      const every = 0.07 / o.energy;
      while (since > every) {
        since -= every;
        history.pop();
        history.unshift(Math.min(1, Math.max(0.05, a.rms * 1.25 + a.onset * 0.25)));
      }
      const gap = w / n;
      const shift = (since / every) * gap;
      const bw = gap * 0.56;
      for (let i = 0; i < history.length; i++) {
        const x = w - i * gap - shift;
        const v = history[i];
        const bh = Math.max(bw, v * h * 0.78 * o.size);
        const t = 1 - i / n;
        ctx.fillStyle = hexToRgba(resolveColor(rc, t, v), 0.25 + 0.75 * Math.min(1, Math.max(0, t * 1.4)));
        drawRoundedRect(ctx, x, h / 2 - bh / 2, bw, bh, bw / 2);
        ctx.fill();
      }
    };
  }),

  plugin('wave-liquid', 'Liquid Light', 'waveform', 'Layers of glowing liquid that swell with bass and shimmer with treble.', () => {
    const amp = [0, 0, 0, 0];
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      const drive = [a.bands.bass, a.bands.lowMid, a.bands.mid, a.bands.treble];
      for (let l = 0; l < 4; l++) {
        amp[l] = follow(amp[l], Math.min(1, drive[l] + a.beatIntensity * 0.2), 0.35, 0.07);
        const base = h * (0.42 + l * 0.13);
        const sway = h * (0.035 + amp[l] * 0.13 * o.energy) * o.size;
        const col = resolveColor(rc, l / 3.2, 0.7);
        const g = ctx.createLinearGradient(0, base - sway, 0, h);
        g.addColorStop(0, hexToRgba(col, 0.85));
        g.addColorStop(1, hexToRgba(col, 0.04));
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          const y =
            base +
            Math.sin(t * TAU * (0.9 + l * 0.25) + rc.time * (0.7 + l * 0.22)) * sway +
            Math.sin(t * TAU * 2.3 - rc.time * (1.1 + l * 0.1) + l) * sway * 0.45;
          ctx.lineTo(t * w, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = hexToRgba('#ffffff', 0.12 + amp[l] * 0.4);
        ctx.lineWidth = Math.max(1, h * 0.0035);
        ctx.stroke();
      }
    };
  }),

  plugin('particles-note-rain', 'Floating Notes', 'particles', 'Music notes lift off on each beat and drift upward.', () => {
    const notes: Array<{ x: number; y: number; v: number; s: number; kind: number; t: number; spin: number }> = [];
    let wait = 0;
    let id = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      wait -= rc.dt;
      const calm = notes.length < 7;
      if ((a.beatIntensity > 0.45 || calm) && wait <= 0) {
        for (let k = 0; k < (calm ? 1 : 3); k++) {
          id++;
          notes.push({ x: hash(id) * w, y: calm && hash(id * 7) > 0.3 ? hash(id * 3) * h : h * 1.06, v: 0.12 + hash(id * 5) * 0.16, s: 0.6 + hash(id * 11) * 0.8, kind: id % 3, t: hash(id * 13), spin: hash(id * 17) * 6 });
        }
        wait = calm ? 0.05 : 0.16;
      }
      const u = Math.min(w, h) * 0.034 * o.size;
      for (const n of notes) {
        n.y -= n.v * h * rc.dt * o.energy * (0.7 + a.energy + a.beatIntensity * 0.8);
        const s = u * n.s * (1 + a.beatIntensity * 0.22);
        const x = n.x + Math.sin(rc.time * 0.9 + n.spin) * w * 0.025;
        const fade = Math.min(1, Math.max(0, n.y / (h * 0.22)));
        const col = resolveColor(rc, n.t, 0.8);
        ctx.save();
        ctx.translate(x, n.y);
        ctx.rotate(Math.sin(rc.time * 1.3 + n.spin) * 0.24);
        ctx.fillStyle = hexToRgba(col, fade * 0.95);
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = s * 0.22;
        const head = (hx: number, hy: number) => {
          ctx.save();
          ctx.translate(hx, hy);
          ctx.rotate(-0.4);
          ctx.scale(1.3, 0.92);
          disc(ctx, 0, 0, s * 0.62);
          ctx.fill();
          ctx.restore();
        };
        head(0, 0);
        ctx.beginPath();
        ctx.moveTo(s * 0.72, -s * 0.2);
        ctx.lineTo(s * 0.72, -s * 3.1);
        ctx.stroke();
        if (n.kind === 0) {
          head(s * 2.5, -s * 0.4);
          ctx.beginPath();
          ctx.moveTo(s * 3.22, -s * 0.6);
          ctx.lineTo(s * 3.22, -s * 3.5);
          ctx.stroke();
          ctx.lineWidth = s * 0.55;
          ctx.beginPath();
          ctx.moveTo(s * 0.72, -s * 2.95);
          ctx.lineTo(s * 3.22, -s * 3.35);
          ctx.stroke();
        } else if (n.kind === 1) {
          ctx.lineWidth = s * 0.3;
          ctx.beginPath();
          ctx.moveTo(s * 0.72, -s * 3.05);
          ctx.quadraticCurveTo(s * 1.9, -s * 2.4, s * 1.5, -s * 1.3);
          ctx.stroke();
        }
        ctx.restore();
      }
      for (let i = notes.length - 1; i >= 0; i--) if (notes[i].y < -u * 4) notes.splice(i, 1);
      if (notes.length > 70) notes.splice(0, notes.length - 70);
    };
  }),

  plugin('particles-laser-show', 'Laser Show', 'particles', 'Concert lasers fan out from the stage and snap to new angles on the beat.', () => {
    let aim = 0;
    let target = 0;
    let armed = true;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      if (a.beatIntensity > 0.5 && armed) {
        target += 0.9 + hash(target * 10 + 1) * 1.1;
        armed = false;
      } else if (a.beatIntensity < 0.3) armed = true;
      target += rc.dt * 0.25;
      aim = follow(aim, target, 0.2, 0.2);
      ctx.globalCompositeOperation = 'lighter';
      const len = Math.hypot(w, h) * 1.1;
      const sources = [0.12, 0.5, 0.88];
      sources.forEach((sx, s) => {
        const n = 7;
        for (let i = 0; i < n; i++) {
          const v = sampleBin(a.bins, 0.04 + ((i + s * 2) / (n + 4)) * 0.75);
          const spread = 0.34 + 0.62 * Math.abs(Math.sin(aim * 0.6 + s));
          const ang = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2 * spread * o.size + Math.sin(aim + s * 2.1) * 0.34;
          const x = sx * w;
          const y = h * 1.02;
          const x2 = x + Math.cos(ang) * len;
          const y2 = y + Math.sin(ang) * len;
          const g = ctx.createLinearGradient(x, y, x2, y2);
          const col = resolveColor(rc, (i / n + s * 0.3) % 1, 0.8);
          const power = 0.12 + v * 0.75 * o.energy + a.beatIntensity * 0.2;
          g.addColorStop(0, hexToRgba(col, Math.min(1, power)));
          g.addColorStop(1, hexToRgba(col, 0));
          ctx.strokeStyle = g;
          for (const wide of [Math.max(4, w * 0.013), Math.max(1, w * 0.0025)]) {
            ctx.globalAlpha = wide > 4 ? 0.28 : 1;
            ctx.lineWidth = wide;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        }
      });
      ctx.globalAlpha = 1;
    };
  }),

  plugin('special-concert-crowd', 'Concert Crowd', 'special', 'A crowd jumping in front of the stage lights, hands up on every beat.', () => {
    let jump = 0;
    return (rc, o) => {
      const { ctx, width: w, height: h, analysis: a } = rc;
      jump = follow(jump, a.beatIntensity, 0.45, 0.14);
      const n = 26;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const v = sampleBin(a.bins, 0.02 + Math.abs(t - 0.5) * 1.3);
        const bh = h * (0.12 + v * 0.62 * o.energy);
        const g = ctx.createLinearGradient(0, h * 0.8 - bh, 0, h * 0.8);
        const col = resolveColor(rc, t, v);
        g.addColorStop(0, hexToRgba(col, 0.95));
        g.addColorStop(1, hexToRgba(col, 0.15));
        ctx.fillStyle = g;
        ctx.fillRect((i / n) * w + w * 0.004, h * 0.8 - bh, w / n - w * 0.008, bh);
      }
      const rows = 3;
      for (let r = 0; r < rows; r++) {
        const scale = Math.min(w, h * 1.2) * (0.042 + r * 0.017) * o.size;
        const count = Math.ceil(w / (scale * 1.75)) + 1;
        ctx.fillStyle = ['#17131f', '#0e0b14', '#050408'][r];
        ctx.strokeStyle = ctx.fillStyle;
        for (let i = 0; i < count; i++) {
          const k = i + r * 100;
          const x = (i + hash(k) * 0.5 - 0.2) * scale * 1.75;
          const hop = jump * scale * (0.5 + hash(k * 3) * 0.9) * o.energy;
          const y = h * (0.79 + r * 0.075) - hop + hash(k * 7) * scale * 0.5;
          disc(ctx, x, y, scale * 0.46);
          ctx.fill();
          drawRoundedRect(ctx, x - scale * 0.72, y + scale * 0.44, scale * 1.44, h, scale * 0.5);
          ctx.fill();
          if (hash(k * 11) > 0.45) {
            ctx.lineWidth = scale * 0.27;
            const up = scale * (0.7 + jump * 1.1);
            for (const s of hash(k * 13) > 0.5 ? [-1, 1] : [1]) {
              ctx.beginPath();
              ctx.moveTo(x + s * scale * 0.56, y + scale * 0.75);
              ctx.quadraticCurveTo(x + s * scale * 0.95, y, x + s * scale * (0.62 + Math.sin(rc.time * 2 + k) * 0.1), y - up);
              ctx.stroke();
            }
          }
        }
      }
    };
  }),
];
