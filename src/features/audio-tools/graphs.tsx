import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { makeBiquad, type Biquad } from '@/engines/audio/biquad';
import { EQ_BANDS_HZ } from '@/engines/audio/advancedAudioTools';
import { dynamicsCurve, type DynamicsParams } from '@/engines/audio/dynamics';
import { formatTime } from '@/utils/format';

const W = 600;
const H = 200;
const EQ_RANGE = 14;
const LOG_LOW = Math.log10(20);
const LOG_HIGH = Math.log10(20000);
const xOf = (hz: number) => ((Math.log10(hz) - LOG_LOW) / (LOG_HIGH - LOG_LOW)) * W;
const yOf = (db: number) => H / 2 - (db / EQ_RANGE) * (H / 2 - 8);
const CURVE_HZ = Array.from({ length: 160 }, (_, i) => 10 ** (LOG_LOW + (i / 159) * (LOG_HIGH - LOG_LOW)));

function responseDb(f: Biquad, hz: number, sampleRate: number): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  const mag = (c0: number, c1: number, c2: number) => {
    const re = c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w);
    const im = c1 * Math.sin(w) + c2 * Math.sin(2 * w);
    return re * re + im * im;
  };
  return 10 * Math.log10(mag(f.b0, f.b1, f.b2) / mag(1, f.a1, f.a2));
}

const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/** The real response of the ten filters. Drag a point, or use the arrow keys. */
export function EqGraph({ bands, onChange }: { bands: number[]; onChange: (bands: number[]) => void }) {
  const ref = useRef<SVGSVGElement | null>(null);
  const path = useMemo(() => {
    const filters = bands.map((db, i) =>
      makeBiquad(i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking', 48000, EQ_BANDS_HZ[i], i === 0 || i === bands.length - 1 ? Math.SQRT1_2 : 1.4, db),
    );
    return CURVE_HZ.map((hz, i) => {
      const db = filters.reduce((sum, f) => sum + responseDb(f, hz, 48000), 0);
      return `${i ? 'L' : 'M'}${xOf(hz).toFixed(1)} ${yOf(Math.max(-EQ_RANGE, Math.min(EQ_RANGE, db))).toFixed(1)}`;
    }).join('');
  }, [bands]);
  const setBand = (i: number, db: number) => onChange(bands.map((b, k) => (k === i ? Math.max(-12, Math.min(12, Math.round(db * 2) / 2)) : b)));
  const drag = (i: number) => (e: PointerEvent<SVGGElement>) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const y = ((e.clientY - box.top) / box.height) * H;
    setBand(i, ((H / 2 - y) / (H / 2 - 8)) * EQ_RANGE);
  };
  const key = (i: number) => (e: KeyboardEvent) => {
    const by = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 }[e.key];
    if (by === undefined && e.key !== 'Home') return;
    e.preventDefault();
    setBand(i, by === undefined ? 0 : bands[i] + by);
  };
  return (
    <div className="tool-graph">
      <div className="graph-area">
      <svg ref={ref} viewBox={`0 0 ${W} ${H + 22}`} preserveAspectRatio="none" role="group" aria-label="Equalizer curve">
        {[12, 6, 0, -6, -12].map((db) => <line key={db} x1={0} x2={W} y1={yOf(db)} y2={yOf(db)} data-zero={db === 0} />)}
        <path d={`${path}L${W} ${yOf(0)}L0 ${yOf(0)}Z`} className="graph-fill" />
        <path d={path} className="graph-line" />
      </svg>
      <div className="graph-points">
        {EQ_BANDS_HZ.map((hz, i) => (
          <span key={hz} style={{ left: `${(xOf(hz) / W) * 100}%`, top: `${(yOf(bands[i]) / (H + 22)) * 100}%` }}>
            <span
              role="slider"
              tabIndex={0}
              aria-label={`${bandLabel(hz)} hertz`}
              aria-valuemin={-12}
              aria-valuemax={12}
              aria-valuenow={bands[i]}
              aria-valuetext={`${bands[i]} decibels`}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={drag(i) as unknown as (e: PointerEvent<HTMLSpanElement>) => void}
              onDoubleClick={() => setBand(i, 0)}
              onKeyDown={key(i)}
            />
          </span>
        ))}
      </div>
      </div>
      <div className="graph-labels" aria-hidden="true">
        {EQ_BANDS_HZ.map((hz, i) => (
          <span key={hz} style={{ left: `${(xOf(hz) / W) * 100}%` }}>
            {bandLabel(hz)}
            <b>{bands[i] > 0 ? '+' : ''}{bands[i]}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Loudness in against loudness out */
export function DynamicsGraph({ params }: { params: DynamicsParams }) {
  const at = (db: number) => ((db + 72) / 72) * 200;
  const path = Array.from({ length: 73 }, (_, i) => {
    const out = Math.max(-72, Math.min(0, dynamicsCurve(i - 72, params)));
    return `${i ? 'L' : 'M'}${at(i - 72).toFixed(1)} ${(200 - at(out)).toFixed(1)}`;
  }).join('');
  return (
    <figure className="tool-graph tool-graph-square">
      <svg viewBox="0 0 200 200" role="img" aria-label="Compressor curve">
        {[-54, -36, -18].map((db) => (
          <g key={db}>
            <line x1={at(db)} x2={at(db)} y1={0} y2={200} />
            <line x1={0} x2={200} y1={200 - at(db)} y2={200 - at(db)} />
          </g>
        ))}
        <line x1={0} y1={200} x2={200} y2={0} className="graph-guide" />
        <path d={path} className="graph-line" />
      </svg>
      <figcaption>Quiet to loud, in and out</figcaption>
    </figure>
  );
}

/** Where the sound travels, seen from above. Runs on CSS, so it costs nothing. */
export function OrbitView({ orbitSec, depth, opposite }: { orbitSec: number; depth: number; opposite: boolean }) {
  const style = { '--orbit': `${orbitSec}s`, '--depth': depth } as React.CSSProperties;
  return (
    <div className="orbit" style={style} aria-hidden="true">
      <span className="orbit-ring" />
      <span className="orbit-head" />
      <span className="orbit-dot" />
      {opposite && <span className="orbit-dot" data-back />}
      <small data-side="l">L</small>
      <small data-side="r">R</small>
    </div>
  );
}

/** Loudness over time with the streaming target marked */
export function LoudnessTimeline({ values, target }: { values: number[]; target?: number }) {
  const y = (l: number) => ((Math.min(0, Math.max(-48, l)) / -48) * 90 + 5).toFixed(1);
  const pts = values.length > 1 ? values : [values[0] ?? -48, values[0] ?? -48];
  const path = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * 600).toFixed(1)} ${y(v)}`).join('');
  return (
    <figure className="tool-graph">
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Loudness over time">
        {[-12, -24, -36].map((l) => <line key={l} x1={0} x2={600} y1={y(l)} y2={y(l)} />)}
        <path d={`${path}L600 100L0 100Z`} className="graph-fill" />
        <path d={path} className="graph-line" />
        {target !== undefined && <line x1={0} x2={600} y1={y(target)} y2={y(target)} className="graph-guide" />}
      </svg>
      <figcaption>Loudness from start to end ({formatTime(values.length)})</figcaption>
    </figure>
  );
}
