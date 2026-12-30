import type { ToneKind, ToneParams } from '@/engines/audio/toneGenerator';
import { Fields, Note, Pick, Slider } from '../controls';
import { defineTool } from '../types';

const KINDS: ReadonlyArray<readonly [ToneKind, string]> = [
  ['drone', 'Tanpura drone'],
  ['sine', 'Pure tone'],
  ['triangle', 'Triangle, soft'],
  ['square', 'Square, hollow'],
  ['saw', 'Saw, bright'],
  ['sweep', 'Sweep, low to high'],
  ['white', 'White noise'],
  ['pink', 'Pink noise, like rain'],
  ['brown', 'Brown noise, like a waterfall'],
  ['binaural', 'Binaural beat'],
];

const isNoise = (k: ToneKind) => k === 'white' || k === 'pink' || k === 'brown';
const NAMES = Object.fromEntries(KINDS) as Record<ToneKind, string>;

export const toneGen = defineTool<ToneParams>({
  input: 'none',
  defaults: { kind: 'drone', hz: 138.59, hz2: 6, seconds: 60, level: 0.6 },
  presets: [
    { label: 'Tanpura in C♯', values: { kind: 'drone', hz: 138.59, seconds: 60 } },
    { label: 'Tanpura in G', values: { kind: 'drone', hz: 196, seconds: 60 } },
    { label: 'A 440 tuning tone', values: { kind: 'sine', hz: 440, seconds: 10 } },
    { label: 'Sleep noise', values: { kind: 'brown', seconds: 600 } },
    { label: 'Speaker test sweep', values: { kind: 'sweep', hz: 20, hz2: 20000, seconds: 20 } },
    { label: 'Focus beat', values: { kind: 'binaural', hz: 200, hz2: 14, seconds: 300 } },
  ],
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Pick
          label="Sound"
          value={p.kind}
          options={KINDS}
          onChange={(kind) => set({ kind, ...(kind === 'sweep' && p.hz2 < 100 ? { hz: 40, hz2: 16000 } : kind === 'binaural' && p.hz2 > 40 ? { hz: 200, hz2: 8 } : {}) })}
        />
        {!isNoise(p.kind) && (
          <Slider label={p.kind === 'sweep' ? 'From' : p.kind === 'drone' ? 'Sa' : 'Pitch'} value={p.hz} min={20} max={p.kind === 'drone' ? 500 : 20000} step={0.01} unit="Hz" onChange={(hz) => set({ hz })} />
        )}
        {p.kind === 'sweep' && <Slider label="To" value={p.hz2} min={20} max={20000} step={1} unit="Hz" onChange={(hz2) => set({ hz2 })} />}
        {p.kind === 'binaural' && <Slider label="Beat between the ears" value={p.hz2} min={0.5} max={40} step={0.5} unit="Hz" onChange={(hz2) => set({ hz2 })} />}
        <Slider label="Length" value={p.seconds} min={1} max={1800} step={1} unit="s" onChange={(seconds) => set({ seconds })} />
        <Slider label="Level" value={p.level} min={0.05} max={1} percent onChange={(level) => set({ level })} />
      </Fields>
      {p.kind === 'binaural' && <Note>Binaural beats need headphones. Each ear gets a slightly different tone.</Note>}
      {p.kind === 'sweep' && <Note>Start with your speakers turned down. High tones can be loud.</Note>}
    </>
  ),
  action: 'Create',
  run: async ({ job, progress }, p) => {
    progress(null, 'Making the sound');
    const channels = await job('tone', p, 44100);
    const same = p.kind !== 'binaural' && p.kind !== 'drone' && !isNoise(p.kind);
    return { kind: 'audio', channels: same ? [channels[0]] : channels, sampleRate: 44100, name: NAMES[p.kind].split(',')[0], suffix: isNoise(p.kind) ? '' : `${Math.round(p.hz)} Hz` };
  },
});
