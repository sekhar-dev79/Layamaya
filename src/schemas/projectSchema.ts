import { z } from 'zod';
import { APP_CONFIG } from '@/config/app';
import type { ColorPalette, Project, UserPreset } from '@/types';

const GradientStopSchema = z.object({
  offset: z.number().min(0).max(1),
  color: z.string().min(3).max(40),
});

export const ColorPaletteSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  primary: z.string().min(3).max(40),
  secondary: z.string().min(3).max(40),
  accent: z.string().min(3).max(40),
  background: z.string().min(3).max(40),
  text: z.string().min(3).max(40),
  gradient: z.array(GradientStopSchema).min(1).max(12),
  isCustom: z.boolean().optional(),
});

const LayerTransformSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  scale: z.number().finite().min(0.05).max(10),
  rotation: z.number().finite(),
  opacity: z.number().min(0).max(1),
  anchor: z.enum([
    'center',
    'top-left',
    'top-center',
    'top-right',
    'center-left',
    'center-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ]),
  flipX: z.boolean(),
  flipY: z.boolean(),
  lockAspectRatio: z.boolean(),
});

const KeyframeSchema = z.object({
  id: z.string().min(1),
  time: z.number().finite().min(0),
  property: z.enum([
    'x',
    'y',
    'scale',
    'rotation',
    'opacity',
    'glowIntensity',
    'blur',
    'sensitivity',
    'effectIntensity',
  ]),
  value: z.number().finite(),
  easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold']),
});

const LayerBaseSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(160),
  type: z.enum([
    'background',
    'visualization',
    'image',
    'video',
    'text',
    'shape',
    'particles',
    'overlay',
    'watermark',
    'effect',
  ]),
  visible: z.boolean(),
  locked: z.boolean(),
  groupId: z.string().optional(),
  blendMode: z.enum([
    'source-over',
    'multiply',
    'screen',
    'overlay',
    'soft-light',
    'hard-light',
    'lighter',
    'difference',
    'darken',
    'lighten',
  ]),
  transform: LayerTransformSchema,
  reactivity: z.record(z.string(), z.unknown()),
  keyframes: z.array(KeyframeSchema).default([]),
}).passthrough();

export const ProjectSchema = z.object({
  id: z.string().min(1).max(120),
  schemaVersion: z.number().int().min(1).default(APP_CONFIG.schemaVersion),
  name: z.string().min(1).max(160),
  favorite: z.boolean().default(false),
  createdAt: z.number().finite(),
  updatedAt: z.number().finite(),
  thumbnailDataUrl: z.string().max(2_000_000).optional(),
  trackId: z.string().optional(),
  themeId: z.string().min(1),
  palette: ColorPaletteSchema,
  canvas: z.object({
    aspectRatioId: z.string(),
    width: z.number().int().min(128).max(7680),
    height: z.number().int().min(128).max(7680),
    showGrid: z.boolean().default(false),
    gridSize: z.number().min(8).max(200).default(40),
    snapToGrid: z.boolean().default(false),
    snapToGuides: z.boolean().default(true),
    showSafeArea: z.boolean().default(false),
    safeAreaPresetId: z.string().default('instagram-reels'),
    showRulers: z.boolean().default(false),
  }),
  layers: z.array(LayerBaseSchema).min(1).max(60),
  effects: z.record(z.string(), z.unknown()),
  timeline: z.object({
    trimStart: z.number().min(0).default(0),
    trimEnd: z.number().min(0).default(0),
    fadeInSec: z.number().min(0).max(30).default(0),
    fadeOutSec: z.number().min(0).max(30).default(0),
    loopSelection: z.boolean().default(false),
    zoom: z.number().min(1).max(20).default(1),
    markers: z
      .array(
        z.object({
          id: z.string(),
          time: z.number().min(0),
          label: z.string().max(80),
          color: z.string().max(32),
        }),
      )
      .default([]),
  }),
  lyrics: z
    .array(
      z.object({
        id: z.string(),
        startTime: z.number().min(0),
        endTime: z.number().min(0),
        text: z.string().max(400),
      }),
    )
    .default([]),
  exportConfig: z.record(z.string(), z.unknown()),
  assetIds: z.array(z.string()).default([]),
  channelName: z.string().max(120).default(''),
  socialHandle: z.string().max(120).default(''),
  seed: z.number().int().default(12345),
}).passthrough();

export const UserPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  kind: z.enum(['visualization', 'color', 'export', 'effect']),
  createdAt: z.number().finite(),
  updatedAt: z.number().finite(),
  data: z.record(z.string(), z.unknown()),
});

export function validateAndMigrateProject(raw: unknown): {
  ok: boolean;
  project?: Project;
  error?: string;
} {
  const result = ProjectSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    return {
      ok: false,
      error: `Invalid project file at "${issue?.path.join('.') || 'root'}": ${issue?.message ?? 'schema mismatch'}`,
    };
  }
  const data = result.data as unknown as Project;
  // Migration hook for future schema versions
  if (!data.schemaVersion || data.schemaVersion < APP_CONFIG.schemaVersion) {
    data.schemaVersion = APP_CONFIG.schemaVersion;
  }
  return { ok: true, project: data };
}

export function validatePaletteImport(raw: unknown): { ok: boolean; palette?: ColorPalette; error?: string } {
  const res = ColorPaletteSchema.safeParse(raw);
  if (!res.success) {
    return { ok: false, error: 'Invalid color palette JSON file.' };
  }
  return { ok: true, palette: res.data };
}

export function validatePresetImport(raw: unknown): { ok: boolean; preset?: UserPreset; error?: string } {
  const res = UserPresetSchema.safeParse(raw);
  if (!res.success) {
    return { ok: false, error: 'Invalid preset JSON file.' };
  }
  return { ok: true, preset: res.data };
}
