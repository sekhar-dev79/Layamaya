import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './ui';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackTitle?: string },
  State
> {
  constructor(props: { children: React.ReactNode; fallbackTitle?: string }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error): void {
    console.error('[Layamaya ErrorBoundary]', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-3 rounded-lg border border-red-500/25 bg-[var(--bg-surface)] p-6 text-center">
        <AlertTriangle className="h-7 w-7 text-amber-400" />
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {this.props.fallbackTitle ?? 'Something went wrong in this panel'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{this.state.message}</p>
        </div>
        <Button
          variant="primary"
          onClick={() => this.setState({ hasError: false, message: '' })}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Try again
        </Button>
      </div>
    );
  }
}
