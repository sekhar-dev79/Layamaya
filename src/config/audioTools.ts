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
  { id: 'trim', title: 'Cut & Trim', shortDesc: 'Drag cut lines on the waveform to keep or remove any part, then add fades.', badge: 'Visual', category: 'Cut & Clean', icon: Scissors },
  { id: 'vocal-eq', title: 'Karaoke Maker', shortDesc: 'Remove the singer from any song with AI, then sing along in your key.', badge: 'AI', category: 'Vocal & Stems', icon: MicOff },
  { id: 'spatial-8d', title: '8D / 16D Audio', shortDesc: 'Make the song circle around your head. For headphones.', badge: 'HRTF 3D', category: 'Spatial & FX', icon: Headphones },
  { id: 'eq-master', title: '10-Band EQ & Master', shortDesc: 'Shape the tone, widen the stereo image and even out loudness.', badge: 'Studio', category: 'Spatial & FX', icon: Sliders },
  { id: 'noise-reduce', title: 'Noise Reducer', shortDesc: 'Mark a noisy moment and reduce hiss, hum or rumble across the track.', badge: 'STFT DSP', category: 'Cut & Clean', icon: Sparkles },
  { id: 'pitch-tempo', title: 'Pitch & Tempo Shift', shortDesc: 'Change the key without the speed, or the speed without the key.', badge: 'WSOLA', category: 'Vocal & Stems', icon: Music2 },
  { id: 'stem-splitter', title: 'Stem Mixer', shortDesc: 'Separate vocals, drums, bass, guitar and keys, then mix each one with sliders.', badge: 'AI', category: 'Vocal & Stems', icon: Layers },
  { id: 'fx-studio', title: 'Creative FX Rack', shortDesc: 'Echo, chorus, lo-fi, radio, underwater and tremolo effects.', badge: 'FX Rack', category: 'Spatial & FX', icon: Wand2 },
  { id: 'silence-trim', title: 'Auto Silence Remover', shortDesc: 'Find the quiet gaps and cut them in one click.', badge: 'Smart', category: 'Cut & Clean', icon: ScissorsLineDashed },
  { id: 'bpm-key', title: 'BPM, Key & Meter', shortDesc: 'Find the tempo, musical key and loudness of any song.', badge: 'Analyze', category: 'Analyze', icon: Activity },
  { id: 'ringtone', title: 'Ringtone & Loop', shortDesc: 'Cut a 15 to 60 second clip that loops smoothly.', badge: 'Instant', category: 'Cut & Clean', icon: BellRing },
  { id: 'speed-reverb', title: 'Slowed + Reverb', shortDesc: 'Slowed, deep reverb, nightcore and lo-fi presets.', badge: 'Popular', category: 'Spatial & FX', icon: Gauge },
  { id: 'boost', title: 'Boost & Reverse', shortDesc: 'Make a quiet track louder, or play it backwards.', badge: 'Instant', category: 'Mix & Convert', icon: Volume2 },
  { id: 'mix', title: 'Audio Mixer', shortDesc: 'Blend 2 to 6 tracks, each with its own volume, pan and start time.', badge: 'Multi-Track', category: 'Mix & Convert', icon: SlidersHorizontal },
  { id: 'merge', title: 'Merge / Join', shortDesc: 'Join songs end to end with a crossfade.', badge: 'Instant', category: 'Mix & Convert', icon: GitMerge },
  { id: 'video-to-audio', title: 'Video to Audio', shortDesc: 'Pull the sound out of a video as MP3, M4A, WAV or OGG.', badge: 'FFmpeg', category: 'Mix & Convert', icon: FileAudio },
  { id: 'compress', title: 'Compress & Convert', shortDesc: 'Make files smaller or change their format.', badge: 'Size Saver', category: 'Mix & Convert', icon: Minimize2 },
  { id: 'stereo-util', title: 'Stereo & Phase Studio', shortDesc: 'Balance or swap left and right, mix to mono, or fix phase.', badge: 'Utility', category: 'Analyze', icon: ArrowLeftRight },
];
