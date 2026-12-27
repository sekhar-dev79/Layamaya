import { create } from 'zustand';
import { APP_CONFIG } from '@/config/app';
import type { AudioPlaylist, AudioTrack, LinkedMusicFolder, ProjectAsset } from '@/types';
import { db } from '@/services/storage/db';
import { objectUrlRegistry } from '@/services/storage/objectUrlRegistry';
import {
  checkHandleReadPermission,
  clearFolderMemory,
  deleteSavedDirectoryHandle,
  getLocalTrackFile,
  loadSavedDirectoryHandles,
  loadSavedFolderMeta,
  pickLocalMusicFolder,
  removeLocalTrackMemory,
  saveFolderMeta,
  scanDirectoryHandle,
  scanFileListForAudio,
  supportsDirectoryPicker,
} from '@/services/storage/localFolderService';
import { audioEngine } from '@/engines/audio/audioEngine';
import { generateDemoTrackWav } from '@/engines/audio/demoAudio';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import { extractWaveformPeaks } from '@/engines/analysis/offlineAnalyzer';
import { createId } from '@/utils/random';
import {
  isSupportedFontExtension,
  isSupportedImageExtension,
  isSupportedVideoExtension,
  sanitizePlainText,
  sanitizeSvgContent,
  sha256ShortFingerprint,
} from '@/utils/sanitization';

const DEMO_TRACK_ID = 'trk_demo_neon_horizon';
let lastLocalTrackUrlKey: string | null = null;

interface UploadResult {
  added: AudioTrack[];
  warnings: string[];
  errors: string[];
}

interface LinkFolderResult {
  folder: LinkedMusicFolder | null;
  addedCount: number;
  usedFallback?: boolean;
  cancelled?: boolean;
  error?: string;
}

interface LibraryState {
  tracks: AudioTrack[];
  playlists: AudioPlaylist[];
  assets: ProjectAsset[];
  linkedFolders: LinkedMusicFolder[];
  linkingFolder: boolean;
  needsFolderReconnect: boolean;
  activeTrackId: string | null;
  activeTrackUrl: string | null;
  hydrated: boolean;
  uploading: boolean;

  hydrate: () => Promise<AudioTrack>;
  selectTrack: (id: string, autoPlay?: boolean) => Promise<void>;
  getTrackBlob: (id: string) => Promise<Blob | null>;
  getAssetBlob: (id: string) => Promise<Blob | null>;
  getAssetUrl: (id: string) => Promise<string | null>;

  uploadAudioFiles: (files: FileList | File[]) => Promise<UploadResult>;
  linkLocalFolder: () => Promise<LinkFolderResult>;
  linkLocalFolderFromInput: (files: FileList | File[]) => LinkFolderResult;
  reconnectSavedFolders: () => Promise<{ reconnected: number; trackCount: number }>;
  unlinkFolder: (folderId: string) => Promise<void>;
  replaceTrackSource: (trackId: string, file: File) => Promise<{ ok: boolean; error?: string }>;
  updateTrackMetadata: (id: string, patch: { name?: string; displayTitle?: string; artist?: string; album?: string; artworkDataUrl?: string }) => Promise<void>;
  toggleFavoriteTrack: (id: string) => Promise<void>;
  duplicateTrackEntry: (id: string) => Promise<AudioTrack | null>;
  removeTrack: (id: string) => Promise<void>;
  reorderTracks: (fromId: string, toId: string) => Promise<void>;

  createPlaylist: (name: string) => Promise<AudioPlaylist>;
  deletePlaylist: (id: string) => Promise<void>;
  toggleTrackInPlaylist: (playlistId: string, trackId: string) => Promise<void>;

  uploadAsset: (file: File, kind: 'image' | 'video' | 'font') => Promise<{ asset?: ProjectAsset; error?: string }>;
  removeAsset: (id: string) => Promise<void>;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  tracks: [],
  playlists: [],
  assets: [],
  linkedFolders: [],
  linkingFolder: false,
  needsFolderReconnect: false,
  activeTrackId: null,
  activeTrackUrl: null,
  hydrated: false,
  uploading: false,

  hydrate: async () => {
    let tracks = await db.tracks.orderBy('orderIndex').toArray();
    const playlists = await db.playlists.toArray();
    const assets = await db.assets.orderBy('createdAt').reverse().toArray();

    // Ensure at least the built-in copyright-free synthetic demo track exists
    let demoTrack = tracks.find((t) => t.id === DEMO_TRACK_ID);
    const demoBlobRec = await db.blobs.get(DEMO_TRACK_ID);
    if (!demoTrack || !demoBlobRec) {
      const demo = generateDemoTrackWav(24, 44100);
      const demoBuf = await demo.blob.arrayBuffer();
      // Compute compact waveform peaks cleanly from WAV PCM data without needing AudioContext
      const view = new Int16Array(demoBuf, 44);
      const left = new Float32Array(Math.floor(view.length / 2));
      for (let i = 0; i < left.length; i++) left[i] = view[i * 2] / 32768;
      const peaks = extractWaveformPeaks(left, null, 720);

      demoTrack = {
        id: DEMO_TRACK_ID,
        name: 'Neon Horizon (Demo)',
        metadata: {
          originalFilename: 'neon_horizon_demo.wav',
          displayTitle: 'Neon Horizon (Demo)',
          artist: 'Layamaya Synth',
          album: 'Layamaya Synthetic Demo',
          format: 'WAV',
          mimeType: 'audio/wav',
          sizeBytes: demo.blob.size,
          durationSec: demo.durationSec,
          sampleRate: demo.sampleRate,
          channels: demo.channels,
        },
        dateAdded: Date.now(),
        favorite: false,
        isDemo: true,
        orderIndex: 0,
        peaks,
      };
      await db.blobs.put({
        id: DEMO_TRACK_ID,
        kind: 'audio',
        mimeType: 'audio/wav',
        sizeBytes: demo.blob.size,
        blob: demo.blob,
        createdAt: Date.now(),
      });
      await db.tracks.put(demoTrack);
      tracks = [demoTrack, ...tracks.filter((t) => t.id !== DEMO_TRACK_ID)];
    }

    const savedFoldersMeta = await loadSavedFolderMeta();
    const savedHandles = await loadSavedDirectoryHandles();
    const autoLocalTracks: AudioTrack[] = [];
    const hydratedFolders: LinkedMusicFolder[] = [];
    let needsReconnect = false;

    for (const meta of savedFoldersMeta) {
      const entry = savedHandles.find((h) => h.id === meta.id);
      if (!entry) continue;
      const granted = await checkHandleReadPermission(entry.handle, false);
      if (granted) {
        try {
          const scanned = await scanDirectoryHandle(entry.handle, entry.id, tracks.length + autoLocalTracks.length);
          autoLocalTracks.push(...scanned);
          hydratedFolders.push({ ...meta, trackCount: scanned.length });
        } catch {
          hydratedFolders.push(meta);
          needsReconnect = true;
        }
      } else {
        hydratedFolders.push(meta);
        needsReconnect = true;
      }
    }

    const mergedTracks = [...tracks, ...autoLocalTracks];
    const first = mergedTracks[0];
    const alreadySelected = get().activeTrackId;
    set({
      tracks: mergedTracks,
      playlists,
      assets,
      linkedFolders: hydratedFolders,
      needsFolderReconnect: needsReconnect,
      hydrated: true,
    });
    if (!alreadySelected) {
      await get().selectTrack(first.id, false);
    }
    return mergedTracks.find((t) => t.id === (alreadySelected ?? first.id)) ?? first;
  },

  selectTrack: async (id, autoPlay = false) => {
    const track = get().tracks.find((t) => t.id === id) ?? (await db.tracks.get(id));
    if (!track) return;

    if (track.isLocalRef) {
      const file = await getLocalTrackFile(id);
      if (!file) return;
      const urlKey = `local_track_${id}`;
      if (lastLocalTrackUrlKey && lastLocalTrackUrlKey !== urlKey) {
        objectUrlRegistry.revoke(lastLocalTrackUrlKey);
      }
      lastLocalTrackUrlKey = urlKey;
      const url = objectUrlRegistry.register(urlKey, file);
      playbackEngine.loadSource(url, track.metadata.durationSec || 0);
      set({ activeTrackId: id, activeTrackUrl: url });
      if (autoPlay) {
        await playbackEngine.play();
      }
      // Populate size & peaks lazily for this ONE active song without touching other thousands of files
      if (!track.peaks || track.metadata.sizeBytes === 0 || track.metadata.durationSec === 0) {
        const sizePatch = {
          sizeBytes: file.size,
          mimeType: file.type || track.metadata.mimeType,
          lastModified: file.lastModified,
        };
        set((s) => ({
          tracks: s.tracks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  dateAdded: sizePatch.lastModified || t.dateAdded,
                  metadata: { ...t.metadata, sizeBytes: sizePatch.sizeBytes, mimeType: sizePatch.mimeType },
                }
              : t,
          ),
        }));
        if (file.size > 0 && file.size <= 40 * 1024 * 1024) {
          void audioEngine
            .inspectAudioFile(file)
            .then((info) => {
              set((s) => ({
                tracks: s.tracks.map((t) =>
                  t.id === id
                    ? {
                        ...t,
                        peaks: info.peaks,
                        metadata: {
                          ...t.metadata,
                          durationSec: info.durationSec || t.metadata.durationSec,
                          sampleRate: info.sampleRate ?? t.metadata.sampleRate,
                          channels: info.channels ?? t.metadata.channels,
                          artist: t.metadata.artist || info.artist || '',
                          album: t.metadata.album || info.album || '',
                          artworkDataUrl: t.metadata.artworkDataUrl || info.artworkDataUrl,
                        },
                      }
                    : t,
                ),
              }));
            })
            .catch(() => {
              // playback still works via HTML5 audio streaming even if offline decode fails
            });
        }
      }
      return;
    }

    const blobRec = await db.blobs.get(id);
    if (!blobRec) return;

    const url = objectUrlRegistry.register(`track_${id}`, blobRec.blob);
    playbackEngine.loadSource(url, track.metadata.durationSec);
    set({ activeTrackId: id, activeTrackUrl: url });
    if (autoPlay) {
      await playbackEngine.play();
    }
  },

  getTrackBlob: async (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (track?.isLocalRef) {
      return getLocalTrackFile(id);
    }
    const rec = await db.blobs.get(id);
    return rec?.blob ?? null;
  },

  getAssetBlob: async (id) => {
    const rec = await db.blobs.get(id);
    return rec?.blob ?? null;
  },

  getAssetUrl: async (id) => {
    const existing = objectUrlRegistry.get(`asset_${id}`);
    if (existing) return existing;
    const rec = await db.blobs.get(id);
    if (!rec) return null;
    return objectUrlRegistry.register(`asset_${id}`, rec.blob);
  },

  uploadAudioFiles: async (fileList) => {
    const files = Array.from(fileList);
    const added: AudioTrack[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];
    set({ uploading: true });

    try {
      const existingTracks = get().tracks;
      const existingFingerprints = new Set(existingTracks.map((t) => t.fingerprint).filter(Boolean));
      let nextOrder = existingTracks.reduce((max, t) => Math.max(max, t.orderIndex), 0) + 1;

      for (const file of files) {
        if (file.size === 0) {
          errors.push(`"${file.name}" is empty.`);
          continue;
        }
        if (file.size > APP_CONFIG.largeAudioWarningBytes) {
          warnings.push(`"${file.name}" is large (${Math.round(file.size / (1024 * 1024))} MB). Local storage and offline export may take longer.`);
        }

        const fingerprint = await sha256ShortFingerprint(file);
        if (existingFingerprints.has(fingerprint)) {
          warnings.push(`"${file.name}" looks like a duplicate of an existing track. Added anyway.`);
        }

        try {
          const info = await audioEngine.inspectAudioFile(file);
          const id = createId('trk');
          const cleanName = sanitizePlainText(file.name.replace(/\.[^/.]+$/, ''), 120);
          const track: AudioTrack = {
            id,
            name: info.title || cleanName,
            metadata: {
              originalFilename: file.name,
              displayTitle: info.title || cleanName,
              artist: info.artist || '',
              album: info.album || '',
              format: info.format,
              mimeType: file.type || 'audio/mpeg',
              sizeBytes: file.size,
              durationSec: info.durationSec,
              sampleRate: info.sampleRate,
              channels: info.channels,
              artworkDataUrl: info.artworkDataUrl,
            },
            dateAdded: Date.now(),
            favorite: false,
            orderIndex: nextOrder++,
            fingerprint,
            peaks: info.peaks,
          };

          await db.blobs.put({
            id,
            kind: 'audio',
            mimeType: track.metadata.mimeType,
            sizeBytes: file.size,
            blob: file,
            createdAt: Date.now(),
          });
          await db.tracks.put(track);
          added.push(track);
          existingFingerprints.add(fingerprint);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Failed to import "${file.name}".`);
        }
      }

      const dbTracks = await db.tracks.orderBy('orderIndex').toArray();
      const localTracks = get().tracks.filter((t) => t.isLocalRef);
      set({ tracks: [...dbTracks, ...localTracks] });
      if (added.length > 0) {
        await get().selectTrack(added[0].id, false);
      }
      return { added, warnings, errors };
    } finally {
      set({ uploading: false });
    }
  },

  linkLocalFolder: async () => {
    if (!supportsDirectoryPicker()) {
      return { folder: null, addedCount: 0, usedFallback: true };
    }
    set({ linkingFolder: true });
    try {
      const { folder, tracks: scanned } = await pickLocalMusicFolder();
      if (scanned.length === 0) {
        return { folder, addedCount: 0, error: `No supported audio files found inside "${folder.name}".` };
      }
      const existingTracks = get().tracks.filter((t) => !t.folderId || t.folderId !== folder.id);
      const nextFolders = [...get().linkedFolders.filter((f) => f.name !== folder.name && f.id !== folder.id), folder];
      const filteredExisting = existingTracks.filter((t) => {
        if (!t.isLocalRef) return true;
        const fMeta = get().linkedFolders.find((f) => f.id === t.folderId);
        return fMeta?.name !== folder.name;
      });
      await saveFolderMeta(nextFolders);
      set({
        tracks: [...filteredExisting, ...scanned],
        linkedFolders: nextFolders,
        needsFolderReconnect: false,
      });
      return { folder, addedCount: scanned.length };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') return { folder: null, addedCount: 0, cancelled: true };
      return { folder: null, addedCount: 0, error: err instanceof Error ? err.message : 'Failed to link folder.' };
    } finally {
      set({ linkingFolder: false });
    }
  },

  linkLocalFolderFromInput: (fileList) => {
    const { folder, tracks: scanned } = scanFileListForAudio(fileList, get().tracks.length);
    if (scanned.length === 0) {
      return { folder: null, addedCount: 0, error: 'No supported audio files found in the selected folder.' };
    }
    const existing = get().tracks.filter((t) => {
      if (!t.isLocalRef) return true;
      const fMeta = get().linkedFolders.find((f) => f.id === t.folderId);
      return fMeta?.name !== folder.name;
    });
    const nextFolders = [...get().linkedFolders.filter((f) => f.name !== folder.name), folder];
    set({ tracks: [...existing, ...scanned], linkedFolders: nextFolders });
    return { folder, addedCount: scanned.length };
  },

  reconnectSavedFolders: async () => {
    set({ linkingFolder: true });
    let reconnected = 0;
    let totalCount = 0;
    try {
      const savedHandles = await loadSavedDirectoryHandles();
      const keptNonHandle = get().tracks.filter((t) => !t.isLocalRef || get().linkedFolders.find((f) => f.id === t.folderId)?.mode === 'session');
      const scannedAll: AudioTrack[] = [];
      const updatedFolders = [...get().linkedFolders];

      for (const entry of savedHandles) {
        const ok = await checkHandleReadPermission(entry.handle, true);
        if (!ok) continue;
        const scanned = await scanDirectoryHandle(entry.handle, entry.id, keptNonHandle.length + scannedAll.length);
        scannedAll.push(...scanned);
        reconnected += 1;
        totalCount += scanned.length;
        const idx = updatedFolders.findIndex((f) => f.id === entry.id);
        if (idx >= 0) updatedFolders[idx] = { ...updatedFolders[idx], trackCount: scanned.length };
        else updatedFolders.push({ id: entry.id, name: entry.name, trackCount: scanned.length, mode: 'fs-handle', addedAt: entry.addedAt });
      }

      await saveFolderMeta(updatedFolders);
      set({
        tracks: [...keptNonHandle, ...scannedAll],
        linkedFolders: updatedFolders,
        needsFolderReconnect: reconnected < savedHandles.length,
      });
      return { reconnected, trackCount: totalCount };
    } finally {
      set({ linkingFolder: false });
    }
  },

  unlinkFolder: async (folderId) => {
    clearFolderMemory(folderId);
    await deleteSavedDirectoryHandle(folderId);
    const nextFolders = get().linkedFolders.filter((f) => f.id !== folderId);
    const nextTracks = get().tracks.filter((t) => t.folderId !== folderId);
    await saveFolderMeta(nextFolders);
    const activeRemoved = get().tracks.some((t) => t.id === get().activeTrackId && t.folderId === folderId);
    set({
      linkedFolders: nextFolders,
      tracks: nextTracks,
      needsFolderReconnect: nextFolders.some((f) => f.mode === 'fs-handle') ? get().needsFolderReconnect : false,
    });
    if (activeRemoved && nextTracks.length > 0) {
      await get().selectTrack(nextTracks[0].id, false);
    }
  },

  replaceTrackSource: async (trackId, file) => {
    try {
      const existing = await db.tracks.get(trackId);
      if (!existing) return { ok: false, error: 'Track not found.' };
      const info = await audioEngine.inspectAudioFile(file);
      const fingerprint = await sha256ShortFingerprint(file);
      await db.blobs.put({
        id: trackId,
        kind: 'audio',
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        blob: file,
        createdAt: Date.now(),
      });
      const updated: AudioTrack = {
        ...existing,
        fingerprint,
        peaks: info.peaks,
        metadata: {
          ...existing.metadata,
          originalFilename: file.name,
          format: info.format,
          mimeType: file.type || 'audio/mpeg',
          sizeBytes: file.size,
          durationSec: info.durationSec,
          sampleRate: info.sampleRate,
          channels: info.channels,
        },
      };
      await db.tracks.put(updated);
      const tracks = await db.tracks.orderBy('orderIndex').toArray();
      set({ tracks });
      if (get().activeTrackId === trackId) {
        await get().selectTrack(trackId, false);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to replace audio source.' };
    }
  },

  updateTrackMetadata: async (id, patch) => {
    const localMatch = get().tracks.find((t) => t.id === id && t.isLocalRef);
    if (localMatch) {
      const updatedLocal: AudioTrack = {
        ...localMatch,
        name: patch.name !== undefined ? sanitizePlainText(patch.name, 120) : localMatch.name,
        metadata: {
          ...localMatch.metadata,
          displayTitle: patch.displayTitle !== undefined ? sanitizePlainText(patch.displayTitle, 120) : localMatch.metadata.displayTitle,
          artist: patch.artist !== undefined ? sanitizePlainText(patch.artist, 120) : localMatch.metadata.artist,
          album: patch.album !== undefined ? sanitizePlainText(patch.album, 120) : localMatch.metadata.album,
          artworkDataUrl: patch.artworkDataUrl !== undefined ? patch.artworkDataUrl : localMatch.metadata.artworkDataUrl,
        },
      };
      set((s) => ({ tracks: s.tracks.map((t) => (t.id === id ? updatedLocal : t)) }));
      return;
    }
    const existing = await db.tracks.get(id);
    if (!existing) return;
    const updated: AudioTrack = {
      ...existing,
      name: patch.name !== undefined ? sanitizePlainText(patch.name, 120) : existing.name,
      metadata: {
        ...existing.metadata,
        displayTitle: patch.displayTitle !== undefined ? sanitizePlainText(patch.displayTitle, 120) : existing.metadata.displayTitle,
        artist: patch.artist !== undefined ? sanitizePlainText(patch.artist, 120) : existing.metadata.artist,
        album: patch.album !== undefined ? sanitizePlainText(patch.album, 120) : existing.metadata.album,
        artworkDataUrl: patch.artworkDataUrl !== undefined ? patch.artworkDataUrl : existing.metadata.artworkDataUrl,
      },
    };
    await db.tracks.put(updated);
    const dbTracks = await db.tracks.orderBy('orderIndex').toArray();
    const localTracks = get().tracks.filter((t) => t.isLocalRef);
    set({ tracks: [...dbTracks, ...localTracks] });
  },

  toggleFavoriteTrack: async (id) => {
    const localMatch = get().tracks.find((t) => t.id === id && t.isLocalRef);
    if (localMatch) {
      set((s) => ({ tracks: s.tracks.map((t) => (t.id === id ? { ...t, favorite: !t.favorite } : t)) }));
      return;
    }
    const existing = await db.tracks.get(id);
    if (!existing) return;
    await db.tracks.put({ ...existing, favorite: !existing.favorite });
    const dbTracks = await db.tracks.orderBy('orderIndex').toArray();
    const localTracks = get().tracks.filter((t) => t.isLocalRef);
    set({ tracks: [...dbTracks, ...localTracks] });
  },

  duplicateTrackEntry: async (id) => {
    const existing = await db.tracks.get(id);
    const blobRec = await db.blobs.get(id);
    if (!existing || !blobRec) return null;
    const newId = createId('trk');
    const copy: AudioTrack = {
      ...existing,
      id: newId,
      name: `${existing.name} (Copy)`,
      isDemo: false,
      metadata: { ...existing.metadata, displayTitle: `${existing.metadata.displayTitle} (Copy)` },
      dateAdded: Date.now(),
      orderIndex: get().tracks.length + 1,
    };
    await db.blobs.put({ ...blobRec, id: newId, createdAt: Date.now() });
    await db.tracks.put(copy);
    const tracks = await db.tracks.orderBy('orderIndex').toArray();
    set({ tracks });
    return copy;
  },

  removeTrack: async (id) => {
    if (id === DEMO_TRACK_ID) return; // keep built-in synthetic demo track recoverable
    const localMatch = get().tracks.find((t) => t.id === id && t.isLocalRef);
    if (localMatch) {
      removeLocalTrackMemory(id);
      objectUrlRegistry.revoke(`local_track_${id}`);
      const nextTracks = get().tracks.filter((t) => t.id !== id);
      set({ tracks: nextTracks });
      if (get().activeTrackId === id && nextTracks.length > 0) {
        await get().selectTrack(nextTracks[0].id, false);
      }
      return;
    }
    await db.tracks.delete(id);
    await db.blobs.delete(id);
    objectUrlRegistry.revoke(`track_${id}`);
    const dbTracks = await db.tracks.orderBy('orderIndex').toArray();
    const localTracks = get().tracks.filter((t) => t.isLocalRef);
    const tracks = [...dbTracks, ...localTracks];
    set({ tracks });
    if (get().activeTrackId === id && tracks.length > 0) {
      await get().selectTrack(tracks[0].id, false);
    }
  },

  reorderTracks: async (fromId, toId) => {
    const list = [...get().tracks];
    const fromIdx = list.findIndex((t) => t.id === fromId);
    const toIdx = list.findIndex((t) => t.id === toId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reindexed = list.map((t, i) => ({ ...t, orderIndex: i }));
    await db.tracks.bulkPut(reindexed);
    set({ tracks: reindexed });
  },

  createPlaylist: async (name) => {
    const now = Date.now();
    const pl: AudioPlaylist = {
      id: createId('pl'),
      name: sanitizePlainText(name.trim() || 'New Playlist', 80),
      trackIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await db.playlists.put(pl);
    set({ playlists: await db.playlists.toArray() });
    return pl;
  },

  deletePlaylist: async (id) => {
    await db.playlists.delete(id);
    set({ playlists: await db.playlists.toArray() });
  },

  toggleTrackInPlaylist: async (playlistId, trackId) => {
    const pl = await db.playlists.get(playlistId);
    if (!pl) return;
    const exists = pl.trackIds.includes(trackId);
    const updated: AudioPlaylist = {
      ...pl,
      trackIds: exists ? pl.trackIds.filter((x) => x !== trackId) : [...pl.trackIds, trackId],
      updatedAt: Date.now(),
    };
    await db.playlists.put(updated);
    set({ playlists: await db.playlists.toArray() });
  },

  uploadAsset: async (file, kind) => {
    if (kind === 'image' && !isSupportedImageExtension(file.name)) {
      return { error: 'Unsupported image format. Choose PNG, JPEG, WebP, or SVG.' };
    }
    if (kind === 'video' && !isSupportedVideoExtension(file.name)) {
      return { error: 'Unsupported video format. Choose MP4, WebM, MOV, or OGV.' };
    }
    if (kind === 'font' && !isSupportedFontExtension(file.name)) {
      return { error: 'Unsupported font format. Choose WOFF2, WOFF, TTF, or OTF.' };
    }
    if (file.size > 150 * 1024 * 1024) {
      return { error: 'Asset exceeds 150 MB browser storage limit.' };
    }

    let blobToStore: Blob = file;
    let fontFamily: string | undefined;

    if (kind === 'image' && file.name.toLowerCase().endsWith('.svg')) {
      const sanitized = sanitizeSvgContent(await file.text());
      blobToStore = new Blob([sanitized], { type: 'image/svg+xml' });
    }

    if (kind === 'font') {
      fontFamily = sanitizePlainText(file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9 _-]/g, ''), 48) || 'CustomFont';
      try {
        const fontData = await file.arrayBuffer();
        const face = new FontFace(fontFamily, fontData);
        await face.load();
        document.fonts.add(face);
      } catch {
        return { error: 'Failed to load custom font file.' };
      }
    }

    const id = createId('ast');
    const asset: ProjectAsset = {
      id,
      name: sanitizePlainText(file.name, 120),
      kind,
      mimeType: blobToStore.type || file.type || 'application/octet-stream',
      sizeBytes: blobToStore.size,
      createdAt: Date.now(),
      fontFamily,
    };

    await db.blobs.put({
      id,
      kind,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      blob: blobToStore,
      createdAt: asset.createdAt,
    });
    await db.assets.put(asset);
    objectUrlRegistry.register(`asset_${id}`, blobToStore);
    const assets = await db.assets.orderBy('createdAt').reverse().toArray();
    set({ assets });
    return { asset };
  },

  removeAsset: async (id) => {
    await db.assets.delete(id);
    await db.blobs.delete(id);
    objectUrlRegistry.revoke(`asset_${id}`);
    set({ assets: await db.assets.orderBy('createdAt').reverse().toArray() });
  },
}));
