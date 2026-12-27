import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  drawRoundedRect,
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
  toggleControl,
} from './shared/helpers';
import { clamp } from '@/utils/format';
import { createSeededRandom } from '@/utils/random';

const PHYSICS_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('bouncePower', 'Bounce Power', 0.4, 2.2, 0.05, 1.15, 'Animation'),
  sliderControl('scale', 'Size Scale', 0.5, 1.8, 0.05, 1, 'Layout'),
  sliderControl('gravity', 'Gravity', 0.5, 2.5, 0.05, 1.25, 'Animation'),
  toggleControl('showReflection', 'Floor Reflection', true, 'Style'),
];

function drawGlossySphere(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  primary: string,
  secondary: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(-0.32, -0.36, 0.08, 0, 0, 1);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.28, primary);
  g.addColorStop(0.85, secondary);
  g.addColorStop(1, hexToRgba('#000000', 0.72));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export const BEAT_PHYSICS_VISUALIZERS: VisualizationPlugin[] = [
  // 87. Bouncing Beat Ball on Floor (Hero requested style!)
  {
    id: 'special-beat-ball-floor',
    name: 'Bouncing Beat Ball on Floor',
    category: 'special',
    description: 'Single glossy 3D-shaded ball bouncing with squash-and-stretch physics, floor shockwave ripples, shadow & reflection on every single beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.2, scale: 1, gravity: 1.35, showReflection: true },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      let yNorm = 0; // 0 = floor, 1 = ceiling
      let vy = 0;
      let squash = 0;
      let lastBeatAt = -10;
      let ripples: Array<{ age: number; maxR: number; strength: number; colT: number }> = [];
      let sparks: Array<{ x: number; y: number; vx: number; vy: number; life: number; colT: number }> = [];
      let rng = createSeededRandom(87);
      return {
        init: (_w, _h, seed) => {
          rng = createSeededRandom(seed + 87);
          yNorm = 0; vy = 0; squash = 0; lastBeatAt = -10; ripples = []; sparks = [];
        },
        reset: () => { yNorm = 0; vy = 0; squash = 0; lastBeatAt = -10; ripples = []; sparks = []; },
        resize: () => {},
        dispose: () => { ripples = []; sparks = []; },
        render: (rc: VisualizerRenderContext) => {
          const { ctx, width, height, analysis, dt } = rc;
          const minDim = Math.min(width, height);
          const power = getNum(rc.config, 'bouncePower', 1.2);
          const sizeScale = getNum(rc.config, 'scale', 1);
          const grav = 3.8 * getNum(rc.config, 'gravity', 1.35);
          const reflect = rc.config.showReflection !== false;

          const floorY = height * 0.78;
          const baseR = minDim * 0.11 * sizeScale;
          const maxBounceH = height * 0.56;
          const cx = width * 0.5;

          // Launch on every single beat (big OR small!) with proportional impulse
          const hitStrength = analysis.beat ? Math.max(0.45, analysis.beatIntensity) : analysis.onset > 0.32 ? analysis.onset * 0.75 : 0;
          if (hitStrength > 0.25 && rc.time - lastBeatAt > 0.11) {
            lastBeatAt = rc.time;
            const targetVy = (1.55 + hitStrength * 1.9) * power;
            if (yNorm < 0.32 || targetVy > vy) {
              vy = Math.max(vy, targetVy);
              squash = Math.min(0.32, 0.14 + hitStrength * 0.2);
              ripples.push({ age: 0, maxR: minDim * (0.3 + hitStrength * 0.38), strength: hitStrength, colT: rng() });
              const sparkCount = Math.round(5 + hitStrength * 10);
              for (let i = 0; i < sparkCount; i++) {
                const a = -Math.PI * (0.15 + rng() * 0.7);
                const spd = (0.3 + rng() * 0.7) * hitStrength * minDim * 0.7;
                sparks.push({ x: cx + (rng() - 0.5) * baseR * 0.6, y: floorY - 4, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life: 0.4 + rng() * 0.35, colT: rng() });
              }
            }
          }

          vy -= grav * dt;
          yNorm += vy * dt;
          if (yNorm <= 0) {
            if (Math.abs(vy) > 0.4) {
              squash = clamp(Math.abs(vy) * 0.12, 0.08, 0.34);
              ripples.push({ age: 0, maxR: minDim * (0.18 + Math.min(0.35, Math.abs(vy) * 0.12)), strength: clamp(Math.abs(vy) * 0.35, 0.2, 0.9), colT: rng() });
              vy = -vy * 0.34;
            } else {
              vy = 0;
            }
            yNorm = 0;
          } else if (yNorm > 1) {
            yNorm = 1;
            vy = -Math.abs(vy) * 0.45;
          }
          squash *= Math.exp(-dt * 11);

          // Glossy stage floor line & gradient
          const floorG = ctx.createLinearGradient(0, floorY, 0, height);
          floorG.addColorStop(0, hexToRgba(rc.palette.primary, 0.2 + analysis.beatIntensity * 0.18));
          floorG.addColorStop(1, 'transparent');
          ctx.fillStyle = floorG;
          ctx.fillRect(0, floorY, width, height - floorY);
          ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.45 + analysis.beatIntensity * 0.4);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(width * 0.06, floorY);
          ctx.lineTo(width * 0.94, floorY);
          ctx.stroke();

          // Expanding floor shockwave ripples
          ripples = ripples.filter((rp) => rp.age < 0.75);
          for (const rp of ripples) {
            rp.age += dt;
            const p = rp.age / 0.75;
            const rx = baseR * 0.6 + p * rp.maxR;
            const ry = rx * 0.22;
            ctx.strokeStyle = hexToRgba(resolveColor(rc, rp.colT, rp.strength), (1 - p) * (0.55 + rp.strength * 0.4));
            ctx.lineWidth = Math.max(1.2, (1 - p) * (2.5 + rp.strength * 3.5));
            ctx.beginPath();
            ctx.ellipse(cx, floorY, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Contact shadow shrinks as ball rises
          const shadowScale = clamp(1 - yNorm * 0.68, 0.24, 1);
          ctx.fillStyle = `rgba(0,0,0,${(0.55 * shadowScale).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(cx, floorY + 2, baseR * 1.1 * shadowScale, baseR * 0.22 * shadowScale, 0, 0, Math.PI * 2);
          ctx.fill();

          // Squash & stretch deformation
          const velStretch = clamp(Math.abs(vy) * 0.08, 0, 0.22);
          const rx = baseR * (1 + squash - velStretch * 0.55);
          const ry = baseR * (1 - squash * 0.72 + velStretch);
          const ballY = floorY - ry - yNorm * maxBounceH;
          const c1 = resolveColor(rc, 0.15, analysis.beatIntensity);
          const c2 = resolveColor(rc, 0.75, analysis.rms);

          // Outer reactive aura
          const auraR = Math.max(rx, ry) * (1.85 + analysis.beatIntensity * 0.9);
          const aura = ctx.createRadialGradient(cx, ballY, rx * 0.3, cx, ballY, auraR);
          aura.addColorStop(0, hexToRgba(c1, 0.34 + analysis.beatIntensity * 0.25));
          aura.addColorStop(1, 'transparent');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(cx, ballY, auraR, 0, Math.PI * 2);
          ctx.fill();

          // Floor reflection
          if (reflect) {
            ctx.save();
            ctx.globalAlpha *= 0.26 * shadowScale;
            drawGlossySphere(ctx, cx, floorY + ry + yNorm * maxBounceH * 0.42, rx, ry * 0.85, c1, c2);
            ctx.restore();
          }

          drawGlossySphere(ctx, cx, ballY, rx, ry, c1, c2);

          // Impact micro-sparks
          sparks = sparks.filter((s) => s.life > 0);
          for (const s of sparks) {
            s.life -= dt;
            s.vy += grav * minDim * 0.22 * dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            ctx.fillStyle = hexToRgba(resolveColor(rc, s.colT, s.life), clamp(s.life * 2, 0, 1));
            ctx.beginPath();
            ctx.arc(s.x, s.y, 2.5 + s.life * 3, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  },

  // 88. Stereo Twin Beat Balls
  {
    id: 'special-twin-beat-balls',
    name: 'Stereo Beat Balls',
    category: 'special',
    description: 'Left bass ball & right treble ball bouncing independently on a reflective stage with elastic energy tether.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.15, scale: 0.9, gravity: 1.25, showReflection: true },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      let yL = 0, vyL = 0, yR = 0, vyR = 0;
      return {
        init: () => { yL = 0; vyL = 0; yR = 0; vyR = 0; },
        reset: () => { yL = 0; vyL = 0; yR = 0; vyR = 0; },
        resize: () => {},
        dispose: () => {},
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const minDim = Math.min(width, height);
          const floorY = height * 0.78;
          const r = minDim * 0.085 * getNum(rc.config, 'scale', 0.9);
          const grav = 3.9 * getNum(rc.config, 'gravity', 1.25);
          const pwr = getNum(rc.config, 'bouncePower', 1.15);
          const maxH = height * 0.5;

          const kickL = Math.max(analysis.bands.bass, analysis.beatIntensity * 0.9);
          const kickR = Math.max(analysis.bands.mid * 0.7 + analysis.bands.treble * 0.6, analysis.onset * 0.85);
          if (kickL > 0.25 && yL < 0.25) vyL = Math.max(vyL, (1.1 + kickL * 2.1) * pwr);
          if (kickR > 0.2 && yR < 0.3) vyR = Math.max(vyR, (0.9 + kickR * 2.0) * pwr);

          vyL -= grav * dt; yL += vyL * dt;
          if (yL <= 0) { yL = 0; vyL = Math.abs(vyL) > 0.3 ? -vyL * 0.32 : 0; }
          if (yL > 1) { yL = 1; vyL = -Math.abs(vyL) * 0.4; }

          vyR -= grav * dt; yR += vyR * dt;
          if (yR <= 0) { yR = 0; vyR = Math.abs(vyR) > 0.3 ? -vyR * 0.32 : 0; }
          if (yR > 1) { yR = 1; vyR = -Math.abs(vyR) * 0.4; }

          const xL = width * 0.32;
          const xR = width * 0.68;
          const byL = floorY - r - yL * maxH;
          const byR = floorY - r - yR * maxH;

          // Floor line
          ctx.strokeStyle = hexToRgba(rc.palette.text, 0.25 + analysis.beatIntensity * 0.35);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(width * 0.08, floorY);
          ctx.lineTo(width * 0.92, floorY);
          ctx.stroke();

          // Connecting elastic arc
          ctx.strokeStyle = hexToRgba(rc.palette.accent, 0.55 + analysis.beatIntensity * 0.35);
          ctx.lineWidth = 2 + analysis.beatIntensity * 2.5;
          ctx.beginPath();
          ctx.moveTo(xL, byL);
          ctx.quadraticCurveTo(width * 0.5, (byL + byR) * 0.5 - analysis.energy * 90, xR, byR);
          ctx.stroke();

          drawGlossySphere(ctx, xL, byL, r * (1 + analysis.bands.bass * 0.14), r * (1 + analysis.bands.bass * 0.1), rc.palette.primary, rc.palette.accent);
          drawGlossySphere(ctx, xR, byR, r * (1 + analysis.bands.treble * 0.14), r * (1 + analysis.bands.treble * 0.1), rc.palette.secondary, rc.palette.primary);

          if (rc.config.showReflection !== false) {
            ctx.save();
            ctx.globalAlpha *= 0.22;
            drawGlossySphere(ctx, xL, floorY + r + yL * maxH * 0.35, r, r * 0.85, rc.palette.primary, rc.palette.accent);
            drawGlossySphere(ctx, xR, floorY + r + yR * maxH * 0.35, r, r * 0.85, rc.palette.secondary, rc.palette.primary);
            ctx.restore();
          }
        },
      };
    },
  },

  // 89. Beat Pendulum Cradle
  {
    id: 'special-pendulum-wave',
    name: 'Beat Pendulum Cradle',
    category: 'special',
    description: 'Row of suspended luminous spheres swinging harmoniously in wave motion powered by every frequency band.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.1, scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const count = 9;
        const topY = height * 0.16;
        const span = width * 0.78;
        const startX = width * 0.11;
        const slot = span / (count - 1);
        const r = Math.max(8, Math.min(26, slot * 0.32 * getNum(rc.config, 'scale', 1)));
        const pwr = getNum(rc.config, 'bouncePower', 1.1);

        // Top anchor bar
        ctx.strokeStyle = hexToRgba(rc.palette.text, 0.3);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(startX - 20, topY);
        ctx.lineTo(startX + span + 20, topY);
        ctx.stroke();

        for (let i = 0; i < count; i++) {
          const t = i / (count - 1);
          const ax = startX + i * slot;
          const v = sampleBin(analysis.bins, t);
          const len = height * (0.34 + t * 0.24);
          const swing = Math.sin(rc.time * (1.8 + i * 0.22)) * (0.08 + v * 0.34 + analysis.beatIntensity * 0.16) * pwr;
          const bx = ax + Math.sin(swing) * len;
          const by = topY + Math.cos(swing) * len;
          const col = resolveColor(rc, t, v);

          ctx.strokeStyle = hexToRgba(col, 0.45);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ax, topY);
          ctx.lineTo(bx, by);
          ctx.stroke();

          drawGlossySphere(ctx, bx, by, r * (0.85 + v * 0.35), r * (0.85 + v * 0.35), col, rc.palette.background || '#050507');
        }
      },
    }),
  },

  // 90. Cardiac ECG Beat Pulse
  {
    id: 'special-heartbeat-pulse',
    name: 'Heartbeat ECG Pulse',
    category: 'special',
    description: 'Razor-sharp glowing ECG pulse monitor spiking cleanly on every single detected beat with a beating core marker.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.2, scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      const len = 140;
      let hist = new Float32Array(len);
      let spikeTimer = 0;
      return {
        init: () => { hist = new Float32Array(len); spikeTimer = 0; },
        reset: () => { hist.fill(0); spikeTimer = 0; },
        resize: () => {},
        dispose: () => {},
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const cy = height * 0.5;
          const amp = height * 0.26 * getNum(rc.config, 'bouncePower', 1.2);
          if (analysis.beat && spikeTimer <= 0) {
            spikeTimer = 0.16;
          }
          let val = (analysis.waveform[0] ?? 0) * 0.14;
          if (spikeTimer > 0) {
            const p = spikeTimer / 0.16;
            if (p > 0.72) val = -0.35 * analysis.beatIntensity;
            else if (p > 0.42) val = 1.0 * Math.max(0.45, analysis.beatIntensity);
            else if (p > 0.2) val = -0.58 * analysis.beatIntensity;
            else val = 0.25 * analysis.beatIntensity;
            spikeTimer -= dt;
          }
          hist.copyWithin(0, 1);
          hist[len - 1] = val;

          ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.14);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, cy);
          ctx.lineTo(width, cy);
          ctx.stroke();

          ctx.save();
          ctx.lineJoin = 'round';
          const col = resolveColor(rc, 0.25, analysis.beatIntensity);
          ctx.beginPath();
          for (let i = 0; i < len; i++) {
            const x = (i / (len - 1)) * width * 0.94;
            const y = cy - hist[i] * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexToRgba(col, 0.28);
          ctx.lineWidth = 8;
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.restore();

          // Leading pulse orb
          const hx = width * 0.94;
          const hy = cy - hist[len - 1] * amp;
          drawGlossySphere(ctx, hx, hy, 8 + analysis.beatIntensity * 10, 8 + analysis.beatIntensity * 10, '#ffffff', col);
        },
      };
    },
  },

  // 91. MPC Beat Pad Controller
  {
    id: 'special-drum-pad-grid',
    name: 'Beat Pad Controller',
    category: 'special',
    description: '4×4 glowing studio drum pad grid flashing individual frequency zones on every beat and percussion transient.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const size = Math.min(width, height) * 0.84 * getNum(rc.config, 'scale', 1);
        const startX = (width - size) * 0.5;
        const startY = (height - size) * 0.5;
        const gap = size * 0.04;
        const pad = (size - gap * 5) / 4;

        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const idx = r * 4 + c;
            const binT = idx / 15;
            const v = clamp(sampleBin(analysis.bins, binT) * 1.1 + (analysis.beat && idx % 3 === 0 ? analysis.beatIntensity * 0.45 : 0), 0, 1);
            const x = startX + gap + c * (pad + gap);
            const y = startY + gap + r * (pad + gap);
            const col = resolveColor(rc, binT, v);

            ctx.fillStyle = hexToRgba(col, 0.14 + v * 0.78);
            drawRoundedRect(ctx, x, y, pad, pad, 12);
            ctx.strokeStyle = hexToRgba(col, 0.4 + v * 0.6);
            ctx.lineWidth = 2 + v * 2;
            ctx.beginPath();
            ctx.roundRect(x, y, pad, pad, 12);
            ctx.stroke();

            if (v > 0.45) {
              ctx.fillStyle = hexToRgba('#ffffff', (v - 0.45) * 0.55);
              drawRoundedRect(ctx, x + pad * 0.18, y + pad * 0.18, pad * 0.64, pad * 0.64, 8);
            }
          }
        }
      },
    }),
  },

  // 92. Liquid Plasma Beat Orb
  {
    id: 'special-equalizer-orb',
    name: 'Liquid Plasma Beat Orb',
    category: 'special',
    description: 'Single levitating glossy liquid orb above a glowing floor ring, rippling its organic silhouette on every beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.1, scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const minDim = Math.min(width, height);
        const cx = width * 0.5;
        const cy = height * 0.45 - Math.sin(rc.time * 1.4) * 10 - analysis.beatIntensity * 14;
        const floorY = height * 0.79;
        const rBase = minDim * 0.2 * getNum(rc.config, 'scale', 1) * (1 + analysis.beatIntensity * 0.12);

        // Floor glowing ring
        ctx.strokeStyle = hexToRgba(rc.palette.secondary, 0.35 + analysis.beatIntensity * 0.5);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(cx, floorY, rBase * (1.2 + analysis.beatIntensity * 0.3), rBase * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Morphing liquid silhouette
        const pts = 72;
        ctx.beginPath();
        for (let i = 0; i <= pts; i++) {
          const a = ((i % pts) / pts) * Math.PI * 2;
          const v = sampleBin(analysis.bins, Math.abs(Math.sin(a * 1.5)));
          const wobble = Math.sin(a * 4 + rc.time * 3.5) * 0.05 + v * 0.22 * getNum(rc.config, 'bouncePower', 1.1);
          const rr = rBase * (1 + wobble);
          const x = cx + Math.cos(a) * rr;
          const y = cy + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createRadialGradient(cx - rBase * 0.32, cy - rBase * 0.32, rBase * 0.1, cx, cy, rBase * 1.25);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.28, rc.palette.primary);
        g.addColorStop(0.75, rc.palette.secondary);
        g.addColorStop(1, rc.palette.background || '#050507');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = hexToRgba('#ffffff', 0.35 + analysis.beatIntensity * 0.45);
        ctx.lineWidth = 2;
        ctx.stroke();
      },
    }),
  },

  // 93. Floor Bounce Particles
  {
    id: 'particles-bounce-dots',
    name: 'Floor Bounce Spheres',
    category: 'particles',
    description: 'Dozen luminous spheres hopping across a glossy reflective stage floor triggered by every frequency peak.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.2, scale: 1, gravity: 1.3 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      const count = 18;
      let y = new Float32Array(count);
      let vy = new Float32Array(count);
      return {
        init: () => { y = new Float32Array(count); vy = new Float32Array(count); },
        reset: () => { y.fill(0); vy.fill(0); },
        resize: () => {},
        dispose: () => {},
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const floorY = height * 0.78;
          const maxH = height * 0.5;
          const grav = 3.5 * getNum(rc.config, 'gravity', 1.3);
          const pwr = getNum(rc.config, 'bouncePower', 1.2);
          const slot = (width * 0.86) / count;
          const r = Math.max(5, slot * 0.32 * getNum(rc.config, 'scale', 1));

          ctx.strokeStyle = hexToRgba(rc.palette.primary, 0.35 + analysis.beatIntensity * 0.3);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(width * 0.05, floorY);
          ctx.lineTo(width * 0.95, floorY);
          ctx.stroke();

          for (let i = 0; i < count; i++) {
            const t = i / (count - 1);
            const energy = sampleBin(analysis.bins, t);
            const impulse = (analysis.beat ? 0.5 + analysis.beatIntensity * 0.9 : 0) + energy * 1.45;
            if (y[i] < 0.08 && impulse > 0.3) {
              vy[i] = Math.max(vy[i], impulse * 1.55 * pwr);
            }
            vy[i] -= grav * dt;
            y[i] += vy[i] * dt;
            if (y[i] < 0) { y[i] = 0; vy[i] = -vy[i] * 0.25; }
            if (y[i] > 1) { y[i] = 1; vy[i] = -Math.abs(vy[i]) * 0.3; }

            const cx = width * 0.07 + i * slot + slot * 0.5;
            const cy = floorY - r - y[i] * maxH;
            const col = resolveColor(rc, t, energy);
            drawGlossySphere(ctx, cx, cy, r, r, col, rc.palette.background || '#050507');
            ctx.save();
            ctx.globalAlpha *= 0.2;
            drawGlossySphere(ctx, cx, floorY + r + y[i] * maxH * 0.3, r, r * 0.75, col, rc.palette.background || '#050507');
            ctx.restore();
          }
        },
      };
    },
  },

  // 94. Concentric Beat Shockwaves
  {
    id: 'particles-shockwave-rings',
    name: 'Beat Shockwave Rings',
    category: 'particles',
    description: 'Clean cinematic expanding sonar rings spawned on every single beat — small rings for soft taps, wide rings for heavy drops.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1, scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      let rings: Array<{ age: number; maxLife: number; strength: number; colT: number }> = [];
      let lastHit = -10;
      return {
        init: () => { rings = []; lastHit = -10; },
        reset: () => { rings = []; lastHit = -10; },
        resize: () => {},
        dispose: () => { rings = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const maxR = Math.hypot(width, height) * 0.52 * getNum(rc.config, 'scale', 1);

          if ((analysis.beat || analysis.onset > 0.35) && rc.time - lastHit > 0.13) {
            lastHit = rc.time;
            rings.push({
              age: 0,
              maxLife: 0.75 + analysis.beatIntensity * 0.55,
              strength: Math.max(0.35, analysis.beatIntensity),
              colT: (rc.time * 0.4) % 1,
            });
            if (rings.length > 18) rings.shift();
          }

          rings = rings.filter((r) => r.age < r.maxLife);
          for (const rg of rings) {
            rg.age += dt;
            const p = rg.age / rg.maxLife;
            const radius = 12 + p * maxR * (0.55 + rg.strength * 0.5);
            const alpha = (1 - p) * (0.4 + rg.strength * 0.6);
            ctx.strokeStyle = hexToRgba(resolveColor(rc, rg.colT, rg.strength), alpha);
            ctx.lineWidth = Math.max(1.2, (1 - p) * (2 + rg.strength * 6));
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Center beat dot
          const dotR = Math.min(width, height) * (0.045 + analysis.beatIntensity * 0.035);
          drawGlossySphere(ctx, cx, cy, dotR, dotR, rc.palette.primary, rc.palette.secondary);
        },
      };
    },
  },

  // 95. Stage Floor Reflection Bars
  {
    id: 'bars-floor-reflection',
    name: 'Stage Reflection Bars',
    category: 'bars',
    description: 'Concert-stage vertical equalizer standing cleanly on a glossy mirrored horizon floor.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const count = 48;
        const horizonY = height * 0.66;
        const maxH = height * 0.48 * getNum(rc.config, 'scale', 1);
        const slot = (width * 0.92) / count;
        const bw = Math.max(2, slot * 0.68);
        const startX = width * 0.04;

        ctx.strokeStyle = hexToRgba(rc.palette.text, 0.25 + analysis.beatIntensity * 0.35);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(width, horizonY);
        ctx.stroke();

        for (let i = 0; i < count; i++) {
          const t = i / (count - 1);
          const v = sampleBin(analysis.bins, t);
          const h = Math.max(4, v * maxH);
          const x = startX + i * slot + (slot - bw) * 0.5;
          const col = resolveColor(rc, t, v);
          ctx.fillStyle = col;
          drawRoundedRect(ctx, x, horizonY - h, bw, h, 3);
          const rg = ctx.createLinearGradient(0, horizonY, 0, horizonY + h * 0.52);
          rg.addColorStop(0, hexToRgba(col, 0.42));
          rg.addColorStop(1, 'transparent');
          ctx.fillStyle = rg;
          ctx.fillRect(x, horizonY + 2, bw, h * 0.52);
        }
      },
    }),
  },

  // 96. Gravity Drop Equalizer Blocks
  {
    id: 'bars-gravity-blocks',
    name: 'Gravity Drop Towers',
    category: 'bars',
    description: 'Physics-weighted floating equalizer towers popping up on every beat and settling smoothly under gravity.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.1, gravity: 1.3 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => {
      const count = 28;
      let pos = new Float32Array(count);
      let vel = new Float32Array(count);
      return {
        init: () => { pos = new Float32Array(count); vel = new Float32Array(count); },
        reset: () => { pos.fill(0); vel.fill(0); },
        resize: () => {},
        dispose: () => {},
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const baseY = height * 0.88;
          const maxH = height * 0.68;
          const slot = (width * 0.9) / count;
          const bw = Math.max(4, slot * 0.72);
          const grav = 2.6 * getNum(rc.config, 'gravity', 1.3);

          for (let i = 0; i < count; i++) {
            const t = i / (count - 1);
            const target = sampleBin(analysis.bins, t);
            if (target > pos[i]) {
              pos[i] = target;
              vel[i] = 0.25 + analysis.beatIntensity * 0.4;
            } else {
              vel[i] -= grav * dt;
              pos[i] += vel[i] * dt;
              if (pos[i] < 0) { pos[i] = 0; vel[i] = 0; }
            }
            const x = width * 0.05 + i * slot + (slot - bw) * 0.5;
            const col = resolveColor(rc, t, pos[i]);
            const blocks = Math.max(1, Math.round(pos[i] * 12));
            const bh = maxH / 12;
            for (let b = 0; b < blocks; b++) {
              ctx.fillStyle = b === blocks - 1 ? '#ffffff' : hexToRgba(col, 0.35 + (b / 12) * 0.65);
              drawRoundedRect(ctx, x, baseY - (b + 1) * bh + 2, bw, Math.max(3, bh - 4), 4);
            }
          }
        },
      };
    },
  },

  // 97. Beat Metronome Clock Dial
  {
    id: 'radial-beat-clock',
    name: 'Beat Metronome Dial',
    category: 'radial',
    description: 'Precision radial clock dial whose ticks light up and swing a glowing metronome needle on every beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const minDim = Math.min(width, height);
        const cx = width * 0.5;
        const cy = height * 0.5;
        const r = minDim * 0.32 * getNum(rc.config, 'scale', 1);

        const ticks = 60;
        for (let i = 0; i < ticks; i++) {
          const a = (i / ticks) * Math.PI * 2 - Math.PI * 0.5;
          const v = sampleBin(analysis.bins, i / ticks);
          const isMajor = i % 5 === 0;
          const inner = r * (isMajor ? 0.86 : 0.92);
          const outer = r + v * minDim * 0.08 + analysis.beatIntensity * (isMajor ? 14 : 6);
          ctx.strokeStyle = resolveColor(rc, i / ticks, v);
          ctx.lineWidth = isMajor ? 3.2 : 1.5;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
          ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
          ctx.stroke();
        }

        // Sweeping metronome hand synced to beat energy
        const handA = rc.time * 2.1 - Math.PI * 0.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(handA) * r * 0.78, cy + Math.sin(handA) * r * 0.78);
        ctx.stroke();
        drawGlossySphere(ctx, cx, cy, 12 + analysis.beatIntensity * 12, 12 + analysis.beatIntensity * 12, rc.palette.primary, rc.palette.secondary);
      },
    }),
  },

  // 98. Orbiting Waveform Orb
  {
    id: 'radial-sound-wave-ball',
    name: 'Waveform Halo Orb',
    category: 'radial',
    description: 'Glossy minimal center sphere surrounded tightly by a double beat-reactive waveform halo ring.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const minDim = Math.min(width, height);
        const cx = width * 0.5;
        const cy = height * 0.5;
        const rBase = minDim * 0.16 * getNum(rc.config, 'scale', 1) * (1 + analysis.beatIntensity * 0.12);
        const wf = analysis.waveform;

        for (let ring = 0; ring < 2; ring++) {
          const ringR = rBase * (1.28 + ring * 0.34);
          ctx.beginPath();
          for (let i = 0; i <= 140; i++) {
            const t = (i % 140) / 140;
            const s = wf[Math.floor(t * (wf.length - 1))] ?? 0;
            const a = t * Math.PI * 2 + rc.time * (ring === 0 ? 0.5 : -0.4);
            const rr = ringR + s * minDim * (ring === 0 ? 0.08 : 0.05) + analysis.beatIntensity * 10;
            const x = cx + Math.cos(a) * rr;
            const y = cy + Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = ring === 0 ? rc.palette.primary : rc.palette.secondary;
          ctx.lineWidth = ring === 0 ? 3.2 : 2;
          ctx.stroke();
        }

        drawGlossySphere(ctx, cx, cy, rBase, rBase, rc.palette.primary, rc.palette.secondary);
      },
    }),
  },

  // 99. Guitar String Vibrations
  {
    id: 'wave-string-pluck',
    name: 'Acoustic String Pluck',
    category: 'waveform',
    description: 'Six taut instrument strings vibrating dynamically at low-to-high frequency bands whenever plucked by a beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { bouncePower: 1.15 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const bands = [
          analysis.bands.subBass,
          analysis.bands.bass,
          analysis.bands.lowMid,
          analysis.bands.mid,
          analysis.bands.upperMid,
          analysis.bands.treble,
        ];
        const pwr = getNum(rc.config, 'bouncePower', 1.15);
        for (let s = 0; s < bands.length; s++) {
          const yBase = height * (0.2 + (s / (bands.length - 1)) * 0.6);
          const energy = Math.max(bands[s], analysis.beatIntensity * 0.45);
          const amp = (4 + energy * height * 0.085) * pwr;
          const col = resolveColor(rc, s / (bands.length - 1), energy);
          const thick = 4.2 - s * 0.45;
          ctx.beginPath();
          for (let i = 0; i <= 64; i++) {
            const t = i / 64;
            const env = Math.sin(t * Math.PI);
            const vib = Math.sin(t * Math.PI * (1 + (s % 2)) + rc.time * (24 + s * 6)) * env * amp;
            const x = t * width;
            if (i === 0) ctx.moveTo(x, yBase + vib);
            else ctx.lineTo(x, yBase + vib);
          }
          ctx.strokeStyle = hexToRgba(col, 0.35 + energy * 0.4);
          ctx.lineWidth = thick * 2.4;
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = thick;
          ctx.stroke();
        }
      },
    }),
  },

  // 100. Disco Dancefloor Grid
  {
    id: 'grid-floor-tiles',
    name: 'Club Dancefloor Grid',
    category: 'grid',
    description: 'Perspective illuminated club floor matrix flashing radiant tiles across depth rows on every single beat.',
    is3D: false,
    performanceTier: 'low',
    defaultConfig: { scale: 1 },
    controls: PHYSICS_CONTROLS,
    createRenderer: () => ({
      init: () => {},
      resize: () => {},
      reset: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const horizonY = height * 0.34;
        const rows = 9;
        const cols = 10;
        for (let r = 0; r < rows; r++) {
          const p0 = r / rows;
          const p1 = (r + 1) / rows;
          const y0 = horizonY + p0 * p0 * (height - horizonY);
          const y1 = horizonY + p1 * p1 * (height - horizonY);
          const w0 = width * (0.28 + p0 * 0.85);
          const w1 = width * (0.28 + p1 * 0.85);
          for (let c = 0; c < cols; c++) {
            const c0 = c / cols;
            const c1 = (c + 1) / cols;
            const x00 = width * 0.5 + (c0 - 0.5) * w0;
            const x01 = width * 0.5 + (c1 - 0.5) * w0;
            const x10 = width * 0.5 + (c0 - 0.5) * w1;
            const x11 = width * 0.5 + (c1 - 0.5) * w1;
            const t = ((r * 3 + c * 7) % 19) / 19;
            const v = clamp(sampleBin(analysis.bins, t) * 0.9 + analysis.beatIntensity * 0.35, 0, 1);
            ctx.fillStyle = hexToRgba(resolveColor(rc, t, v), 0.14 + v * 0.82);
            ctx.beginPath();
            ctx.moveTo(x00 + 2, y0 + 2);
            ctx.lineTo(x01 - 2, y0 + 2);
            ctx.lineTo(x11 - 2, y1 - 2);
            ctx.lineTo(x10 + 2, y1 - 2);
            ctx.closePath();
            ctx.fill();
          }
        }
      },
    }),
  },
];
