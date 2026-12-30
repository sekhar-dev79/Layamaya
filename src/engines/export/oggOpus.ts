/** Wraps Opus packets in an Ogg file, the plain .opus file every player expects. */

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});

export function oggChecksum(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ b) & 255]) >>> 0;
  return crc;
}

function page(packets: Uint8Array[], opts: { flags: number; granule: number; serial: number; index: number }): Uint8Array<ArrayBuffer> {
  const lacing: number[] = [];
  for (const p of packets) {
    for (let left = p.length; left >= 255; left -= 255) lacing.push(255);
    lacing.push(p.length % 255);
  }
  const size = packets.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(27 + lacing.length + size);
  const view = new DataView(out.buffer);
  out.set([0x4f, 0x67, 0x67, 0x53, 0, opts.flags]);
  view.setUint32(6, opts.granule >>> 0, true);
  view.setUint32(10, Math.floor(opts.granule / 2 ** 32), true);
  view.setUint32(14, opts.serial, true);
  view.setUint32(18, opts.index, true);
  out[26] = lacing.length;
  out.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const p of packets) {
    out.set(p, at);
    at += p.length;
  }
  view.setUint32(22, oggChecksum(out), true);
  return out;
}

export interface OpusPacket {
  data: Uint8Array;
  /** Length at 48 kHz */
  samples: number;
}

/** `totalSamples` is the length of the original at 48 kHz: players cut the padding after it. */
export function muxOggOpus(head: Uint8Array, packets: OpusPacket[], totalSamples: number): Uint8Array<ArrayBuffer>[] {
  const serial = 0x4c61796d;
  const preSkip = head[10] | (head[11] << 8);
  const vendor = new TextEncoder().encode('Layamaya');
  const tags = new Uint8Array(16 + vendor.length);
  tags.set(new TextEncoder().encode('OpusTags'));
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  const pages = [
    page([head], { flags: 2, granule: 0, serial, index: 0 }),
    page([tags], { flags: 0, granule: 0, serial, index: 1 }),
  ];
  let batch: Uint8Array[] = [];
  let segments = 0;
  let granule = 0;
  packets.forEach((p, i) => {
    batch.push(p.data);
    granule += p.samples;
    segments += Math.floor(p.data.length / 255) + 1;
    const last = i === packets.length - 1;
    const next = last ? 0 : Math.floor(packets[i + 1].data.length / 255) + 1;
    // About a second per page, and never more than the 255 segments a page can hold
    if (last || batch.length >= 50 || segments + next > 255) {
      pages.push(page(batch, { flags: last ? 4 : 0, granule: last ? Math.min(granule, preSkip + totalSamples) : granule, serial, index: pages.length }));
      batch = [];
      segments = 0;
    }
  });
  return pages;
}
