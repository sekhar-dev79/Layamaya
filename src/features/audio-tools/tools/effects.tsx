import { applyCreativeFxRack } from '@/engines/audio/advancedAudioTools';
import { transformSpeedAndReverb } from '@/engines/audio/audioToolsEngine';
import { REVERB_SPACES, type ReverbParams } from '@/engines/audio/reverb';
import type { SpatialParams } from '@/engines/audio/spatialAudio';
import { Choice, Fields, Pick, Slider } from '../controls';
import { OrbitView } from '../graphs';
import { toBuffer, toPcm } from '../pcm';
import { defineTool } from '../types';

export const speedReverb = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { speed: 0.84, reverb: 0.38, brightHz: 7500 },
  presets: [
    { label: 'Slowed + reverb', values: { speed: 0.84, reverb: 0.42, brightHz: 7200 } },
    { label: 'Deep slowed', values: { speed: 0.72, reverb: 0.56, brightHz: 5200 } },
    { label: 'Nightcore', values: { speed: 1.24, reverb: 0.12, brightHz: 16000 } },
    { label: 'Lo-fi warm', values: { speed: 0.9, reverb: 0.25, brightHz: 3600 } },
    { label: 'Late night drive', values: { speed: 0.8, reverb: 0.5, brightHz: 2600 } },
  ],
  Controls: ({ params: p, set }) => (
    <Fields>
      <Slider label="Speed" value={p.speed} min={0.5} max={1.8} step={0.01} unit="×" hint="The pitch moves with it, like a tape" onChange={(speed) => set({ speed })} />
      <Slider label="Reverb" value={p.reverb} min={0} max={1} percent onChange={(reverb) => set({ reverb })} />
      <Slider label="Cut highs above" value={p.brightHz} min={1500} max={18000} step={100} unit="Hz" hint="Lower sounds warmer" onChange={(brightHz) => set({ brightHz })} />
    </Fields>
  ),
  action: 'Create',
  run: async ({ input }, p) => {
    const out = await transformSpeedAndReverb(toBuffer(input), { speed: p.speed, reverbMix: p.reverb, warmthLowpassHz: p.brightHz });
    return {
      kind: 'audio', ...toPcm(out), suffix: p.speed < 0.97 ? 'slowed reverb' : p.speed > 1.03 ? 'sped up' : 'reverb',
      body: Math.round(input.channels[0].length / p.speed),
    };
  },
});

export const spatial8d = defineTool<SpatialParams>({
  input: 'single',
  selection: 'effect',
  defaults: { mode: '8d', orbitSec: 9, depth: 1, room: 0.25, bassBoostDb: 1.5 },
  presets: [
    { label: '8D', values: { mode: '8d', orbitSec: 9, depth: 1, room: 0.25, bassBoostDb: 1.5 } },
    { label: '16D', values: { mode: '16d', orbitSec: 10, depth: 1, room: 0.25, bassBoostDb: 1.5 } },
    { label: 'Fast', values: { mode: '8d', orbitSec: 5, depth: 1, room: 0.12, bassBoostDb: 3 } },
    { label: 'Calm', values: { mode: '8d', orbitSec: 16, depth: 0.8, room: 0.4, bassBoostDb: 1.5 } },
  ],
  Controls: ({ params: p, set }) => (
    <>
      <div className="tool-split">
        <OrbitView orbitSec={p.orbitSec} depth={p.depth} opposite={p.mode === '16d'} />
        <div>
          <Choice label="Movement" value={p.mode} options={[['8d', 'Whole song'], ['16d', 'Voice and music apart']]} onChange={(mode) => set({ mode })} />
          <Slider label="Time for one circle" value={p.orbitSec} min={3} max={30} step={0.5} unit="s" onChange={(orbitSec) => set({ orbitSec })} />
        </div>
      </div>
      <Fields>
        <Slider label="How far it moves" value={p.depth} min={0.3} max={1} percent onChange={(depth) => set({ depth })} />
        <Slider label="Room echo" value={p.room} min={0} max={1} percent onChange={(room) => set({ room })} />
        <Slider label="Bass" value={p.bassBoostDb} min={-3} max={8} step={0.5} unit="dB" onChange={(bassBoostDb) => set({ bassBoostDb })} />
      </Fields>
    </>
  ),
  action: (p) => `Make it ${p.mode === '16d' ? '16D' : '8D'}`,
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Moving the song around you');
    const out = await job('spatial', input.channels[0], input.channels[1] ?? null, input.sampleRate, p);
    return {
      kind: 'audio', channels: [out.left, out.right], sampleRate: input.sampleRate, suffix: p.mode,
      note: 'Listen with headphones. On a speaker you will not hear the movement.',
    };
  },
});

export const reverb = defineTool<ReverbParams>({
  input: 'single',
  selection: 'effect',
  defaults: REVERB_SPACES['Concert hall'],
  presets: Object.entries(REVERB_SPACES).map(([label, values]) => ({ label, values })),
  Controls: ({ params: p, set }) => (
    <Fields>
      <Slider label="Amount" value={p.mix} min={0} max={1} percent onChange={(mix) => set({ mix })} />
      <Slider label="Fades out in" value={p.decaySec} min={0.2} max={12} step={0.1} unit="s" onChange={(decaySec) => set({ decaySec })} />
      <Slider label="Size of the space" value={p.size} min={0} max={1} percent onChange={(size) => set({ size })} />
      <Slider label="Soft walls" value={p.damping} min={0} max={0.95} percent hint="Curtains and people soak up the highs" onChange={(damping) => set({ damping })} />
      <Slider label="Delay before it starts" value={p.preDelayMs} min={0} max={200} step={1} unit="ms" onChange={(preDelayMs) => set({ preDelayMs })} />
      <Slider label="Keep bass dry below" value={p.lowCutHz} min={20} max={600} step={10} unit="Hz" onChange={(lowCutHz) => set({ lowCutHz })} />
      <Slider label="Stereo width" value={p.width} min={0} max={1} percent onChange={(width) => set({ width })} />
    </Fields>
  ),
  action: 'Add reverb',
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Building the space');
    return { kind: 'audio', channels: await job('reverb', input.channels, input.sampleRate, p), sampleRate: input.sampleRate, suffix: 'reverb', body: input.channels[0].length };
  },
});

const DRY = {
  tone: 'full' as 'full' | 'radio' | 'telephone' | 'underwater',
  delayMs: 280, feedback: 0.4, delayMix: 0, chorus: 0, tremoloHz: 0, tremoloDepth: 0.5, lofi: 0,
  drive: 0, phaser: 0, flanger: 0, wobble: 0, vinyl: 0,
};

export const fxStudio = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { ...DRY, delayMix: 0.32, chorus: 0.3 },
  presets: [
    { label: 'Dreamy echo', values: { ...DRY, delayMs: 340, feedback: 0.5, delayMix: 0.42, chorus: 0.25 } },
    { label: 'Old vinyl', values: { ...DRY, vinyl: 0.7, wobble: 0.35, drive: 0.12, lofi: 0 } },
    { label: 'Cassette', values: { ...DRY, wobble: 0.6, drive: 0.3, chorus: 0.12, tone: 'radio' } },
    { label: 'Psychedelic', values: { ...DRY, phaser: 0.8, delayMs: 420, feedback: 0.45, delayMix: 0.22 } },
    { label: 'Jet flanger', values: { ...DRY, flanger: 0.85 } },
    { label: 'Overdrive', values: { ...DRY, drive: 0.75 } },
    { label: 'Radio', values: { ...DRY, tone: 'radio', lofi: 0.15, drive: 0.2 } },
    { label: '8-bit', values: { ...DRY, lofi: 0.72 } },
    { label: 'Underwater', values: { ...DRY, tone: 'underwater', delayMix: 0.2, chorus: 0.45 } },
    { label: 'Tremolo', values: { ...DRY, tremoloHz: 5.2, tremoloDepth: 0.8 } },
  ],
  Controls: ({ params: p, set }) => (
    <>
      <h3>Color</h3>
      <Fields>
        <Slider label="Drive" value={p.drive} min={0} max={1} percent onChange={(drive) => set({ drive })} />
        <Slider label="Lo-fi crush" value={p.lofi} min={0} max={1} percent onChange={(lofi) => set({ lofi })} />
        <Slider label="Tape wobble" value={p.wobble} min={0} max={1} percent onChange={(wobble) => set({ wobble })} />
        <Slider label="Vinyl crackle" value={p.vinyl} min={0} max={1} percent onChange={(vinyl) => set({ vinyl })} />
        <Pick label="Heard through" value={p.tone} options={[['full', 'Nothing'], ['radio', 'Old radio'], ['telephone', 'Telephone'], ['underwater', 'Water']]} onChange={(tone) => set({ tone })} />
      </Fields>
      <h3>Movement</h3>
      <Fields>
        <Slider label="Chorus" value={p.chorus} min={0} max={1} percent onChange={(chorus) => set({ chorus })} />
        <Slider label="Phaser" value={p.phaser} min={0} max={1} percent onChange={(phaser) => set({ phaser })} />
        <Slider label="Flanger" value={p.flanger} min={0} max={1} percent onChange={(flanger) => set({ flanger })} />
        <Slider label="Tremolo speed" value={p.tremoloHz} min={0} max={14} step={0.1} unit="Hz" onChange={(tremoloHz) => set({ tremoloHz })} />
        {p.tremoloHz > 0 && <Slider label="Tremolo depth" value={p.tremoloDepth} min={0} max={1} percent onChange={(tremoloDepth) => set({ tremoloDepth })} />}
      </Fields>
      <h3>Echo</h3>
      <Fields>
        <Slider label="Amount" value={p.delayMix} min={0} max={0.85} percent onChange={(delayMix) => set({ delayMix })} />
        <Slider label="Time between echoes" value={p.delayMs} min={40} max={1200} step={10} unit="ms" onChange={(delayMs) => set({ delayMs })} />
        <Slider label="Repeats" value={p.feedback} min={0} max={0.78} percent onChange={(feedback) => set({ feedback })} />
      </Fields>
    </>
  ),
  action: 'Apply effects',
  run: async ({ input, job, progress, signal }, p) => {
    progress(null, 'Applying effects');
    const colored = p.drive + p.phaser + p.flanger + p.wobble + p.vinyl > 0.01
      ? await job('characterFx', input.channels, input.sampleRate, { drive: p.drive, phaser: p.phaser, flanger: p.flanger, wobble: p.wobble, vinyl: p.vinyl })
      : input.channels;
    signal.throwIfAborted();
    const out = await applyCreativeFxRack(toBuffer({ channels: colored, sampleRate: input.sampleRate }), {
      delayMs: p.delayMs, delayFeedback: p.feedback, delayMix: p.delayMix, chorusDepth: p.chorus,
      tremoloHz: p.tremoloHz, tremoloDepth: p.tremoloDepth, lofiCrush: p.lofi, toneMode: p.tone,
    });
    return { kind: 'audio', ...toPcm(out), suffix: 'fx', body: input.channels[0].length };
  },
});

