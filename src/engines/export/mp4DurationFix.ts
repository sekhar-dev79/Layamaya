/**
 * Zero-dependency MP4/fMP4 duration patcher for MediaRecorder output.
 * Chromium's MediaRecorder outputs fragmented MP4 (ftyp + moov + moof/mdat...)
 * with `mvhd.duration = 0` and sometimes zero/short `tkhd.duration`, which causes
 * mobile gallery players and WhatsApp to show only 1-2 seconds or fail to seek.
 *
 * Patches `mvhd` and `tkhd` durations IN PLACE (zero byte shifts, never corrupts offsets).
 */

async function readBlobBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return await blob.arrayBuffer();
  }
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read MP4 blob'));
    reader.readAsArrayBuffer(blob);
  });
}

function readBoxType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset + 4],
    bytes[offset + 5],
    bytes[offset + 6],
    bytes[offset + 7],
  );
}

function readBoxSize(view: DataView, offset: number, limit: number): { size: number; headerLen: number } | null {
  if (offset + 8 > limit) return null;
  const raw = view.getUint32(offset, false);
  if (raw === 0) {
    return { size: limit - offset, headerLen: 8 };
  }
  if (raw === 1) {
    if (offset + 16 > limit) return null;
    const ext = Number(view.getBigUint64(offset + 8, false));
    if (!Number.isFinite(ext) || ext < 16) return null;
    return { size: ext, headerLen: 16 };
  }
  if (raw < 8) return null;
  return { size: raw, headerLen: 8 };
}

function writeBoxDuration(
  view: DataView,
  boxStart: number,
  headerLen: number,
  boxEnd: number,
  durationTicks: number,
  onlyIfShort = false,
): void {
  const payload = boxStart + headerLen;
  if (payload + 24 > boxEnd) return;
  const version = view.getUint8(payload);
  const safeTicks = Math.max(1, Math.round(durationTicks));

  if (version === 0) {
    const durOffset = payload + 20;
    if (durOffset + 4 > boxEnd) return;
    const existing = view.getUint32(durOffset, false);
    if (!onlyIfShort || existing === 0 || existing < safeTicks * 0.85) {
      view.setUint32(durOffset, Math.min(0xffffffff, safeTicks), false);
    }
  } else if (version === 1) {
    const durOffset = payload + 28;
    if (durOffset + 8 > boxEnd) return;
    const existing = Number(view.getBigUint64(durOffset, false));
    if (!onlyIfShort || existing === 0 || existing < safeTicks * 0.85) {
      view.setBigUint64(durOffset, BigInt(safeTicks), false);
    }
  }
}

export async function fixMp4Duration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return blob;
  try {
    const buffer = await readBlobBuffer(blob);
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    // Locate top-level moov box
    let pos = 0;
    let moovStart = -1;
    let moovHeaderLen = 8;
    let moovEnd = -1;
    while (pos + 8 <= bytes.length) {
      const box = readBoxSize(view, pos, bytes.length);
      if (!box) break;
      const type = readBoxType(bytes, pos);
      if (type === 'moov') {
        moovStart = pos;
        moovHeaderLen = box.headerLen;
        moovEnd = Math.min(bytes.length, pos + box.size);
        break;
      }
      pos += box.size;
    }
    if (moovStart < 0) return blob;

    let timescale = 1000;
    let patched = false;

    // First pass: find and patch mvhd (timescale + movie duration)
    let p = moovStart + moovHeaderLen;
    while (p + 8 <= moovEnd) {
      const box = readBoxSize(view, p, moovEnd);
      if (!box) break;
      const end = Math.min(moovEnd, p + box.size);
      const type = readBoxType(bytes, p);
      if (type === 'mvhd') {
        const payload = p + box.headerLen;
        const version = view.getUint8(payload);
        if (version === 0 && payload + 24 <= end) {
          timescale = view.getUint32(payload + 12, false) || 1000;
        } else if (version === 1 && payload + 36 <= end) {
          timescale = view.getUint32(payload + 20, false) || 1000;
        }
        const movieTicks = (durationMs * timescale) / 1000;
        writeBoxDuration(view, p, box.headerLen, end, movieTicks, false);
        patched = true;
      }
      p = end;
    }

    // Second pass: ensure every trak > tkhd has a matching finite duration (movie timescale)
    const movieTicks = (durationMs * timescale) / 1000;
    p = moovStart + moovHeaderLen;
    while (p + 8 <= moovEnd) {
      const box = readBoxSize(view, p, moovEnd);
      if (!box) break;
      const end = Math.min(moovEnd, p + box.size);
      if (readBoxType(bytes, p) === 'trak') {
        let tp = p + box.headerLen;
        while (tp + 8 <= end) {
          const tbox = readBoxSize(view, tp, end);
          if (!tbox) break;
          const tend = Math.min(end, tp + tbox.size);
          if (readBoxType(bytes, tp) === 'tkhd') {
            writeBoxDuration(view, tp, tbox.headerLen, tend, movieTicks, true);
            patched = true;
          }
          tp = tend;
        }
      }
      p = end;
    }

    if (!patched) return blob;
    return new Blob([bytes], { type: blob.type || 'video/mp4' });
  } catch {
    return blob;
  }
}
