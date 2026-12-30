import { useId, type ReactNode } from 'react';
import * as RadixSlider from '@radix-ui/react-slider';
import * as RadixSwitch from '@radix-ui/react-switch';

export function Fields({ children }: { children: ReactNode }) {
  return <div className="tool-fields">{children}</div>;
}

export function Slider({
  label, value, min, max, step = 0.01, unit = '', hint, percent, onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  /** Shows 0..1 as 0..100 % */
  percent?: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const scale = percent ? 100 : 1;
  const shownStep = step * scale;
  const decimals = shownStep >= 1 ? 0 : shownStep >= 0.1 ? 1 : 2;
  const safe = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  return (
    <div className="tool-slider">
      <label htmlFor={id}>{label}</label>
      <span className="tool-number">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          value={Number((safe * scale).toFixed(decimals))}
          min={min * scale}
          max={max * scale}
          step={shownStep}
          onChange={(e) => {
            const n = parseFloat(e.target.value) / scale;
            if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
          }}
        />
        <span>{percent ? '%' : unit}</span>
      </span>
      <RadixSlider.Root className="tool-range" min={min} max={max} step={step} value={[safe]} onValueChange={([v]) => onChange(v)}>
        <RadixSlider.Track>
          <RadixSlider.Range />
        </RadixSlider.Track>
        <RadixSlider.Thumb aria-label={label} />
      </RadixSlider.Root>
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="tool-toggle">
      <label htmlFor={id}>
        {label}
        {hint && <small>{hint}</small>}
      </label>
      <RadixSwitch.Root id={id} checked={checked} onCheckedChange={onChange}>
        <RadixSwitch.Thumb />
      </RadixSwitch.Root>
    </div>
  );
}

type Option<T> = readonly [value: T, label: string];

/** A few choices, all visible */
export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="tool-choice" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Pick<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (value: T) => void;
}) {
  return (
    <label className="tool-pick">
      <span>{label}</span>
      <select value={String(value)} onChange={(e) => {
        const found = options.find(([v]) => String(v) === e.target.value);
        if (found) onChange(found[0]);
      }}>
        {options.map(([v, text]) => (
          <option key={String(v)} value={String(v)}>{text}</option>
        ))}
      </select>
    </label>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="tool-note">{children}</p>;
}
