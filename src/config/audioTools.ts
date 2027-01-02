import type { ComponentType } from 'react';
import {
  Activity,
  AudioLines,
  AudioWaveform,
  ArrowLeftRight,
  BellRing,
  Bandage,
  FileAudio,
  Files,
  Gauge,
  GitMerge,
  Guitar,
  Headphones,
  Layers,
  Megaphone,
  Mic,
  MicOff,
  MicVocal,
  Minimize2,
  Music2,
  Music4,
  Piano,
  Radio,
  Scissors,
  ScissorsLineDashed,
  Shrink,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Split,
  Tags,
  Theater,
  Timer,
  Volume2,
  Wand2,
  Landmark,
} from 'lucide-react';

export type AudioToolId =
  | 'trim'
  | 'splitter'
  | 'silence-trim'
  | 'ringtone'
  | 'noise-reduce'
  | 'repair'
  | 'vocal-eq'
  | 'stem-splitter'
  | 'pitch-correct'
  | 'voice-changer'
  | 'pitch-tempo'
  | 'speed-reverb'
  | 'spatial-8d'
  | 'reverb'
  | 'fx-studio'
  | 'eq-master'
  | 'loudness'
  | 'dynamics'
  | 'boost'
  | 'stereo-util'
  | 'mix'
  | 'merge'
  | 'ducking'
  | 'compress'
  | 'batch'
  | 'video-to-audio'
  | 'tags'
  | 'bpm-key'
  | 'chords'
  | 'midi'
  | 'spectrogram'
  | 'recorder'
  | 'tuner'
  | 'metronome'
  | 'tone-gen';

export type AudioToolCategory =
  | 'All'
  | 'Cut & Clean'
  | 'Vocals'
  | 'Effects'
  | 'Mix & Master'
  | 'Convert'
  | 'Analyze'
  | 'Record & Practice';

export interface AudioToolDef {
  id: AudioToolId;
  title: string;
  shortDesc: string;
  category: Exclude<AudioToolCategory, 'All'>;
  icon: ComponentType<{ className?: string }>;
  /** Works on one song, so a finished result can be opened in it */
  takesSong: boolean;
  /** Other words people search for */
  keywords: string;
}

export const AUDIO_TOOL_CATEGORIES: AudioToolCategory[] = [
  'All',
  'Cut & Clean',
  'Vocals',
  'Effects',
  'Mix & Master',
  'Convert',
  'Analyze',
  'Record & Practice',
];

const tool = (
  id: AudioToolId,
  category: AudioToolDef['category'],
  icon: AudioToolDef['icon'],
  title: string,
  shortDesc: string,
  keywords: string,
  takesSong = true,
): AudioToolDef => ({ id, title, shortDesc, category, icon, takesSong, keywords });

export const AUDIO_TOOL_LIST: AudioToolDef[] = [
  tool('trim', 'Cut & Clean', Scissors, 'Cut & Trim', 'Keep one part of a song, or take a part out of the middle.', 'crop shorten remove middle fade'),
  tool('splitter', 'Cut & Clean', Split, 'Split into Parts', 'Break a long recording into separate files, at every pause or every few minutes.', 'divide chapters album side cassette lecture zip'),
  tool('silence-trim', 'Cut & Clean', ScissorsLineDashed, 'Silence Remover', 'Find the quiet gaps and cut them all at once.', 'pause gap dead air podcast tighten'),
  tool('ringtone', 'Cut & Clean', BellRing, 'Ringtone & Loop', 'Cut a short clip that repeats without a gap, ready for iPhone or Android.', 'm4r alarm notification loop'),
  tool('noise-reduce', 'Cut & Clean', Sparkles, 'Noise Reducer', 'Lower hiss, hum, fan noise and rumble behind a voice or song.', 'remove denoise clean background hum hiss wind'),
  tool('repair', 'Cut & Clean', Bandage, 'Click & Clip Repair', 'Fix vinyl clicks, pops and harsh clipped peaks.', 'declick declip crackle distortion restore record'),

  tool('vocal-eq', 'Vocals', MicOff, 'Karaoke Maker', 'Remove the singer from any song with AI, then sing along in your key.', 'instrumental vocal remover minus one'),
  tool('stem-splitter', 'Vocals', Layers, 'Stem Mixer', 'Separate vocals, drums, bass, guitar and keys, then mix each one.', 'isolate acapella separate instruments'),
  tool('pitch-correct', 'Vocals', MicVocal, 'Pitch Correction', 'Bring a sung line into tune, gently or with the hard robotic sound.', 'tune vocal autotune scale raga key singing'),
  tool('voice-changer', 'Vocals', Theater, 'Voice Changer', 'Turn a voice deep, tiny, robotic, whispered or into a phone call.', 'robot chipmunk deep alien monster disguise'),
  tool('pitch-tempo', 'Vocals', Music2, 'Pitch & Tempo', 'Change the key without the speed, or the speed without the key.', 'transpose slow down practice 432 hz bpm'),

  tool('speed-reverb', 'Effects', Gauge, 'Slowed + Reverb', 'Slowed, deep reverb, nightcore and lo-fi presets.', 'nightcore sped up daycore'),
  tool('spatial-8d', 'Effects', Headphones, '8D & 16D Audio', 'Make the song circle around your head. For headphones.', 'surround binaural rotate 3d'),
  tool('reverb', 'Effects', Landmark, 'Reverb Spaces', 'Place a dry recording in a studio, hall, temple or stadium.', 'echo room hall cathedral plate ambience'),
  tool('fx-studio', 'Effects', Wand2, 'FX Rack', 'Echo, chorus, phaser, flanger, drive, tape wobble, vinyl and lo-fi.', 'delay distortion tremolo radio underwater bitcrush'),

  tool('eq-master', 'Mix & Master', Sliders, 'EQ & Master', 'Shape the tone on a 10-band curve, then widen and even out the mix.', 'equalizer bass treble width compressor'),
  tool('loudness', 'Mix & Master', Megaphone, 'Loudness for Streaming', 'Match the level Spotify, YouTube, Reels or podcasts expect.', 'lufs normalize volume mastering true peak'),
  tool('dynamics', 'Mix & Master', Shrink, 'Compressor & Gate', 'Even out loud and quiet moments, and mute the noise between words.', 'dynamics limiter threshold ratio punch'),
  tool('boost', 'Mix & Master', Volume2, 'Boost & Reverse', 'Make a quiet track louder, or play it backwards.', 'volume gain amplify backwards'),
  tool('stereo-util', 'Mix & Master', ArrowLeftRight, 'Stereo & Phase', 'Balance or swap left and right, mix to mono, or fix phase.', 'mono pan channel swap one ear'),
  tool('mix', 'Mix & Master', SlidersHorizontal, 'Audio Mixer', 'Blend up to 8 tracks, each with its own volume, side and start time.', 'overlay combine layer multitrack', false),
  tool('merge', 'Mix & Master', GitMerge, 'Merge & Join', 'Join songs end to end with a smooth crossfade.', 'combine append medley concatenate', false),
  tool('ducking', 'Mix & Master', Radio, 'Voice over Music', 'Put a voice over a track, and the music dips whenever someone speaks.', 'ducking podcast intro background music sidechain', false),

  tool('compress', 'Convert', Minimize2, 'Compress & Convert', 'Change the format, or make a file small enough to send.', 'mp3 wav m4a flac ogg opus size whatsapp email'),
  tool('batch', 'Convert', Files, 'Batch Converter', 'Convert and level a whole folder of songs in one go.', 'bulk many multiple folder zip', false),
  tool('video-to-audio', 'Convert', FileAudio, 'Video to Audio', 'Pull the sound out of a video as MP3, M4A, WAV or OGG.', 'extract mp4 mov mkv'),
  tool('tags', 'Convert', Tags, 'Song Info & Cover', 'Edit the title, artist, album and cover picture inside a file.', 'id3 metadata artwork tag editor'),

  tool('bpm-key', 'Analyze', Activity, 'BPM, Key & Loudness', 'Find the tempo, key, loudness and stereo width of any song.', 'tempo camelot meter lufs analyze'),
  tool('chords', 'Analyze', Guitar, 'Chord Finder', 'See the chords of a song as it plays, with capo and transpose.', 'guitar ukulele keyboard play along sheet'),
  tool('midi', 'Analyze', Piano, 'Melody to MIDI', 'Turn humming, singing or a solo line into notes for any music app.', 'transcribe notes piano roll'),
  tool('spectrogram', 'Analyze', AudioWaveform, 'Spectrogram', 'See every frequency in a recording as a picture.', 'spectrum frequency visual quality'),

  tool('recorder', 'Record & Practice', Mic, 'Voice Recorder', 'Record your microphone or the sound of a browser tab.', 'mic record memo capture', false),
  tool('tuner', 'Record & Practice', Music4, 'Tuner', 'Tune a guitar, violin, veena or your voice with the microphone.', 'guitar ukulele violin bass sruti shruti', false),
  tool('metronome', 'Record & Practice', Timer, 'Metronome', 'Steady clicks with tap tempo, talas and swing. Save them as a click track.', 'click beat tempo tala practice bpm', false),
  tool('tone-gen', 'Record & Practice', AudioLines, 'Tones, Noise & Drone', 'Make a tanpura drone, test tone, sweep, sleep noise or binaural beat.', 'sine white pink brown noise frequency generator tanpura shruti', false),
];

export const findAudioTool = (id: string | null) => AUDIO_TOOL_LIST.find((t) => t.id === id);

const toolSlug = (t: AudioToolDef) => t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Address of a tool, such as /tools/karaoke-maker. Search engines know these, so renaming a tool needs a redirect. */
export function toolPath(id: string): string {
  const found = AUDIO_TOOL_LIST.find((t) => t.id === id);
  return found ? `/tools/${toolSlug(found)}` : '/tools';
}

export const findAudioToolBySlug = (slug: string | undefined) => AUDIO_TOOL_LIST.find((t) => toolSlug(t) === slug);

const FILLER = new Set(['a', 'an', 'the', 'my', 'to', 'from', 'of', 'in', 'into', 'and', 'for', 'with', 'how', 'make', 'song', 'audio']);

/** Best matches first. Every typed word has to appear somewhere. */
export function searchAudioTools(query: string): AudioToolDef[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w && !FILLER.has(w));
  if (!words.length) return AUDIO_TOOL_LIST;
  return AUDIO_TOOL_LIST.map((t) => {
    const title = t.title.toLowerCase();
    const rest = `${t.keywords} ${t.shortDesc} ${t.category}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (title.startsWith(w)) score += 4;
      else if (title.includes(w)) score += 3;
      else if (new RegExp(`\\b${w.replace(/[^\p{L}\p{N}]/gu, '')}`, 'u').test(rest)) score += 1;
      else return { t, score: 0 };
    }
    return { t, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t);
}
