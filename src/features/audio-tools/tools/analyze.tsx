import { analyzeAudioMetrics } from '@/engines/audio/advancedAudioTools';
import { Fields, Note, Pick, Slider } from '../controls';
import { defineTool } from '../types';
import { ChordReport, FactsReport, MelodyReport, SpectrogramReport, type ChordData, type MelodyData, type SongFacts } from './reports';

export const bpmKey = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  defaults: {},
  auto: true,
  action: 'Analyze again',
  Report: FactsReport,
  run: async ({ input, source, job, progress }) => {
    progress(5, 'Finding the beat');
    const grid = await job('beatGrid', input.channels, input.sampleRate);
    progress(40, 'Finding the key');
    const harmony = await job('harmony', input.channels, input.sampleRate, grid.beats);
    progress(75, 'Measuring loudness');
    const loud = await job('loudness', input.channels, input.sampleRate);
    const m = analyzeAudioMetrics(source.buffer!);
    const data: SongFacts = {
      bpm: grid.bpm || m.estimatedBpm, key: harmony.key, loud, crestDb: m.crestDb,
      stereo: input.channels.length < 2 || m.stereoCorrelation > 0.98 ? 'Mono' : m.stereoCorrelation > 0.8 ? 'Narrow' : m.stereoCorrelation > 0.3 ? 'Normal' : 'Wide',
      correlation: m.stereoCorrelation, chroma: m.chroma,
    };
    return { kind: 'report', data };
  },
});

export const chords = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  defaults: {},
  auto: true,
  action: 'Listen again',
  Report: ChordReport,
  run: async ({ input, job, progress }) => {
    progress(5, 'Finding the beat');
    const grid = await job('beatGrid', input.channels, input.sampleRate);
    progress(45, 'Listening to the chords');
    const { key, chords: found } = await job('harmony', input.channels, input.sampleRate, grid.beats);
    if (!found.some((c) => c.name)) throw new Error('No chords were found. This works best on songs with guitar, piano or other harmony instruments.');
    const data: ChordData = { key, bpm: grid.bpm, chords: found.filter((c) => c.end - c.start > 0.15) };
    return { kind: 'report', data };
  },
});

const INSTRUMENTS: ReadonlyArray<readonly [number, string]> = [
  [0, 'Piano'], [24, 'Guitar'], [40, 'Violin'], [73, 'Flute'], [104, 'Sitar'], [56, 'Trumpet'], [32, 'Bass'], [80, 'Synth lead'],
];

export const midi = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  defaults: { minNoteSec: 0.09, bpm: 0, program: 0 },
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Ignore notes shorter than" value={p.minNoteSec} min={0.04} max={0.5} step={0.01} unit="s" onChange={(minNoteSec) => set({ minNoteSec })} />
        <Slider label="Tempo" value={p.bpm} min={0} max={240} step={1} unit="BPM" hint="0 finds it for you" onChange={(bpm) => set({ bpm })} />
        <Pick label="Instrument in the file" value={p.program} options={INSTRUMENTS} onChange={(program) => set({ program })} />
      </Fields>
      <Note>Works on one voice or instrument at a time: humming, singing, flute, violin. For a full song, take out the vocals first with the Stem Mixer.</Note>
    </>
  ),
  action: 'Find the notes',
  Report: MelodyReport,
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Following the melody');
    const notes = await job('melody', input.channels, input.sampleRate, p.minNoteSec);
    if (!notes.length) throw new Error('No clear melody was found. Use a recording with one voice or instrument and little background sound.');
    const bpm = p.bpm >= 20 ? p.bpm : (await job('beatGrid', input.channels, input.sampleRate)).bpm || 120;
    const data: MelodyData = { notes, bpm, seconds: input.channels[0].length / input.sampleRate, program: p.program };
    return { kind: 'report', data };
  },
});

export const spectrogram = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  defaults: { maxHz: 18000 },
  Controls: ({ params: p, set }) => (
    <Pick label="Show up to" value={p.maxHz} options={[[18000, '18 kHz, everything'], [8000, '8 kHz, voices'], [4000, '4 kHz, melody']]} onChange={(maxHz) => set({ maxHz })} />
  ),
  auto: true,
  action: 'Draw again',
  Report: SpectrogramReport,
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Drawing');
    return { kind: 'report', data: await job('spectrogram', input.channels, input.sampleRate, p.maxHz) };
  },
});
