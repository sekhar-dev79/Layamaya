export type AppThemeId =
  | 'layamaya-dark'
  | 'layamaya-light'
  | 'layamaya-saffron-dark'
  | 'layamaya-saffron-light'
  | 'layamaya-lotus-dark'
  | 'layamaya-lotus-light'
  | 'light'
  | 'dark'
  | 'amoled'
  | 'graphite'
  | 'midnight'
  | 'warm-neutral'
  | 'system';

export interface GradientStop {
  offset: number; // 0..1
  color: string;
}

export type GradientType = 'solid' | 'linear' | 'radial' | 'animated';

export interface GradientConfig {
  type: GradientType;
  stops: GradientStop[];
  angle: number; // degrees
  animationSpeed: number; // 0..2
}

export interface ColorPalette {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  text: string;
  gradient: GradientStop[];
  isCustom?: boolean;
}

export interface VisualizationTheme {
  id: string;
  name: string;
  category: string;
  palette: ColorPalette;
  gradientAngle: number;
  gradientSpeed: number;
  glowIntensity: number;
  glowColor: string;
  typography: {
    fontFamily: string;
    letterSpacing: number;
    fontWeight: number;
  };
  materialStyle: 'flat' | 'neon' | 'metallic' | 'glass' | 'clay' | 'pixel' | 'cinematic';
  defaultEffects: {
    vignette: number;
    grain: number;
    bloom: number;
    scanlines: number;
  };
}
