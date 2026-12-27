import { db } from '@/services/storage/db';
import type { AudioTrack, LinkedMusicFolder } from '@/types';
import { createId } from '@/utils/random';
import { getFileExtension, isSupportedAudioExtension, sanitizePlainText } from '@/utils/sanitization';

const KV_HANDLES_KEY = 'linkedFolderHandles';
const KV_META_KEY = 'linkedFoldersMeta';
const MAX_SCAN_FILES = 50_000;
const SKIP_DIR_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'appdata',
  'node_modules',
  '.git',
  '.thumbnails',
  '__pycache__',
  'recovery',
  'perflogs',
]);

interface PermissionCapableHandle
  extends Omit<FileSystemDirectoryHandle, 'entries' | 'queryPermission' | 'requestPermission'> {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  entries?: () => AsyncIterable<[string, FileSystemHandle]>;
}

interface StoredHandleEntry {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAt: number;
}

// In-memory live references so thousands of songs take near-zero IndexedDB storage
const fileHandleMap = new Map<string, FileSystemFileHandle>();
const sessionFileMap = new Map<string, File>();
const trackFolderMap = new Map<string, string>();
const dirHandleMap = new Map<string, FileSystemDirectoryHandle>();

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

/**
 * Extracts clean title, artist, and album strictly from filename & folder path
 * (zero disk reads, so scanning 5,000+ songs finishes in a fraction of a second).
 */
export function parseTrackNameFromFilename(
  filename: string,
  relativePath = '',
): { title: string; artist: string; album: string; format: string } {
  const ext = getFileExtension(filename).toUpperCase() || 'AUDIO';
  const base = filename.replace(/\.[^/.]+$/, '').trim();
  const cleanBase = sanitizePlainText(base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim(), 120) || 'Untitled Track';

  let title = cleanBase;
  let artist = '';
  const sepIdx = cleanBase.indexOf(' - ');
  if (sepIdx > 1 && sepIdx < cleanBase.length - 3) {
    const left = cleanBase.slice(0, sepIdx).trim();
    const right = cleanBase.slice(sepIdx + 3).trim();
    // Ignore leading track numbers like "01 - Song Name"
    if (/^\d{1,3}$/.test(left)) {
      title = right;
    } else {
      artist = left;
      title = right;
    }
  }

  let album = '';
  const normalized = relativePath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length >= 2) {
    album = sanitizePlainText(parts[parts.length - 2], 80);
  }

  return { title, artist, album, format: ext };
}

function buildLocalTrackRecord(
  id: string,
  fileMeta: { name: string; size: number; type: string; lastModified: number },
  folderId: string,
  relativePath: string,
  orderIndex: number,
): AudioTrack {
  const parsed = parseTrackNameFromFilename(fileMeta.name, relativePath);
  return {
    id,
    name: parsed.title,
    metadata: {
      originalFilename: fileMeta.name,
      displayTitle: parsed.title,
      artist: parsed.artist,
      album: parsed.album,
      format: parsed.format,
      mimeType: fileMeta.type || 'audio/mpeg',
      sizeBytes: fileMeta.size,
      durationSec: 0, // populated lazily when track is selected/played
    },
    dateAdded: fileMeta.lastModified || Date.now(),
    favorite: false,
    isLocalRef: true,
    folderId,
    relativePath,
    orderIndex,
  };
}

export async function loadSavedFolderMeta(): Promise<LinkedMusicFolder[]> {
  try {
    const rec = await db.kv.get(KV_META_KEY);
    return Array.isArray(rec?.value) ? (rec.value as LinkedMusicFolder[]) : [];
  } catch {
    return [];
  }
}

export async function saveFolderMeta(meta: LinkedMusicFolder[]): Promise<void> {
  try {
    const persistable = meta.filter((m) => m.mode === 'fs-handle');
    await db.kv.put({ key: KV_META_KEY, value: persistable });
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function loadSavedDirectoryHandles(): Promise<StoredHandleEntry[]> {
  try {
    const rec = await db.kv.get(KV_HANDLES_KEY);
    if (!Array.isArray(rec?.value)) return [];
    const entries = rec.value as StoredHandleEntry[];
    for (const entry of entries) {
      if (entry.handle) dirHandleMap.set(entry.id, entry.handle);
    }
    return entries;
  } catch {
    return [];
  }
}

async function persistDirectoryHandleEntry(entry: StoredHandleEntry): Promise<void> {
  try {
    const existing = await loadSavedDirectoryHandles();
    const next = [...existing.filter((e) => e.id !== entry.id && e.name !== entry.name), entry];
    await db.kv.put({ key: KV_HANDLES_KEY, value: next });
    dirHandleMap.set(entry.id, entry.handle);
  } catch {
    // Some browsers disallow structured-cloning directory handles
  }
}

export async function deleteSavedDirectoryHandle(folderId: string): Promise<void> {
  dirHandleMap.delete(folderId);
  try {
    const existing = await loadSavedDirectoryHandles();
    await db.kv.put({ key: KV_HANDLES_KEY, value: existing.filter((e) => e.id !== folderId) });
  } catch {
    // ignore
  }
}

export async function checkHandleReadPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded: boolean,
): Promise<boolean> {
  const h = handle as PermissionCapableHandle;
  try {
    if (typeof h.queryPermission === 'function') {
      const state = await h.queryPermission({ mode: 'read' });
      if (state === 'granted') return true;
      if (!requestIfNeeded) return false;
    }
    if (requestIfNeeded && typeof h.requestPermission === 'function') {
      const res = await h.requestPermission({ mode: 'read' });
      return res === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

/** Recursively scans a FileSystemDirectoryHandle for audio files without reading file bytes. */
export async function scanDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle,
  folderId: string,
  startOrderIndex = 1000,
): Promise<AudioTrack[]> {
  clearFolderMemory(folderId);
  dirHandleMap.set(folderId, rootHandle);

  const tracks: AudioTrack[] = [];
  let order = startOrderIndex;

  async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    if (tracks.length >= MAX_SCAN_FILES) return;
    const iterable = dir as PermissionCapableHandle;
    if (typeof iterable.entries !== 'function') return;

    for await (const [name, handle] of iterable.entries()) {
      if (tracks.length >= MAX_SCAN_FILES) break;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === 'directory') {
        if (SKIP_DIR_NAMES.has(name.toLowerCase())) continue;
        try {
          await walk(handle as FileSystemDirectoryHandle, rel);
        } catch {
          // skip unreadable subfolders cleanly
        }
      } else if (handle.kind === 'file' && isSupportedAudioExtension(name)) {
        const id = createId('loc');
        const fileHandle = handle as FileSystemFileHandle;
        fileHandleMap.set(id, fileHandle);
        trackFolderMap.set(id, folderId);
        // Zero byte read! File size/lastModified populate lazily on click/play so scanning thousands is near-instant.
        tracks.push(
          buildLocalTrackRecord(
            id,
            { name, size: 0, type: '', lastModified: Date.now() },
            folderId,
            rel,
            order++,
          ),
        );
      }
    }
  }

  await walk(rootHandle, rootHandle.name);
  tracks.sort((a, b) => a.name.localeCompare(b.name));
  return tracks;
}

/**
 * Picks a local music folder via File System Access API (Chrome/Edge desktop over localhost/HTTPS).
 */
export async function pickLocalMusicFolder(): Promise<{
  folder: LinkedMusicFolder;
  tracks: AudioTrack[];
}> {
  const picker = (window as Window & {
    showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  const dirHandle = await picker({ mode: 'read', id: 'layamaya-music' });
  const folderId = createId('fld');
  const tracks = await scanDirectoryHandle(dirHandle, folderId);
  const folder: LinkedMusicFolder = {
    id: folderId,
    name: dirHandle.name || 'Music Folder',
    trackCount: tracks.length,
    mode: 'fs-handle',
    addedAt: Date.now(),
  };
  await persistDirectoryHandleEntry({
    id: folderId,
    name: folder.name,
    handle: dirHandle,
    addedAt: folder.addedAt,
  });
  return { folder, tracks };
}

/**
 * Zero-copy folder scan fallback using `<input webkitdirectory multiple>` (Firefox, Android Chrome, HTTP LAN).
 * Stores File objects strictly in memory without duplicating gigabytes into IndexedDB.
 */
export function scanFileListForAudio(
  fileList: FileList | File[],
  startOrderIndex = 1000,
): { folder: LinkedMusicFolder; tracks: AudioTrack[] } {
  const files = Array.from(fileList);
  const folderId = createId('fld');
  let folderName = 'Local Music';
  const tracks: AudioTrack[] = [];
  let order = startOrderIndex;

  for (const file of files) {
    if (tracks.length >= MAX_SCAN_FILES) break;
    if (!isSupportedAudioExtension(file.name)) continue;
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (folderName === 'Local Music' && rel.includes('/')) {
      folderName = rel.split('/')[0] || folderName;
    }
    const id = createId('loc');
    sessionFileMap.set(id, file);
    trackFolderMap.set(id, folderId);
    tracks.push(
      buildLocalTrackRecord(
        id,
        {
          name: file.name,
          size: file.size,
          type: file.type,
          lastModified: file.lastModified,
        },
        folderId,
        rel,
        order++,
      ),
    );
  }

  tracks.sort((a, b) => a.name.localeCompare(b.name));
  return {
    folder: {
      id: folderId,
      name: folderName,
      trackCount: tracks.length,
      mode: 'session',
      addedAt: Date.now(),
    },
    tracks,
  };
}

export async function getLocalTrackFile(trackId: string): Promise<File | null> {
  const sessionFile = sessionFileMap.get(trackId);
  if (sessionFile) return sessionFile;

  const handle = fileHandleMap.get(trackId);
  if (!handle) return null;
  try {
    return await handle.getFile();
  } catch {
    const fid = trackFolderMap.get(trackId);
    const dir = fid ? dirHandleMap.get(fid) : undefined;
    if (dir && (await checkHandleReadPermission(dir, true))) {
      return await handle.getFile();
    }
    return null;
  }
}

export function clearFolderMemory(folderId: string): void {
  for (const [tid, fid] of Array.from(trackFolderMap.entries())) {
    if (fid === folderId) {
      fileHandleMap.delete(tid);
      sessionFileMap.delete(tid);
      trackFolderMap.delete(tid);
    }
  }
}

export function removeLocalTrackMemory(trackId: string): void {
  fileHandleMap.delete(trackId);
  sessionFileMap.delete(trackId);
  trackFolderMap.delete(trackId);
}
