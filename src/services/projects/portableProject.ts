import JSZip from 'jszip';
import { APP_CONFIG } from '@/config/app';
import { db } from '@/services/storage/db';
import { validateAndMigrateProject } from '@/schemas/projectSchema';
import { createId } from '@/utils/random';
import { sanitizeFilename } from '@/utils/format';
import {
  getFileExtension,
  isSafeZipEntryPath,
  isSupportedAudioExtension,
  isSupportedFontExtension,
  isSupportedImageExtension,
  isSupportedVideoExtension,
} from '@/utils/sanitization';
import type { AudioTrack, Project, ProjectAsset } from '@/types';

/**
 * Exports a lightweight JSON configuration file without binary media blobs.
 */
export function serializeLightweightProject(project: Project): Blob {
  const payload = {
    format: 'visualizer-studio-project',
    schemaVersion: APP_CONFIG.schemaVersion,
    exportedAt: Date.now(),
    project,
  };
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

/**
 * Exports a portable `.vstudio.zip` package bundling the project configuration
 * along with referenced audio tracks, images, videos, and custom fonts.
 */
export async function exportPortableProjectZip(
  project: Project,
  onProgress?: (pct: number, label: string) => void,
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const manifestAssets: Array<{
    id: string;
    name: string;
    kind: 'audio' | 'image' | 'video' | 'font';
    mimeType: string;
    entryPath: string;
    meta?: Record<string, unknown>;
  }> = [];

  onProgress?.(0.1, 'Collecting project assets...');

  // Include audio track if present and not missing
  if (project.trackId) {
    const track = await db.tracks.get(project.trackId);
    const audioBlob = await db.blobs.get(project.trackId);
    if (track && audioBlob) {
      const ext = getFileExtension(track.metadata.originalFilename) || 'wav';
      const entryPath = `assets/audio/${track.id}.${ext}`;
      zip.file(entryPath, audioBlob.blob);
      manifestAssets.push({
        id: track.id,
        name: track.metadata.originalFilename,
        kind: 'audio',
        mimeType: audioBlob.mimeType,
        entryPath,
        meta: { track },
      });
    }
  }

  // Include referenced image/video/font assets
  const referencedIds = new Set<string>(project.assetIds);
  for (const layer of project.layers) {
    if ('assetId' in layer && typeof layer.assetId === 'string') {
      referencedIds.add(layer.assetId);
    }
  }

  const assetIdList = Array.from(referencedIds);
  for (let i = 0; i < assetIdList.length; i++) {
    const id = assetIdList[i];
    const assetRec = await db.assets.get(id);
    const blobRec = await db.blobs.get(id);
    if (!assetRec || !blobRec) continue;
    const ext = getFileExtension(assetRec.name) || 'bin';
    const entryPath = `assets/${assetRec.kind}/${id}.${ext}`;
    zip.file(entryPath, blobRec.blob);
    manifestAssets.push({
      id: assetRec.id,
      name: assetRec.name,
      kind: assetRec.kind,
      mimeType: assetRec.mimeType,
      entryPath,
      meta: { asset: assetRec },
    });
    onProgress?.(0.2 + (i / Math.max(1, assetIdList.length)) * 0.4, `Bundling ${assetRec.name}...`);
  }

  zip.file(
    'project.json',
    JSON.stringify(
      {
        format: 'visualizer-studio-portable',
        schemaVersion: APP_CONFIG.schemaVersion,
        exportedAt: Date.now(),
        project,
        assets: manifestAssets,
      },
      null,
      2,
    ),
  );

  onProgress?.(0.65, 'Compressing archive...');
  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } },
    (meta) => onProgress?.(0.65 + (meta.percent / 100) * 0.35, 'Compressing archive...'),
  );

  const filename = `${sanitizeFilename(project.name, 'project')}.vstudio.zip`;
  return { blob, filename };
}

export interface ImportedProjectResult {
  ok: boolean;
  project?: Project;
  restoredTracks: AudioTrack[];
  restoredAssets: ProjectAsset[];
  missingAssets: string[];
  error?: string;
}

/**
 * Safely imports either a lightweight JSON project or a portable `.vstudio.zip` package.
 * Guards against path traversal, oversized archives, excessive entries, and malformed schemas.
 */
export async function importProjectFile(file: File): Promise<ImportedProjectResult> {
  const ext = getFileExtension(file.name);
  if (ext === 'json') {
    if (file.size > 10 * 1024 * 1024) {
      return { ok: false, restoredTracks: [], restoredAssets: [], missingAssets: [], error: 'Project JSON exceeds 10 MB limit.' };
    }
    try {
      const parsed = JSON.parse(await file.text()) as { project?: unknown } | Record<string, unknown>;
      const rawProject = 'project' in parsed && parsed.project ? parsed.project : parsed;
      const validated = validateAndMigrateProject(rawProject);
      if (!validated.ok || !validated.project) {
        return { ok: false, restoredTracks: [], restoredAssets: [], missingAssets: [], error: validated.error };
      }
      const nextProject: Project = {
        ...validated.project,
        id: createId('proj'),
        updatedAt: Date.now(),
      };
      const missing: string[] = [];
      if (nextProject.trackId) {
        const exists = await db.tracks.get(nextProject.trackId);
        if (!exists) missing.push(`Audio track (${nextProject.trackId})`);
      }
      for (const aId of nextProject.assetIds) {
        const exists = await db.assets.get(aId);
        if (!exists) missing.push(`Asset (${aId})`);
      }
      return { ok: true, project: nextProject, restoredTracks: [], restoredAssets: [], missingAssets: missing };
    } catch {
      return { ok: false, restoredTracks: [], restoredAssets: [], missingAssets: [], error: 'Failed to parse project JSON file.' };
    }
  }

  if (ext !== 'zip') {
    return {
      ok: false,
      restoredTracks: [],
      restoredAssets: [],
      missingAssets: [],
      error: 'Unsupported project file. Choose a .json or .vstudio.zip file.',
    };
  }

  try {
    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files);
    if (entries.length > APP_CONFIG.maxZipEntries) {
      return {
        ok: false,
        restoredTracks: [],
        restoredAssets: [],
        missingAssets: [],
        error: `Archive contains too many entries (${entries.length}). Maximum allowed is ${APP_CONFIG.maxZipEntries}.`,
      };
    }

    for (const entry of entries) {
      if (!isSafeZipEntryPath(entry.name)) {
        return {
          ok: false,
          restoredTracks: [],
          restoredAssets: [],
          missingAssets: [],
          error: `Blocked unsafe path inside archive: "${entry.name}".`,
        };
      }
    }

    const projectFile = zip.file('project.json');
    if (!projectFile) {
      return {
        ok: false,
        restoredTracks: [],
        restoredAssets: [],
        missingAssets: [],
        error: 'Archive is missing project.json manifest.',
      };
    }

    const manifest = JSON.parse(await projectFile.async('string')) as {
      project?: unknown;
      assets?: Array<{
        id: string;
        name: string;
        kind: 'audio' | 'image' | 'video' | 'font';
        mimeType: string;
        entryPath: string;
        meta?: { track?: AudioTrack; asset?: ProjectAsset };
      }>;
    };

    const validated = validateAndMigrateProject(manifest.project ?? manifest);
    if (!validated.ok || !validated.project) {
      return { ok: false, restoredTracks: [], restoredAssets: [], missingAssets: [], error: validated.error };
    }

    let totalExtracted = 0;
    const idRemap = new Map<string, string>();
    const restoredTracks: AudioTrack[] = [];
    const restoredAssets: ProjectAsset[] = [];
    const missingAssets: string[] = [];

    for (const item of manifest.assets ?? []) {
      if (!isSafeZipEntryPath(item.entryPath)) continue;
      const entry = zip.file(item.entryPath);
      if (!entry || entry.dir) {
        missingAssets.push(item.name);
        continue;
      }

      const validExt =
        (item.kind === 'audio' && isSupportedAudioExtension(item.entryPath)) ||
        (item.kind === 'image' && isSupportedImageExtension(item.entryPath)) ||
        (item.kind === 'video' && isSupportedVideoExtension(item.entryPath)) ||
        (item.kind === 'font' && isSupportedFontExtension(item.entryPath));
      if (!validExt) {
        missingAssets.push(`${item.name} (unsupported extension blocked)`);
        continue;
      }

      const bytes = await entry.async('uint8array');
      totalExtracted += bytes.byteLength;
      if (totalExtracted > APP_CONFIG.maxZipUncompressedBytes) {
        return {
          ok: false,
          restoredTracks: [],
          restoredAssets: [],
          missingAssets: [],
          error: 'Project archive exceeds maximum safe uncompressed size (500 MB).',
        };
      }

      const newId = createId(item.kind === 'audio' ? 'trk' : 'ast');
      idRemap.set(item.id, newId);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: item.mimeType || 'application/octet-stream',
      });

      await db.blobs.put({
        id: newId,
        kind: item.kind,
        mimeType: blob.type,
        sizeBytes: blob.size,
        blob,
        createdAt: Date.now(),
      });

      if (item.kind === 'audio' && item.meta?.track) {
        const track: AudioTrack = { ...item.meta.track, id: newId, dateAdded: Date.now() };
        await db.tracks.put(track);
        restoredTracks.push(track);
      } else if (item.meta?.asset) {
        const asset: ProjectAsset = { ...item.meta.asset, id: newId, createdAt: Date.now() };
        await db.assets.put(asset);
        restoredAssets.push(asset);
      }
    }

    const p = validated.project;
    const remappedLayers = p.layers.map((layer) => {
      if ('assetId' in layer && typeof layer.assetId === 'string' && idRemap.has(layer.assetId)) {
        return { ...layer, assetId: idRemap.get(layer.assetId) };
      }
      return layer;
    });

    const nextProject: Project = {
      ...p,
      id: createId('proj'),
      trackId: p.trackId && idRemap.has(p.trackId) ? idRemap.get(p.trackId) : p.trackId,
      assetIds: p.assetIds.map((id) => idRemap.get(id) ?? id),
      layers: remappedLayers,
      updatedAt: Date.now(),
    };

    return { ok: true, project: nextProject, restoredTracks, restoredAssets, missingAssets };
  } catch (err) {
    return {
      ok: false,
      restoredTracks: [],
      restoredAssets: [],
      missingAssets: [],
      error: err instanceof Error ? err.message : 'Failed to extract project package.',
    };
  }
}
