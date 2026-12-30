import { resampleAudioBuffer } from '@/engines/audio/audioToolsEngine';
import { encodeAudio } from '@/engines/export/audioEncoder';
import { convertOrExtractAudioWithFfmpeg } from '@/engines/export/ffmpegAudio';
import { formatBytes, sanitizeFilename } from '@/utils/format';
import { getFileExtension } from '@/utils/sanitization';
import { slicePcm, toBuffer, toPcm } from '../pcm';
import { isLossless } from '../saveFormats';
import { defineTool, type ToolOutput, type ToolRun } from '../types';
import { bitrateForSize, type ConvertParams } from './bitrate';
import { ConvertControls } from './ConvertControls';

const DEFAULTS: ConvertParams = { goal: 'quality', format: 'mp3', bitrate: 192, sampleRate: 44100, channels: 2, sizeMb: 16 };
async function convertSource(run: ToolRun, p: ConvertParams): Promise<ToolOutput> {
  const { source, range, signal, progress } = run;
  const total = source.buffer?.duration ?? 0;
  const partial = total > 0 && range.end - range.start < total - 0.02;
  const seconds = partial ? range.end - range.start : total;
  const { sampleRate } = p;
  let { format, bitrate, channels } = p;
  if (p.goal === 'size') {
    if (!seconds) throw new Error('This file is too large to measure. Choose a quality instead of a size.');
    const best = bitrateForSize(p.sizeMb, seconds);
    if (!best) throw new Error(`Even the lowest quality is larger than ${p.sizeMb} MB. Split the file into parts, or allow a larger size.`);
    format = 'mp3';
    bitrate = best;
    // Below 80 kbps, mono sounds far better than thin stereo
    channels = best <= 64 ? 1 : channels;
  }
  let blob: Blob;
  if (source.buffer) {
    progress(null, 'Reading the sound');
    const whole = toPcm(source.buffer);
    let buffer = toBuffer(partial ? slicePcm(whole, range) : whole);
    if (buffer.sampleRate !== sampleRate || (channels === 1 && buffer.numberOfChannels > 1)) buffer = await resampleAudioBuffer(buffer, sampleRate, channels === 1);
    const pcm = toPcm(buffer);
    blob = await encodeAudio(pcm.channels, pcm.sampleRate, { format, bitrateKbps: bitrate, signal, onProgress: progress });
  } else {
    ({ blob } = await convertOrExtractAudioWithFfmpeg({
      inputBlob: source.file, inputExt: getFileExtension(source.file.name), outputFormat: format, bitrateKbps: bitrate, sampleRate, channels, signal, onProgress: progress,
    }));
  }
  const kind = isLossless(format) ? format.toUpperCase() : `${format.toUpperCase()} at ${bitrate} kbps`;
  return {
    kind: 'file',
    file: { name: `${sanitizeFilename(source.name)}.${format}`, blob, durationSec: seconds },
    note: `${kind}, ${channels === 1 ? 'mono' : 'stereo'}. ${formatBytes(source.file.size)} became ${formatBytes(blob.size)}.`,
  };
}

export const compress = defineTool<ConvertParams>({
  input: 'single',
  selection: 'export',
  allowHuge: true,
  defaults: DEFAULTS,
  Controls: ConvertControls,
  action: 'Convert',
  run: convertSource,
});

export const videoToAudio = defineTool<ConvertParams>({
  input: 'video',
  selection: 'export',
  allowHuge: true,
  defaults: { ...DEFAULTS, sampleRate: 48000, bitrate: 256 },
  Controls: ConvertControls,
  action: 'Get the audio',
  run: convertSource,
});
