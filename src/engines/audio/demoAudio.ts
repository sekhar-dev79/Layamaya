import { AudioMetricsProcessor } from '@/engines/analysis/audioMetrics';
import { createSeededRandom } from '@/utils/random';

/**
 * Synthesizes an original, copyright-free 24-second stereo musical loop
 * (warm kick, sub bass, atmospheric pad chords, melodic arpeggio, hi-hats)
 * directly in TypeScript and encodes it as a genuine 16-bit PCM WAV Blob.
 * Works offline in all browsers without external audio dependencies.
 */
export function generateDemoTrackWav(durationSec = 24, sampleRate = 44100): {
  blob: Blob;
  durationSec: number;
  sampleRate: number;
  channels: number;
} {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const bpm = 118;
  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const rng = createSeededRandom(20261225);

  // Chord progression (Am - F - C - G in Hz)
  const chords = [
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 349.23], // Fmaj7
    [196.0, 261.63, 329.63, 392.0], // C/G
    [196.0, 246.94, 293.66, 392.0], // G
  ];
  const bassNotes = [55.0, 43.65, 65.41, 49.0]; // A1, F1, C2, G1

  const arpPattern = [0, 1, 2, 3, 2, 1, 3, 2];

  // Low-pass filter states for warm synth pad & bass
  let padLpL = 0;
  let padLpR = 0;
  let bassLp = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / barDur) % chords.length;
    const beatInSong = t / beatDur;
    const beatPos = beatInSong % 1;
    const beatLocalSec = beatPos * beatDur;
    const sixteenthIdx = Math.floor((t / (beatDur / 4)));
    const sixteenthPos = (t % (beatDur / 4)) / (beatDur / 4);

    // Master fade in / fade out envelope (smooth loop boundaries)
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (durationSec - t) / 1.5);
    const masterEnv = fadeIn * fadeOut;

    // 1. Punchy electronic kick drum on every beat
    const kickPitch = 46 + 135 * Math.exp(-beatLocalSec * 36);
    const kickEnv = Math.exp(-beatLocalSec * 8.5);
    const kick = Math.sin(2 * Math.PI * kickPitch * beatLocalSec) * kickEnv * 0.62;

    // 2. Sidechained sub/mid bassline (8th note pulse)
    const sidechain = 0.25 + 0.75 * Math.min(1, beatLocalSec / 0.14);
    const bassFreq = bassNotes[barIdx] * (sixteenthIdx % 8 === 6 ? 1.5 : 1);
    const sawBass = ((t * bassFreq) % 1) * 2 - 1;
    const subBass = Math.sin(2 * Math.PI * bassFreq * t);
    const rawBass = subBass * 0.68 + sawBass * 0.32;
    bassLp += 0.085 * (rawBass - bassLp);
    const bass = bassLp * sidechain * 0.44;

    // 3. Wide stereo pad chords with subtle detune
    const chord = chords[barIdx];
    let padL = 0;
    let padR = 0;
    const barProgress = (t % barDur) / barDur;
    const padEnv = 0.7 + 0.3 * Math.sin(barProgress * Math.PI);
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      padL += Math.sin(2 * Math.PI * (f * 0.997) * t + c * 0.7) * 0.5 + Math.sin(2 * Math.PI * f * 2 * t) * 0.08;
      padR += Math.sin(2 * Math.PI * (f * 1.003) * t + c * 1.4) * 0.5 + Math.sin(2 * Math.PI * f * 2 * t + 0.4) * 0.08;
    }
    const cutoff = 0.04 + 0.05 * Math.sin(2 * Math.PI * t / 12 + 0.8);
    padLpL += cutoff * (padL * 0.12 - padLpL);
    padLpR += cutoff * (padR * 0.12 - padLpR);

    // 4. Melodic crystalline arpeggio (16th notes)
    const arpNote = chord[arpPattern[sixteenthIdx % arpPattern.length]] * 2;
    const arpLocalSec = sixteenthPos * (beatDur / 4);
    const arpEnv = Math.exp(-arpLocalSec * 14) * (0.45 + 0.55 * Math.sin(t * 0.5 + 1.2) ** 2);
    const arp = (Math.sin(2 * Math.PI * arpNote * t) + 0.3 * Math.sin(2 * Math.PI * arpNote * 2 * t)) * arpEnv * 0.14;
    const arpPan = Math.sin(sixteenthIdx * 0.8) * 0.45;

    // 5. Crisp off-beat hi-hats & shimmer clap
    const noise = rng() * 2 - 1;
    const isOffBeat = sixteenthIdx % 4 === 2;
    const hatEnv = isOffBeat ? Math.exp(-arpLocalSec * 36) * 0.16 : Math.exp(-arpLocalSec * 70) * 0.055;
    const hat = noise * hatEnv;
    const beatInBar = Math.floor(beatInSong) % 4;
    const clapEnv = (beatInBar === 1 || beatInBar === 3) ? Math.exp(-beatLocalSec * 22) * 0.2 : 0;
    const clap = noise * clapEnv;

    const lMix = (kick + bass + padLpL * padEnv * sidechain + arp * (1 - arpPan) + hat * 0.8 + clap * 0.9) * masterEnv;
    const rMix = (kick + bass + padLpR * padEnv * sidechain + arp * (1 + arpPan) + hat * 1.0 + clap * 0.9) * masterEnv;

    // Soft saturation limiter
    left[i] = Math.tanh(lMix * 1.12);
    right[i] = Math.tanh(rMix * 1.12);
  }

  // Simple stereo ping-pong delay (3/8 beat) for lush space
  const delaySamples = Math.floor(beatDur * 0.75 * sampleRate);
  for (let i = delaySamples; i < totalSamples; i++) {
    left[i] = Math.tanh(left[i] + right[i - delaySamples] * 0.16);
    right[i] = Math.tanh(right[i] + left[i - delaySamples] * 0.14);
  }

  const wavBuffer = encodeStereoWav16(left, right, sampleRate);
  return {
    blob: new Blob([wavBuffer], { type: 'audio/wav' }),
    durationSec,
    sampleRate,
    channels: 2,
  };
}

export function encodeStereoWav16(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): ArrayBuffer {
  const numChannels = 2;
  const numFrames = left.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }
  return buffer;
}

/**
 * Helper to silence unused import lint warnings when callers reuse analyzer helper.
 */
export { AudioMetricsProcessor };
