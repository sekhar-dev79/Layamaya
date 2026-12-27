import { describe, expect, it } from 'vitest';
import { fixWebmDuration } from '@/engines/export/webmDurationFix';
import { fixMp4Duration } from '@/engines/export/mp4DurationFix';
import { AudioMetricsProcessor } from '@/engines/analysis/audioMetrics';
import { DEFAULT_AUDIO_REACTIVITY } from '@/types';

/**
 * Constructs a minimal valid WebM EBML header with Segment (unknown size) + Info (TimecodeScale = 1ms)
 * and NO Duration element — matching what Chromium's MediaRecorder outputs.
 */
function makeMinimalMediaRecorderWebm(): Blob {
  // EBML header: 1A 45 DF A3 84 42 86 81 01 (9 bytes)
  const ebml = [0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01];
  // Segment header with unknown size: 18 53 80 67 01 FF FF FF FF FF FF FF
  const segment = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  // Info element: 15 49 A9 66, size 7 (0x87), TimecodeScale 2A D7 B1 83 0F 42 40 (1,000,000 ns = 1ms)
  const info = [0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40];
  // Trailing dummy cluster payload
  const cluster = [0x1f, 0x43, 0xb6, 0x75, 0x82, 0xaa, 0xbb];
  return new Blob([new Uint8Array([...ebml, ...segment, ...info, ...cluster])], {
    type: 'video/webm',
  });
}

describe('Export duration & reactivity parity fixes', () => {
  it('patches missing EBML Duration element into MediaRecorder WebM files', async () => {
    const raw = makeMinimalMediaRecorderWebm();
    const patched = await fixWebmDuration(raw, 60_000);
    expect(patched.size).toBe(raw.size + 11);

    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(patched);
    });
    const bytes = new Uint8Array(buf);
    // Find 0x44 0x89 0x88
    let idx = -1;
    for (let i = 0; i < bytes.length - 10; i++) {
      if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88) {
        idx = i;
        break;
      }
    }
    expect(idx).toBeGreaterThan(0);
    const val = new DataView(buf).getFloat64(idx + 3, false);
    expect(val).toBeCloseTo(60_000, 1);

    // Info size byte updated from 7 (0x87) to 18 (0x92)
    expect(bytes[9 + 12 + 4]).toBe(0x92);
  });

  it('keeps attack response speed consistent between 30 FPS export and 60 FPS live preview', () => {
    const sr = 48000;
    const spec = new Float32Array(512).fill(0.9);
    const wave = new Float32Array(512).fill(0.5);

    const p60 = new AudioMetricsProcessor(sr);
    let r60 = 0;
    for (let i = 0; i < 6; i++) {
      r60 = p60.process(i / 60, sr, spec, wave, null, null, DEFAULT_AUDIO_REACTIVITY, 1 / 60).bands.bass;
    }

    const p30 = new AudioMetricsProcessor(sr);
    let r30 = 0;
    for (let i = 0; i < 3; i++) {
      r30 = p30.process(i / 30, sr, spec, wave, null, null, DEFAULT_AUDIO_REACTIVITY, 1 / 30).bands.bass;
    }

    // After 100ms elapsed wall time, 30 FPS export and 60 FPS preview should reach almost the exact same level
    expect(Math.abs(r30 - r60)).toBeLessThan(0.03);
  });

  it('widens Info EBML vint size byte count when adding Duration crosses 126 bytes', async () => {
    const ebml = [0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01];
    const segment = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    // Info body = 7B TimecodeScale + 113B dummy Void padding = 120B (1-byte VINT 0xF8)
    // Adding 11B Duration -> 131B (>126B max for 1-byte VINT) -> must widen to 2-byte VINT 0x40 0x83
    const timecode = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40];
    const pad = [0xec, 0x80 | 111, ...new Array<number>(111).fill(0)];
    const infoBody = [...timecode, ...pad];
    const info = [0x15, 0x49, 0xa9, 0x66, 0x80 | infoBody.length, ...infoBody];
    const cluster = [0x1f, 0x43, 0xb6, 0x75, 0x82, 0xaa, 0xbb];
    const raw = new Blob([new Uint8Array([...ebml, ...segment, ...info, ...cluster])], {
      type: 'video/webm',
    });

    const patched = await fixWebmDuration(raw, 60_000);
    // +11 bytes Duration + 1 byte widened Info VINT size
    expect(patched.size).toBe(raw.size + 12);
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(patched);
    });
    const bytes = new Uint8Array(buf);
    // Info size at offset 9 + 12 + 4 = 25 should be 2-byte VINT for 131 (0x40, 0x83)
    expect(bytes[25]).toBe(0x40);
    expect(bytes[26]).toBe(0x83);
  });

  it('keeps dynamic normalization envelope aligned between 30 FPS and 60 FPS', () => {
    const sr = 48000;
    const loud = new Float32Array(512).fill(0.95);
    const quiet = new Float32Array(512).fill(0.2);
    const wave = new Float32Array(512).fill(0.4);
    const cfg = { ...DEFAULT_AUDIO_REACTIVITY, dynamicNormalization: true };

    const p60 = new AudioMetricsProcessor(sr);
    const p30 = new AudioMetricsProcessor(sr);
    let out60 = 0;
    let out30 = 0;
    for (let i = 0; i < 6; i++) {
      out60 = p60.process(i / 60, sr, i < 2 ? loud : quiet, wave, null, null, cfg, 1 / 60).bands.mid;
    }
    for (let i = 0; i < 3; i++) {
      out30 = p30.process(i / 30, sr, i < 1 ? loud : quiet, wave, null, null, cfg, 1 / 30).bands.mid;
    }
    expect(Math.abs(out30 - out60)).toBeLessThan(0.05);
  });

  it('patches zero mvhd/tkhd duration inside fragmented MediaRecorder MP4 files', async () => {
    // Build minimal moov containing v1 mvhd (timescale=1000, duration=0) + trak > v1 tkhd (duration=0)
    const mvhdSize = 120;
    const tkhdSize = 104;
    const trakSize = 8 + tkhdSize;
    const moovSize = 8 + mvhdSize + trakSize;
    const buf = new ArrayBuffer(moovSize);
    const bytes = new Uint8Array(buf);
    const dv = new DataView(buf);
    const writeType = (off: number, s: string) => {
      for (let i = 0; i < 4; i++) bytes[off + i] = s.charCodeAt(i);
    };

    dv.setUint32(0, moovSize, false);
    writeType(4, 'moov');

    // mvhd v1 at offset 8
    dv.setUint32(8, mvhdSize, false);
    writeType(12, 'mvhd');
    bytes[16] = 1; // version 1
    dv.setUint32(16 + 20, 1000, false); // timescale = 1000
    dv.setBigUint64(16 + 28, 0n, false); // duration = 0 (Chromium MediaRecorder bug)

    // trak at offset 128
    const trakOff = 8 + mvhdSize;
    dv.setUint32(trakOff, trakSize, false);
    writeType(trakOff + 4, 'trak');
    const tkhdOff = trakOff + 8;
    dv.setUint32(tkhdOff, tkhdSize, false);
    writeType(tkhdOff + 4, 'tkhd');
    bytes[tkhdOff + 8] = 1; // version 1
    dv.setBigUint64(tkhdOff + 8 + 28, 0n, false); // duration = 0

    const patched = await fixMp4Duration(new Blob([bytes], { type: 'video/mp4' }), 84_000);
    const outBuf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(patched);
    });
    const outView = new DataView(outBuf);
    expect(Number(outView.getBigUint64(16 + 28, false))).toBe(84_000);
    expect(Number(outView.getBigUint64(tkhdOff + 8 + 28, false))).toBe(84_000);
  });

  it('detects both soft small beats and heavy drops accurately', () => {
    const sr = 48000;
    const proc = new AudioMetricsProcessor(sr);
    const quiet = new Float32Array(512).fill(0.04);
    const smallHit = new Float32Array(512).fill(0.11); // subtle beat below old 0.14 floor!
    const wave = new Float32Array(512).fill(0.15);

    // Warm rolling baseline
    for (let i = 0; i < 12; i++) {
      proc.process(i / 60, sr, quiet, wave, null, null, DEFAULT_AUDIO_REACTIVITY, 1 / 60);
    }
    const frame = proc.process(12 / 60, sr, smallHit, wave, null, null, DEFAULT_AUDIO_REACTIVITY, 1 / 60);
    expect(frame.beat).toBe(true);
    expect(frame.beatIntensity).toBeGreaterThan(0.3);
  });
});
