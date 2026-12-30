import { LAYER_TYPE_LABELS } from '@/config/layerTypes';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Grid3x3,
  Shield,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sliders,
  Layers,
  Pencil,
  Crosshair,
  Copy,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  FlipHorizontal2,
  FlipVertical2,
  Type,
  Palette,
} from 'lucide-react';
import { ASPECT_RATIO_PRESETS } from '@/config/app';
import { computeAspectPresetDimensions } from '@/utils/dimensions';
import { CompositionEngine, type CompositionMediaCache } from '@/engines/composition/compositor';
import { usesSequence } from '@/engines/composition/vizSequence';
import { getTrackBeats } from '@/engines/analysis/trackBeats';
import type { BeatGrid } from '@/engines/analysis/beatGrid';
import { audioEngine } from '@/engines/audio/audioEngine';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { useProjectStore } from '@/stores/useProjectStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { createEmptyAnalysisFrame } from '@/engines/analysis/audioMetrics';
import { makeImageLayer, makeTextLayer, makeVizLayer, BUILTIN_TEMPLATES } from '@/templates/builtinTemplates';
import { ALL_VISUALIZERS } from '@/visualizers/registry';
import { DEFAULT_AUDIO_REACTIVITY } from '@/types';
import { isLightColor } from '@/utils/color';
import { isSupportedAudioExtension, isSupportedImageExtension, isSupportedVideoExtension } from '@/utils/sanitization';
import {
  describeCanvasDrop,
  endCanvasDrag,
  getActiveCanvasDrag,
  LAYAMAYA_DND_MIME,
  readCanvasDropPayload,
  type CanvasDropPayload,
} from '@/utils/canvasDnd';
import { createId } from '@/utils/random';
import { IconButton, cn } from '@/components/common/ui';
import type { Layer } from '@/types';

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot' | 'move';

interface DragState {
  layerId: string;
  mode: HandleId;
  pointerId: number;
  startPx: number;
  startPy: number;
  canvasW: number;
  canvasH: number;
  origX: number;
  origY: number;
  origWidth: number;
  origHeight: number;
  origScale: number;
  origRotation: number;
  lockAspect: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  layerId: string | null;
}

function getLayerBoxPx(layer: Layer, cw: number, ch: number) {
  const cx = layer.transform.x * cw;
  const cy = layer.transform.y * ch;
  const bw = layer.transform.width * cw * layer.transform.scale;
  const bh = layer.transform.height * ch * layer.transform.scale;
  const rotRad = (layer.transform.rotation * Math.PI) / 180;
  const handleSize = Math.max(8, Math.min(14, Math.min(cw, ch) * 0.015));
  return { cx, cy, bw, bh, rotRad, handleSize };
}

function toLocal(px: number, py: number, cx: number, cy: number, rotRad: number) {
  const dx = px - cx;
  const dy = py - cy;
  const c = Math.cos(-rotRad);
  const s = Math.sin(-rotRad);
  return { lx: dx * c - dy * s, ly: dx * s + dy * c };
}

function toWorldDelta(dx: number, dy: number, rotRad: number) {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  return { wx: dx * c - dy * s, wy: dx * s + dy * c };
}

function hitTestSelectedHandle(px: number, py: number, layer: Layer, cw: number, ch: number): HandleId | null {
  const { cx, cy, bw, bh, rotRad, handleSize } = getLayerBoxPx(layer, cw, ch);
  const { lx, ly } = toLocal(px, py, cx, cy, rotRad);
  const pad = Math.max(12, handleSize * 1.35);

  // Rotation knob at (0, -bh/2 - 28)
  if (Math.hypot(lx, ly - (-bh * 0.5 - 28)) <= Math.max(14, handleSize * 1.15)) {
    return 'rot';
  }

  // 4 corners (prioritized over edges)
  const hw = bw * 0.5;
  const hh = bh * 0.5;
  const corners: Array<[HandleId, number, number]> = [
    ['nw', -hw, -hh],
    ['ne', hw, -hh],
    ['se', hw, hh],
    ['sw', -hw, hh],
  ];
  for (const [id, hx, hy] of corners) {
    if (Math.abs(lx - hx) <= pad && Math.abs(ly - hy) <= pad) return id;
  }

  // 4 edge midpoints AND full edge strips so clicking anywhere along an edge resizes intuitively
  if (Math.abs(ly - -hh) <= pad && Math.abs(lx) <= hw + pad * 0.5) return 'n';
  if (Math.abs(ly - hh) <= pad && Math.abs(lx) <= hw + pad * 0.5) return 's';
  if (Math.abs(lx - -hw) <= pad && Math.abs(ly) <= hh + pad * 0.5) return 'w';
  if (Math.abs(lx - hw) <= pad && Math.abs(ly) <= hh + pad * 0.5) return 'e';

  return null;
}

function hitTestLayerBody(px: number, py: number, layer: Layer, cw: number, ch: number): boolean {
  const { cx, cy, bw, bh, rotRad } = getLayerBoxPx(layer, cw, ch);
  const { lx, ly } = toLocal(px, py, cx, cy, rotRad);
  const hw = Math.max(24, bw * 0.5);
  const hh = Math.max(20, bh * 0.5);
  return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
}

function getCursorForHandle(handle: HandleId | null, rotationDeg = 0): string {
  if (!handle) return 'default';
  if (handle === 'move') return 'move';
  if (handle === 'rot') return 'grab';
  const baseAngles: Record<Exclude<HandleId, 'move' | 'rot'>, number> = {
    e: 0,
    w: 180,
    n: 270,
    s: 90,
    se: 45,
    nw: 225,
    ne: 315,
    sw: 135,
  };
  const ang = (((baseAngles[handle] + rotationDeg) % 180) + 180) % 180;
  if (ang < 22.5 || ang >= 157.5) return 'ew-resize';
  if (ang < 67.5) return 'nwse-resize';
  if (ang < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/**
 * Interactive high-FPS studio preview canvas.
 * Runs completely outside React state inside requestAnimationFrame.
 * Supports direct drag-to-move, corner & edge midpoint resize handles, rotation knob,
 * auto-opening property inspector on click, and right-click context menu.
 */
export function StudioCanvas({
  onMediaCacheReady,
  onOpenInspector,
}: {
  onMediaCacheReady?: (cache: CompositionMediaCache) => void;
  onOpenInspector?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRef = useRef<CompositionEngine | null>(null);
  const mediaCacheRef = useRef<CompositionMediaCache>({
    artwork: null,
    images: new Map(),
    videos: new Map(),
  });

  const [containerSize, setContainerSize] = useState({ w: 640, h: 480 });
  const [hoverCursor, setHoverCursor] = useState<string>('default');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingLayerId, setRenamingLayerId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dropHover, setDropHover] = useState<{
    nx: number;
    ny: number;
    payload: CanvasDropPayload | null;
    hasFiles: boolean;
  } | null>(null);
  const dragDepthRef = useRef(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);

  const project = useProjectStore((s) => s.project);
  const updateLayerTransform = useProjectStore((s) => s.updateLayerTransform);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const addLayer = useProjectStore((s) => s.addLayer);
  const removeLayer = useProjectStore((s) => s.removeLayer);
  const duplicateLayer = useProjectStore((s) => s.duplicateLayer);
  const moveLayerOrder = useProjectStore((s) => s.moveLayerOrder);
  const applyTheme = useProjectStore((s) => s.applyTheme);
  const applyTemplate = useProjectStore((s) => s.applyTemplate);
  const customTemplates = useProjectStore((s) => s.customTemplates);
  const updateProject = useProjectStore((s) => s.updateProject);
  const changeAspectRatio = useProjectStore((s) => s.changeAspectRatio);
  const tracks = useLibraryStore((s) => s.tracks);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const getAssetUrl = useLibraryStore((s) => s.getAssetUrl);
  const selectTrack = useLibraryStore((s) => s.selectTrack);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const uploadAsset = useLibraryStore((s) => s.uploadAsset);

  const selectedLayerIds = useEditorStore((s) => s.selectedLayerIds);
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);
  const setRightCollapsed = useEditorStore((s) => s.setRightCollapsed);
  const pushToast = useEditorStore((s) => s.pushToast);
  const canvasZoom = useEditorStore((s) => s.canvasZoom);
  const setCanvasZoom = useEditorStore((s) => s.setCanvasZoom);
  const previewQuality = useEditorStore((s) => s.previewQuality);
  const fullscreenPreview = useEditorStore((s) => s.fullscreenPreview);
  const setFullscreenPreview = useEditorStore((s) => s.setFullscreenPreview);
  const exportDialogOpen = useEditorStore((s) => s.exportDialogOpen);
  const setPlaybackTelemetry = useEditorStore((s) => s.setPlaybackTelemetry);
  const isPlayingUi = useEditorStore((s) => s.isPlaying);
  const settings = useSettingsStore((s) => s.settings);

  const activeTrack = tracks.find((t) => t.id === activeTrackId);

  // Refs read inside RAF loop without re-creating the animation loop on every state tweak
  const projectRef = useRef(project);
  const trackRef = useRef(activeTrack);
  const selectedRef = useRef(selectedLayerIds);
  const settingsRef = useRef(settings);
  const qualityRef = useRef(previewQuality);
  const exportOpenRef = useRef(exportDialogOpen);
  const beatGridRef = useRef<BeatGrid | null>(null);
  projectRef.current = project;
  trackRef.current = activeTrack;
  selectedRef.current = selectedLayerIds;
  settingsRef.current = settings;
  qualityRef.current = previewQuality;
  exportOpenRef.current = exportDialogOpen;

  // Measure container cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Beat positions are only worked out when a layer actually changes style on the beat
  const needsBeats = project.layers.some((l) => l.type === 'visualization' && usesSequence(l) && l.sequence.trigger !== 'seconds');
  const activeId = activeTrack?.id;
  useEffect(() => {
    beatGridRef.current = null;
    if (!needsBeats || !activeId) return;
    let cancelled = false;
    void getTrackBeats(activeId, () => useLibraryStore.getState().getTrackBlob(activeId)).then((grid) => {
      if (!cancelled) beatGridRef.current = grid;
    });
    return () => {
      cancelled = true;
    };
  }, [needsBeats, activeId]);

  // Preload track artwork into ImageBitmap/HTMLImageElement
  useEffect(() => {
    const url = activeTrack?.metadata.artworkDataUrl;
    if (!url) {
      mediaCacheRef.current.artwork = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      mediaCacheRef.current.artwork = img;
    };
    img.src = url;
  }, [activeTrack?.metadata.artworkDataUrl]);

  // Preload referenced image & video assets
  useEffect(() => {
    let cancelled = false;
    const syncAssets = async () => {
      for (const layer of project.layers) {
        if ((layer.type === 'image' || layer.type === 'background') && layer.assetId && !mediaCacheRef.current.images.has(layer.assetId)) {
          if (layer.type === 'background' && layer.style === 'video') continue;
          const url = await getAssetUrl(layer.assetId);
          if (!url || cancelled) continue;
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            if (!cancelled && layer.assetId) {
              mediaCacheRef.current.images.set(layer.assetId, img);
            }
          };
          img.src = url;
        }
        if ((layer.type === 'video' || (layer.type === 'background' && layer.style === 'video')) && layer.assetId && !mediaCacheRef.current.videos.has(layer.assetId)) {
          const url = await getAssetUrl(layer.assetId);
          if (!url || cancelled) continue;
          const vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.src = url;
          vid.muted = true; // default mute background video
          vid.loop = true;
          vid.playsInline = true;
          void vid.play().catch(() => {});
          mediaCacheRef.current.videos.set(layer.assetId, vid);
        }
      }
      onMediaCacheReady?.(mediaCacheRef.current);
    };
    void syncAssets();
    return () => {
      cancelled = true;
    };
  }, [project.layers, getAssetUrl, onMediaCacheReady]);

  // Main high-frequency RAF render loop (ZERO React setState per frame!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const compositor = new CompositionEngine();
    compositorRef.current = compositor;
    const idleFrame = createEmptyAnalysisFrame(0, 48000);

    let rafId = 0;
    let lastPerf = performance.now();
    let fpsFrames = 0;
    let fpsTimer = lastPerf;
    let telemetryTimer = lastPerf;

    const tick = (now: number) => {
      if (exportOpenRef.current) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const p = projectRef.current;
      const st = settingsRef.current;
      const dt = Math.min(0.05, Math.max(0.008, (now - lastPerf) / 1000));
      const minFrameMs = st.previewFpsLimit === 30 ? 32 : 0;
      if (minFrameMs > 0 && now - lastPerf < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastPerf = now;

      // Keep canvas backing buffer bounded for smooth interactive framerate
      const scale = Math.min(st.previewResolutionScale, qualityRef.current);
      const maxEdge = Math.round(1280 * scale);
      const aspect = p.canvas.width / Math.max(1, p.canvas.height);
      const targetW = aspect >= 1 ? Math.min(maxEdge, p.canvas.width) : Math.round(Math.min(maxEdge, p.canvas.height) * aspect);
      const targetH = aspect >= 1 ? Math.round(targetW / aspect) : Math.min(maxEdge, p.canvas.height);
      const safeW = Math.max(160, Math.round(targetW));
      const safeH = Math.max(160, Math.round(targetH));

      if (canvas.width !== safeW || canvas.height !== safeH) {
        canvas.width = safeW;
        canvas.height = safeH;
      }

      const playing = playbackEngine.isPlayingNow();
      const playbackTime = playbackEngine.getExactTime();
      const vizLayer = p.layers.find((l) => l.type === 'visualization');
      const reactivity = vizLayer?.reactivity ?? p.layers[0].reactivity;

      const analysis = playing
        ? audioEngine.sampleAnalysis(playbackTime, reactivity, dt)
        : (() => {
            idleFrame.time = now / 1000;
            // Subtle idle breath when paused — zero fake spectrum energy
            idleFrame.beatIntensity = 0;
            idleFrame.rms = 0;
            idleFrame.energy = 0;
            idleFrame.bins.fill(0.025);
            idleFrame.waveform.fill(0);
            idleFrame.waveformLeft.fill(0);
            idleFrame.waveformRight.fill(0);
            return idleFrame;
          })();

      const tr = trackRef.current;
      compositor.render({
        ctx,
        width: safeW,
        height: safeH,
        project: p,
        analysis,
        time: playing ? playbackTime : now / 1000,
        dt,
        trackMeta: {
          title: tr?.metadata.displayTitle || 'Untitled Track',
          artist: tr?.metadata.artist || '',
          album: tr?.metadata.album || '',
          duration: tr?.metadata.durationSec || 24,
        },
        media: mediaCacheRef.current,
        qualityScale: scale,
        reducedMotion: st.reducedMotion,
        disableFlashing: st.disableFlashingEffects,
        selectedLayerIds: selectedRef.current,
        showEditorOverlays: true,
        isExport: false,
        beatGrid: playing ? beatGridRef.current : null,
      });

      // Throttled FPS & BPM telemetry (~2 Hz, never 60 Hz!)
      fpsFrames += 1;
      if (now - fpsTimer >= 1000) {
        const fps = Math.round((fpsFrames * 1000) / (now - fpsTimer));
        fpsFrames = 0;
        fpsTimer = now;
        if (now - telemetryTimer >= 900) {
          telemetryTimer = now;
          setPlaybackTelemetry({
            liveFps: fps,
            estimatedBpm: analysis.estimatedBpm,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      compositor.dispose();
      compositorRef.current = null;
    };
  }, [setPlaybackTelemetry]);

  // Calculate display box matching exact aspect ratio
  const pad = fullscreenPreview ? 24 : containerSize.w < 640 ? 12 : 36;
  const availW = Math.max(120, containerSize.w - pad * 2);
  const availH = Math.max(120, containerSize.h - pad * 2);
  const ratio = project.canvas.width / Math.max(1, project.canvas.height);
  let fitW = availW;
  let fitH = fitW / ratio;
  if (fitH > availH) {
    fitH = availH;
    fitW = fitH * ratio;
  }
  const zoomMul = canvasZoom === 'fit' ? 1 : canvasZoom;
  const displayW = Math.round(fitW * zoomMul);
  const displayH = Math.round(fitH * zoomMul);

  // Dismiss context menu cleanly on outside click, Escape, scroll, or resize
  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(ev.target as Node)) return;
      setContextMenu(null);
      setRenamingLayerId(null);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setContextMenu(null);
        setRenamingLayerId(null);
      }
    };
    const onClose = () => {
      setContextMenu(null);
      setRenamingLayerId(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [contextMenu]);

  const clientToCanvasPx = (clientX: number, clientY: number, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const py = ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    return { px, py, cw: canvas.width, ch: canvas.height };
  };

  // Hit-testing handles (corners, edge midpoints, rotation knob) & layer bodies
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button === 2) return; // Handled by onContextMenu
      setContextMenu(null);
      setRenamingLayerId(null);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { px, py, cw, ch } = clientToCanvasPx(e.clientX, e.clientY, canvas);

      // 1. Check active resize/rotation handles on currently selected unlocked layers first
      for (let i = project.layers.length - 1; i >= 0; i--) {
        const l = project.layers[i];
        if (!selectedLayerIds.includes(l.id) || !l.visible || l.locked || l.type === 'background' || l.type === 'effect') continue;
        const handle = hitTestSelectedHandle(px, py, l, cw, ch);
        if (handle) {
          dragStateRef.current = {
            layerId: l.id,
            mode: handle,
            pointerId: e.pointerId,
            startPx: px,
            startPy: py,
            canvasW: cw,
            canvasH: ch,
            origX: l.transform.x,
            origY: l.transform.y,
            origWidth: l.transform.width,
            origHeight: l.transform.height,
            origScale: l.transform.scale,
            origRotation: l.transform.rotation,
            lockAspect: l.transform.lockAspectRatio,
          };
          setHoverCursor(getCursorForHandle(handle, l.transform.rotation));
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }

      // 2. Otherwise search top -> bottom layer bodies for selection + move
      for (let i = project.layers.length - 1; i >= 0; i--) {
        const l = project.layers[i];
        if (!l.visible || l.locked || l.type === 'background' || l.type === 'effect') continue;
        if (hitTestLayerBody(px, py, l, cw, ch)) {
          // Clicking any layer automatically opens the Right Property Inspector to edit it!
          selectLayer(l.id, e.shiftKey, true);
          dragStateRef.current = {
            layerId: l.id,
            mode: 'move',
            pointerId: e.pointerId,
            startPx: px,
            startPy: py,
            canvasW: cw,
            canvasH: ch,
            origX: l.transform.x,
            origY: l.transform.y,
            origWidth: l.transform.width,
            origHeight: l.transform.height,
            origScale: l.transform.scale,
            origRotation: l.transform.rotation,
            lockAspect: l.transform.lockAspectRatio,
          };
          setHoverCursor('move');
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
      clearSelection();
      setHoverCursor('default');
    },
    [project.layers, selectedLayerIds, selectLayer, clearSelection],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ds = dragStateRef.current;
      const { px, py, cw, ch } = clientToCanvasPx(e.clientX, e.clientY, canvas);

      if (!ds) {
        // Dynamic hover cursor over selected handles / layer bodies
        for (let i = project.layers.length - 1; i >= 0; i--) {
          const l = project.layers[i];
          if (!selectedLayerIds.includes(l.id) || !l.visible || l.locked || l.type === 'background' || l.type === 'effect') continue;
          const h = hitTestSelectedHandle(px, py, l, cw, ch);
          if (h) {
            setHoverCursor(getCursorForHandle(h, l.transform.rotation));
            return;
          }
        }
        for (let i = project.layers.length - 1; i >= 0; i--) {
          const l = project.layers[i];
          if (!l.visible || l.locked || l.type === 'background' || l.type === 'effect') continue;
          if (hitTestLayerBody(px, py, l, cw, ch)) {
            setHoverCursor('move');
            return;
          }
        }
        setHoverCursor('default');
        return;
      }

      if (ds.mode === 'move') {
        let nextX = ds.origX + (px - ds.startPx) / Math.max(1, ds.canvasW);
        let nextY = ds.origY + (py - ds.startPy) / Math.max(1, ds.canvasH);

        if (project.canvas.snapToGuides) {
          if (Math.abs(nextX - 0.5) < 0.018) nextX = 0.5;
          if (Math.abs(nextY - 0.5) < 0.018) nextY = 0.5;
        }
        if (project.canvas.snapToGrid) {
          const gStep = 0.05;
          nextX = Math.round(nextX / gStep) * gStep;
          nextY = Math.round(nextY / gStep) * gStep;
        }

        updateLayerTransform(
          ds.layerId,
          { x: Math.max(0, Math.min(1, nextX)), y: Math.max(0, Math.min(1, nextY)) },
          `drag-${ds.layerId}`,
        );
        return;
      }

      if (ds.mode === 'rot') {
        const cx = ds.origX * ds.canvasW;
        const cy = ds.origY * ds.canvasH;
        let deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        deg = ((deg + 180) % 360 + 360) % 360 - 180;
        updateLayerTransform(ds.layerId, { rotation: Math.round(deg * 10) / 10 }, `rot-${ds.layerId}`);
        return;
      }

      // Corner & Edge midpoint resize in the layer's local rotated frame (keeps opposite edge anchored!)
      const rotRad = (ds.origRotation * Math.PI) / 180;
      const c = Math.cos(-rotRad);
      const s = Math.sin(-rotRad);
      const dx = px - ds.startPx;
      const dy = py - ds.startPy;
      const dlx = dx * c - dy * s;
      const dly = dx * s + dy * c;

      const origBw = ds.origWidth * ds.canvasW * ds.origScale;
      const origBh = ds.origHeight * ds.canvasH * ds.origScale;
      const minBw = 28;
      const minBh = 22;

      const hasW = ds.mode.includes('w');
      const hasE = ds.mode.includes('e');
      const hasN = ds.mode.includes('n');
      const hasS = ds.mode.includes('s');

      let left = -origBw * 0.5;
      let right = origBw * 0.5;
      let top = -origBh * 0.5;
      let bottom = origBh * 0.5;

      if (hasW) left = Math.min(right - minBw, left + dlx);
      if (hasE) right = Math.max(left + minBw, right + dlx);
      if (hasN) top = Math.min(bottom - minBh, top + dly);
      if (hasS) bottom = Math.max(top + minBh, bottom + dly);

      const isCorner = (hasW || hasE) && (hasN || hasS);
      if (isCorner && (e.shiftKey || ds.lockAspect)) {
        const aspect = Math.max(0.1, origBw / Math.max(1, origBh));
        const curW = right - left;
        const curH = bottom - top;
        const scaleFactor = Math.max(curW / Math.max(1, origBw), curH / Math.max(1, origBh));
        const targetW = Math.max(minBw, origBw * scaleFactor);
        const targetH = Math.max(minBh, targetW / aspect);
        if (hasW) left = right - targetW;
        else right = left + targetW;
        if (hasN) top = bottom - targetH;
        else bottom = top + targetH;
      }

      const nextBw = Math.max(minBw, Math.min(ds.canvasW * 2.4, right - left));
      const nextBh = Math.max(minBh, Math.min(ds.canvasH * 2.4, bottom - top));
      const shiftLocalX = (left + right) * 0.5;
      const shiftLocalY = (top + bottom) * 0.5;
      const { wx, wy } = toWorldDelta(shiftLocalX, shiftLocalY, rotRad);

      const safeScale = Math.max(0.05, ds.origScale);
      const nextX = Math.max(-0.5, Math.min(1.5, ds.origX + wx / Math.max(1, ds.canvasW)));
      const nextY = Math.max(-0.5, Math.min(1.5, ds.origY + wy / Math.max(1, ds.canvasH)));
      const nextWidth = Math.max(0.05, Math.min(2.5, nextBw / (ds.canvasW * safeScale)));
      const nextHeight = Math.max(0.04, Math.min(2.5, nextBh / (ds.canvasH * safeScale)));

      updateLayerTransform(
        ds.layerId,
        {
          x: Number(nextX.toFixed(4)),
          y: Number(nextY.toFixed(4)),
          width: Number(nextWidth.toFixed(4)),
          height: Number(nextHeight.toFixed(4)),
        },
        `resize-${ds.layerId}`,
      );
    },
    [project.layers, project.canvas.snapToGrid, project.canvas.snapToGuides, selectedLayerIds, updateLayerTransform],
  );

  const handlePointerUp = useCallback(() => {
    dragStateRef.current = null;
  }, []);

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { px, py, cw, ch } = clientToCanvasPx(e.clientX, e.clientY, canvas);
      for (let i = project.layers.length - 1; i >= 0; i--) {
        const l = project.layers[i];
        if (!l.visible || l.type === 'background' || l.type === 'effect') continue;
        if (hitTestLayerBody(px, py, l, cw, ch)) {
          selectLayer(l.id, false, true);
          onOpenInspector?.();
          return;
        }
      }
    },
    [project.layers, selectLayer, onOpenInspector],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { px, py, cw, ch } = clientToCanvasPx(e.clientX, e.clientY, canvas);

      // Hit-test even locked layers on right-click so users can easily unlock them
      let hitLayer: Layer | null = null;
      for (let i = project.layers.length - 1; i >= 0; i--) {
        const l = project.layers[i];
        if (!l.visible || l.type === 'background' || l.type === 'effect') continue;
        if (hitTestLayerBody(px, py, l, cw, ch)) {
          hitLayer = l;
          break;
        }
      }

      if (hitLayer) {
        selectLayer(hitLayer.id, false, true);
      }

      const menuW = 228;
      const menuH = hitLayer ? 420 : 210;
      const x = Math.max(8, Math.min(window.innerWidth - menuW - 8, e.clientX));
      const y = Math.max(8, Math.min(window.innerHeight - menuH - 8, e.clientY));
      setRenamingLayerId(null);
      setContextMenu({ x, y, layerId: hitLayer?.id ?? null });
    },
    [project.layers, selectLayer],
  );

  const menuLayer = contextMenu?.layerId
    ? project.layers.find((l) => l.id === contextMenu.layerId) ?? null
    : null;
  const menuLayerIdx = menuLayer ? project.layers.findIndex((l) => l.id === menuLayer.id) : -1;
  const canDeleteMenuLayer = Boolean(menuLayer && project.layers.length > 1 && menuLayer.type !== 'background');

  const closeMenu = () => {
    setContextMenu(null);
    setRenamingLayerId(null);
  };

  const getDropCoords = (e: React.DragEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { nx: 0.5, ny: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { nx: Number(nx.toFixed(3)), ny: Number(ny.toFixed(3)) };
  };

  const isAcceptableDrag = (dt: DataTransfer | null): { ok: boolean; hasFiles: boolean } => {
    if (getActiveCanvasDrag()) return { ok: true, hasFiles: false };
    if (!dt) return { ok: false, hasFiles: false };
    const types = Array.from(dt.types || []);
    const hasCustom = types.includes(LAYAMAYA_DND_MIME);
    const hasFiles = types.includes('Files');
    return { ok: hasCustom || hasFiles, hasFiles };
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    const check = isAcceptableDrag(e.dataTransfer);
    if (!check.ok) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    const { nx, ny } = getDropCoords(e);
    setDropHover({ nx, ny, payload: getActiveCanvasDrag(), hasFiles: check.hasFiles });
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const check = isAcceptableDrag(e.dataTransfer);
    if (!check.ok) return;
    e.preventDefault();
    const { nx, ny } = getDropCoords(e);
    setDropHover({ nx, ny, payload: getActiveCanvasDrag(), hasFiles: check.hasFiles });
  };

  const handleDragLeave = () => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropHover(null);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDropHover(null);
    const { nx, ny } = getDropCoords(e);
    const payload = readCanvasDropPayload(e.dataTransfer);
    endCanvasDrag();

    // 1. Internal Studio drag-and-drop (styles, templates, themes, BGs, shapes, text, images, audio)
    if (payload) {
      if (payload.kind === 'style') {
        const plugin = ALL_VISUALIZERS.find((v) => v.id === payload.pluginId);
        if (!plugin) return;
        const activeViz =
          project.layers.find((l) => l.type === 'visualization' && selectedLayerIds.includes(l.id)) ??
          project.layers.find((l) => l.type === 'visualization');
        if (e.shiftKey && activeViz && activeViz.type === 'visualization') {
          updateLayer(activeViz.id, (l) =>
            l.type === 'visualization' ? { ...l, pluginId: plugin.id, name: plugin.name, config: { ...plugin.defaultConfig }, sequence: undefined } : l,
          );
          selectLayer(activeViz.id, false, true);
          pushToast({ kind: 'success', title: `Replaced style with "${plugin.name}"` });
        } else {
          const layer = makeVizLayer(createId('layer'), plugin.name, plugin.id, {
            blendMode: 'screen',
            transform: {
              x: nx,
              y: ny,
              width: 0.78,
              height: 0.5,
              scale: 1,
              rotation: 0,
              opacity: 0.92,
              anchor: 'center',
              flipX: false,
              flipY: false,
              lockAspectRatio: true,
            },
          });
          addLayer(layer);
          selectLayer(layer.id, false, true);
          pushToast({ kind: 'success', title: `Added "${plugin.name}" layer`, description: 'Drag edges to resize or press Ctrl+Z to undo.' });
        }
        return;
      }

      if (payload.kind === 'template') {
        const tpl = [...customTemplates, ...BUILTIN_TEMPLATES].find((t) => t.id === payload.templateId);
        if (!tpl) return;
        applyTemplate(tpl, { keepStyle: payload.keepStyle, keepTheme: payload.keepTheme });
        pushToast({
          kind: 'info',
          title: `Applied "${tpl.name}"`,
          description: `${payload.keepStyle ? 'Style kept' : 'Style updated'} · ${payload.keepTheme ? 'Theme kept' : 'Theme updated'} (Undo: Ctrl+Z).`,
        });
        return;
      }

      if (payload.kind === 'theme') {
        applyTheme(payload.themeId);
        pushToast({ kind: 'success', title: `Applied theme "${payload.name}"` });
        return;
      }

      if (payload.kind === 'background') {
        const nextLight = payload.bgStyle.startsWith('light-');
        const targetBg = nextLight ? '#f7f4fb' : '#050507';
        const targetInk = nextLight ? '#1a1523' : '#f8fafc';
        updateProject((p) => ({
          ...p,
          palette: { ...p.palette, background: targetBg, text: targetInk },
          layers: p.layers.map((l) => {
            if (l.type === 'background') {
              return { ...l, style: payload.bgStyle, solidColor: targetBg, vignette: nextLight ? 0 : Math.max(l.vignette, 0.25) };
            }
            if ((l.type === 'text' || l.type === 'watermark') && !l.useGradient) {
              if (nextLight && isLightColor(l.color)) return { ...l, color: '#1a1523' };
              if (!nextLight && !isLightColor(l.color)) return { ...l, color: '#f8fafc' };
            }
            return l;
          }),
        }));
        pushToast({ kind: 'success', title: `Background: "${payload.name}"` });
        return;
      }

      if (payload.kind === 'shape') {
        const id = createId('layer');
        addLayer({
          id,
          name: payload.name,
          type: 'shape',
          visible: true,
          locked: false,
          blendMode: 'source-over',
          transform: { x: nx, y: ny, width: 0.35, height: 0.25, scale: 1, rotation: 0, opacity: 0.85, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: true },
          reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
          keyframes: [],
          shape: payload.shapeKind,
          fillColor: project.palette.primary,
          fillOpacity: payload.shapeKind === 'ring' || payload.shapeKind === 'line' ? 0 : 0.25,
          strokeColor: project.palette.secondary,
          strokeWidth: 3,
          borderRadius: 0.12,
          pulseWithBeat: 0.6,
        });
        selectLayer(id, false, true);
        return;
      }

      if (payload.kind === 'text') {
        const layer = makeTextLayer(createId('layer'), payload.label, payload.source, payload.defaultText, {
          fontSize: payload.source === 'watermark' ? 2.4 : payload.source === 'timestamp' ? 2.8 : 4.2,
          transform: {
            x: nx,
            y: ny,
            width: 0.82,
            height: 0.08,
            scale: 1,
            rotation: 0,
            opacity: payload.source === 'watermark' ? 0.6 : 1,
            anchor: 'center',
            flipX: false,
            flipY: false,
            lockAspectRatio: false,
          },
        });
        addLayer(layer);
        selectLayer(layer.id, false, true);
        return;
      }

      if (payload.kind === 'image-asset') {
        const layer = makeImageLayer(createId('layer'), payload.name.slice(0, 20), {
          source: 'asset',
          assetId: payload.assetId,
          transform: {
            x: nx,
            y: ny,
            width: 0.42,
            height: 0.42,
            scale: 1,
            rotation: 0,
            opacity: 1,
            anchor: 'center',
            flipX: false,
            flipY: false,
            lockAspectRatio: true,
          },
        });
        addLayer(layer);
        selectLayer(layer.id, false, true);
        return;
      }

      if (payload.kind === 'audio-track') {
        void selectTrack(payload.trackId, true);
        updateProject((p) => ({ ...p, trackId: payload.trackId }));
        pushToast({ kind: 'success', title: `Now playing "${payload.name}"` });
        return;
      }
    }

    // 2. Native OS File drag-and-drop (Audio / Image / Video) directly onto canvas
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;

    const audioFiles = files.filter((f) => isSupportedAudioExtension(f.name) || f.type.startsWith('audio/'));
    if (audioFiles.length > 0) {
      const res = await uploadAudioFiles(audioFiles);
      if (res.added.length > 0) {
        updateProject((p) => ({ ...p, trackId: res.added[0].id }));
        void selectTrack(res.added[0].id, true);
        pushToast({ kind: 'success', title: `Loaded & playing "${res.added[0].metadata.displayTitle}"` });
      }
      res.errors.forEach((err) => pushToast({ kind: 'error', title: err }));
      return;
    }

    const first = files[0];
    if (isSupportedImageExtension(first.name) || first.type.startsWith('image/')) {
      const res = await uploadAsset(first, 'image');
      if (res.asset) {
        const layer = makeImageLayer(createId('layer'), res.asset.name.slice(0, 20), {
          source: 'asset',
          assetId: res.asset.id,
          transform: { x: nx, y: ny, width: 0.44, height: 0.44, scale: 1, rotation: 0, opacity: 1, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: true },
        });
        addLayer(layer);
        selectLayer(layer.id, false, true);
        pushToast({ kind: 'success', title: `Added image "${res.asset.name}"` });
      } else if (res.error) pushToast({ kind: 'error', title: res.error });
    } else if (isSupportedVideoExtension(first.name) || first.type.startsWith('video/')) {
      const res = await uploadAsset(first, 'video');
      if (res.asset) {
        updateProject((p) => ({
          ...p,
          layers: p.layers.map((l) =>
            l.type === 'background' ? { ...l, style: 'video', assetId: res.asset!.id, videoMuted: true } : l,
          ),
        }));
        pushToast({ kind: 'success', title: 'Set dropped video as background (muted)' });
      } else if (res.error) pushToast({ kind: 'error', title: res.error });
    }
  };

  const dropMeta = dropHover ? describeCanvasDrop(dropHover.payload, dropHover.hasFiles) : null;

  const hasTransparentBg = project.layers.some(
    (l) => l.type === 'background' && l.visible && l.style === 'transparent',
  );

  return (
    <div
      className={cn(
        'relative flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas-well)]',
        fullscreenPreview && 'fixed inset-0 z-[70]',
      )}
    >
      {/* Main Canvas Stage (universal drop zone for styles, templates, themes, BGs, shapes, text, images, audio & OS files) */}
      <div
        ref={containerRef}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={(e) => void handleDrop(e)}
        className="relative flex flex-1 items-center justify-center overflow-auto p-4"
      >
        <div
          style={{ width: displayW, height: displayH }}
          className={cn(
            'relative shrink-0 overflow-hidden rounded-sm shadow-2xl ring-1 ring-white/10 transition-shadow',
            hasTransparentBg && 'canvas-checkerboard',
            dropHover && 'ring-2 ring-[var(--accent)] shadow-[0_0_0_4px_rgba(157,107,255,0.22)]',
          )}
        >
          <canvas
            ref={canvasRef}
            style={{ cursor: hoverCursor }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleContextMenu}
            className="h-full w-full block touch-none"
          />

          {/* Live Drag-and-Drop Overlay */}
          {dropHover && dropMeta && (
            <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[var(--accent)]/14 border-2 border-dashed border-[var(--accent)] backdrop-blur-[1px]">
              {dropMeta.positional && (
                <div
                  style={{ left: `${dropHover.nx * 100}%`, top: `${dropHover.ny * 100}%` }}
                  className="absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--accent)]/60 shadow-lg"
                />
              )}
              <div className="mx-3 rounded-lg border border-[var(--accent)]/60 bg-[var(--bg-surface)]/95 px-3.5 py-2 text-center shadow-xl">
                <div className="text-xs font-semibold text-[var(--text-primary)]">{dropMeta.title}</div>
                <div className="mt-0.5 text-[10px] text-[var(--text-secondary)]">{dropMeta.subtitle}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right-Click Canvas Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-[120] w-[228px] overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 text-[11px] text-[var(--text-primary)] shadow-2xl"
          onContextMenu={(e) => e.preventDefault()}
        >
          {menuLayer ? (
            <>
              <div className="border-b border-[var(--border-subtle)] px-3 py-1.5">
                {renamingLayerId === menuLayer.id ? (
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && renameDraft.trim()) {
                        updateLayer(menuLayer.id, (l) => ({ ...l, name: renameDraft.trim() }));
                        closeMenu();
                      } else if (e.key === 'Escape') {
                        setRenamingLayerId(null);
                      }
                    }}
                    onBlur={() => {
                      if (renameDraft.trim()) {
                        updateLayer(menuLayer.id, (l) => ({ ...l, name: renameDraft.trim() }));
                      }
                      setRenamingLayerId(null);
                    }}
                    className="w-full rounded border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px]"
                  />
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{menuLayer.name}</span>
                    <span className="shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {LAYER_TYPE_LABELS[menuLayer.type]}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  selectLayer(menuLayer.id, false, true);
                  setRightCollapsed(false);
                  onOpenInspector?.();
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Sliders className="h-3.5 w-3.5 text-[var(--accent)]" /> Edit Properties
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  selectLayer(menuLayer.id, false, true);
                  setLeftTab('layers');
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Edit in Layers Panel
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setRenameDraft(menuLayer.name);
                  setRenamingLayerId(menuLayer.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Rename Layer
              </button>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateLayerTransform(menuLayer.id, { x: 0.5, y: 0.5 });
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Center on Canvas
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateLayerTransform(menuLayer.id, { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipX: false, flipY: false });
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Reset Transform
              </button>
              <div className="grid grid-cols-2 gap-0.5 px-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    updateLayerTransform(menuLayer.id, { flipX: !menuLayer.transform.flipX });
                    closeMenu();
                  }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Flip X
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    updateLayerTransform(menuLayer.id, { flipY: !menuLayer.transform.flipY });
                    closeMenu();
                  }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <FlipVertical2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Flip Y
                </button>
              </div>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <div className="grid grid-cols-2 gap-0.5 px-1">
                <button
                  type="button"
                  role="menuitem"
                  disabled={menuLayerIdx >= project.layers.length - 1}
                  onClick={() => { moveLayerOrder(menuLayer.id, 'up'); closeMenu(); }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  <ArrowUp className="h-3.5 w-3.5" /> Forward
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={menuLayerIdx <= 0}
                  onClick={() => { moveLayerOrder(menuLayer.id, 'down'); closeMenu(); }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  <ArrowDown className="h-3.5 w-3.5" /> Backward
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={menuLayerIdx >= project.layers.length - 1}
                  onClick={() => { moveLayerOrder(menuLayer.id, 'front'); closeMenu(); }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronsUp className="h-3.5 w-3.5" /> To Front
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={menuLayerIdx <= 0}
                  onClick={() => { moveLayerOrder(menuLayer.id, 'back'); closeMenu(); }}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronsDown className="h-3.5 w-3.5" /> To Back
                </button>
              </div>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const copy = duplicateLayer(menuLayer.id);
                  if (copy) selectLayer(copy.id, false, true);
                  pushToast({ kind: 'success', title: `Duplicated "${menuLayer.name}"` });
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Duplicate Layer
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateLayer(menuLayer.id, (l) => ({ ...l, visible: !l.visible }));
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {menuLayer.visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {menuLayer.visible ? 'Hide Layer' : 'Show Layer'}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateLayer(menuLayer.id, (l) => ({ ...l, locked: !l.locked }));
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {menuLayer.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {menuLayer.locked ? 'Unlock Layer' : 'Lock Layer'}
              </button>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <button
                type="button"
                role="menuitem"
                disabled={!canDeleteMenuLayer}
                onClick={() => {
                  if (!canDeleteMenuLayer) return;
                  removeLayer(menuLayer.id);
                  clearSelection();
                  pushToast({ kind: 'info', title: `Deleted "${menuLayer.name}"` });
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-400 hover:bg-red-500/15 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Layer
              </button>
            </>
          ) : (
            <>
              <div className="border-b border-[var(--border-subtle)] px-3 py-1.5 text-[10px] font-semibold text-[var(--text-muted)]">
                Canvas Actions
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const t = makeTextLayer(createId('layer'), 'Custom Text', 'custom', 'New Text');
                  addLayer(t);
                  selectLayer(t.id, false, true);
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Type className="h-3.5 w-3.5 text-[var(--accent)]" /> Add Text Layer
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setLeftTab('background');
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Palette className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Change Background
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setLeftTab('layers');
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Open Layers Panel
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateProject((p) => ({ ...p, canvas: { ...p.canvas, showGrid: !p.canvas.showGrid } }));
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Grid3x3 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                {project.canvas.showGrid ? 'Hide Grid Overlay' : 'Show Grid Overlay'}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  updateProject((p) => ({ ...p, canvas: { ...p.canvas, showSafeArea: !p.canvas.showSafeArea } }));
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Shield className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                {project.canvas.showSafeArea ? 'Hide Safe Area' : 'Show Safe Area'}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCanvasZoom('fit');
                  closeMenu();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--text-secondary)]" /> Fit Canvas to View
              </button>
            </>
          )}
        </div>
      )}

      {/* Subtle Floating Canvas Controls Bar (includes mobile Aspect Ratio selector!) */}
      <div data-canvas-bar className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2.5 py-1.5 text-[10px] text-[var(--text-secondary)]">
        <div className="flex items-center gap-1.5 font-mono tabular-nums">
          <select
            aria-label="Canvas aspect ratio"
            value={project.canvas.aspectRatioId}
            onChange={(e) => {
              const id = e.target.value;
              const dims = computeAspectPresetDimensions(id, 1080);
              changeAspectRatio(id, dims.width, dims.height, 'fit');
            }}
            className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 font-sans text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
          >
            {ASPECT_RATIO_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
              <option key={p.id} value={p.id}>{p.id} · {p.description.split('(')[0].trim()}</option>
            ))}
          </select>
          <span className="hidden text-[var(--text-muted)] sm:inline">
            {project.canvas.width}×{project.canvas.height}
          </span>
          {!isPlayingUi && (
            <span className="hidden rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-sans text-[10px] text-[var(--text-muted)] min-[1700px]:inline">
              Drag styles, colors or files onto the picture. Right-click for more.
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 max-lg:hidden">
          <IconButton
            label="Toggle grid overlay"
            size="xs"
            active={project.canvas.showGrid}
            onClick={() => updateProject((p) => ({ ...p, canvas: { ...p.canvas, showGrid: !p.canvas.showGrid } }))}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            label="Toggle social safe-area guides"
            size="xs"
            active={project.canvas.showSafeArea}
            onClick={() => updateProject((p) => ({ ...p, canvas: { ...p.canvas, showSafeArea: !p.canvas.showSafeArea } }))}
          >
            <Shield className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            label="Zoom out"
            size="xs"
            onClick={() => setCanvasZoom(canvasZoom === 'fit' ? 0.75 : Math.max(0.25, canvasZoom - 0.15))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </IconButton>
          <button
            type="button"
            onClick={() => setCanvasZoom('fit')}
            className="rounded px-1.5 py-0.5 font-mono text-[10px] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Fit canvas to screen"
          >
            {canvasZoom === 'fit' ? 'Fit' : `${Math.round(canvasZoom * 100)}%`}
          </button>
          <IconButton
            label="Zoom in"
            size="xs"
            onClick={() => setCanvasZoom(canvasZoom === 'fit' ? 1.15 : Math.min(2.5, canvasZoom + 0.15))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Reset view" size="xs" onClick={() => setCanvasZoom('fit')}>
            <RotateCcw className="h-3 w-3" />
          </IconButton>
          <IconButton
            label={fullscreenPreview ? 'Exit fullscreen preview' : 'Fullscreen preview'}
            size="xs"
            active={fullscreenPreview}
            onClick={() => setFullscreenPreview(!fullscreenPreview)}
          >
            {fullscreenPreview ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </IconButton>
        </div>
      </div>
    </div>
  );
}
