import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { APP_CONFIG } from '@/config/app';
import { Button } from './ui';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
  /** Clears the error when it changes, for example when another page is opened */
  resetKey?: string;
}

interface State {
  hasError: boolean;
  message: string;
}

/** A part of the app that was not downloaded: offline, or a newer version was published meanwhile */
const isMissingPart = (message: string) => /dynamically imported module|module script|Failed to fetch|error loading/i.test(message);

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error): void {
    console.error('[Layamaya ErrorBoundary]', error);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) this.setState({ hasError: false, message: '' });
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const missing = isMissingPart(this.state.message);
    return (
      <div role="alert" className="flex h-full min-h-[220px] flex-col items-center justify-center gap-4 p-6 text-center">
        <AlertTriangle className="h-7 w-7 text-[var(--warning)]" />
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {missing ? 'This part could not be loaded' : (this.props.fallbackTitle ?? 'Something went wrong here')}
          </h3>
          <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
            {missing ? 'You may be offline, or a new version of the app is ready. Your projects and songs are safe.' : this.state.message}
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => (missing ? window.location.reload() : this.setState({ hasError: false, message: '' }))}
        >
          <RotateCcw className="h-3.5 w-3.5" /> {missing ? 'Reload the app' : 'Try again'}
        </Button>
        {!missing && APP_CONFIG.contactEmail && (
          <a
            href={`/feedback?from=${encodeURIComponent(window.location.pathname)}&error=${encodeURIComponent(this.state.message)}`}
            className="inline-flex min-h-11 items-center text-sm text-[var(--text-secondary)] underline"
          >
            Report this problem
          </a>
        )}
      </div>
    );
  }
}
