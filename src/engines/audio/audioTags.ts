export interface SongTags {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  year: string;
  genre: string;
  track: string;
  composer: string;
  comment: string;
}

export const EMPTY_TAGS: SongTags = {
  title: '', artist: '', album: '', albumArtist: '', year: '', genre: '', track: '', composer: '', comment: '',
};

const FRAMES: Array<[keyof SongTags, string]> = [
  ['title', 'TIT2'], ['artist', 'TPE1'], ['album', 'TALB'], ['albumArtist', 'TPE2'],
  ['year', 'TYER'], ['genre', 'TCON'], ['track', 'TRCK'], ['composer', 'TCOM'],
];

export interface CoverArt {
  mime: string;
  data: Uint8Array;
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const synchsafe = (n: number) => new Uint8Array([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const uint32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const uint32le = (n: number) => uint32(n).reverse();

/** UTF-16 with a byte order mark: the encoding every ID3v2.3 player reads, in any script. */
function utf16(text: string, end = false): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2 + (end ? 2 : 0));
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[2 + i * 2] = c & 255;
    out[3 + i * 2] = c >> 8;
  }
  return out;
}

const frame = (id: string, body: Uint8Array) => join([ascii(id), uint32(body.length), new Uint8Array(2), body]);

export function buildId3(tags: SongTags, cover?: CoverArt | null): Uint8Array {
  const frames: Uint8Array[] = [];
  for (const [key, id] of FRAMES) {
    const value = tags[key].trim();
    if (value) frames.push(frame(id, join([new Uint8Array([1]), utf16(value)])));
  }
  if (tags.comment.trim()) {
    frames.push(frame('COMM', join([new Uint8Array([1]), ascii('eng'), utf16('', true), utf16(tags.comment.trim())])));
  }
  if (cover?.data.length) {
    frames.push(frame('APIC', join([new Uint8Array([0]), ascii(cover.mime), new Uint8Array([0, 3, 0]), cover.data])));
  }
  const body = join(frames);
  return join([ascii('ID3'), new Uint8Array([3, 0, 0]), synchsafe(body.length + 512), body, new Uint8Array(512)]);
}

const isId3 = (b: Uint8Array, at = 0) => b[at] === 0x49 && b[at + 1] === 0x44 && b[at + 2] === 0x33;
const id3Size = (b: Uint8Array, at = 0) =>
  10 + (((b[at + 6] & 127) << 21) | ((b[at + 7] & 127) << 14) | ((b[at + 8] & 127) << 7) | (b[at + 9] & 127)) + (b[at + 5] & 0x10 ? 10 : 0);

function decodeText(b: Uint8Array): string {
  const kind = b[0];
  const body = b.subarray(1);
  const label = kind === 0 ? 'windows-1252' : kind === 3 ? 'utf-8' : kind === 2 ? 'utf-16be' : body[0] === 0xfe ? 'utf-16be' : 'utf-16le';
  return new TextDecoder(label).decode(body).replace(/^\ufeff/, '').replace(/\0+$/, '').split('\0')[0];
}

export function parseId3(bytes: Uint8Array): { tags: SongTags; cover: CoverArt | null } {
  const tags = { ...EMPTY_TAGS };
  let cover: CoverArt | null = null;
  if (bytes.length < 20 || !isId3(bytes)) return { tags, cover };
  const version = bytes[3];
  const end = Math.min(bytes.length, id3Size(bytes));
  let at = 10;
  if (version < 3) return { tags, cover };
  while (at + 10 < end && bytes[at] !== 0) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    const s = bytes.subarray(at + 4, at + 8);
    const size = version >= 4 ? (s[0] << 21) | (s[1] << 14) | (s[2] << 7) | s[3] : ((s[0] << 24) | (s[1] << 16) | (s[2] << 8) | s[3]) >>> 0;
    if (size <= 0 || at + 10 + size > end) break;
    const body = bytes.subarray(at + 10, at + 10 + size);
    const known = FRAMES.find(([, f]) => f === id || (f === 'TYER' && id === 'TDRC'));
    if (known) tags[known[0]] = decodeText(body);
    else if (id === 'COMM' && !tags.comment) {
      const wide = body[0] === 1 || body[0] === 2;
      let p = 4;
      while (p + 1 < body.length && !(body[p] === 0 && (!wide || body[p + 1] === 0))) p += wide ? 2 : 1;
      tags.comment = decodeText(join([body.subarray(0, 1), body.subarray(p + (wide ? 2 : 1))]));
    } else if (id === 'APIC' && !cover) {
      const mimeEnd = body.indexOf(0, 1);
      const wide = body[0] === 1 || body[0] === 2;
      let p = mimeEnd + 2;
      while (p + 1 < body.length && !(body[p] === 0 && (!wide || body[p + 1] === 0))) p += wide ? 2 : 1;
      cover = {
        mime: String.fromCharCode(...body.subarray(1, mimeEnd)) || 'image/jpeg',
        data: body.slice(p + (wide ? 2 : 1)),
      };
    }
    at += 10 + size;
  }
  return { tags, cover };
}

const fourcc = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

export function audioKind(bytes: Uint8Array): 'mp3' | 'wav' | 'other' {
  if (isId3(bytes) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)) return 'mp3';
  if (fourcc(bytes, 0) === 'RIFF' && fourcc(bytes, 8) === 'WAVE') return 'wav';
  return 'other';
}

function wavChunks(bytes: Uint8Array): Array<{ id: string; from: number; size: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = Math.min(view.getUint32(at + 4, true), bytes.length - at - 8);
    out.push({ id: fourcc(bytes, at), from: at, size });
    at += 8 + size + (size & 1);
  }
  return out;
}

export function readTags(bytes: Uint8Array): { tags: SongTags; cover: CoverArt | null } {
  if (audioKind(bytes) === 'wav') {
    const chunk = wavChunks(bytes).find((c) => c.id.toLowerCase() === 'id3 ');
    if (chunk) return parseId3(bytes.subarray(chunk.from + 8, chunk.from + 8 + chunk.size));
  }
  return parseId3(bytes);
}

/** Replaces the tags and leaves every byte of the sound itself alone. */
export function writeTags(bytes: Uint8Array, tags: SongTags, cover?: CoverArt | null): Uint8Array {
  const kind = audioKind(bytes);
  const id3 = buildId3(tags, cover);
  if (kind === 'mp3') {
    let from = 0;
    while (from + 10 < bytes.length && isId3(bytes, from)) from += id3Size(bytes, from);
    let to = bytes.length;
    // An old 128-byte tag at the end would show stale names in some players
    if (to - from > 128 && fourcc(bytes, to - 128).startsWith('TAG')) to -= 128;
    return join([id3, bytes.subarray(from, to)]);
  }
  if (kind === 'wav') {
    const keep = wavChunks(bytes)
      .filter((c) => c.id.toLowerCase() !== 'id3 ')
      .map((c) => {
        const raw = bytes.subarray(c.from, c.from + 8 + c.size);
        return c.size & 1 ? join([raw, new Uint8Array(1)]) : raw;
      });
    const chunk = join([ascii('id3 '), uint32le(id3.length), id3, new Uint8Array(id3.length & 1)]);
    const body = join([ascii('WAVE'), ...keep, chunk]);
    return join([ascii('RIFF'), uint32le(body.length), body]);
  }
  throw new Error('Tags can be saved into MP3 and WAV files. Convert this file to MP3 first.');
}
