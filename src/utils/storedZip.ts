/**
 * Writes and reads uncompressed ZIP files piece by piece. Only one file at a time is held in
 * memory, so a backup of a whole song library also works on a phone. Songs and pictures are
 * already compressed, so packing them again would only cost time.
 */
const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800;
const MAX_BYTES = 0xffffffff;
const MAX_ENTRIES = 0xffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipInput {
  name: string;
  data: Blob;
}

export interface ZipEntry {
  name: string;
  size: number;
  /** Reads the file and checks that it is undamaged */
  read: (type?: string) => Promise<Blob>;
}

/** The fields that both kinds of file header share, from "version needed" to "extra length". */
function writeCommon(view: DataView, at: number, crc: number, size: number, nameLength: number) {
  view.setUint16(at, 20, true);
  view.setUint16(at + 2, UTF8, true);
  view.setUint16(at + 8, 33, true); // 1 January 1980, the earliest date a ZIP can hold
  view.setUint32(at + 10, crc, true);
  view.setUint32(at + 14, size, true);
  view.setUint32(at + 18, size, true);
  view.setUint16(at + 22, nameLength, true);
}

export async function writeStoredZip(files: ZipInput[], onProgress?: (share: number) => void): Promise<Blob> {
  const total = files.reduce((sum, f) => sum + f.data.size + 200, 0);
  if (files.length >= MAX_ENTRIES || total >= MAX_BYTES) throw new Error('This is more than the 4 GB that fit in one file.');
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, data } of files) {
    const nameBytes = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await data.arrayBuffer()));
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    writeCommon(local, 4, crc, data.size, nameBytes.length);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, CENTRAL, true);
    central.setUint16(4, 20, true);
    writeCommon(central, 6, crc, data.size, nameBytes.length);
    central.setUint32(42, offset, true);
    body.push(local.buffer as ArrayBuffer, nameBytes, data);
    directory.push(central.buffer as ArrayBuffer, nameBytes);
    offset += 30 + nameBytes.length + data.size;
    directorySize += 46 + nameBytes.length;
    onProgress?.(offset / total);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...directory, end.buffer as ArrayBuffer], { type: 'application/octet-stream' });
}

const damaged = () => new Error('This file is incomplete or damaged.');
const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

export async function readStoredZip(file: Blob): Promise<ZipEntry[]> {
  if (file.size < 22) throw damaged();
  const end = await viewOf(file.slice(file.size - 22));
  if (end.getUint32(0, true) !== END) throw damaged();
  const count = end.getUint16(10, true);
  const start = end.getUint32(16, true);
  const size = end.getUint32(12, true);
  if (start + size + 22 !== file.size) throw damaged();
  const dir = await viewOf(file.slice(start, start + size));
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > size || dir.getUint32(at, true) !== CENTRAL) throw damaged();
    const method = dir.getUint16(at + 10, true);
    const crc = dir.getUint32(at + 16, true);
    const length = dir.getUint32(at + 24, true);
    const nameLength = dir.getUint16(at + 28, true);
    const skip = dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
    const offset = dir.getUint32(at + 42, true);
    if (method !== 0 || at + 46 + nameLength > size || offset + 30 + nameLength + length > start) throw damaged();
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, nameLength));
    entries.push({
      name,
      size: length,
      read: async (type = '') => {
        const header = await viewOf(file.slice(offset, offset + 30));
        if (header.getUint32(0, true) !== LOCAL) throw damaged();
        const from = offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        const bytes = await file.slice(from, from + length).arrayBuffer();
        if (bytes.byteLength !== length || crc32(new Uint8Array(bytes)) !== crc) throw damaged();
        return new Blob([bytes], { type });
      },
    });
    at += 46 + nameLength + skip;
  }
  return entries;
}
