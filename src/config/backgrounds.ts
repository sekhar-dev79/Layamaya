import type { BackgroundStyle } from '@/types';

export interface BackgroundInfo {
  style: BackgroundStyle;
  label: string;
  /** Light ones have an id that starts with "light-", which is how the canvas knows to use dark text */
  polarity: 'dark' | 'light';
}

/** Every drawn background, in the order the picker shows them. New ones come first. */
export const DRAWN_BACKGROUNDS: BackgroundInfo[] = [
  { style: 'stage-curtain-dark', label: 'Stage Curtain', polarity: 'dark' },
  { style: 'moonlit-sea-dark', label: 'Moonlit Sea', polarity: 'dark' },
  { style: 'jaali-dark', label: 'Temple Lattice', polarity: 'dark' },
  { style: 'ink-mountains-dark', label: 'Ink Mountains', polarity: 'dark' },
  { style: 'rosewood-dark', label: 'Rosewood', polarity: 'dark' },
  { style: 'brushed-metal-dark', label: 'Brushed Metal', polarity: 'dark' },
  { style: 'color-fields-dark', label: 'Color Fields', polarity: 'dark' },
  { style: 'halftone-fade-dark', label: 'Halftone Fade', polarity: 'dark' },
  { style: 'light-jaali', label: 'Marble Lattice', polarity: 'light' },
  { style: 'light-spruce', label: 'Guitar Top', polarity: 'light' },
  { style: 'light-watercolor', label: 'Watercolor', polarity: 'light' },
  { style: 'light-halftone', label: 'Halftone Pop', polarity: 'light' },
  { style: 'concert-haze-dark', label: 'Concert Haze', polarity: 'dark' },
  { style: 'vinyl-grooves-dark', label: 'Vinyl Grooves', polarity: 'dark' },
  { style: 'sheet-music-dark', label: 'Sheet Music', polarity: 'dark' },
  { style: 'temple-glow-dark', label: 'Temple Glow', polarity: 'dark' },
  { style: 'neon-rain-dark', label: 'Neon Rain', polarity: 'dark' },
  { style: 'studio-foam-dark', label: 'Studio Foam', polarity: 'dark' },
  { style: 'light-sheet-music', label: 'Score Paper', polarity: 'light' },
  { style: 'light-raga-dawn', label: 'Raga Dawn', polarity: 'light' },
  { style: 'obsidian-liquid-gold', label: 'Liquid Gold', polarity: 'dark' },
  { style: 'holographic-silk-dark', label: 'Holo Silk', polarity: 'dark' },
  { style: 'prism-refraction-dark', label: 'Prism Rays', polarity: 'dark' },
  { style: 'cyber-tunnel-grid', label: 'Cyber Matrix', polarity: 'dark' },
  { style: 'chromatic-smoke-dark', label: 'Chroma Smoke', polarity: 'dark' },
  { style: 'midnight-voronoi-dark', label: 'Crystal Mesh', polarity: 'dark' },
  { style: 'cyber-circuit', label: 'Cyber Circuit', polarity: 'dark' },
  { style: 'liquid-marble-dark', label: 'Liquid Marble', polarity: 'dark' },
  { style: 'glass-prism-dark', label: 'Glass Prisms', polarity: 'dark' },
  { style: 'stage-horizon-dark', label: 'Sunset Horizon', polarity: 'dark' },
  { style: 'velvet-nebula', label: 'Velvet Nebula', polarity: 'dark' },
  { style: 'carbon-weave', label: 'Carbon Weave', polarity: 'dark' },
  { style: 'light-liquid-marble', label: 'Liquid Marble', polarity: 'light' },
  { style: 'light-prism-crystal', label: 'Prism Glass', polarity: 'light' },
  { style: 'light-cyber-blueprint', label: 'Cyber Grid', polarity: 'light' },
  { style: 'light-holo-pearl', label: 'Holo Pearl', polarity: 'light' },
  { style: 'light-terrazzo-modern', label: 'Terrazzo', polarity: 'light' },
  { style: 'light-golden-silk', label: 'Golden Silk', polarity: 'light' },
  { style: 'light-alabaster', label: 'Silk Alabaster', polarity: 'light' },
  { style: 'light-pastel-aurora', label: 'Pastel Aurora', polarity: 'light' },
  { style: 'light-editorial-grid', label: 'Editorial Grid', polarity: 'light' },
  { style: 'light-marble-paper', label: 'Marble Paper', polarity: 'light' },
  { style: 'light-sunburst', label: 'Soft Sunburst', polarity: 'light' },
  { style: 'light-minimal-waves', label: 'Minimal Waves', polarity: 'light' },
  { style: 'starfield', label: 'Starfield', polarity: 'dark' },
  { style: 'bokeh', label: 'Bokeh Glow', polarity: 'dark' },
  { style: 'geometric', label: 'Geometric Grid', polarity: 'dark' },
  { style: 'aurora-mesh', label: 'Aurora Mesh', polarity: 'dark' },
  { style: 'dot-grid', label: 'Dot Grid Pattern', polarity: 'dark' },
  { style: 'diagonal-lines', label: 'Diagonal Lines', polarity: 'dark' },
  { style: 'radial-rays', label: 'Radial Rays', polarity: 'dark' },
  { style: 'wave-mesh', label: 'Wave Mesh Lines', polarity: 'dark' },
  { style: 'floor-grid', label: '3D Floor Grid', polarity: 'dark' },
  { style: 'spotlight-beams', label: 'Spotlight Beams', polarity: 'dark' },
  { style: 'concentric-rings', label: 'Concentric Beat Rings', polarity: 'dark' },
  { style: 'hex-pattern', label: 'Honeycomb Hex Pattern', polarity: 'dark' },
  { style: 'particles', label: 'Floating Particles', polarity: 'dark' },
  { style: 'noise', label: 'Noise Texture', polarity: 'dark' },
];

/** Plain colors, gradients and your own pictures */
export const BASIC_BACKGROUNDS: Array<{ style: BackgroundStyle; label: string }> = [
  { style: 'solid', label: 'Solid Color' },
  { style: 'transparent', label: 'Transparent (WebM / PNG)' },
  { style: 'linear-gradient', label: 'Linear Gradient' },
  { style: 'radial-gradient', label: 'Radial Gradient' },
  { style: 'animated-gradient', label: 'Animated Gradient' },
  { style: 'audio-reactive', label: 'Audio-Reactive Gradient' },
  { style: 'artwork', label: 'Album Artwork' },
  { style: 'blurred-artwork', label: 'Blurred Artwork' },
  { style: 'image', label: 'Uploaded Image' },
  { style: 'video', label: 'Uploaded Video (Muted)' },
];
