import { describe, expect, it } from 'vitest';
import {
  describeCanvasDrop,
  endCanvasDrag,
  getActiveCanvasDrag,
  readCanvasDropPayload,
  type CanvasDropPayload,
} from '@/utils/canvasDnd';

describe('Canvas Drag & Drop Helpers', () => {
  it('describes internal drag payloads clearly with positional hints', () => {
    const styleDesc = describeCanvasDrop({ kind: 'style', pluginId: 'bars-neon', name: 'Neon Bars' }, false);
    expect(styleDesc.title).toContain('Neon Bars');
    expect(styleDesc.positional).toBe(true);

    const tplDesc = describeCanvasDrop(
      { kind: 'template', templateId: 'tpl-1', name: 'Minimal', keepStyle: true, keepTheme: false },
      false,
    );
    expect(tplDesc.subtitle).toContain('Keeps current style');
    expect(tplDesc.subtitle).toContain('Replaces theme');
    expect(tplDesc.positional).toBe(false);

    const fileDesc = describeCanvasDrop(null, true);
    expect(fileDesc.title).toContain('Media File');
  });

  it('safely falls back when dataTransfer JSON is malformed', () => {
    const fakeDt = { getData: () => '{bad json' } as unknown as DataTransfer;
    expect(readCanvasDropPayload(fakeDt)).toBeNull();
    expect(getActiveCanvasDrag()).toBeNull();
    endCanvasDrag();
  });

  it('reads valid JSON payload from dataTransfer cleanly', () => {
    const payload: CanvasDropPayload = { kind: 'theme', themeId: 'galaxy', name: 'Galaxy Purple' };
    const fakeDt = { getData: () => JSON.stringify(payload) } as unknown as DataTransfer;
    expect(readCanvasDropPayload(fakeDt)).toEqual(payload);
  });
});
