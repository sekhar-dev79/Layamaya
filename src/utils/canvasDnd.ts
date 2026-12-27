import type { BackgroundStyle, ShapeKind, TextLayer } from '@/types';

export const LAYAMAYA_DND_MIME = 'application/x-layamaya-dnd';

export type CanvasDropPayload =
  | { kind: 'style'; pluginId: string; name: string }
  | { kind: 'template'; templateId: string; name: string; keepStyle: boolean; keepTheme: boolean }
  | { kind: 'theme'; themeId: string; name: string }
  | { kind: 'background'; bgStyle: BackgroundStyle; name: string }
  | { kind: 'shape'; shapeKind: ShapeKind; name: string }
  | { kind: 'text'; source: TextLayer['source']; label: string; defaultText: string }
  | { kind: 'image-asset'; assetId: string; name: string }
  | { kind: 'audio-track'; trackId: string; name: string };

// HTML5 Drag & Drop blocks reading dataTransfer.getData() during dragover;
// keep the active internal drag item in module memory strictly for live preview labels & crosshair cues.
let activeDragPayload: CanvasDropPayload | null = null;

export function startCanvasDrag(
  e: React.DragEvent,
  payload: CanvasDropPayload,
): void {
  activeDragPayload = payload;
  try {
    e.dataTransfer.setData(LAYAMAYA_DND_MIME, JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', payload.kind === 'text' ? payload.label : payload.name);
    e.dataTransfer.effectAllowed = payload.kind === 'shape' || payload.kind === 'text' || payload.kind === 'image-asset' || payload.kind === 'style' ? 'copy' : 'link';
  } catch {
    // ignore synthetic drag events without dataTransfer
  }
}

export function endCanvasDrag(): void {
  activeDragPayload = null;
}

export function getActiveCanvasDrag(): CanvasDropPayload | null {
  return activeDragPayload;
}

export function readCanvasDropPayload(dt: DataTransfer | null): CanvasDropPayload | null {
  if (!dt) return activeDragPayload;
  try {
    const raw = dt.getData(LAYAMAYA_DND_MIME);
    if (raw) {
      const parsed = JSON.parse(raw) as CanvasDropPayload;
      if (parsed && typeof parsed.kind === 'string') return parsed;
    }
  } catch {
    // invalid payload — fall back gracefully
  }
  return activeDragPayload;
}

export function describeCanvasDrop(
  payload: CanvasDropPayload | null,
  hasFiles: boolean,
): { title: string; subtitle: string; positional: boolean } {
  if (!payload && hasFiles) {
    return {
      title: 'Drop Media File',
      subtitle: 'Audio plays instantly · Image adds layer · Video sets muted BG',
      positional: true,
    };
  }
  if (!payload) {
    return { title: 'Drop onto Canvas', subtitle: 'Add or apply to composition', positional: false };
  }
  switch (payload.kind) {
    case 'style':
      return {
        title: `Add "${payload.name}"`,
        subtitle: 'Drops as stacked layer here · Hold Shift to replace active style',
        positional: true,
      };
    case 'template':
      return {
        title: `Apply Template "${payload.name}"`,
        subtitle: `${payload.keepStyle ? 'Keeps current style' : 'Replaces style'} · ${payload.keepTheme ? 'Keeps current theme' : 'Replaces theme'}`,
        positional: false,
      };
    case 'theme':
      return {
        title: `Apply Theme "${payload.name}"`,
        subtitle: 'Updates color palette & glow — keeps layout & style',
        positional: false,
      };
    case 'background':
      return {
        title: `Apply Background "${payload.name}"`,
        subtitle: 'Auto-adapts text & glow for light/dark readability',
        positional: false,
      };
    case 'shape':
      return {
        title: `Place "${payload.name}"`,
        subtitle: 'Drops shape layer right at cursor',
        positional: true,
      };
    case 'text':
      return {
        title: `Place "${payload.label}"`,
        subtitle: 'Drops text layer right at cursor',
        positional: true,
      };
    case 'image-asset':
      return {
        title: `Place "${payload.name}"`,
        subtitle: 'Drops image layer right at cursor',
        positional: true,
      };
    case 'audio-track':
      return {
        title: `Play "${payload.name}"`,
        subtitle: 'Loads & starts playing immediately',
        positional: false,
      };
  }
}
