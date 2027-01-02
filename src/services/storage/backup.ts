import { z } from 'zod';
import { db, type StoredBlobRecord } from '@/services/storage/db';
import { ColorPaletteSchema, UserPresetSchema, validateAndMigrateProject } from '@/schemas/projectSchema';
import { DEFAULT_USER_SETTINGS, type AudioPlaylist, type AudioTrack, type Project, type ProjectAsset, type ProjectTemplate, type UserPreset, type UserSettings } from '@/types';
import { readStoredZip, writeStoredZip, type ZipInput } from '@/utils/storedZip';

const FORMAT = 'layamaya-backup';
const VERSION = 1;
const DATA_FILE = 'backup.json';

/** Everything except finished exports, which are already files of their own. */
export async function createBackup(onProgress?: (share: number) => void): Promise<{ blob: Blob; filename: string }> {
  const [tracks, assets, playlists, projects, presets, templates, palettes, settings] = await Promise.all([
    db.tracks.toArray(),
    db.assets.toArray(),
    db.playlists.toArray(),
    db.projects.toArray(),
    db.presets.toArray(),
    db.templates.toArray(),
    db.palettes.toArray(),
    db.kv.get('settings'),
  ]);
  const blobs = await db.blobs.toArray();
  const stored = blobs.filter((b) => b.kind !== 'export');
  const files: ZipInput[] = stored.map((b, i) => ({ name: `files/${i + 1}`, data: b.blob }));
  const data = {
    format: FORMAT,
    version: VERSION,
    createdAt: Date.now(),
    tracks: tracks.filter((t) => !t.isLocalRef),
    assets,
    playlists,
    projects,
    presets,
    templates,
    palettes,
    settings: settings?.value ?? null,
    files: stored.map(({ id, kind, mimeType, createdAt }, i) => ({ id, kind, mimeType, createdAt, name: files[i].name })),
  };
  files.unshift({ name: DATA_FILE, data: new Blob([JSON.stringify(data)], { type: 'application/json' }) });
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  // Not named .zip: some browsers unpack those at once, and the pieces cannot be restored
  return { blob: await writeStoredZip(files, onProgress), filename: `Layamaya backup ${day}.layamaya` };
}

const id = z.string().min(1).max(200);
const BackupSchema = z.object({
  format: z.literal(FORMAT),
  version: z.number(),
  tracks: z.array(z.looseObject({ id, name: z.string(), orderIndex: z.number(), dateAdded: z.number(), metadata: z.looseObject({ displayTitle: z.string(), durationSec: z.number() }) })),
  assets: z.array(z.looseObject({ id, name: z.string(), kind: z.enum(['audio', 'image', 'video', 'font']) })),
  playlists: z.array(z.looseObject({ id, name: z.string(), trackIds: z.array(z.string()) })),
  projects: z.array(z.unknown()),
  presets: z.array(z.unknown()),
  templates: z.array(z.looseObject({ id, name: z.string(), category: z.string(), layers: z.array(z.looseObject({ id, type: z.string() })), palette: ColorPaletteSchema, effects: z.record(z.string(), z.unknown()) })),
  palettes: z.array(z.unknown()),
  settings: z.record(z.string(), z.unknown()).nullable(),
  files: z.array(z.object({ id, kind: z.enum(['audio', 'image', 'video', 'font']), mimeType: z.string(), createdAt: z.number(), name: z.string() })),
});

export interface RestoreResult {
  projects: number;
  songs: number;
  /** Projects kept under a second name, because this browser has a newer version */
  copies: number;
  /** Parts of the backup that could not be used */
  skipped: number;
}

const sameWork = (a: Project, b: Project) => {
  const key = (p: Project) => JSON.stringify({ ...p, updatedAt: 0, thumbnailDataUrl: '' }, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v);
  return key(a) === key(b);
};

function knownSettings(raw: Record<string, unknown>): Partial<UserSettings> {
  return Object.fromEntries(Object.entries(DEFAULT_USER_SETTINGS).filter(([k, v]) => typeof raw[k] === typeof v).map(([k]) => [k, raw[k]]));
}

/**
 * Adds a backup to what is already in this browser. Nothing here is removed, and a newer version
 * of a project is never replaced. If it fails on the way, the songs added so far are taken out again.
 */
export async function restoreBackup(file: Blob, onProgress?: (share: number) => void): Promise<RestoreResult> {
  const entries = new Map((await readStoredZip(file)).map((e) => [e.name, e]));
  const json = await entries.get(DATA_FILE)?.read();
  let raw: unknown;
  try {
    raw = JSON.parse((await json?.text()) ?? '');
  } catch {
    throw new Error('This is not a Layamaya backup.');
  }
  const parsed = BackupSchema.safeParse(raw);
  if (!parsed.success) throw new Error('This is not a Layamaya backup.');
  const data = parsed.data;
  if (data.version > VERSION) throw new Error('This backup comes from a newer version of the app. Reload the page and try again.');

  const result: RestoreResult = { projects: 0, songs: 0, copies: 0, skipped: 0 };
  const known = new Set<string>(await db.blobs.toCollection().primaryKeys());
  const missing = data.files.filter((f) => !known.has(f.id));
  const total = missing.reduce((sum, f) => sum + (entries.get(f.name)?.size ?? 0), 0);
  const added: string[] = [];
  let done = 0;
  try {
    for (const f of missing) {
      const entry = entries.get(f.name);
      if (!entry) {
        result.skipped++;
        continue;
      }
      const blob = await entry.read(f.mimeType);
      const record: StoredBlobRecord = { id: f.id, kind: f.kind, mimeType: f.mimeType, sizeBytes: blob.size, blob, createdAt: f.createdAt };
      await db.blobs.put(record);
      added.push(f.id);
      known.add(f.id);
      done += blob.size;
      onProgress?.(total ? done / total : 1);
    }

    await db.transaction('rw', [db.tracks, db.assets, db.playlists, db.projects, db.presets, db.templates, db.palettes, db.kv], async () => {
      const addNew = async <T extends { id: string }>(table: { get: (id: string) => PromiseLike<T | undefined>; put: (row: T) => PromiseLike<unknown> }, rows: T[]) => {
        let count = 0;
        for (const row of rows) {
          if (await table.get(row.id)) continue;
          await table.put(row);
          count++;
        }
        return count;
      };
      result.songs = await addNew(db.tracks, (data.tracks as unknown as AudioTrack[]).filter((t) => known.has(t.id)));
      await addNew(db.assets, (data.assets as unknown as ProjectAsset[]).filter((a) => known.has(a.id)));
      await addNew(db.playlists, data.playlists as unknown as AudioPlaylist[]);
      await addNew(db.templates, data.templates as unknown as ProjectTemplate[]);
      for (const row of data.palettes) {
        const ok = ColorPaletteSchema.safeParse(row);
        if (ok.success) await addNew(db.palettes, [ok.data]);
        else result.skipped++;
      }
      for (const row of data.presets) {
        const ok = UserPresetSchema.safeParse(row);
        if (ok.success) await addNew(db.presets, [ok.data as UserPreset]);
        else result.skipped++;
      }
      for (const row of data.projects) {
        const { project } = validateAndMigrateProject(row);
        if (!project) {
          result.skipped++;
          continue;
        }
        const here = await db.projects.get(project.id);
        if (here && sameWork(here, project)) continue;
        if (here && here.updatedAt > project.updatedAt) {
          const copyId = `${project.id.slice(0, 90)}-${project.updatedAt}`;
          if (await db.projects.get(copyId)) continue;
          await db.projects.put({ ...project, id: copyId, name: `${project.name.slice(0, 140)} (from backup)` });
          result.copies++;
        } else {
          await db.projects.put(project);
          result.projects++;
        }
      }
      if (data.settings) {
        const now = await db.kv.get('settings');
        await db.kv.put({ key: 'settings', value: { ...(now?.value as object | undefined), ...knownSettings(data.settings) } });
      }
    });
  } catch (err) {
    await db.blobs.bulkDelete(added).catch(() => {});
    if (err instanceof Error && /quota/i.test(`${err.name} ${err.message}`)) {
      throw new Error('There is not enough free space in this browser for the backup. Nothing was changed.', { cause: err });
    }
    throw err;
  }
  return result;
}
