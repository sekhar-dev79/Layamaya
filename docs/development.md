# Development & Acceptance Plan

## Phased Build Plan

| Phase | Scope | Verification Gate |
|---|---|---|
| 1. Foundation | Vite + React + TS strict + Tailwind v4 + UI primitives + router + centralized config + capability detection + Dexie DB + stores | Typecheck, build, app shell loads |
| 2. Audio Engine | Singleton AudioContext, upload/validation, IndexedDB persistence, track editing/playlists, demo WAV generator, playback engine, Cooley-Tukey FFT, 7-band analyzer, waveform worker, interactive timeline | Unit tests for FFT, bands, trimming, playback controls |
| 3. Core Visualizers | Plugin registry, Bar (12), Radial (12), Waveform (10) renderers + dynamic schema-driven inspector | Distinct rendering math verified, unit tests pass |
| 4. Design & Composition | Color/gradient editor, 30 viz themes + 7 app themes, backgrounds, artwork/images + masks, multilingual text, multi-layer engine, canvas drag/resize/rotate/snap, effects pipeline | Layer transforms, snapping, undo/redo tested |
| 5. Export Engine | Aspect ratios, resolution presets, WebCodecs + mp4-muxer/webm-muxer offline rendering, MediaRecorder fallback, lazy FFmpeg.wasm converter, snapshots, export dialog, Web Share | Real export validated (format, dimensions, A/V sync, duration) |
| 6. Projects, Presets & Templates | Autosave, undo/redo, project library, portable ZIP packages (safe extraction), 20 templates, preset CRUD, color palette CRUD, export history | Serialization, migration, ZIP security tested |
| 7. Advanced Visualizers | Grid/Geometric (10), Particle/Abstract (10), lazy Three.js 3D (8), Special Music (8) — completing all 70 distinct plugins | All 70 registered with unique IDs & live renderers |
| 8. Advanced Editing | Keyframe editor + easing curves, synchronized LRC/SRT lyrics, video backgrounds, custom font uploads, seeded creative randomization | Keyframe interpolation & lyrics parser tested |
| 9. Optimization & PWA | Responsive mobile sheets/nav, adaptive preview quality, frame rate monitoring, manifest, service worker, offline shell | Mobile/desktop responsive audit, zero overflow |
| 10. Production Readiness | Vitest + RTL + Playwright E2E, accessibility audit, security review, full docs, Vercel deployment config, production build | Full test suite + build + browser console check |

## Measurable Acceptance Criteria

- Upload real audio files (WAV/MP3/etc.) and play/seek/pause/speed/loop accurately.
- Non-destructive track renaming persists across page reload without modifying original files.
- Real FFT frequency analysis reacts accurately to known synthetic sine waves (e.g., 100 Hz peaks Bass, 1000 Hz peaks Midrange, 10000 Hz peaks Treble) and outputs near-zero on silence.
- 50+ (target: all 70) genuinely distinct working visualization patterns with zero duplicate renderers or fake thumbnails.
- Full customization of colors, multi-stop gradients, themes, backgrounds, images/masks, multilingual text (incl. Telugu/Hindi/Tamil/Kannada/Malayalam/Devanagari), layers, blend modes, transforms, and effects.
- Non-destructive waveform trimming with exact start/end times and quick duration presets.
- Save/reopen/duplicate/export/import projects and portable ZIP packages with schema versioning.
- Real playable video export matching requested dimensions, frame rate, duration, selected audio range, and synchronized audio track (WebCodecs offline preferred, MediaRecorder fallback).
- Zero horizontal overflow on desktop and mobile viewports; accessible focus states & keyboard shortcuts.
- Zero major console errors; zero placeholder buttons or fake progress indicators.
- `tsc --noEmit`, `vitest run`, `eslint`, and `vite build` pass cleanly.
