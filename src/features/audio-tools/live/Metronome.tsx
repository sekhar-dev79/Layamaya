import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Minus, Pause, Play, Plus } from 'lucide-react';
import type { AudioToolDef } from '@/config/audioTools';
import { runAudioJob } from '@/engines/audio/audioJobClient';
import { clickSample, type BeatLevel, type ClickSound } from '@/engines/audio/toneGenerator';
import { Choice, Fields, Pick, Slider } from '../controls';
import { stopPlayback } from '../playback';
import { ResultPanel } from '../ResultPanel';
import { useToolSession } from '../toolSession';
import type { AnyToolSpec } from '../types';
import { useToolParams } from '../useToolParams';

const bars = (...groups: number[]): BeatLevel[] => groups.flatMap((n) => Array.from({ length: n }, (_, i): BeatLevel => (i === 0 ? 'strong' : 'normal')));
const METERS: Record<string, BeatLevel[]> = {
  '4/4': bars(4), '3/4': bars(3), '2/4': bars(2), '5/4': bars(3, 2), '6/8': bars(3, 3), '7/8': bars(2, 2, 3),
  'Adi tala (8)': bars(4, 2, 2), 'Rupaka tala (6)': bars(2, 4), 'Misra Chapu (7)': bars(3, 2, 2), 'Khanda Chapu (5)': bars(2, 3),
  'Teentaal (16)': bars(4, 4, 4, 4), 'Keherwa (8)': bars(4, 4), 'Dadra (6)': bars(3, 3), 'Jhaptaal (10)': bars(2, 3, 2, 3),
};

interface MetroParams {
  bpm: number;
  meter: string;
  levels: string;
  subdivision: number;
  sound: ClickSound;
  swing: number;
  volume: number;
  minutes: number;
}

const SPEC = {
  input: 'none',
  defaults: { bpm: 100, meter: '4/4', levels: METERS['4/4'].join(','), subdivision: 1, sound: 'click', swing: 0.5, volume: 0.8, minutes: 3 } satisfies MetroParams,
  action: '',
  run: () => Promise.reject(new Error('unused')),
} as unknown as AnyToolSpec;

const NEXT: Record<BeatLevel, BeatLevel> = { strong: 'normal', normal: 'off', off: 'strong' };
const tempoName = (bpm: number) =>
  bpm < 60 ? 'Largo, very slow' : bpm < 76 ? 'Adagio, slow' : bpm < 108 ? 'Andante, walking' : bpm < 120 ? 'Moderato, medium' : bpm < 156 ? 'Allegro, fast' : bpm < 176 ? 'Vivace, lively' : 'Presto, very fast';

export function Metronome({ def }: { def: AudioToolDef }) {
  const store = useToolParams(def.id, SPEC);
  const p = store.params as unknown as MetroParams;
  const set = store.set as (patch: Partial<MetroParams>) => void;
  const levels = p.levels.split(',') as BeatLevel[];
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState(-1);
  const [saving, setSaving] = useState(false);
  const latest = useRef({ ...p, levels });
  const taps = useRef<number[]>([]);
  useEffect(() => {
    latest.current = { ...p, levels: p.levels.split(',') as BeatLevel[] };
  }, [p]);

  useEffect(() => {
    if (!playing) return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const cache = new Map<string, AudioBuffer>();
    const bufferFor = (sound: ClickSound, rank: 0 | 1 | 2) => {
      const key = `${sound}${rank}`;
      let b = cache.get(key);
      if (!b) {
        const data = clickSample(sound, rank, ctx.sampleRate);
        b = ctx.createBuffer(1, data.length, ctx.sampleRate);
        b.getChannelData(0).set(data);
        cache.set(key, b);
      }
      return b;
    };
    let next = ctx.currentTime + 0.08;
    let index = 0;
    const seen: Array<{ at: number; beat: number }> = [];
    const click = (rank: 0 | 1 | 2, at: number) => {
      const src = ctx.createBufferSource();
      src.buffer = bufferFor(latest.current.sound, rank);
      src.connect(out);
      src.start(at);
    };
    const schedule = () => {
      // After the computer slept, start again from now instead of rushing to catch up
      if (next < ctx.currentTime - 0.2) next = ctx.currentTime + 0.05;
      while (next < ctx.currentTime + 0.18) {
        const s = latest.current;
        const length = 60 / s.bpm;
        index %= s.levels.length;
        const level = s.levels[index];
        if (level !== 'off') click(level === 'strong' ? 0 : 1, next);
        for (let k = 1; k < s.subdivision; k++) {
          const late = s.subdivision % 2 === 0 && k % 2 === 1 ? (s.swing - 0.5) * (2 / s.subdivision) : 0;
          click(2, next + (k / s.subdivision + late) * length);
        }
        seen.push({ at: next, beat: index });
        next += length;
        index++;
      }
      out.gain.value = latest.current.volume;
    };
    schedule();
    // Timers keep running in a background tab, animation frames do not
    const timer = window.setInterval(schedule, 40);
    let raf = 0;
    const draw = () => {
      while (seen.length && seen[0].at <= ctx.currentTime) setBeat(seen.shift()!.beat);
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      window.clearInterval(timer);
      cancelAnimationFrame(raf);
      void ctx.close().catch(() => {});
      setBeat(-1);
    };
  }, [playing]);

  const toggle = useCallback(() => {
    setPlaying((on) => {
      if (!on) stopPlayback();
      return !on;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || el.closest('input, select, textarea, button, [role="slider"], [role="dialog"]')) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  const setBpm = (bpm: number) => set({ bpm: Math.max(30, Math.min(300, Math.round(bpm))) });
  const tap = () => {
    const now = performance.now();
    if (taps.current.length && now - taps.current[taps.current.length - 1] > 2200) taps.current = [];
    taps.current = [...taps.current, now].slice(-8);
    const n = taps.current.length;
    if (n >= 3) setBpm(60000 / ((taps.current[n - 1] - taps.current[0]) / (n - 1)));
  };

  const save = async () => {
    setSaving(true);
    try {
      const count = Math.max(1, Math.round((p.minutes * p.bpm) / levels.length));
      const params = { bpm: p.bpm, beatsPerBar: levels.length, subdivision: p.subdivision, sound: p.sound, accent: true, swing: p.swing, bars: count, levels };
      const channels = await runAudioJob('clickTrack', params, 44100);
      useToolSession.getState().publish(def, { kind: 'audio', channels, sampleRate: 44100, name: `Click ${p.bpm} BPM ${p.meter}`, suffix: '' });
    } catch (err) {
      useToolSession.getState().setError(err instanceof Error ? err.message : 'The click track could not be made.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="tool-workspace">
      <section className="tool-source metronome" aria-label="Metronome">
        <div className="metro-beats" role="group" aria-label="Beats. Press one to make it loud, normal or silent" data-long={levels.length > 8}>
          {levels.map((level, i) => (
            <button
              key={i} type="button" data-level={level} data-on={beat === i}
              aria-label={`Beat ${i + 1}, ${level === 'strong' ? 'loud' : level}`}
              onClick={() => set({ levels: levels.map((l, k) => (k === i ? NEXT[l] : l)).join(',') })}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="metro-tempo">
          <button type="button" className="tool-icon" aria-label="Slower" onClick={() => setBpm(p.bpm - 1)}><Minus /></button>
          <p><strong>{p.bpm}</strong> BPM<small>{tempoName(p.bpm)}</small></p>
          <button type="button" className="tool-icon" aria-label="Faster" onClick={() => setBpm(p.bpm + 1)}><Plus /></button>
        </div>
        <div className="recorder-buttons">
          <button type="button" className="tool-btn" data-primary onClick={toggle}>{playing ? <><Pause /> Stop</> : <><Play /> Start</>}</button>
          <button type="button" className="tool-btn" onPointerDown={tap} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && tap()}>Tap the tempo</button>
        </div>
      </section>
      <div className="tool-columns">
        <section className="tool-card" aria-label="Settings">
          <header><h2>Settings</h2></header>
          <Fields>
            <Slider label="Tempo" value={p.bpm} min={30} max={300} step={1} unit="BPM" onChange={setBpm} />
            <Slider label="Volume" value={p.volume} min={0} max={1} percent onChange={(volume) => set({ volume })} />
            <Pick label="Meter or tala" value={p.meter} options={Object.keys(METERS).map((m) => [m, m] as const)} onChange={(meter) => set({ meter, levels: METERS[meter].join(',') })} />
            <Pick<ClickSound> label="Sound" value={p.sound} options={[['click', 'Click'], ['woodblock', 'Woodblock'], ['beep', 'Beep'], ['tabla', 'Tabla']]} onChange={(sound) => set({ sound })} />
          </Fields>
          <Choice label="Clicks in each beat" value={p.subdivision} options={[[1, '1'], [2, '2'], [3, '3'], [4, '4']]} onChange={(subdivision) => set({ subdivision })} />
          <Fields>
            {p.subdivision % 2 === 0 && <Slider label="Swing" value={p.swing} min={0.5} max={0.75} percent hint="50% is straight" onChange={(swing) => set({ swing })} />}
            <Slider label="Click track length" value={p.minutes} min={0.5} max={15} step={0.5} unit="min" onChange={(minutes) => set({ minutes })} />
          </Fields>
          <div className="tool-run">
            <button type="button" className="tool-btn" disabled={saving} onClick={() => void save()}>
              {saving && <Loader2 className="animate-spin" />} Make a click track
            </button>
          </div>
        </section>
        <ResultPanel toolId={def.id} empty="Make a click track to use in your recording app or on stage." />
      </div>
    </div>
  );
}
