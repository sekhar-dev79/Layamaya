/**
 * Lightweight, zero-dependency EBML/WebM duration patcher for MediaRecorder output.
 * Chromium's MediaRecorder omits Segment > Info > Duration (0x4489), which causes
 * browsers and desktop players to report Infinity or bogus short durations (e.g. 0:03)
 * even though the full video plays.
 *
 * This patches (or inserts) the EBML Duration float64 inside Info without re-encoding.
 */

interface EbmlElement {
  id: number;
  headerStart: number;
  dataStart: number;
  size: number;
  sizeLength: number;
  isUnknownSize: boolean;
}

function readVintLength(firstByte: number): number {
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && (firstByte & mask) === 0) {
    mask >>= 1;
    len += 1;
  }
  return len;
}

function readElementId(bytes: Uint8Array, offset: number): { id: number; len: number } | null {
  if (offset >= bytes.length) return null;
  const len = readVintLength(bytes[offset]);
  if (len > 4 || offset + len > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) {
    id = id * 256 + bytes[offset + i];
  }
  return { id, len };
}

function readElementSize(
  bytes: Uint8Array,
  offset: number,
): { size: number; len: number; isUnknown: boolean } | null {
  if (offset >= bytes.length) return null;
  const len = readVintLength(bytes[offset]);
  if (len > 8 || offset + len > bytes.length) return null;
  const firstMask = (0x80 >> (len - 1)) - 1;
  let size = bytes[offset] & firstMask;
  let allOnes = size === firstMask;
  for (let i = 1; i < len; i++) {
    size = size * 256 + bytes[offset + i];
    if (bytes[offset + i] !== 0xff) allOnes = false;
  }
  return { size, len, isUnknown: allOnes };
}

function readElement(bytes: Uint8Array, offset: number): EbmlElement | null {
  const idInfo = readElementId(bytes, offset);
  if (!idInfo) return null;
  const sizeInfo = readElementSize(bytes, offset + idInfo.len);
  if (!sizeInfo) return null;
  return {
    id: idInfo.id,
    headerStart: offset,
    dataStart: offset + idInfo.len + sizeInfo.len,
    size: sizeInfo.size,
    sizeLength: sizeInfo.len,
    isUnknownSize: sizeInfo.isUnknown,
  };
}

function writeVintSize(value: number, byteLen: number): Uint8Array {
  const out = new Uint8Array(byteLen);
  let v = value;
  for (let i = byteLen - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (byteLen - 1);
  return out;
}

function readUint(bytes: Uint8Array, start: number, len: number): number {
  let val = 0;
  for (let i = 0; i < len; i++) val = val * 256 + bytes[start + i];
  return val;
}

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

async function readBlobBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return await blob.arrayBuffer();
  }
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return blob;
  try {
    const buffer = await readBlobBuffer(blob);
    const bytes = new Uint8Array(buffer);

    // Locate Segment element (follows EBML header)
    let pos = 0;
    let segment: EbmlElement | null = null;
    while (pos < Math.min(bytes.length, 4096)) {
      const el = readElement(bytes, pos);
      if (!el) break;
      if (el.id === ID_SEGMENT) {
        segment = el;
        break;
      }
      if (el.isUnknownSize) break;
      pos = el.dataStart + el.size;
    }
    if (!segment) return blob;

    // Locate Info element inside Segment
    const segEnd = segment.isUnknownSize ? bytes.length : Math.min(bytes.length, segment.dataStart + segment.size);
    let innerPos = segment.dataStart;
    let info: EbmlElement | null = null;
    while (innerPos < segEnd) {
      const el = readElement(bytes, innerPos);
      if (!el) break;
      if (el.id === ID_INFO) {
        info = el;
        break;
      }
      if (el.isUnknownSize || el.size < 0) break;
      innerPos = el.dataStart + el.size;
    }
    if (!info || info.isUnknownSize) return blob;

    const infoEnd = Math.min(bytes.length, info.dataStart + info.size);
    let infoPos = info.dataStart;
    let timecodeScale = 1_000_000; // default 1ms per tick
    let durationEl: EbmlElement | null = null;

    while (infoPos < infoEnd) {
      const el = readElement(bytes, infoPos);
      if (!el || el.isUnknownSize) break;
      if (el.id === ID_TIMECODE_SCALE) {
        timecodeScale = readUint(bytes, el.dataStart, el.size) || 1_000_000;
      } else if (el.id === ID_DURATION) {
        durationEl = el;
      }
      infoPos = el.dataStart + el.size;
    }

    const scaledDuration = (durationMs * 1_000_000) / timecodeScale;

    // Case 1: Duration element already exists (patch in place for float32 or float64)
    if (durationEl && (durationEl.size === 4 || durationEl.size === 8)) {
      const copy = new Uint8Array(bytes);
      const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
      if (durationEl.size === 8) view.setFloat64(durationEl.dataStart, scaledDuration, false);
      else view.setFloat32(durationEl.dataStart, scaledDuration, false);
      return new Blob([copy], { type: blob.type || 'video/webm' });
    }

    // Case 2: Insert Duration element (11 bytes: 2B ID + 1B size(8) + 8B float64) at end of Info
    const durChunk = new Uint8Array(11);
    durChunk[0] = 0x44;
    durChunk[1] = 0x89;
    durChunk[2] = 0x88; // vint size = 8
    new DataView(durChunk.buffer).setFloat64(3, scaledDuration, false);

    // Build updated Info size (widen vint byte count if needed instead of bailing out)
    const newInfoSize = info.size + durChunk.length;
    let newInfoSizeLen = info.sizeLength;
    while (newInfoSizeLen < 8 && newInfoSize > Math.pow(2, 7 * newInfoSizeLen) - 2) {
      newInfoSizeLen += 1;
    }
    if (newInfoSize > Math.pow(2, 7 * newInfoSizeLen) - 2) return blob;
    const infoSizeField = writeVintSize(newInfoSize, newInfoSizeLen);
    const sizeDelta = durChunk.length + (newInfoSizeLen - info.sizeLength);

    const beforeInfo = bytes.subarray(0, info.dataStart - info.sizeLength);
    const infoBody = bytes.subarray(info.dataStart, infoEnd);
    const afterInfo = bytes.subarray(infoEnd);

    const out = new Uint8Array(bytes.length + sizeDelta);
    let cursor = 0;
    out.set(beforeInfo, cursor);
    cursor += beforeInfo.length;
    out.set(infoSizeField, cursor);
    cursor += infoSizeField.length;
    out.set(infoBody, cursor);
    cursor += infoBody.length;
    out.set(durChunk, cursor);
    cursor += durChunk.length;
    out.set(afterInfo, cursor);

    if (!segment.isUnknownSize) {
      const newSegSize = segment.size + sizeDelta;
      const maxSeg = Math.pow(2, 7 * segment.sizeLength) - 2;
      if (newSegSize <= maxSeg) {
        const segSizeField = writeVintSize(newSegSize, segment.sizeLength);
        out.set(segSizeField, segment.dataStart - segment.sizeLength);
      }
    }

    return new Blob([out], { type: blob.type || 'video/webm' });
  } catch {
    return blob;
  }
}
