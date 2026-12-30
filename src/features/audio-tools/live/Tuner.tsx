import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, Square, Volume2 } from 'lucide-react';
import { detectPitch, freqToMidi, midiName, midiToFreq } from '@/engines/audio/pitchTrack';
import { Fields, Pick, Slider } from '../controls';
import { stopPlayback } from '../playback';
import { openMicrophone } from './microphone';

const INSTRUMENTS: Record<string, number[]> = {
  Chromatic: [],
  Guitar: [40, 45, 50, 55, 59, 64],
  'Guitar, drop D': [38, 45, 50, 55, 59, 64],
  Bass: [28, 33, 38, 43],
  Ukulele: [67, 60, 64, 69],
  Violin: [55, 62, 69, 76],
  'Violin, Carnatic (Sa Pa Sa Pa)': [49, 56, 61, 68],
  Viola: [48, 55, 62, 69],
  Cello: [36, 43, 50, 57],
  Mandolin: [55, 62, 69, 76],
  'Veena (Sa C♯)': [37, 44, 49, 56],
  'Tanpura (Pa Sa Sa Sa in C♯)': [44, 49, 49, 37],
};

interface Reading {
  midi: number;
  cents: number;
  hz: number;
}

export function Tuner() {
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('Guitar');
  const [a4, setA4] = useState(440);
  const [reading, setReading] = useState<Reading | null>(null);
  const [sounding, setSounding] = useState<number | null>(null);
  const live = useRef<{ stream: MediaStream; ctx: AudioContext } | null>(null);
  const tone = useRef<{ ctx: AudioContext; stop: () => void } | null>(null);
  const wanted = useRef(false);
  const strings = INSTRUMENTS[name];

  const stopTone = useCallback(() => {
    tone.current?.stop();
    tone.current = null;
    setSounding(null);
  }, []);
  const stop = useCallback(() => {
    wanted.current = false;
    live.current?.stream.getTracks().forEach((t) => t.stop());
    void live.current?.ctx.close().catch(() => {});
    live.current = null;
    setOn(false);
    setReading(null);
  }, []);
  useEffect(() => () => {
    stop();
    stopTone();
  }, [stop, stopTone]);

  const start = async () => {
    setError(null);
    stopTone();
    wanted.current = true;
    try {
      const stream = await openMicrophone();
      if (!wanted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stopPlayback();
      live.current = { stream, ctx: new AudioContext() };
      stream.getAudioTracks()[0].addEventListener('ended', stop);
      setOn(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The microphone could not be opened.');
    }
  };

  useEffect(() => {
    const l = live.current;
    if (!on || !l) return;
    const analyser = l.ctx.createAnalyser();
    analyser.fftSize = 8192;
    l.ctx.createMediaStreamSource(l.stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const scratch = new Float32Array(Math.ceil(l.ctx.sampleRate / 26) + 2);
    let recent: number[] = [];
    let quiet = 0;
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      // The newest samples are at the end of the buffer
      const { hz, clarity } = detectPitch(data, l.ctx.sampleRate, { start: data.length - 2048 - Math.floor(l.ctx.sampleRate / 26) - 2, span: 2048, minHz: 26, maxHz: 1500, threshold: 0.12, scratch });
      if (hz <= 0 || clarity < 0.82) {
        // The last note stays readable for a moment while a string fades
        if (++quiet > 14) {
          recent = [];
          setReading(null);
        }
        return;
      }
      quiet = 0;
      const midi = freqToMidi(hz, a4);
      if (recent.length && Math.abs(recent[recent.length - 1] - midi) > 0.7) recent = [];
      recent = [...recent, midi].slice(-7);
      const mid = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)];
      const strs = INSTRUMENTS[name];
      const near = strs.length ? strs.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a)) : Math.round(mid);
      // Far away from every string: show the plain note instead of a confusing target
      const target = Math.abs(near - mid) <= 3 ? near : Math.round(mid);
      setReading({ midi: target, cents: (mid - target) * 100, hz: midiToFreq(mid, a4) });
    }, 70);
    return () => window.clearInterval(timer);
  }, [on, a4, name]);

  const play = (midi: number, key: number) => {
    const was = sounding;
    stopTone();
    if (was === key) return;
    stop();
    stopPlayback();
    const ctx = new AudioContext();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 0.03);
    gain.connect(ctx.destination);
    [1, 2, 3].forEach((h) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      g.gain.value = 0.6 / (h * h);
      osc.frequency.value = midiToFreq(midi, a4) * h;
      osc.connect(g).connect(gain);
      osc.start();
    });
    tone.current = {
      ctx,
      stop: () => {
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
        window.setTimeout(() => void ctx.close().catch(() => {}), 220);
      },
    };
    setSounding(key);
  };

  const cents = reading ? Math.max(-50, Math.min(50, reading.cents)) : 0;
  const good = reading !== null && Math.abs(reading.cents) < 5;
  const advice = !on ? 'Press start and play a string' : !reading ? 'Listening. Play one string at a time' : good ? 'In tune' : reading.cents < 0 ? 'Too low, tighten the string' : 'Too high, loosen the string';

  return (
    <div className="tool-workspace">
      <section className="tool-source tuner" aria-label="Tuner" data-good={good}>
        <p className="tuner-note">{reading ? midiName(reading.midi) : '–'}</p>
        <p className="tuner-hz">{reading ? `${reading.hz.toFixed(1)} Hz, ${reading.cents > 0 ? '+' : ''}${reading.cents.toFixed(0)} cents` : '\u00a0'}</p>
        <div className="tuner-scale" aria-hidden="true">
          {Array.from({ length: 21 }, (_, i) => <i key={i} data-big={i % 5 === 0} />)}
          <span style={{ left: `${cents + 50}%` }} data-on={Boolean(reading)} />
        </div>
        <p className="tuner-advice" role="status">{advice}</p>
        <div className="recorder-buttons">
          {on ? (
            <button type="button" className="tool-btn" onClick={stop}><Square /> Stop</button>
          ) : (
            <button type="button" className="tool-btn" data-primary onClick={() => void start()}><Mic /> Start tuner</button>
          )}
        </div>
        {error && <div className="tool-error" role="alert"><AlertCircle /><p>{error}</p></div>}
      </section>
      <section className="tool-card" aria-label="Settings">
        <Fields>
          <Pick label="Instrument" value={name} options={Object.keys(INSTRUMENTS).map((k) => [k, k] as const)} onChange={(v) => {
            stopTone();
            setName(v);
          }} />
          <Slider label="Tuning of A" value={a4} min={415} max={466} step={1} unit="Hz" hint="440 is standard" onChange={(v) => {
            stopTone();
            setA4(v);
          }} />
        </Fields>
        {strings.length > 0 && (
          <div className="tuner-strings" role="group" aria-label="Hear each string">
            {strings.map((m, i) => (
              <button key={i} type="button" aria-pressed={sounding === i} data-near={reading?.midi === m} onClick={() => play(m, i)}>
                <Volume2 />
                <strong>{midiName(m)}</strong>
                <small>{midiToFreq(m, a4).toFixed(1)} Hz</small>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
