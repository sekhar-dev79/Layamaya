import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { Button, IconButton, cn, type ButtonProps } from '@/components/common/ui';

/** The frame every page shares: one width, one heading size, one rhythm. */
export function Page({ title, intro, actions, narrow, children }: { title: string; intro?: ReactNode; actions?: ReactNode; narrow?: boolean; children: ReactNode }) {
  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-app)]">
      <div className={cn('mx-auto w-full space-y-6 px-4 pt-6 pb-12 sm:px-6 lg:px-8 lg:pt-9', narrow ? 'max-w-4xl' : 'max-w-7xl')}>
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 max-w-2xl">
            <h1 className="font-display text-[1.75rem] leading-tight font-bold tracking-tight">{title}</h1>
            {intro && <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">{intro}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 max-sm:w-full">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}

/** Search and filters that stay in reach while a long list scrolls under them. */
export function StickyBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 -mx-4 space-y-3 bg-[var(--bg-app)]/95 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      {children}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, className }: { value: string; onChange: (value: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cn('relative w-full max-w-md', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
      <input
        type="text"
        role="searchbox"
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && value && onChange('')}
        placeholder={placeholder}
        className="h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-10 pl-10 text-sm transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export interface Choice<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** One row of filters. It scrolls sideways on phones instead of pushing the list off the screen. */
export function FilterRow<T extends string>({ label, choices, value, onChange }: { label: string; choices: Choice<T>[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          onClick={() => onChange(c.id)}
          className={cn(
            'inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium whitespace-nowrap transition-colors max-lg:min-h-11',
            value === c.id
              ? 'border-[var(--accent)]/60 bg-[var(--accent)]/15 text-[var(--text-primary)]'
              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
          )}
        >
          {c.label}
          {c.count !== undefined && <span className="text-xs font-normal text-[var(--text-muted)] tabular-nums">{c.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A picture you can pick. The whole card is one button, and it comes alive while the mouse is on it. */
export function LookCard({
  title,
  note,
  useLabel,
  active,
  tags,
  preview,
  onUse,
  actions,
  footer,
}: {
  title: string;
  note: string;
  useLabel: string;
  active?: boolean;
  tags?: ReactNode;
  preview: (live: boolean) => ReactNode;
  onUse: () => void;
  /** Small buttons in the corner of the card */
  actions?: ReactNode;
  /** A row of buttons of its own, when there are more than two */
  footer?: ReactNode;
}) {
  const [live, setLive] = useState(false);
  const ref = useRef<HTMLElement | null>(null);

  // Without a mouse, the card in the middle of the screen is the one that plays
  useEffect(() => {
    if (!ref.current || !window.matchMedia('(hover: none)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const obs = new IntersectionObserver(([entry]) => setLive(entry.isIntersecting), { rootMargin: '-49% 0px -49% 0px' });
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);

  return (
    <article
      ref={ref}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setLive(true)}
      onPointerLeave={() => setLive(false)}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition-[border-color,transform,box-shadow] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-xl hover:shadow-black/20',
        active ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]',
      )}
    >
      <button
        type="button"
        aria-label={`${useLabel}: ${title}`}
        onClick={onUse}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setLive(true)}
        onBlur={() => setLive(false)}
        className="flex flex-1 cursor-pointer flex-col text-left focus-visible:outline-offset-[-2px]"
      >
        <span className="relative block w-full overflow-hidden">
          {preview(live)}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/70 to-transparent pt-10 pb-3 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100">
            <span className="rounded-lg bg-white px-3.5 py-1.5 text-[13px] font-semibold text-black">{useLabel}</span>
          </span>
        </span>
        <span className={cn('block p-3.5', actions && 'pr-14')}>
          <span className="block text-sm font-semibold text-[var(--text-primary)]">{title}</span>
          <span className="mt-1 block text-[13px] leading-snug text-[var(--text-secondary)]">{note}</span>
        </span>
      </button>
      {tags && <div className="pointer-events-none absolute top-2.5 right-2.5 flex gap-1">{tags}</div>}
      {actions && <div className="absolute right-2 bottom-2 flex gap-0.5">{actions}</div>}
      {footer && <div className="flex items-center gap-0.5 border-t border-[var(--border-subtle)] px-2 py-1.5">{footer}</div>}
    </article>
  );
}

/** A small label on top of a picture, readable over any colors */
export function PictureTag({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-black/65 px-1.5 py-1 text-[11px] leading-none font-medium text-white backdrop-blur-sm">{children}</span>;
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-[var(--border-strong)] px-6 py-14 text-center">
      {icon && <span className="mb-3 text-[var(--text-muted)] [&_svg]:h-7 [&_svg]:w-7">{icon}</span>}
      <h2 className="text-base font-semibold">{title}</h2>
      {children && <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function useArmed(): [boolean, (on: boolean) => void] {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return [armed, setArmed];
}

/** Asks once before something is gone for good: the first click arms it, the second one does it. */
export function ConfirmButton({ children, confirmLabel, onConfirm, ...props }: Omit<ButtonProps, 'onClick'> & { confirmLabel: string; onConfirm: () => void }) {
  const [armed, setArmed] = useArmed();
  return (
    <Button
      {...props}
      variant={armed ? 'danger' : props.variant}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
    >
      {armed ? confirmLabel : children}
    </Button>
  );
}

export function ConfirmIconButton({ label, confirmLabel, onConfirm, children }: { label: string; confirmLabel: string; onConfirm: () => void; children: ReactNode }) {
  const [armed, setArmed] = useArmed();
  if (armed) {
    return (
      <Button
        autoFocus
        variant="danger"
        size="xs"
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
    );
  }
  return (
    <IconButton label={label} onClick={() => setArmed(true)}>
      {children}
    </IconButton>
  );
}
