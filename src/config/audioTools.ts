import type { ComponentType } from 'react';
import {
  Scissors,
  SlidersHorizontal,
  GitMerge,
  FileAudio,
  Minimize2,
  Gauge,
  Volume2,
  MicOff,
  BellRing,
  Headphones,
  Sliders,
  Sparkles,
  Music2,
  Layers,
  Wand2,
  ScissorsLineDashed,
  Activity,
  ArrowLeftRight,
} from 'lucide-react';

export type AudioToolId =
  | 'trim'
  | 'vocal-eq'
  | 'spatial-8d'
  | 'eq-master'
  | 'noise-reduce'
  | 'pitch-tempo'
  | 'stem-splitter'
  | 'fx-studio'
  | 'silence-trim'
  | 'bpm-key'
  | 'ringtone'
  | 'speed-reverb'
  | 'boost'
  | 'mix'
  | 'merge'
  | 'video-to-audio'
  | 'compress'
  | 'stereo-util';

export type AudioToolCategory = 'All' | 'Cut & Clean' | 'Vocal & Stems' | 'Spatial & FX' | 'Mix & Convert' | 'Analyze';

export interface AudioToolDef {
  id: AudioToolId;
  title: string;
  shortDesc: string;
  badge: string;
  category: Exclude<AudioToolCategory, 'All'>;
  icon: ComponentType<{ className?: string }>;
}

export const AUDIO_TOOL_CATEGORIES: AudioToolCategory[] = [
  'All',
  'Cut & Clean',
  'Vocal & Stems',
  'Spatial & FX',
  'Mix & Convert',
  'Analyze',
];

export const AUDIO_TOOL_LIST: AudioToolDef[] = [
  { id: 'trim', title: 'Visual Cut & Trim', shortDesc: 'Drag vertical cut lines to keep or delete middle sections + fades.', badge: 'Visual', category: 'Cut & Clean', icon: Scissors },
  { id: 'vocal-eq', title: 'Pro Karaoke Maker', shortDesc: 'STFT spectral vocal removal/isolation, bass keep, pan & mono fallback.', badge: 'STFT DSP', category: 'Vocal & Stems', icon: MicOff },
  { id: 'spatial-8d', title: '8D / 16D HRTF Audio', shortDesc: 'True 3D binaural head orbit with pinna rear darkening & radar.', badge: 'HRTF 3D', category: 'Spatial & FX', icon: Headphones },
  { id: 'eq-master', title: '10-Band EQ & Master', shortDesc: 'Live frequency curve, presets, stereo width & limiter mastering.', badge: 'Studio', category: 'Spatial & FX', icon: Sliders },
  { id: 'noise-reduce', title: 'Noise Reducer', shortDesc: 'Select a noise sample on waveform for STFT hiss, hum & rumble cut.', badge: 'STFT DSP', category: 'Cut & Clean', icon: Sparkles },
  { id: 'pitch-tempo', title: 'Pitch & Tempo Shift', shortDesc: 'Change key (−12..+12 st) independently of tempo (0.5×..2×).', badge: 'WSOLA', category: 'Vocal & Stems', icon: Music2 },
  { id: 'stem-splitter', title: '4-Band Stem Splitter', shortDesc: 'Split into Bass, Body, Vocal-Mid & Air stems with solo preview.', badge: 'LR4 DSP', category: 'Vocal & Stems', icon: Layers },
  { id: 'fx-studio', title: 'Creative FX Rack', shortDesc: 'Echo delay, chorus, bitcrusher lo-fi, radio, underwater & tremolo.', badge: 'FX Rack', category: 'Spatial & FX', icon: Wand2 },
  { id: 'silence-trim', title: 'Auto Silence Remover', shortDesc: 'Highlight dead-air pauses visually on waveform and cut in 1 click.', badge: 'Smart', category: 'Cut & Clean', icon: ScissorsLineDashed },
  { id: 'bpm-key', title: 'BPM, Key & Meter', shortDesc: 'Detect tempo, musical key, peak/RMS loudness & stereo phase.', badge: 'Analyze', category: 'Analyze', icon: Activity },
  { id: 'ringtone', title: 'Ringtone & Loop', shortDesc: 'Visual 15s/30s/40s/60s cut lines with seamless crossfade looping.', badge: 'Instant', category: 'Cut & Clean', icon: BellRing },
  { id: 'speed-reverb', title: 'Slowed + Reverb', shortDesc: 'Viral slowed, deep hall reverb, nightcore & lo-fi warmth presets.', badge: 'Popular', category: 'Spatial & FX', icon: Gauge },
  { id: 'boost', title: 'Boost & Reverse', shortDesc: 'Peak normalize, volume boost, soft limiter or full audio reverse.', badge: 'Instant', category: 'Mix & Convert', icon: Volume2 },
  { id: 'mix', title: 'Audio Mixer', shortDesc: 'Blend 2–6 tracks with waveform preview, vol, pan & start delay.', badge: 'Multi-Track', category: 'Mix & Convert', icon: SlidersHorizontal },
  { id: 'merge', title: 'Merge / Join', shortDesc: 'Concatenate multiple songs end-to-end with equal crossfade.', badge: 'Instant', category: 'Mix & Convert', icon: GitMerge },
  { id: 'video-to-audio', title: 'Video to Audio', shortDesc: 'Watch video, pick range & extract MP3, M4A, WAV or OGG locally.', badge: 'FFmpeg', category: 'Mix & Convert', icon: FileAudio },
  { id: 'compress', title: 'Compress & Convert', shortDesc: 'Shrink WAV/FLAC/MP3 files & convert codecs locally with savings %.', badge: 'Size Saver', category: 'Mix & Convert', icon: Minimize2 },
  { id: 'stereo-util', title: 'Stereo & Phase Studio', shortDesc: 'Balance, swap L/R, mono sum, isolate L/R channel or invert phase.', badge: 'Utility', category: 'Analyze', icon: ArrowLeftRight },
];
