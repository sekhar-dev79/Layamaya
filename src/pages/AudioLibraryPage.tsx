import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, Search, Heart, Trash2, Copy, Play, Music, Plus, Edit2, FolderOpen, HardDrive, RefreshCw } from 'lucide-react';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { formatBytes, formatDate, formatTime } from '@/utils/format';
import { Badge, Button, IconButton, cn } from '@/components/common/ui';

export function AudioLibraryPage() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const folderRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [filterFav, setFilterFav] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'uploaded' | 'folder'>('all');
  const [visibleLimit, setVisibleLimit] = useState(100);
  const [sortBy, setSortBy] = useState<'order' | 'name' | 'date' | 'duration'>('order');
  const [playlistName, setPlaylistName] = useState('');
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = useLibraryStore((s) => s.playlists);
  const linkedFolders = useLibraryStore((s) => s.linkedFolders);
  const linkingFolder = useLibraryStore((s) => s.linkingFolder);
  const needsFolderReconnect = useLibraryStore((s) => s.needsFolderReconnect);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const selectTrack = useLibraryStore((s) => s.selectTrack);
  const uploadAudioFiles = useLibraryStore((s) => s.uploadAudioFiles);
  const linkLocalFolder = useLibraryStore((s) => s.linkLocalFolder);
  const linkLocalFolderFromInput = useLibraryStore((s) => s.linkLocalFolderFromInput);
  const reconnectSavedFolders = useLibraryStore((s) => s.reconnectSavedFolders);
  const unlinkFolder = useLibraryStore((s) => s.unlinkFolder);
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata);
  const toggleFavoriteTrack = useLibraryStore((s) => s.toggleFavoriteTrack);
  const duplicateTrackEntry = useLibraryStore((s) => s.duplicateTrackEntry);
  const removeTrack = useLibraryStore((s) => s.removeTrack);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const toggleTrackInPlaylist = useLibraryStore((s) => s.toggleTrackInPlaylist);
  const updateProject = useProjectStore((s) => s.updateProject);
  const pushToast = useEditorStore((s) => s.pushToast);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const res = await uploadAudioFiles(files);
    if (res.added.length > 0) pushToast({ kind: 'success', title: `Imported ${res.added.length} audio file(s)` });
    res.warnings.forEach((w) => pushToast({ kind: 'warning', title: 'Notice', description: w }));
    res.errors.forEach((err) => pushToast({ kind: 'error', title: 'Import failed', description: err }));
  };

  const handleLinkFolder = async () => {
    const res = await linkLocalFolder();
    if (res.usedFallback) {
      folderRef.current?.click();
      return;
    }
    if (res.cancelled) return;
    if (res.error) pushToast({ kind: 'warning', title: 'Music folder', description: res.error });
    else if (res.folder) {
      pushToast({
        kind: 'success',
        title: `Linked "${res.folder.name}"`,
        description: `Streaming ${res.addedCount.toLocaleString()} songs directly from disk with zero copying.`,
      });
    }
  };

  const handleFolderFallback = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const res = linkLocalFolderFromInput(files);
    if (res.error) pushToast({ kind: 'warning', title: 'Music folder', description: res.error });
    else if (res.folder) {
      pushToast({
        kind: 'success',
        title: `Loaded "${res.folder.name}"`,
        description: `${res.addedCount.toLocaleString()} songs ready to play directly from disk.`,
      });
    }
  };

  const localCount = tracks.filter((t) => t.isLocalRef).length;
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId);
  const visible = tracks
    .filter((t) => {
      if (sourceFilter === 'uploaded' && t.isLocalRef) return false;
      if (sourceFilter === 'folder' && !t.isLocalRef) return false;
      if (filterFav && !t.favorite) return false;
      if (activePlaylist && !activePlaylist.trackIds.includes(t.id)) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        t.metadata.displayTitle.toLowerCase().includes(q) ||
        t.metadata.artist.toLowerCase().includes(q) ||
        t.metadata.album.toLowerCase().includes(q) ||
        (t.relativePath?.toLowerCase().includes(q) ?? false)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'name') return a.metadata.displayTitle.localeCompare(b.metadata.displayTitle);
      if (sortBy === 'date') return b.dateAdded - a.dateAdded;
      if (sortBy === 'duration') return b.metadata.durationSec - a.metadata.durationSec;
      return a.orderIndex - b.orderIndex;
    });
  const displayed = visible.slice(0, visibleLimit);

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Audio Library</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Link a local music folder to play thousands of songs directly from disk, or upload tracks to save locally.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={folderRef}
              type="file"
              webkitdirectory=""
              multiple
              className="hidden"
              onChange={(e) => {
                handleFolderFallback(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac,.opus,.webm,.aiff"
              className="hidden"
              onChange={(e) => {
                void handleUpload(e.target.files);
                e.target.value = '';
              }}
            />
            <Button variant="primary" size="md" disabled={linkingFolder} onClick={() => void handleLinkFolder()}>
              <FolderOpen className="h-4 w-4" />
              {linkingFolder ? 'Scanning Folder...' : linkedFolders.length > 0 ? '+ Add Another Folder' : 'Link Music Folder'}
            </Button>
            <Button variant="secondary" size="md" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Upload Audio
            </Button>
          </div>
        </div>

        {needsFolderReconnect && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-4 py-2.5 text-xs">
            <span className="text-[var(--text-primary)]">
              Saved music folder handle(s) found from your last visit. Reconnect with one click to browse and play directly from disk.
            </span>
            <Button
              size="xs"
              variant="primary"
              onClick={() => {
                void reconnectSavedFolders().then((res) => {
                  if (res.reconnected > 0) {
                    pushToast({
                      kind: 'success',
                      title: `Reconnected ${res.reconnected} folder(s)`,
                      description: `${res.trackCount.toLocaleString()} songs ready to play.`,
                    });
                  }
                });
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reconnect Folders
            </Button>
          </div>
        )}

        {linkedFolders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {linkedFolders.map((fld) => (
              <div
                key={fld.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs"
              >
                <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="font-medium">{fld.name}</span>
                <Badge>{fld.trackCount.toLocaleString()} songs</Badge>
                <button
                  type="button"
                  aria-label={`Unlink folder ${fld.name}`}
                  onClick={() => void unlinkFolder(fld.id)}
                  className="ml-1 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Drag and drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleUpload(e.dataTransfer.files);
          }}
          className={cn(
            'rounded-lg border border-dashed p-6 text-center text-xs transition-colors',
            dragOver
              ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text-primary)]'
              : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
          )}
        >
          Drag &amp; drop MP3, WAV, AAC, M4A, OGG, FLAC, Opus, or WebM Audio files here — or add multiple local folders above (Music, Downloads, Albums) to build one unified player library. Browsers prevent silent full-system scanning for security.
        </div>

        {/* Filter & Playlist bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, album..."
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-8 text-xs"
            />
          </div>
          <Button variant={filterFav ? 'primary' : 'secondary'} onClick={() => setFilterFav((v) => !v)}>
            <Heart className="h-3.5 w-3.5" /> Favorites
          </Button>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
          >
            <option value="order">Manual Order</option>
            <option value="name">Sort by Name</option>
            <option value="date">Newest First</option>
            <option value="duration">Longest Duration</option>
          </select>
        </div>

        {/* Playlists row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActivePlaylistId(null);
              setSourceFilter('all');
            }}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
              !activePlaylistId && sourceFilter === 'all' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
            )}
          >
            All Tracks ({tracks.length.toLocaleString()})
          </button>
          {localCount > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSourceFilter('folder');
                  setVisibleLimit(100);
                }}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
                  sourceFilter === 'folder' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                )}
              >
                From Folder ({localCount.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceFilter('uploaded');
                  setVisibleLimit(100);
                }}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium cursor-pointer',
                  sourceFilter === 'uploaded' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                )}
              >
                Saved in App ({(tracks.length - localCount).toLocaleString()})
              </button>
            </>
          )}
          {playlists.map((pl) => (
            <div key={pl.id} className="inline-flex items-center rounded-full bg-[var(--bg-elevated)]">
              <button
                type="button"
                onClick={() => setActivePlaylistId(pl.id)}
                className={cn(
                  'rounded-l-full px-3 py-1 text-xs font-medium cursor-pointer',
                  activePlaylistId === pl.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]',
                )}
              >
                {pl.name} ({pl.trackIds.length})
              </button>
              <button
                type="button"
                aria-label={`Delete playlist ${pl.name}`}
                onClick={() => void deletePlaylist(pl.id)}
                className="pr-2.5 pl-1 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
          <form
            className="inline-flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!playlistName.trim()) return;
              void createPlaylist(playlistName.trim());
              setPlaylistName('');
            }}
          >
            <input
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="New playlist..."
              className="h-7 w-32 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 text-xs"
            />
            <Button type="submit" size="xs">
              <Plus className="h-3 w-3" /> Add
            </Button>
          </form>
        </div>

        {/* Track list */}
        <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="px-3 py-2.5">Track</th>
                <th className="px-3 py-2.5 hidden sm:table-cell">Artist</th>
                <th className="px-3 py-2.5">Format</th>
                <th className="px-3 py-2.5">Duration</th>
                <th className="px-3 py-2.5 hidden md:table-cell">Size</th>
                <th className="px-3 py-2.5 hidden lg:table-cell">Added</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {displayed.map((t) => (
                <tr key={t.id} className={cn(t.id === activeTrackId && 'bg-[var(--accent)]/8')}>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Music className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                          <span>{t.metadata.displayTitle}</span>
                          {t.isDemo && <Badge>Synthetic Demo</Badge>}
                          {t.isLocalRef && <Badge variant="accent">Disk</Badge>}
                        </div>
                        <div className="truncate text-[10px] text-[var(--text-muted)]">
                          {t.relativePath || t.metadata.originalFilename}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 hidden sm:table-cell text-[var(--text-secondary)]">
                    {t.metadata.artist || '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">{t.metadata.format}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    {t.metadata.durationSec > 0 ? formatTime(t.metadata.durationSec) : '—'}
                  </td>
                  <td className="px-3 py-2.5 hidden md:table-cell font-mono text-[11px]">
                    {t.metadata.sizeBytes > 0 ? formatBytes(t.metadata.sizeBytes) : 'Stream'}
                  </td>
                  <td className="px-3 py-2.5 hidden lg:table-cell text-[var(--text-muted)]">{formatDate(t.dateAdded)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <IconButton
                        label="Open in Studio"
                        onClick={() => {
                          void selectTrack(t.id, true);
                          updateProject((p) => ({ ...p, trackId: t.id }));
                          navigate('/studio');
                        }}
                      >
                        <Play className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton
                        label="Rename track"
                        onClick={() => {
                          const next = window.prompt('Rename track display title:', t.metadata.displayTitle);
                          if (next && next.trim()) {
                            void updateTrackMetadata(t.id, { name: next.trim(), displayTitle: next.trim() });
                          }
                        }}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton label="Favorite" active={t.favorite} onClick={() => void toggleFavoriteTrack(t.id)}>
                        <Heart className="h-3.5 w-3.5" fill={t.favorite ? 'currentColor' : 'none'} />
                      </IconButton>
                      {activePlaylist && (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => void toggleTrackInPlaylist(activePlaylist.id, t.id)}
                        >
                          {activePlaylist.trackIds.includes(t.id) ? 'Remove' : 'Add'}
                        </Button>
                      )}
                      {!t.isLocalRef && (
                        <IconButton label="Duplicate entry" onClick={() => void duplicateTrackEntry(t.id)}>
                          <Copy className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                      <IconButton label={t.isLocalRef ? 'Remove from list' : 'Delete track'} disabled={Boolean(t.isDemo)} onClick={() => void removeTrack(t.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
              {displayed.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[var(--text-muted)]">
                    No matching tracks found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {visible.length > visibleLimit && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={() => setVisibleLimit((n) => n + 150)}>
              Show more ({(visible.length - visibleLimit).toLocaleString()} remaining)
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
