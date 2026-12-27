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

## Implemented Categories (70 Distinct Algorithms)

- **Category A — Bar & Spectrum (12)**: Classic Vertical, Horizontal, Rounded, Mirrored, Center-Out, Dual-Channel Stereo, Floating Equalizer, Segmented LED, Gradient Spectrum, Neon Spectrum, Perspective 3D Bars, City Skyline Spectrum.
- **Category B — Circular & Radial (12)**: Circular Frequency Spectrum, Radial Outward Bars, Radial Inward Bars, Double Circular Spectrum, Rotating Audio Ring, Pulsating Concentric Rings, Circular Dot Spectrum, Orbital Frequency Particles, Audio-Reactive Mandala, Circular Waveform, Spiral Spectrum, Audio-Reactive Halo.
- **Category C — Waveform (10)**: Classic Waveform, Mirrored Waveform, Smooth Sine Waveform, Neon Waveform, Multi-Layer Waveform, Ribbon Waveform, Stereo Waveform, Oscilloscope, Lissajous Stereo Pattern, Frequency Mountain Landscape.
- **Category D — Grid & Geometric (10)**: Audio-Reactive Square Grid, LED Dot Matrix, Hexagonal Grid, Triangle Matrix, Geometric Tunnel, Audio-Reactive Wireframe, Frequency Heatmap, Scrolling Spectrogram, Pixel Spectrum, Reactive Mosaic.
- **Category E — Particle & Abstract (10)**: Particle Explosion, Audio-Reactive Starfield, Floating Particle Cloud, Galaxy Spiral, Energy Vortex, Firefly Particles, Reactive Smoke Particles, Flowing Energy Ribbons, Abstract Fluid Waves, Audio-Reactive Lightning.
- **Category F — Advanced 3D / Three.js (8, lazy-loaded)**: 3D Reactive Sphere, 3D Frequency Terrain, 3D Equalizer Landscape, 3D Particle Galaxy, 3D Audio Tunnel, 3D Reactive Torus, 3D Wireframe Globe, 3D Geometric Sculpture.
- **Category G — Special Music Visualizers (8)**: Vinyl Record, Cassette Tape, Album Cover Pulse, Minimal Music Player, Cinematic BGM, Retro Music Player, Devotional Mandala, Lo-fi Music.
