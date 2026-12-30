import { useCallback, useState } from 'react';
import type { AnyToolSpec } from './types';

type Params = Record<string, unknown>;
const key = (id: string) => `layamaya-tool-${id}`;

/** Keeps only saved values that still fit the tool, so old or damaged settings can never break it. */
export function mergeParams(defaults: Params, saved: unknown): Params {
  if (!saved || typeof saved !== 'object') return defaults;
  const out = { ...defaults };
  for (const [k, base] of Object.entries(defaults)) {
    const v = (saved as Params)[k];
    if (typeof v !== typeof base || (typeof v === 'number' && !Number.isFinite(v))) continue;
    if (Array.isArray(base) && (!Array.isArray(v) || v.length !== base.length || v.some((x) => typeof x !== typeof base[0]))) continue;
    out[k] = v;
  }
  return out;
}

function read(id: string, defaults: Params): Params {
  try {
    return mergeParams(defaults, JSON.parse(localStorage.getItem(key(id)) ?? 'null'));
  } catch {
    return defaults;
  }
}

/** A tool's settings, remembered between visits. Mount with key={id}. */
export function useToolParams(id: string, spec: AnyToolSpec) {
  const [params, setParams] = useState(() => read(id, spec.defaults));
  const set = useCallback(
    (patch: Params) =>
      setParams((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(key(id), JSON.stringify(next));
        } catch {
          // Private browsing: settings last until the page closes
        }
        return next;
      }),
    [id],
  );
  const reset = useCallback(() => set(spec.defaults), [set, spec.defaults]);
  const changed = JSON.stringify(params) !== JSON.stringify(spec.defaults);
  return { params, set, reset, changed };
}
