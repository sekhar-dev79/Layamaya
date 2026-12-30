import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Circle, Loader2, Mic, MonitorSpeaker, Pause, Play, Square } from 'lucide-react';
import type { AudioToolDef } from '@/config/audioTools';
import { decodeMediaFile } from '@/engines/audio/audioToolsEngine';
import { formatTime } from '@/utils/format';
import { Choice, Pick, Toggle } from '../controls';
import { toPcm } from '../pcm';
import { stopPlayback } from '../playback';
import { ResultPanel } from '../ResultPanel';
import { useToolSession } from '../toolSession';
import { openMicrophone, useMicrophones } from './microphone';

type Phase = 'idle' | 'starting' | 'recording' | 'paused' | 'saving';

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
const canShareTab = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices) && !/Android|iPhone|iPad/i.test(navigator.userAgent);

interface Session {
  recorder: MediaRecorder;
  streams: MediaStream[];
  ctx: AudioContext;
  analyser: AnalyserNode;
  chunks: Blob[];
}

export function Recorder({ def }: { def: AudioToolDef }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [from, setFrom] = useState<'mic' | 'tab'>('mic');
  const [device, setDevice] = useState('');
  const [clean, setClean] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [clipped, setClipped] = useState(false);
  const { list, refresh } = useMicrophones();
  const session = useRef<Session | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levels = useRef<number[]>([]);
  const mounted = useRef(true);

  const release = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    s.streams.forEach((stream) => stream.getTracks().forEach((t) => t.stop()));
    void s.ctx.close().catch(() => {});
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const s = session.current;
      if (s && s.recorder.state !== 'inactive') s.recorder.stop();
      release();
    };
  }, [release]);

  // Warns before a running recording would be lost by closing the page
  useEffect(() => {
    if (phase !== 'recording' && phase !== 'paused') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'recording') return;
    let raf = 0;
    let last = performance.now();
    let nextBar = 0;
    let bar = 0;
    const s = session.current;
    const data = new Float32Array(s?.analyser.fftSize ?? 2048);
    const tick = () => {
      const now = performance.now();
      const gone = (now - last) / 1000;
      last = now;
      setSeconds((v) => v + gone);
      s?.analyser.getFloatTimeDomainData(data);
      let top = 0;
      for (const v of data) top = Math.max(top, Math.abs(v));
      if (top > 0.985) setClipped(true);
      bar = Math.max(bar, top);
      if (now >= nextBar) {
        levels.current.push(bar);
        bar = 0;
        nextBar = now + 60;
      }
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const { width: w, height: h } = canvas.getBoundingClientRect();
        if (canvas.width !== Math.round(w * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#9d6bff';
        const shown = levels.current.slice(-Math.floor(w / 4));
        shown.forEach((v, i) => {
          const len = Math.max(2, Math.sqrt(v) * h * 0.94);
          ctx.fillRect(w - (shown.length - i) * 4, (h - len) / 2, 2.5, len);
        });
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const finish = async (s: Session) => {
    release();
    if (!mounted.current) return;
    setPhase('saving');
    try {
      const blob = new Blob(s.chunks, { type: s.recorder.mimeType });
      if (blob.size < 400) throw new Error('Nothing was recorded. Check that the right microphone is chosen.');
      const buffer = await decodeMediaFile(new File([blob], 'recording', { type: blob.type }));
      const stamp = new Date().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      useToolSession.getState().publish(def, {
        kind: 'audio', ...toPcm(buffer), name: `Recording ${stamp}`, suffix: '',
        note: 'Save it now. Recordings are not kept after you close the app.',
      });
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'The recording could not be opened.');
    } finally {
      if (mounted.current) setPhase('idle');
    }
  };

  const start = async () => {
    setError(null);
    setPhase('starting');
    const streams: MediaStream[] = [];
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record. Use a recent Chrome, Edge, Firefox or Safari.');
      let audio: MediaStream;
      if (from === 'tab') {
        // Browsers only offer sound together with a picture, which is thrown away
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        streams.push(screen);
        if (!screen.getAudioTracks().length) throw new Error('No sound was shared. Pick a browser tab and switch on “Share tab audio”.');
        audio = new MediaStream(screen.getAudioTracks());
      } else {
        audio = await openMicrophone({ deviceId: device, clean });
        streams.push(audio);
        void refresh();
      }
      if (!mounted.current) throw new DOMException('left', 'AbortError');
      stopPlayback();
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(audio).connect(analyser);
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(audio, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 256000 });
      const s: Session = { recorder, streams, ctx, analyser, chunks: [] };
      recorder.ondataavailable = (e) => {
        if (e.data.size) s.chunks.push(e.data);
      };
      recorder.onstop = () => void finish(s);
      recorder.onerror = () => {
        if (recorder.state !== 'inactive') recorder.stop();
      };
      // Unplugging the microphone or ending the share still keeps what was recorded
      audio.getAudioTracks()[0].addEventListener('ended', () => {
        if (recorder.state !== 'inactive') recorder.stop();
      });
      session.current = s;
      levels.current = [];
      setSeconds(0);
      setClipped(false);
      recorder.start(1000);
      setPhase('recording');
    } catch (err) {
      streams.forEach((st) => st.getTracks().forEach((t) => t.stop()));
      if (!mounted.current) return;
      setPhase('idle');
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'AbortError') && from === 'tab') return;
      setError(err instanceof Error ? err.message : 'Recording could not start.');
    }
  };

  const togglePause = () => {
    const r = session.current?.recorder;
    if (!r) return;
    if (r.state === 'recording') {
      r.pause();
      setPhase('paused');
    } else if (r.state === 'paused') {
      r.resume();
      setPhase('recording');
    }
  };
  const live = phase === 'recording' || phase === 'paused';

  return (
    <div className="tool-workspace">
      <section className="tool-source recorder" aria-label="Recorder" data-live={phase}>
        <canvas ref={canvasRef} aria-hidden="true" />
        <p className="recorder-time" role="timer">{formatTime(seconds, true)}</p>
        <p className="tool-hint" role="status">
          {phase === 'recording' ? 'Recording' : phase === 'paused' ? 'Paused' : phase === 'saving' ? 'Finishing your recording' : phase === 'starting' ? 'Waiting for permission' : 'Ready'}
          {clipped && live && '. Too loud: move back a little, or turn the microphone down.'}
        </p>
        <div className="recorder-buttons">
          {live ? (
            <>
              <button type="button" className="tool-btn" onClick={togglePause}>
                {phase === 'paused' ? <><Play /> Resume</> : <><Pause /> Pause</>}
              </button>
              <button type="button" className="tool-btn" data-primary onClick={() => session.current?.recorder.stop()}>
                <Square /> Stop
              </button>
            </>
          ) : (
            <button type="button" className="tool-btn recorder-start" data-primary disabled={phase !== 'idle'} onClick={() => void start()}>
              {phase === 'idle' ? <Circle fill="currentColor" /> : <Loader2 className="animate-spin" />} Record
            </button>
          )}
        </div>
      </section>
      <div className="tool-columns">
        <section className="tool-card" aria-label="Settings">
          <header><h2>Settings</h2></header>
          <fieldset disabled={phase !== 'idle'}>
            {canShareTab && <Choice label="Record from" value={from} options={[['mic', 'Microphone'], ['tab', 'A browser tab']]} onChange={setFrom} />}
            {from === 'mic' ? (
              <>
                {list.length > 1 && <Pick label="Microphone" value={device} options={[['', 'Automatic'], ...list.map((d) => [d.deviceId, d.label] as const)]} onChange={setDevice} />}
                <Toggle label="Clean up speech" hint="Lowers echo and noise while recording. Leave off for singing and instruments" checked={clean} onChange={setClean} />
              </>
            ) : (
              <p className="tool-note"><MonitorSpeaker /> Pick a tab in the next window and switch on “Share tab audio”. Only record what you have the right to use.</p>
            )}
          </fieldset>
          {error && <div className="tool-error" role="alert"><AlertCircle /><p>{error}</p></div>}
          <p className="tool-note"><Mic /> Your recording stays on this device. Nothing is sent anywhere.</p>
        </section>
        <ResultPanel toolId={def.id} empty="Your recording appears here when you stop. You can save it, clean it up or turn it into a video." />
      </div>
    </div>
  );
}
