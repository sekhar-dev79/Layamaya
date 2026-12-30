import type { AudioToolId } from '@/config/audioTools';
import { bpmKey, chords, midi, spectrogram } from './tools/analyze';
import { compress, videoToAudio } from './tools/convert';
import { noiseReduce, repair, ringtone, silenceTrim, splitter, trim } from './tools/cut';
import { fxStudio, reverb, spatial8d, speedReverb } from './tools/effects';
import { toneGen } from './tools/make';
import { boost, ducking, dynamics, eqMaster, loudness, merge, mix, stereoUtil } from './tools/master';
import { pitchCorrect, pitchTempo, voiceChanger } from './tools/voice';
import type { AnyToolSpec } from './types';

/** Tools that share the standard workspace. The others bring their own screen. */
export const TOOL_SPECS: Partial<Record<AudioToolId, AnyToolSpec>> = {
  trim, splitter, 'silence-trim': silenceTrim, ringtone, 'noise-reduce': noiseReduce, repair,
  'pitch-correct': pitchCorrect, 'voice-changer': voiceChanger, 'pitch-tempo': pitchTempo,
  'speed-reverb': speedReverb, 'spatial-8d': spatial8d, reverb, 'fx-studio': fxStudio,
  'eq-master': eqMaster, loudness, dynamics, boost, 'stereo-util': stereoUtil, mix, merge, ducking,
  compress, 'video-to-audio': videoToAudio, 'bpm-key': bpmKey, chords, midi, spectrogram, 'tone-gen': toneGen,
};
