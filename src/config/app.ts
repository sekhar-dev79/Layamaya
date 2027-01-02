export interface SocialPreset {
  id: string;
  label: string;
  platform: string;
  aspectRatioId: string;
  width: number;
  height: number;
  recommendedFps: 24 | 25 | 30 | 50 | 60;
  recommendedBitrateMbps: number;
  maxSuggestedDurationSec?: number;
  safeArea: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
  note: string;
}

export interface AspectRatioPreset {
  id: string;
  label: string;
  ratioWidth: number;
  ratioHeight: number;
  description: string;
  resolutions: Array<{ label: string; width: number; height: number }>;
}

/**
 * Centralized application branding and platform configuration.
 * Change `name`, `shortName`, or `tagline` here to rebrand the entire app.
 */
export const APP_CONFIG = {
  name: 'Layamaya',
  shortName: 'Layamaya',
  tagline: 'Rhythm & visual magic — local-first music visualization studio',
  description:
    'Create audio-reactive music videos with multi-layer compositions, beat-synced visualizers, themes, and up to 4K browser-based video export.',
  version: '1.0.0',
  /** Public address for feedback. Set VITE_CONTACT_EMAIL where the site is built; empty hides every feedback link. */
  contactEmail: ((import.meta.env.VITE_CONTACT_EMAIL as string | undefined) ?? '').trim(),
  schemaVersion: 1,
  storageDbName: 'visualizer_studio_db',
  defaultFilenamePattern: '{trackName}_Layamaya_{width}x{height}',
  largeAudioWarningBytes: 50 * 1024 * 1024, // 50 MB
  maxZipEntries: 250,
  maxZipUncompressedBytes: 500 * 1024 * 1024, // 500 MB
  defaultAutosaveIntervalMs: 15_000,
  supportedAudioExtensions: [
    'mp3',
    'wav',
    'aac',
    'm4a',
    'ogg',
    'oga',
    'flac',
    'opus',
    'webm',
    'aiff',
    'aif',
  ] as const,
  supportedImageExtensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'bmp'] as const,
  supportedVideoExtensions: ['mp4', 'webm', 'mov', 'ogv'] as const,
  supportedFontExtensions: ['woff2', 'woff', 'ttf', 'otf'] as const,
  fftSizes: [256, 512, 1024, 2048, 4096, 8192, 16384, 32768] as const,
  playbackSpeeds: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const,
  fpsOptions: [24, 25, 30, 50, 60] as const,
  audioBitratesKbps: [96, 128, 192, 256, 320] as const,
  audioSampleRates: [44100, 48000] as const,
  quickDurationPresetsSec: [10, 15, 30, 45, 60, 90] as const,
} as const;

export const ASPECT_RATIO_PRESETS: AspectRatioPreset[] = [
  {
    id: '9:16',
    label: '9:16',
    ratioWidth: 9,
    ratioHeight: 16,
    description: 'Portrait (Reels, Shorts, Status)',
    resolutions: [
      { label: '480p Portrait', width: 480, height: 854 },
      { label: '720p Portrait', width: 720, height: 1280 },
      { label: '1080p Full HD', width: 1080, height: 1920 },
      { label: '1440p QHD', width: 1440, height: 2560 },
      { label: '4K UHD', width: 2160, height: 3840 },
    ],
  },
  {
    id: '16:9',
    label: '16:9',
    ratioWidth: 16,
    ratioHeight: 9,
    description: 'Landscape (YouTube, Widescreen)',
    resolutions: [
      { label: '480p SD', width: 854, height: 480 },
      { label: '720p HD', width: 1280, height: 720 },
      { label: '1080p Full HD', width: 1920, height: 1080 },
      { label: '1440p QHD', width: 2560, height: 1440 },
      { label: '4K UHD', width: 3840, height: 2160 },
    ],
  },
  {
    id: '1:1',
    label: '1:1',
    ratioWidth: 1,
    ratioHeight: 1,
    description: 'Square (Posts, Cover Art)',
    resolutions: [
      { label: '720p Square', width: 720, height: 720 },
      { label: '1080p Square', width: 1080, height: 1080 },
      { label: '1440p Square', width: 1440, height: 1440 },
      { label: '2160p 4K Square', width: 2160, height: 2160 },
    ],
  },
  {
    id: '4:5',
    label: '4:5',
    ratioWidth: 4,
    ratioHeight: 5,
    description: 'Portrait Feed Post',
    resolutions: [
      { label: '720x900', width: 720, height: 900 },
      { label: '1080x1350', width: 1080, height: 1350 },
      { label: '1440x1800', width: 1440, height: 1800 },
      { label: '2160x2700', width: 2160, height: 2700 },
    ],
  },
  {
    id: '5:4',
    label: '5:4',
    ratioWidth: 5,
    ratioHeight: 4,
    description: 'Landscape Classic Print',
    resolutions: [
      { label: '900x720', width: 900, height: 720 },
      { label: '1350x1080', width: 1350, height: 1080 },
      { label: '1800x1440', width: 1800, height: 1440 },
    ],
  },
  {
    id: '4:3',
    label: '4:3',
    ratioWidth: 4,
    ratioHeight: 3,
    description: 'Classic Standard',
    resolutions: [
      { label: '960x720', width: 960, height: 720 },
      { label: '1440x1080', width: 1440, height: 1080 },
      { label: '1920x1440', width: 1920, height: 1440 },
    ],
  },
  {
    id: '3:4',
    label: '3:4',
    ratioWidth: 3,
    ratioHeight: 4,
    description: 'Portrait Classic',
    resolutions: [
      { label: '720x960', width: 720, height: 960 },
      { label: '1080x1440', width: 1080, height: 1440 },
      { label: '1440x1920', width: 1440, height: 1920 },
    ],
  },
  {
    id: '3:2',
    label: '3:2',
    ratioWidth: 3,
    ratioHeight: 2,
    description: 'Photography Landscape',
    resolutions: [
      { label: '1080x720', width: 1080, height: 720 },
      { label: '1620x1080', width: 1620, height: 1080 },
      { label: '2160x1440', width: 2160, height: 1440 },
    ],
  },
  {
    id: '2:3',
    label: '2:3',
    ratioWidth: 2,
    ratioHeight: 3,
    description: 'Photography Portrait',
    resolutions: [
      { label: '720x1080', width: 720, height: 1080 },
      { label: '1080x1620', width: 1080, height: 1620 },
      { label: '1440x2160', width: 1440, height: 2160 },
    ],
  },
  {
    id: '21:9',
    label: '21:9',
    ratioWidth: 21,
    ratioHeight: 9,
    description: 'Cinematic Ultrawide',
    resolutions: [
      { label: '1680x720', width: 1680, height: 720 },
      { label: '2520x1080', width: 2520, height: 1080 },
      { label: '3440x1440', width: 3440, height: 1440 },
      { label: '3840x1646', width: 3840, height: 1646 },
    ],
  },
  {
    id: 'custom',
    label: 'Custom',
    ratioWidth: 16,
    ratioHeight: 9,
    description: 'Custom dimensions',
    resolutions: [{ label: '1920x1080', width: 1920, height: 1080 }],
  },
];

export const SOCIAL_PRESETS: SocialPreset[] = [
  {
    id: 'whatsapp-status',
    label: 'WhatsApp Status',
    platform: 'WhatsApp',
    aspectRatioId: '9:16',
    width: 1080,
    height: 1920,
    recommendedFps: 30,
    recommendedBitrateMbps: 8,
    maxSuggestedDurationSec: 30,
    safeArea: { top: 0.1, bottom: 0.14, left: 0.06, right: 0.06 },
    note: 'Recommended 9:16 MP4 (H.264 + AAC). Trim length may vary by WhatsApp version.',
  },
  {
    id: 'instagram-reels',
    label: 'Instagram Reels',
    platform: 'Instagram',
    aspectRatioId: '9:16',
    width: 1080,
    height: 1920,
    recommendedFps: 30,
    recommendedBitrateMbps: 10,
    maxSuggestedDurationSec: 90,
    safeArea: { top: 0.12, bottom: 0.22, left: 0.06, right: 0.14 },
    note: 'Keeps captions clear of Reels side buttons and bottom description overlay.',
  },
  {
    id: 'instagram-stories',
    label: 'Instagram Stories',
    platform: 'Instagram',
    aspectRatioId: '9:16',
    width: 1080,
    height: 1920,
    recommendedFps: 30,
    recommendedBitrateMbps: 10,
    maxSuggestedDurationSec: 60,
    safeArea: { top: 0.13, bottom: 0.16, left: 0.06, right: 0.06 },
    note: 'Recommended safe margins for story header and reply bar.',
  },
  {
    id: 'instagram-portrait',
    label: 'Instagram Portrait Post',
    platform: 'Instagram',
    aspectRatioId: '4:5',
    width: 1080,
    height: 1350,
    recommendedFps: 30,
    recommendedBitrateMbps: 8,
    safeArea: { top: 0.06, bottom: 0.06, left: 0.06, right: 0.06 },
    note: 'Optimal vertical feed ratio for Instagram posts.',
  },
  {
    id: 'instagram-square',
    label: 'Instagram Square Post',
    platform: 'Instagram',
    aspectRatioId: '1:1',
    width: 1080,
    height: 1080,
    recommendedFps: 30,
    recommendedBitrateMbps: 8,
    safeArea: { top: 0.06, bottom: 0.06, left: 0.06, right: 0.06 },
    note: 'Classic 1:1 album visual layout.',
  },
  {
    id: 'youtube-shorts',
    label: 'YouTube Shorts',
    platform: 'YouTube',
    aspectRatioId: '9:16',
    width: 1080,
    height: 1920,
    recommendedFps: 30,
    recommendedBitrateMbps: 12,
    maxSuggestedDurationSec: 60,
    safeArea: { top: 0.1, bottom: 0.2, left: 0.06, right: 0.14 },
    note: 'Recommended 9:16 layout leaving margin for Shorts controls.',
  },
  {
    id: 'youtube-1080p',
    label: 'YouTube Landscape 1080p',
    platform: 'YouTube',
    aspectRatioId: '16:9',
    width: 1920,
    height: 1080,
    recommendedFps: 30,
    recommendedBitrateMbps: 10,
    safeArea: { top: 0.05, bottom: 0.08, left: 0.05, right: 0.05 },
    note: 'Balanced 1080p landscape export for music videos.',
  },
  {
    id: 'youtube-4k',
    label: 'YouTube Landscape 4K',
    platform: 'YouTube',
    aspectRatioId: '16:9',
    width: 3840,
    height: 2160,
    recommendedFps: 30,
    recommendedBitrateMbps: 40,
    safeArea: { top: 0.05, bottom: 0.08, left: 0.05, right: 0.05 },
    note: 'High-bitrate 4K export. Requires hardware encoder & sufficient RAM.',
  },
  {
    id: 'cinematic-21-9',
    label: 'Cinematic 21:9',
    platform: 'Cinema',
    aspectRatioId: '21:9',
    width: 2520,
    height: 1080,
    recommendedFps: 24,
    recommendedBitrateMbps: 14,
    safeArea: { top: 0.08, bottom: 0.08, left: 0.06, right: 0.06 },
    note: 'Ultrawide cinematic format ideal for BGM & ambient visualizers.',
  },
];

export const MULTILINGUAL_FONT_OPTIONS = [
  { label: 'Inter (Clean Sans)', value: '"Inter", "Noto Sans Telugu", "Noto Sans Devanagari", "Noto Sans Tamil", "Noto Sans Kannada", "Noto Sans Malayalam", system-ui, sans-serif' },
  { label: 'Space Grotesk (Display)', value: '"Space Grotesk", "Inter", "Noto Sans Telugu", "Noto Sans Devanagari", system-ui, sans-serif' },
  { label: 'JetBrains Mono (Tech)', value: '"JetBrains Mono", monospace' },
  { label: 'Noto Sans Telugu', value: '"Noto Sans Telugu", "Inter", system-ui, sans-serif' },
  { label: 'Noto Sans Devanagari (Hindi / Sanskrit)', value: '"Noto Sans Devanagari", "Inter", system-ui, sans-serif' },
  { label: 'Noto Sans Tamil', value: '"Noto Sans Tamil", "Inter", system-ui, sans-serif' },
  { label: 'Noto Sans Kannada', value: '"Noto Sans Kannada", "Inter", system-ui, sans-serif' },
  { label: 'Noto Sans Malayalam', value: '"Noto Sans Malayalam", "Inter", system-ui, sans-serif' },
  { label: 'Georgia (Serif)', value: 'Georgia, "Times New Roman", serif' },
  { label: 'System Default', value: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif' },
] as const;

export function getRecommendedBitrateMbps(width: number, height: number, fps: number): number {
  const pixels = width * height;
  const is60 = fps >= 50;
  if (pixels >= 3840 * 2160 * 0.85) return is60 ? 60 : 40;
  if (pixels >= 2560 * 1440 * 0.85) return is60 ? 30 : 20;
  if (pixels >= 1920 * 1080 * 0.85) return is60 ? 16 : 10;
  if (pixels >= 1080 * 1080 * 0.9) return is60 ? 12 : 8;
  if (pixels >= 1280 * 720 * 0.85) return is60 ? 7 : 4;
  return is60 ? 4 : 2.5;
}
