# Architecture Overview

Visualizer Studio is a local-first, privacy-focused, browser-based music visualization and video creation studio built with React, TypeScript (strict mode), Vite, Tailwind CSS, Zustand, Dexie.js (IndexedDB), Web Audio API, Canvas 2D, Three.js (lazy-loaded WebGL), WebCodecs, MediaRecorder, and optional lazy-loaded FFmpeg.wasm.

All branding values live in [src/config/app.ts](../src/config/app.ts) so the temporary name **Visualizer Studio** can be rebranded from a single file.

## Architectural Principles

1. **Local-first & privacy-first**: Audio, images, videos, custom fonts, projects, and rendered exports remain on the user's device. No account or backend is required for core functionality.
2. **Engine / UI separation**: Audio playback, FFT analysis, rendering, layer composition, timeline trimming, keyframing, and video exporting are implemented as pure TypeScript modules under `src/engines/` with zero React dependencies.
3. **High-frequency data outside React**: `requestAnimationFrame` drives canvas rendering directly. Frequency arrays, waveform arrays, particles, and animation clocks never trigger React component re-renders.
4. **Single shared audio graph**: One singleton `AudioContext` and one `MediaElementAudioSourceNode` per `HTMLAudioElement` (tracked via `WeakMap`) feed all visualizations and layers simultaneously.
5. **Deterministic rendering**: Seeded PRNG (`mulberry32`) and time-indexed offline FFT analysis ensure identical visual results during offline video export and reproducible creative randomization.
6. **Logical coordinate space**: Layer transforms use normalized coordinates relative to the composition frame so switching between preview resolution (e.g., 720p) and export resolution (e.g., 4K) preserves layout fidelity.

## System Boundaries

```
src/
  app/                App router, shell layout, error boundaries, providers
  config/             Centralized branding, aspect ratios, resolutions, codecs
  types/              Strongly typed discriminated unions & data models
  schemas/            Zod validation schemas & project schema migrations
  services/
    capabilities/     Runtime feature & codec probing
    storage/          Dexie.js IndexedDB database, quota & persistence helpers
    projects/         Portable ZIP import/export, JSON serialization, sanitization
    sharing/          Web Share API wrapper & filename suggestion generator
  engines/
    audio/            Singleton AudioContext, format validation, demo WAV generator
    analysis/         Cooley-Tukey radix-2 FFT, real-time & offline analyzers, 7-band mapper
    playback/         Transport controller, queue, seek, loop, trim-range, speed
    visualization/    Plugin registry, base interfaces, renderer lifecycle manager
    composition/      Layer compositor, transform math, alignment/snapping, keyframes
    timeline/         Non-destructive trim math, duration presets, LRC/SRT lyrics engine
    export/           WebCodecs offline exporter, MediaRecorder fallback, FFmpeg.wasm loader, snapshots
  visualizers/        70 distinct visualization plugins across 7 categories
  effects/            Audio-reactive & static post-processing effects pipeline
  themes/             App UI themes (7) & visualization themes (30)
  templates/          20 curated full-composition templates
  presets/            Built-in color palettes, export presets & defaults
  stores/             Zustand state stores (project, editor, audioMeta, settings, history)
  workers/            Web Workers (waveform extraction, offline audio analysis)
  components/         Accessible UI primitives & domain editor panels
  pages/              Home, Studio, AudioLibrary, Gallery, Templates, Projects, Presets, ExportHistory, Settings, Help
  utils/              Seeded PRNG, color math, SVG sanitization, safe filenames, formatting
```

## Layer Composition Order

Each rendered frame executes in a deterministic pipeline:

1. Resolve timeline timestamp `t` (clamped to `[trimStart, trimEnd]` when exporting).
2. Obtain `AudioAnalysisFrame` for `t` (real-time `AnalyserNode` in live preview, precomputed PCM FFT frame in offline export).
3. Render `background` layers (solid, gradient, animated gradient, procedural, image, video, blurred artwork, audio-reactive).
4. For each visible layer in z-order (bottom to top):
   - Evaluate keyframes at `t` to compute base transform/style overrides.
   - Apply layer-specific audio-reactive modulation (band energy, beat pulse, attack/release envelope).
   - Apply transform matrix (normalized position, anchor, scale, rotation, flip).
   - Render layer content (visualization plugin, masked image, video frame, multilingual text, lyrics, shape, particles, overlay, watermark).
   - Apply per-layer effects (glow, shadow, outline, chroma/RGB split, etc.) and composite using the layer's blend mode.
5. Apply global effect layers (vignette, grain, scanlines, color grading, bloom).
6. Draw editor-only overlays (grid, safe-area guides, selection bounds, transform handles, snap guides) **only in interactive preview**, never during export or snapshot capture.

## State Management Strategy

- `useProjectStore`: Active project document (canvas, layers, timeline, export config, metadata). Serialized to IndexedDB on autosave/manual save.
- `useHistoryStore`: Bounded undo/redo stack holding lightweight project snapshots (never audio blobs, FFT arrays, or frame buffers). Supports coalescing keys for continuous slider drags.
- `useEditorStore`: Ephemeral UI state (selected layer IDs, active left sidebar tab, panel sizes/collapsed states, zoom/pan, guides toggle, active dialog, playing track ID, playback progress display throttled cleanly).
- `useLibraryStore`: Track metadata cache, playlists, search/sort/filter state.
- `useSettingsStore`: Persisted user preferences (app theme, performance mode, FFT size, accessibility flags, autosave interval).

## Data Security & Resilience

- All imported JSON/ZIP files pass Zod schema validation before mutating state.
- A full backup is checked with Zod and per-file checksums, then only adds to what is stored: a newer project here is kept, and the older one arrives as a copy. A failed restore takes back the files it added.
- ZIP extraction validates entry counts, uncompressed size limits, path traversal attempts (`..`, absolute paths), and allowed MIME/extension types.
- User-supplied SVG images are sanitized with DOMPurify before rendering to canvas/DOM.
- All `ObjectURL` handles are tracked and revoked on removal/reset.
- All `VideoFrame`, `AudioData`, WebGL geometries/materials/textures, and offscreen canvases are explicitly disposed after use.
