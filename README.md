# Layamaya

A local-first, privacy-focused, browser-based **Music Visualization & Video Creation Studio** built with React, TypeScript (strict mode), Vite, Tailwind CSS v4, Zustand, Dexie.js (IndexedDB), Web Audio API, Canvas 2D, Three.js (lazy-loaded WebGL), WebCodecs, MediaRecorder, and optional lazy-loaded FFmpeg.wasm.

All application branding is centralized in [src/config/app.ts](src/config/app.ts) so **Layamaya** can be rebranded from a single file.

## Features

- **100% Local-First & Private + Zero-Copy Music Folder Player**: Link an entire local music folder (thousands of songs via File System Access API on Chrome/Edge over `localhost`/HTTPS with 1-click reconnect, or `<input webkitdirectory>` fallback on Firefox/Android/LAN) to stream, search, favorite, play, visualize, and export directly from disk without copying gigabytes into browser storage. Individual uploaded tracks, images, videos, fonts, projects, and rendered exports remain local inside IndexedDB.
- **Professional Studio Workspace**: Collapsible & resizable multi-panel desktop editor with top toolbar, 10-tab tool rail, active **Template → Style → Theme** recipe bar, aspect-accurate interactive preview canvas (click-to-inspect, drag-to-move, corner & edge resize handles, rotation knob, right-click context menu, **drag-and-drop for styles, templates, themes, backgrounds, shapes, text, images, audio & OS media files**, snap, grid, safe-area guides, zoom, fullscreen), drag-to-reorder Layers panel, context-sensitive property inspector, 5-band Web Audio EQ & loudness normalizer, and bottom waveform timeline. Responsive mobile layout includes a 1-tap aspect ratio selector, bottom navigation, and full-width bottom sheet.
- **All-Rounder Audio Tools Suite (`/tools`)**: 18 local-first audio editing, DSP, analysis & conversion tools featured directly on the Home page — **Visual Cut & Trim** (draggable vertical cut lines + Keep or Cut Out Middle), **Pro Karaoke Maker** (2048-pt STFT azimuth masking + bass keep + mono formant fallback + stereo profile badge), **8D / 16D HRTF Spatial Audio** (true 3D binaural head orbit + rear pinna darkening + live radar), **10-Band Graphic EQ & Mastering** (live frequency curve + limiter), **STFT Noise Reducer** (waveform noise sample profiling + hum notch + de-esser), **Pitch & Tempo Shift** (independent WSOLA time-stretching), **4-Band Stem Splitter** (phase-coherent LR4 crossovers), **Creative FX Rack** (delay, chorus, bitcrusher lo-fi, radio, underwater, tremolo), **Auto Silence Remover** (red waveform gap highlights), **BPM, Key & Loudness Meter** (chromagram key + correlation), **Ringtone & Seamless Loop Maker**, **Slowed + Reverb / Nightcore**, **Boost, Normalize & Reverse**, **Audio Mixer (2–6 tracks with mini waveforms)**, **Merge / Join**, **Video to Audio** (FFmpeg), **Compress & Convert**, and **Stereo & Phase Studio** — with live source listening, **A/B Original vs Processed compare**, and 1-click **Visualize in Studio**.
- **Full-Band Beat & FFT Analysis Engine**: Singleton `AudioContext` (lazy gesture resume), stereo L/R splitters, pure TypeScript radix-2 Cooley-Tukey FFT with Hann windowing, 7 Nyquist-aware frequency bands (20 Hz–20 kHz), full-band micro-beat + major-beat onset detection, estimated BPM tracking, frame-rate-independent reactivity, and deterministic offline PCM analysis for exports.
- **136 Distinct Visualization Plugins & Multi-Visualizer Combos**: Stack multiple styles on one canvas with blend modes, auto-arrange (`Stack` / `Split` / `Rows`), and 8 one-click combo presets — including beat-physics visualizers (*Bouncing Beat Ball on Floor*, *Stereo Beat Balls*, *Beat Pendulum Cradle*, *Heartbeat ECG Pulse*, *Beat Pad Controller*, etc.), **9 Lissajous & stereo vectorscope styles**, 6 dim-to-bright color-light visualizers, and **16 lazy-loaded Three.js 3D WebGL** visualizers with beat-reactive emissive lighting.
- **Themes, Colors, Backgrounds, Artwork, Multilingual Text & Lyrics**: 13 app UI themes (including 6 signature **Layamaya** dark & light themes), 52 visualization themes, 42 curated templates (with independent Keep Style / Keep Theme toggles), 48 background modes (including 12 unique dark + 12 unique light social-media backgrounds with automatic light/dark polarity adaptation for text & glows), custom gradient editor, masked audio-reactive images, Unicode/Indic typography + custom font upload, synchronized LRC/SRT lyrics, keyframe animation, and post-processing effects.
- **Real Video Export up to 4K**:
  - **Preferred**: Offline frame-by-frame WebCodecs (`mp4-muxer` / `webm-muxer`) with serialized File System Access API disk streaming for QHD/4K and tight frame-queue backpressure.
  - **Fallback**: Real-time `MediaRecorder` with automatic EBML WebM & MP4 `mvhd`/`tkhd` duration patching, stereo analysers, Wake Lock, and 1-click lossless FFmpeg.wasm faststart remux for phone galleries.
  - **Optional Conversion**: Lazy-loaded FFmpeg.wasm for MOV and animated GIF (clearly labeled silent).
  - **Snapshots**: PNG, JPEG, and WebP at exact output resolution.
- **Projects, Portable ZIP & Sharing**: Autosave, undo/redo with slider coalescing, lightweight JSON and safe `.vstudio.zip` portable package import/export, Zod schema validation, and Web Share API integration with platform caption/upload guides.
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

## Documentation

- [docs/architecture.md](docs/architecture.md)
- [docs/audio-engine.md](docs/audio-engine.md)
- [docs/visualization-engine.md](docs/visualization-engine.md) — includes plugin authoring guide
- [docs/export-engine.md](docs/export-engine.md) — includes export troubleshooting
- [docs/browser-compatibility.md](docs/browser-compatibility.md)
- [docs/development.md](docs/development.md)
- [docs/features-checklist.md](docs/features-checklist.md)
