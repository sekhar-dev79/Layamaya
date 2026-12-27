import type { VisualizationControlSchema, VisualizationPlugin, VisualizerRenderContext } from '@/types';
import {
  getNum,
  hexToRgba,
  resolveColor,
  sampleBin,
  sliderControl,
} from './shared/helpers';
import { createSeededRandom } from '@/utils/random';

const PARTICLE_CONTROLS: VisualizationControlSchema[] = [
  sliderControl('count', 'Particle Count', 40, 420, 10, 180, 'Style'),
  sliderControl('size', 'Particle Size', 1.5, 12, 0.5, 4, 'Style', 'px'),
  sliderControl('speed', 'Motion Speed', 0.2, 2.5, 0.05, 1, 'Animation'),
];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  colorT: number;
}

function makeParticlePlugin(
  id: string,
  name: string,
  description: string,
  defaultConfig: Record<string, number | string | boolean>,
  controls: VisualizationControlSchema[],
  createRenderer: () => ReturnType<VisualizationPlugin['createRenderer']>,
  tier: 'low' | 'medium' | 'high' = 'medium',
): VisualizationPlugin {
  return {
    id,
    name,
    category: 'particles',
    description,
    is3D: false,
    performanceTier: tier,
    defaultConfig,
    controls,
    createRenderer,
  };
}

export const PARTICLE_VISUALIZERS: VisualizationPlugin[] = [
  // 45. Particle Explosion
  makeParticlePlugin(
    'particles-explosion',
    'Beat Particle Explosion',
    'Radial particle bursts erupting from center whenever kick or bass energy surges.',
    { count: 220, size: 4.5, speed: 1.1 },
    PARTICLE_CONTROLS,
    () => {
      let pool: Particle[] = [];
      let rng = createSeededRandom(101);
      const spawn = (p: Particle, energy: number) => {
        const a = rng() * Math.PI * 2;
        const spd = (0.14 + rng() * 0.45) * (0.7 + energy * 1.4);
        p.x = 0.5;
        p.y = 0.5;
        p.vx = Math.cos(a) * spd;
        p.vy = Math.sin(a) * spd;
        p.maxLife = 0.65 + rng() * 0.9;
        p.life = p.maxLife;
        p.size = 0.5 + rng() * 1.2;
        p.colorT = rng();
      };
      return {
        init: (_w, _h, seed) => {
          rng = createSeededRandom(seed + 45);
          pool = Array.from({ length: 240 }, () => {
            const p: Particle = { x: 0.5, y: 0.5, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, colorT: 0 };
            spawn(p, 0.5);
            p.life = rng() * p.maxLife;
            return p;
          });
        },
        reset: () => pool.forEach((p) => (p.life = 0)),
        resize: () => {},
        dispose: () => { pool = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const count = Math.min(pool.length, Math.round(getNum(rc.config, 'count', 220) * rc.qualityScale));
          const size = getNum(rc.config, 'size', 4.5);
          const speed = getNum(rc.config, 'speed', 1.1);
          const burst = analysis.beat || analysis.beatIntensity > 0.65;

          for (let i = 0; i < count; i++) {
            const p = pool[i];
            p.life -= dt * speed;
            if (p.life <= 0) {
              if (burst || rng() < 0.14 + analysis.energy * 0.4) spawn(p, analysis.energy);
              else continue;
            }
            p.x += p.vx * dt * speed;
            p.y += p.vy * dt * speed;
            const alpha = Math.max(0, p.life / p.maxLife);
            ctx.fillStyle = hexToRgba(resolveColor(rc, p.colorT, alpha), alpha);
            ctx.beginPath();
            ctx.arc(p.x * width, p.y * height, size * p.size * (0.4 + alpha * 0.8), 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),

  // 46. Audio-Reactive Starfield
  makeParticlePlugin(
    'particles-starfield',
    'Warp Starfield',
    '3D-projected deep space starfield accelerating to warp streaks on bass drops.',
    { count: 240, size: 3.5, speed: 1 },
    PARTICLE_CONTROLS,
    () => {
      let stars: Array<{ x: number; y: number; z: number; c: number }> = [];
      let rng = createSeededRandom(46);
      const resetStar = (s: { x: number; y: number; z: number; c: number }, randZ = false) => {
        s.x = (rng() - 0.5) * 2;
        s.y = (rng() - 0.5) * 2;
        s.z = randZ ? rng() : 1;
        s.c = rng();
      };
      return {
        init: (_w, _h, seed) => {
          rng = createSeededRandom(seed + 46);
          stars = Array.from({ length: 320 }, () => {
            const s = { x: 0, y: 0, z: 1, c: 0 };
            resetStar(s, true);
            return s;
          });
        },
        reset: () => stars.forEach((s) => resetStar(s, true)),
        resize: () => {},
        dispose: () => { stars = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const count = Math.min(stars.length, Math.round(getNum(rc.config, 'count', 240) * rc.qualityScale));
          const speed = getNum(rc.config, 'speed', 1) * (0.28 + analysis.bands.bass * 1.45 + analysis.beatIntensity * 0.9);
          const size = getNum(rc.config, 'size', 3.5);

          for (let i = 0; i < count; i++) {
            const s = stars[i];
            const prevZ = s.z;
            s.z -= dt * speed * (rc.reducedMotion ? 0.25 : 1);
            if (s.z <= 0.02) resetStar(s, false);

            const sx = cx + (s.x / s.z) * cx;
            const sy = cy + (s.y / s.z) * cy;
            const px = cx + (s.x / prevZ) * cx;
            const py = cy + (s.y / prevZ) * cy;
            const alpha = Math.min(1, 1 - s.z);

            ctx.strokeStyle = hexToRgba(resolveColor(rc, s.c, alpha), alpha);
            ctx.lineWidth = Math.max(0.8, alpha * size);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(sx, sy);
            ctx.stroke();
          }
        },
      };
    },
  ),

  // 47. Floating Particle Cloud
  makeParticlePlugin(
    'particles-cloud',
    'Connected Constellation Cloud',
    'Drifting bokeh nodes connected by translucent harmonic constellation lines.',
    { count: 72, size: 4, speed: 0.7 },
    PARTICLE_CONTROLS,
    () => {
      let nodes: Array<{ x: number; y: number; vx: number; vy: number; r: number; c: number }> = [];
      return {
        init: (_w, _h, seed) => {
          const rng = createSeededRandom(seed + 47);
          nodes = Array.from({ length: 120 }, () => ({
            x: rng(),
            y: rng(),
            vx: (rng() - 0.5) * 0.08,
            vy: (rng() - 0.5) * 0.08,
            r: 0.5 + rng(),
            c: rng(),
          }));
        },
        reset: () => {},
        resize: () => {},
        dispose: () => { nodes = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const count = Math.min(nodes.length, Math.round(getNum(rc.config, 'count', 72)));
          const size = getNum(rc.config, 'size', 4);
          const spd = getNum(rc.config, 'speed', 0.7) * (0.6 + analysis.energy * 1.4);
          const maxDist = Math.min(width, height) * 0.22;

          for (let i = 0; i < count; i++) {
            const n = nodes[i];
            n.x += n.vx * dt * spd;
            n.y += n.vy * dt * spd;
            if (n.x < 0 || n.x > 1) n.vx *= -1;
            if (n.y < 0 || n.y > 1) n.vy *= -1;
          }

          ctx.lineWidth = 1;
          for (let i = 0; i < count; i++) {
            const ax = nodes[i].x * width;
            const ay = nodes[i].y * height;
            for (let j = i + 1; j < count; j++) {
              const bx = nodes[j].x * width;
              const by = nodes[j].y * height;
              const d = Math.hypot(bx - ax, by - ay);
              if (d < maxDist) {
                const alpha = (1 - d / maxDist) * (0.28 + analysis.bands.mid * 0.35);
                ctx.strokeStyle = hexToRgba(resolveColor(rc, nodes[i].c, alpha), alpha);
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.stroke();
              }
            }
          }

          for (let i = 0; i < count; i++) {
            const n = nodes[i];
            const val = sampleBin(analysis.bins, n.c);
            ctx.fillStyle = resolveColor(rc, n.c, val);
            ctx.beginPath();
            ctx.arc(n.x * width, n.y * height, size * n.r * (0.6 + val * 0.9), 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),

  // 48. Galaxy Spiral
  makeParticlePlugin(
    'particles-galaxy',
    'Galaxy Spiral Arms',
    'Rotating multi-arm cosmic nebula shimmering with radial frequency energy.',
    { count: 280, size: 3.5, speed: 0.35 },
    PARTICLE_CONTROLS,
    () => {
      let stars: Array<{ arm: number; dist: number; jitter: number; size: number; c: number }> = [];
      return {
        init: (_w, _h, seed) => {
          const rng = createSeededRandom(seed + 48);
          stars = Array.from({ length: 420 }, (_, i) => ({
            arm: i % 4,
            dist: Math.pow(rng(), 0.72),
            jitter: (rng() - 0.5) * 0.65,
            size: 0.5 + rng() * 1.1,
            c: rng(),
          }));
        },
        reset: () => {},
        resize: () => {},
        dispose: () => { stars = []; },
        render: (rc) => {
          const { ctx, width, height, analysis } = rc;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const maxR = Math.min(width, height) * 0.48 * (1 + analysis.beatIntensity * 0.08);
          const count = Math.min(stars.length, Math.round(getNum(rc.config, 'count', 280) * rc.qualityScale));
          const size = getNum(rc.config, 'size', 3.5);
          const spd = getNum(rc.config, 'speed', 0.35);

          for (let i = 0; i < count; i++) {
            const s = stars[i];
            const val = sampleBin(analysis.bins, s.dist);
            const armAngle = (s.arm / 4) * Math.PI * 2;
            const twist = s.dist * 4.4;
            const angle = armAngle + twist + rc.time * spd + s.jitter * (1 - s.dist * 0.35);
            const r = s.dist * maxR;
            const px = cx + Math.cos(angle) * r;
            const py = cy + Math.sin(angle) * r * 0.66;
            ctx.fillStyle = hexToRgba(resolveColor(rc, s.dist, val), 0.3 + val * 0.7);
            ctx.beginPath();
            ctx.arc(px, py, size * s.size * (0.45 + val * 0.9), 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),

  // 49. Energy Vortex
  makeParticlePlugin(
    'particles-vortex',
    'Energy Vortex',
    'Swirling spiral energy ribbons sucked into a pulsing acoustic gravity well.',
    { count: 140, size: 3, speed: 1.2 },
    PARTICLE_CONTROLS,
    () => ({
      init: () => {},
      reset: () => {},
      resize: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.min(width, height) * 0.48;
        const streams = 18;
        const segs = 22;
        const spd = getNum(rc.config, 'speed', 1.2);
        const thick = getNum(rc.config, 'size', 3);

        for (let s = 0; s < streams; s++) {
          const val = sampleBin(analysis.bins, s / streams);
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const r = (1 - t) * maxR * (0.85 + val * 0.25) + 12;
            const a = (s / streams) * Math.PI * 2 + t * 3.8 + rc.time * spd * (0.7 + t * 0.6);
            const x = cx + Math.cos(a) * r;
            const y = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexToRgba(resolveColor(rc, s / streams, val), 0.28 + val * 0.68);
          ctx.lineWidth = Math.max(1, thick * (0.4 + val * 0.9));
          ctx.stroke();
        }
      },
    }),
  ),

  // 50. Firefly Particles
  makeParticlePlugin(
    'particles-fireflies',
    'Ambient Fireflies',
    'Soft glowing golden/neon fireflies drifting gently and flaring brightly on treble.',
    { count: 68, size: 5.5, speed: 0.65 },
    PARTICLE_CONTROLS,
    () => {
      let bugs: Array<{ ph: number; bx: number; by: number; sx: number; sy: number; c: number }> = [];
      return {
        init: (_w, _h, seed) => {
          const rng = createSeededRandom(seed + 50);
          bugs = Array.from({ length: 120 }, () => ({
            ph: rng() * Math.PI * 2,
            bx: rng(),
            by: rng(),
            sx: 0.4 + rng() * 0.9,
            sy: 0.3 + rng() * 0.7,
            c: rng(),
          }));
        },
        reset: () => {},
        resize: () => {},
        dispose: () => { bugs = []; },
        render: (rc) => {
          const { ctx, width, height, analysis } = rc;
          const count = Math.min(bugs.length, Math.round(getNum(rc.config, 'count', 68)));
          const size = getNum(rc.config, 'size', 5.5);
          const spd = getNum(rc.config, 'speed', 0.65);

          for (let i = 0; i < count; i++) {
            const b = bugs[i];
            const px = ((b.bx + Math.sin(rc.time * b.sx * spd + b.ph) * 0.08 + 1) % 1) * width;
            const py = ((b.by + Math.cos(rc.time * b.sy * spd + b.ph * 1.4) * 0.08 + 1) % 1) * height;
            const blink = 0.35 + 0.65 * Math.sin(rc.time * 2.5 + b.ph * 3) ** 2;
            const glowR = size * (2.6 + blink * 2.2 + analysis.bands.treble * 2.8);
            const col = resolveColor(rc, b.c, blink);

            const g = ctx.createRadialGradient(px, py, 0, px, py, glowR);
            g.addColorStop(0, hexToRgba('#ffffff', blink * 0.9));
            g.addColorStop(0.28, hexToRgba(col, blink * 0.7));
            g.addColorStop(1, 'transparent');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, glowR, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),

  // 51. Reactive Smoke-Inspired Particles
  makeParticlePlugin(
    'particles-smoke',
    'Reactive Mist & Plumes',
    'Rising soft layered vapor puffs swelling and drifting with low-mid acoustic warmth.',
    { count: 48, size: 10, speed: 0.75 },
    PARTICLE_CONTROLS,
    () => {
      let puffs: Array<{ x: number; y: number; r: number; spd: number; c: number; ph: number }> = [];
      return {
        init: (_w, _h, seed) => {
          const rng = createSeededRandom(seed + 51);
          puffs = Array.from({ length: 80 }, () => ({
            x: rng(),
            y: rng(),
            r: 0.6 + rng() * 1.1,
            spd: 0.05 + rng() * 0.09,
            c: rng(),
            ph: rng() * Math.PI * 2,
          }));
        },
        reset: () => {},
        resize: () => {},
        dispose: () => { puffs = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const count = Math.min(puffs.length, Math.round(getNum(rc.config, 'count', 48)));
          const baseR = getNum(rc.config, 'size', 10) * (Math.min(width, height) / 85);
          const spd = getNum(rc.config, 'speed', 0.75);

          for (let i = 0; i < count; i++) {
            const p = puffs[i];
            p.y -= p.spd * dt * spd * (0.6 + analysis.bands.bass * 1.2);
            if (p.y < -0.2) p.y = 1.18;
            const px = (p.x + Math.sin(rc.time * 0.8 + p.ph) * 0.06) * width;
            const py = p.y * height;
            const r = baseR * p.r * (0.85 + analysis.bands.lowMid * 0.65);
            const alpha = Math.max(0, Math.sin(Math.max(0, Math.min(1, p.y)) * Math.PI)) * (0.14 + analysis.energy * 0.16);
            const col = resolveColor(rc, p.c, alpha);

            const g = ctx.createRadialGradient(px, py, 0, px, py, r);
            g.addColorStop(0, hexToRgba(col, alpha));
            g.addColorStop(1, 'transparent');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),

  // 52. Flowing Energy Ribbons
  makeParticlePlugin(
    'particles-energy-ribbons',
    'Flowing Energy Ribbons',
    'Intersecting harmonic Bezier ribbons gliding horizontally in glowing silk arcs.',
    { count: 8, size: 3, speed: 0.9 },
    [
      sliderControl('count', 'Ribbon Count', 3, 14, 1, 8, 'Style'),
      sliderControl('size', 'Ribbon Width', 1, 10, 0.5, 3, 'Style', 'px'),
      sliderControl('speed', 'Flow Speed', 0.2, 2.5, 0.05, 0.9, 'Animation'),
    ],
    () => ({
      init: () => {},
      reset: () => {},
      resize: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const ribbons = Math.round(getNum(rc.config, 'count', 8));
        const thick = getNum(rc.config, 'size', 3);
        const spd = getNum(rc.config, 'speed', 0.9);
        const cy = height * 0.5;

        for (let r = 0; r < ribbons; r++) {
          const rt = r / Math.max(1, ribbons - 1);
          const energy = sampleBin(analysis.bins, rt * 0.8);
          ctx.beginPath();
          for (let i = 0; i <= 48; i++) {
            const x = (i / 48) * width;
            const t = i / 48;
            const amp = height * (0.08 + energy * 0.24) * Math.sin(t * Math.PI);
            const y = cy + Math.sin(t * Math.PI * (2 + (r % 3)) + rc.time * spd + r * 0.9) * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = hexToRgba(resolveColor(rc, rt, energy), 0.45 + energy * 0.5);
          ctx.lineWidth = thick * (0.6 + energy * 1.1);
          ctx.stroke();
        }
      },
    }),
  ),

  // 53. Abstract Fluid Waves
  makeParticlePlugin(
    'particles-fluid-waves',
    'Abstract Fluid Blobs',
    'Morphing multi-harmonic polar fluid membranes pulsing organically with audio energy.',
    { count: 4, size: 3, speed: 0.7 },
    [
      sliderControl('count', 'Membrane Layers', 1, 6, 1, 4, 'Style'),
      sliderControl('speed', 'Morph Speed', 0.1, 2, 0.05, 0.7, 'Animation'),
    ],
    () => ({
      init: () => {},
      reset: () => {},
      resize: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const baseR = Math.min(width, height) * 0.26;
        const layers = Math.round(getNum(rc.config, 'count', 4));
        const spd = getNum(rc.config, 'speed', 0.7);
        const pts = 72;

        for (let l = layers - 1; l >= 0; l--) {
          const lt = l / Math.max(1, layers - 1);
          const col = resolveColor(rc, lt, analysis.energy);
          ctx.beginPath();
          for (let i = 0; i <= pts; i++) {
            const a = ((i % pts) / pts) * Math.PI * 2;
            const n =
              Math.sin(a * 3 + rc.time * spd + l * 1.3) * 0.14 +
              Math.cos(a * 5 - rc.time * spd * 1.2 + l) * 0.09 +
              sampleBin(analysis.bins, Math.abs(Math.sin(a))) * 0.3;
            const r = baseR * (0.72 + lt * 0.42) * (1 + n);
            const x = cx + Math.cos(a) * r;
            const y = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fillStyle = hexToRgba(col, 0.2 + (1 - lt) * 0.22);
          ctx.fill();
          ctx.strokeStyle = hexToRgba(col, 0.75);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      },
    }),
  ),

  // 54. Audio-Reactive Lightning
  makeParticlePlugin(
    'particles-lightning',
    'Audio-Reactive Electric Arcs',
    'Jagged forked plasma arcs branching dynamically across the canvas on transient peaks.',
    { count: 5, size: 2.5, speed: 1 },
    [
      sliderControl('count', 'Arc Bolts', 1, 10, 1, 5, 'Style'),
      sliderControl('size', 'Bolt Width', 1, 6, 0.5, 2.5, 'Style', 'px'),
    ],
    () => ({
      init: () => {},
      reset: () => {},
      resize: () => {},
      dispose: () => {},
      render: (rc: VisualizerRenderContext) => {
        const { ctx, width, height, analysis } = rc;
        const bolts = Math.round(getNum(rc.config, 'count', 5));
        const thick = getNum(rc.config, 'size', 2.5);
        // Step seed smoothly at 16fps (slower in reduced motion) to avoid harsh strobe
        const stepKey = Math.floor(rc.time * (rc.reducedMotion ? 3 : 12));
        const rng = createSeededRandom(rc.seed + stepKey * 97);
        const energy = 0.3 + analysis.onset * 0.5 + analysis.bands.treble * 0.6;

        ctx.save();
        for (let b = 0; b < bolts; b++) {
          const segs = 14;
          const baseY = height * (0.28 + (b / Math.max(1, bolts - 1)) * 0.44);
          const col = resolveColor(rc, b / bolts, energy);
          ctx.beginPath();
          ctx.moveTo(0, baseY);
          for (let s = 1; s < segs; s++) {
            const x = (s / segs) * width;
            const binVal = sampleBin(analysis.bins, s / segs);
            const jitter = (rng() - 0.5) * height * 0.24 * (0.4 + binVal * 0.8 + analysis.beatIntensity * 0.5);
            ctx.lineTo(x, baseY + jitter);
          }
          ctx.lineTo(width, baseY);

          ctx.strokeStyle = hexToRgba(col, 0.25);
          ctx.lineWidth = thick * 3.2 * (0.6 + energy * 0.7);
          ctx.stroke();

          ctx.strokeStyle = col;
          ctx.lineWidth = thick * (0.6 + energy * 0.7);
          ctx.stroke();

          ctx.strokeStyle = hexToRgba('#ffffff', 0.72);
          ctx.lineWidth = Math.max(0.8, thick * 0.32);
          ctx.stroke();
        }
        ctx.restore();
      },
    }),
  ),

  // 84. Aurora Borealis Curtains
  makeParticlePlugin(
    'particles-aurora-curtains',
    'Aurora Borealis Curtains',
    'Vertical luminous northern-lights shimmer curtains swaying calmly with midrange harmony.',
    { count: 32, speed: 0.75 },
    PARTICLE_CONTROLS,
    () => ({
      init: () => {},
      reset: () => {},
      resize: () => {},
      dispose: () => {},
      render: (rc) => {
        const { ctx, width, height, analysis } = rc;
        const curtains = Math.max(12, Math.round(getNum(rc.config, 'count', 32)));
        const spd = getNum(rc.config, 'speed', 0.75);
        const colW = width / curtains;

        for (let i = 0; i < curtains; i++) {
          const t = i / curtains;
          const v = sampleBin(analysis.bins, t * 0.9);
          const x = i * colW + Math.sin(rc.time * spd + t * 6) * 8;
          const topY = height * (0.14 + Math.sin(t * Math.PI * 2 + rc.time * 0.6) * 0.08);
          const len = height * (0.34 + v * 0.45);
          const col = resolveColor(rc, t, v);
          const g = ctx.createLinearGradient(0, topY, 0, topY + len);
          g.addColorStop(0, 'transparent');
          g.addColorStop(0.35, hexToRgba(col, 0.25 + v * 0.42));
          g.addColorStop(1, 'transparent');
          ctx.fillStyle = g;
          ctx.fillRect(x, topY, colW * 1.15, len);
        }
      },
    }),
  ),

  // 85. Rising Ember Sparks
  makeParticlePlugin(
    'particles-ember-rain',
    'Rising Ember Sparks',
    'Glowing embers ascending rapidly with beat surges and warm drifting wind turbulence.',
    { count: 160, size: 4, speed: 1 },
    PARTICLE_CONTROLS,
    () => {
      let embers: Array<{ x: number; y: number; spd: number; s: number; ph: number; c: number }> = [];
      return {
        init: (_w, _h, seed) => {
          const rng = createSeededRandom(seed + 85);
          embers = Array.from({ length: 240 }, () => ({
            x: rng(),
            y: rng(),
            spd: 0.14 + rng() * 0.34,
            s: 0.5 + rng() * 1.1,
            ph: rng() * Math.PI * 2,
            c: rng(),
          }));
        },
        reset: () => {},
        resize: () => {},
        dispose: () => { embers = []; },
        render: (rc) => {
          const { ctx, width, height, analysis, dt } = rc;
          const count = Math.min(embers.length, Math.round(getNum(rc.config, 'count', 160) * rc.qualityScale));
          const size = getNum(rc.config, 'size', 4);
          const spd = getNum(rc.config, 'speed', 1) * (0.75 + analysis.bands.bass * 1.5);
          for (let i = 0; i < count; i++) {
            const e = embers[i];
            e.y -= e.spd * dt * spd;
            if (e.y < -0.04) e.y = 1.04;
            const px = ((e.x + Math.sin(rc.time * 1.8 + e.ph) * 0.03 + 1) % 1) * width;
            const py = e.y * height;
            const alpha = Math.max(0.15, Math.min(1, e.y));
            ctx.fillStyle = hexToRgba(resolveColor(rc, e.c, alpha), alpha);
            ctx.beginPath();
            ctx.ellipse(px, py, size * e.s * 0.6, size * e.s * (1.2 + analysis.beatIntensity * 0.9), 0, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      };
    },
  ),
];
