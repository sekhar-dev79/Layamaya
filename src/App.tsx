import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { Loader2 } from 'lucide-react';
import { TopToolbar } from '@/components/layout/TopToolbar';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { KeyboardShortcutsDialog } from '@/components/layout/KeyboardShortcutsDialog';
import { MiniPlayerBar } from '@/components/audio/MiniPlayerBar';
import { BottomNav } from '@/components/layout/BottomNav';
import { ToastContainer } from '@/components/common/ToastContainer';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { fullTitle, pageInfo } from '@/config/pages';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useLibraryStore } from '@/stores/useLibraryStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useAutosave } from '@/hooks/useAutosave';
import { audioEngine } from '@/engines/audio/audioEngine';
import { playbackEngine } from '@/engines/playback/playbackEngine';
import {
  playNextTrack,
  registerMediaSessionHandlers,
  updateMediaSessionMetadata,
} from '@/engines/playback/playerQueue';

// Every screen is its own file, so the first one opens fast
const pages = {
  HomePage: () => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })),
  StudioPage: () => import('@/pages/StudioPage').then((m) => ({ default: m.StudioPage })),
  AudioLibraryPage: () => import('@/pages/AudioLibraryPage').then((m) => ({ default: m.AudioLibraryPage })),
  AudioToolsPage: () => import('@/pages/AudioToolsPage').then((m) => ({ default: m.AudioToolsPage })),
  GalleryPage: () => import('@/pages/GalleryPage').then((m) => ({ default: m.GalleryPage })),
  TemplatesPage: () => import('@/pages/TemplatesPage').then((m) => ({ default: m.TemplatesPage })),
  ProjectsPage: () => import('@/pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
  PresetsPage: () => import('@/pages/PresetsPage').then((m) => ({ default: m.PresetsPage })),
  ExportHistoryPage: () => import('@/pages/ExportHistoryPage').then((m) => ({ default: m.ExportHistoryPage })),
  SettingsPage: () => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
  HelpPage: () => import('@/pages/HelpPage').then((m) => ({ default: m.HelpPage })),
  FeedbackPage: () => import('@/pages/FeedbackPage').then((m) => ({ default: m.FeedbackPage })),
  PrivacyPage: () => import('@/pages/legal').then((m) => ({ default: m.PrivacyPage })),
  TermsPage: () => import('@/pages/legal').then((m) => ({ default: m.TermsPage })),
  CreditsPage: () => import('@/pages/legal').then((m) => ({ default: m.CreditsPage })),
  NotFoundPage: () => import('@/pages/legal').then((m) => ({ default: m.NotFoundPage })),
};
const HomePage = lazy(pages.HomePage);
const StudioPage = lazy(pages.StudioPage);
const AudioLibraryPage = lazy(pages.AudioLibraryPage);
const AudioToolsPage = lazy(pages.AudioToolsPage);
const GalleryPage = lazy(pages.GalleryPage);
const TemplatesPage = lazy(pages.TemplatesPage);
const ProjectsPage = lazy(pages.ProjectsPage);
const PresetsPage = lazy(pages.PresetsPage);
const ExportHistoryPage = lazy(pages.ExportHistoryPage);
const SettingsPage = lazy(pages.SettingsPage);
const HelpPage = lazy(pages.HelpPage);
const FeedbackPage = lazy(pages.FeedbackPage);
const PrivacyPage = lazy(pages.PrivacyPage);
const TermsPage = lazy(pages.TermsPage);
const CreditsPage = lazy(pages.CreditsPage);
const NotFoundPage = lazy(pages.NotFoundPage);

/** Fetches the other screens once the app is idle: they open at once and also work offline. */
function usePagePreload() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Object.values(pages).reduce<Promise<unknown>>((before, load) => before.then(load).catch(() => {}), Promise.resolve());
    }, 4000);
    return () => window.clearTimeout(timer);
  }, []);
}

/** Keeps the tab title and the description in step with the open page. */
function usePageMeta(path: string) {
  useEffect(() => {
    const page = pageInfo(path);
    document.title = fullTitle(page);
    document.querySelector('meta[name="description"]')?.setAttribute('content', page.description);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = new URL(page.path, canonical.href).href;
  }, [path]);
}

function AppShell() {
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const isStudio = path === '/studio';
  // Tools have their own players, so the song player stays only while it is playing
  const songPlaying = useEditorStore((s) => s.isPlaying);
  const inTool = path.startsWith('/tools/');
  usePagePreload();
  usePageMeta(path);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const hydrateLibrary = useLibraryStore((s) => s.hydrate);
  const hydrateProjects = useProjectStore((s) => s.hydrate);
  const activeTrackId = useLibraryStore((s) => s.activeTrackId);
  const tracks = useLibraryStore((s) => s.tracks);
  const autosaveSec = useSettingsStore((s) => s.settings.autosaveIntervalSec);
  const fftSize = useSettingsStore((s) => s.settings.fftSize);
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

  useAutosave(autosaveSec);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      <TopToolbar />
      <ErrorBoundary fallbackTitle="This screen ran into a problem" resetKey={location.key}>
        <Suspense fallback={<div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading"><Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" /></div>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/library" element={<AudioLibraryPage />} />
          <Route path="/tools" element={<AudioToolsPage />} />
          <Route path="/tools/:slug" element={<AudioToolsPage />} />
          <Route path="/gallery" element={<GalleryPage />} />
          <Route path="/templates" element={<TemplatesPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/presets" element={<PresetsPage />} />
          <Route path="/exports" element={<ExportHistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/feedback" element={<FeedbackPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/credits" element={<CreditsPage />} />
          <Route path="/editor" element={<Navigate to="/studio" replace />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </ErrorBoundary>
      {!isStudio && (!inTool || songPlaying) && <MiniPlayerBar />}
      {!isStudio && <BottomNav />}
      <CommandPalette />
      <KeyboardShortcutsDialog />
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <RadixTooltip.Provider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </RadixTooltip.Provider>
  );
}
