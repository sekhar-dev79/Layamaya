import { cutOutAudioRange, detectSilences, reduceNoiseClean, removeSilences } from '@/engines/audio/advancedAudioTools';
import { createRingtoneClip, trimAudioBuffer } from '@/engines/audio/audioToolsEngine';
import type { RepairParams } from '@/engines/audio/repair';
import { cutPart, planSplit, type SplitParams } from '@/engines/audio/splitAudio';
import { encodeAudio } from '@/engines/export/audioEncoder';
import type { AudioOutputFormat } from '@/engines/export/ffmpegAudio';
import { sanitizeFilename } from '@/utils/format';
import { Choice, Fields, Note, Pick, Slider, Toggle } from '../controls';
import { toBuffer, toPcm } from '../pcm';
import { BITRATES, FORMATS, isLossless } from '../saveFormats';
import { defineTool, type NamedFile } from '../types';

export const trim = defineTool({
  input: 'single',
  selection: 'always',
  defaults: { mode: 'keep' as 'keep' | 'cut', fadeIn: 0, fadeOut: 0, joinMs: 40 },
  wave: (p) => p.mode,
  Controls: ({ params: p, set }) => (
    <>
      <Choice label="The selected part" value={p.mode} options={[['keep', 'Keep it'], ['cut', 'Take it out']]} onChange={(mode) => set({ mode })} />
      <Fields>
        {p.mode === 'keep' ? (
          <>
            <Slider label="Fade in" value={p.fadeIn} min={0} max={10} step={0.1} unit="s" onChange={(fadeIn) => set({ fadeIn })} />
            <Slider label="Fade out" value={p.fadeOut} min={0} max={10} step={0.1} unit="s" onChange={(fadeOut) => set({ fadeOut })} />
          </>
        ) : (
          <Slider label="Blend the join" value={p.joinMs} min={0} max={1000} step={10} unit="ms" onChange={(joinMs) => set({ joinMs })} />
        )}
      </Fields>
    </>
  ),
  action: (p) => (p.mode === 'cut' ? 'Remove selected part' : 'Trim to selection'),
  run: async ({ source, range }, p) => {
    const buffer = source.buffer!;
    const out =
      p.mode === 'cut'
        ? cutOutAudioRange(buffer, { startSec: range.start, endSec: range.end, crossfadeMs: p.joinMs })
        : trimAudioBuffer(buffer, {
            startSec: range.start,
            endSec: range.end,
            // A few milliseconds are always faded, so a cut in mid-wave never clicks
            fadeInSec: Math.max(0.004, p.fadeIn),
            fadeOutSec: Math.max(0.004, p.fadeOut),
          });
    return { kind: 'audio', channels: out.channels, sampleRate: out.sampleRate, suffix: p.mode === 'cut' ? 'edited' : 'trimmed' };
  },
});

export const silenceTrim = defineTool({
  input: 'single',
  selection: 'none',
  defaults: { thresholdDb: -38, minSec: 0.6, keepSec: 0.12 },
  presets: [
    { label: 'Podcast', values: { thresholdDb: -38, minSec: 0.6, keepSec: 0.12 } },
    { label: 'Tight and fast', values: { thresholdDb: -34, minSec: 0.25, keepSec: 0.05 } },
    { label: 'Only long gaps', values: { thresholdDb: -44, minSec: 2, keepSec: 0.3 } },
  ],
  wave: () => 'view',
  marks: (source, p) =>
    detectSilences(toPcm(source.buffer!).channels, source.buffer!.sampleRate, { thresholdDb: p.thresholdDb, minDurationSec: p.minSec }),
  Controls: ({ params: p, set, source }) => {
    const gaps = source?.buffer
      ? detectSilences(toPcm(source.buffer).channels, source.buffer.sampleRate, { thresholdDb: p.thresholdDb, minDurationSec: p.minSec })
      : null;
    const saved = gaps?.reduce((n, g) => n + Math.max(0, g.endSec - g.startSec - 2 * p.keepSec), 0) ?? 0;
    return (
      <>
        <Fields>
          <Slider label="Counts as silence below" value={p.thresholdDb} min={-64} max={-14} step={1} unit="dB" onChange={(thresholdDb) => set({ thresholdDb })} />
          <Slider label="Only gaps longer than" value={p.minSec} min={0.15} max={5} step={0.05} unit="s" onChange={(minSec) => set({ minSec })} />
          <Slider label="Leave this much on each side" value={p.keepSec} min={0} max={0.5} step={0.01} unit="s" onChange={(keepSec) => set({ keepSec })} />
        </Fields>
        {gaps && (
          <Note>
            {gaps.length === 0
              ? 'No gaps found. Raise the silence level or shorten the gap length.'
              : `${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'} marked in red. Cutting them saves ${saved.toFixed(1)} seconds.`}
          </Note>
        )}
      </>
    );
  },
  action: 'Remove the gaps',
  run: async ({ input }, p) => {
    const gaps = detectSilences(input.channels, input.sampleRate, { thresholdDb: p.thresholdDb, minDurationSec: p.minSec });
    if (!gaps.length) throw new Error('No gaps were found with these settings.');
    const out = removeSilences(input.channels, input.sampleRate, gaps, p.keepSec);
    if (out.durationSec < 0.05) throw new Error('Everything here counts as silence. Lower the silence level.');
    return {
      kind: 'audio', channels: out.channels, sampleRate: out.sampleRate, suffix: 'no gaps',
      note: `${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'} removed, ${out.removedSec.toFixed(1)} seconds shorter.`,
    };
  },
});

export const ringtone = defineTool({
  input: 'single',
  selection: 'always',
  startRange: (total) => ({ start: 0, end: Math.min(30, total) }),
  defaults: { loop: true, blendSec: 0.6, fadeIn: 0.1, fadeOut: 1, phone: 'any' as 'any' | 'iphone' },
  Controls: ({ params: p, set, range, setRange, source }) => {
    const total = source?.buffer?.duration ?? 60;
    return (
      <>
        <div className="tool-presets" role="group" aria-label="Length">
          {[15, 20, 30, 40, 60].filter((s) => s < total).map((sec) => (
            <button key={sec} type="button" aria-pressed={Math.abs(range.end - range.start - sec) < 0.06} onClick={() => {
              const start = Math.min(range.start, Math.max(0, total - sec));
              setRange(start, start + sec);
            }}>
              {sec} seconds
            </button>
          ))}
        </div>
        <Choice label="For" value={p.phone} options={[['any', 'Any phone'], ['iphone', 'iPhone (.m4r)']]} onChange={(phone) => set({ phone })} />
        <Toggle label="Repeat without a gap" hint="Blends the end into the start" checked={p.loop} onChange={(loop) => set({ loop })} />
        <Fields>
          {p.loop ? (
            <Slider label="Blend length" value={p.blendSec} min={0.1} max={3} step={0.1} unit="s" onChange={(blendSec) => set({ blendSec })} />
          ) : (
            <>
              <Slider label="Fade in" value={p.fadeIn} min={0} max={5} step={0.1} unit="s" onChange={(fadeIn) => set({ fadeIn })} />
              <Slider label="Fade out" value={p.fadeOut} min={0} max={5} step={0.1} unit="s" onChange={(fadeOut) => set({ fadeOut })} />
            </>
          )}
        </Fields>
        {p.phone === 'iphone' && range.end - range.start > 30.05 && <Note>iPhone ringtones can be 30 seconds at most. Yours will be cut to 30.</Note>}
      </>
    );
  },
  action: 'Make ringtone',
  run: async ({ source, range, signal, progress }, p) => {
    const iphone = p.phone === 'iphone';
    const end = iphone ? Math.min(range.end, range.start + 30) : range.end;
    const clip = createRingtoneClip(source.buffer!, {
      startSec: range.start, endSec: end, fadeInSec: Math.max(0.004, p.fadeIn), fadeOutSec: Math.max(0.004, p.fadeOut),
      seamlessLoop: p.loop, loopCrossfadeSec: Math.min(p.blendSec, (end - range.start) / 3),
    });
    if (!iphone) return { kind: 'audio', channels: clip.channels, sampleRate: clip.sampleRate, suffix: 'ringtone' };
    const blob = await encodeAudio(clip.channels, clip.sampleRate, { format: 'm4a', bitrateKbps: 192, signal, onProgress: progress });
    return {
      kind: 'file',
      file: { name: `${sanitizeFilename(source.name)}.m4r`, blob, durationSec: clip.durationSec },
      note: 'On iPhone, open the file in GarageBand and share it as a ringtone. On a Mac, drag it onto your iPhone in Finder.',
    };
  },
});

export const splitter = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  markKind: 'split',
  defaults: {
    mode: 'silence' as SplitParams['mode'], thresholdDb: -42, minGapSec: 1.2, minPartSec: 5, everySec: 300, parts: 4,
    format: 'mp3' as AudioOutputFormat, bitrate: 192,
  },
  marks: (source, p) =>
    planSplit(toPcm(source.buffer!).channels, source.buffer!.sampleRate, p).slice(1).map((x) => ({ startSec: x.startSec, endSec: x.startSec })),
  Controls: ({ params: p, set, source }) => {
    const count = source?.buffer ? planSplit(toPcm(source.buffer).channels, source.buffer.sampleRate, p).length : null;
    return (
      <>
        <Choice label="Split" value={p.mode} options={[['silence', 'At pauses'], ['length', 'Every few minutes'], ['parts', 'Into equal parts']]} onChange={(mode) => set({ mode })} />
        <Fields>
          {p.mode === 'silence' && (
            <>
              <Slider label="Counts as a pause below" value={p.thresholdDb} min={-64} max={-14} step={1} unit="dB" onChange={(thresholdDb) => set({ thresholdDb })} />
              <Slider label="Pause of at least" value={p.minGapSec} min={0.3} max={6} step={0.1} unit="s" onChange={(minGapSec) => set({ minGapSec })} />
              <Slider label="Shortest part" value={p.minPartSec} min={0.5} max={120} step={0.5} unit="s" onChange={(minPartSec) => set({ minPartSec })} />
            </>
          )}
          {p.mode === 'length' && <Slider label="Length of each part" value={p.everySec} min={5} max={3600} step={5} unit="s" onChange={(everySec) => set({ everySec })} />}
          {p.mode === 'parts' && <Slider label="Number of parts" value={p.parts} min={2} max={30} step={1} onChange={(parts) => set({ parts })} />}
          <Pick label="Save parts as" value={p.format} options={FORMATS} onChange={(format) => set({ format })} />
          {!isLossless(p.format) && <Pick label="Quality" value={p.bitrate} options={BITRATES} onChange={(bitrate) => set({ bitrate })} />}
        </Fields>
        {count !== null && <Note>{count < 2 ? 'These settings find only one part. Try a shorter pause or a higher level.' : `Makes ${count} files, marked on the waveform.`}</Note>}
      </>
    );
  },
  action: 'Split into files',
  run: async ({ input, source, signal, progress }, p) => {
    const parts = planSplit(input.channels, input.sampleRate, p);
    if (parts.length < 2) throw new Error('Only one part was found. Try a shorter pause, or split by length instead.');
    const files: NamedFile[] = [];
    const digits = String(parts.length).length;
    for (const [i, part] of parts.entries()) {
      progress((i / parts.length) * 100, `Writing part ${i + 1} of ${parts.length}`);
      const channels = cutPart(input.channels, input.sampleRate, part);
      const blob = await encodeAudio(channels, input.sampleRate, { format: p.format, bitrateKbps: p.bitrate, signal });
      files.push({ name: `${sanitizeFilename(source.name)}_${String(i + 1).padStart(Math.max(2, digits), '0')}.${p.format}`, blob, durationSec: part.endSec - part.startSec });
    }
    return { kind: 'files', files, zipName: `${sanitizeFilename(source.name)}_parts.zip` };
  },
});

export const noiseReduce = defineTool({
  input: 'single',
  // The selection marks the noise. The whole song is always cleaned
  selection: 'always',
  defaults: { sample: false, strength: 0.7, floorDb: -24, rumbleHz: 80, humHz: 0 as 0 | 50 | 60, sibilance: 0.2, clarity: 1.5 },
  presets: [
    { label: 'Voice memo', values: { strength: 0.75, floorDb: -26, rumbleHz: 90, humHz: 0, sibilance: 0.2, clarity: 2.5 } },
    { label: 'Fan or AC', values: { strength: 0.85, floorDb: -28, rumbleHz: 110, humHz: 50, sibilance: 0.1, clarity: 2 } },
    { label: 'Tape hiss', values: { strength: 0.6, floorDb: -20, rumbleHz: 30, humHz: 0, sibilance: 0.15, clarity: 0 } },
    { label: 'Gentle, for music', values: { strength: 0.35, floorDb: -14, rumbleHz: 25, humHz: 0, sibilance: 0, clarity: 0 } },
  ],
  wave: (p) => (p.sample ? 'noise' : 'view'),
  Controls: ({ params: p, set }) => (
    <>
      <Toggle label="I will mark a moment of only noise" hint="Best result: select a second or two where nobody speaks" checked={p.sample} onChange={(sample) => set({ sample })} />
      <Fields>
        <Slider label="Strength" value={p.strength} min={0} max={1} percent onChange={(strength) => set({ strength })} />
        <Slider label="Lower noise by up to" value={-p.floorDb} min={6} max={40} step={1} unit="dB" onChange={(v) => set({ floorDb: -v })} />
        <Slider label="Cut rumble below" value={p.rumbleHz} min={0} max={160} step={5} unit="Hz" onChange={(rumbleHz) => set({ rumbleHz })} />
        <Pick<0 | 50 | 60> label="Electric hum" value={p.humHz} options={[[0, 'None'], [50, '50 Hz (India, Europe)'], [60, '60 Hz (Americas)']]} onChange={(humHz) => set({ humHz })} />
        <Slider label="Soften sharp S sounds" value={p.sibilance} min={0} max={1} percent onChange={(sibilance) => set({ sibilance })} />
        <Slider label="Lift the voice" value={p.clarity} min={0} max={6} step={0.5} unit="dB" onChange={(clarity) => set({ clarity })} />
      </Fields>
    </>
  ),
  action: 'Clean up',
  run: async ({ input, range, source, job, progress, signal }, p) => {
    const marked = p.sample && range.end - range.start < source.buffer!.duration - 0.05;
    if (p.sample && !marked) throw new Error('Drag on the waveform to select a moment with only noise, or switch that option off.');
    progress(null, 'Lowering the noise');
    const cleaned = p.strength > 0.01 ? await job('denoise', input.channels, input.sampleRate, {
      strength: p.strength,
      noiseFloorDb: p.floorDb,
      ...(marked ? { noiseStartSec: range.start, noiseEndSec: range.end } : {}),
    }) : input.channels;
    signal.throwIfAborted();
    const out = await reduceNoiseClean(toBuffer({ channels: cleaned, sampleRate: input.sampleRate }), {
      strength: 0, noiseFloorDb: p.floorDb, rumbleCutHz: p.rumbleHz, humNotchHz: p.humHz, deEsser: p.sibilance, voiceClarity: p.clarity,
    });
    return { kind: 'audio', ...toPcm(out), suffix: 'clean' };
  },
});

export const repair = defineTool<RepairParams>({
  input: 'single',
  selection: 'effect',
  defaults: { removeDc: true, declick: 0.55, declip: true, clipLevel: 0.985 },
  presets: [
    { label: 'Old record', values: { declick: 0.75, declip: false, removeDc: true } },
    { label: 'Clipped recording', values: { declick: 0, declip: true, clipLevel: 0.97, removeDc: true } },
    { label: 'Both', values: { declick: 0.55, declip: true, clipLevel: 0.985, removeDc: true } },
  ],
  ready: (p) => p.removeDc || p.declip || p.declick > 0.01,
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Remove clicks and pops" value={p.declick} min={0} max={1} percent hint="Too high can soften drums" onChange={(declick) => set({ declick })} />
        {p.declip && <Slider label="Counts as clipped above" value={p.clipLevel} min={0.8} max={0.999} step={0.001} percent hint="Share of the loudest peak" onChange={(clipLevel) => set({ clipLevel })} />}
      </Fields>
      <Toggle label="Rebuild clipped peaks" hint="Rounds off tops that were chopped flat" checked={p.declip} onChange={(declip) => set({ declip })} />
      <Toggle label="Center the waveform" hint="Removes a constant offset some recorders add" checked={p.removeDc} onChange={(removeDc) => set({ removeDc })} />
    </>
  ),
  action: 'Repair',
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Looking for damage');
    const out = await job('repair', input.channels, input.sampleRate, p);
    const found = [
      out.clicksFixed && `${out.clicksFixed} ${out.clicksFixed === 1 ? 'click' : 'clicks'}`,
      out.clippedFixed && `${out.clippedFixed} clipped ${out.clippedFixed === 1 ? 'peak' : 'peaks'}`,
    ].filter(Boolean);
    return {
      kind: 'audio', channels: out.channels, sampleRate: input.sampleRate, suffix: 'repaired',
      note: found.length ? `Fixed ${found.join(' and ')}.` : 'No clicks or clipped peaks were found with these settings.',
    };
  },
});
