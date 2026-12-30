import * as React from 'react';
import * as RadixSlider from '@radix-ui/react-slider';
import * as RadixSwitch from '@radix-ui/react-switch';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { RotateCcw } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// eslint-disable-next-line react-refresh/only-export-components
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'sm', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'ui-button inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
          variant === 'primary' && 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]',
          variant === 'secondary' && 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]',
          variant === 'outline' && 'bg-transparent text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
          variant === 'ghost' && 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          variant === 'danger' && 'bg-[var(--danger)]/15 text-red-400 border border-red-500/30 hover:bg-[var(--danger)]/25',
          size === 'xs' && 'h-7 px-2 text-xs',
          size === 'sm' && 'h-8 px-2.5 text-xs',
          size === 'md' && 'h-9 px-3.5 text-sm',
          size === 'lg' && 'h-10 px-5 text-sm',
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export interface TooltipProps {
  content: string;
  children: React.ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
}

export function Tooltip({ content, children, side = 'top' }: TooltipProps) {
  return (
    <RadixTooltip.Root delayDuration={300}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className="z-50 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] shadow-lg"
        >
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: 'xs' | 'sm' | 'md';
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, active, size = 'sm', className, type = 'button', ...props }, ref) => (
    <Tooltip content={label}>
      <button
        ref={ref}
        type={type}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'ui-icon-button inline-flex items-center justify-center rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none',
          active
            ? 'bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/40'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
          size === 'xs' && 'h-6 w-6',
          size === 'sm' && 'h-7 w-7',
          size === 'md' && 'h-9 w-9',
          className,
        )}
        {...props}
      />
    </Tooltip>
  ),
);
IconButton.displayName = 'IconButton';

export interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  tooltip?: string;
  defaultValue?: number;
  onChange: (value: number) => void;
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit = '',
  tooltip,
  defaultValue,
  onChange,
}: SliderRowProps) {
  const safeVal = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;

  return (
    <div className="space-y-1.5" title={tooltip}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate text-[var(--text-secondary)]">{label}</span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            aria-label={label}
            value={Number(safeVal.toFixed(decimals))}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const n = parseFloat(e.target.value);
              if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
            }}
            className="ui-number w-14 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1 py-0.5 text-right font-mono text-[10px] text-[var(--text-primary)] tabular-nums"
          />
          {unit && <span className="text-[10px] text-[var(--text-muted)]">{unit}</span>}
          {defaultValue !== undefined && Math.abs(safeVal - defaultValue) > step * 0.5 && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Reset ${label}`}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
      <RadixSlider.Root
        className="ui-slider relative flex h-4 w-full touch-none select-none items-center cursor-pointer"
        min={min}
        max={max}
        step={step}
        value={[safeVal]}
        onValueChange={([v]) => onChange(v)}
      >
        <RadixSlider.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-[var(--bg-hover)]">
          <RadixSlider.Range className="absolute h-full bg-[var(--accent)]" />
        </RadixSlider.Track>
        <RadixSlider.Thumb
          aria-label={label}
          className="block h-3 w-3 rounded-full border border-[var(--accent)] bg-[var(--text-primary)] shadow transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        />
      </RadixSlider.Root>
    </div>
  );
}

export interface SwitchRowProps {
  label: string;
  checked: boolean;
  description?: string;
  onChange: (checked: boolean) => void;
}

export function SwitchRow({ label, checked, description, onChange }: SwitchRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-[var(--text-primary)]">{label}</div>
        {description && <div className="text-[10px] text-[var(--text-muted)]">{description}</div>}
      </div>
      <RadixSwitch.Root
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors',
          checked ? 'bg-[var(--accent)]' : 'bg-[var(--bg-hover)]',
        )}
      >
        <RadixSwitch.Thumb
          className={cn(
            'pointer-events-none block h-5 w-5 rounded-full bg-white shadow transition-transform translate-y-px',
            checked ? 'translate-x-5' : 'translate-x-px',
          )}
        />
      </RadixSwitch.Root>
    </div>
  );
}

export function SelectRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ label: string; value: T }>;
  onChange: (v: T) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-[var(--text-secondary)]">{label}</span>
      <select
        aria-label={label}
        value={String(value)}
        onChange={(e) => {
          const found = options.find((o) => String(o.value) === e.target.value);
          if (found) onChange(found.value);
        }}
        className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
      >
        {options.map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)} className="bg-[var(--bg-surface)]">
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5 pt-2 first:pt-0">
      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
        {children}
      </h3>
      {action}
    </div>
  );
}

export function Badge({
  children,
  variant = 'default',
  className,
}: {
  children: React.ReactNode;
  variant?: 'default' | 'accent' | 'warning' | 'success' | 'danger';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium leading-none',
        variant === 'default' && 'bg-[var(--bg-hover)] text-[var(--text-secondary)]',
        variant === 'accent' && 'bg-[var(--accent)]/20 text-[var(--accent)]',
        variant === 'warning' && 'bg-amber-500/20 text-amber-300',
        variant === 'success' && 'bg-emerald-500/20 text-emerald-300',
        variant === 'danger' && 'bg-red-500/20 text-red-300',
        className,
      )}
    >
      {children}
    </span>
  );
}
