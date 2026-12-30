import { Check } from 'lucide-react';
import type { AppThemeId } from '@/types';
import { APP_THEMES } from '@/config/appThemes';
import { cn } from '@/components/common/ui';

export function ThemePicker({ value, onChange }: { value: AppThemeId; onChange: (theme: AppThemeId) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Theme</legend>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {APP_THEMES.map((theme) => {
          const [app, surface, main, second] = theme.colors;
          const active = value === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(theme.id)}
              className={cn(
                'flex flex-col overflow-hidden rounded-xl border-2 text-left cursor-pointer',
                active ? 'border-[var(--accent)]' : 'border-transparent hover:border-[var(--border-strong)]',
              )}
            >
              <span className="relative flex h-16 w-full shrink-0 items-end gap-1 px-3" style={{ background: app }} aria-hidden="true">
                {[0.45, 0.8, 0.6, 1, 0.7, 0.35, 0.55].map((h, i) => (
                  <span key={i} className="flex-1 rounded-t-sm" style={{ height: `${h * 70}%`, background: i % 3 === 1 ? second : main }} />
                ))}
                {active && (
                  <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full" style={{ background: main, color: app }}>
                    <Check className="h-4 w-4" />
                  </span>
                )}
              </span>
              <span className="block w-full flex-1 px-3 py-2" style={{ background: surface, color: theme.tone === 'dark' ? '#ffffff' : '#1b1a17' }}>
                <span className="block text-sm font-semibold">{theme.label}</span>
                <span className="block text-xs opacity-80">{theme.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-pressed={value === 'system'}
        onClick={() => onChange('system')}
        className={cn(
          'mt-2.5 min-h-10 rounded-lg border px-4 text-sm font-medium cursor-pointer',
          value === 'system' ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-strong)]',
        )}
      >
        Match my phone or computer
      </button>
    </fieldset>
  );
}
