# Visualization Engine & Plugin Guide

## Plugin Architecture

Every visualizer implements the `VisualizationPlugin` contract defined in [src/types/visualization.ts](../src/types/visualization.ts):

- `id`: Unique kebab-case identifier (e.g., `circular-spectrum`).
- `name`: Human-readable display name.
- `category`: One of `bars`, `radial`, `waveform`, `grid`, `particles`, `three-dimensional`, `special`.
- `description`: Short technical/visual description.
- `is3D`: Boolean flag for lazy-loaded Three.js WebGL renderers.
- `performanceTier`: `low`, `medium`, or `high`.
- `defaultConfig`: Default typed config object (counts, thicknesses, speeds, modes, etc.).
- `controls`: Declarative schema array driving the context-sensitive Right Property Inspector automatically (sliders, selects, toggles, numeric inputs, color modes, reset buttons, tooltips).
- `createRenderer()`: Returns a stateful `VisualizationRenderer` instance implementing `init`, `render`, `resize`, `reset`, and `dispose`.

## Renderer Input Frame (`VisualizerRenderContext`)

- `ctx`: `CanvasRenderingContext2D` (or WebGL-backed canvas host for 3D renderers).
- `width`, `height`: Exact pixel dimensions of the render surface.
- `analysis`: Shared `AudioAnalysisFrame` (frequency bins, raw spectrum, waveform L/R, 7 band energies, RMS, peak, estimated beat/BPM, spectral centroid/flux).
- `palette`: Resolved color/gradient palette and theme tokens.
- `config`: Validated style-specific configuration object.
- `time`: Current playback/timeline time in seconds.
- `dt`: Delta time in seconds (fixed `1 / fps` during offline export).
- `seed`: Deterministic integer seed.
- `artwork`: Optional loaded `HTMLImageElement` / `ImageBitmap` for center album art or vinyl labels.
- `trackMeta`: Current track title/artist/album metadata (for special player visualizers).
- `qualityScale`: Adaptive performance multiplier (`0.5..1` in interactive preview, always `1` in export).
- `reducedMotion`: Accessibility flag to suppress intense flashing/rapid spins.

## Adding a New Visualization Plugin

1. Create a renderer module in the appropriate category directory under `src/visualizers/<category>/`.
2. Reuse shared color/gradient helpers (`src/visualizers/shared/colorHelpers.ts`) and geometry/math helpers (`src/visualizers/shared/drawHelpers.ts`).
3. Use pooled typed arrays or preallocated buffers for particles and per-bar peak holds; avoid allocating arrays inside `render()`.
4. Define `defaultConfig` and `controls` schema so the property inspector renders controls with reset buttons automatically.
5. Register the plugin in the category manifest and `src/visualizers/registry.ts`.
6. For 3D plugins (`is3D: true`), export via dynamic `import()` so `three` is code-split and never downloaded until a 3D visualizer or template is opened.
7. Run unit tests to verify the plugin registers cleanly, has unique ID, valid defaults, and renders finite output for silence, sine wave, bass impulse, and white noise frames.

## Styles in the App (150)

`src/visualizers/registry.ts` is the list. It holds 19 bar styles, 23 radial, 25 waveform, 16 grid, 24 particle, 16 Three.js and 27 special styles. The first 14 are drawn in `src/visualizers/crafted.ts`, a good place to look for how a style with memory (sand, ink, birds) stays the same in every export.

Previews run a style for a moment before they show it (`VisualizerMiniPreview.tsx`), because styles that grow or settle look empty on their first frame. They are drawn one per animation frame through `previewQueue.ts`.

## Backgrounds, Themes and Templates

- **Backgrounds (58)**: listed once in `src/config/backgrounds.ts`. The drawn ones live in `src/engines/composition/`. Ids that start with `light-` are light, so texts and glows adapt to them.
- **Color themes (72)**: `src/themes/visualizationThemes.ts`.
- **Templates (70)** and **layered combos (12)**: `src/templates/`.
- **App themes (16)**: `src/config/appThemes.ts` and the matching variables in `src/index.css`. A test compares the two and checks the contrast.
