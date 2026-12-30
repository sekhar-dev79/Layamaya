import { useEffect, useRef } from 'react';
import { AlertCircle, Loader2, Play, RotateCcw, X } from 'lucide-react';
import type { AudioToolDef } from '@/config/audioTools';
import { claimPlayback, releasePlayback } from './playback';
import { ResultPanel } from './ResultPanel';
import { SourcePanel } from './SourcePanel';
import { PREVIEW_SEC, useToolSession } from './toolSession';
import type { AnyToolSpec } from './types';
import { useToolParams } from './useToolParams';

const sameValues = (a: Record<string, unknown>, patch: Record<string, unknown>) =>
  Object.entries(patch).every(([k, v]) => JSON.stringify(a[k]) === JSON.stringify(v));

function PreviewPlayer() {
  const preview = useToolSession((s) => s.preview);
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !preview) return;
    claimPlayback(el);
    void el.play().catch(() => {});
    return () => releasePlayback(el);
  }, [preview]);
  if (!preview) return null;
  return <audio ref={ref} src={preview.url} controls className="tool-preview" aria-label="Preview" />;
}

/** The screen every standard tool shares. Mount with key={def.id}. */
export function ToolWorkspace({ def, spec }: { def: AudioToolDef; spec: AnyToolSpec }) {
  const { params, set, reset, changed } = useToolParams(def.id, spec);
  const source = useToolSession((s) => s.source);
  const range = useToolSession((s) => s.range);
  const lanes = useToolSession((s) => s.lanes);
  const opening = useToolSession((s) => s.opening);
  const job = useToolSession((s) => s.job);
  const error = useToolSession((s) => s.error);
  const report = useToolSession((s) => s.reports[def.id]);
  const { run, cancel, setError, setRange } = useToolSession.getState();

  useEffect(() => {
    setError(null);
    return () => {
      const { preview, job: running } = useToolSession.getState();
      if (preview) {
        URL.revokeObjectURL(preview.url);
        useToolSession.setState({ preview: null });
      }
      // Leaving a tool stops its work, so nothing keeps the device busy out of sight
      if (running) useToolSession.getState().cancel();
    };
  }, [setError]);

  const sourceId = source?.buffer ? source.id : null;
  const known = report?.sourceId;
  useEffect(() => {
    if (spec.auto && sourceId && known !== sourceId) void useToolSession.getState().run(def, spec, params);
    // Only a newly opened song starts the work, not a changed setting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId, known]);

  const usesSong = spec.input === 'single' || spec.input === 'video';
  const hasInput = usesSong ? Boolean(source) : spec.input === 'none' ? true : lanes.length >= (spec.minLanes ?? 2);
  const ready = hasInput && !opening && (spec.ready?.(params) ?? true);
  const showReport = spec.Report && report && report.sourceId === source?.id;
  const Report = spec.Report as React.ComponentType<{ data: unknown; source: NonNullable<typeof source> }> | undefined;
  const canPreview = spec.selection === 'effect' && (source?.buffer?.duration ?? 0) > PREVIEW_SEC * 1.5;

  return (
    <div className="tool-workspace">
      <SourcePanel toolId={def.id} spec={spec} params={params} />
      <div className="tool-columns" data-single={Boolean(spec.Report)}>
        <section className="tool-card" aria-label="Settings" hidden={Boolean(spec.auto && !spec.Controls && !job && !error && (showReport || !source))}>
          {(spec.presets || spec.Controls) && (
            <header>
              <h2>Settings</h2>
              {changed && (
                <button type="button" className="tool-link" onClick={reset}>
                  <RotateCcw /> Reset
                </button>
              )}
            </header>
          )}
          {spec.presets && (
            <div className="tool-presets" role="group" aria-label="Presets">
              {spec.presets.map((p) => (
                <button key={p.label} type="button" aria-pressed={sameValues(params, p.values)} onClick={() => set(p.values)}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {spec.Controls && <spec.Controls params={params} set={set} source={source} range={range} setRange={setRange} />}
          {error && (
            <div className="tool-error" role="alert">
              <AlertCircle />
              <p>{error}</p>
              <button type="button" className="tool-icon" aria-label="Dismiss" onClick={() => setError(null)}>
                <X />
              </button>
            </div>
          )}
          {canPreview && !job && <PreviewPlayer />}
          <div className="tool-run">
            {job ? (
              <div className="tool-busy" role="status">
                <Loader2 className="animate-spin" />
                <span>{job.status}</span>
                <button type="button" className="tool-btn" onClick={cancel}>Cancel</button>
                <i className="tool-progress" data-busy={job.pct === null} style={{ width: `${job.pct ?? 100}%` }} />
              </div>
            ) : (
              <>
                <button type="button" className="tool-btn" data-primary disabled={!ready} onClick={() => void run(def, spec, params)}>
                  {typeof spec.action === 'function' ? spec.action(params) : spec.action}
                </button>
                {canPreview && (
                  <button
                    type="button"
                    className="tool-btn"
                    disabled={!ready}
                    onClick={() => void run(def, spec, params, range.start > 0 ? range.start : (source?.buffer?.duration ?? 0) * 0.3)}
                  >
                    <Play /> Try {PREVIEW_SEC} seconds
                  </button>
                )}
              </>
            )}
          </div>
        </section>
        {showReport && Report && source && <Report data={report.data} source={source} />}
        {!spec.Report && (
          <ResultPanel
            toolId={def.id}
            empty={spec.input === 'none' ? 'What you make appears here, ready to play and save.' : 'Your finished audio appears here. You can compare it with the original before you save.'}
          />
        )}
      </div>
    </div>
  );
}
