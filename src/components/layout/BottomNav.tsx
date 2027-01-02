import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Clapperboard,
  Ellipsis,
  Film,
  FolderOpen,
  House,
  LayoutTemplate,
  Library,
  LifeBuoy,
  Settings,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { cn } from '@/components/common/ui';

const TABS = [
  { to: '/', label: 'Home', icon: House },
  { to: '/library', label: 'Songs', icon: Library },
  { to: '/studio', label: 'Studio', icon: Clapperboard },
  { to: '/tools', label: 'Tools', icon: SlidersHorizontal },
];

const MORE = [
  { to: '/projects', label: 'My projects', icon: FolderOpen },
  { to: '/templates', label: 'Templates', icon: LayoutTemplate },
  { to: '/gallery', label: 'Visualizer styles', icon: Sparkles },
  { to: '/exports', label: 'Exports', icon: Film },
  { to: '/presets', label: 'Colors and presets', icon: Star },
  { to: '/settings', label: 'Settings and themes', icon: Settings },
  { to: '/help', label: 'Help', icon: LifeBuoy },
  ...(APP_CONFIG.contactEmail ? [{ to: '/feedback', label: 'Send feedback', icon: MessageSquare }] : []),
];

/** Main navigation on phones and tablets, in reach of the thumb. */
export function BottomNav() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const inMore = MORE.some((m) => m.to === pathname);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const tabClass = (active: boolean) =>
    cn(
      'flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium no-underline cursor-pointer',
      active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]',
    );
  const pillClass = (active: boolean) =>
    cn('flex h-8 w-16 items-center justify-center rounded-full transition-colors', active && 'bg-[var(--accent)]/25 text-[var(--accent)]');

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 lg:hidden" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More"
            className="rounded-t-3xl bg-[var(--bg-elevated)] px-2 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between py-1 pr-1 pl-4">
              <h2 className="font-display text-lg font-semibold">More</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-full cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="More pages">
              {MORE.map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to === '/feedback' ? `${to}?from=${pathname}` : to}
                  aria-current={pathname === to ? 'page' : undefined}
                  className={cn(
                    'flex min-h-13 items-center gap-4 rounded-xl px-4 text-base no-underline active:bg-[var(--bg-hover)]',
                    pathname === to && 'bg-[var(--accent)]/20',
                  )}
                >
                  <Icon className="h-5 w-5 text-[var(--accent)]" />
                  {label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      )}
      <nav
        aria-label="Main"
        className="flex h-[calc(4.25rem+env(safe-area-inset-bottom))] shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {TABS.map(({ to, label, icon: Icon }) => {
          const active = pathname === to || (to !== '/' && pathname.startsWith(`${to}/`));
          return (
            <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={tabClass(active)}>
              <span className={pillClass(active)}>
                <Icon className="h-5 w-5" />
              </span>
              {label}
            </Link>
          );
        })}
        <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)} className={tabClass(inMore)}>
          <span className={pillClass(inMore)}>
            <Ellipsis className="h-5 w-5" />
          </span>
          More
        </button>
      </nav>
    </>
  );
}
