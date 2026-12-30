import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, Clapperboard, Copy, EllipsisVertical, FolderOpen, HardDrive, Heart, Music, Pencil, Play, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { formatBytes, formatTime } from '@/utils/format';
import { ConfirmButton, EmptyState, FilterRow, Page, SearchField, StickyBar } from '@/components/common/Page';
import { Badge, Button, IconButton, cn } from '@/components/common/ui';

const MENU_ITEM = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 outline-none select-none data-[highlighted]:bg-[var(--bg-hover)]';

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
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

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
    if (res.added.length > 0) pushToast({ kind: 'success', title: res.added.length === 1 ? 'Song added' : `${res.added.length} songs added` });
    res.warnings.forEach((w) => pushToast({ kind: 'warning', title: 'Good to know', description: w }));
    res.errors.forEach((err) => pushToast({ kind: 'error', title: 'This song could not be added', description: err }));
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
        title: `Connected ${res.folder.name}`,
        description: `${res.addedCount.toLocaleString()} songs, played straight from your folder.`,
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
        title: `Opened ${res.folder.name}`,
        description: `${res.addedCount.toLocaleString()} songs, played straight from your folder.`,
      });
    }
  };

  // Files can be dropped anywhere on the page
  const uploadRef = useRef(handleUpload);
  uploadRef.current = handleUpload;
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      void uploadRef.current(e.dataTransfer.files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const removingTrack = tracks.find((t) => t.id === removing);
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

  const source = activePlaylistId ?? sourceFilter;
  const sources = [
    { id: 'all', label: 'All songs', count: tracks.length },
    ...(localCount > 0
      ? [
          { id: 'folder', label: 'From my folders', count: localCount },
          { id: 'uploaded', label: 'Saved in the app', count: tracks.length - localCount },
        ]
      : []),
    ...playlists.map((pl) => ({ id: pl.id, label: pl.name, count: pl.trackIds.length })),
  ];

  return (
    <Page
      title="Songs"
      intro="Add songs one by one, or connect your music folder and play straight from it. Nothing is uploaded."
      actions={
        <>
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
          <Button variant="outline" size="lg" disabled={linkingFolder} onClick={() => void handleLinkFolder()}>
            <FolderOpen className="h-4 w-4" />
            {linkingFolder ? 'Reading folder…' : linkedFolders.length > 0 ? 'Connect another folder' : 'Connect a folder'}
          </Button>
          <Button variant="primary" size="lg" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" /> Add songs
          </Button>
        </>
      }
    >
        {needsFolderReconnect && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-4 py-3 text-sm">
            <span className="text-[var(--text-primary)]">
              Your music folder from last time is ready. Your browser asks once more before the app may read it.
            </span>
            <Button
              size="xs"
              variant="primary"
              onClick={() => {
                void reconnectSavedFolders().then((res) => {
                  if (res.reconnected > 0) {
                    pushToast({
                      kind: 'success',
                      title: 'Your music folder is connected again',
                      description: `${res.trackCount.toLocaleString()} songs ready to play.`,
                    });
                  }
                });
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Connect again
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

        <StickyBar>
          <div className="flex flex-wrap items-center gap-2">
            <SearchField value={search} onChange={setSearch} placeholder="Search by title, artist or album" className="flex-1 basis-60" />
            <Button variant={filterFav ? 'primary' : 'outline'} aria-pressed={filterFav} className="h-11 px-3.5 text-[13px]" onClick={() => setFilterFav((v) => !v)}>
              <Heart className="h-4 w-4" /> Favorites
            </Button>
            <select
              aria-label="Order of songs"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[13px]"
            >
              <option value="order">As added</option>
              <option value="name">By name</option>
              <option value="date">Newest first</option>
              <option value="duration">Longest first</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterRow
              label="Which songs"
              choices={sources}
              value={source}
              onChange={(id) => {
                const isSource = id === 'all' || id === 'folder' || id === 'uploaded';
                setSourceFilter(isSource ? id : 'all');
                setActivePlaylistId(isSource ? null : id);
                setVisibleLimit(100);
              }}
            />
            {activePlaylist && (
              <ConfirmButton
                variant="ghost"
                confirmLabel="Delete this playlist"
                onConfirm={() => {
                  void deletePlaylist(activePlaylist.id);
                  setActivePlaylistId(null);
                }}
              >
                Delete playlist
              </ConfirmButton>
            )}
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!playlistName.trim()) return;
                void createPlaylist(playlistName.trim());
                setPlaylistName('');
              }}
            >
              <input
                type="text"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                aria-label="Name for a new playlist"
                placeholder="New playlist"
                className="h-9 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[13px]"
              />
              {playlistName.trim() && <Button type="submit" className="h-9">Add</Button>}
            </form>
          </div>
        </StickyBar>

        {displayed.length === 0 ? (
          <EmptyState icon={<Music />} title="No songs here">
            {search ? 'Try a shorter word, or look in another list.' : 'Drop audio files anywhere on this page to add them.'}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {displayed.map((t) => {
              const active = t.id === activeTrackId;
              return (
                <li key={t.id} className={cn('group flex items-center gap-3 px-2 py-1.5 sm:px-3', active && 'bg-[var(--accent)]/10')}>
                  <IconButton label={`Play ${t.metadata.displayTitle}`} size="md" className={cn('h-10 w-10 bg-[var(--bg-elevated)]', active && 'text-[var(--accent)]')} onClick={() => void selectTrack(t.id, true)}>
                    <Play className="h-4 w-4" fill="currentColor" />
                  </IconButton>
                  <div className="min-w-0 flex-1 py-1">
                    {renaming === t.id ? (
                      <input
                        autoFocus
                        type="text"
                        aria-label="Song title"
                        defaultValue={t.metadata.displayTitle}
                        onBlur={(e) => {
                          const next = e.target.value.trim();
                          if (next && next !== t.metadata.displayTitle) void updateTrackMetadata(t.id, { name: next, displayTitle: next });
                          setRenaming(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                          if (e.key === 'Escape') {
                            e.currentTarget.value = t.metadata.displayTitle;
                            e.currentTarget.blur();
                          }
                        }}
                        className="h-9 w-full max-w-sm rounded-md border border-[var(--accent)] bg-[var(--bg-input)] px-2 text-sm"
                      />
                    ) : (
                      <div className="truncate text-sm font-medium">{t.metadata.displayTitle}</div>
                    )}
                    <div className="truncate text-[13px] text-[var(--text-secondary)]">
                      {t.isDemo ? 'Demo song' : t.metadata.artist || t.relativePath || t.metadata.originalFilename}
                    </div>
                  </div>
                  <div className="hidden w-20 shrink-0 text-[13px] text-[var(--text-muted)] md:block">{t.metadata.format}</div>
                  <div className="hidden w-20 shrink-0 text-right text-[13px] text-[var(--text-muted)] tabular-nums lg:block">{t.metadata.sizeBytes > 0 ? formatBytes(t.metadata.sizeBytes) : ''}</div>
                  <div className="shrink-0 text-right text-[13px] text-[var(--text-secondary)] tabular-nums sm:w-14">{t.metadata.durationSec > 0 ? formatTime(t.metadata.durationSec) : ''}</div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      className="max-md:hidden"
                      onClick={() => {
                        void selectTrack(t.id, true);
                        updateProject((p) => ({ ...p, trackId: t.id }));
                        navigate('/studio');
                      }}
                    >
                      Make a video
                    </Button>
                    <IconButton label={t.favorite ? 'Remove from favorites' : 'Add to favorites'} active={t.favorite} size="md" className="max-sm:hidden" onClick={() => void toggleFavoriteTrack(t.id)}>
                      <Heart className="h-4 w-4" fill={t.favorite ? 'currentColor' : 'none'} />
                    </IconButton>
                    <Menu.Root>
                      <Menu.Trigger asChild>
                        <button type="button" aria-label={`More for ${t.metadata.displayTitle}`} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                          <EllipsisVertical className="h-4 w-4" />
                        </button>
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Content align="end" sideOffset={4} className="z-50 min-w-56 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-sm shadow-xl">
                          <Menu.Item
                            className={MENU_ITEM}
                            onSelect={() => {
                              void selectTrack(t.id, true);
                              updateProject((p) => ({ ...p, trackId: t.id }));
                              navigate('/studio');
                            }}
                          >
                            <Clapperboard className="h-4 w-4" /> Make a video
                          </Menu.Item>
                          <Menu.Item className={MENU_ITEM} onSelect={() => void toggleFavoriteTrack(t.id)}>
                            <Heart className="h-4 w-4" /> {t.favorite ? 'Remove from favorites' : 'Add to favorites'}
                          </Menu.Item>
                          <Menu.Item className={MENU_ITEM} onSelect={() => window.setTimeout(() => setRenaming(t.id), 0)}>
                            <Pencil className="h-4 w-4" /> Rename
                          </Menu.Item>
                          {!t.isLocalRef && (
                            <Menu.Item className={MENU_ITEM} onSelect={() => void duplicateTrackEntry(t.id)}>
                              <Copy className="h-4 w-4" /> Make a copy
                            </Menu.Item>
                          )}
                          {playlists.length > 0 && <Menu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />}
                          {playlists.map((pl) => (
                            <Menu.CheckboxItem key={pl.id} className={MENU_ITEM} checked={pl.trackIds.includes(t.id)} onCheckedChange={() => void toggleTrackInPlaylist(pl.id, t.id)}>
                              <span className="flex h-4 w-4 items-center justify-center">{pl.trackIds.includes(t.id) ? <Check className="h-4 w-4 text-[var(--accent)]" /> : <Plus className="h-4 w-4" />}</span>
                              <span className="truncate">{pl.name}</span>
                            </Menu.CheckboxItem>
                          ))}
                          {!t.isDemo && (
                            <>
                              <Menu.Separator className="my-1 h-px bg-[var(--border-subtle)]" />
                              <Menu.Item className={cn(MENU_ITEM, 'text-[var(--danger)]')} onSelect={() => setRemoving(t.id)}>
                                <Trash2 className="h-4 w-4" /> {t.isLocalRef ? 'Remove from list' : 'Delete song'}
                              </Menu.Item>
                            </>
                          )}
                        </Menu.Content>
                      </Menu.Portal>
                    </Menu.Root>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {visible.length > visibleLimit && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={() => setVisibleLimit((n) => n + 150)}>
              Show more, {(visible.length - visibleLimit).toLocaleString()} left
            </Button>
          </div>
        )}
      {removingTrack && (
        <Dialog.Root open onOpenChange={(open) => !open && setRemoving(null)}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60" />
            <Dialog.Content className="fixed top-1/2 left-1/2 z-[71] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl">
              <Dialog.Title className="text-base font-semibold">{removingTrack.isLocalRef ? 'Remove this song from the list?' : 'Delete this song?'}</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {removingTrack.isLocalRef
                  ? `“${removingTrack.metadata.displayTitle}” stays in your folder. Only the entry here goes away.`
                  : `“${removingTrack.metadata.displayTitle}” is removed from this browser. Projects that use it will have no sound.`}
              </Dialog.Description>
              <div className="mt-5 flex justify-end gap-2">
                <Button size="lg" variant="ghost" onClick={() => setRemoving(null)}>Keep it</Button>
                <Button
                  size="lg"
                  variant="danger"
                  onClick={() => {
                    void removeTrack(removingTrack.id);
                    setRemoving(null);
                  }}
                >
                  {removingTrack.isLocalRef ? 'Remove' : 'Delete song'}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </Page>
  );
}
