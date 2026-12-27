import Dexie, { type Table } from 'dexie';
import { APP_CONFIG } from '@/config/app';
import type {
  AudioPlaylist,
  AudioTrack,
  ColorPalette,
  ExportHistoryEntry,
  Project,
  ProjectAsset,
  ProjectTemplate,
  UserPreset,
  UserSettings,
} from '@/types';

export interface StoredBlobRecord {
  id: string;
  kind: 'audio' | 'image' | 'video' | 'font' | 'export';
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  createdAt: number;
}

export interface KeyValueRecord {
  key: string;
  value: unknown;
}

export class VisualizerDatabase extends Dexie {
  tracks!: Table<AudioTrack, string>;
  blobs!: Table<StoredBlobRecord, string>;
  assets!: Table<ProjectAsset, string>;
  playlists!: Table<AudioPlaylist, string>;
  projects!: Table<Project, string>;
  presets!: Table<UserPreset, string>;
  templates!: Table<ProjectTemplate, string>;
  palettes!: Table<ColorPalette, string>;
  exportHistory!: Table<ExportHistoryEntry, string>;
  kv!: Table<KeyValueRecord, string>;

  constructor() {
    super(APP_CONFIG.storageDbName);
    this.version(1).stores({
      tracks: 'id, name, dateAdded, favorite, orderIndex, fingerprint',
      blobs: 'id, kind, createdAt',
      assets: 'id, kind, name, createdAt',
      playlists: 'id, name, createdAt',
      projects: 'id, name, updatedAt, favorite',
      presets: 'id, kind, name, updatedAt',
      templates: 'id, category, name',
      palettes: 'id, name',
      exportHistory: 'id, projectId, createdAt',
      kv: 'key',
    });
  }
}

export const db = new VisualizerDatabase();

export interface StorageUsageBreakdown {
  quotaBytes: number;
  usageBytes: number;
  audioBytes: number;
  assetBytes: number;
  exportBytes: number;
  projectCount: number;
  trackCount: number;
  persisted: boolean;
}

export async function getStorageBreakdown(): Promise<StorageUsageBreakdown> {
  let quotaBytes = 0;
  let usageBytes = 0;
  let persisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      quotaBytes = est.quota ?? 0;
      usageBytes = est.usage ?? 0;
    } catch {
      // ignore
    }
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // ignore
    }
  }

  let audioBytes = 0;
  let assetBytes = 0;
  let exportBytes = 0;
  let projectCount = 0;
  let trackCount = 0;

  try {
    const allBlobs = await db.blobs.toArray();
    for (const rec of allBlobs) {
      if (rec.kind === 'audio') audioBytes += rec.sizeBytes;
      else if (rec.kind === 'export') exportBytes += rec.sizeBytes;
      else assetBytes += rec.sizeBytes;
    }
    projectCount = await db.projects.count();
    trackCount = await db.tracks.count();
  } catch {
    // IndexedDB unavailable
  }

  return {
    quotaBytes,
    usageBytes: Math.max(usageBytes, audioBytes + assetBytes + exportBytes),
    audioBytes,
    assetBytes,
    exportBytes,
    projectCount,
    trackCount,
    persisted,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export async function loadSettingsFromDb(): Promise<Partial<UserSettings> | null> {
  try {
    const rec = await db.kv.get('settings');
    return (rec?.value as Partial<UserSettings>) ?? null;
  } catch {
    return null;
  }
}

export async function saveSettingsToDb(settings: UserSettings): Promise<void> {
  try {
    await db.kv.put({ key: 'settings', value: settings });
  } catch {
    // ignore quota error silently; caller handles toast if needed
  }
}

export async function getLastActiveProjectId(): Promise<string | null> {
  try {
    const rec = await db.kv.get('lastActiveProjectId');
    return typeof rec?.value === 'string' ? rec.value : null;
  } catch {
    return null;
  }
}

export async function setLastActiveProjectId(id: string): Promise<void> {
  try {
    await db.kv.put({ key: 'lastActiveProjectId', value: id });
  } catch {
    // ignore
  }
}
