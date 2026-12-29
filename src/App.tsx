import { useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { TopToolbar } from '@/components/layout/TopToolbar';
import { KeyboardShortcutsDialog } from '@/components/layout/KeyboardShortcutsDialog';
import { MiniPlayerBar } from '@/components/audio/MiniPlayerBar';
import { BottomNav } from '@/components/layout/BottomNav';
import { ToastContainer } from '@/components/common/ToastContainer';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { HomePage } from '@/pages/HomePage';
import { StudioPage } from '@/pages/StudioPage';
import { AudioLibraryPage } from '@/pages/AudioLibraryPage';
import { AudioToolsPage } from '@/pages/AudioToolsPage';
import { GalleryPage } from '@/pages/GalleryPage';
import { TemplatesPage } from '@/pages/TemplatesPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { PresetsPage } from '@/pages/PresetsPage';
import { ExportHistoryPage } from '@/pages/ExportHistoryPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { HelpPage } from '@/pages/HelpPage';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { audioEngine } from '@/engines/audio/audioEngine';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import {
  playNextTrack,
  registerMediaSessionHandlers,
  updateMediaSessionMetadata,
} from '@/engines/playback/playerQueue';

function AppShell() {
  const location = useLocation();
  const isStudio = location.pathname === '/studio' || location.pathname === '/editor';
  const tool = new URLSearchParams(location.search).get('tool');
  // The stem mixer has its own transport, so the song player steps aside
  const isStemMixer = location.pathname === '/tools' && (tool === 'vocal-eq' || tool === 'stem-splitter');
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const hydrateLibrary = useLibraryStore((s) => s.hydrate);
  const hydrateProjects = useProjectStore((s) => s.hydrate);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const tracks = useLibraryStore((s) => s.tracks);
  const autosaveSec = useSettingsStore((s) => s.settings.autosaveIntervalSec);
  const fftSize = useSettingsStore((s) => s.settings.fftSize);
  const dirty = useProjectStore((s) => s.dirty);
  const saveCurrentProject = useProjectStore((s) => s.saveCurrentProject);
  const setPlaybackTelemetry = useEditorStore((s) => s.setPlaybackTelemetry);

  // Initial local-first hydration
  useEffect(() => {
    let active = true;
    const init = async () => {
      await hydrateSettings();
      const firstTrack = await hydrateLibrary();
      if (!active) return;
      await hydrateProjects(firstTrack.id, firstTrack.metadata.displayTitle);
      const restoredTrackId = useProjectStore.getState().project.trackId;
      if (restoredTrackId && restoredTrackId !== firstTrack.id) {
        await useLibraryStore.getState().selectTrack(restoredTrackId, false);
      }
      audioEngine.setFftSize(useSettingsStore.getState().settings.fftSize);
      playbackEngine.setVolume(useSettingsStore.getState().settings.defaultVolume);
    };
    void init();
    return () => {
      active = false;
    };
  }, [hydrateSettings, hydrateLibrary, hydrateProjects]);

  useEffect(() => {
    audioEngine.setFftSize(fftSize);
  }, [fftSize]);

  // Keep true music-player auto-advance + OS Media Session lock-screen/headset controls wired
  useEffect(() => {
    registerMediaSessionHandlers();
    playbackEngine.setOnTrackEnded(() => {
      void playNextTrack(true, true);
    });
    return () => playbackEngine.setOnTrackEnded(null);
  }, []);

  useEffect(() => {
    const active = tracks.find((t) => t.id === activeTrackId);
    updateMediaSessionMetadata(active);
  }, [activeTrackId, tracks]);

  // Low-frequency telemetry sync (never 60 FPS!)
  useEffect(() => {
    let last = 0;
    return playbackEngine.subscribe((snap) => {
      const now = performance.now();
      if (now - last > 350 || !snap.isPlaying) {
        last = now;
        setPlaybackTelemetry({
          currentTime: snap.currentTime,
          duration: snap.duration,
          isPlaying: snap.isPlaying,
        });
      }
    });
  }, [setPlaybackTelemetry]);

  // Periodic autosave to IndexedDB
  useEffect(() => {
    if (!dirty || autosaveSec <= 0) return;
    const timer = window.setTimeout(() => {
      void saveCurrentProject();
    }, autosaveSec * 1000);
    return () => window.clearTimeout(timer);
  }, [dirty, autosaveSec, saveCurrentProject]);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      <TopToolbar />
      <ErrorBoundary fallbackTitle="Workspace error">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/library" element={<AudioLibraryPage />} />
          <Route path="/tools" element={<AudioToolsPage />} />
          <Route path="/gallery" element={<GalleryPage />} />
          <Route path="/templates" element={<TemplatesPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/presets" element={<PresetsPage />} />
          <Route path="/exports" element={<ExportHistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="*" element={<StudioPage />} />
        </Routes>
      </ErrorBoundary>
      {!isStudio && !isStemMixer && <MiniPlayerBar />}
      {!isStudio && <BottomNav />}
      <KeyboardShortcutsDialog />
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <RadixTooltip.Provider>
      <HashRouter>
        <AppShell />
      </HashRouter>
    </RadixTooltip.Provider>
  );
}
