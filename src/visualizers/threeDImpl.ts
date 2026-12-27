import * as THREE from 'three';
import type { VisualizerRenderContext } from '@/types';
import { getBool, getNum, resolveColor, sampleBin } from './shared/helpers';
import { createSeededRandom } from '@/utils/random';

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedCanvas: HTMLCanvasElement | null = null;
let contextLost = false;

function ensureWebGLRenderer(width: number, height: number): {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
} | null {
  if (contextLost) return null;
  try {
    if (!sharedCanvas) {
      sharedCanvas = document.createElement('canvas');
      sharedCanvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        contextLost = true;
      });
      sharedCanvas.addEventListener('webglcontextrestored', () => {
        contextLost = false;
      });
    }
    if (!sharedRenderer) {
      sharedRenderer = new THREE.WebGLRenderer({
        canvas: sharedCanvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      sharedRenderer.setPixelRatio(1);
    }
    const targetW = Math.max(64, Math.min(2048, Math.round(width)));
    const targetH = Math.max(64, Math.min(2048, Math.round(height)));
    if (sharedCanvas.width !== targetW || sharedCanvas.height !== targetH) {
      sharedRenderer.setSize(targetW, targetH, false);
    }
    return { renderer: sharedRenderer, canvas: sharedCanvas };
  } catch {
    return null;
  }
}

export interface ThreeDRendererInstance {
  render(rc: VisualizerRenderContext): void;
  dispose(): void;
}

export function createThreeDInstance(pluginId: string): ThreeDRendererInstance {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5.2);

  const ambient = new THREE.AmbientLight(0xffffff, 0.4);
  scene.add(ambient);
  const keyLight = new THREE.PointLight(0x8b5cf6, 4.5, 45);
  keyLight.position.set(4, 5, 6);
  scene.add(keyLight);
  const fillLight = new THREE.PointLight(0x06b6d4, 3.8, 45);
  fillLight.position.set(-5, -3, 5);
  scene.add(fillLight);

  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  scene.add(root);

  let sphereBasePos: Float32Array | null = null;
  let sphereGeom: THREE.BufferGeometry | null = null;
  let terrainGeom: THREE.PlaneGeometry | null = null;
  let terrainBaseZ: Float32Array | null = null;
  let bars: THREE.Mesh[] = [];
  let tunnelRings: THREE.Mesh[] = [];
  let torusMesh: THREE.Mesh | null = null;
  let globeMesh: THREE.LineSegments | null = null;
  let sculptureGroup: THREE.Group | null = null;
  let galaxyPoints: THREE.Points | null = null;
  let galaxyBasePos: Float32Array | null = null;
  let beatBallMesh: THREE.Mesh | null = null;
  let beatBallRing: THREE.Mesh | null = null;
  let ballY = 0;
  let ballVy = 0;
  let cubeItems: THREE.Mesh[] = [];
  let helixSpheres: Array<{ a: THREE.Mesh; b: THREE.Mesh; rung: THREE.Mesh }> = [];
  let crystals: THREE.Mesh[] = [];
  let atomRings: THREE.Mesh[] = [];
  let atomCore: THREE.Mesh | null = null;
  let rippleDiscs: THREE.Mesh[] = [];
  let cityBlocks: THREE.Mesh[] = [];
  let vortexPoints: THREE.Points | null = null;
  let vortexBasePos: Float32Array | null = null;
  let mainMaterial: THREE.MeshStandardMaterial | THREE.PointsMaterial | THREE.LineBasicMaterial | null = null;
  const perItemMats: THREE.MeshStandardMaterial[] = [];
  const baseColor = new THREE.Color();
  const secondaryColor = new THREE.Color();

  const makePerItemMat = (metalness = 0.55, roughness = 0.25) => {
    const m = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.2,
      metalness,
      roughness,
    });
    perItemMats.push(m);
    disposables.push(m);
    return m;
  };

  if (pluginId === '3d-reactive-sphere') {
    const geom = new THREE.IcosahedronGeometry(1.5, 4);
    sphereGeom = geom;
    sphereBasePos = new Float32Array(geom.attributes.position.array);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.65,
      wireframe: true,
    });
    mainMaterial = mat;
    root.add(new THREE.Mesh(geom, mat));
    disposables.push(geom, mat);
  } else if (pluginId === '3d-frequency-terrain') {
    const geom = new THREE.PlaneGeometry(8, 6, 40, 28);
    geom.rotateX(-Math.PI * 0.36);
    terrainGeom = geom;
    terrainBaseZ = new Float32Array(geom.attributes.position.array);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x3b0764,
      emissiveIntensity: 0.35,
      wireframe: true,
      roughness: 0.3,
    });
    mainMaterial = mat;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = -0.6;
    root.add(mesh);
    camera.position.set(0, 2.2, 5.8);
    disposables.push(geom, mat);
  } else if (pluginId === '3d-equalizer-landscape') {
    const geom = new THREE.BoxGeometry(0.24, 1, 0.24);
    disposables.push(geom);
    const cols = 12;
    const rows = 5;
    bars = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const m = new THREE.Mesh(geom, makePerItemMat(0.55, 0.25));
        m.position.set((c - (cols - 1) / 2) * 0.38, -0.5, (r - (rows - 1) / 2) * 0.45);
        root.add(m);
        bars.push(m);
      }
    }
    camera.position.set(0, 2.6, 6.2);
    camera.lookAt(0, 0, 0);
  } else if (pluginId === '3d-particle-galaxy') {
    const count = 1800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const rng = createSeededRandom(304);
    for (let i = 0; i < count; i++) {
      const arm = i % 3;
      const dist = Math.pow(rng(), 0.7) * 3.4;
      const angle = (arm / 3) * Math.PI * 2 + dist * 1.45 + (rng() - 0.5) * 0.55;
      positions[i * 3] = Math.cos(angle) * dist;
      positions[i * 3 + 1] = (rng() - 0.5) * 0.38;
      positions[i * 3 + 2] = Math.sin(angle) * dist;
      const col = new THREE.Color().setHSL(0.72 - dist * 0.08, 0.9, 0.62);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    galaxyBasePos = new Float32Array(positions);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({ size: 0.075, vertexColors: true, transparent: true, opacity: 0.92 });
    mainMaterial = mat;
    galaxyPoints = new THREE.Points(geom, mat);
    root.add(galaxyPoints);
    camera.position.set(0, 2.4, 5.2);
    camera.lookAt(0, 0, 0);
    disposables.push(geom, mat);
  } else if (pluginId === '3d-audio-tunnel') {
    const geom = new THREE.TorusGeometry(2.1, 0.055, 8, 36);
    disposables.push(geom);
    tunnelRings = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geom, makePerItemMat(0.4, 0.25));
      m.position.z = -i * 1.4;
      root.add(m);
      tunnelRings.push(m);
    }
    camera.position.set(0, 0, 2.6);
  } else if (pluginId === '3d-reactive-torus') {
    const geom = new THREE.TorusKnotGeometry(1.18, 0.34, 108, 16);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0xa855f7,
      emissiveIntensity: 0.2,
      roughness: 0.22,
      metalness: 0.78,
      wireframe: false,
    });
    mainMaterial = mat;
    torusMesh = new THREE.Mesh(geom, mat);
    root.add(torusMesh);
    disposables.push(geom, mat);
  } else if (pluginId === '3d-wireframe-globe') {
    const sphere = new THREE.SphereGeometry(1.75, 24, 16);
    const edges = new THREE.WireframeGeometry(sphere);
    const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75 });
    mainMaterial = mat;
    globeMesh = new THREE.LineSegments(edges, mat);
    root.add(globeMesh);
    const innerGeom = new THREE.IcosahedronGeometry(0.9, 1);
    const innerEdges = new THREE.WireframeGeometry(innerGeom);
    root.add(new THREE.LineSegments(innerEdges, mat));
    disposables.push(sphere, edges, innerGeom, innerEdges, mat);
  } else if (pluginId === '3d-geometric-sculpture') {
    sculptureGroup = new THREE.Group();
    const g1 = new THREE.OctahedronGeometry(1.35, 0);
    const g2 = new THREE.TorusGeometry(1.9, 0.06, 8, 48);
    const g3 = new THREE.TorusGeometry(2.25, 0.04, 8, 48);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, emissive: 0x8b5cf6, emissiveIntensity: 0.22, metalness: 0.85, roughness: 0.2 });
    const matWire = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 0.22, wireframe: true });
    mainMaterial = mat;
    const core = new THREE.Mesh(g1, mat);
    const ring1 = new THREE.Mesh(g2, matWire);
    ring1.rotation.x = Math.PI * 0.35;
    const ring2 = new THREE.Mesh(g3, matWire);
    ring2.rotation.y = Math.PI * 0.4;
    sculptureGroup.add(core, ring1, ring2);
    root.add(sculptureGroup);
    disposables.push(g1, g2, g3, mat, matWire);
  } else if (pluginId === '3d-beat-ball-stage') {
    const ballG = new THREE.SphereGeometry(0.75, 32, 24);
    const ballM = new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x8b5cf6,
      emissiveIntensity: 0.35,
      metalness: 0.72,
      roughness: 0.14,
    });
    mainMaterial = ballM;
    beatBallMesh = new THREE.Mesh(ballG, ballM);
    root.add(beatBallMesh);

    const floorG = new THREE.PlaneGeometry(10, 10, 12, 12);
    floorG.rotateX(-Math.PI * 0.5);
    const floorM = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.2,
      wireframe: true,
    });
    const floor = new THREE.Mesh(floorG, floorM);
    floor.position.y = -1.5;
    root.add(floor);

    const ringG = new THREE.RingGeometry(0.9, 1.15, 48);
    ringG.rotateX(-Math.PI * 0.5);
    const ringM = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    beatBallRing = new THREE.Mesh(ringG, ringM);
    beatBallRing.position.y = -1.48;
    root.add(beatBallRing);
    perItemMats.push(floorM);
    disposables.push(ballG, ballM, floorG, floorM, ringG, ringM);
    camera.position.set(0, 1.6, 5.8);
    camera.lookAt(0, -0.35, 0);
  } else if (pluginId === '3d-color-cube-matrix') {
    const geom = new THREE.BoxGeometry(0.36, 0.36, 0.36);
    disposables.push(geom);
    cubeItems = [];
    for (let y = -1; y <= 1; y++) {
      for (let x = -2; x <= 2; x++) {
        for (let z = -1; z <= 1; z++) {
          const m = new THREE.Mesh(geom, makePerItemMat(0.55, 0.22));
          m.position.set(x * 0.92, y * 0.92, z * 0.92);
          root.add(m);
          cubeItems.push(m);
        }
      }
    }
    camera.position.set(0, 1.4, 6.8);
    camera.lookAt(0, 0, 0);
  } else if (pluginId === '3d-ribbon-helix') {
    const sGeom = new THREE.SphereGeometry(0.16, 14, 12);
    const rGeom = new THREE.CylinderGeometry(0.03, 0.03, 1.8, 8);
    rGeom.rotateZ(Math.PI * 0.5);
    disposables.push(sGeom, rGeom);
    helixSpheres = [];
    for (let i = 0; i < 18; i++) {
      const mA = makePerItemMat(0.4, 0.2);
      const mB = makePerItemMat(0.4, 0.2);
      const a = new THREE.Mesh(sGeom, mA);
      const b = new THREE.Mesh(sGeom, mB);
      const rung = new THREE.Mesh(rGeom, mA);
      root.add(a, b, rung);
      helixSpheres.push({ a, b, rung });
    }
    camera.position.set(0, 0.2, 5.8);
  } else if (pluginId === '3d-crystal-cluster') {
    const geom = new THREE.OctahedronGeometry(0.42, 0);
    geom.scale(0.65, 2.2, 0.65);
    disposables.push(geom);
    crystals = [];
    const rng = createSeededRandom(312);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(geom, makePerItemMat(0.82, 0.14));
      const a = (i / 14) * Math.PI * 2;
      const rad = i === 0 ? 0 : 0.75 + rng() * 1.15;
      m.position.set(Math.cos(a) * rad, -0.45, Math.sin(a) * rad);
      m.rotation.set((rng() - 0.5) * 0.45, a, (rng() - 0.5) * 0.45);
      root.add(m);
      crystals.push(m);
    }
    camera.position.set(0, 1.8, 5.6);
    camera.lookAt(0, 0, 0);
  } else if (pluginId === '3d-orbital-atoms') {
    const coreG = new THREE.SphereGeometry(0.56, 24, 20);
    const coreM = makePerItemMat(0.65, 0.18);
    mainMaterial = coreM;
    atomCore = new THREE.Mesh(coreG, coreM);
    root.add(atomCore);
    const rG = new THREE.TorusGeometry(1.75, 0.045, 10, 48);
    disposables.push(coreG, rG);
    atomRings = [];
    for (let i = 0; i < 4; i++) {
      const rm = makePerItemMat(0.55, 0.2);
      const mesh = new THREE.Mesh(rG, rm);
      mesh.rotation.set(i * 0.85, i * 1.1, 0);
      const electron = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), rm);
      electron.position.x = 1.75;
      mesh.add(electron);
      root.add(mesh);
      atomRings.push(mesh);
    }
    camera.position.set(0, 0.6, 5.5);
  } else if (pluginId === '3d-sound-ripple-disc') {
    disposables.push();
    rippleDiscs = [];
    for (let i = 0; i < 12; i++) {
      const r = 0.35 + i * 0.24;
      const g = new THREE.TorusGeometry(r, 0.045, 10, 48);
      g.rotateX(Math.PI * 0.5);
      const m = new THREE.Mesh(g, makePerItemMat(0.5, 0.2));
      root.add(m);
      rippleDiscs.push(m);
      disposables.push(g);
    }
    camera.position.set(0, 3.2, 5.2);
    camera.lookAt(0, 0, 0);
  } else if (pluginId === '3d-neon-city') {
    const geom = new THREE.BoxGeometry(0.42, 1, 0.42);
    disposables.push(geom);
    cityBlocks = [];
    const rng = createSeededRandom(315);
    for (let z = -3; z <= 1; z++) {
      for (let x = -4; x <= 4; x++) {
        const m = new THREE.Mesh(geom, makePerItemMat(0.65, 0.22));
        m.position.set(x * 0.62, -1, z * 0.72 + (rng() - 0.5) * 0.05);
        root.add(m);
        cityBlocks.push(m);
      }
    }
    camera.position.set(0, 2.2, 6.2);
    camera.lookAt(0, 0.2, -1);
  } else {
    // 3d-star-vortex
    const count = 1600;
    const pos = new Float32Array(count * 3);
    const cols = new Float32Array(count * 3);
    const rng = createSeededRandom(316);
    for (let i = 0; i < count; i++) {
      const h = (i / count) * 6 - 3;
      const r = 0.45 + ((h + 3) / 6) * 2.4;
      const a = i * 0.42 + rng() * 0.3;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = h;
      pos[i * 3 + 2] = Math.sin(a) * r;
      const c = new THREE.Color().setHSL((i / count) * 0.6 + 0.45, 0.9, 0.6);
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    vortexBasePos = new Float32Array(pos);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.PointsMaterial({ size: 0.085, vertexColors: true, transparent: true, opacity: 0.85 });
    mainMaterial = mat;
    vortexPoints = new THREE.Points(geom, mat);
    root.add(vortexPoints);
    camera.position.set(0, 0.4, 5.6);
    disposables.push(geom, mat);
  }

  return {
    render(rc) {
      const host = ensureWebGLRenderer(rc.width, rc.height);
      if (!host) {
        rc.ctx.save();
        rc.ctx.fillStyle = rc.palette.primary;
        rc.ctx.font = '600 13px "Inter", sans-serif';
        rc.ctx.textAlign = 'center';
        rc.ctx.fillText('WebGL unavailable on this device', rc.width * 0.5, rc.height * 0.5);
        rc.ctx.restore();
        return;
      }

      const { renderer, canvas } = host;
      const a = rc.analysis;
      const beat = a.beatIntensity; // 0 (dim calm) -> 1 (bright beat peak!)

      camera.aspect = rc.width / Math.max(1, rc.height);
      const baseFov = getNum(rc.config, 'fov', 50);
      camera.fov = rc.reducedMotion ? baseFov : baseFov - beat * 3.8; // subtle camera punch on every beat!
      camera.updateProjectionMatrix();

      const scaleCfg = getNum(rc.config, 'objectScale', 1);
      const rotSpeed = rc.reducedMotion ? 0 : getNum(rc.config, 'rotationSpeed', 0.4);
      const wireframe = getBool(rc.config, 'wireframe', pluginId === '3d-reactive-sphere' || pluginId === '3d-frequency-terrain');
      const lightIntensity = getNum(rc.config, 'lightIntensity', 4.2);

      baseColor.set(rc.palette.primary);
      secondaryColor.set(rc.palette.secondary);
      keyLight.color.copy(baseColor);
      fillLight.color.copy(secondaryColor);

      // Dynamic beat lighting: visibly dim between beats, flaring bright right on every beat!
      const beatLightBoost = 0.42 + beat * 1.9 + a.energy * 0.55;
      keyLight.intensity = lightIntensity * beatLightBoost;
      fillLight.intensity = lightIntensity * (0.38 + beat * 1.45 + a.bands.treble * 0.4);
      ambient.intensity = getNum(rc.config, 'ambient', 0.55) * (0.52 + beat * 0.9);

      if (mainMaterial) {
        mainMaterial.color.set(resolveColor(rc, 0.25 + beat * 0.35, a.rms));
        if ('emissive' in mainMaterial) {
          const m = mainMaterial as THREE.MeshStandardMaterial;
          m.emissive.set(resolveColor(rc, 0.55, beat));
          m.emissiveIntensity = 0.05 + beat * 0.72 + a.energy * 0.22;
          m.wireframe = wireframe;
          m.metalness = getNum(rc.config, 'metalness', 0.65);
          m.roughness = getNum(rc.config, 'roughness', 0.25);
        }
        if ('opacity' in mainMaterial && !(mainMaterial instanceof THREE.MeshStandardMaterial)) {
          mainMaterial.opacity = Math.min(1, 0.42 + beat * 0.58);
        }
      }

      root.scale.setScalar(scaleCfg * (1 + beat * 0.14));

      if (pluginId === '3d-reactive-sphere' && sphereGeom && sphereBasePos) {
        const attr = sphereGeom.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = sphereBasePos[i];
          const by = sphereBasePos[i + 1];
          const bz = sphereBasePos[i + 2];
          const len = Math.hypot(bx, by, bz) || 1;
          const v = sampleBin(a.bins, Math.abs(by / len) * 0.85);
          const disp = 1 + v * 0.48 + beat * 0.16 + Math.sin(bx * 3 + rc.time * 3) * 0.04;
          arr[i] = bx * disp;
          arr[i + 1] = by * disp;
          arr[i + 2] = bz * disp;
        }
        attr.needsUpdate = true;
        sphereGeom.computeVertexNormals();
        root.rotation.y = rc.time * rotSpeed;
        root.rotation.x = Math.sin(rc.time * rotSpeed * 0.7) * 0.3;
      } else if (pluginId === '3d-frequency-terrain' && terrainGeom && terrainBaseZ) {
        const attr = terrainGeom.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = terrainBaseZ[i];
          const by = terrainBaseZ[i + 1];
          const normX = Math.min(1, Math.abs(bx) / 4);
          const v = sampleBin(a.bins, normX * 0.9);
          const wave = Math.sin(by * 1.4 - rc.time * 2.5) * 0.25;
          arr[i + 2] = terrainBaseZ[i + 2] + v * 1.9 + beat * 0.4 + wave * (0.5 + a.bands.bass);
        }
        attr.needsUpdate = true;
      } else if (pluginId === '3d-equalizer-landscape' && bars.length > 0) {
        for (let i = 0; i < bars.length; i++) {
          const t = (i % 12) / 11;
          const v = sampleBin(a.bins, t);
          const h = Math.max(0.15, v * 3.4 + beat * 0.4);
          bars[i].scale.y = h;
          bars[i].position.y = -0.8 + h * 0.5;
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.06 + v * 0.95 + beat * 0.85;
          }
        }
        root.rotation.y = Math.sin(rc.time * rotSpeed * 0.8) * 0.45;
      } else if (pluginId === '3d-particle-galaxy' && galaxyPoints && galaxyBasePos) {
        root.rotation.y = rc.time * rotSpeed * (1 + beat * 0.6);
        galaxyPoints.rotation.z = Math.sin(rc.time * 0.3) * 0.2;
        if (mainMaterial && 'size' in mainMaterial) {
          (mainMaterial as THREE.PointsMaterial).size = 0.055 + beat * 0.11;
        }
      } else if (pluginId === '3d-audio-tunnel' && tunnelRings.length > 0) {
        const spd = 2.8 + a.bands.bass * 3.5 + beat * 2.2;
        for (let i = 0; i < tunnelRings.length; i++) {
          const t = i / tunnelRings.length;
          const z = -((i * 1.4 + (rc.reducedMotion ? 0 : rc.time * spd)) % (tunnelRings.length * 1.4)) + 2.0;
          tunnelRings[i].position.z = z;
          const v = sampleBin(a.bins, t);
          tunnelRings[i].scale.setScalar(1 + v * 0.24 + beat * 0.1);
          tunnelRings[i].rotation.z = rc.time * 0.3 + i * 0.2;
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.08 + v * 0.85 + beat * 1.15;
          }
        }
      } else if (pluginId === '3d-reactive-torus' && torusMesh) {
        torusMesh.rotation.x = rc.time * rotSpeed * 0.9;
        torusMesh.rotation.y = rc.time * rotSpeed * 1.1;
      } else if (pluginId === '3d-wireframe-globe' && globeMesh) {
        root.rotation.y = rc.time * rotSpeed;
        root.rotation.x = Math.sin(rc.time * 0.35) * 0.25;
      } else if (pluginId === '3d-geometric-sculpture' && sculptureGroup) {
        sculptureGroup.children[0].rotation.y = rc.time * rotSpeed * 1.2;
        sculptureGroup.children[0].rotation.x = rc.time * rotSpeed * 0.8;
        sculptureGroup.children[1].rotation.z = -rc.time * rotSpeed;
        sculptureGroup.children[2].rotation.x = rc.time * rotSpeed * 0.7;
      } else if (pluginId === '3d-beat-ball-stage' && beatBallMesh && beatBallRing) {
        const hit = a.beat ? Math.max(0.45, beat) : a.onset > 0.3 ? a.onset * 0.7 : 0;
        if (hit > 0.25 && ballY < 0.8) ballVy = Math.max(ballVy, 2.8 + hit * 3.8);
        ballVy -= 10.5 * rc.dt;
        ballY += ballVy * rc.dt;
        if (ballY < 0) { ballY = 0; ballVy = Math.abs(ballVy) > 0.8 ? -ballVy * 0.35 : 0; }
        if (ballY > 2.4) { ballY = 2.4; ballVy = -Math.abs(ballVy) * 0.35; }
        beatBallMesh.position.y = -0.75 + ballY;
        const squash = ballY < 0.08 ? 0.2 : 0;
        beatBallMesh.scale.set(1 + squash + beat * 0.12, 1 - squash * 0.65 + beat * 0.1, 1 + squash + beat * 0.12);
        beatBallRing.scale.setScalar(1 + beat * 1.15);
        (beatBallRing.material as THREE.MeshBasicMaterial).color.set(resolveColor(rc, 0.7, beat));
        (beatBallRing.material as THREE.MeshBasicMaterial).opacity = 0.25 + beat * 0.75;
        if (perItemMats[0]) {
          perItemMats[0].emissive.set(resolveColor(rc, 0.5, beat));
          perItemMats[0].emissiveIntensity = 0.08 + beat * 0.85;
        }
        root.rotation.y = Math.sin(rc.time * rotSpeed * 0.5) * 0.35;
      } else if (pluginId === '3d-color-cube-matrix' && cubeItems.length > 0) {
        cubeItems.forEach((cube, i) => {
          const t = i / cubeItems.length;
          const v = sampleBin(a.bins, t);
          cube.scale.setScalar(0.5 + v * 0.45 + beat * 0.22);
          cube.rotation.x = rc.time * 0.6 + i * 0.1;
          cube.rotation.y = rc.time * 0.8 + i * 0.15;
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.04 + v * 0.48 + beat * 0.55;
          }
        });
        root.rotation.y = rc.time * rotSpeed * 0.7;
      } else if (pluginId === '3d-ribbon-helix' && helixSpheres.length > 0) {
        helixSpheres.forEach((h, i) => {
          const t = i / (helixSpheres.length - 1);
          const v = sampleBin(a.bins, t);
          const y = (t - 0.5) * 4.4;
          const angle = t * Math.PI * 3.5 + rc.time * (1.2 + rotSpeed);
          const rad = 0.9 + v * 0.35 + beat * 0.18;
          h.a.position.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad);
          h.b.position.set(-Math.cos(angle) * rad, y, -Math.sin(angle) * rad);
          h.rung.position.set(0, y, 0);
          h.rung.rotation.y = -angle;
          h.rung.scale.set(rad * 1.1, 1, 1);
          const mA = perItemMats[i * 2];
          const mB = perItemMats[i * 2 + 1];
          if (mA) { const c = resolveColor(rc, t, v); mA.color.set(c); mA.emissive.set(c); mA.emissiveIntensity = 0.1 + v * 0.9 + beat * 1.1; }
          if (mB) { const c = resolveColor(rc, (t + 0.5) % 1, v); mB.color.set(c); mB.emissive.set(c); mB.emissiveIntensity = 0.1 + v * 0.9 + beat * 1.1; }
        });
      } else if (pluginId === '3d-crystal-cluster' && crystals.length > 0) {
        crystals.forEach((cr, i) => {
          const t = i / crystals.length;
          const v = sampleBin(a.bins, t);
          cr.scale.set(0.9 + beat * 0.25, 0.55 + v * 1.45 + beat * 0.55, 0.9 + beat * 0.25);
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.05 + v * 0.95 + beat * 1.35;
          }
        });
        root.rotation.y = rc.time * rotSpeed * 0.85;
      } else if (pluginId === '3d-orbital-atoms' && atomCore) {
        atomCore.scale.setScalar(0.82 + beat * 0.48 + a.bands.bass * 0.25);
        atomRings.forEach((ring, i) => {
          ring.rotation.x += rc.dt * (0.6 + i * 0.25 + beat * 1.4);
          ring.rotation.z += rc.dt * (0.5 + i * 0.18 + beat * 1.2);
          const m = perItemMats[i + 1];
          if (m) {
            const cHex = resolveColor(rc, i / 4, beat);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.08 + beat * 1.45 + a.energy * 0.35;
          }
        });
      } else if (pluginId === '3d-sound-ripple-disc' && rippleDiscs.length > 0) {
        rippleDiscs.forEach((disc, i) => {
          const t = i / rippleDiscs.length;
          const v = sampleBin(a.bins, t);
          disc.position.y = Math.sin(rc.time * 4 - i * 0.7) * (0.18 + v * 0.65 + beat * 0.35);
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.05 + v * 0.95 + beat * 1.2;
          }
        });
        root.rotation.y = rc.time * rotSpeed * 0.4;
      } else if (pluginId === '3d-neon-city' && cityBlocks.length > 0) {
        cityBlocks.forEach((blk, i) => {
          const t = (i % 9) / 8;
          const v = sampleBin(a.bins, t);
          const h = Math.max(0.25, 0.5 + v * 2.8 + beat * 0.65);
          blk.scale.y = h;
          blk.position.y = -1.2 + h * 0.5;
          const m = perItemMats[i];
          if (m) {
            const cHex = resolveColor(rc, t, v);
            m.color.set(cHex);
            m.emissive.set(cHex);
            m.emissiveIntensity = 0.04 + v * 0.85 + beat * 1.3;
          }
        });
        root.rotation.y = Math.sin(rc.time * rotSpeed * 0.4) * 0.25;
      } else if (vortexPoints && vortexBasePos) {
        root.rotation.y = rc.time * (0.8 + rotSpeed + beat * 1.6);
        vortexPoints.scale.setScalar(1 + beat * 0.16);
        if (mainMaterial && 'size' in mainMaterial) {
          (mainMaterial as THREE.PointsMaterial).size = 0.06 + beat * 0.12;
        }
      }

      renderer.render(scene, camera);
      rc.ctx.drawImage(canvas, 0, 0, rc.width, rc.height);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
