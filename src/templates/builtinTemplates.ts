import { APP_CONFIG } from '@/config/app';
import {
  DEFAULT_AUDIO_REACTIVITY,
  DEFAULT_EFFECT_SETTINGS,
  DEFAULT_EXPORT_CONFIG,
  type BackgroundLayer,
  type BackgroundStyle,
  type ColorPalette,
  type ImageLayer,
  type Layer,
  type Project,
  type ProjectTemplate,
  type TextLayer,
  type VisualizationLayer,
  type VizSequence,
} from '@/types';
import { getThemeById } from '@/themes/visualizationThemes';
import { getVisualizerById } from '@/visualizers/registry';
import { mixHex } from '@/utils/color';
import { createId } from '@/utils/random';

const DEFAULT_FONT =
  '"Inter", "Noto Sans Telugu", "Noto Sans Devanagari", "Noto Sans Tamil", "Noto Sans Kannada", "Noto Sans Malayalam", system-ui, sans-serif';

export function makeBackgroundLayer(
  id: string,
  style: BackgroundStyle,
  solidColor: string,
  stops: Array<{ offset: number; color: string }>,
): BackgroundLayer {
  return {
    id,
    name: 'Background',
    type: 'background',
    visible: true,
    locked: false,
    blendMode: 'source-over',
    transform: {
      x: 0.5,
      y: 0.5,
      width: 1,
      height: 1,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
    reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
    keyframes: [],
    style,
    solidColor,
    gradient: { type: 'radial', stops, angle: 135, animationSpeed: 0.35 },
    fitMode: 'cover',
    blur: 0,
    brightness: 1,
    contrast: 1,
    saturation: 1,
    hue: 0,
    overlayColor: '#000000',
    overlayOpacity: 0,
    vignette: 0.3,
    grain: 0,
    audioPulse: 0.4,
    videoStartOffset: 0,
    videoLoop: true,
    videoSpeed: 1,
    videoMuted: true,
  };
}

export function makeVizLayer(
  id: string,
  name: string,
  pluginId: string,
  options: Partial<VisualizationLayer> = {},
): VisualizationLayer {
  const plugin = getVisualizerById(pluginId);
  return {
    id,
    name,
    type: 'visualization',
    visible: true,
    locked: false,
    blendMode: 'source-over',
    transform: {
      x: 0.5,
      y: 0.46,
      width: 0.94,
      height: 0.72,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: true,
    },
    reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
    keyframes: [],
    pluginId,
    config: { ...plugin.defaultConfig },
    colorMode: 'palette',
    solidColor: '#8b5cf6',
    gradientAngle: 135,
    gradientSpeed: 0.25,
    glowIntensity: 0.42,
    shadowBlur: 0,
    seed: 12345,
    ...options,
  };
}

export function makeTextLayer(
  id: string,
  name: string,
  source: TextLayer['source'],
  text: string,
  options: Partial<TextLayer> = {},
): TextLayer {
  return {
    id,
    name,
    type: source === 'watermark' ? 'watermark' : 'text',
    visible: true,
    locked: false,
    blendMode: 'source-over',
    transform: {
      x: 0.5,
      y: 0.78,
      width: 0.85,
      height: 0.12,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
    reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
    keyframes: [],
    source,
    text,
    fontFamily: DEFAULT_FONT,
    fontSize: 4.8,
    fontWeight: 700,
    fontStyle: 'normal',
    letterSpacing: 1,
    lineHeight: 1.2,
    align: 'center',
    color: '#f8fafc',
    useGradient: false,
    gradientStops: [
      { offset: 0, color: '#8b5cf6' },
      { offset: 1, color: '#06b6d4' },
    ],
    strokeColor: '#000000',
    strokeWidth: 0,
    shadowBlur: 12,
    shadowColor: 'rgba(0,0,0,0.8)',
    glowIntensity: 0.15,
    glowColor: '#8b5cf6',
    backgroundHighlight: '#000000',
    backgroundOpacity: 0,
    backgroundPadding: 10,
    maxWidth: 0.86,
    wrap: true,
    animation: 'none',
    animationIntensity: 1,
    ...options,
  };
}

export function makeImageLayer(
  id: string,
  name: string,
  options: Partial<ImageLayer> = {},
): ImageLayer {
  return {
    id,
    name,
    type: 'image',
    visible: true,
    locked: false,
    blendMode: 'source-over',
    transform: {
      x: 0.5,
      y: 0.46,
      width: 0.36,
      height: 0.22,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: true,
    },
    reactivity: { ...DEFAULT_AUDIO_REACTIVITY },
    keyframes: [],
    source: 'artwork',
    fitMode: 'cover',
    mask: 'circle',
    borderWidth: 3,
    borderColor: '#a855f7',
    borderRadius: 0.15,
    shadowBlur: 18,
    shadowColor: 'rgba(0,0,0,0.65)',
    glowIntensity: 0.35,
    glowColor: '#8b5cf6',
    overlayColor: '#000000',
    overlayOpacity: 0,
    animation: 'beat-pulse',
    animationIntensity: 0.85,
    ...options,
  };
}

/** Gradient backgrounds stay close to the theme's base color so the visualizer keeps the spotlight. */
export function backdropStops(palette: ColorPalette): Array<{ offset: number; color: string }> {
  return [
    { offset: 0, color: mixHex(palette.background, palette.primary, 0.3) },
    { offset: 0.5, color: mixHex(palette.background, palette.secondary, 0.13) },
    { offset: 1, color: palette.background },
  ];
}

function buildTemplate(
  id: string,
  name: string,
  category: string,
  description: string,
  themeId: string,
  ratioId: string,
  bgStyle: BackgroundStyle,
  vizPluginId: string,
  options: {
    extraLayers?: Layer[];
    effects?: Partial<typeof DEFAULT_EFFECT_SETTINGS>;
    vizOverrides?: Partial<VisualizationLayer>;
    titleY?: number;
  } = {},
): ProjectTemplate {
  const theme = getThemeById(themeId);
  const bg = makeBackgroundLayer(`${id}_bg`, bgStyle, theme.palette.background, backdropStops(theme.palette));
  const [ratioW, ratioH] = ratioId.split(':').map(Number);
  const artistGap = ratioW > ratioH ? 0.085 : 0.055;
  const viz = makeVizLayer(`${id}_viz`, name, vizPluginId, {
    glowIntensity: theme.glowIntensity,
    glowColor: theme.glowColor,
    ...options.vizOverrides,
  });
  const title = makeTextLayer(`${id}_title`, 'Track Title', 'track-title', 'Untitled Track', {
    color: theme.palette.text,
    glowColor: theme.glowColor,
    fontFamily: theme.typography.fontFamily,
    letterSpacing: theme.typography.letterSpacing,
    fontWeight: theme.typography.fontWeight,
    transform: {
      x: 0.5,
      y: options.titleY ?? 0.78,
      width: 0.86,
      height: 0.1,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
  });
  const artist = makeTextLayer(`${id}_artist`, 'Artist Name', 'artist-name', 'Layamaya', {
    color: theme.palette.secondary,
    fontSize: 3.1,
    fontWeight: 500,
    letterSpacing: 2,
    glowIntensity: 0,
    transform: {
      x: 0.5,
      y: (options.titleY ?? 0.78) + artistGap,
      width: 0.8,
      height: 0.06,
      scale: 1,
      rotation: 0,
      opacity: 0.82,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
  });

  return {
    id,
    name,
    category,
    description,
    previewGradient: `linear-gradient(135deg, ${theme.palette.primary}, ${theme.palette.secondary})`,
    recommendedAspectRatioId: ratioId,
    themeId,
    palette: theme.palette,
    layers: [bg, ...(options.extraLayers ?? []), viz, title, artist],
    effects: {
      ...DEFAULT_EFFECT_SETTINGS,
      vignette: theme.defaultEffects.vignette,
      filmGrain: theme.defaultEffects.grain,
      bloom: theme.defaultEffects.bloom,
      scanlines: theme.defaultEffects.scanlines,
      ...options.effects,
    },
  };
}

function beatSequence(
  pluginIds: string[],
  trigger: VizSequence['trigger'],
  every: number,
  order: VizSequence['order'],
  transition: VizSequence['transition'],
): VizSequence {
  return {
    enabled: true,
    trigger,
    every,
    order,
    transition,
    items: pluginIds.map((pluginId) => ({ pluginId, config: { ...getVisualizerById(pluginId).defaultConfig } })),
  };
}

export const BUILTIN_TEMPLATES: ProjectTemplate[] = [
  // Crafted looks: materials, places and handmade shapes
  buildTemplate('tpl-kinetic-title', 'Big Title Reel', 'Social Media', 'Your song title fills the screen and stretches with the sound.', 'acid-warehouse', '9:16', 'solid', 'special-kinetic-title', {
    vizOverrides: { config: { size: 1, energy: 1, lines: 5, capitals: true }, transform: { x: 0.5, y: 0.45, width: 1, height: 0.78, scale: 1, rotation: 0, opacity: 1, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false } },
    titleY: 0.9,
  }),
  buildTemplate('tpl-cymatics-lab', 'Cymatics Lab', 'Electronic', 'Sand draws a new figure on a ringing plate with every beat.', 'ink-vermilion', '1:1', 'brushed-metal-dark', 'special-cymatics', { titleY: 0.88 }),
  buildTemplate('tpl-ink-water', 'Ink on Water', 'Atmospheric', 'Marbled ink opening slowly over soft fields of color.', 'peacock-silk', '9:16', 'color-fields-dark', 'special-ink-marbling', { titleY: 0.84 }),
  buildTemplate('tpl-ferro-bass', 'Magnetic Bass', 'EDM', 'Black liquid metal that spikes with every low note.', 'holographic-chrome', '1:1', 'halftone-fade-dark', 'special-ferrofluid', { titleY: 0.09 }),
  buildTemplate('tpl-peacock-dance', 'Peacock Dance', 'Classical', 'A fan of feathers in front of a carved temple screen.', 'peacock-silk', '16:9', 'jaali-dark', 'radial-peacock', { titleY: 0.87 }),
  buildTemplate('tpl-gopuram-night', 'Temple Town Night', 'Devotional', 'Temple towers light up floor by floor under rising lanterns.', 'kathakali-stage', '16:9', 'temple-glow-dark', 'bars-gopuram', {
    extraLayers: [makeVizLayer('tpl-gopuram-night_lanterns', 'Sky Lanterns', 'particles-sky-lanterns', {
      blendMode: 'screen',
      glowIntensity: 0.3,
      transform: { x: 0.5, y: 0.42, width: 1, height: 0.84, scale: 1, rotation: 0, opacity: 0.55, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.87,
  }),
  buildTemplate('tpl-lantern-sea', 'Lanterns over the Sea', 'Romantic', 'Paper lanterns drift up over moonlit water.', 'thar-desert', '9:16', 'moonlit-sea-dark', 'particles-sky-lanterns', {
    vizOverrides: { transform: { x: 0.5, y: 0.42, width: 1, height: 0.84, scale: 1, rotation: 0, opacity: 1, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false } },
    titleY: 0.84,
  }),
  buildTemplate('tpl-handloom-story', 'Handloom Story', 'Classical', 'The whole song woven into cloth, ready to share as a post.', 'indigo-handloom', '4:5', 'solid', 'grid-handloom', { titleY: 0.9 }),
  buildTemplate('tpl-blossom-light', 'Spring Blossom', 'Romantic', 'A tree blooms and drops petals on watercolor paper.', 'matcha-paper', '9:16', 'light-watercolor', 'special-blossom-tree', { titleY: 0.84 }),
  buildTemplate('tpl-riso-cover', 'Riso Cover', 'Album Promotion', 'Your cover printed in bouncing dots, like a gig poster.', 'riso-print', '1:1', 'solid', 'grid-halftone-cover', { titleY: 0.9 }),
  buildTemplate('tpl-paper-hills', 'Paper Hills', 'Lo-fi', 'Cut paper hills roll by under a warm sun.', 'thar-desert', '16:9', 'solid', 'wave-paper-cut', {
    vizOverrides: { transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 1, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false } },
    titleY: 0.84,
  }),
  buildTemplate('tpl-contour-journey', 'Contour Journey', 'Cinematic', 'Map lines rise and fall over distant ink mountains.', 'ink-vermilion', '16:9', 'ink-mountains-dark', 'wave-topographic', { vizOverrides: { transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 0.8, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false } }, titleY: 0.84 }),
  buildTemplate('tpl-acoustic-wood', 'Guitar Top Session', 'BGM', 'Plucked strings across a bright spruce top.', 'matcha-paper', '4:5', 'light-spruce', 'wave-string-pluck', { titleY: 0.86 }),
  buildTemplate('tpl-curtain-call', 'Curtain Call', 'Beat Switch', 'Velvet curtains open on speakers, feathers and a crowd in turn.', 'banarasi-brocade', '9:16', 'stage-curtain-dark', 'radial-peacock', { vizOverrides: { sequence: beatSequence(['special-speaker-stack', 'radial-moire', 'special-concert-crowd'], 'beats', 8, 'in-order', 'zoom') }, titleY: 0.84 }),
  // Changes with the music: one spot on the canvas, several visualizers taking turns
  buildTemplate('tpl-beat-festival', 'Festival Switch', 'Beat Switch', 'Lasers, crowd, speakers and stage light take turns every bar.', 'festival-mainstage', '9:16', 'concert-haze-dark', 'particles-laser-show', { vizOverrides: { sequence: beatSequence(['special-concert-crowd', 'special-speaker-stack', 'radial-double'], 'beats', 4, 'in-order', 'zoom') }, titleY: 0.84 }),
  buildTemplate('tpl-beat-classical', 'Classical Ensemble', 'Beat Switch', 'Kolam, tabla, strings and lamps change every two bars.', 'carnatic-gold', '9:16', 'temple-glow-dark', 'radial-kolam', { vizOverrides: { sequence: beatSequence(['special-tabla', 'wave-string-pluck', 'special-diya-row'], 'beats', 8, 'in-order', 'fade') }, titleY: 0.84 }),
  buildTemplate('tpl-beat-drop', 'Drop Changer', 'Beat Switch', 'A new look lands on every big hit in the song.', 'neon-cyberpunk', '9:16', 'neon-rain-dark', 'radial-circular-spectrum', { vizOverrides: { sequence: beatSequence(['special-speaker-stack', 'particles-explosion', 'grid-tunnel', 'radial-outward'], 'big-hits', 1, 'shuffle', 'zoom') }, titleY: 0.84 }),
  buildTemplate('tpl-beat-instruments', 'Band Rotation', 'Beat Switch', 'Keys, headphones, meters and a record swap every bar.', 'jazz-club-brass', '16:9', 'vinyl-grooves-dark', 'special-piano-roll', { vizOverrides: { sequence: beatSequence(['special-headphones', 'special-vu-meters', 'radial-record-grooves'], 'beats', 4, 'in-order', 'fade') }, titleY: 0.12 }),
  buildTemplate('tpl-beat-mono', 'Fast Cut Mono', 'Beat Switch', 'Hard cuts between clean monochrome shapes on every second beat.', 'minimal-monochrome', '1:1', 'solid', 'bars-center-out', { vizOverrides: { sequence: beatSequence(['radial-dot-spectrum', 'wave-classic', 'grid-squares', 'radial-outward'], 'beats', 2, 'shuffle', 'cut') }, titleY: 0.88 }),
  // Music and performance looks
  buildTemplate('tpl-tabla-solo', 'Tabla Solo', 'Classical', 'Two drum heads ringing under temple arches.', 'mridangam-clay', '1:1', 'temple-glow-dark', 'special-tabla', { titleY: 0.86 }),
  buildTemplate('tpl-kolam-morning', 'Kolam Morning', 'Devotional', 'A glowing kolam over a soft sunrise.', 'studio-daylight', '9:16', 'light-raga-dawn', 'radial-kolam', { titleY: 0.82 }),
  buildTemplate('tpl-diya-night', 'Festival of Lamps', 'Devotional', 'A row of diyas that lean and grow with the song.', 'devotional-saffron-gold', '16:9', 'temple-glow-dark', 'special-diya-row', { titleY: 0.14 }),
  buildTemplate('tpl-piano-score', 'Piano on Paper', 'Classical', 'Rising piano notes over moving sheet music.', 'studio-daylight', '9:16', 'light-sheet-music', 'special-piano-roll', { titleY: 0.12 }),
  buildTemplate('tpl-voice-story', 'Voice Note Story', 'Podcast', 'A clean scrolling voice wave for vocals and podcasts.', 'monsoon-raga', '9:16', 'studio-foam-dark', 'wave-voice-note', { titleY: 0.8 }),
  buildTemplate('tpl-tube-meters', 'Tube Amp Meters', 'Retro', 'Warm analog needles for guitar and blues.', 'tube-amp', '16:9', 'studio-foam-dark', 'special-vu-meters', { titleY: 0.9 }),
  buildTemplate('tpl-synth-sunset', 'Synth Sunset Drive', 'Retro', 'A striped sun over an endless neon road.', 'synthwave', '16:9', 'solid', 'radial-synth-sun', { titleY: 0.14 }),
  buildTemplate('tpl-monsoon-notes', 'Monsoon Melody', 'Romantic', 'Floating notes in the rain for slow songs.', 'monsoon-raga', '9:16', 'neon-rain-dark', 'particles-note-rain', { titleY: 0.8 }),
  buildTemplate('tpl-liquid-light', 'Liquid Light', 'Atmospheric', 'Slow glowing liquid layers for ambient and R&B.', 'qawwali-night', '9:16', 'solid', 'wave-liquid', { titleY: 0.2 }),
  buildTemplate('tpl-clean-reel', 'Clean Instagram Reel', 'Social Media', '9:16 circular purple/cyan spectrum with center artwork pulse and clean typography.', 'galaxy-purple', '9:16', 'radial-gradient', 'radial-circular-spectrum'),
  buildTemplate('tpl-minimal-bgm', 'Minimal Black BGM', 'BGM', 'Refined monochrome capsule equalizer on pure obsidian black for ambient tracks.', 'minimal-monochrome', '16:9', 'solid', 'bars-rounded'),
  buildTemplate('tpl-cinematic-gold', 'Cinematic Golden Spectrum', 'Cinematic', 'Warm gold mirrored spectrum bars framed in subtle vignette and grain.', 'cinematic-gold', '16:9', 'radial-gradient', 'bars-mirrored'),
  buildTemplate('tpl-cyberpunk-ring', 'Neon Cyberpunk Ring', 'EDM', 'Double counter-rotating neon ring spectrum with strong bloom.', 'neon-cyberpunk', '9:16', 'starfield', 'radial-double'),
  buildTemplate('tpl-purple-galaxy', 'Purple Galaxy Pulse', 'Atmospheric', 'Swirling galaxy spiral arms over deep starfield canvas.', 'galaxy-purple', '16:9', 'starfield', 'particles-galaxy'),
  buildTemplate('tpl-vinyl-player', 'Vinyl Music Player', 'Retro', 'Spinning LP disc with concentric grooves, tonearm, and radial mini spectrum.', 'luxury-black-gold', '1:1', 'radial-gradient', 'special-vinyl', { titleY: 0.84 }),
  buildTemplate('tpl-lofi-night', 'Lo-fi Night', 'Lo-fi', 'Cozy rain window dusk scene with soft drifting warm grain.', 'lofi-aesthetic', '16:9', 'solid', 'special-lofi', { titleY: 0.16 }),
  buildTemplate('tpl-devotional-mandala', 'Devotional Golden Mandala', 'Devotional', 'Sacred lotus mandala with saffron & gold radiant aura.', 'devotional-saffron-gold', '9:16', 'radial-gradient', 'special-devotional-mandala', { titleY: 0.82 }),
  buildTemplate('tpl-retro-cassette', 'Retro Cassette', 'Retro', 'Analog stereo cassette deck with twin rotating spools and VU bars.', 'synthwave', '1:1', 'geometric', 'special-cassette', { titleY: 0.82 }),
  buildTemplate('tpl-electric-wave', 'Electric Blue Wave', 'EDM', 'Incandescent neon oscilloscope waveform with electric blue bloom.', 'electric-blue', '16:9', 'audio-reactive', 'wave-neon'),
  buildTemplate('tpl-red-energy', 'Red Energy Spectrum', 'Gaming', 'Segmented LED rack bars burning crimson with high transient punch.', 'crimson-energy', '16:9', 'solid', 'bars-led'),
  buildTemplate('tpl-luxury-artwork', 'Luxury Album Artwork', 'Album Promotion', 'Pulsing framed album cover surrounded by glowing golden beat shockwaves.', 'luxury-black-gold', '4:5', 'radial-gradient', 'special-album-pulse', { titleY: 0.82 }),
  buildTemplate('tpl-pixel-arcade', 'Pixel Arcade', 'Retro', 'Crisp 8-bit pixel block equalizer paired with subtle CRT scanlines.', 'pixel-art', '16:9', 'geometric', 'grid-pixel-spectrum'),
  buildTemplate('tpl-aurora-wave', 'Aurora Waveform', 'Atmospheric', 'Multi-layer silk harmonic aurora waves sweeping across emerald-cyan sky.', 'aurora', '16:9', 'radial-gradient', 'wave-smooth-sine'),
  buildTemplate('tpl-minimal-white', 'Minimal White Spectrum', 'Minimal', 'Ultra-clean hairline center-out equalizer built for acoustic & podcast audio.', 'minimal-monochrome', '1:1', 'solid', 'bars-center-out'),
  buildTemplate('tpl-deep-space', 'Deep Space Particles', 'Atmospheric', 'Warp-speed starfield stretching on bass drops across deep cosmic blue.', 'deep-space', '16:9', 'solid', 'particles-starfield'),
  buildTemplate('tpl-romantic-pastel', 'Romantic Pastel', 'Romantic', 'Soft fluid organic waves blended in blush rose, lavender, and sky.', 'pastel-aesthetic', '9:16', 'animated-gradient', 'particles-fluid-waves'),
  buildTemplate('tpl-traditional-saffron', 'Traditional Saffron', 'Classical', 'Radiant symmetric lotus mandala inspired by classical Indian motifs.', 'traditional-indian', '9:16', 'radial-gradient', 'radial-mandala', { titleY: 0.82 }),
  buildTemplate('tpl-cinematic-mountain', 'Cinematic Mountain', 'Cinematic', 'Layered topographic frequency ridges rising over dark cinematic horizon.', 'cinematic-blue', '21:9', 'radial-gradient', 'wave-mountain-landscape', { titleY: 0.16 }),
  buildTemplate('tpl-dark-edm-tunnel', 'Dark EDM Tunnel', 'EDM', 'High-energy hexagonal geometric tunnel warping speed on every kick.', 'rgb-gaming', '16:9', 'solid', 'grid-tunnel'),
  // +12 Additional Curated Templates (Total: 32)
  buildTemplate('tpl-reel-dual-peak', 'Reels Bass Mirror', 'Social Media', '9:16 vertical dual mirror peak bars over animated aurora mesh background.', 'midnight-orchid', '9:16', 'aurora-mesh', 'bars-double-peak'),
  buildTemplate('tpl-short-sonar', 'Radar Beat Shorts', 'Social Media', '9:16 phosphor sonar sweep with subtle dot-grid backdrop for electronic hooks.', 'electric-blue', '9:16', 'dot-grid', 'radial-radar-sweep'),
  buildTemplate('tpl-dna-science', 'DNA Helix Visual', 'Electronic', 'Symmetric intertwining frequency helix over deep diagonal wave mesh.', 'tokyo-rain', '16:9', 'wave-mesh', 'wave-dual-ribbon'),
  buildTemplate('tpl-cd-throwback', 'Holographic CD Throwback', 'Retro', 'Spinning iridescent compact disc over radial rays backdrop.', 'vaporwave', '1:1', 'radial-rays', 'special-cd-disc', { titleY: 0.84 }),
  buildTemplate('tpl-ember-trap', 'Ember Bass Drop', 'Gaming', 'Rising fiery ember sparks burning over dark volcanic vignette.', 'volcanic-ember', '16:9', 'radial-gradient', 'particles-ember-rain'),
  buildTemplate('tpl-aurora-borealis', 'Northern Lights Ambient', 'Atmospheric', 'Vertical glowing aurora borealis curtains swaying over arctic frost.', 'aurora', '16:9', 'aurora-mesh', 'particles-aurora-curtains'),
  buildTemplate('tpl-jade-devotional', 'Temple Lotus Jade', 'Devotional', 'Harmonic rose flower geometry blended in serene jade and gold tones.', 'jade-temple', '9:16', 'radial-rays', 'radial-sound-flower', { titleY: 0.82 }),
  buildTemplate('tpl-podcast-clean', 'Clean Podcast Player', 'Podcast', 'Crisp minimal studio player card over noir slate dot grid.', 'noir-slate', '16:9', 'dot-grid', 'special-minimal-player', { titleY: 0.16 }),
  buildTemplate('tpl-club-polar', 'Festival Polar Matrix', 'EDM', 'Circular club LED wedges radiating over festival gradient lines.', 'neon-lime-bass', '1:1', 'diagonal-lines', 'grid-polar-matrix'),
  buildTemplate('tpl-acoustic-cafe', 'Acoustic Coffee Session', 'BGM', 'Warm glass mirror horizon pulse with soft film grain for acoustic tracks.', 'coffee-house', '4:5', 'radial-gradient', 'wave-filled-horizon'),
  buildTemplate('tpl-royal-arc', 'Royal Stadium Arc', 'Cinematic', 'Elevated bridge arc equalizer tinted in royal amethyst and gold.', 'royal-amethyst', '16:9', 'aurora-mesh', 'bars-radial-arc'),
  buildTemplate('tpl-eclipse-orbit', 'Solar Eclipse Orbit', 'Cinematic', 'Tilted gyroscopic orbital rings glowing around a solar eclipse core.', 'solar-eclipse', '9:16', 'starfield', 'radial-neon-eclipse'),
  // +10 Multi-Visualizer Combination & Beat-Physics Templates (Total: 42)
  buildTemplate('tpl-beat-ball-stage', 'Beat Ball Stage', 'Multi-Layer', 'Glossy bouncing beat ball over reflective stage floor bars and perspective grid.', 'obsidian-cyan', '9:16', 'floor-grid', 'special-beat-ball-floor', {
    extraLayers: [makeVizLayer('tpl-beat-ball-stage_bars', 'Floor Reflection Bars', 'bars-floor-reflection', {
      blendMode: 'screen',
      glowIntensity: 0.3,
      transform: { x: 0.5, y: 0.62, width: 0.96, height: 0.42, scale: 1, rotation: 0, opacity: 0.72, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.85,
  }),
  buildTemplate('tpl-stereo-balls', 'Stereo Balls Duet', 'Multi-Layer', 'Dual bass & treble bouncing spheres paired with neon oscilloscope and stage spotlights.', 'electric-violet', '16:9', 'spotlight-beams', 'special-twin-beat-balls', {
    extraLayers: [makeVizLayer('tpl-stereo-balls_wave', 'Neon Background Wave', 'wave-neon', {
      blendMode: 'screen',
      glowIntensity: 0.3,
      transform: { x: 0.5, y: 0.48, width: 0.98, height: 0.34, scale: 1, rotation: 0, opacity: 0.5, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.86,
  }),
  buildTemplate('tpl-club-multistack', 'Club Triple Stack', 'Multi-Layer', 'Circular ring spectrum layered over mirrored bars and concentric beat shockwave rings.', 'neon-cyberpunk', '9:16', 'concentric-rings', 'radial-circular-spectrum', {
    extraLayers: [
      makeVizLayer('tpl-club-multistack_shock', 'Beat Shockwave Rings', 'particles-shockwave-rings', {
        blendMode: 'screen',
        transform: { x: 0.5, y: 0.44, width: 1, height: 0.72, scale: 1, rotation: 0, opacity: 0.62, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
      }),
      makeVizLayer('tpl-club-multistack_bars', 'Mirrored Bottom Bars', 'bars-mirrored', {
        blendMode: 'screen',
        transform: { x: 0.5, y: 0.69, width: 0.92, height: 0.16, scale: 1, rotation: 0, opacity: 0.8, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
      }),
    ],
    titleY: 0.84,
  }),
  buildTemplate('tpl-heartbeat-ecg', 'Heartbeat ECG Reel', 'Beat Physics', 'Razor-sharp glowing ECG pulse trace with rising ember sparks on every single beat.', 'lava-flow', '9:16', 'radial-gradient', 'special-heartbeat-pulse', {
    extraLayers: [makeVizLayer('tpl-heartbeat-ecg_embers', 'Rising Embers', 'particles-ember-rain', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 0.55, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
  }),
  buildTemplate('tpl-mpc-beat-pads', 'MPC Drum Pads', 'Beat Physics', '4×4 glowing drum pad controller combined with crisp vertical bass spectrum.', 'neon-mint', '1:1', 'hex-pattern', 'special-drum-pad-grid', {
    extraLayers: [makeVizLayer('tpl-mpc-beat-pads_bars', 'Classic Bottom Bars', 'bars-classic', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.88, width: 0.9, height: 0.18, scale: 1, rotation: 0, opacity: 0.65, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.12,
  }),
  buildTemplate('tpl-acoustic-strings', 'Acoustic String Pluck', 'BGM', 'Six taut vibrating instrument strings paired with drifting ambient fireflies.', 'champagne-pearl', '16:9', 'aurora-mesh', 'wave-string-pluck', {
    extraLayers: [makeVizLayer('tpl-acoustic-strings_bugs', 'Ambient Fireflies', 'particles-fireflies', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, opacity: 0.55, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
  }),
  buildTemplate('tpl-liquid-orb', 'Liquid Plasma Orb', 'Multi-Layer', 'Levitating liquid plasma orb floating inside pulsating concentric frequency rings.', 'sakura-bloom', '9:16', 'aurora-mesh', 'special-equalizer-orb', {
    extraLayers: [makeVizLayer('tpl-liquid-orb_rings', 'Concentric Rings', 'radial-concentric-rings', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.45, width: 0.96, height: 0.68, scale: 1, rotation: 0, opacity: 0.5, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
  }),
  buildTemplate('tpl-disco-floor', 'Disco Dancefloor Drop', 'Multi-Layer', 'Illuminated perspective club floor grid supporting a bouncing glossy beat ball.', 'coral-sunset', '9:16', 'spotlight-beams', 'grid-floor-tiles', {
    extraLayers: [makeVizLayer('tpl-disco-floor_ball', 'Bouncing Beat Ball', 'special-beat-ball-floor', {
      blendMode: 'source-over',
      transform: { x: 0.5, y: 0.48, width: 0.92, height: 0.68, scale: 1, rotation: 0, opacity: 0.98, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.14,
  }),
  buildTemplate('tpl-gravity-towers', 'Gravity Club Towers', 'Multi-Layer', 'Physics-weighted dropping equalizer towers framed by expanding beat shockwave rings.', 'copper-industrial', '16:9', 'floor-grid', 'bars-gravity-blocks', {
    extraLayers: [makeVizLayer('tpl-gravity-towers_shock', 'Shockwave Rings', 'particles-shockwave-rings', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.46, width: 0.9, height: 0.72, scale: 1, rotation: 0, opacity: 0.45, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.14,
  }),
  buildTemplate('tpl-pendulum-groove', 'Pendulum Groove', 'Beat Physics', 'Swinging Newton pendulum spheres above a calm glass mirror horizon waveform.', 'cinematic-gold', '16:9', 'radial-rays', 'special-pendulum-wave', {
    extraLayers: [makeVizLayer('tpl-pendulum-groove_wave', 'Horizon Pulse', 'wave-filled-horizon', {
      blendMode: 'screen',
      transform: { x: 0.5, y: 0.76, width: 0.96, height: 0.24, scale: 1, rotation: 0, opacity: 0.68, anchor: 'center', flipX: false, flipY: false, lockAspectRatio: false },
    })],
    titleY: 0.12,
  }),
];

/**
 * Creates the polished default studio project matching Section 50:
 * - 9:16 preview canvas (1080 x 1920 export, 30 FPS)
 * - Black visualization background
 * - Purple & cyan gradient
 * - Circular audio spectrum with center artwork placeholder
 * - Editable track title
 * - Subtle glow & smooth audio response
 */
export function createDefaultProject(trackId?: string, trackTitle = 'Neon Horizon (Demo)'): Project {
  const now = Date.now();
  const palette = {
    id: 'default-purple-cyan',
    name: 'Purple & Cyan',
    primary: '#8b5cf6',
    secondary: '#06b6d4',
    accent: '#a855f7',
    background: '#050507',
    text: '#f8fafc',
    gradient: [
      { offset: 0, color: '#8b5cf6' },
      { offset: 0.52, color: '#6366f1' },
      { offset: 1, color: '#06b6d4' },
    ],
  };

  const bg = makeBackgroundLayer('layer_bg', 'radial-gradient', '#050507', [
    { offset: 0, color: '#18102a' },
    { offset: 0.5, color: '#08070d' },
    { offset: 1, color: '#030305' },
  ]);

  const viz = makeVizLayer('layer_viz_main', 'Circular Spectrum', 'radial-circular-spectrum', {
    glowIntensity: 0.45,
    glowColor: '#8b5cf6',
    transform: {
      x: 0.5,
      y: 0.44,
      width: 0.94,
      height: 0.58,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: true,
    },
    config: {
      radius: 0.25,
      barLength: 0.22,
      count: 96,
      thickness: 3.5,
      rotationSpeed: 0.14,
      showArtwork: true,
    },
  });

  const title = makeTextLayer('layer_title', 'Track Title', 'track-title', trackTitle, {
    fontSize: 5.2,
    fontWeight: 700,
    letterSpacing: 1.5,
    color: '#f8fafc',
    glowIntensity: 0.18,
    glowColor: '#8b5cf6',
    transform: {
      x: 0.5,
      y: 0.78,
      width: 0.86,
      height: 0.08,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
  });

  const artist = makeTextLayer('layer_artist', 'Artist Name', 'artist-name', 'Synthetic Demo Track', {
    fontSize: 3.1,
    fontWeight: 500,
    letterSpacing: 2.2,
    color: '#22d3ee',
    glowIntensity: 0,
    transform: {
      x: 0.5,
      y: 0.835,
      width: 0.8,
      height: 0.05,
      scale: 1,
      rotation: 0,
      opacity: 0.85,
      anchor: 'center',
      flipX: false,
      flipY: false,
      lockAspectRatio: false,
    },
  });

  return {
    id: createId('proj'),
    schemaVersion: APP_CONFIG.schemaVersion,
    name: 'Untitled Layamaya',
    favorite: false,
    createdAt: now,
    updatedAt: now,
    trackId,
    templateId: 'tpl-clean-reel',
    themeId: 'galaxy-purple',
    palette,
    canvas: {
      aspectRatioId: '9:16',
      width: 1080,
      height: 1920,
      showGrid: false,
      gridSize: 40,
      snapToGrid: false,
      snapToGuides: true,
      showSafeArea: false,
      safeAreaPresetId: 'instagram-reels',
      showRulers: false,
    },
    layers: [bg, viz, title, artist],
    effects: { ...DEFAULT_EFFECT_SETTINGS, glow: 0.35, bloom: 0.16, vignette: 0.32 },
    timeline: {
      trimStart: 0,
      trimEnd: 0,
      fadeInSec: 0.4,
      fadeOutSec: 0.8,
      loopSelection: false,
      zoom: 1,
      markers: [],
    },
    lyrics: [],
    exportConfig: { ...DEFAULT_EXPORT_CONFIG },
    assetIds: [],
    channelName: '',
    socialHandle: '',
    seed: 202612,
  };
}
