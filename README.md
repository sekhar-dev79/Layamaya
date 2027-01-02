# Layamaya

A local-first, privacy-focused, browser-based **Music Visualization & Video Creation Studio** built with React, TypeScript (strict mode), Vite, Tailwind CSS v4, Zustand, Dexie.js (IndexedDB), Web Audio API, Canvas 2D, Three.js (lazy-loaded WebGL), WebCodecs, MediaRecorder, and optional lazy-loaded FFmpeg.wasm.

All application branding is centralized in [src/config/app.ts](src/config/app.ts) so **Layamaya** can be rebranded from a single file.

## Features

- **100% Local-First & Private + Zero-Copy Music Folder Player**: Link an entire local music folder (thousands of songs via File System Access API on Chrome/Edge over `localhost`/HTTPS with 1-click reconnect, or `<input webkitdirectory>` fallback on Firefox/Android/LAN) to stream, search, favorite, play, visualize, and export directly from disk without copying gigabytes into browser storage. Individual uploaded tracks, images, videos, fonts, projects, and rendered exports remain local inside IndexedDB.
- **Professional Studio Workspace**: Collapsible & resizable multi-panel desktop editor with top toolbar, 10-tab tool rail, active **Template → Style → Theme** recipe bar, aspect-accurate interactive preview canvas (click-to-inspect, drag-to-move, corner & edge resize handles, rotation knob, right-click context menu, **drag-and-drop for styles, templates, themes, backgrounds, shapes, text, images, audio & OS media files**, snap, grid, safe-area guides, zoom, fullscreen), drag-to-reorder Layers panel, context-sensitive property inspector, 5-band Web Audio EQ & loudness normalizer, and bottom waveform timeline. Responsive mobile layout includes a 1-tap aspect ratio selector, bottom navigation, and full-width bottom sheet.
- **35 Audio Tools (`/tools`)**: Every tool runs on the device, works on its own, and shares one workspace with a zoomable waveform, comparison with the original, presets, and saving as MP3, WAV, M4A, FLAC, OGG or Opus (as far as the browser can write them). Groups: **Cut & Clean** (cut and trim, split into parts, silence remover, ringtone and loop, noise reducer, click and clip repair), **Vocals** (karaoke maker, AI stem mixer, pitch correction, voice changer, pitch and tempo), **Effects** (slowed and reverb, 8D and 16D, reverb spaces, FX rack), **Mix & Master** (mixer, merge, voice over music, EQ and master, compressor and gate, loudness for streaming, stereo and phase, boost and reverse), **Convert** (compress and convert, batch converter, video to audio, song info and cover), **Analyze** (tempo, key and loudness, chord finder, melody to MIDI, spectrogram) and **Record & Practice** (voice recorder, tuner, metronome, tones and drone).
- **Full-Band Beat & FFT Analysis Engine**: Singleton `AudioContext` (lazy gesture resume), stereo L/R splitters, pure TypeScript radix-2 Cooley-Tukey FFT with Hann windowing, 7 Nyquist-aware frequency bands (20 Hz–20 kHz), full-band micro-beat + major-beat onset detection, estimated BPM tracking, frame-rate-independent reactivity, and deterministic offline PCM analysis for exports.
- **150 Distinct Visualization Plugins & Multi-Visualizer Combos**: Stack multiple styles on one canvas with blend modes, auto-arrange (`Stack` / `Split` / `Rows`), and 12 one-click combo presets — including beat-physics visualizers (*Bouncing Beat Ball on Floor*, *Stereo Beat Balls*, *Beat Pendulum Cradle*, *Heartbeat ECG Pulse*, *Beat Pad Controller*, etc.), **9 Lissajous & stereo vectorscope styles**, 6 dim-to-bright color-light visualizers, and **16 lazy-loaded Three.js 3D WebGL** visualizers with beat-reactive emissive lighting.
- **Themes, Colors, Backgrounds, Artwork, Multilingual Text & Lyrics**: 16 app themes (10 dark, 6 light), 72 visualization themes, 70 templates (with independent Keep Style / Keep Theme toggles), 58 backgrounds (dark and light, with automatic light/dark polarity adaptation for text & glows), custom gradient editor, masked audio-reactive images, Unicode/Indic typography + custom font upload, synchronized LRC/SRT lyrics, keyframe animation, and post-processing effects.
- **Real Video Export up to 4K**:
  - **Preferred**: Offline frame-by-frame WebCodecs (`mp4-muxer` / `webm-muxer`) with serialized File System Access API disk streaming for QHD/4K and tight frame-queue backpressure.
  - **Fallback**: Real-time `MediaRecorder` with automatic EBML WebM & MP4 `mvhd`/`tkhd` duration patching, stereo analysers, Wake Lock, and 1-click lossless FFmpeg.wasm faststart remux for phone galleries.
  - **Optional Conversion**: Lazy-loaded FFmpeg.wasm for MOV and animated GIF (clearly labeled silent).
  - **Still pictures**: PNG, JPEG, and WebP of the moment you paused at, at exact output resolution.
- **Quick search**: `Ctrl/Cmd+K` finds every page, tool, style, template, color theme, song and project.
- **Projects, Portable ZIP & Sharing**: Autosave (also when the tab is hidden or closed, with a clear message if the browser is out of space), undo/redo with slider coalescing, lightweight JSON and safe `.vstudio.zip` portable package import/export, Zod schema validation, and Web Share API integration with platform caption/upload guides.
- **PWA & Offline Shell**: Web app manifest, SVG icons, and service worker caching the static app shell.

## Quick Start

```bash
npm install
npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server (COOP/COEP headers enabled for optional FFmpeg MT) |
| `npm run typecheck` | Run strict TypeScript checking across app & config files |
| `npm run lint` | Run ESLint across the repository |
| `npm run test` | Run Vitest unit & integration tests |
| `npm run build` | Type-check and build production bundle to `dist/` |
| `npm run preview` | Preview the production build locally on port 4173 |
| `npm run test:e2e` | Run Playwright end-to-end verification tests |

## Deployment (Vercel)

[vercel.json](vercel.json) is preconfigured for static SPA deployment with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` headers.

### Site settings

Set these as environment variables in Vercel, then deploy again:

| Name | Meaning |
| --- | --- |
| `VITE_CONTACT_EMAIL` | Public address for feedback. Until it is set, the feedback page links and the contact section stay hidden. |
| `VITE_SITE_URL` | Full address of the site, used in link previews and the sitemap. Only needed outside Vercel, which provides its production domain by itself. |

Each public page has its own address, title and description in `src/config/pages.ts`. The build writes one HTML file per page, `sitemap.xml` and `robots.txt`. Old `/#/...` links still lead to the right page. The link preview picture is `public/preview.jpg` (1200x630).

## Documentation

- [docs/architecture.md](docs/architecture.md)
- [docs/audio-engine.md](docs/audio-engine.md)
- [docs/visualization-engine.md](docs/visualization-engine.md) — includes plugin authoring guide
- [docs/export-engine.md](docs/export-engine.md) — includes export troubleshooting
- [docs/browser-compatibility.md](docs/browser-compatibility.md)
- [docs/development.md](docs/development.md)
- [docs/features-checklist.md](docs/features-checklist.md)
