import { NOTE_NAMES, SCALES } from '@/engines/audio/pitchTrack';
import { VOICE_PRESETS, type VoiceParams } from '@/engines/audio/voiceShift';
import { Choice, Fields, Note, Pick, Slider } from '../controls';
import { defineTool } from '../types';

export const pitchCorrect = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { root: 'auto', scale: 'Major (Shankarabharanam)', strength: 0.85, speedMs: 60 },
  presets: [
    { label: 'Natural', values: { strength: 0.7, speedMs: 110 } },
    { label: 'Firm', values: { strength: 0.95, speedMs: 40 } },
    { label: 'Robotic', values: { strength: 1, speedMs: 0 } },
  ],
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Pick label="Home note (Sa)" value={p.root} options={[['auto', 'Find it for me'], ...NOTE_NAMES.map((n) => [n, n] as const)]} onChange={(root) => set({ root })} />
        {p.root !== 'auto' && <Pick label="Scale or raga" value={p.scale} options={Object.keys(SCALES).map((s) => [s, s] as const)} onChange={(scale) => set({ scale })} />}
        <Slider label="Strength" value={p.strength} min={0} max={1} percent onChange={(strength) => set({ strength })} />
        <Slider label="Glide time" value={p.speedMs} min={0} max={250} step={5} unit="ms" hint="0 snaps at once. Longer keeps slides and gamakas" onChange={(speedMs) => set({ speedMs })} />
      </Fields>
      <Note>Use a voice on its own. For a full song, take the vocals out first with the Stem Mixer.</Note>
    </>
  ),
  action: 'Correct pitch',
  run: async ({ input, job, progress }, p) => {
    let root = NOTE_NAMES.indexOf(p.root);
    let scale = SCALES[p.scale] ?? SCALES['All notes'];
    let where = `${p.root}, ${p.scale}`;
    if (root < 0) {
      progress(null, 'Finding the key');
      const { key } = await job('harmony', input.channels, input.sampleRate, []);
      const [note, mode] = key.split(' ');
      root = Math.max(0, NOTE_NAMES.indexOf(note));
      scale = SCALES[mode === 'minor' ? 'Minor (Natabhairavi)' : 'Major (Shankarabharanam)'];
      where = key;
    }
    progress(null, 'Following the voice');
    const out = await job('tune', input.channels, input.sampleRate, { root, scale, strength: p.strength, speedMs: p.speedMs });
    return {
      kind: 'audio', channels: out.channels, sampleRate: input.sampleRate, suffix: 'in tune',
      note: `Tuned to ${where}. On average notes were ${out.beforeCents.toFixed(0)} cents off, now ${out.afterCents.toFixed(0)}. (100 cents is one piano key.)`,
    };
  },
});

export const voiceChanger = defineTool<VoiceParams>({
  input: 'single',
  selection: 'effect',
  defaults: VOICE_PRESETS.Deep,
  presets: Object.entries(VOICE_PRESETS).map(([label, values]) => ({ label, values })),
  Controls: ({ params: p, set }) => (
    <>
      <Fields>
        <Slider label="Pitch" value={p.semitones} min={-14} max={14} step={0.5} unit="st" onChange={(semitones) => set({ semitones })} />
        <Slider label="Throat size" value={2 - p.formant} min={0.4} max={1.4} step={0.02} percent hint="Bigger sounds older and deeper" onChange={(v) => set({ formant: 2 - v })} />
        <Slider label="Robot" value={p.robot} min={0} max={1} percent onChange={(robot) => set({ robot })} />
        <Slider label="Whisper" value={p.breath} min={0} max={1} percent onChange={(breath) => set({ breath })} />
        <Slider label="Metallic ring" value={p.ringMix} min={0} max={1} percent onChange={(ringMix) => set({ ringMix })} />
        {p.ringMix > 0 && <Slider label="Ring pitch" value={p.ringHz} min={20} max={600} step={5} unit="Hz" onChange={(ringHz) => set({ ringHz })} />}
        <Slider label="Wobble" value={p.wobble} min={0} max={2} step={0.05} unit="st" onChange={(wobble) => set({ wobble })} />
        <Slider label="Grit" value={p.drive} min={0} max={1} percent onChange={(drive) => set({ drive })} />
        <Slider label="Echo" value={p.echo} min={0} max={1} percent onChange={(echo) => set({ echo })} />
      </Fields>
      <Choice label="Heard through" value={p.tone} options={[['full', 'Nothing'], ['phone', 'Phone'], ['megaphone', 'Megaphone'], ['muffled', 'A wall']]} onChange={(tone) => set({ tone })} />
    </>
  ),
  action: 'Change the voice',
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Following the voice');
    return { kind: 'audio', channels: await job('voice', input.channels, input.sampleRate, p), sampleRate: input.sampleRate, suffix: 'voice' };
  },
});

export const pitchTempo = defineTool({
  input: 'single',
  selection: 'effect',
  defaults: { semitones: 0, cents: 0, tempo: 1 },
  presets: [
    { label: 'Lower by 2', values: { semitones: -2, cents: 0, tempo: 1 } },
    { label: 'Higher by 2', values: { semitones: 2, cents: 0, tempo: 1 } },
    { label: 'Slow practice', values: { semitones: 0, cents: 0, tempo: 0.75 } },
    { label: 'A bit faster', values: { semitones: 0, cents: 0, tempo: 1.15 } },
    { label: '432 Hz tuning', values: { semitones: 0, cents: -32, tempo: 1 } },
  ],
  ready: (p) => p.semitones !== 0 || p.cents !== 0 || p.tempo !== 1,
  Controls: ({ params: p, set }) => (
    <Fields>
      <Slider label="Key" value={p.semitones} min={-12} max={12} step={1} unit="st" hint="One step is one piano key. The speed stays the same" onChange={(semitones) => set({ semitones })} />
      <Slider label="Speed" value={p.tempo} min={0.5} max={2} step={0.01} unit="×" hint="The key stays the same" onChange={(tempo) => set({ tempo })} />
      <Slider label="Fine tuning" value={p.cents} min={-100} max={100} step={1} unit="cents" onChange={(cents) => set({ cents })} />
    </Fields>
  ),
  action: 'Change key and speed',
  run: async ({ input, job, progress }, p) => {
    progress(null, 'Changing key and speed');
    const [l, r = l] = input.channels;
    const semitones = Math.max(-12, Math.min(12, p.semitones + p.cents / 100));
    const out = await job('pitchTempo', l, r, input.sampleRate, semitones, p.tempo);
    const name = [semitones && `${semitones > 0 ? '+' : ''}${Number(semitones.toFixed(2))} st`, p.tempo !== 1 && `${Number(p.tempo.toFixed(2))}x`];
    return { kind: 'audio', channels: [out.left, out.right], sampleRate: input.sampleRate, suffix: name.filter(Boolean).join(' ') };
  },
});
