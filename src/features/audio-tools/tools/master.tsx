import { EQ_PRESETS, processStereoUtility, processTenBandEqMaster } from '@/engines/audio/advancedAudioTools';
import { boostNormalizeReverse, mergeAudioBuffers, mixAudioTracks } from '@/engines/audio/audioToolsEngine';
import { dbToGain } from '@/engines/audio/biquad';
import { DYNAMICS_PRESETS, type DuckParams, type DynamicsParams } from '@/engines/audio/dynamics';
import { LOUDNESS_TARGETS } from '@/engines/audio/loudness';
import { Choice, Fields, Note, Slider, Toggle } from '../controls';
import { DynamicsGraph, EqGraph } from '../graphs';
import { toBuffer, toPcm } from '../pcm';
import { defineTool } from '../types';

const signed = (v: number, digits = 1) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;

export const eqMaster = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { bands: [...EQ_PRESETS.Flat], width: 1, glue: false, ceilingDb: -0.5 },
  presets: Object.entries(EQ_PRESETS).map(([label, bands]) => ({ label, values: { bands } })),
  ready: (p) => p.bands.some((b) => b !== 0) || p.width !== 1 || p.glue,
  Controls: ({ params: p, set }) => (
    <>
      <EqGraph bands={p.bands} onChange={(bands) => set({ bands })} />
      <Fields>
        <Slider label="Stereo width" value={p.width} min={0} max={2} percent hint="100% leaves it as it is" onChange={(width) => set({ width })} />
        <Slider label="Never louder than" value={p.ceilingDb} min={-6} max={0} step={0.1} unit="dB" onChange={(ceilingDb) => set({ ceilingDb })} />
      </Fields>
      <Toggle label="Glue the mix together" hint="Gentle compression over everything" checked={p.glue} onChange={(glue) => set({ glue })} />
    </>
  ),
  action: 'Apply EQ',
  run: async ({ input }, p) => {
    const out = await processTenBandEqMaster(toBuffer(input), { bandsDb: p.bands, stereoWidth: p.width, compress: p.glue, ceilingDb: p.ceilingDb });
    return { kind: 'audio', ...toPcm(out), suffix: 'eq' };
  },
});

export const loudness = defineTool({
  input: 'single',
  selection: 'none',
  wave: () => 'view',
  defaults: { lufs: -14, peakDb: -1 },
  presets: LOUDNESS_TARGETS.map((t) => ({ label: t.label, values: { lufs: t.lufs, peakDb: t.peak } })),
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Loudness" value={p.lufs} min={-30} max={-6} step={0.5} unit="LUFS" hint="Closer to 0 is louder" onChange={(lufs) => set({ lufs })} />
        <Slider label="Highest peak" value={p.peakDb} min={-6} max={0} step={0.1} unit="dBTP" onChange={(peakDb) => set({ peakDb })} />
      </Fields>
      <Note>Streaming apps turn loud songs down. Matching their level keeps your song as punchy as you made it.</Note>
    </>
  ),
  action: (p) => `Set to ${p.lufs} LUFS`,
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Measuring and leveling');
    const { channels, before, after } = await job('normalizeLoudness', input.channels, input.sampleRate, p.lufs, p.peakDb);
    const short = p.lufs - after.integrated > 0.7;
    return {
      kind: 'audio', channels, sampleRate: input.sampleRate, suffix: `${p.lufs} LUFS`,
      note: `From ${before.integrated.toFixed(1)} to ${after.integrated.toFixed(1)} LUFS, with peaks at ${after.truePeakDb.toFixed(1)} dBTP.${short ? ' It could not go louder without crushing the peaks.' : ''}`,
    };
  },
});

export const dynamics = defineTool<DynamicsParams>({
  input: 'single',
  selection: 'effect',
  defaults: DYNAMICS_PRESETS.Voice,
  presets: Object.entries(DYNAMICS_PRESETS).map(([label, values]) => ({ label, values })),
  Controls: ({ params: p, set }) => (
    <>
      <div className="tool-split">
        <DynamicsGraph params={p} />
        <div>
          <Slider label="Turn down above" value={p.thresholdDb} min={-60} max={0} step={1} unit="dB" onChange={(thresholdDb) => set({ thresholdDb })} />
          <Slider label="How firmly" value={p.ratio} min={1} max={20} step={0.5} unit=": 1" onChange={(ratio) => set({ ratio })} />
          <Slider label="Raise everything by" value={p.makeupDb} min={0} max={18} step={0.5} unit="dB" onChange={(makeupDb) => set({ makeupDb })} />
        </div>
      </div>
      <Fields>
        <Slider label="Mute below" value={p.gateDb} min={-90} max={-20} step={1} unit="dB" hint="-90 switches this off" onChange={(gateDb) => set({ gateDb })} />
        <Slider label="Soft knee" value={p.kneeDb} min={0} max={24} step={1} unit="dB" onChange={(kneeDb) => set({ kneeDb })} />
        <Slider label="Reacts in" value={p.attackMs} min={0.1} max={100} step={0.1} unit="ms" hint="Slower keeps drum hits sharp" onChange={(attackMs) => set({ attackMs })} />
        <Slider label="Lets go in" value={p.releaseMs} min={10} max={1000} step={10} unit="ms" onChange={(releaseMs) => set({ releaseMs })} />
        <Slider label="Mix" value={p.mix} min={0} max={1} percent onChange={(mix) => set({ mix })} />
      </Fields>
    </>
  ),
  action: 'Compress',
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Evening out the levels');
    const out = await job('dynamics', input.channels, input.sampleRate, p);
    return {
      kind: 'audio', channels: out.channels, sampleRate: input.sampleRate, suffix: 'compressed',
      note: `Turned down by up to ${Math.min(60, out.maxReductionDb).toFixed(1)} dB at the loudest moments.`,
    };
  },
});

export const boost = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { gainDb: 3, normalize: true, limit: true, reverse: false },
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Volume" value={p.gainDb} min={-12} max={18} step={0.5} unit="dB" onChange={(gainDb) => set({ gainDb })} />
      </Fields>
      <Toggle label="Bring peaks to full level first" checked={p.normalize} onChange={(normalize) => set({ normalize })} />
      <Toggle label="Protect from distortion" hint="Eases the loudest peaks down instead of chopping them" checked={p.limit} onChange={(limit) => set({ limit })} />
      <Toggle label="Play backwards" checked={p.reverse} onChange={(reverse) => set({ reverse })} />
    </>
  ),
  ready: (p) => p.gainDb !== 0 || p.normalize || p.reverse,
  action: (p) => (p.reverse ? 'Reverse' : `Change volume by ${signed(p.gainDb)} dB`),
  run: async ({ input }, p) => {
    const out = await boostNormalizeReverse(toBuffer(input), { gainDb: p.gainDb, normalizePeak: p.normalize, reverse: p.reverse, compress: p.limit });
    return { kind: 'audio', ...toPcm(out), suffix: p.reverse ? 'reversed' : 'boosted' };
  },
});

export const stereoUtil = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { mode: 'stereo' as Parameters<typeof processStereoUtility>[1]['channelMode'], balance: 0 },
  Controls: ({ params: p, set }) => (
    <>
      <Choice
        label="Channels"
        value={p.mode}
        options={[
          ['stereo', 'Keep'], ['swap', 'Swap sides'], ['mono', 'Mix to mono'],
          ['left-only', 'Left on both'], ['right-only', 'Right on both'], ['invert-phase', 'Flip phase'],
        ]}
        onChange={(mode) => set({ mode })}
      />
      <Fields>
        <Slider label="Balance" value={p.balance} min={-1} max={1} percent hint="Below 0 is more left, above 0 more right" onChange={(balance) => set({ balance })} />
      </Fields>
      <Note>Sound in only one ear? Choose “Left on both” or “Right on both”, whichever side you can hear.</Note>
    </>
  ),
  ready: (p) => p.mode !== 'stereo' || p.balance !== 0,
  action: 'Apply',
  run: async ({ input }, p) => {
    const out = processStereoUtility(toBuffer(input), { channelMode: p.mode, balance: p.balance, fadeInSec: 0, fadeOutSec: 0 });
    return { kind: 'audio', channels: out.channels, sampleRate: out.sampleRate, suffix: p.mode === 'stereo' ? 'balanced' : p.mode };
  },
});

export const mix = defineTool({
  input: 'lanes',
  minLanes: 2,
  defaults: { match: false },
  Controls: ({ params: p, set }) => (
    <Toggle label="Bring all tracks to the same loudness first" hint="Then your volume sliders decide the balance" checked={p.match} onChange={(match) => set({ match })} />
  ),
  action: 'Mix together',
  run: async ({ lanes, job, progress }, p) => {
    const rate = Math.max(...lanes.map((l) => l.buffer.sampleRate));
    const gains = lanes.map(() => 1);
    if (p.match) {
      for (const [i, lane] of lanes.entries()) {
        progress((i / lanes.length) * 80, `Measuring ${lane.name}`);
        const { integrated } = await job('loudness', toPcm(lane.buffer).channels, lane.buffer.sampleRate);
        if (Number.isFinite(integrated)) gains[i] = Math.min(8, dbToGain(-18 - integrated));
      }
    }
    progress(90, 'Mixing');
    const out = await mixAudioTracks(lanes.map((l, i) => ({ ...l, volume: l.volume * gains[i] })), rate);
    return { kind: 'audio', ...toPcm(out), name: `Mix of ${lanes.length} tracks`, suffix: '' };
  },
});

export const merge = defineTool({
  input: 'lanes',
  minLanes: 2,
  defaults: { crossfadeSec: 2, match: true },
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Crossfade" value={p.crossfadeSec} min={0} max={12} step={0.1} unit="s" hint="0 joins them with no overlap" onChange={(crossfadeSec) => set({ crossfadeSec })} />
      </Fields>
      <Toggle label="Match loudness" hint="So no song jumps out" checked={p.match} onChange={(match) => set({ match })} />
    </>
  ),
  action: 'Join together',
  run: async ({ lanes, job, progress }, p) => {
    const buffers = [];
    for (const [i, lane] of lanes.entries()) {
      if (!p.match) {
        buffers.push(lane.buffer);
        continue;
      }
      progress((i / lanes.length) * 85, `Measuring ${lane.name}`);
      const pcm = toPcm(lane.buffer);
      const { integrated } = await job('loudness', pcm.channels, pcm.sampleRate);
      const gain = Number.isFinite(integrated) ? Math.min(6, dbToGain(-15 - integrated)) : 1;
      buffers.push(toBuffer({ channels: pcm.channels.map((ch) => ch.map((v) => v * gain)), sampleRate: pcm.sampleRate }));
    }
    progress(92, 'Joining');
    const out = mergeAudioBuffers(buffers, p.crossfadeSec);
    return { kind: 'audio', channels: out.channels, sampleRate: out.sampleRate, name: `${lanes[0].name} and ${lanes.length - 1} more`, suffix: '' };
  },
});

export const ducking = defineTool<DuckParams>({
  input: 'duck',
  minLanes: 2,
  defaults: { duckDb: -14, thresholdDb: -38, attackMs: 180, holdMs: 350, releaseMs: 700, musicDb: -6, voiceDb: 0, introSec: 3, outroSec: 4 },
  presets: [
    { label: 'Podcast intro', values: { duckDb: -16, attackMs: 180, holdMs: 350, releaseMs: 700, musicDb: -6, introSec: 4, outroSec: 5 } },
    { label: 'Quiet background', values: { duckDb: -8, attackMs: 250, holdMs: 600, releaseMs: 1200, musicDb: -16, introSec: 1, outroSec: 2 } },
    { label: 'Radio DJ', values: { duckDb: -12, attackMs: 60, holdMs: 200, releaseMs: 350, musicDb: -2, introSec: 2, outroSec: 6 } },
  ],
  Controls: ({ params: p, set }) => (
    <Fields>
      <Slider label="Music dips by" value={-p.duckDb} min={0} max={40} step={1} unit="dB" onChange={(v) => set({ duckDb: -v })} />
      <Slider label="Music level" value={p.musicDb} min={-30} max={6} step={0.5} unit="dB" onChange={(musicDb) => set({ musicDb })} />
      <Slider label="Voice level" value={p.voiceDb} min={-12} max={12} step={0.5} unit="dB" onChange={(voiceDb) => set({ voiceDb })} />
      <Slider label="Counts as talking above" value={p.thresholdDb} min={-60} max={-10} step={1} unit="dB" onChange={(thresholdDb) => set({ thresholdDb })} />
      <Slider label="Music before the voice" value={p.introSec} min={0} max={20} step={0.5} unit="s" onChange={(introSec) => set({ introSec })} />
      <Slider label="Music after the voice" value={p.outroSec} min={0} max={30} step={0.5} unit="s" onChange={(outroSec) => set({ outroSec })} />
      <Slider label="Dips over" value={p.attackMs} min={10} max={800} step={10} unit="ms" onChange={(attackMs) => set({ attackMs })} />
      <Slider label="Waits before rising" value={p.holdMs} min={0} max={2000} step={50} unit="ms" onChange={(holdMs) => set({ holdMs })} />
      <Slider label="Rises over" value={p.releaseMs} min={50} max={3000} step={50} unit="ms" onChange={(releaseMs) => set({ releaseMs })} />
    </Fields>
  ),
  action: 'Combine voice and music',
  run: async ({ lanes, job, progress }, p) => {
    progress(null, 'Listening for the voice');
    const [voice, music] = lanes.map((l) => toPcm(l.buffer));
    const out = await job('duck', voice.channels, music.channels, voice.sampleRate, p);
    return { kind: 'audio', channels: out.channels, sampleRate: voice.sampleRate, name: `${lanes[0].name} with music`, suffix: '' };
  },
});
