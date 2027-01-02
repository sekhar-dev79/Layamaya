import { Link, useLocation } from 'react-router-dom';
import { APP_CONFIG } from '@/config/app';

/** Small print at the end of the start and help pages. */
export function SiteLinks() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="About this site" className="mt-10 flex flex-wrap gap-x-6 border-t border-[var(--border-subtle)] py-4 text-sm">
      {APP_CONFIG.contactEmail && <Link to={`/feedback?from=${pathname}`} className={LINK}>Send feedback</Link>}
      <Link to="/privacy" className={LINK}>Privacy</Link>
      <Link to="/terms" className={LINK}>Terms</Link>
      <Link to="/credits" className={LINK}>Credits</Link>
    </nav>
  );
}

const LINK = 'inline-flex min-h-11 items-center text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)] hover:underline';
